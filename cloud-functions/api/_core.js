import { getStore } from "@edgeone/pages-blob";
import { createHash, timingSafeEqual } from "node:crypto";
import { readAuth, verifySessionToken } from "./_auth.js";

/* 观潮 · 公共工具：存储、鉴权、来源判断、User-Agent 解析、时间与路径规范化 */

export const STORE_NAME = "guanchao-prod";
export const DEFAULT_TZ = "Asia/Shanghai";
export const SITE_RE = /^[a-z0-9][a-z0-9-]{0,22}[a-z0-9]$/;
export const MAX_EVENT_BYTES = 4096;

const HOST_RE = /^(\*\.)?([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

export function getDb() {
  // 本地 Node 测试时可注入内存实现；线上走 @edgeone/pages-blob
  if (globalThis.__GC_TEST_DB) return globalThis.__GC_TEST_DB;
  return getStore({ name: STORE_NAME, consistency: "strong" });
}

export function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}

export function sha256hex(value) {
  return createHash("sha256").update(String(value)).digest("hex");
}

export function sameSecret(a, b) {
  const ha = createHash("sha256").update(String(a)).digest();
  const hb = createHash("sha256").update(String(b)).digest();
  return ha.equals(hb);
}

/* ---------- 时间（按站点时区取日期 / 小时） ---------- */

const dayFmtCache = new Map();
const hourFmtCache = new Map();

function dayFmt(tz) {
  let f = dayFmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" });
    dayFmtCache.set(tz, f);
  }
  return f;
}

function hourFmt(tz) {
  let f = hourFmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hourCycle: "h23" });
    hourFmtCache.set(tz, f);
  }
  return f;
}

export function validTz(tz) {
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
    return true;
  } catch (err) {
    return false;
  }
}

export function dateKeyInTz(ts, tz) {
  const zone = validTz(tz) ? tz : DEFAULT_TZ;
  const parts = dayFmt(zone).formatToParts(new Date(ts));
  let y = "", m = "", d = "";
  for (const p of parts) {
    if (p.type === "year") y = p.value;
    else if (p.type === "month") m = p.value;
    else if (p.type === "day") d = p.value;
  }
  return `${y}-${m}-${d}`;
}

export function hourInTz(ts, tz) {
  const zone = validTz(tz) ? tz : DEFAULT_TZ;
  const h = parseInt(hourFmt(zone).format(new Date(ts)), 10);
  return Number.isFinite(h) ? ((h % 24) + 24) % 24 : 0;
}

/** 日历日期加减（入参与出参都是 YYYY-MM-DD） */
export function shiftDate(dateStr, delta) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

export function isoDateOk(s) {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));
}

/* ---------- 站点配置 ---------- */

const siteCache = new Map();
const SITE_CACHE_MS = 30 * 1000;

export function siteKey(id) {
  return `meta/site/${id}.json`;
}

export function dropSiteCache(id) {
  siteCache.delete(id);
}

export async function getSite(db, id, { refresh = false } = {}) {
  if (!SITE_RE.test(String(id || ""))) return null;
  const hit = siteCache.get(id);
  if (!refresh && hit && Date.now() - hit.at < SITE_CACHE_MS) return hit.site;
  const site = await db.get(siteKey(id), { type: "json", consistency: "strong" }).catch(() => null);
  if (site && typeof site === "object" && site.id === id) {
    siteCache.set(id, { at: Date.now(), site });
    return site;
  }
  siteCache.delete(id);
  return null;
}

