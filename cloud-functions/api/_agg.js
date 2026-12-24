import { dateKeyInTz, hourInTz, shiftDate, DEFAULT_TZ } from "./_core.js";

/* 观潮 · 聚合与读取：事件（ev/…）→ 小时/日聚合（hour/agg/…）→ 接口返回 */

export const SESSION_GAP_MS = 30 * 60 * 1000;
export const VISITOR_CAP = 5000;
export const RANGE_DAYS_MAX = 90;

const MAP_LIMITS = {
  pages: 80,
  entries: 40,
  exits: 40,
  refs: 60,
  devices: 12,
  browsers: 20,
  os: 20,
  countries: 80,
  events: 40,
};
const MAP_NAMES = Object.keys(MAP_LIMITS);

export function emptyAgg(siteId, date, scope, hour) {
  const agg = {
    v: 1,
    site: siteId,
    date,
    scope,
    pv: 0,
    sessions: 0,
    bounces: 0,
    dur: 0,
    visitors: [],
    visitorsOverflow: 0,
    hours: new Array(24).fill(0),
    pages: {},
    entries: {},
    exits: {},
    refs: {},
    devices: {},
    browsers: {},
    os: {},
    countries: {},
    events: {},
  };
  if (scope === "hour") agg.hour = hour;
  return agg;
}

function inc(map, key, n = 1) {
  const k = key == null ? "" : String(key);
  if (!k) return;
  map[k] = (map[k] || 0) + n;
}

export function uvOf(agg) {
  if (!agg) return 0;
  return (agg.visitors ? agg.visitors.length : 0) + (agg.visitorsOverflow || 0);
}

function trimMap(map, limit) {
  const entries = Object.entries(map);
  if (entries.length <= limit) return map;
  entries.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const out = {};
  for (let i = 0; i < limit; i++) out[entries[i][0]] = entries[i][1];
  return out;
}

function trimAgg(agg) {
  for (const name of MAP_NAMES) agg[name] = trimMap(agg[name] || {}, MAP_LIMITS[name]);
  if (agg.visitors && agg.visitors.length > VISITOR_CAP) {
    agg.visitorsOverflow = (agg.visitorsOverflow || 0) + (agg.visitors.length - VISITOR_CAP);
    agg.visitors = agg.visitors.slice(0, VISITOR_CAP);
  }
  agg.pv = Math.round(agg.pv || 0);
  agg.sessions = Math.round(agg.sessions || 0);
  agg.bounces = Math.round(agg.bounces || 0);
  agg.dur = Math.round(agg.dur || 0);
  return agg;
}

/**
 * 把一批原始事件聚合成一个 agg。
 * 会话：同一访客 30 分钟无新浏览即断开；跳出：一次会话只看了 1 个页面。
 */
export function aggregate(events, { siteId, date, scope = "day", hour = null }) {
  const agg = emptyAgg(siteId, date, scope, hour);
  const list = events.filter((e) => e && Number.isFinite(e.t) && (e.k === "p" || e.k === "e")).sort((a, b) => a.t - b.t);
  const open = new Map();
  const seen = new Set();

  const close = (s) => {
    agg.sessions += 1;
    if (s.n === 1) agg.bounces += 1;
    const gap = Math.max(0, s.last - s.start);
    agg.dur += Math.min(gap, 4 * 60 * 60 * 1000) / 1000;
    inc(agg.exits, s.exitPath);
  };

  for (const ev of list) {
    if (ev.k === "e") {
      if (ev.e) inc(agg.events, ev.e);
      continue;
    }
    agg.pv += 1;
    const hh = Number.isInteger(ev.h) && ev.h >= 0 && ev.h < 24 ? ev.h : 0;
    agg.hours[hh] += 1;
    const p = ev.p || "/";
    inc(agg.pages, p);
    inc(agg.refs, ev.r || "direct");
    inc(agg.devices, ev.d || "other");
    inc(agg.browsers, ev.b || "other");
    inc(agg.os, ev.o || "other");
    inc(agg.countries, ev.c || "unknown");
    if (ev.v) seen.add(ev.v);

    const vid = ev.v || "anonymous";
    let s = open.get(vid);
    if (!s) {
      s = { start: ev.t, last: ev.t, n: 1, exitPath: p };
      open.set(vid, s);
      inc(agg.entries, p);
    } else if (ev.t - s.last > SESSION_GAP_MS) {
      close(s);
      s = { start: ev.t, last: ev.t, n: 1, exitPath: p };
      open.set(vid, s);
      inc(agg.entries, p);
    } else {
      s.n += 1;
      s.last = ev.t;
      s.exitPath = p;
    }
  }
  for (const s of open.values()) close(s);

  const all = Array.from(seen);
  if (all.length > VISITOR_CAP) {
    agg.visitors = all.slice(0, VISITOR_CAP);
    agg.visitorsOverflow = all.length - VISITOR_CAP;
  } else {
    agg.visitors = all;
  }
  return trimAgg(agg);
}

