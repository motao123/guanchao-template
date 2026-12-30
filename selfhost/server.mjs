/* 观潮 · 独立运行服务器（Docker / VPS 自托管）
   同一套 cloud-functions/api/*.js 云函数 + 本地文件存储，由一个 Node 进程同时提供：
     - 看板静态资源（index.html / app.js / style.css / t.js / brand 等，白名单方式提供）
     - /api/collect、/api/stats、/api/sessions、/api/badge、/api/captcha、/api/auth、/api/admin
     - /healthz 健康检查
   环境变量：PORT（默认 8080）、HOST（默认 0.0.0.0）、GC_DATA_DIR（默认 ./data，镜像内为 /data）、
             HASH_SALT（可选）、TRUST_PROXY（默认 1，反向代理后信任 X-Real-IP / X-Forwarded-For；直连公网设 0）
   只依赖 Node 内置模块，不引入任何 Web 框架。 */
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import zlib from "node:zlib";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { fileDb } from "./fs-db.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MAX_BODY_BYTES = 8 * 1024 * 1024;
const COMPRESS_RE = /^(text\/|application\/(json|javascript)|image\/svg\+xml)/i;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml; charset=utf-8",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

const API_MODULES = ["stats", "sessions", "collect", "auth", "admin", "captcha", "badge"];

/* ---------- 静态资源白名单与内存缓存 ---------- */

function staticFileOf(pathname) {
  if (pathname === "/" || pathname === "/index.html") return "index.html";
  if (pathname === "/app.js") return "app.js";
  if (pathname === "/style.css") return "style.css";
  if (pathname === "/t.js") return "t.js";
  if (pathname === "/manifest.json") return "manifest.json";
  if (pathname === "/privacy.html") return "privacy.html";
  if (pathname === "/robots.txt") return "robots.txt";
  if (pathname === "/favicon.ico") return "favicon.ico";
  if (pathname.startsWith("/brand/")) {
    const name = pathname.slice("/brand/".length);
    if (/^[a-z0-9][a-z0-9._-]*\.(svg|png|ico)$/i.test(name)) return "brand/" + name;
  }
  return null;
}

function cacheControlOf(rel) {
  if (rel === "app.js" || rel === "style.css") return "public, max-age=31536000, immutable";
  if (rel === "t.js") return "public, max-age=300, stale-while-revalidate=60";
  if (rel === "index.html" || rel === "privacy.html") return "no-cache";
  return "public, max-age=86400";
}

const staticCache = new Map();

async function loadStatic(root, rel) {
  const abs = path.join(root, rel);
  let st;
  try {
    st = await fs.stat(abs);
  } catch (err) {
    return null;
  }
  if (!st.isFile()) return null;
  const hit = staticCache.get(abs);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit;
  const raw = await fs.readFile(abs);
  const entry = {
    mtimeMs: st.mtimeMs,
    size: st.size,
    raw,
    etag: '"' + createHash("sha1").update(raw).digest("hex").slice(0, 20) + '"',
    gz: null,
    type: MIME[path.extname(rel).toLowerCase()] || "application/octet-stream",
  };
  staticCache.set(abs, entry);
  return entry;
}

function acceptsGzip(req) {
  return /\bgzip\b/i.test(String(req.headers["accept-encoding"] || ""));
}

function gzipOf(entry) {
  if (!entry.gz) entry.gz = zlib.gzipSync(entry.raw, { level: 6 });
  return entry.gz;
}

/* ---------- 客户端信息 ---------- */

function normalizeIp(raw) {
  let s = String(raw || "").trim();
  if (!s) return "";
  if (s.startsWith("::ffff:")) s = s.slice(7);
  if (s === "::1") return "127.0.0.1";
  s = s.replace(/^\[([0-9a-fA-F:]+)\](?::\d+)?$/, "$1");
  if (s.includes(".") && s.includes(":") && /^\d+\.\d+\.\d+\.\d+:\d+$/.test(s)) s = s.split(":")[0];
  if (!/^[0-9a-fA-F:.]{2,45}$/.test(s)) return "";
  return s;
}

function clientIpOf(req, trustProxy) {
  if (trustProxy) {
    const real = normalizeIp(req.headers["x-real-ip"]);
    if (real) return real;
    const xff = normalizeIp(String(req.headers["x-forwarded-for"] || "").split(",")[0]);
    if (xff) return xff;
  }
  return normalizeIp(req.socket && req.socket.remoteAddress) || "127.0.0.1";
}

