/* 观潮 · 正式版仓库本地预览用的轻量示例数据（只写入内存 Blob，不会上传或落盘）
   与演示版 _demo.js 的作用相同：给 npm run preview / npm run e2e 提供一份可看的看板数据。 */
import { dateKeyInTz, hourInTz, shiftDate, channelOf } from "../cloud-functions/api/_core.js";
import { aggregate } from "../cloud-functions/api/_agg.js";

const TZ = "Asia/Shanghai";
const SITE = "preview";
const PAGES = ["/", "/posts/weather-page", "/posts/toolbox", "/posts/2026-review", "/archive"];
const REFS = ["", "baidu.com", "zhihu.com", "", "www.google.com", ""];
const DEVICES = [
  { d: "desktop", b: "chrome", o: "windows", w: 0.5 },
  { d: "mobile", b: "safari", o: "ios", w: 0.36 },
  { d: "desktop", b: "edge", o: "windows", w: 0.09 },
  { d: "tablet", b: "chrome", o: "android", w: 0.05 },
];
const EVENTS = ["复制代码", "切换主题", "表单提交 · 留言"];

function rng32(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
function pick(rng, list) {
  return list[Math.floor(rng() * list.length)];
}
function clientOf(rng) {
  let r = rng();
  for (const c of DEVICES) {
    if (r < c.w) return c;
    r -= c.w;
  }
  return DEVICES[0];
}
function hex(rng) {
  let s = "";
  const chars = "0123456789abcdef";
  for (let i = 0; i < 12; i++) s += chars[Math.floor(rng() * 16)];
  return s;
}

function eventsForDay(rng, dayOffset, today) {
  const date = shiftDate(today, -dayOffset);
  const [y, m, d] = date.split("-").map(Number);
  const dayStart = Date.UTC(y, m - 1, d, -8, 0, 0); // 上海 00:00
  const events = [];
  const nSessions = 26 + Math.round(rng() * 16);
  for (let i = 0; i < nSessions; i++) {
    const c = clientOf(rng);
    const vid = hex(rng);
    const ref = pick(rng, REFS);
    const startHour = 8 + Math.floor(rng() * 13);
    let t = dayStart + startHour * 3600000 + Math.floor(rng() * 50) * 60000;
    let page = pick(rng, PAGES);
    const steps = 1 + Math.floor(rng() * 4);
    for (let k = 0; k < steps; k++) {
      const h = hourInTz(t, TZ);
      const ev = {
        t, k: "p", p: page, r: k === 0 ? ref : "", d: c.d, b: c.b, o: c.o, c: "CN", h, v: vid,
      };
      events.push(ev);
      if (k === 0 && rng() < 0.15) events.push({ t: t + 2500, k: "g", p: page, sd: 25 + Math.floor(rng() * 4) * 25, ed: 10 + Math.floor(rng() * 120), d: c.d, b: c.b, o: c.o, h, v: vid });
      if (rng() < 0.24) {
        const name = page === "/" ? "切换主题" : pick(rng, ["复制代码", "表单提交 · 留言"]);
        events.push({ t: t + 4500, k: "e", e: name, p: page, a: name === "复制代码" ? { lang: rng() < 0.5 ? "zh" : "en" } : null, d: c.d, b: c.b, o: c.o, c: "CN", h, v: vid });
      }
      page = pick(rng, PAGES);
      t += 30000 + Math.floor(rng() * 120000);
    }
    if (rng() < 0.3) {
      const ttfb = Math.round(120 + rng() * 500);
      const lcp = ttfb + 400 + Math.round(rng() * 1800);
      events.push({
        t: t + 1500, k: "v", p: "/", ttfb, dcl: ttfb + 300, load: lcp + 300, lcp, fcp: ttfb + 180 + Math.round(rng() * 500), cls: Math.round(rng() * 0.12 * 1000) / 1000,
        d: c.d, b: c.b, o: c.o, h: hourInTz(t + 1500, TZ), v: vid,
      });
    }
  }
  if (rng() < 0.8) {
    events.push({ t: dayStart + 13 * 3600000, k: "x", p: "/posts/weather-page", m: "TypeError: Failed to fetch", rel: "v1.4.0", env: "production", d: "desktop", b: "chrome", o: "windows", h: 13, v: hex(rng) });
  }
  if (rng() < 0.6) {
    events.push({ t: dayStart + 16 * 3600000, k: "f", f: "rage", el: "按钮 复制代码", p: "/posts/weather-page", d: "mobile", b: "safari", o: "ios", h: 16, v: hex(rng) });
  }
  return events;
}

export async function seedPreview(db, now = Date.now()) {
  const today = dateKeyInTz(now, TZ);
  const firstDate = shiftDate(today, -7);
  const site = {
    id: SITE,
    name: "预览站点",
    domains: ["preview.local"],
    tz: TZ,
    public: false,
    goal: "复制代码",
    goals: ["复制代码", "/posts/toolbox", "切换主题"],
    funnel: ["/", "/posts/weather-page", "复制代码"],
    funnelMode: "flex",
    groups: [
      { p: "/posts", n: "文章" },
      { p: "/archive", n: "归档" },
    ],
    labels: {
      "/": "首页",
      "/posts/weather-page": "天气页实践",
      "/posts/toolbox": "工具箱介绍",
      "/posts/2026-review": "2026 年终回顾",
      "/archive": "归档",
    },
    notes: [{ d: shiftDate(firstDate, 2), t: "发布新文章" }],
    views: [
      { name: "近 7 天对比首日", days: 7, from: shiftDate(today, -6), to: today, cmpFrom: shiftDate(today, -7), cmpTo: shiftDate(today, -7) },
      { name: "今日对比 4 天前", days: 1, from: "", to: "", cmpFrom: shiftDate(today, -4), cmpTo: shiftDate(today, -4) },
    ],
    createdAt: now - 8 * 86400000,
    updatedAt: now,
  };
  await db.setJSON(`meta/site/${SITE}.json`, site);

  const rng = rng32(20261226);
  let todayEvents = [];
  for (let off = 7; off >= 1; off--) {
    const date = shiftDate(today, -off);
    const events = eventsForDay(rng, off, today);
    const agg = aggregate(events, { siteId: SITE, date, scope: "day" });
    agg.final = true;
    await db.setJSON(`agg/${SITE}/${date}.json`, agg);
  }
  todayEvents = eventsForDay(rng, 0, today);
  // 今天的事件按真实时刻分摊到最近几个小时，方便看「实时动态」
  for (let i = 0; i < todayEvents.length; i++) {
    const ev = { ...todayEvents[i] };
    if (i % 2 === 0 && ev.t > now - 3600000) ev.t = now - Math.floor(rng() * 3000000);
    const h = hourInTz(ev.t, TZ);
    ev.h = h;
    ev.v = ev.v || hex(rng);
    ev.r = ev.r || "";
    const key = `ev/${SITE}/${today}/${String(h).padStart(2, "0")}/${String(i).padStart(6, "0")}.json`;
    await db.setJSON(key, ev);
  }
  return { site: SITE, days: 7, todayEvents: todayEvents.length };
}