/** 合并若干个 agg（小时 / 多天 / 今日实时），用于 UV 跨段去重与维度求和 */
export function mergeAggs(list, { siteId, date, scope = "range" } = {}) {
  const out = emptyAgg(siteId || "", date || "", scope, null);
  if (scope === "range") delete out.hour;
  const seen = new Set();
  let overflow = 0;
  for (const a of list) {
    if (!a) continue;
    out.pv += a.pv || 0;
    out.sessions += a.sessions || 0;
    out.bounces += a.bounces || 0;
    out.dur += a.dur || 0;
    overflow += a.visitorsOverflow || 0;
    if (Array.isArray(a.visitors)) for (const v of a.visitors) seen.add(v);
    if (Array.isArray(a.hours)) for (let i = 0; i < 24; i++) out.hours[i] += a.hours[i] || 0;
    for (const name of MAP_NAMES) {
      const src = a[name];
      if (!src || typeof src !== "object") continue;
      const dst = out[name];
      for (const k in src) dst[k] = (dst[k] || 0) + src[k];
    }
  }
  out.visitors = Array.from(seen);
  out.visitorsOverflow = overflow;
  return trimAgg(out);
}

/* -------------------- 存储层 -------------------- */

function pad2(n) {
  return String(n).padStart(2, "0");
}

export function rawHourPrefix(siteId, date, hour) {
  return `ev/${siteId}/${date}/${pad2(hour)}/`;
}

export function rawDayPrefix(siteId, date) {
  return `ev/${siteId}/${date}/`;
}

export function hourKey(siteId, date, hour) {
  return `hour/${siteId}/${date}/${pad2(hour)}.json`;
}

export function hourDayPrefix(siteId, date) {
  return `hour/${siteId}/${date}/`;
}

export function aggKey(siteId, date) {
  return `agg/${siteId}/${date}.json`;
}

async function listJsonKeys(db, prefix) {
  const { blobs } = await db.list({ prefix, consistency: "strong" });
  return blobs.map((b) => b.key).filter((k) => k.endsWith(".json"));
}

async function fetchEvents(db, keys) {
  const out = [];
  const BATCH = 24;
  for (let i = 0; i < keys.length; i += BATCH) {
    const slice = keys.slice(i, i + BATCH);
    const rows = await Promise.all(
      slice.map((k) => db.get(k, { type: "json", consistency: "strong" }).catch(() => null))
    );
    for (const r of rows) if (r && typeof r === "object" && Number.isFinite(r.t)) out.push(r);
  }
  return out;
}

async function deleteKeys(db, keys) {
  const BATCH = 20;
  for (let i = 0; i < keys.length; i += BATCH) {
    await Promise.all(keys.slice(i, i + BATCH).map((k) => db.delete(k).catch(() => null)));
  }
}

/** 过去小时：读缓存或从原始事件生成并缓存 */
async function hourAgg(db, site, date, hour) {
  const key = hourKey(site.id, date, hour);
  const cached = await db.get(key, { type: "json", consistency: "strong" }).catch(() => null);
  if (cached && typeof cached === "object") return cached;
  const keys = await listJsonKeys(db, rawHourPrefix(site.id, date, hour));
  if (!keys.length) return null;
  const events = await fetchEvents(db, keys);
  if (!events.length) return null;
  const agg = aggregate(events, { siteId: site.id, date, scope: "hour", hour });
  agg.storedAt = Date.now();
  await db.setJSON(key, agg).catch(() => null);
  return agg;
}

/* 实时数据在实例内短暂缓存，避免自动刷新时反复列举事件 */
const liveCache = new Map();
const LIVE_CACHE_MS = 12 * 1000;

export function dropLiveCache(siteId) {
  for (const k of Array.from(liveCache.keys())) {
    if (!siteId || k.startsWith(siteId + "|")) liveCache.delete(k);
  }
}

/** 今天：未结束的小时用缓存聚合，当前小时直接读原始事件；返回合并后的 agg 与最近 5 分钟实时数 */
export async function liveDay(db, site, now = Date.now(), { fresh = false } = {}) {
  const tz = site.tz || DEFAULT_TZ;
  const date = dateKeyInTz(now, tz);
  const curHour = hourInTz(now, tz);
  const ck = `${site.id}|${date}`;
  const hit = liveCache.get(ck);
  if (!fresh && hit && now - hit.at < LIVE_CACHE_MS) return hit.value;

  const partials = [];
  for (let h = 0; h < curHour; h++) {
    const a = await hourAgg(db, site, date, h).catch(() => null);
    if (a) partials.push(a);
  }
  const keys = await listJsonKeys(db, rawHourPrefix(site.id, date, curHour));
  const events = keys.length ? await fetchEvents(db, keys) : [];
  if (events.length) {
    partials.push(aggregate(events, { siteId: site.id, date, scope: "hour", hour: curHour }));
  }

  const agg = mergeAggs(partials, { siteId: site.id, date, scope: "live" });
  agg.date = date;
  agg.scope = "live";
  delete agg.hour;

  const since = now - 5 * 60 * 1000;
  let pv5 = 0;
  const seen5 = new Set();
  for (const ev of events) {
    if (ev.k !== "p" || ev.t < since) continue;
    pv5 += 1;
    if (ev.v) seen5.add(ev.v);
  }
  const value = { agg, realtime: { pv: pv5, uv: seen5.size } };
  liveCache.set(ck, { at: now, value });
  return value;
}

