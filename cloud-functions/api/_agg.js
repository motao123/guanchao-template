import { dateKeyInTz, hourInTz, shiftDate, isoDateOk, channelOf, isAiHost, DEFAULT_TZ, goalInfo, funnelModeOf } from "./_core.js";

/* 观潮 · 聚合与读取：事件（ev/…）→ 小时/日聚合（hour/agg/…）→ 接口返回 */

export const SESSION_GAP_MS = 30 * 60 * 1000;
export const VISITOR_CAP = 5000;
export const RANGE_DAYS_MAX = 90;
export const RECENT_LIMIT = 15;

/* 漏斗 / 常见路径：按天保留会话步骤序列。单日最多 JOURNEY_CAP 个会话，每个会话最多 JOURNEY_STEPS_MAX 步；
   单日最多引用 JOURNEY_TOKENS_MAX 个页面与 JOURNEY_EVENTS_MAX 个事件名；合并多天时最多保留 JOURNEY_MERGED_CAP 条并均匀抽样。 */
export const JOURNEY_CAP = 4000;
export const JOURNEY_STEPS_MAX = 16;
export const JOURNEY_TOKENS_MAX = 240;
export const JOURNEY_EVENTS_MAX = 80;
export const JOURNEY_MERGED_CAP = 8000;
export const JOURNEY_META_MAX = 240;

const DUR_BOUNDS = [10, 30, 60, 180]; // 秒：<10s / 10–29s / 30–59s / 1–3 分钟 / ≥3 分钟
const DEPTH_BOUNDS = [2, 3, 6, 11]; // 页：1 / 2 / 3–5 / 6–10 / ≥11
const LCP_BOUNDS = [1500, 2500, 4000, 6000]; // 毫秒：<1.5s / 1.5–2.5s / 2.5–4s / 4–6s / ≥6s
const TTFB_BOUNDS = [300, 800, 1800, 3000]; // 毫秒：<0.3s / 0.3–0.8s / 0.8–1.8s / 1.8–3s / ≥3s
const CLS_BOUNDS = [0.05, 0.1, 0.25]; // 布局偏移：<0.05 / 0.05–0.1 / 0.1–0.25 / ≥0.25
const FCP_BOUNDS = [1800, 3000, 4000]; // 毫秒：<1.8s / 1.8–3s / 3–4s / ≥4s
export const RETENTION_WEEKS = 8;

function clampNum(v, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.min(max, Math.max(min, n));
}

function bucketIndex(value, bounds) {
  for (let i = 0; i < bounds.length; i++) if (value < bounds[i]) return i;
  return bounds.length;
}

function normHist(arr, n) {
  const out = new Array(n).fill(0);
  if (Array.isArray(arr)) for (let i = 0; i < n; i++) out[i] = Math.max(0, Math.round(Number(arr[i]) || 0));
  return out;
}