export function normalizeDomain(input) {
  let d = String(input || "").trim().toLowerCase();
  if (!d) return null;
  if (d === "*") return "*";
  d = d.replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
  d = d.split(/[/?#]/)[0];
  d = d.replace(/:\d+$/, "");
  d = d.replace(/\.$/, "");
  if (d.length > 120) return null;
  if (!HOST_RE.test(d)) return null;
  if (d.startsWith("*.") && d.length < 5) return null;
  return d;
}

export function parseDomains(input) {
  const arr = Array.isArray(input) ? input : String(input || "").split(/[\s,，;；]+/);
  const out = [];
  for (const raw of arr) {
    const d = normalizeDomain(raw);
    if (d && !out.includes(d)) out.push(d);
  }
  return out;
}

export function publicSite(site) {
  const goals = Array.isArray(site.goals) && site.goals.length
    ? site.goals.slice(0, 5)
    : (site.goal ? [site.goal] : []);
  return {
    id: site.id,
    name: site.name,
    domains: site.domains || [],
    tz: site.tz || DEFAULT_TZ,
    public: !!site.public,
    exclude: site.exclude || [],
    goal: site.goal || goals[0] || "",
    goals,
    labels: site.labels && typeof site.labels === "object" ? site.labels : {},
    funnel: Array.isArray(site.funnel) ? site.funnel.slice(0, 6) : [],
    funnelMode: funnelModeOf(site),
    funnelFlex: funnelModeOf(site) === "flex",
    groups: Array.isArray(site.groups) ? site.groups.slice(0, 20) : [],
    retention: Number(site.retention) || 0,
    cors: Array.isArray(site.cors) ? site.cors : [],
    notes: Array.isArray(site.notes) ? site.notes.slice(0, 20) : [],
    views: Array.isArray(site.views) ? site.views.slice(0, 8) : [],
    webhookOn: !!(site.hook && site.hook.url),
    apiKeyOn: !!site.apiKey,
    createdAt: site.createdAt || 0,
    updatedAt: site.updatedAt || 0,
  };
}

/** 忽略路径规则：按行 / 逗号分隔，最多 30 条、每条 80 字；自动补开头的 /，支持 * 通配符 */
export function parseExclude(input) {
  const arr = Array.isArray(input) ? input : String(input == null ? "" : input).split(/[\n\r,，;；]+/);
  const out = [];
  for (const raw of arr) {
    let p = String(raw == null ? "" : raw).replace(/[\u0000-\u001f\u007f]/g, "").trim();
    if (!p) continue;
    if (p[0] !== "/") p = "/" + p;
    if (p.length > 80) p = p.slice(0, 80);
    if (!out.includes(p)) out.push(p);
    if (out.length >= 30) break;
  }
  return out;
}

const excludeRegex = new Map();
function excludeRe(pattern) {
  let re = excludeRegex.get(pattern);
  if (re) return re;
  const esc = pattern.split("*").map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*");
  re = new RegExp("^" + esc + (pattern.includes("*") ? "$" : "(?:$|[/?#])"));
  if (excludeRegex.size > 500) excludeRegex.clear();
  excludeRegex.set(pattern, re);
  return re;
}

/** 判断规范化后的页面路径是否命中站点忽略规则 */
export function isExcluded(site, path) {
  const list = site && Array.isArray(site.exclude) ? site.exclude : [];
  if (!list.length) return false;
  const p = String(path || "/");
  for (const pattern of list) if (excludeRe(pattern).test(p)) return true;
  return false;
}

/** 解析转化目标：页面（/ 开头）或事件；事件可带属性条件，写成「事件名 键=值」（如「下载 类型=PDF」） */
export function goalInfo(goal) {
  const s = String(goal == null ? "" : goal).replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if (!s) return null;
  if (s[0] === "/") return { type: "page", name: s };
  const m = /^(.+?)\s+([^\s=]{1,20})=([^=]{1,40})$/.exec(s);
  if (m && m[1].trim()) return { type: "prop", name: m[1].trim(), key: m[2], value: m[3] };
  return { type: "event", name: s };
}

/** 轻量转化目标：事件名（如「复制代码」）、带属性条件的事件（如「下载 类型=PDF」）或以 / 开头的页面路径；留空表示未设置 */
export function parseGoal(input) {
  const s = String(input == null ? "" : input).replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if (!s) return "";
  if (s[0] === "/") return normPath(s, 160) || "";
  const m = /^(.+?)\s+([^\s=]{1,20})=([^=]{1,40})$/.exec(s);
  if (m && m[1].trim() && m[1].trim().length <= 40) return (m[1].trim() + " " + m[2] + "=" + m[3]).slice(0, 80);
  return s.slice(0, 40);
}

/** 多个转化目标：数组或按行 / 分号分隔的文本，最多 5 个，自动去重 */
export function parseGoals(input) {
  const arr = Array.isArray(input) ? input : String(input == null ? "" : input).split(/[\n\r;；]+/);
  const out = [];
  for (const raw of arr) {
    const g = parseGoal(raw);
    if (!g || out.includes(g)) continue;
    out.push(g);
    if (out.length >= 5) break;
  }
  return out;
}

/** 转化漏斗：2–6 步，每步是事件名或以 / 开头的页面路径；不足 2 步则视为未设置 */
export function parseFunnel(input) {
  const arr = Array.isArray(input) ? input : String(input == null ? "" : input).split(/[\n\r]+/);
  const out = [];
  for (const raw of arr) {
    const s = String(raw == null ? "" : raw).replace(/[\u0000-\u001f\u007f]/g, "").trim();
    if (!s) continue;
    const step = s[0] === "/" ? normPath(s, 160) : cleanEventName(s);
    if (!step) continue;
    out.push(step);
    if (out.length >= 6) break;
  }
  return out.length >= 2 ? out : [];
}

/** 漏斗匹配方式：order（按顺序，默认）/ flex（只要求首步与末步）/ strict（每一步严格连续出现） */
export function parseFunnelMode(input, legacyFlex) {
  const v = String(input == null ? "" : input).trim().toLowerCase();
  if (v === "flex" || v === "strict") return v;
  if (input == null && legacyFlex === true) return "flex";
  return "order";
}

/** 读取站点的漏斗匹配方式（兼容旧的 funnelFlex 布尔字段） */
export function funnelModeOf(site) {
  if (site && site.funnelMode === "strict") return "strict";
  if (site && (site.funnelMode === "flex" || site.funnelFlex === true)) return "flex";
  return "order";
}

/** 页面别名：接受对象或「路径 = 名称」文本行；最多 30 条，名称 ≤ 40 字 */
export function parseLabels(input) {
  const out = {};
  const add = (rawKey, rawVal) => {
    let k = String(rawKey == null ? "" : rawKey).replace(/[\u0000-\u001f\u007f]/g, "").trim();
    const v = String(rawVal == null ? "" : rawVal).replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 40);
    if (!k || !v) return;
    if (k[0] !== "/") k = "/" + k;
    if (k.length > 160) return;
    const n = Object.keys(out).length;
    if (n >= 30 && !(k in out)) return;
    out[k] = v;
  };
  if (input && typeof input === "object" && !Array.isArray(input)) {
    for (const [k, v] of Object.entries(input)) add(k, v);
  } else {
    for (const line of String(input == null ? "" : input).split(/[\n\r;；]+/)) {
      const raw = line.trim();
      if (!raw) continue;
      const i = raw.indexOf("=");
      if (i < 0) continue;
      add(raw.slice(0, i), raw.slice(i + 1));
    }
  }
  return out;
}

/** 页面分组规则：接受 [{ p, n }] 或「规则 = 分组名」文本行；最多 20 条，分组名 ≤ 20 字 */
export function parseGroups(input) {
  let list = [];
  if (typeof input === "string") {
    for (const raw of input.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      const i = line.indexOf("=");
      if (i <= 0) continue;
      list.push({ p: line.slice(0, i).trim(), n: line.slice(i + 1).trim() });
    }
  } else if (Array.isArray(input)) {
    for (const it of input) {
      if (!it || typeof it !== "object") continue;
      list.push({ p: it.p != null ? it.p : it.path, n: it.n != null ? it.n : it.name });
    }
  }
  const out = [];
  const seen = new Set();
  for (const it of list) {
    const p = String(it.p == null ? "" : it.p).replace(/\s+/g, "").slice(0, 80);
    const n = String(it.n == null ? "" : it.n).replace(/\s+/g, " ").trim().slice(0, 20);
    if (!p || !n || p[0] !== "/" || seen.has(p + "\t" + n)) continue;
    seen.add(p + "\t" + n);
    out.push({ p, n });
    if (out.length >= 20) break;
  }
  return out;
}

/** 数据保留天数：0 表示永久保留；其余只接受 30–3650 天，非法值按 0 处理 */
export function parseRetention(input) {
  const n = Number(input);
  if (!Number.isFinite(n)) return 0;
  const d = Math.trunc(n);
  if (d === 0) return 0;
  if (d < 30 || d > 3650) return 0;
  return d;
}

/** 规范化跨域来源（scheme://host[:port]），非法返回空串；* 表示允许所有来源 */
export function normalizeOrigin(raw) {
  const s = String(raw == null ? "" : raw).trim();
  if (!s) return "";
  if (s === "*") return "*";
  try {
    const u = new URL(s);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    if (u.username || u.password) return "";
    return (u.protocol + "//" + u.host).toLowerCase();
  } catch (err) {
    return "";
  }
}

/** 只读 API 跨域白名单：数组或按行 / 逗号分隔的文本，最多 10 条 */
export function parseCors(input) {
  const arr = Array.isArray(input) ? input : String(input == null ? "" : input).split(/[\n\r,，;；]+/);
  const out = [];
  for (const raw of arr) {
    const o = normalizeOrigin(raw);
    if (!o || out.includes(o)) continue;
    out.push(o);
    if (out.length >= 10) break;
  }
  return out;
}

/** 请求 Origin 是否在站点的跨域白名单内；允许时返回响应要带的 Origin 值 */
export function corsAllowed(site, origin) {
  const o = normalizeOrigin(origin);
  if (!o) return "";
  const list = site && Array.isArray(site.cors) ? site.cors : [];
  if (!list.length) return "";
  if (list.includes("*") || list.includes(o)) return o;
  return "";
}

/** 保存的视图：每项 { name, days, from, to, cmpFrom, cmpTo }，最多 8 个；from/to 成对合法时按自定义区间，否则按 days（1/7/30/90，缺省 7） */
export function parseViews(input) {
  const out = [];
  if (!Array.isArray(input)) return out;
  const spanOf = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000) + 1;
  for (const it of input) {
    if (out.length >= 8) break;
    if (!it || typeof it !== "object") continue;
    const name = String(it.name == null ? "" : it.name).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 16);
    if (!name || out.some((v) => v.name === name)) continue;
    let from = "";
    let to = "";
    if (isoDateOk(it.from) && isoDateOk(it.to) && it.from <= it.to) {
      const span = spanOf(it.from, it.to);
      if (span >= 1 && span <= 90) {
        from = it.from;
        to = it.to;
      }
    }
    let cmpFrom = "";
    let cmpTo = "";
    if (isoDateOk(it.cmpFrom) && isoDateOk(it.cmpTo) && it.cmpFrom <= it.cmpTo) {
      const span = spanOf(it.cmpFrom, it.cmpTo);
      if (span >= 1 && span <= 90) {
        cmpFrom = it.cmpFrom;
        cmpTo = it.cmpTo;
      }
    }
    const d = parseInt(it.days, 10);
    const days = from ? spanOf(from, to) : [1, 7, 30, 90].includes(d) ? d : 7;
    out.push({ name, days, from, to, cmpFrom, cmpTo });
  }
  return out;
}