/** 过去的某一天：有日聚合就直接用；否则从原始事件结算并落盘，再清掉明细 */
export async function finalizeDay(db, site, date) {
  const key = aggKey(site.id, date);
  const cached = await db.get(key, { type: "json", consistency: "strong" }).catch(() => null);
  if (cached && typeof cached === "object" && Number.isFinite(cached.pv)) return cached;

  const rawKeys = await listJsonKeys(db, rawDayPrefix(site.id, date));
  const hourKeys = await listJsonKeys(db, hourDayPrefix(site.id, date));
  if (!rawKeys.length && !hourKeys.length) return null;

  let agg = null;
  if (rawKeys.length) {
    const events = await fetchEvents(db, rawKeys);
    agg = aggregate(events, { siteId: site.id, date, scope: "day" });
  } else {
    const rows = await Promise.all(
      hourKeys.map((k) => db.get(k, { type: "json", consistency: "strong" }).catch(() => null))
    );
    agg = mergeAggs(rows.filter(Boolean), { siteId: site.id, date, scope: "day" });
    agg.date = date;
    agg.scope = "day";
    delete agg.hour;
  }
  agg.final = true;
  agg.closedAt = Date.now();
  await db.setJSON(key, agg).catch(() => null);
  // 明细与小时缓存清理失败不影响结果（下次仍会命中午已结算的 agg）
  await deleteKeys(db, rawKeys).catch(() => null);
  await deleteKeys(db, hourKeys).catch(() => null);
  return agg;
}

/** 只要已有聚合就不再碰明细，用于对比期（上一周期）与概览 */
export async function readDayLite(db, site, date) {
  const cached = await db.get(aggKey(site.id, date), { type: "json", consistency: "strong" }).catch(() => null);
  if (cached && typeof cached === "object" && Number.isFinite(cached.pv)) return cached;
  return null;
}

function pairs(map, limit) {
  const arr = Object.entries(map || {});
  arr.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return arr.slice(0, limit).map(([k, v]) => [k, v]);
}

function rangeShape(agg) {
  return {
    pv: agg.pv,
    uv: uvOf(agg),
    sessions: agg.sessions,
    bounces: agg.bounces,
    dur: Math.round(agg.dur),
    hours: agg.hours,
    pages: pairs(agg.pages, 50),
    entries: pairs(agg.entries, 20),
    refs: pairs(agg.refs, 30),
    devices: pairs(agg.devices, 6),
    browsers: pairs(agg.browsers, 12),
    os: pairs(agg.os, 12),
    countries: pairs(agg.countries, 20),
    events: pairs(agg.events, 20),
  };
}

/** 读取近 N 天（含今天）的完整统计与上一周期概览 */
export async function buildStats(db, site, days, now = Date.now(), { fresh = false } = {}) {
  const tz = site.tz || DEFAULT_TZ;
  const today = dateKeyInTz(now, tz);
  const dateList = [];
  for (let i = days - 1; i >= 0; i--) dateList.push(shiftDate(today, -i));
  const prevList = [];
  for (let i = days; i < days * 2; i++) prevList.push(shiftDate(today, -i));

  const live = await liveDay(db, site, now, { fresh });

  const rangeAggs = [];
  const series = [];
  for (const d of dateList) {
    let agg;
    if (d === today) agg = live.agg;
    else agg = await finalizeDay(db, site, d).catch(() => null);
    rangeAggs.push(agg);
    series.push({
      d,
      pv: agg ? agg.pv : 0,
      uv: agg ? uvOf(agg) : 0,
      sessions: agg ? agg.sessions : 0,
    });
  }
  const range = mergeAggs(rangeAggs, { siteId: site.id, date: today, scope: "range" });
  delete range.hour;

  // 上一周期：按批结算，保证「较上期」有真实可比的数据
  const prevAggs = [];
  for (let i = 0; i < prevList.length; i += 5) {
    const batch = await Promise.all(prevList.slice(i, i + 5).map((d) => finalizeDay(db, site, d).catch(() => null)));
    for (const a of batch) prevAggs.push(a);
  }
  const prevAgg = mergeAggs(prevAggs, { siteId: site.id, date: today, scope: "prev" });

  return {
    today,
    days,
    series,
    range: rangeShape(range),
    prev: {
      pv: prevAgg.pv,
      uv: uvOf(prevAgg),
      sessions: prevAgg.sessions,
      bounces: prevAgg.bounces,
      dur: Math.round(prevAgg.dur),
    },
    realtime: live.realtime,
  };
}