const MAP_LIMITS = {
  pages: 80,
  entries: 40,
  exits: 40,
  refs: 60,
  aiRefs: 20,
  aiPages: 40,
  campLands: 80,
  searches: 40,
  pageCh: 240,
  pageDev: 160,
  evCh: 160,
  evDev: 120,
  evPages: 160,
  devices: 12,
  browsers: 20,
  os: 20,
  countries: 80,
  events: 40,
  props: 40,
  campaigns: 40,
  langs: 30,
  screens: 12,
  channels: 12,
  errors: 40,
  errorPages: 40,
  rageEls: 40,
  ragePages: 40,
  errRel: 20,
  errEnv: 12,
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
    aiRefs: {},
    aiPages: {},
    campLands: {},
    searches: {},
    pageCh: {},
    pageDev: {},
    evCh: {},
    evDev: {},
    evPages: {},
    devices: {},
    browsers: {},
    os: {},
    countries: {},
    events: {},
    props: {},
    campaigns: {},
    langs: {},
    screens: {},
    channels: {},
    errors: {},
    errorPages: {},
    errRel: {},
    errEnv: {},
    rageEls: {},
    ragePages: {},
    titles: {},
    durHist: [0, 0, 0, 0, 0],
    depthHist: [0, 0, 0, 0, 0],
    jpages: [],
    jevents: [],
    journeys: [],
    jrefList: [],
    jrefIdx: [],
    // 入口分群：jmetaList 为去重后的「设备\t浏览器\t系统\t地区\t渠道」，jmeta 与 journeys 一一对应
    jmetaList: [],
    jmeta: [],
    journeySkipped: 0,
    // 内容阅读（k:"g"）：滚动深度与可见阅读时长
    engN: 0,
    engSum: 0,
    sdSum: 0,
    engHist: [0, 0, 0, 0, 0],
    sdHist: [0, 0, 0, 0, 0],
    // 加载性能（k:"v"）：导航耗时、LCP 与 CLS
    perfN: 0,
    perfLcp: 0,
    perfTtfb: 0,
    perfDcl: 0,
    perfLoad: 0,
    perfCls: 0,
    perfFcp: 0,
    fcpN: 0,
    lcpHist: [0, 0, 0, 0, 0],
    ttfbHist: [0, 0, 0, 0, 0],
    clsHist: [0, 0, 0, 0],
    fcpHist: [0, 0, 0, 0],
    // 按页面的阅读与性能明细：pread[page] = [n, edSum, sdSum]；pperf[page] = [n, lcpSum, ttfbSum, lcpN]
    pread: {},
    pperf: {},
    // 页面表现：pstat[page] = [访问次数（含该页的会话）, 跳出次数, 页面停留秒数合计, 停留样本数]
    pstat: {},
    // 分群表现：segDev[device] / segCh[channel] / segX[device\tchannel] = [浏览, 访问次数, 跳出次数, 停留秒数]
    segDev: {},
    segCh: {},
    segX: {},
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

/* 按页面的阅读 / 性能明细（值为定长数值数组）：只保留合法条目，按次数降序截断 */
function trimPairMap(map, limit, width) {
  const out = {};
  if (!map || typeof map !== "object") return out;
  const entries = [];
  for (const [k, v] of Object.entries(map)) {
    if (!k || !Array.isArray(v) || v.length < width) continue;
    const arr = [];
    for (let i = 0; i < width; i++) arr.push(Math.max(0, Number(v[i]) || 0));
    if (!arr[0]) continue;
    entries.push([k, arr]);
  }
  entries.sort((a, b) => b[1][0] - a[1][0] || (a[0] < b[0] ? -1 : 1));
  for (let i = 0; i < Math.min(limit, entries.length); i++) out[entries[i][0]] = entries[i][1];
  return out;
}

function addArrMap(dst, src, width) {
  if (!src || typeof src !== "object") return;
  for (const k in src) {
    const v = src[k];
    if (!Array.isArray(v) || v.length < width) continue;
    let cur = dst[k];
    if (!cur) cur = dst[k] = new Array(width).fill(0);
    for (let i = 0; i < width; i++) cur[i] += Math.max(0, Number(v[i]) || 0);
  }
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
  // 页面标题只保留仍在热门页面里的；旧聚合没有这些字段时补默认值
  const titles = {};
  const pages = agg.pages || {};
  if (agg.titles && typeof agg.titles === "object") {
    for (const k in agg.titles) {
      const v = agg.titles[k];
      if (typeof v === "string" && v && Object.prototype.hasOwnProperty.call(pages, k)) titles[k] = v.slice(0, 80);
    }
  }
  agg.titles = titles;
  agg.durHist = normHist(agg.durHist, 5);
  agg.depthHist = normHist(agg.depthHist, 5);
  agg.jpages = Array.isArray(agg.jpages) ? agg.jpages.slice(0, JOURNEY_TOKENS_MAX) : [];
  agg.jevents = Array.isArray(agg.jevents) ? agg.jevents.slice(0, JOURNEY_EVENTS_MAX) : [];
  agg.journeys = Array.isArray(agg.journeys) ? agg.journeys.slice(0, JOURNEY_MERGED_CAP) : [];
  // 会话入口来源：jrefList 为去重后的来源列表，jrefIdx 与 journeys 一一对应（旧聚合没有这两个字段时置空）
  agg.jrefList = Array.isArray(agg.jrefList) ? agg.jrefList.filter((x) => typeof x === "string" && x).slice(0, 160) : [];
  if (Array.isArray(agg.jrefIdx) && agg.jrefIdx.length >= agg.journeys.length) {
    agg.jrefIdx = agg.journeys.map((_, i) => {
      const v = Number(agg.jrefIdx[i]);
      return Number.isInteger(v) && v >= 0 && v < agg.jrefList.length ? v : -1;
    });
  } else {
    agg.jrefIdx = [];
  }
  agg.jmetaList = Array.isArray(agg.jmetaList) ? agg.jmetaList.map((x) => (typeof x === "string" && x ? x : "")).slice(0, JOURNEY_META_MAX) : [];
  if (Array.isArray(agg.jmeta) && agg.jmeta.length >= agg.journeys.length) {
    agg.jmeta = agg.journeys.map((_, i) => {
      const v = Number(agg.jmeta[i]);
      return Number.isInteger(v) && v >= 0 && v < agg.jmetaList.length && agg.jmetaList[v] ? v : -1;
    });
  } else {
    agg.jmeta = [];
  }
  agg.journeySkipped = Math.max(0, Math.round(agg.journeySkipped || 0));
  agg.engN = Math.max(0, Math.round(agg.engN || 0));
  agg.engSum = Math.max(0, Number(agg.engSum) || 0);
  agg.sdSum = Math.max(0, Number(agg.sdSum) || 0);
  agg.engHist = normHist(agg.engHist, 5);
  agg.sdHist = normHist(agg.sdHist, 5);
  agg.perfN = Math.max(0, Math.round(agg.perfN || 0));
  agg.perfLcp = Math.max(0, Number(agg.perfLcp) || 0);
  agg.perfTtfb = Math.max(0, Number(agg.perfTtfb) || 0);
  agg.perfDcl = Math.max(0, Number(agg.perfDcl) || 0);
  agg.perfLoad = Math.max(0, Number(agg.perfLoad) || 0);
  agg.perfCls = Math.max(0, Number(agg.perfCls) || 0);
  agg.perfFcp = Math.max(0, Number(agg.perfFcp) || 0);
  agg.fcpN = Math.max(0, Math.round(agg.fcpN || 0));
  agg.lcpHist = normHist(agg.lcpHist, 5);
  agg.ttfbHist = normHist(agg.ttfbHist, 5);
  agg.clsHist = normHist(agg.clsHist, 4);
  agg.fcpHist = normHist(agg.fcpHist, 4);
  agg.pread = trimPairMap(agg.pread, 60, 3);
  agg.pperf = trimPairMap(agg.pperf, 40, 4);
  agg.pstat = trimPairMap(agg.pstat, 60, 4);
  agg.segDev = trimPairMap(agg.segDev, 12, 4);
  agg.segCh = trimPairMap(agg.segCh, 12, 4);
  agg.segX = trimPairMap(agg.segX, 36, 4);
  return agg;
}

/**
 * 把一批原始事件聚合成一个 agg。
 * 会话：同一访客 30 分钟无新浏览即断开；跳出：一次会话只看了 1 个页面。
 * 同时记录会话步骤序列（journeys，用于漏斗与常见路径）、停留/访问深度分布与页面标题。
 */
export function aggregate(events, { siteId, date, scope = "day", hour = null }) {
  const agg = emptyAgg(siteId, date, scope, hour);
  const list = events
    .filter((e) => e && Number.isFinite(e.t) && (e.k === "p" || e.k === "e" || e.k === "g" || e.k === "v" || e.k === "x" || e.k === "f"))
    .sort((a, b) => a.t - b.t);
  const open = new Map();
  const sessions = [];
  const seen = new Set();

  const close = (s) => {
    agg.sessions += 1;
    if (s.n === 1) agg.bounces += 1;
    const gap = Math.max(0, s.last - s.start);
    const sec = Math.min(gap, 4 * 60 * 60 * 1000) / 1000;
    agg.dur += sec;
    agg.durHist[bucketIndex(sec, DUR_BOUNDS)] += 1;
    agg.depthHist[bucketIndex(s.n, DEPTH_BOUNDS)] += 1;
    inc(agg.exits, s.exitPath);
    // 流量渠道按「访问」的入口来源归类（站内后续页面浏览不重复计入渠道）
    const chKey = s.ch || channelOf(s.ref, s.campaign);
    inc(agg.channels, chKey);
    // 推广落地页：带 utm 的会话记下进入时的第一个页面（按会话计数）
    if (s.campaign && s.seq && s.seq[0]) inc(agg.campLands, s.campaign + "\t" + s.seq[0]);
    // 页面表现：每个会话对访问过的页面记一次访问；只看了这一页的会话记为跳出
    if (s.pages) {
      for (const pg of s.pages) {
        let ps = agg.pstat[pg];
        if (!ps) ps = agg.pstat[pg] = [0, 0, 0, 0];
        ps[0] += 1;
        if (s.n === 1) ps[1] += 1;
      }
    }
    // 分群表现（按设备 / 按渠道 / 设备 × 渠道交叉）：按会话累计浏览、访问次数、跳出与停留
    const segKeys = [[agg.segDev, s.d || "other"], [agg.segCh, chKey], [agg.segX, (s.d || "other") + "\t" + chKey]];
    for (const [map, key] of segKeys) {
      let row = map[key];
      if (!row) row = map[key] = [0, 0, 0, 0];
      row[0] += s.n || 0;
      row[1] += 1;
      if (s.n === 1) row[2] += 1;
      row[3] += sec;
    }
  };
  const begin = (vid, ev, p) => {
    const s = {
      start: ev.t,
      last: ev.t,
      n: 1,
      exitPath: p,
      seq: [p],
      ref: ev.r || "direct",
      campaign: ev.u || "",
      ch: channelOf(ev.r || "direct", ev.u || ""),
      d: ev.d || "other",
      b: ev.b || "other",
      o: ev.o || "other",
      c: ev.c || "unknown",
      pages: new Set([p]),
      lastPageT: ev.t,
      lastPageP: p,
    };
    open.set(vid, s);
    sessions.push(s);
    inc(agg.entries, p);
    return s;
  };
  const addStep = (s, step) => {
    if (s.seq.length >= JOURNEY_STEPS_MAX) return;
    if (s.seq[s.seq.length - 1] !== step) s.seq.push(step);
  };

  for (const ev of list) {
    // 内容阅读：只做滚动深度/阅读时长分布，不计入浏览、会话与跳出
    if (ev.k === "g") {
      const ed = clampNum(ev.ed, 0, 1800);
      const sd = clampNum(ev.sd, 0, 100);
      agg.engN += 1;
      agg.engSum += ed;
      agg.sdSum += sd;
      agg.engHist[bucketIndex(ed, DUR_BOUNDS)] += 1;
      agg.sdHist[sd >= 100 ? 4 : Math.min(3, Math.floor(sd / 25))] += 1;
      const gp = ev.p || "/";
      let pr = agg.pread[gp];
      if (!pr) pr = agg.pread[gp] = [0, 0, 0];
      pr[0] += 1;
      pr[1] += ed;
      pr[2] += sd;
      continue;
    }
    // 加载性能：只累加导航耗时、LCP 与 CLS
    if (ev.k === "v") {
      const ttfb = clampNum(ev.ttfb, 0, 60000);
      const dcl = clampNum(ev.dcl, 0, 120000);
      const load = clampNum(ev.load, 0, 300000);
      const lcp = clampNum(ev.lcp, 0, 120000);
      const cls = clampNum(ev.cls, 0, 100);
      const fcp = clampNum(ev.fcp, 0, 60000);
      agg.perfN += 1;
      agg.perfTtfb += ttfb;
      agg.perfDcl += dcl;
      agg.perfLoad += load;
      agg.perfCls += cls;
      agg.ttfbHist[bucketIndex(ttfb, TTFB_BOUNDS)] += 1;
      agg.clsHist[bucketIndex(cls, CLS_BOUNDS)] += 1;
      if (fcp > 0) {
        agg.perfFcp += fcp;
        agg.fcpN += 1;
        agg.fcpHist[bucketIndex(fcp, FCP_BOUNDS)] += 1;
      }
      if (lcp > 0) {
        agg.perfLcp += lcp;
        agg.lcpHist[bucketIndex(lcp, LCP_BOUNDS)] += 1;
      }
      const vp = ev.p || "/";
      let pf = agg.pperf[vp];
      if (!pf) pf = agg.pperf[vp] = [0, 0, 0, 0];
      pf[0] += 1;
      pf[1] += lcp;
      pf[2] += ttfb;
      if (lcp > 0) pf[3] += 1;
      continue;
    }
    // 脚本错误：只记错误信息与所在页面，不计入浏览、会话与跳出
    if (ev.k === "x") {
      const msg = String(ev.m || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
      const rel = String(ev.rel || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 20);
      const env = String(ev.env || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 16);
      if (rel) inc(agg.errRel, rel);
      if (env) inc(agg.errEnv, env);
      if (msg) {
        inc(agg.errors, msg);
        inc(agg.errorPages, ev.p || "/");
      }
      continue;
    }
    // 体验信号（k:"f"）：同一元素 1 秒内被连续点击 3 次及以上（连续点击 / rage click），只记元素描述与所在页面
    if (ev.k === "f") {
      const label = String(ev.el || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
      if (ev.f === "rage" && label) {
        inc(agg.rageEls, label);
        inc(agg.ragePages, ev.p || "/");
      }
      continue;
    }
    if (ev.k === "e") {
      if (ev.e) {
        inc(agg.events, ev.e);
        if (ev.a && typeof ev.a === "object") {
          let pn = 0;
          for (const pk in ev.a) {
            if (pn >= 5) break;
            const pv = ev.a[pk];
            if (pv == null || typeof pv === "object") continue;
            inc(agg.props, `${ev.e} · ${pk}=${String(pv).slice(0, 40)}`.slice(0, 80));
            pn += 1;
          }
        }
        inc(agg.evPages, String(ev.e).slice(0, 40) + "\t" + (ev.p || "/"));
        const s = open.get(ev.v || "anonymous");
        if (s && ev.t - s.last <= SESSION_GAP_MS) {
          addStep(s, "e:" + ev.e);
          // 分群 × 事件：事件跟随所在会话的渠道与设备
          inc(agg.evCh, (s.ch || channelOf(s.ref, s.campaign)) + "\t" + ev.e);
          inc(agg.evDev, (s.d || "other") + "\t" + ev.e);
        }
      }
      continue;
    }
    agg.pv += 1;
    const hh = Number.isInteger(ev.h) && ev.h >= 0 && ev.h < 24 ? ev.h : 0;
    agg.hours[hh] += 1;
    const p = ev.p || "/";
    inc(agg.pages, p);
    inc(agg.refs, ev.r || "direct");
    if (isAiHost(ev.r)) {
      inc(agg.aiRefs, String(ev.r).toLowerCase().replace(/^www\./, ""));
      inc(agg.aiPages, p);
    }
    inc(agg.devices, ev.d || "other");
    inc(agg.browsers, ev.b || "other");
    inc(agg.os, ev.o || "other");
    inc(agg.countries, ev.c || "unknown");
    if (ev.lg) inc(agg.langs, ev.lg);
    if (ev.sb) inc(agg.screens, ev.sb);
    if (ev.u) inc(agg.campaigns, ev.u);
    if (ev.q) inc(agg.searches, String(ev.q).slice(0, 40));
    if (ev.v) seen.add(ev.v);
    if (typeof ev.ti === "string" && ev.ti.trim()) agg.titles[p] = ev.ti.replace(/\s+/g, " ").trim().slice(0, 80);

    const vid = ev.v || "anonymous";
    let s = open.get(vid);
    if (!s) {
      s = begin(vid, ev, p);
    } else if (ev.t - s.last > SESSION_GAP_MS) {
      close(s);
      s = begin(vid, ev, p);
    } else {
      // 页面停留：上一页到这一页的间隔（同一会话内不超过 30 分钟），最后一页不计入
      const dt = Math.max(0, ev.t - s.lastPageT);
      let ps = agg.pstat[s.lastPageP];
      if (!ps) ps = agg.pstat[s.lastPageP] = [0, 0, 0, 0];
      ps[2] += dt / 1000;
      ps[3] += 1;
      s.n += 1;
      s.last = ev.t;
      s.exitPath = p;
      s.lastPageT = ev.t;
      s.lastPageP = p;
      if (s.pages.size < 24) s.pages.add(p);
      addStep(s, p);
    }
    // 分群 × 页面：页面浏览跟随所在会话的渠道与设备
    const chOfS = s.ch || channelOf(s.ref, s.campaign);
    inc(agg.pageCh, chOfS + "\t" + p);
    inc(agg.pageDev, (s.d || "other") + "\t" + p);
  }
  for (const s of open.values()) close(s);

  // 会话步骤编码：页面 → 数字索引（如 "0"），事件 → "e" + 索引；按会话建立顺序最多保留 JOURNEY_CAP 个
  const pageIdx = new Map();
  const eventIdx = new Map();
  const refIdx = new Map();
  const metaIdx = new Map();
  for (const s of sessions) {
    if (agg.journeys.length >= JOURNEY_CAP) break;
    const tokens = [];
    for (const step of s.seq) {
      if (step.length > 2 && step.charCodeAt(0) === 101 && step.charCodeAt(1) === 58) {
        const name = step.slice(2);
        let idx = eventIdx.get(name);
        if (idx === undefined) {
          if (agg.jevents.length >= JOURNEY_EVENTS_MAX) continue;
          idx = agg.jevents.length;
          agg.jevents.push(name);
          eventIdx.set(name, idx);
        }
        tokens.push("e" + idx);
      } else {
        let idx = pageIdx.get(step);
        if (idx === undefined) {
          if (agg.jpages.length >= JOURNEY_TOKENS_MAX) continue;
          idx = agg.jpages.length;
          agg.jpages.push(step);
          pageIdx.set(step, idx);
        }
        tokens.push(String(idx));
      }
    }
    if (!tokens.length) continue;
    agg.journeys.push(tokens.join(","));
    // 记录这个会话的入口来源（与 journeys 同下标），用于转化来源归因
    const rv = s.ref || "direct";
    let ri = refIdx.get(rv);
    if (ri === undefined) {
      if (agg.jrefList.length < 160) {
        ri = agg.jrefList.length;
        agg.jrefList.push(rv);
        refIdx.set(rv, ri);
      } else {
        ri = -1;
      }
    }
    agg.jrefIdx.push(ri);
    // 记录这个会话的入口分群（设备 / 浏览器 / 系统 / 地区 / 渠道），用于目标与漏斗的分群拆解
    const mstr = [s.d || "other", s.b || "other", s.o || "other", s.c || "unknown", s.ch || channelOf(s.ref, s.campaign)]
      .map((x) => String(x).replace(/\t/g, " ").slice(0, 24))
      .join("\t");
    let mi = metaIdx.get(mstr);
    if (mi === undefined) {
      if (agg.jmetaList.length < JOURNEY_META_MAX) {
        mi = agg.jmetaList.length;
        agg.jmetaList.push(mstr);
        metaIdx.set(mstr, mi);
      } else {
        mi = -1;
      }
    }
    agg.jmeta.push(mi);
  }
  agg.journeySkipped = Math.max(0, sessions.length - agg.journeys.length);

  const all = Array.from(seen);
  if (all.length > VISITOR_CAP) {
    agg.visitors = all.slice(0, VISITOR_CAP);
    agg.visitorsOverflow = all.length - VISITOR_CAP;
  } else {
    agg.visitors = all;
  }
  return trimAgg(agg);
}

/** 合并若干个 agg（小时 / 多天 / 今日实时），用于 UV 跨段去重与维度求和。
 *  journeys=false 时跳过路径序列合并（例如上一周期只需要概览计数）。 */
export function mergeAggs(list, { siteId, date, scope = "range", journeys = true } = {}) {
  const out = emptyAgg(siteId || "", date || "", scope, null);
  if (scope === "range") delete out.hour;
  const seen = new Set();
  let overflow = 0;
  const pageOut = new Map();
  const eventOut = new Map();
  const refOut = new Map();
  const metaOut = new Map();
  let jSeen = 0;
  let jSkip = 0;
  let seed = 20261225;
  const rand = () => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    return seed;
  };
  for (const a of list) {
    if (!a) continue;
    out.pv += a.pv || 0;
    out.sessions += a.sessions || 0;
    out.bounces += a.bounces || 0;
    out.dur += a.dur || 0;
    overflow += a.visitorsOverflow || 0;
    if (Array.isArray(a.visitors)) for (const v of a.visitors) seen.add(v);
    if (Array.isArray(a.hours)) for (let i = 0; i < 24; i++) out.hours[i] += a.hours[i] || 0;
    if (Array.isArray(a.durHist)) for (let i = 0; i < 5; i++) out.durHist[i] += Number(a.durHist[i]) || 0;
    if (Array.isArray(a.depthHist)) for (let i = 0; i < 5; i++) out.depthHist[i] += Number(a.depthHist[i]) || 0;
    jSkip += Number(a.journeySkipped) || 0;
    out.engN += a.engN || 0;
    out.engSum += a.engSum || 0;
    out.sdSum += a.sdSum || 0;
    out.perfN += a.perfN || 0;
    out.perfLcp += a.perfLcp || 0;
    out.perfTtfb += a.perfTtfb || 0;
    out.perfDcl += a.perfDcl || 0;
    out.perfLoad += a.perfLoad || 0;
    out.perfCls += a.perfCls || 0;
    out.perfFcp += a.perfFcp || 0;
    out.fcpN += a.fcpN || 0;
    if (Array.isArray(a.engHist)) for (let i = 0; i < 5; i++) out.engHist[i] += Number(a.engHist[i]) || 0;
    if (Array.isArray(a.sdHist)) for (let i = 0; i < 5; i++) out.sdHist[i] += Number(a.sdHist[i]) || 0;
    if (Array.isArray(a.lcpHist)) for (let i = 0; i < 5; i++) out.lcpHist[i] += Number(a.lcpHist[i]) || 0;
    if (Array.isArray(a.ttfbHist)) for (let i = 0; i < 5; i++) out.ttfbHist[i] += Number(a.ttfbHist[i]) || 0;
    if (Array.isArray(a.clsHist)) for (let i = 0; i < 4; i++) out.clsHist[i] += Number(a.clsHist[i]) || 0;
    if (Array.isArray(a.fcpHist)) for (let i = 0; i < 4; i++) out.fcpHist[i] += Number(a.fcpHist[i]) || 0;
    addArrMap(out.pread, a.pread, 3);
    addArrMap(out.pperf, a.pperf, 4);
    addArrMap(out.pstat, a.pstat, 4);
    addArrMap(out.segDev, a.segDev, 4);
    addArrMap(out.segCh, a.segCh, 4);
    addArrMap(out.segX, a.segX, 4);
    for (const name of MAP_NAMES) {
      const src = a[name];
      if (!src || typeof src !== "object") continue;
      const dst = out[name];
      for (const k in src) dst[k] = (dst[k] || 0) + src[k];
    }
    if (a.titles && typeof a.titles === "object") {
      for (const k in a.titles) {
        const t = a.titles[k];
        if (typeof t === "string" && t) out.titles[k] = t.slice(0, 80);
      }
    }
    if (!journeys || !Array.isArray(a.journeys) || !a.journeys.length) continue;
    // 把来源聚合里的页面 / 事件索引改写到合并后的索引表
    const pTo = [];
    const pFrom = Array.isArray(a.jpages) ? a.jpages : [];
    for (const path of pFrom) {
      let oi = pageOut.get(path);
      if (oi === undefined) {
        if (out.jpages.length >= JOURNEY_TOKENS_MAX) oi = -1;
        else {
          oi = out.jpages.length;
          out.jpages.push(path);
          pageOut.set(path, oi);
        }
      }
      pTo.push(oi);
    }
    const eTo = [];
    const eFrom = Array.isArray(a.jevents) ? a.jevents : [];
    for (const name of eFrom) {
      let oi = eventOut.get(name);
      if (oi === undefined) {
        if (out.jevents.length >= JOURNEY_EVENTS_MAX) oi = -1;
        else {
          oi = out.jevents.length;
          out.jevents.push(name);
          eventOut.set(name, oi);
        }
      }
      eTo.push(oi);
    }
    // 会话入口来源索引改写到合并后的来源表（旧聚合没有 jref 字段时全部记为 -1）
    const rFrom = Array.isArray(a.jrefList) ? a.jrefList : [];
    const rTo = [];
    for (const ref of rFrom) {
      let oi = refOut.get(ref);
      if (oi === undefined) {
        if (out.jrefList.length >= 160) oi = -1;
        else {
          oi = out.jrefList.length;
          out.jrefList.push(ref);
          refOut.set(ref, oi);
        }
      }
      rTo.push(oi);
    }
    const rIdxFrom = Array.isArray(a.jrefIdx) ? a.jrefIdx : [];
    // 入口分群索引改写到合并后的分群表
    const mMetaFrom = Array.isArray(a.jmeta) ? a.jmeta : [];
    const mMetaListFrom = Array.isArray(a.jmetaList) ? a.jmetaList : [];
    const mTo = [];
    for (const m of mMetaListFrom) {
      if (typeof m !== "string" || !m) {
        mTo.push(-1);
        continue;
      }
      let oi = metaOut.get(m);
      if (oi === undefined) {
        if (out.jmetaList.length >= JOURNEY_META_MAX) oi = -1;
        else {
          oi = out.jmetaList.length;
          out.jmetaList.push(m);
          metaOut.set(m, oi);
        }
      }
      mTo.push(oi);
    }
    for (let ji = 0; ji < a.journeys.length; ji++) {
      const raw = a.journeys[ji];
      if (typeof raw !== "string" || !raw) continue;
      const next = [];
      for (const tk of raw.split(",")) {
        if (!tk) continue;
        if (tk.charCodeAt(0) === 101) {
          const oi = eTo[Number(tk.slice(1))];
          if (oi >= 0) next.push("e" + oi);
        } else {
          const oi = pTo[Number(tk)];
          if (oi >= 0) next.push(String(oi));
        }
      }
      if (!next.length) continue;
      const s = next.join(",");
      const srcRef = Number(rIdxFrom[ji]);
      const ri = Number.isInteger(srcRef) && srcRef >= 0 && srcRef < rTo.length ? rTo[srcRef] : -1;
      const oldMi = Number(mMetaFrom[ji]);
      const mi = Number.isInteger(oldMi) && oldMi >= 0 && oldMi < mTo.length ? mTo[oldMi] : -1;
      jSeen += 1;
      if (out.journeys.length < JOURNEY_MERGED_CAP) {
        out.journeys.push(s);
        out.jrefIdx.push(ri);
        out.jmeta.push(mi);
      } else {
        // 长周期跨日均匀抽样，避免只保留最早几天
        const pick = rand() % jSeen;
        if (pick < JOURNEY_MERGED_CAP) {
          out.journeys[pick] = s;
          out.jrefIdx[pick] = ri;
          out.jmeta[pick] = mi;
        }
      }
    }
  }
  out.visitors = Array.from(seen);
  out.visitorsOverflow = overflow;
  out.journeySkipped = jSkip + Math.max(0, jSeen - out.journeys.length);
  return trimAgg(out);
}

/** 严格连续：tokens 中是否存在一段与 want 完全一致的连续子序列 */
function hasStrictRun(tokens, want) {
  for (let i = 0; i + want.length <= tokens.length; i++) {
    let ok = true;
    for (let j = 0; j < want.length; j++) {
      if (tokens[i + j] !== want[j]) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

/** 单个聚合上的漏斗：返回每一步到达的会话数（按会话内步骤先后顺序贪心匹配）
    mode：order（默认，按顺序）/ flex 或 true（弹性：只要求首步与末步）/ strict（每一步必须严格连续出现） */
export function funnelCounts(agg, steps, mode = false) {
  const counts = new Array(steps.length).fill(0);
  if (!agg || !Array.isArray(agg.journeys) || !agg.journeys.length) return counts;
  const pageIndex = new Map();
  (agg.jpages || []).forEach((p, i) => pageIndex.set(p, String(i)));
  const eventIndex = new Map();
  (agg.jevents || []).forEach((e, i) => eventIndex.set(e, "e" + i));
  const want = steps.map((step) => (step[0] === "/" ? pageIndex.get(step) : eventIndex.get(step)) || null);
  if (want.some((w) => w === null)) return counts;
  const flex = mode === true || mode === "flex";
  const strict = mode === "strict";
  if (strict && steps.length >= 2) {
    // 严格连续：在会话序列里找到一段与全部步骤完全一致的连续子序列（中间不能夹杂其它页面 / 事件）
    for (const raw of agg.journeys) {
      if (typeof raw !== "string") continue;
      if (!hasStrictRun(raw.split(","), want)) continue;
      for (let j = 0; j < want.length; j++) counts[j] += 1;
    }
    return counts;
  }
  if (flex && steps.length >= 2) {
    const first = want[0];
    const last = want[want.length - 1];
    for (const raw of agg.journeys) {
      if (typeof raw !== "string") continue;
      const tokens = raw.split(",");
      const fi = tokens.indexOf(first);
      if (fi < 0) continue;
      counts[0] += 1;
      let k = 1; // 中间步骤（可选）的贪心进度
      for (let i = fi + 1; i < tokens.length; i++) {
        const tk = tokens[i];
        if (tk === last) {
          counts[steps.length - 1] += 1;
          break;
        }
        if (k < steps.length - 1 && tk === want[k]) {
          counts[k] += 1;
          k += 1;
        }
      }
    }
    return counts;
  }
  for (const raw of agg.journeys) {
    if (typeof raw !== "string") continue;
    let k = 0;
    for (const token of raw.split(",")) {
      if (k < want.length && token === want[k]) k += 1;
    }
    for (let i = 0; i < k; i++) counts[i] += 1;
  }
  return counts;
}

/** 把漏斗步骤映射为会话步骤 token；有步骤在会话序列里没出现时返回 null */
function funnelTokens(agg, steps) {
  const pageIndex = new Map();
  (agg.jpages || []).forEach((p, i) => pageIndex.set(p, String(i)));
  const eventIndex = new Map();
  (agg.jevents || []).forEach((e, i) => eventIndex.set(e, "e" + i));
  const want = steps.map((step) => (step[0] === "/" ? pageIndex.get(step) : eventIndex.get(step)) || null);
  return want.some((w) => w === null) ? null : want;
}

function countRefsBySessions(agg, match, limit) {
  const refs = Array.isArray(agg.jrefList) ? agg.jrefList : [];
  const idx = Array.isArray(agg.jrefIdx) ? agg.jrefIdx : [];
  const map = new Map();
  let total = 0;
  for (let j = 0; j < agg.journeys.length; j++) {
    const raw = agg.journeys[j];
    if (typeof raw !== "string" || !raw) continue;
    if (!match(raw.split(","))) continue;
    total += 1;
    const ri = idx[j];
    const ref = Number.isInteger(ri) && ri >= 0 && typeof refs[ri] === "string" ? refs[ri] : "";
    if (!ref) continue;
    map.set(ref, (map.get(ref) || 0) + 1);
  }
  const arr = Array.from(map.entries());
  arr.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return { total, refs: arr.slice(0, limit) };
}

/** 完成整个漏斗的会话按入口来源计数（只统计带来源记录的会话）；mode 同 funnelCounts */
export function funnelSources(agg, steps, limit = 6, mode = false) {
  if (!agg || !Array.isArray(agg.journeys) || !agg.journeys.length || !Array.isArray(steps) || steps.length < 2) return { total: 0, refs: [] };
  const want = funnelTokens(agg, steps);
  if (!want) return { total: 0, refs: [] };
  if (mode === "strict") {
    return countRefsBySessions(agg, (tokens) => hasStrictRun(tokens, want), limit);
  }
  if (mode === true || mode === "flex") {
    const first = want[0];
    const last = want[want.length - 1];
    return countRefsBySessions(agg, (tokens) => {
      const fi = tokens.indexOf(first);
      if (fi < 0) return false;
      for (let i = fi + 1; i < tokens.length; i++) if (tokens[i] === last) return true;
      return false;
    }, limit);
  }
  return countRefsBySessions(agg, (tokens) => {
    let k = 0;
    for (const token of tokens) if (k < want.length && token === want[k]) k += 1;
    return k >= want.length;
  }, limit);
}

/** 包含某个转化目标（页面或事件）的会话按入口来源计数 */
export function goalSources(agg, goal, limit = 6) {
  // 带属性条件的目标需要会话级属性记录，当前不统计来源
  const gInfo = goalInfo(goal);
  if (gInfo && gInfo.type === "prop") return { total: 0, refs: [] };
  if (!agg || !goal || !Array.isArray(agg.journeys) || !agg.journeys.length) return { total: 0, refs: [] };
  let token = null;
  if (goal[0] === "/") {
    const i = (agg.jpages || []).indexOf(goal);
    if (i >= 0) token = String(i);
  } else {
    const i = (agg.jevents || []).indexOf(goal);
    if (i >= 0) token = "e" + i;
  }
  if (token === null) return { total: 0, refs: [] };
  return countRefsBySessions(agg, (tokens) => tokens.includes(token), limit);
}

/** 取第 ji 条会话路径的入口分群：[设备, 浏览器, 系统, 地区, 渠道]；旧聚合没有分群记录时返回 null */
function journeyMeta(agg, ji) {
  const list = Array.isArray(agg.jmetaList) ? agg.jmetaList : [];
  const idx = Array.isArray(agg.jmeta) ? agg.jmeta[ji] : -1;
  if (!Number.isInteger(idx) || idx < 0 || idx >= list.length) return null;
  const parts = String(list[idx] || "").split("\t");
  return parts.length >= 5 ? parts : null;
}

/** 页面流转：按会话步骤序列统计相邻页面的「上一页 / 下一页」次数（跳过连续重复页与事件） */
function pageTransitions(agg) {
  const pages = Array.isArray(agg.jpages) ? agg.jpages : [];
  const next = new Map();
  const prev = new Map();
  for (const raw of agg.journeys || []) {
    if (typeof raw !== "string" || !raw) continue;
    let last = "";
    for (const tk of raw.split(",")) {
      if (!tk || tk.charCodeAt(0) === 101) continue;
      const p = pages[Number(tk)];
      if (typeof p !== "string" || !p) continue;
      if (last && p !== last) {
        let nm = next.get(last);
        if (!nm) next.set(last, (nm = new Map()));
        nm.set(p, (nm.get(p) || 0) + 1);
        let pm = prev.get(p);
        if (!pm) prev.set(p, (pm = new Map()));
        pm.set(last, (pm.get(last) || 0) + 1);
      }
      last = p;
    }
  }
  const top = (map, key, limit) => {
    const m = map.get(key);
    if (!m) return [];
    return Array.from(m.entries())
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
      .slice(0, limit);
  };
  return { top, prev, next };
}

/** 转化目标在会话序列里的 token（页面 → 数字索引，事件 → e+索引；属性目标没有 token） */
function goalToken(agg, goal) {
  const info = goalInfo(goal);
  if (!info || info.type === "prop" || !goal) return null;
  if (goal[0] === "/") {
    const i = (agg.jpages || []).indexOf(goal);
    return i >= 0 ? String(i) : null;
  }
  const i = (agg.jevents || []).indexOf(goal);
  return i >= 0 ? "e" + i : null;
}

const META_DIMS = [
  ["devices", 0],
  ["browsers", 1],
  ["os", 2],
  ["countries", 3],
  ["channels", 4],
];

/**
 * 转化目标的分群拆解：按会话入口分群统计完成会话数 / 该分群总会话数，
 * 返回 { sessions: 完成会话数, breakdown: { devices: [[分群, 完成会话, 总会话], …], … } }；
 * 属性目标或没有会话路径记录时返回 null。
 */
export function goalBreakdown(agg, goal, limit = 8) {
  const want = agg ? goalToken(agg, goal) : null;
  if (!agg || want === null || !Array.isArray(agg.journeys) || !agg.journeys.length) return null;
  const totals = META_DIMS.map(() => new Map());
  const convs = META_DIMS.map(() => new Map());
  const pageCounts = new Map();
  const jpages = Array.isArray(agg.jpages) ? agg.jpages : [];
  let matched = 0;
  let metaSeen = 0;
  for (let ji = 0; ji < agg.journeys.length; ji++) {
    const raw = agg.journeys[ji];
    if (typeof raw !== "string" || !raw) continue;
    const parts = journeyMeta(agg, ji);
    if (!parts) continue;
    metaSeen += 1;
    const tokens = raw.split(",");
    const hit = tokens.includes(want);
    if (hit) {
      matched += 1;
      // 完成会话里经过的页面（去重后按会话计数），用于「完成会话常经过的页面」
      const seenPages = new Set();
      for (const tk of tokens) {
        if (!tk || tk.charCodeAt(0) === 101) continue;
        const pg = jpages[Number(tk)];
        if (typeof pg === "string" && pg) seenPages.add(pg);
      }
      for (const pg of seenPages) pageCounts.set(pg, (pageCounts.get(pg) || 0) + 1);
    }
    for (let d = 0; d < META_DIMS.length; d++) {
      const k = parts[d] || "unknown";
      totals[d].set(k, (totals[d].get(k) || 0) + 1);
      if (hit) convs[d].set(k, (convs[d].get(k) || 0) + 1);
    }
  }
  if (!metaSeen) return null;
  const breakdown = {};
  for (let d = 0; d < META_DIMS.length; d++) {
    const rows = Array.from(totals[d].entries()).map(([k, total]) => [k, convs[d].get(k) || 0, total]);
    rows.sort((a, b) => b[1] - a[1] || b[2] - a[2] || String(a[0]).localeCompare(String(b[0])));
    breakdown[META_DIMS[d][0]] = rows.slice(0, limit);
  }
  const pages = Array.from(pageCounts.entries())
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, 6);
  return { sessions: matched, breakdown, pages };
}

/** 把一条会话序列在指定漏斗模式下的各步命中数累加到 counts（口径与 funnelCounts 一致） */
function countJourneySteps(tokens, want, mode, counts) {
  if (!want || !want.length) return false;
  if (mode === "strict") {
    if (!hasStrictRun(tokens, want)) return false;
    for (let i = 0; i < want.length; i++) counts[i] += 1;
    return true;
  }
  if (mode === true || mode === "flex") {
    const first = want[0];
    const last = want[want.length - 1];
    const fi = tokens.indexOf(first);
    if (fi < 0) return false;
    counts[0] += 1;
    let k = 1;
    let done = false;
    for (let i = fi + 1; i < tokens.length; i++) {
      const tk = tokens[i];
      if (tk === last) {
        counts[want.length - 1] += 1;
        done = true;
        break;
      }
      if (k < want.length - 1 && tk === want[k]) {
        counts[k] += 1;
        k += 1;
      }
    }
    return done;
  }
  let k = 0;
  for (const tk of tokens) if (k < want.length && tk === want[k]) k += 1;
  for (let i = 0; i < k; i++) counts[i] += 1;
  return k >= want.length;
}

/**
 * 漏斗按设备 / 浏览器 / 系统 / 地区 / 渠道拆解：
 * 每个分群返回 [分群, 第 1 步人数, …, 第 N 步人数, 该分群访问次数]，按首步人数降序（最多 limit 个）。
 */
export function funnelBreakdown(agg, steps, mode = false, limit = 6) {
  const out = {};
  for (const [name] of META_DIMS) out[name] = [];
  if (!agg || !Array.isArray(agg.journeys) || !agg.journeys.length || !Array.isArray(steps) || steps.length < 2) return out;
  const want = funnelTokens(agg, steps);
  if (!want) return out;
  const groups = META_DIMS.map(() => new Map());
  for (let ji = 0; ji < agg.journeys.length; ji++) {
    const raw = agg.journeys[ji];
    if (typeof raw !== "string" || !raw) continue;
    const parts = journeyMeta(agg, ji);
    if (!parts) continue;
    const counts = new Array(steps.length).fill(0);
    countJourneySteps(raw.split(","), want, mode, counts);
    for (let d = 0; d < META_DIMS.length; d++) {
      const key = parts[d] || "unknown";
      let row = groups[d].get(key);
      if (!row) {
        row = new Array(steps.length + 1).fill(0);
        groups[d].set(key, row);
      }
      row[steps.length] += 1;
      for (let i = 0; i < steps.length; i++) row[i] += counts[i];
    }
  }
  for (let d = 0; d < META_DIMS.length; d++) {
    const rows = Array.from(groups[d].entries()).map(([k, arr]) => [k, ...arr]);
    rows.sort((a, b) => b[1] - a[1] || b[b.length - 1] - a[a.length - 1] || String(a[0]).localeCompare(String(b[0])));
    out[META_DIMS[d][0]] = rows.slice(0, limit);
  }
  return out;
}

/** 合并聚合上的常见路径：只看页面步骤，返回 [[页面数组, 次数], ...]（单页会话不算路径） */
export function topJourneys(agg, limit = 8) {
  if (!agg || !Array.isArray(agg.journeys) || !agg.journeys.length) return [];
  const pages = Array.isArray(agg.jpages) ? agg.jpages : [];
  const map = new Map();
  for (const raw of agg.journeys) {
    if (typeof raw !== "string") continue;
    const seq = [];
    for (const token of raw.split(",")) {
      if (!token || token.charCodeAt(0) === 101) continue;
      const p = pages[Number(token)];
      if (typeof p !== "string" || !p) continue;
      if (seq[seq.length - 1] === p) continue;
      seq.push(p);
    }
    if (seq.length < 2) continue;
    const key = seq.join("\n");
    const hit = map.get(key);
    if (hit) hit[1] += 1;
    else map.set(key, [seq, 1]);
  }
  const arr = Array.from(map.values());
  arr.sort((a, b) => b[1] - a[1] || b[0].length - a[0].length || (a[0][0] < b[0][0] ? -1 : 1));
  return arr.slice(0, limit);
}

/** 合并聚合上的页面流向：相邻页面步骤的「从 A 到 B」次数，返回 [[from, to, count], ...] */
export function topFlows(agg, limit = 8) {
  if (!agg || !Array.isArray(agg.journeys) || !agg.journeys.length) return [];
  const pages = Array.isArray(agg.jpages) ? agg.jpages : [];
  const map = new Map();
  for (const raw of agg.journeys) {
    if (typeof raw !== "string") continue;
    let prev = "";
    for (const token of raw.split(",")) {
      if (!token || token.charCodeAt(0) === 101) continue;
      const p = pages[Number(token)];
      if (typeof p !== "string" || !p || p === prev) continue;
      if (prev) {
        const key = prev + "\n" + p;
        const hit = map.get(key);
        if (hit) hit[2] += 1;
        else map.set(key, [prev, p, 1]);
      }
      prev = p;
    }
  }
  const arr = Array.from(map.values());
  arr.sort((a, b) => b[2] - a[2] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : 1));
  return arr.slice(0, limit);
}

/**
 * 每周留存表：把最近 weeks 个 7 天滚动桶（桶 0 = 最近 7 天，含今天）按「首次出现的最早桶」分队列，
 * 统计每个队列在随后各周（桶 c-1、c-2……）仍出现的访客占比。需要调用方传入至少 weeks×7 天的日聚合。
 */
export function buildRetention(aggByDate, today, weeks = RETENTION_WEEKS) {
  const buckets = [];
  for (let b = 0; b < weeks; b++) {
    const set = new Set();
    let days = 0;
    for (let k = 0; k < 7; k++) {
      const a = aggByDate.get(shiftDate(today, -(b * 7 + k)));
      if (!a) continue;
      days += 1;
      if (Array.isArray(a.visitors)) for (const v of a.visitors) set.add(v);
    }
    buckets.push({ set, days });
  }
  if (buckets.every((b) => !b.set.size)) return null;
  // 位掩码：第 b 位表示访客在桶 b 出现过；首次出现 = 最高的已设置位（最老的桶）
  const masks = new Map();
  for (let b = 0; b < weeks; b++) {
    for (const v of buckets[b].set) masks.set(v, (masks.get(v) || 0) | (1 << b));
  }
  const size = new Array(weeks).fill(0);
  const back = Array.from({ length: weeks }, () => new Array(weeks).fill(0));
  for (const mask of masks.values()) {
    let c = 0;
    for (let b = weeks - 1; b >= 0; b--) {
      if (mask & (1 << b)) { c = b; break; }
    }
    size[c] += 1;
    for (let j = 0; j <= c; j++) if (mask & (1 << (c - j))) back[c][j] += 1;
  }
  const rows = [];
  for (let c = 0; c < weeks; c++) {
    if (!buckets[c].days) continue;
    const rates = [];
    for (let j = 0; j <= c; j++) rates.push(size[c] ? Math.round((back[c][j] / size[c]) * 1000) / 10 : 0);
    rows.push({
      start: shiftDate(today, -(c * 7 + 6)),
      end: shiftDate(today, -c * 7),
      size: size[c],
      rates,
    });
  }
  return { weeks, rows };
}

/* -------------------- 存储层 -------------------- */

function pad2(n) {
  return String(n).padStart(2, "0");
}

/** 站点时区下的当前分钟（0–59）；只用于判断近 30 分钟窗口是否跨小时 */
function minuteInTz(ts, tz) {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: tz, minute: "2-digit" }).formatToParts(new Date(ts));
    const m = parts.find((p) => p.type === "minute");
    return m ? Number(m.value) : new Date(ts).getUTCMinutes();
  } catch (err) {
    return new Date(ts).getUTCMinutes();
  }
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
  // 限并发一次性读完，避免事件多时按批串行等待
  const rows = await mapLimit(keys, 20, (k) => db.get(k, { type: "json", consistency: "strong" }));
  const out = [];
  for (const r of rows) if (r && typeof r === "object" && Number.isFinite(r.t)) out.push(r);
  return out;
}