/** 事件标注：接受 [{ d, t }] 或「YYYY-MM-DD = 文字」文本行；最多 20 条，文字 ≤ 60 字 */
export function parseNotes(input) {
  const out = [];
  const add = (rawD, rawT) => {
    const d = String(rawD == null ? "" : rawD).trim();
    const t = String(rawT == null ? "" : rawT).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
    if (!isoDateOk(d) || !t) return;
    if (out.some((n) => n.d === d && n.t === t)) return;
    if (out.length >= 20) return;
    out.push({ d, t });
  };
  if (Array.isArray(input)) {
    for (const item of input) if (item && typeof item === "object") add(item.d, item.t);
  } else {
    for (const line of String(input == null ? "" : input).split(/[\n\r;；]+/)) {
      const raw = line.trim();
      if (!raw) continue;
      const m = /^(\d{4}-\d{2}-\d{2})\s*(?:[=：:]\s*|\s+)(.+)$/.exec(raw);
      if (m) add(m[1], m[2]);
    }
  }
  out.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
  return out;
}

/** Webhook 地址：只接受 https，拒绝账号密码、IP 字面量与内网主机名，最多 500 字 */
export function normalizeWebhookUrl(raw) {
  const s = String(raw == null ? "" : raw).trim();
  if (!s || s.length > 500) return "";
  let u;
  try { u = new URL(s); } catch (err) { return ""; }
  if (u.protocol !== "https:") return "";
  if (u.username || u.password) return "";
  const host = u.hostname.toLowerCase();
  if (!host || host.length > 120) return "";
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".localhost")) return "";
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":") || host.startsWith("[")) return "";
  if (!HOST_RE.test(host)) return "";
  u.hash = "";
  return u.href;
}

