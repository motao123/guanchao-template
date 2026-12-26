/* 观潮 · 本地预览服务器（仅内存 Blob，不连接线上，不改任何文件）
   用法：npm run preview
   - 启动 http://127.0.0.1:8099 并在内存里生成一份示例数据（演示版用 _demo.js，正式版用 scripts/preview-seed.mjs）
   - 管理员令牌写到系统临时目录 guanchao-preview-token.txt（控制台也会打印路径）；页面登录时可用它，或看终端
   - 只为本地开发 / E2E 冒烟测试使用，不参与线上部署 */
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.PORT || 8099);
const { memoryDb } = await import(pathToFileURL(path.join(ROOT, "tests/helpers.mjs")).href);
const db = memoryDb();
globalThis.__GC_TEST_DB = db;
const now = Date.now();

// 1. 生成示例数据：演示版有 _demo.js；正式版用 scripts/preview-seed.mjs
let siteId = "demo";
const demoFile = path.join(ROOT, "cloud-functions/api/_demo.js");
if (fs.existsSync(demoFile)) {
  const { seedDemo } = await import(pathToFileURL(demoFile).href);
  const info = await seedDemo(db, now);
  siteId = info.site || "demo";
  console.log("seed:", JSON.stringify(info));
} else {
  const seedFile = path.join(ROOT, "scripts/preview-seed.mjs");
  if (fs.existsSync(seedFile)) {
    const { seedPreview } = await import(pathToFileURL(seedFile).href);
    const info = await seedPreview(db, now);
    siteId = info.site || "preview";
    console.log("seed:", JSON.stringify(info));
  } else {
    console.log("未找到预览种子；空数据启动");
  }
}

// 本地预览时放宽站点域名并允许上报（仅内存，不改文件）
const siteRec = await db.get(`meta/site/${siteId}.json`, { type: "json", consistency: "strong" }).catch(() => null);
if (siteRec) {
  siteRec.domains = Array.from(new Set([...(siteRec.domains || []), "127.0.0.1", "localhost", "demo.localhost"]));
  siteRec.demo = false;
  db.store.set(`meta/site/${siteId}.json`, JSON.stringify(siteRec));
}

// 2. 初始化本地管理员与令牌
const core = await import(pathToFileURL(path.join(ROOT, "cloud-functions/api/_core.js")).href);
const authLib = await import(pathToFileURL(path.join(ROOT, "cloud-functions/api/_auth.js")).href);
core.dropSiteCache(siteId);
const env = {};
const { salt, hash } = authLib.hashPassword("Admin-2026");
const authRec = {
  v: 1,
  username: "admin",
  passSalt: salt,
  passHash: hash,
  hashSalt: "0123456789abcdef0123456789abcdef01234567",
  createdAt: now,
  updatedAt: now,
};
db.store.set("meta/auth.json", JSON.stringify(authRec));
authLib.dropAuthCache();
const adminToken = authLib.makeSessionToken(authRec, env, now);
const tokenFile = path.join(os.tmpdir(), "guanchao-preview-token.txt");
fs.writeFileSync(tokenFile, adminToken);
console.log(`admin token 已写入：${tokenFile}（本地管理员 admin / Admin-2026）`);

// 3. 加载接口
const mods = {};
for (const name of ["stats", "sessions", "collect", "auth", "admin", "captcha", "badge"]) {
  mods[name] = await import(pathToFileURL(path.join(ROOT, "cloud-functions/api/" + name + ".js")).href);
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function copyHeaders(src, target) {
  for (const [k, v] of Object.entries(src)) {
    if (Array.isArray(v)) target.set(k, v.join(","));
    else if (v != null) target.set(k, String(v));
  }
}

/** 给 t.js 联调用的本地模拟页面（域名用 http://demo.localhost:端口/mock-site/ 打开） */
function mockPage() {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>本地测试站点</title></head>
<body style="font-family:system-ui,sans-serif;padding:40px">
  <h1>本地测试站点</h1>
  <button id="buy" style="padding:12px 24px;font-size:16px">立即购买</button>
  <button id="declEvent" data-gc-event="购买 · 会员" data-gc-prop-套餐="年度" style="padding:12px 24px;font-size:16px;margin-left:8px">声明式事件</button>
  <button id="jsTrack" onclick="guanchao.track('复制代码', { lang: 'zh' })" style="padding:12px 24px;font-size:16px;margin-left:8px">JS 事件</button>
  <form id="guestForm" name="guest" action="/mock-site/" method="get" style="margin-top:20px">
    <input name="note" value="hello"><button id="guestSubmit" type="submit">提交留言</button>
  </form>
  <a id="go2" href="/mock-site2/" style="display:block;margin-top:20px">去第二页</a>
  <script defer src="/t.js" data-site="${siteId}" data-release="v0.0.1-local" data-environment="preview"></script>
</body></html>`;
}

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
    const body = await new Promise((resolve) => {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => resolve(Buffer.concat(chunks)));
    });

    if (u.pathname === "/__token") {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end(adminToken);
      return;
    }

    let handler = null;
    if (u.pathname === "/api/stats") handler = mods.stats.onRequestGet;
    else if (u.pathname === "/api/sessions") handler = mods.sessions.onRequestGet;
    else if (u.pathname === "/api/collect") handler = req.method === "POST" ? mods.collect.onRequestPost : mods.collect.onRequestGet;
    else if (u.pathname === "/api/auth") handler = mods.auth.onRequestPost;
    else if (u.pathname === "/api/admin") handler = req.method === "POST" ? mods.admin.onRequestPost : mods.admin.onRequestGet;
    else if (u.pathname === "/api/captcha") handler = mods.captcha.onRequestGet;
    else if (u.pathname === "/api/badge") handler = mods.badge.onRequestGet;
    if (handler) {
      const headers = new Headers();
      copyHeaders(req.headers, headers);
      if (!headers.has("eo-connecting-ip")) headers.set("eo-connecting-ip", "10.0.0.1");
      const request = new Request(`http://127.0.0.1:${PORT}` + req.url, {
        method: req.method,
        headers,
        body: req.method === "GET" || req.method === "HEAD" ? undefined : body,
      });
      const resp = await handler({ request, env });
      const outHeaders = {
        "content-type": resp.headers.get("content-type") || "application/json",
        "cache-control": "no-store",
      };
      for (const h of ["access-control-allow-origin", "access-control-allow-methods", "access-control-allow-headers", "vary"]) {
        if (resp.headers.get(h)) outHeaders[h] = resp.headers.get(h);
      }
      res.writeHead(resp.status, outHeaders);
      res.end(await resp.text());
      return;
    }

    if (u.pathname === "/mock-site/" || u.pathname === "/mock-site2/") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(mockPage());
      return;
    }

    // 静态文件
    let rel = decodeURIComponent(u.pathname);
    if (rel === "/") rel = "/index.html";
    const filePath = path.resolve(ROOT, "." + rel);
    if (!filePath.startsWith(ROOT + path.sep) || rel.startsWith("/node_modules") || path.basename(filePath).startsWith(".")) {
      res.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
      res.end("forbidden");
      return;
    }
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      if (!path.extname(filePath)) {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(fs.readFileSync(path.join(ROOT, "index.html")));
        return;
      }
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("not found");
      return;
    }
    res.writeHead(200, {
      "content-type": MIME[path.extname(filePath)] || "application/octet-stream",
      "cache-control": "no-store",
    });
    res.end(fs.readFileSync(filePath));
  } catch (err) {
    res.writeHead(500, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: false, error: String(err && err.message ? err.message : err) }));
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`preview on http://127.0.0.1:${PORT}（站点：${siteId}）`);
});