async function deleteKeys(db, keys) {
  await mapLimit(keys, 20, (k) => db.delete(k));
}

/* 实例内缓存：已过去的小时与已结算的日聚合不会再变，避免看板请求反复读 Blob。
   多实例各自缓存，最坏只是多读一次，不影响正确性；站点增删改时由 dropLiveCache 清空。 */
const HOUR_CACHE_MS = 5 * 60 * 1000;
const DAY_CACHE_MS = 10 * 60 * 1000;
const hourCache = new Map();
const dayCache = new Map();
const liveCache = new Map();
const statsCache = new Map();
const LIVE_CACHE_MS = 12 * 1000;
const STATS_CACHE_MS = 12 * 1000;

/* 数据保留：清理超过 retention 天的日聚合、原始明细与小时缓存。
   同一实例内每小时最多扫一次；站点未设置 retention 时不做任何事。 */
const purgeAt = new Map();
const PURGE_THROTTLE_MS = 60 * 60 * 1000;

export function dropPurgeCache(siteId) {
  if (!siteId) purgeAt.clear();
  else purgeAt.delete(siteId);
}

export async function purgeExpired(db, site, now = Date.now(), { force = false } = {}) {
  const days = Number(site && site.retention) || 0;
  if (!days || !site.id) return 0;
  const last = purgeAt.get(site.id) || 0;
  if (!force && now - last < PURGE_THROTTLE_MS) return 0;
  if (purgeAt.size > 500) purgeAt.clear();
  purgeAt.set(site.id, now);
  const tz = site.tz || DEFAULT_TZ;
  const today = dateKeyInTz(now, tz);
  const cutoff = shiftDate(today, -(days - 1));
  let removed = 0;
  const prefixes = [`agg/${site.id}/`, `ev/${site.id}/`, `hour/${site.id}/`];
  for (const prefix of prefixes) {
    let keys = [];
    try { keys = await listJsonKeys(db, prefix); } catch (err) { keys = []; }
    const expired = [];
    for (const k of keys) {
      let d = "";
      if (prefix.startsWith("agg/")) d = k.slice(prefix.length, prefix.length + 10);
      else d = k.slice(prefix.length, prefix.length + 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d < cutoff) expired.push(k);
    }
    if (expired.length) {
      await deleteKeys(db, expired);
      removed += expired.length;
    }
  }
  if (removed) {
    for (const cache of [hourCache, dayCache, liveCache, statsCache]) {
      for (const k of Array.from(cache.keys())) if (k.startsWith(site.id + "|")) cache.delete(k);
    }
  }
  return removed;
}