/** 异常提醒 Webhook 配置：{ url, type }；type 为 auto / wecom / feishu / dingtalk / json */
export function parseHook(rawUrl, rawType) {
  const url = normalizeWebhookUrl(rawUrl);
  if (!url) return null;
  const t = String(rawType || "").toLowerCase();
  const type = ["wecom", "feishu", "dingtalk", "json"].includes(t) ? t : "auto";
  return { url, type };
}

/** 屏幕宽度（像素）归档：xs 小屏手机 / sm 手机 / md 平板 / lg 笔记本 / xl 桌面 / xxl 大屏 */
export function screenBucket(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return "";
  if (n < 480) return "xs";
  if (n < 768) return "sm";
  if (n < 1024) return "md";
  if (n < 1440) return "lg";
  if (n < 1920) return "xl";
  return "xxl";
}

/** 浏览器语言标签：小写、下划线转连字符，只接受「语言」或「语言-地区」形式 */
export function cleanLang(raw) {
  if (raw == null) return "";
  const s = String(raw).trim().toLowerCase().replace(/_/g, "-").slice(0, 16);
  if (!/^[a-z]{2,3}(-[a-z0-9]{2,8})?$/.test(s)) return "";
  return s;
}

/* ---------- 流量渠道归类（按来源与 utm 媒介） ---------- */

