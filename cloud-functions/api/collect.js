import {
  getDb,
  getSite,
  json,
  requestHost,
  hostAllowed,
  clientIp,
  clientCountry,
  isBot,
  parseUa,
  normPath,
  refHost,
  utmOf,
  searchTermOf,
  isExcluded,
  cleanEventName,
  dateKeyInTz,
  hourInTz,
  countryFromTz,
  cleanLang,
  screenBucket,
  MAX_EVENT_BYTES,
} from "./_core.js";
import { readAuth, baseSecret, visitorHashWithSalt } from "./_auth.js";

/* 观潮 · 事件收集：POST /api/collect
   小脚本用 sendBeacon 发 text/plain 的 JSON（无需预检），这里校验站点、来源、UA 后写入一条事件明细：
   ev/<site>/<日期>/<小时>/<时间戳>-<随机>.json */

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
  "Cache-Control": "no-store",
};

function reply(data, status = 200) {
  return Response.json(data, { status, headers: CORS });
}

function noContent() {
  return new Response(null, { status: 204, headers: CORS });
}

export function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS });
}

export function onRequestGet() {
  return reply({ ok: false, error: "这个地址只接收 POST 上报，请用小脚本 t.js 自动发送。" }, 405);
}

/* 同一实例内的简单限流：单个 IP 每分钟最多记 120 次，挡掉脚本刷量 */
const bucket = new Map();
function throttled(ip, now) {
  if (!ip) return false;
  const key = ip;
  let b = bucket.get(key);
  if (!b || now - b.at > 60 * 1000) {
    b = { at: now, n: 0 };
    bucket.set(key, b);
    if (bucket.size > 4000) {
      for (const [k, v] of bucket) if (now - v.at > 120 * 1000) bucket.delete(k);
      if (bucket.size > 4000) bucket.clear();
    }
  }
  b.n += 1;
  return b.n > 120;
}

/** 事件属性：最多 5 个键值，键 ≤ 20 字、值 ≤ 40 字，只接受简单类型 */
function cleanProps(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const out = {};
  let n = 0;
  for (const [rawKey, rawVal] of Object.entries(input)) {
    if (n >= 5) break;
    const key = String(rawKey).replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 20);
    if (!key || rawVal == null || typeof rawVal === "object") continue;
    const val = String(rawVal).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 40);
    if (!val) continue;
    out[key] = val;
    n += 1;
  }
  return n ? out : null;
}

function rand4() {
  return Math.random().toString(36).slice(2, 6).padEnd(4, "0");
}

/** 页面标题 / 错误信息：去控制字符、压缩空白，最多 max 字 */
function cleanTitle(raw, max = 80) {
  if (raw == null) return "";
  return String(raw).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

function clampNum(raw, min, max) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 0;
  return Math.min(max, Math.max(min, n));
}