export function dropLiveCache(siteId) {
  for (const k of Array.from(liveCache.keys())) {
    if (!siteId || k.startsWith(siteId + "|")) liveCache.delete(k);
  }
  for (const k of Array.from(hourCache.keys())) {
    if (!siteId || k.startsWith(siteId + "|")) hourCache.delete(k);
  }
  for (const k of Array.from(dayCache.keys())) {
    if (!siteId || k.startsWith(siteId + "|")) dayCache.delete(k);
  }
  for (const k of Array.from(statsCache.keys())) {
    if (!siteId || k.startsWith(siteId + "|")) statsCache.delete(k);
  }
  for (const k of Array.from(sessionsCache.keys())) {
    if (!siteId || k.startsWith(siteId + "|")) sessionsCache.delete(k);
  }
}

/* 并发上限：防止一次看板请求同时打满 Blob */
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const workers = [];
  for (let w = 0; w < Math.min(limit, items.length); w++) {
    workers.push((async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i).catch(() => null);
      }
    })());
  }
  await Promise.all(workers);
  return out;
}


/* 今日最近页面访问：从当天原始事件按时间倒序取最新若干条，不包含访客哈希 / IP */
async function recentVisits(db, rawKeys, limit = RECENT_LIMIT) {
  if (!rawKeys || !rawKeys.length) return [];
  const keys = rawKeys.slice().sort().slice(-Math.min(rawKeys.length, limit + 5)).reverse();
  const rows = await mapLimit(keys, 16, (k) => db.get(k, { type: "json", consistency: "strong" }));
  const out = [];
  for (const r of rows) {
    if (!r || r.k !== "p" || !Number.isFinite(r.t)) continue;
    out.push({
      t: r.t,
      p: r.p || "/",
      r: r.r || "",
      d: r.d || "other",
      b: r.b || "other",
      o: r.o || "other",
      c: r.c || "",
    });
  }
  out.sort((a, b) => b.t - a.t);
  return out.slice(0, limit);
}