const SEARCH_HOSTS = ["baidu.com", "bing.com", "sogou.com", "so.com", "sm.cn", "duckduckgo.com", "yandex.ru", "yandex.com", "search.brave.com", "ecosia.org", "naver.com", "yahoo.com", "startpage.com"];
const SOCIAL_HOSTS = ["zhihu.com", "weibo.com", "weibo.cn", "xiaohongshu.com", "xhslink.com", "douyin.com", "tiktok.com", "mp.weixin.qq.com", "weixin.qq.com", "t.me", "telegram.me", "twitter.com", "x.com", "facebook.com", "instagram.com", "reddit.com", "bilibili.com", "douban.com", "linkedin.com", "youtube.com", "juejin.cn", "csdn.net"];

function hostIn(host, list) {
  for (const h of list) if (host === h || host.endsWith("." + h)) return true;
  return false;
}

/* AI 助手 / AI 搜索来源：从 AI 回答里的链接点进来的访问单独归类（参考 Plausible / Fathom 的 AI 来源统计） */
const AI_HOSTS = [
  "chatgpt.com", "chat.openai.com", "openai.com", "perplexity.ai", "pplx.ai", "claude.ai", "claude.com",
  "gemini.google.com", "bard.google.com", "aistudio.google.com",
  "copilot.microsoft.com", "copilot.cloud.microsoft", "copilot.github.com",
  "doubao.com", "kimi.com", "kimi.moonshot.cn", "moonshot.cn", "deepseek.com", "yuanbao.tencent.com",
  "metaso.cn", "tongyi.aliyun.com", "tongyi.com", "yiyan.baidu.com", "chatglm.cn", "z.ai", "chat.z.ai",
  "xinghuo.xfyun.cn", "poe.com", "grok.com", "x.ai", "chat.mistral.ai", "mistral.ai", "meta.ai",
  "manus.im", "coze.cn", "coze.com",
];

/** 是否为 AI 助手 / AI 搜索来源（按来源域名判断，忽略 www. 前缀） */
export function isAiHost(ref) {
  const host = String(ref || "").toLowerCase().replace(/^www\./, "").trim();
  if (!host || host === "direct") return false;
  return hostIn(host, AI_HOSTS);
}

/** 把一次页面浏览归到渠道：direct 直接访问 / search 搜索引擎 / social 社交媒体 / paid 付费推广 / email 邮件营销 / ai AI 助手 / referral 外部链接 */
export function channelOf(ref, campaign) {
  const r = String(ref || "").toLowerCase();
  const c = String(campaign || "").toLowerCase();
  if (c) {
    if (/(^|[\s/])(cpc|ppc|paid|paidsearch|paid_search|display|banner|sem)([\s/]|$)/.test(c)) return "paid";
    if (/(^|[\s/])(email|newsletter|邮件)([\s/]|$)/.test(c)) return "email";
    if (/(^|[\s/])social([\s/]|$)/.test(c)) return "social";
    if (/(^|[\s/])referral([\s/]|$)/.test(c) && (!r || r === "direct")) return "referral";
  }
  if (!r || r === "direct") return "direct";
  const host = r.replace(/^www\./, "");
  if (hostIn(host, AI_HOSTS)) return "ai";
  if (hostIn(host, SEARCH_HOSTS) || /(^|\.)google\.[a-z.]+$/.test(host)) return "search";
  if (hostIn(host, SOCIAL_HOSTS)) return "social";
  return "referral";
}

/* ---------- 请求来源、IP、UA ---------- */

export function requestHost(request) {
  const origin = request.headers.get("origin") || "";
  if (origin && origin !== "null") {
    try {
      return new URL(origin).host.toLowerCase().replace(/:\d+$/, "");
    } catch (err) {
      /* ignore */
    }
  }
  const ref = request.headers.get("referer") || "";
  if (ref) {
    try {
      return new URL(ref).host.toLowerCase().replace(/:\d+$/, "");
    } catch (err) {
      /* ignore */
    }
  }
  return "";
}

export function hostAllowed(site, host) {
  if (!host) return false;
  const domains = site.domains || [];
  for (const d of domains) {
    if (d === "*") return true;
    if (d.startsWith("*.")) {
      const base = d.slice(2);
      if (host === base || host.endsWith("." + base)) return true;
    } else if (host === d) {
      return true;
    }
  }
  return false;
}