export async function onRequestPost({ request, env }) {
  try {
    const len = Number(request.headers.get("content-length") || 0);
    if (len > MAX_EVENT_BYTES) return noContent();

    const raw = await request.text().catch(() => "");
    if (!raw || raw.length > MAX_EVENT_BYTES) return noContent();

    let body;
    try {
      body = JSON.parse(raw);
    } catch (err) {
      return reply({ ok: false, error: "上报内容不是合法 JSON。" }, 400);
    }
    if (!body || typeof body !== "object") return noContent();

    const siteId = String(body.s || "").toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]{0,22}[a-z0-9]$/.test(siteId)) return noContent();

    const db = getDb();
    const site = await getSite(db, siteId);
    if (!site) return reply({ ok: false, error: "没有找到这个站点编号。" }, 404);

    const host = requestHost(request);
    if (!hostAllowed(site, host)) return reply({ ok: false, error: "当前来源域名不在这个站点的允许列表里。" }, 403);

    const ua = request.headers.get("user-agent") || "";
    if (isBot(ua)) return noContent();
    const secPurpose = (request.headers.get("sec-purpose") || request.headers.get("purpose") || "").toLowerCase();
    if (secPurpose.includes("prefetch") || secPurpose.includes("prerender")) return noContent();

    const now = Date.now();
    const ip = clientIp(request);
    if (throttled(ip, now)) return noContent();

    // p 页面浏览 / e 自定义事件 / g 阅读深度与时长 / v 加载性能 / x 脚本错误 / f 体验信号（连续快速点击）
    const kind = body.k === "e" ? "e" : body.k === "g" ? "g" : body.k === "v" ? "v" : body.k === "x" ? "x" : body.k === "f" ? "f" : "p";
    const campaign = utmOf(body.p);
    const searchTerm = kind === "p" ? searchTermOf(body.p) : "";
    const path = normPath(body.p) || "/";
    if (isExcluded(site, path)) return noContent();
    let name = "";
    if (kind === "e") {
      name = cleanEventName(body.e);
      if (!name) return noContent();
    }

    const tz = site.tz || "Asia/Shanghai";
    const date = dateKeyInTz(now, tz);
    const hour = hourInTz(now, tz);
    const uaInfo = parseUa(ua);
    const country = clientCountry(request) || countryFromTz(body.z);
    const title = kind === "p" ? cleanTitle(body.ti) : "";
    const lang = kind === "p" ? cleanLang(body.lg) : "";
    const screen = kind === "p" ? screenBucket(body.sw) : "";
    const errMsg = kind === "x" ? cleanTitle(body.m, 120) : "";
    if (kind === "x" && !errMsg) return noContent();
    const errRel = kind === "x" ? cleanTitle(body.rel, 20) : "";
    const errEnv = kind === "x" ? cleanTitle(body.env, 16) : "";
    const rageEl = kind === "f" ? cleanTitle(body.el, 40) : "";
    if (kind === "f" && (body.ft !== "rage" || !rageEl)) return noContent();

    // 访客哈希盐：环境变量 HASH_SALT 优先，否则用初始化时生成的随机盐；
    // 标识按年月作用域（同月内可跨天去重 / 识别回访，次月自动换新），原始 IP 不入库。
    const authRec = await readAuth(db);
    const salt = baseSecret(env, authRec);
    const ev = {
      t: now,
      k: kind,
      p: path,
      r: kind === "p" || kind === "e" ? refHost(body.r, site) : "",
      d: uaInfo.d,
      b: uaInfo.b,
      o: uaInfo.o,
      h: hour,
      v: visitorHashWithSalt(salt, siteId, date.slice(0, 7), ip, ua),
    };
    if (title) ev.ti = title;
    if (lang) ev.lg = lang;
    if (screen) ev.sb = screen;
    if (errMsg) ev.m = errMsg;
    if (errRel) ev.rel = errRel;
    if (errEnv) ev.env = errEnv;
    if (kind === "f") {
      ev.f = "rage";
      ev.el = rageEl;
    }
    if (kind === "g") {
      ev.sd = Math.round(clampNum(body.sd, 0, 100)); // 滚动深度百分比
      ev.ed = Math.round(clampNum(body.ed, 0, 1800)); // 可见阅读时长（秒）
    }
    if (kind === "v") {
      ev.ttfb = Math.round(clampNum(body.ttfb, 0, 60000));
      ev.dcl = Math.round(clampNum(body.dcl, 0, 120000));
      ev.load = Math.round(clampNum(body.load, 0, 300000));
      ev.lcp = Math.round(clampNum(body.lcp, 0, 120000));
      ev.fcp = Math.round(clampNum(body.fcp, 0, 60000));
      ev.cls = Math.round(clampNum(body.cls, 0, 100) * 1000) / 1000;
    }
    if (name) {
      ev.e = name;
      const props = cleanProps(body.a);
      if (props) ev.a = props;
    }
    if (country && (kind === "p" || kind === "e")) ev.c = country;
    if (kind === "p" && campaign) ev.u = campaign;
    if (searchTerm) ev.q = searchTerm;

    const key = `ev/${siteId}/${date}/${String(hour).padStart(2, "0")}/${now.toString(36).padStart(9, "0")}-${rand4()}.json`;
    await db.setJSON(key, ev);
    return noContent();
  } catch (err) {
    return reply({ ok: false, error: "上报失败，请稍后再试。" }, 500);
  }
}