/** 今天：未结束的小时用缓存聚合，当前小时直接读原始事件；返回合并后的 agg、最近 5 分钟实时数与最近访问 */
/* 最近会话：读取当天最近最多 maxEvents 条原始页面浏览，按访客 30 分钟会话分组，返回最新会话（不包含访客哈希与 IP） */
const sessionsCache = new Map();
export async function recentSessions(db, site, now = Date.now(), { limit = 12, maxEvents = 160, fresh = false } = {}) {
  const tz = site.tz || DEFAULT_TZ;
  const date = dateKeyInTz(now, tz);
  const ck = `${site.id}|${date}`;
  const hit = sessionsCache.get(ck);
  if (!fresh && hit && now - hit.at < 15 * 1000) return hit.value;
  const keys = await listJsonKeys(db, rawDayPrefix(site.id, date)).catch(() => []);
  const take = keys.slice().sort().slice(-maxEvents);
  const events = (await fetchEvents(db, take))
    .filter((e) => e && (e.k === "p" || e.k === "e") && Number.isFinite(e.t))
    .sort((a, b) => a.t - b.t);
  const byVisitor = new Map();
  for (const ev of events) {
    const vid = ev.v || "anonymous";
    let arr = byVisitor.get(vid);
    if (!arr) byVisitor.set(vid, (arr = []));
    arr.push(ev);
  }
  const all = [];
  for (const arr of byVisitor.values()) {
    let cur = null;
    for (const ev of arr) {
      if (ev.k === "e") {
        // 自定义事件跟随所在会话（只记录事件名与所在页面，最多 8 条）
        if (cur && ev.t - cur.last <= SESSION_GAP_MS && ev.e) {
          cur.last = ev.t;
          if (cur.events.length < 8) cur.events.push([String(ev.e).slice(0, 40), ev.p || "/"]);
        }
        continue;
      }
      const p = ev.p || "/";
      if (!cur || ev.t - cur.last > SESSION_GAP_MS) {
        if (cur) all.push(cur);
        cur = {
          t: ev.t, last: ev.t, n: 0, e: p, x: p,
          r: ev.r || "direct", d: ev.d || "other", b: ev.b || "other", o: ev.o || "other",
          c: ev.c || "", u: ev.u || "", pages: [], events: [],
        };
      }
      cur.last = ev.t;
      cur.x = p;
      cur.n += 1;
      if (cur.pages.length < 8 && cur.pages[cur.pages.length - 1] !== p) cur.pages.push(p);
    }
    if (cur) all.push(cur);
  }
  all.sort((a, b) => b.last - a.last || b.t - a.t);
  const value = all.slice(0, limit).map((x) => ({
    t: x.t,
    end: x.last,
    e: x.e,
    x: x.x,
    n: x.n,
    dur: Math.max(0, Math.round((x.last - x.t) / 1000)),
    r: x.r,
    d: x.d,
    b: x.b,
    o: x.o,
    c: x.c,
    u: x.u,
    pages: x.pages,
    events: x.events,
  }));
  if (sessionsCache.size > 300) sessionsCache.clear();
  sessionsCache.set(ck, { at: now, value });
  return value;
}