export function clientIp(request) {
  const h = request.headers;
  const direct = h.get("eo-connecting-ip") || h.get("eo-client-ip") || h.get("x-real-ip") || "";
  if (direct.trim()) return direct.trim();
  const xff = h.get("x-forwarded-for") || "";
  if (xff) return xff.split(",")[0].trim();
  return "";
}

function pickGeo(o) {
  if (!o || typeof o !== "object") return "";
  const keys = ["countryCode", "country_code", "country", "CountryCode", "Country", "countryCodeIso", "countryIso", "isoCode"];
  for (const k of keys) {
    const v = o[k];
    if (typeof v === "string" && /^[A-Za-z]{2}/.test(v.trim())) return v.trim().toUpperCase().slice(0, 8);
  }
  return "";
}

function parseGeo(value) {
  if (!value) return "";
  if (typeof value === "object") return pickGeo(value);
  const s = String(value).trim();
  if (!s || s === "[object Object]") return "";
  if (s.startsWith("{")) {
    try { return pickGeo(JSON.parse(s)); } catch (err) { return ""; }
  }
  if (/^[A-Za-z]{2}(-[A-Za-z0-9]{1,4})?$/.test(s)) return s.toUpperCase();
  const m = /["']?(?:countryCode|country_code|country)["']?\s*[:=]\s*["']?([A-Za-z]{2})\b/i.exec(s);
  return m ? m[1].toUpperCase() : "";
}

export function clientCountry(request) {
  const h = request.headers;
  // EdgeOne Pages Functions 会把地理位置放在 eo-connecting-geo 里（对象或 JSON 字符串）
  let geo = "";
  try {
    geo = parseGeo(h.get("eo-connecting-geo"));
  } catch (err) {
    geo = "";
  }
  if (geo) return geo;
  // 个别运行时把 geo 挂在 request.eo.geo 上
  try {
    const eo = (request).eo;
    const g = eo && eo.geo;
    if (g) {
      const fromEo = pickGeo(g);
      if (fromEo) return fromEo;
    }
  } catch (err) {
    /* ignore */
  }
  const keys = [
    "eo-ip-country",
    "eo-country",
    "eo-client-country",
    "eo-location-country",
    "x-eo-country",
    "x-country-code",
    "x-ip-country",
    "x-geo-country",
  ];
  for (const k of keys) {
    const v = h.get(k);
    if (v && /^[A-Za-z]{2}(-[A-Za-z0-9]{1,4})?$/.test(v.trim())) return v.trim().toUpperCase().slice(0, 8);
  }
  return "";
}

/* 浏览器时区 → 国家/地区代码（粗粒度推断，仅用于地区分布；不保存时区本身） */
const TZ_COUNTRY = {
  "Asia/Shanghai": "CN", "Asia/Chongqing": "CN", "Asia/Harbin": "CN", "Asia/Urumqi": "CN", "Asia/Kashgar": "CN", "PRC": "CN",
  "Asia/Hong_Kong": "HK", "Asia/Macau": "MO", "Asia/Taipei": "TW",
  "Asia/Tokyo": "JP", "Asia/Seoul": "KR", "Asia/Singapore": "SG", "Asia/Kuala_Lumpur": "MY", "Asia/Bangkok": "TH",
  "Asia/Ho_Chi_Minh": "VN", "Asia/Saigon": "VN", "Asia/Jakarta": "ID", "Asia/Manila": "PH", "Asia/Kolkata": "IN",
  "Asia/Calcutta": "IN", "Asia/Dubai": "AE", "Asia/Karachi": "PK", "Asia/Dhaka": "BD", "Asia/Jerusalem": "IL",
  "Asia/Istanbul": "TR", "Europe/Istanbul": "TR",
  "Europe/London": "GB", "Europe/Dublin": "IE", "Europe/Paris": "FR", "Europe/Berlin": "DE", "Europe/Madrid": "ES",
  "Europe/Rome": "IT", "Europe/Amsterdam": "NL", "Europe/Brussels": "BE", "Europe/Zurich": "CH", "Europe/Vienna": "AT",
  "Europe/Stockholm": "SE", "Europe/Oslo": "NO", "Europe/Copenhagen": "DK", "Europe/Helsinki": "FI", "Europe/Warsaw": "PL",
  "Europe/Prague": "CZ", "Europe/Lisbon": "PT", "Europe/Athens": "GR", "Europe/Moscow": "RU", "Europe/Kiev": "UA", "Europe/Kyiv": "UA",
  "America/New_York": "US", "America/Chicago": "US", "America/Denver": "US", "America/Los_Angeles": "US", "America/Phoenix": "US",
  "America/Anchorage": "US", "Pacific/Honolulu": "US", "America/Toronto": "CA", "America/Vancouver": "CA", "America/Edmonton": "CA",
  "America/Mexico_City": "MX", "America/Sao_Paulo": "BR", "America/Argentina/Buenos_Aires": "AR", "America/Santiago": "CL",
  "Africa/Cairo": "EG", "Africa/Johannesburg": "ZA", "Australia/Sydney": "AU", "Australia/Melbourne": "AU", "Australia/Brisbane": "AU",
  "Australia/Perth": "AU", "Pacific/Auckland": "NZ",
};