/* 交给统计函数的请求头：用真实连接 / 可信代理头覆盖访客 IP 相关字段，避免公网伪造 */
function buildHeaders(req, trustProxy) {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (k === "connection" || k === "keep-alive" || k === "transfer-encoding" || k === "upgrade" || k === "expect" || k === "content-length") continue;
    if (Array.isArray(v)) {
      for (const x of v) headers.append(k, x);
    } else if (v != null) {
      headers.append(k, v);
    }
  }
  headers.set("eo-connecting-ip", clientIpOf(req, trustProxy));
  // Cloudflare 代理时把 CF-IPCountry 映射为统计函数能识别的国家代码头（无此头时按浏览器时区推断）
  if (!headers.has("x-country-code") && !headers.has("eo-ip-country")) {
    const cf = String(req.headers["cf-ipcountry"] || "").trim();
    if (/^[A-Za-z]{2}$/.test(cf)) headers.set("eo-ip-country", cf.toUpperCase());
  }
  return headers;
}

/* ---------- 响应输出 ---------- */

function replyJson(res, status, data, extra = {}) {
  const body = Buffer.from(JSON.stringify(data), "utf8");
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...extra,
  });
  res.end(body);
}

async function sendApiResponse(req, res, resp) {
  const headersOut = {};
  resp.headers.forEach((value, key) => {
    headersOut[key] = value;
  });
  delete headersOut["content-length"];
  delete headersOut["transfer-encoding"];
  const headOnly = req.method === "HEAD";

  if (resp.status === 204 || resp.status === 304) {
    res.writeHead(resp.status, headersOut);
    res.end();
    return;
  }
  let body = Buffer.alloc(0);
  if (resp.body) body = Buffer.from(await resp.arrayBuffer());
  const type = String(headersOut["content-type"] || "");
  if (body.length >= 1024 && !headersOut["content-encoding"] && COMPRESS_RE.test(type) && acceptsGzip(req)) {
    body = zlib.gzipSync(body, { level: 6 });
    headersOut["content-encoding"] = "gzip";
    headersOut["vary"] = headersOut["vary"] ? `${headersOut["vary"]}, Accept-Encoding` : "Accept-Encoding";
  }
  if (resp.status !== 204 && resp.status !== 304) headersOut["content-length"] = String(body.length);
  res.writeHead(resp.status, headersOut);
  res.end(headOnly ? undefined : body);
}

/* ---------- 请求体 ---------- */

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      const err = new Error("请求体过大");
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/* ---------- 服务器 ---------- */