export async function liveDay(db, site, now = Date.now(), { fresh = false } = {}) {
  const tz = site.tz || DEFAULT_TZ;
  const date = dateKeyInTz(now, tz);
  const curHour = hourInTz(now, tz);
  const ck = `${site.id}|${date}`;
  const hit = liveCache.get(ck);
  if (!fresh && hit && now - hit.at < LIVE_CACHE_MS) return hit.value;

  // 只列两次：当天已落盘的小时聚合、当天原始事件（按小时分组），不再逐个请求空小时
  const [hourKeys, rawKeys] = await Promise.all([
    listJsonKeys(db, hourDayPrefix(site.id, date)).catch(() => []),
    listJsonKeys(db, rawDayPrefix(site.id, date)).catch(() => []),
  ]);
  const cacheHours = new Set();
  for (const k of hourKeys) {
    const hh = parseInt(k.slice(k.lastIndexOf("/") + 1, -5), 10);
    if (Number.isFinite(hh)) cacheHours.add(hh);
  }
  const rawPrefixLen = rawDayPrefix(site.id, date).length;
  const rawByHour = new Map();
  for (const k of rawKeys) {
    const hh = parseInt(k.slice(rawPrefixLen, rawPrefixLen + 2), 10);
    if (!Number.isFinite(hh)) continue;
    let arr = rawByHour.get(hh);
    if (!arr) { arr = []; rawByHour.set(hh, arr); }
    arr.push(k);
  }

  const past = [];
  const tasks = [];
  for (let h = 0; h < curHour; h++) {
    const hk = `${site.id}|${date}|${pad2(h)}`;
    const hc = hourCache.get(hk);
    if (hc && Date.now() - hc.at < HOUR_CACHE_MS) {
      if (hc.value) past.push(hc.value);
      continue;
    }
    tasks.push((async () => {
      if (cacheHours.has(h)) {
        const cached = await db.get(hourKey(site.id, date, h), { type: "json", consistency: "strong" }).catch(() => null);
        if (cached && typeof cached === "object") {
          hourCache.set(hk, { at: Date.now(), value: cached });
          return cached;
        }
      }
      const rk = rawByHour.get(h);
      if (rk && rk.length) {
        const events = await fetchEvents(db, rk);
        if (events.length) {
          const agg = aggregate(events, { siteId: site.id, date, scope: "hour", hour: h });
          agg.storedAt = Date.now();
          await db.setJSON(hourKey(site.id, date, h), agg).catch(() => null);
          hourCache.set(hk, { at: Date.now(), value: agg });
          return agg;
        }
      }
      hourCache.set(hk, { at: Date.now(), value: null });
      return null;
    })());
  }
  const curKeys = rawByHour.get(curHour) || [];
  const eventsP = curKeys.length ? fetchEvents(db, curKeys).catch(() => []) : Promise.resolve([]);
  const recentP = recentVisits(db, rawKeys).catch(() => []);
  // 近 30 分钟窗口跨到上一个小时时，再读上一个小时的原始明细（当天明细在日结算前都还在）
  const prevHourKeys = curHour > 0 && minuteInTz(now, tz) < 30 ? (rawByHour.get(curHour - 1) || []) : [];
  const prevEventsP = prevHourKeys.length ? fetchEvents(db, prevHourKeys).catch(() => []) : Promise.resolve([]);
  const [pastAggs, events, recent, prevEvents] = await Promise.all([Promise.all(tasks), eventsP, recentP, prevEventsP]);
  for (const a2 of pastAggs) if (a2) past.push(a2);
  const partials = past;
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
  // 近 30 分钟：按分钟分桶的浏览量与访客数，以及窗口内浏览最多的页面
  const nowMinute = Math.floor(now / 60000) * 60000;
  const minutes = [];
  for (let i = 29; i >= 0; i--) minutes.push({ t: nowMinute - i * 60000, pv: 0, uv: 0 });
  const minSeen = minutes.map(() => new Set());
  const pageCount = new Map();
  const winStart = nowMinute - 29 * 60000;
  const winEnd = nowMinute + 60000;
  for (const ev of prevEvents.concat(events)) {
    if (!ev || ev.k !== "p" || ev.t < winStart || ev.t >= winEnd) continue;
    const idx = Math.floor((ev.t - winStart) / 60000);
    if (idx < 0 || idx >= 30) continue;
    minutes[idx].pv += 1;
    if (ev.v) minSeen[idx].add(ev.v);
    const p = ev.p || "/";
    pageCount.set(p, (pageCount.get(p) || 0) + 1);
  }
  for (let i = 0; i < 30; i++) minutes[i].uv = minSeen[i].size;
  const livePages = Array.from(pageCount.entries()).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 6);
  const value = { agg, realtime: { pv: pv5, uv: seen5.size, minutes, pages: livePages }, recent };
  liveCache.set(ck, { at: now, value });
  return value;
}

/** 过去的某一天：有日聚合就直接用；否则从原始事件结算并落盘，再清掉明细 */
export async function finalizeDay(db, site, date) {
  const ck = `${site.id}|${date}`;
  const hit = dayCache.get(ck);
  if (hit && Date.now() - hit.at < DAY_CACHE_MS) return hit.value;
  const key = aggKey(site.id, date);
  const cached = await db.get(key, { type: "json", consistency: "strong" }).catch(() => null);
  if (cached && typeof cached === "object" && Number.isFinite(cached.pv)) {
    if (dayCache.size > 500) dayCache.clear();
    dayCache.set(ck, { at: Date.now(), value: cached });
    return cached;
  }

  const [rawKeys, hourKeys] = await Promise.all([
    listJsonKeys(db, rawDayPrefix(site.id, date)),
    listJsonKeys(db, hourDayPrefix(site.id, date)),
  ]);
  if (!rawKeys.length && !hourKeys.length) {
    if (dayCache.size > 500) dayCache.clear();
    dayCache.set(ck, { at: Date.now(), value: null });
    return null;
  }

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
  if (dayCache.size > 500) dayCache.clear();
  dayCache.set(ck, { at: Date.now(), value: agg });
  return agg;
}

function pairs(map, limit) {
  const arr = Object.entries(map || {});
  arr.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return arr.slice(0, limit).map(([k, v]) => [k, v]);
}

/* 页面分组规则匹配：支持 * 通配（按 * 分段前后匹配）；无 * 时按路径前缀匹配（含子路径） */
function groupMatches(rule, path) {
  const r = String(rule || "");
  if (!r) return false;
  if (r.indexOf("*") >= 0) {
    const parts = r.split("*");
    let pos = 0;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (!part) continue;
      const idx = path.indexOf(part, pos);
      if (idx < 0) return false;
      if (i === 0 && idx !== 0) return false;
      pos = idx + part.length;
    }
    const last = parts[parts.length - 1];
    if (last && !path.endsWith(last)) return false;
    return true;
  }
  const base = r.length > 1 && r.endsWith("/") ? r.slice(0, -1) : r;
  return path === base || path.startsWith(base + "/");
}

function segList(map) {
  const out = [];
  for (const [k, v] of Object.entries(map || {})) {
    if (!Array.isArray(v) || !(v[0] > 0)) continue;
    out.push([k, Math.round(v[0]), Math.round(v[1]), Math.round(v[2]), Math.round(v[3])]);
  }
  out.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return out;
}

/** 把「分组\t项」键的计数映射拆成 分组 → [[项, 次数], …]（降序，最多 limit 条） */
function groupTabs(map, groupIndex, limit) {
  const out = new Map();
  for (const [k, n] of Object.entries(map || {})) {
    const i = k.indexOf("\t");
    if (i <= 0) continue;
    const a = k.slice(0, i);
    const b = k.slice(i + 1);
    if (!a || !b) continue;
    const g = groupIndex === 0 ? a : b;
    const v = groupIndex === 0 ? b : a;
    let arr = out.get(g);
    if (!arr) out.set(g, (arr = []));
    arr.push([v, Math.max(0, Number(n) || 0)]);
  }
  for (const arr of out.values()) {
    arr.sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1));
    if (arr.length > limit) arr.length = limit;
  }
  return out;
}