export function countryFromTz(tz) {
  const s = String(tz || "").trim();
  if (!s || s.length > 64) return "";
  return TZ_COUNTRY[s] || "";
}

export const BOT_RE =
  /bot\b|bot[/-]|crawl|spider|slurp|archiver|bingpreview|facebookexternalhit|embedly|quora link preview|pinterest|bitlybot|vkshare|whatsapp|telegrambot|curl\/|wget\/|python-requests|python-urllib|python-httpx|aiohttp|httpx|go-http-client|java\/|okhttp|axios\/|node-fetch|undici|got\s*\(|postman|insomnia|libwww|headlesschrome|phantomjs|puppeteer|playwright|selenium|lighthouse|pagespeed|gtmetrix|pingdom|uptime|statuscake|newrelic|datadog|monitor|preview|scrapy|semrush|ahrefs|mj12|majestic|bytespider|petalbot|yandex|baiduspider|sogou web spider|360spider|yisouspider|applebot|duckduckbot|slackbot|discordbot|twitterbot|linkedinbot|skypeuripreview|feedfetcher|mediapartners|adsbot|google web preview|bingbot|msnbot|qwantify|seznam|exabot|ia_archiver/i;

export function isBot(ua) {
  const s = String(ua || "").trim();
  if (!s) return true;
  if (s.length < 12) return true;
  return BOT_RE.test(s);
}

/** 从 UA 判断设备、浏览器、系统（返回值均为稳定的英文 key，界面负责显示中文） */
export function parseUa(ua) {
  const s = String(ua || "");
  let d = "desktop";
  if (/iPad|Tablet|PlayBook|Silk|Kindle|(Android(?!.*Mobile))/i.test(s)) d = "tablet";
  else if (/Mobi|iPhone|iPod|Android.*Mobile|Windows Phone|HarmonyOS.*Mobile/i.test(s)) d = "mobile";

  let b = "other";
  if (/MicroMessenger/i.test(s)) b = "wechat";
  else if (/MQQBrowser|QQBrowser|QQ\//i.test(s)) b = "qq";
  else if (/Quark\//i.test(s)) b = "quark";
  else if (/QihooBrowser|360SE|360EE|360Browser/i.test(s)) b = "360";
  else if (/Metasr|SogouMobileBrowser|Sogou/i.test(s)) b = "sogou";
  else if (/EdgA?\//i.test(s) || /EdgiOS\//i.test(s)) b = "edge";
  else if (/OPR\/|Opera/i.test(s)) b = "opera";
  else if (/Firefox\/|FxiOS\//i.test(s)) b = "firefox";
  else if (/CriOS\/|Chrome\/|Chromium\//i.test(s)) b = "chrome";
  else if (/Version\/.*Safari\//i.test(s) || /Safari\//.test(s) && !/Chrome|Android/.test(s)) b = "safari";
  else if (/MSIE |Trident\//i.test(s)) b = "ie";

  let o = "other";
  if (/HarmonyOS|OpenHarmony/i.test(s)) o = "harmony";
  else if (/Windows NT|Windows Phone/i.test(s)) o = "windows";
  else if (/iPhone|iPad|iPod/i.test(s)) o = "ios";
  else if (/Android/i.test(s)) o = "android";
  else if (/Macintosh|Mac OS X/i.test(s)) o = "macos";
  else if (/CrOS/i.test(s)) o = "chromeos";
  else if (/Linux/i.test(s)) o = "linux";

  return { d, b, o };
}

/* ---------- 页面路径、来源域名、访客标识 ---------- */

const NOISE_PARAMS = new Set([
  "fbclid", "gclid", "msclkid", "yclid", "igshid", "spm", "mc_cid", "mc_eid",
  "share_token", "share_from", "share_source", "from_source", "_hsenc", "_hsmi", "__hssc", "__hstc", "__hsfp",
]);

export function normPath(raw, maxLen = 160) {
  let s = String(raw == null ? "" : raw).trim();
  if (!s) return null;
  s = s.split("#")[0];
  let u;
  try {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) u = new URL(s);
    else u = new URL(s.startsWith("/") ? s : "/" + s, "https://place.invalid");
  } catch (err) {
    return null;
  }
  let pathname = u.pathname || "/";
  if (!pathname.startsWith("/")) pathname = "/" + pathname;
  if (pathname.endsWith("/index.html")) pathname = pathname.slice(0, -"index.html".length) || "/";
  const keep = [];
  for (const [k, v] of u.searchParams.entries()) {
    const lk = k.toLowerCase();
    if (lk.startsWith("utm_") || NOISE_PARAMS.has(lk)) continue;
    keep.push([k, String(v).slice(0, 80)]);
  }
  keep.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  let out = pathname;
  if (keep.length) {
    const qs = keep.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
    out += "?" + qs;
  }
  if (out.length > maxLen) out = out.slice(0, maxLen);
  return out;
}

function sameSiteHost(site, host) {
  const raw = String(host || "").toLowerCase().replace(/:\d+$/, "");
  if (!raw) return false;
  const bare = raw.replace(/^www\./, "");
  for (const d of site.domains || []) {
    const base = d.startsWith("*.") ? d.slice(2) : d;
    if (base === "*") return true;
    for (const h of [raw, bare]) {
      if (h === base || h.endsWith("." + base)) return true;
    }
  }
  return false;
}

export function refHost(raw, site) {
  let s = String(raw || "").trim();
  if (!s) return "";
  try {
    const u = new URL(s);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    if (sameSiteHost(site, u.host)) return "";
    let host = u.host.toLowerCase().replace(/:\d+$/, "").replace(/^www\./, "");
    if (!host || host.length > 80) return "";
    if (hostAllowed(site, host)) return "";
    return host;
  } catch (err) {
    return "";
  }
}

/** 从页面原始地址解析推广渠道（utm_source / utm_medium / utm_campaign），返回归类用的展示串 */
export function utmOf(raw, maxLen = 96) {
  const s = String(raw == null ? "" : raw).trim();
  if (!s) return "";
  let u;
  try {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) u = new URL(s);
    else u = new URL(s.startsWith("/") ? s : "/" + s, "https://place.invalid");
  } catch (err) {
    return "";
  }
  const pick = (name) => {
    for (const [k, v] of u.searchParams.entries()) {
      if (k.toLowerCase() !== name) continue;
      const clean = String(v || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
      if (clean && !/^[\s\/]+$/.test(clean)) return clean.slice(0, 40);
    }
    return "";
  };
  const parts = [pick("utm_source"), pick("utm_medium"), pick("utm_campaign")].filter(Boolean);
  if (!parts.length) return "";
  const out = parts.join(" / ");
  return out.length > maxLen ? out.slice(0, maxLen) : out;
}

/** 从页面地址里提取站内搜索词：识别常见搜索参数（q / wd / keyword / kw / query / search / s），取第一个有效值 */
export function searchTermOf(raw, maxLen = 40) {
  const s = String(raw == null ? "" : raw).trim();
  if (!s) return "";
  let u;
  try {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) u = new URL(s);
    else u = new URL(s.startsWith("/") ? s : "/" + s, "https://place.invalid");
  } catch (err) {
    return "";
  }
  for (const k of ["q", "wd", "keyword", "keywords", "kw", "query", "search", "s"]) {
    const v = u.searchParams.get(k);
    if (v == null) continue;
    const t = String(v).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
    if (t.length < 2) continue;
    return t.slice(0, maxLen);
  }
  return "";
}

export function cleanEventName(raw) {
  const s = String(raw == null ? "" : raw).replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if (!s) return "";
  return s.slice(0, 40);
}

/* ---------- 管理员鉴权 ---------- */

export async function adminDenied(request, env, bodyToken) {
  const header = request.headers.get("authorization") || "";
  let token = "";
  if (/^Bearer\s+/i.test(header)) token = header.replace(/^Bearer\s+/i, "").trim();
  if (!token) token = String(bodyToken || request.headers.get("x-admin-token") || "");
  if (!token) return "请先登录。";

  // 会话 token：账号登录后签发，改密码后旧 token 自动失效
  const db = getDb();
  const auth = await readAuth(db);
  let payload = verifySessionToken(auth, env, token);
  if (!payload) {
    const fresh = await readAuth(db, { refresh: true });
    if (fresh && fresh !== auth) payload = verifySessionToken(fresh, env, token);
  }
  if (payload) return null;

  if (!auth) return "还没有设置管理员账号，请先在页面上完成初始化。";
  return "登录已过期，请重新登录。";
}