export async function createGuanchaoServer(opts = {}) {
  const root = path.resolve(opts.root || ROOT);
  const dataDir = path.resolve(opts.dataDir || process.env.GC_DATA_DIR || path.join(root, "data"));
  const trustProxy = opts.trustProxy !== undefined ? !!opts.trustProxy : process.env.TRUST_PROXY !== "0";
  const env = opts.env || process.env;
  const db = opts.db || fileDb(dataDir);

  await fs.mkdir(dataDir, { recursive: true }).catch((err) => {
    throw new Error(`无法创建数据目录 ${dataDir}：${err.message}`);
  });

  // 复用 _core.js 的本地存储注入钩子：所有云函数通过它读写本数据目录（与测试 / 本地预览同一接口）
  globalThis.__GC_TEST_DB = db;

  const api = {};
  for (const name of API_MODULES) {
    api[name] = await import(pathToFileURL(path.join(root, "cloud-functions", "api", name + ".js")).href);
  }

  function routeApi(method, pathname) {
    const getOnly = method === "GET" || method === "HEAD";
    switch (pathname) {
      case "/api/collect":
        if (method === "POST") return api.collect.onRequestPost;
        if (method === "OPTIONS") return api.collect.onRequestOptions;
        return getOnly ? api.collect.onRequestGet : null;
      case "/api/stats":
        if (getOnly) return api.stats.onRequestGet;
        if (method === "OPTIONS" && api.stats.onRequestOptions) return api.stats.onRequestOptions;
        return null;
      case "/api/sessions":
        return getOnly ? api.sessions.onRequestGet : null;
      case "/api/badge":
        return getOnly ? api.badge.onRequestGet : null;
      case "/api/captcha":
        if (getOnly) return api.captcha.onRequestGet;
        return method === "POST" ? api.captcha.onRequestPost : null;
      case "/api/auth":
        if (method === "POST") return api.auth.onRequestPost;
        return getOnly ? api.auth.onRequestGet : null;
      case "/api/admin":
        if (method === "POST") return api.admin.onRequestPost;
        return getOnly ? api.admin.onRequestGet : null;
      default:
        return undefined;
    }
  }

  async function serveStatic(req, res, pathname) {
    const method = req.method || "GET";
    if (method !== "GET" && method !== "HEAD") {
      res.writeHead(405, { "content-type": "text/plain; charset=utf-8", allow: "GET, HEAD" });
      res.end("method not allowed");
      return true;
    }
    const rel = staticFileOf(pathname);
    if (!rel) return false;
    const entry = await loadStatic(root, rel);
    if (!entry) return false;
    const headers = {
      "content-type": entry.type,
      "cache-control": cacheControlOf(rel),
      etag: entry.etag,
      "x-content-type-options": "nosniff",
    };
    const inm = String(req.headers["if-none-match"] || "");
    if (inm && (inm.trim() === "*" || inm.split(",").some((t) => t.trim() === entry.etag))) {
      res.writeHead(304, headers);
      res.end();
      return true;
    }
    let body = entry.raw;
    if (entry.raw.length >= 1024 && COMPRESS_RE.test(entry.type) && acceptsGzip(req)) {
      body = gzipOf(entry);
      headers["content-encoding"] = "gzip";
      headers.vary = "Accept-Encoding";
    }
    headers["content-length"] = String(body.length);
    res.writeHead(200, headers);
    res.end(method === "HEAD" ? undefined : body);
    return true;
  }

  async function handle(req, res) {
    const rawUrl = req.url || "";
    if (!rawUrl.startsWith("/") || rawUrl.startsWith("//")) {
      replyJson(res, 400, { ok: false, error: "请求地址不合法。" });
      return;
    }
    const host = String(req.headers.host || "127.0.0.1");
    const xfProto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim().toLowerCase();
    const proto = xfProto === "https" ? "https" : "http";
    let url;
    try {
      url = new URL(rawUrl, `${proto}://${host}`);
    } catch (err) {
      replyJson(res, 400, { ok: false, error: "请求地址不合法。" });
      return;
    }
    const pathname = url.pathname;
    const method = req.method || "GET";

    if (pathname === "/healthz") {
      if (method !== "GET" && method !== "HEAD") {
        res.writeHead(405, { "content-type": "text/plain; charset=utf-8", allow: "GET, HEAD" });
        res.end("method not allowed");
        return;
      }
      res.writeHead(200, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
      res.end(method === "HEAD" ? undefined : "ok");
      return;
    }

    if (pathname === "/api" || pathname.startsWith("/api/")) {
      const handler = routeApi(method, pathname);
      if (handler === undefined) {
        replyJson(res, 404, { ok: false, error: "接口不存在。" });
        return;
      }
      if (handler === null) {
        replyJson(res, 405, { ok: false, error: "请求方法不支持。" }, { allow: "GET, POST, OPTIONS" });
        return;
      }
      const headers = buildHeaders(req, trustProxy);
      const hasBody = method !== "GET" && method !== "HEAD";
      const body = hasBody ? await readBody(req) : undefined;
      const request = new Request(url, { method, headers, body });
      const resp = await handler({ request, env });
      await sendApiResponse(req, res, resp);
      return;
    }

    if (await serveStatic(req, res, pathname)) return;
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
    res.end("not found");
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      const status = err && err.status === 413 ? 413 : 500;
      if (status === 500) console.error("[观潮] 请求处理失败：", (err && err.stack) || err);
      if (!res.headersSent) {
        replyJson(res, status, { ok: false, error: status === 413 ? "请求内容过大。" : "服务内部错误，请稍后重试。" });
      } else {
        res.end();
      }
    });
  });

  return { server, db, dataDir, root };
}

/* ---------- 命令行启动 ---------- */

function isMain() {
  return process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
}

async function main() {
  const port = Number(process.env.PORT || 8080);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("PORT 不合法，应为 0–65535 的整数");
  const host = process.env.HOST || "0.0.0.0";
  const { server, dataDir } = await createGuanchaoServer({ root: ROOT, dataDir: process.env.GC_DATA_DIR || path.join(ROOT, "data"), env: process.env });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, resolve);
  });
  const addr = server.address();
  const shown = host === "0.0.0.0" || host === "::" ? "127.0.0.1" : host;
  console.log(`观潮已启动：http://${shown}:${addr.port}`);
  console.log(`数据目录：${dataDir}`);
  if (process.env.TRUST_PROXY === "0") console.log("当前不信任反向代理头（TRUST_PROXY=0）");
  const stop = () => {
    console.log("正在停止观潮…");
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

if (isMain()) {
  main().catch((err) => {
    console.error("观潮启动失败：", (err && err.message) || err);
    process.exit(1);
  });
}