function rangeShape(agg) {
  const engN = Math.max(0, Math.round(agg.engN || 0));
  const perfN = Math.max(0, Math.round(agg.perfN || 0));
  const lcpHist = normHist(agg.lcpHist, 5);
  const lcpN = lcpHist.reduce((a, b) => a + b, 0);
  const fcpHist = normHist(agg.fcpHist, 4);
  const fcpN = Math.max(0, Math.round(Number(agg.fcpN) || 0));
  const readPages = [];
  for (const [p, v] of Object.entries(agg.pread || {})) {
    if (!Array.isArray(v) || !(v[0] > 0)) continue;
    readPages.push([p, v[0], Math.round(v[1] / v[0]), Math.round(v[2] / v[0])]);
  }
  readPages.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const perfPages = [];
  for (const [p, v] of Object.entries(agg.pperf || {})) {
    if (!Array.isArray(v) || !(v[0] > 0)) continue;
    const ln = v[3] || 0;
    perfPages.push([p, v[0], ln ? Math.round(v[1] / ln) : 0, Math.round(v[2] / v[0]), ln]);
  }
  perfPages.sort((a, b) => b[2] - a[2] || b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  // 页面表现：按浏览量取前 20 个页面，返回 [页面, 浏览, 访问次数, 跳出次数, 平均停留秒]
  const pageStats = [];
  const pstat = agg.pstat && typeof agg.pstat === "object" ? agg.pstat : {};
  for (const [p, pv] of pairs(agg.pages, 50)) {
    const ps = pstat[p];
    if (!Array.isArray(ps) || ps.length < 4) continue;
    pageStats.push([p, pv, Math.round(ps[0]), Math.round(ps[1]), ps[3] ? Math.round(ps[2] / ps[3]) : 0]);
    if (pageStats.length >= 20) break;
  }
  // 推广落地页：campLands 的键为「推广标签\t落地页」，每个标签取会话最多的落地页
  const landTop = new Map();
  for (const [k, n] of Object.entries(agg.campLands || {})) {
    const i = k.indexOf("\t");
    if (i <= 0) continue;
    const label = k.slice(0, i);
    const page = k.slice(i + 1);
    const cur = landTop.get(label);
    if (!cur || n > cur[1] || (n === cur[1] && page < cur[0])) landTop.set(label, [page, n]);
  }
  // 推广明细：把「来源 / 媒介 / 活动」标签拆回三列（缺失的列留空），并带上主要落地页，按浏览量排序
  const utmMap = new Map();
  for (const [label, n] of pairs(agg.campaigns, 40)) {
    const parts = String(label).split(" / ");
    const src = parts[0] || "";
    const med = parts.length > 1 ? parts[1] : "";
    const camp = parts.length > 2 ? parts.slice(2).join(" / ") : "";
    const key = `${src}\t${med}\t${camp}`;
    const cur = utmMap.get(key) || { n: 0, land: "", landN: 0 };
    cur.n += Number(n) || 0;
    const lt = landTop.get(label);
    if (lt && lt[1] > cur.landN) { cur.land = lt[0]; cur.landN = lt[1]; }
    utmMap.set(key, cur);
  }
  const utms = Array.from(utmMap.entries()).map(([k, v]) => {
    const [src, med, camp] = k.split("\t");
    return [src || "", med || "", camp || "", v.n, v.land || ""];
  });
  utms.sort((a, b) => b[3] - a[3] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  // AI 引流：来自 AI 助手 / AI 搜索的浏览、来源与落地页
  const aiSources = pairs(agg.aiRefs, 10);
  const aiPv = aiSources.reduce((a, b) => a + (Number(b[1]) || 0), 0);
  // 体验信号：连续快速点击（rage click）次数、元素与页面
  const rageEls = pairs(agg.rageEls, 8);
  const rageTotal = rageEls.reduce((a, b) => a + (Number(b[1]) || 0), 0);
  // 站内搜索词（按搜索次数）与分群下钻（各渠道 / 设备下的热门页面与事件）
  const searchTerms = pairs(agg.searches, 12);
  const searchN = searchTerms.reduce((a, b) => a + (Number(b[1]) || 0), 0);
  const chPages = groupTabs(agg.pageCh, 0, 10);
  const chEvents = groupTabs(agg.evCh, 0, 8);
  const devPages = groupTabs(agg.pageDev, 0, 10);
  const devEvents = groupTabs(agg.evDev, 0, 8);
  const segDetailOf = (list, pagesMap, eventsMap) => list.map(([k]) => [k, pagesMap.get(k) || [], eventsMap.get(k) || []]);
  // 设备 × 渠道交叉分群：[设备, 渠道, 浏览, 访问次数, 跳出次数, 停留秒数]，按访问次数降序（最多 12 条）
  const segCross = Object.entries(agg.segX || {})
    .map(([k, v]) => {
      const i = k.indexOf("\t");
      const dev = i >= 0 ? k.slice(0, i) : k;
      const ch = i >= 0 ? k.slice(i + 1) : "";
      return [dev, ch, Math.round(v[0] || 0), Math.round(v[1] || 0), Math.round(v[2] || 0), Math.round(Number(v[3]) || 0)];
    })
    .filter((r) => r[2] > 0 || r[3] > 0)
    .sort((a, b) => b[3] - a[3] || b[2] - a[2] || String(a[0]).localeCompare(String(b[0])) || String(a[1]).localeCompare(String(b[1])))
    .slice(0, 12);
  return {
    pv: agg.pv,
    uv: uvOf(agg),
    sessions: agg.sessions,
    bounces: agg.bounces,
    dur: Math.round(agg.dur),
    hours: agg.hours,
    pages: pairs(agg.pages, 50),
    entries: pairs(agg.entries, 20),
    exits: pairs(agg.exits, 20),
    refs: pairs(agg.refs, 30),
    campaigns: pairs(agg.campaigns, 20),
    utms: utms.slice(0, 20),
    channels: pairs(agg.channels, 8),
    ai: aiPv ? { pv: aiPv, sources: aiSources, pages: pairs(agg.aiPages, 8) } : null,
    devices: pairs(agg.devices, 6),
    browsers: pairs(agg.browsers, 12),
    os: pairs(agg.os, 12),
    countries: pairs(agg.countries, 20),
    events: pairs(agg.events, 20),
    props: pairs(agg.props, 20),
    languages: pairs(agg.langs, 12),
    screens: pairs(agg.screens, 8),
    durHist: normHist(agg.durHist, 5),
    depthHist: normHist(agg.depthHist, 5),
    pageStats,
    segments: {
      devices: segList(agg.segDev),
      channels: segList(agg.segCh),
      cross: segCross,
      detail: {
        channels: segDetailOf(segList(agg.segCh), chPages, chEvents),
        devices: segDetailOf(segList(agg.segDev), devPages, devEvents),
      },
    },
    search: searchN ? { n: searchN, terms: searchTerms } : null,
    errors: pairs(agg.errors, 20),
    errorPages: pairs(agg.errorPages, 12),
    errorMeta: { release: pairs(agg.errRel, 6), env: pairs(agg.errEnv, 6) },
    frust: rageTotal ? { rage: rageTotal, els: rageEls, pages: pairs(agg.ragePages, 6) } : null,
    titles: agg.titles && typeof agg.titles === "object" ? agg.titles : {},
    read: engN ? {
      n: engN,
      avgSec: Math.round((Number(agg.engSum) || 0) / engN),
      avgDepth: Math.round((Number(agg.sdSum) || 0) / engN),
      edHist: normHist(agg.engHist, 5),
      sdHist: normHist(agg.sdHist, 5),
      pages: readPages.slice(0, 8),
    } : null,
    perf: perfN ? {
      n: perfN,
      lcp: lcpN ? Math.round((Number(agg.perfLcp) || 0) / lcpN) : 0,
      fcp: fcpN ? Math.round((Number(agg.perfFcp) || 0) / fcpN) : 0,
      fcpN,
      ttfb: Math.round((Number(agg.perfTtfb) || 0) / perfN),
      dcl: Math.round((Number(agg.perfDcl) || 0) / perfN),
      load: Math.round((Number(agg.perfLoad) || 0) / perfN),
      cls: Math.round(((Number(agg.perfCls) || 0) / perfN) * 1000) / 1000,
      lcpHist,
      fcpHist,
      ttfbHist: normHist(agg.ttfbHist, 5),
      clsHist: normHist(agg.clsHist, 4),
      pages: perfPages.slice(0, 8),
    } : null,
  };
}

/** 读取近 N 天（含今天）或自定义区间（from ~ to，最多 RANGE_DAYS_MAX 天）的完整统计与对比周期概览
    可选 cmpFrom / cmpTo 指定任意对比区间（同样最多 RANGE_DAYS_MAX 天、不晚于今天），不传时默认对比紧邻的前一段等长区间 */
export async function buildStats(db, site, days, now = Date.now(), { fresh = false, from = "", to = "", cmpFrom = "", cmpTo = "" } = {}) {
  if (Number(site.retention) > 0) await purgeExpired(db, site, now).catch(() => 0);
  const tz = site.tz || DEFAULT_TZ;
  const today = dateKeyInTz(now, tz);
  const daySpan = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000) + 1;
  let endDate = today;
  let startDate = shiftDate(today, -(Math.max(1, days) - 1));
  // 自定义区间：from / to 都合法、from ≤ to ≤ 今天、跨度不超过 RANGE_DAYS_MAX 天才生效，否则退回近 N 天
  if (isoDateOk(from) && isoDateOk(to) && from <= to && to <= today) {
    const span = daySpan(from, to);
    if (span >= 1 && span <= RANGE_DAYS_MAX) {
      startDate = from;
      endDate = to;
    }
  }
  // 自定义对比区间：合法时替代默认的「紧邻前一段」，长度可与当前区间不同，趋势图按结束日对齐
  let cmpStart = "";
  let cmpEnd = "";
  if (isoDateOk(cmpFrom) && isoDateOk(cmpTo) && cmpFrom <= cmpTo && cmpTo <= today) {
    const span = daySpan(cmpFrom, cmpTo);
    if (span >= 1 && span <= RANGE_DAYS_MAX) {
      cmpStart = cmpFrom;
      cmpEnd = cmpTo;
    }
  }
  const cmpOn = !!cmpStart;
  const sk = `${site.id}|${startDate}|${endDate}|${cmpOn ? cmpStart + "~" + cmpEnd : ""}`;
  if (!fresh) {
    const hit = statsCache.get(sk);
    if (hit && now - hit.at < STATS_CACHE_MS) return hit.value;
  }
  const dateList = [];
  for (let d = startDate; d <= endDate; d = shiftDate(d, 1)) dateList.push(d);
  days = dateList.length;
  // 对比区间日期（升序）：自定义时为其整段，否则为紧邻的前 days 天
  const prevList = [];
  if (cmpOn) {
    for (let d = cmpStart; d <= cmpEnd; d = shiftDate(d, 1)) prevList.push(d);
  } else {
    for (let i = days - 1; i >= 0; i--) prevList.push(shiftDate(startDate, -(i + 1)));
  }
  // 趋势图按对比区间结束日对齐（默认即 startDate 的前一天）
  const alignEnd = cmpOn ? cmpEnd : shiftDate(startDate, -1);
  // 留存表需要回看最多 8 周（56 天）；自定义对比区间可能不覆盖这段，按需补齐更早的日期
  const retBack = days >= 30 ? Math.max(0, RETENTION_WEEKS * 7 - days) : 0;
  const extraDates = [];
  for (let k = 1; k <= retBack; k++) extraDates.push(shiftDate(startDate, -k));

  // 今天用实时聚合（区间不含今天时不用读实时）；过去日与对比周期一起限并发读取。
  // 先一次列出站点已有数据的日期（日聚合 / 原始事件 / 小时缓存），空日期直接跳过，不再逐日 list + get。
  const liveNeeded = endDate === today;
  const pastDates = dateList.filter((d) => d !== today);
  const needDates = Array.from(new Set(pastDates.concat(prevList, extraDates)));
  const [live, aggKeys, rawKeysAll, hourKeysAll] = await Promise.all([
    liveNeeded ? liveDay(db, site, now, { fresh }) : Promise.resolve({ agg: null, realtime: { pv: 0, uv: 0 }, recent: [] }),
    listJsonKeys(db, `agg/${site.id}/`).catch(() => null),
    listJsonKeys(db, `ev/${site.id}/`).catch(() => null),
    listJsonKeys(db, `hour/${site.id}/`).catch(() => null),
  ]);
  const listed = Array.isArray(aggKeys) && Array.isArray(rawKeysAll) && Array.isArray(hourKeysAll);
  const aggDates = new Set();
  const dataDates = new Set();
  if (listed) {
    const ap = `agg/${site.id}/`;
    for (const k of aggKeys) if (k.startsWith(ap) && k.endsWith(".json")) aggDates.add(k.slice(ap.length, -5));
    const ep = `ev/${site.id}/`;
    for (const k of rawKeysAll) if (k.startsWith(ep)) dataDates.add(k.slice(ep.length, ep.length + 10));
    const hp = `hour/${site.id}/`;
    for (const k of hourKeysAll) if (k.startsWith(hp)) dataDates.add(k.slice(hp.length, hp.length + 10));
  }
  const dayAggs = await mapLimit(needDates, 8, async (d) => {
    const ck = `${site.id}|${d}`;
    const hit = dayCache.get(ck);
    if (hit && Date.now() - hit.at < DAY_CACHE_MS) return hit.value;
    if (listed && !aggDates.has(d) && !dataDates.has(d)) {
      if (dayCache.size > 500) dayCache.clear();
      dayCache.set(ck, { at: Date.now(), value: null });
      return null;
    }
    return finalizeDay(db, site, d);
  });

  const loadedByDate = new Map();
  for (let i = 0; i < needDates.length; i++) loadedByDate.set(needDates[i], dayAggs[i]);
  const aggOn = (d) => (d === today ? live.agg : loadedByDate.get(d) || null);
  const prevAggs = prevList.map(aggOn);

  const rangeAggs = [];
  const series = [];
  for (const d of dateList) {
    const agg = aggOn(d);
    rangeAggs.push(agg);
    series.push({
      d,
      pv: agg ? agg.pv : 0,
      uv: agg ? uvOf(agg) : 0,
      sessions: agg ? agg.sessions : 0,
      bounces: agg ? agg.bounces : 0,
      dur: agg ? Math.round(agg.dur) : 0,
    });
  }
  const range = mergeAggs(rangeAggs, { siteId: site.id, date: today, scope: "range" });
  delete range.hour;

  const prevAgg = mergeAggs(prevAggs, { siteId: site.id, date: today, scope: "prev", journeys: false });

  // 对比区间逐日序列：趋势图与当前周期按结束日对齐；自定义对比区间较短时，前面几天补 0
  const prevSeries = [];
  for (let i = 0; i < days; i++) {
    const d = shiftDate(alignEnd, -(days - 1 - i));
    const inRange = cmpOn ? d >= cmpStart && d <= cmpEnd : true;
    const a = inRange ? aggOn(d) : null;
    prevSeries.push({
      d,
      pv: a ? a.pv : 0,
      uv: a ? uvOf(a) : 0,
      sessions: a ? a.sessions : 0,
      bounces: a ? a.bounces : 0,
      dur: a ? Math.round(a.dur) : 0,
    });
  }

  // 新访客 / 回访访客：当前周期出现 2 天及以上，或上一周期也出现过，计为回访
  const prevSeen = new Set();
  for (const a of prevAggs) {
    if (a && Array.isArray(a.visitors)) for (const v of a.visitors) prevSeen.add(v);
  }
  // 逐日新老访客：以「上一周期 + 本周期此前日期」为已出现集合（区间内首次出现算新访客）
  const seenBefore = new Set(prevSeen);
  for (let i = 0; i < rangeAggs.length; i++) {
    const a = rangeAggs[i];
    const uniq = new Set(a && Array.isArray(a.visitors) ? a.visitors : []);
    let nw = 0;
    let rt = 0;
    for (const v of uniq) {
      if (seenBefore.has(v)) rt += 1;
      else nw += 1;
    }
    for (const v of uniq) seenBefore.add(v);
    series[i].newUv = nw;
    series[i].returningUv = rt;
  }
  const dayCount = new Map();
  for (const a of rangeAggs) {
    if (!a || !Array.isArray(a.visitors)) continue;
    for (const v of new Set(a.visitors)) dayCount.set(v, (dayCount.get(v) || 0) + 1);
  }
  let returning = 0;
  for (const [v, n] of dayCount) if (n >= 2 || prevSeen.has(v)) returning += 1;
  const rangeOut = rangeShape(range);
  const returningUv = Math.min(returning, rangeOut.uv);
  rangeOut.returningUv = returningUv;
  rangeOut.newUv = Math.max(0, rangeOut.uv - returningUv);
  // 访客到访天数分布：同一访客在统计区间内到访过几天（1 天 / 2–3 天 / 4–7 天 / 8 天以上）
  const visitDays = [0, 0, 0, 0];
  for (const n of dayCount.values()) visitDays[n <= 1 ? 0 : n <= 3 ? 1 : n <= 7 ? 2 : 3] += 1;
  rangeOut.visitDays = visitDays;
  // 回访间隔分布：同一访客相邻两次到访相隔几天（次日 / 2–3 天 / 4–7 天 / 8–14 天 / 15 天以上）
  const visitorDays = new Map();
  for (let i = 0; i < rangeAggs.length; i++) {
    const a = rangeAggs[i];
    if (!a || !Array.isArray(a.visitors)) continue;
    for (const v of new Set(a.visitors)) {
      let arr = visitorDays.get(v);
      if (!arr) visitorDays.set(v, (arr = []));
      arr.push(i);
    }
  }
  const returnGaps = [0, 0, 0, 0, 0];
  for (const arr of visitorDays.values()) {
    for (let k = 1; k < arr.length; k++) {
      const gap = arr[k] - arr[k - 1];
      returnGaps[gap <= 1 ? 0 : gap <= 3 ? 1 : gap <= 7 ? 2 : gap <= 14 ? 3 : 4] += 1;
    }
  }
  rangeOut.returnGaps = returnGaps;

  // 转化目标（最多 5 个，兼容旧的单个 goal）：事件名或页面路径的转化次数与转化率（转化次数 ÷ 访问次数）
  const goals = (Array.isArray(site.goals) && site.goals.length ? site.goals : (site.goal ? [site.goal] : [])).slice(0, 5);
  if (goals.length) {
    const countGoal = (agg, name) => {
      if (!agg) return 0;
      const info = goalInfo(name);
      if (!info) return 0;
      if (info.type === "page") return (agg.pages && agg.pages[name]) || 0;
      // 带属性条件的事件目标：命中「事件 · 键=值」的属性计数（键与聚合时的截断规则一致）
      if (info.type === "prop") return (agg.props && agg.props[(info.name + " · " + info.key + "=" + info.value).slice(0, 80)]) || 0;
      return (agg.events && agg.events[name]) || 0;
    };
    rangeOut.goals = goals.map((name) => {
      const info = goalInfo(name);
      const conversions = countGoal(range, name);
      const src = goalSources(range, name, 6);
      const gb = goalBreakdown(range, name, 8);
      return {
        name,
        type: info ? info.type : "event",
        conversions,
        rate: range.sessions ? (conversions / range.sessions) * 100 : 0,
        prevConversions: countGoal(prevAgg, name),
        // 逐日转化次数（与 series 对齐），用于目标卡片里的迷你趋势柱图
        series: rangeAggs.map((a) => countGoal(a, name)),
        sources: src.refs,
        sourceTotal: src.total,
        // 会话级的完成会话数 / 重复转化（次/会话）与入口分群拆解（旧聚合或属性目标为空）
        sessions: gb ? gb.sessions : null,
        repeat: gb && gb.sessions ? conversions / gb.sessions : 0,
        breakdown: gb ? gb.breakdown : null,
        // 完成会话常经过的页面 [[页面, 包含该页的完成会话数], …]（最多 6 条）
        pages: gb ? gb.pages : [],
      };
    });
    rangeOut.goal = rangeOut.goals[0];
  }

  // 事件分析明细（前 20 个事件）：每日次数、上期总数、属性分布与设备 / 渠道 / 常见页面，用于事件详情弹窗
  const evChMap = groupTabs(range.evCh, 1, 4);
  const evDevMap = groupTabs(range.evDev, 1, 4);
  const evPageMap = groupTabs(range.evPages, 0, 4);
  rangeOut.eventDetail = (rangeOut.events || []).slice(0, 20).map(([name, total]) => {
    const pre = name + " · ";
    const props = [];
    for (const [k, n] of Object.entries(range.props || {})) {
      if (!k.startsWith(pre)) continue;
      props.push([k.slice(pre.length), n]);
    }
    props.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    return {
      name,
      total,
      prevTotal: (prevAgg.events && prevAgg.events[name]) || 0,
      series: rangeAggs.map((a) => (a && a.events && a.events[name]) || 0),
      props: props.slice(0, 8),
      channels: evChMap.get(name) || [],
      devices: evDevMap.get(name) || [],
      pages: evPageMap.get(name) || [],
    };
  });

  // 页面分析明细（前 20 个页面）：每日浏览量、访问次数 / 跳出 / 平均停留、入口 / 退出、页面标题与渠道 / 设备构成
  const pstatMap = range.pstat || {};
  const entriesMap = range.entries || {};
  const exitsMap = range.exits || {};
  const titlesMap = range.titles || {};
  const pageChMap = groupTabs(range.pageCh, 1, 4);
  const pageDevMap = groupTabs(range.pageDev, 1, 4);
  const trans = pageTransitions(range);
  rangeOut.pageDetail = (rangeOut.pages || []).slice(0, 20).map(([page, pv]) => {
    const ps = pstatMap[page] || [0, 0, 0, 0];
    return {
      page,
      pv,
      sessions: Math.round(ps[0] || 0),
      bounces: Math.round(ps[1] || 0),
      avgSec: ps[3] ? Math.round(ps[2] / ps[3]) : 0,
      entries: entriesMap[page] || 0,
      exits: exitsMap[page] || 0,
      title: titlesMap[page] || "",
      series: rangeAggs.map((a) => (a && a.pages && a.pages[page]) || 0),
      channels: pageChMap.get(page) || [],
      devices: pageDevMap.get(page) || [],
      prev: trans.top(trans.prev, page, 5),
      next: trans.top(trans.next, page, 5),
    };
  });

  // 页面分组：按站点配置的「规则 = 分组名」把页面归组（未命中规则的归入「未分组」）
  const groupRules = Array.isArray(site.groups) ? site.groups : [];
  if (groupRules.length) {
    const gm = new Map();
    const pickGroup = (p) => {
      for (const g of groupRules) if (g && groupMatches(g.p, p)) return g.n;
      return "未分组";
    };
    for (const [p, pv] of Object.entries(range.pages || {})) {
      const n = Number(pv) || 0;
      if (!n) continue;
      const gname = pickGroup(p);
      let row = gm.get(gname);
      if (!row) gm.set(gname, (row = [0, 0, 0, "", 0]));
      row[0] += n;
      row[1] += Number((range.entries || {})[p]) || 0;
      row[2] += Number((range.exits || {})[p]) || 0;
      if (n > row[4]) {
        row[3] = p;
        row[4] = n;
      }
    }
    rangeOut.pageGroups = Array.from(gm.entries())
      .map(([name, r]) => [name, r[0], r[1], r[2], r[3], r[4]])
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  } else {
    rangeOut.pageGroups = [];
  }

  // 活跃热力图：周一至周日 × 24 小时（来自各日聚合的 hours）
  const heat = Array.from({ length: 7 }, () => new Array(24).fill(0));
  for (let i = 0; i < dateList.length; i++) {
    const a = rangeAggs[i];
    if (!a || !Array.isArray(a.hours)) continue;
    const [yy, mm, dd] = dateList[i].split("-").map(Number);
    const row = (new Date(Date.UTC(yy, mm - 1, dd)).getUTCDay() + 6) % 7; // 0 = 周一
    for (let h = 0; h < 24; h++) heat[row][h] += Number(a.hours[h]) || 0;
  }
  rangeOut.heat = heat;

  // 常见访问路径（合并后的会话序列，只看页面）与逐日统计的转化漏斗
  rangeOut.journeys = topJourneys(range, 8);
  const funnelSteps = Array.isArray(site.funnel) ? site.funnel : [];
  if (funnelSteps.length >= 2) {
    const funnelMode = funnelModeOf(site);
    const total = new Array(funnelSteps.length).fill(0);
    const prevTotal = new Array(funnelSteps.length).fill(0);
    let sampled = false;
    let tracked = 0; // 含会话步骤序列的访问次数（升级前的旧日聚合没有序列，不计入分母）
    let prevTracked = 0;
    const completedSeries = [];
    for (const a of rangeAggs) {
      if (!a) {
        completedSeries.push(0);
        continue;
      }
      const c = funnelCounts(a, funnelSteps, funnelMode);
      for (let i = 0; i < total.length; i++) total[i] += c[i];
      completedSeries.push(c[c.length - 1]);
      if (Array.isArray(a.journeys)) tracked += a.sessions || 0;
      if (a.journeySkipped) sampled = true;
    }
    for (const a of prevAggs) {
      if (!a) continue;
      const c = funnelCounts(a, funnelSteps, funnelMode);
      for (let i = 0; i < prevTotal.length; i++) prevTotal[i] += c[i];
      if (Array.isArray(a.journeys)) prevTracked += a.sessions || 0;
    }
    const entered = total[0];
    const completed = total[total.length - 1];
    const prevEntered = prevTotal[0];
    const prevCompleted = prevTotal[prevTotal.length - 1];
    rangeOut.funnel = {
      mode: funnelMode,
      flex: funnelMode === "flex",
      steps: funnelSteps.map((step, i) => ({
        step,
        count: total[i],
        rate: entered ? (total[i] / entered) * 100 : 0,
        drop: i === 0 || !total[i - 1] ? 0 : (1 - total[i] / total[i - 1]) * 100,
        prevCount: prevTotal[i],
        prevRate: prevEntered ? (prevTotal[i] / prevEntered) * 100 : 0,
      })),
      entered,
      completed,
      tracked,
      rate: tracked ? (completed / tracked) * 100 : 0,
      prevCompleted,
      prevTracked,
      prevRate: prevTracked ? (prevCompleted / prevTracked) * 100 : 0,
      sampled,
      // 逐日完整完成次数（与 series 对齐），用于漏斗卡片的迷你趋势柱图
      series: completedSeries,
    };
    // 完成漏斗的会话按入口来源归因
    const fs = funnelSources(range, funnelSteps, 6, funnelMode);
    rangeOut.funnel.sources = fs.refs;
    rangeOut.funnel.sourceTotal = fs.total;
    // 每一步按入口分群（设备 / 浏览器 / 系统 / 地区 / 渠道）拆解
    rangeOut.funnel.breakdown = funnelBreakdown(range, funnelSteps, funnelMode, 6);
  }

  // 页面流向（相邻页面步骤）与每周留存表（仅近 30 / 90 天窗口足够 8 周）
  rangeOut.flows = topFlows(range, 8);
  if (days >= 30) {
    // 留存表的 8 周窗口：当前区间 + 对比区间 + 为窗口补齐的更早日期（按日期取值，与对比区间长度无关）
    const byDate = new Map();
    for (const d of new Set(dateList.concat(needDates))) byDate.set(d, aggOn(d));
    rangeOut.retention = buildRetention(byDate, endDate, RETENTION_WEEKS);
  } else {
    rangeOut.retention = null;
  }

  // 区间内的事件标注（趋势图打点）
  const notes = (Array.isArray(site.notes) ? site.notes : [])
    .filter((n) => n && typeof n.d === "string" && n.d >= startDate && n.d <= endDate)
    .slice(0, 20);

  const value = {
    today,
    days,
    from: startDate,
    to: endDate,
    cmp: cmpOn,
    cmpFrom: cmpOn ? cmpStart : "",
    cmpTo: cmpOn ? cmpEnd : "",
    prevFrom: prevList[0] || "",
    prevTo: prevList[prevList.length - 1] || "",
    prevDays: prevList.length,
    series,
    prevSeries,
    range: rangeOut,
    prev: {
      pv: prevAgg.pv,
      uv: uvOf(prevAgg),
      sessions: prevAgg.sessions,
      bounces: prevAgg.bounces,
      dur: Math.round(prevAgg.dur),
    },
    realtime: live.realtime,
    recent: live.recent || [],
    notes,
  };
  // 今日 / 单日视图：返回对比时段 24 小时分布，用于时段对比；自定义对比跨多天时按日均折算
  if (days === 1) {
    let prevHours = (prevAgg.hours || []).map((n) => Number(n) || 0);
    if (cmpOn && prevList.length > 1) prevHours = prevHours.map((n) => Math.round(n / prevList.length));
    value.prevHours = prevHours;
  }
  if (statsCache.size > 200) statsCache.clear();
  statsCache.set(sk, { at: now, value });
  return value;
}
