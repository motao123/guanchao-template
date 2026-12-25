/* 观潮 · 聚合与统计单元测试（纯函数 + 内存存储） */
import test from "node:test";
import assert from "node:assert/strict";
import { memoryDb } from "./helpers.mjs";
import { utmOf, parseExclude, parseGoal, parseLabels, parseRetention, normalizeOrigin, parseCors, corsAllowed, isExcluded, hourInTz, dateKeyInTz, shiftDate } from "../cloud-functions/api/_core.js";
import { aggregate, mergeAggs, buildStats, dropLiveCache, purgeExpired } from "../cloud-functions/api/_agg.js";

const TZ = "Asia/Shanghai";

function ev(over = {}) {
  return {
    t: Date.UTC(2026, 11, 25, 4, 0, 0),
    k: "p",
    p: "/",
    r: "",
    d: "desktop",
    b: "chrome",
    o: "windows",
    c: "CN",
    h: 12,
    v: "visitor1",
    ...over,
  };
}

test("utmOf 解析推广参数：顺序拼接、容错与截断", () => {
  assert.equal(
    utmOf("/post?utm_source=WeChat&utm_medium=Social&utm_campaign=年终%20回顾&utm_content=ignored"),
    "WeChat / Social / 年终 回顾"
  );
  assert.equal(utmOf("https://example.test/a?foo=1&UTM_SOURCE=newsletter"), "newsletter");
  assert.equal(utmOf("/a?utm_campaign=only"), "only");
  assert.equal(utmOf("/a?utm_source=&utm_medium= / "), "");
  assert.equal(utmOf("/plain/path"), "");
  assert.equal(utmOf(""), "");
  assert.equal(utmOf(null), "");
  const long = utmOf(`/a?utm_source=${"x".repeat(60)}&utm_medium=${"m".repeat(30)}&utm_campaign=${"y".repeat(60)}`);
  assert.equal(long.length, 96);
  const ctrl = utmOf("/a?utm_source=%00we%0Achat%1F");
  assert.equal(ctrl, "we chat");
});

test("aggregate 统计会话、跳出、停留、入口/退出与推广渠道", () => {
  const t0 = Date.UTC(2026, 11, 25, 2, 0, 0);
  const events = [
    ev({ t: t0, p: "/a", r: "baidu.com", u: "wechat / social / launch", v: "v1", h: 10 }),
    ev({ t: t0 + 10 * 60000, p: "/b", v: "v1", h: 10 }),
    ev({ t: t0 + 50 * 60000, p: "/c", v: "v1", h: 10 }), // 超过 30 分钟，新会话
    ev({ t: t0 + 5 * 60000, p: "/a", v: "v2", h: 10 }),
    { t: t0 + 11 * 60000, k: "e", e: "复制代码", v: "v1", h: 10 },
  ];
  const agg = aggregate(events, { siteId: "s1", date: "2026-12-25", scope: "day" });
  assert.equal(agg.pv, 4);
  assert.equal(agg.sessions, 3);
  assert.equal(agg.bounces, 2);
  assert.equal(agg.dur, 600);
  assert.deepEqual(agg.pages, { "/a": 2, "/b": 1, "/c": 1 });
  assert.deepEqual(agg.entries, { "/a": 2, "/c": 1 });
  assert.deepEqual(agg.exits, { "/b": 1, "/c": 1, "/a": 1 });
  assert.deepEqual(agg.campaigns, { "wechat / social / launch": 1 });
  assert.deepEqual(agg.events, { "复制代码": 1 });
  assert.deepEqual(agg.visitors.sort(), ["v1", "v2"]);
});

test("mergeAggs 兼容升级前的聚合（缺少 campaigns 字段）", () => {
  const oldAgg = {
    v: 1, site: "s1", date: "2026-12-20", scope: "day", pv: 3, sessions: 2, bounces: 1, dur: 120,
    visitors: ["old1", "old2"], visitorsOverflow: 0,
    hours: new Array(24).fill(0).map((_, i) => (i === 9 ? 3 : 0)),
    pages: { "/old": 3 }, entries: { "/old": 2 }, exits: { "/old": 2 },
    refs: { "baidu.com": 3 }, devices: { desktop: 3 }, browsers: { chrome: 3 }, os: { windows: 3 },
    countries: { CN: 3 }, events: {},
  };
  const newAgg = aggregate([ev({ p: "/new", u: "wechat / social / launch" })], { siteId: "s1", date: "2026-12-25", scope: "day" });
  const merged = mergeAggs([oldAgg, newAgg], { siteId: "s1", date: "2026-12-25", scope: "range" });
  assert.equal(merged.pv, 4);
  assert.deepEqual(merged.visitors.sort(), ["old1", "old2", "visitor1"]);
  assert.deepEqual(merged.campaigns, { "wechat / social / launch": 1 });
  assert.equal(merged.exits["/old"], 2);
  assert.equal(merged.entries["/new"], 1);
});

test("buildStats 返回入口/退出/推广渠道，结算过去日并兼容旧聚合", async () => {
  dropLiveCache();
  const db = memoryDb();
  const site = { id: "unit-site", name: "单元测试", tz: TZ, domains: ["unit.test"], public: false };
  const now = Date.UTC(2026, 11, 25, 4, 0, 0); // 北京时间 2026-12-25 12:00
  assert.equal(dateKeyInTz(now, TZ), "2026-12-25");
  assert.equal(hourInTz(now, TZ), 12);

  // 昨天两条原始明细（带 UTM，其中一条两页）
  const yBase = Date.UTC(2026, 11, 24, 2, 0, 0);
  await db.setJSON("ev/unit-site/2026-12-24/10/0001.json", ev({ t: yBase, p: "/from-utm", u: "zhihu / referral / 天气页", v: "y1", h: 10 }));
  await db.setJSON("ev/unit-site/2026-12-24/10/0002.json", ev({ t: yBase + 300000, p: "/second", v: "y1", h: 10 }));

  // 前天：升级前的旧日聚合（无 campaigns 字段）
  await db.setJSON("agg/unit-site/2026-12-23.json", {
    v: 1, site: "unit-site", date: "2026-12-23", scope: "day", final: true,
    pv: 5, sessions: 4, bounces: 2, dur: 300, visitors: ["old"], visitorsOverflow: 0,
    hours: new Array(24).fill(0), pages: { "/legacy": 5 }, entries: { "/legacy": 4 }, exits: { "/legacy": 4 },
    refs: { direct: 5 }, devices: { desktop: 5 }, browsers: { chrome: 5 }, os: { windows: 5 },
    countries: { CN: 5 }, events: {},
  });

  // 今天两条明细，其中一条是刚发生的（实时近 5 分钟）
  await db.setJSON("ev/unit-site/2026-12-25/12/0001.json", ev({ t: now - 4 * 60000, p: "/today", u: "wechat / social / launch", v: "t1", h: 12 }));
  await db.setJSON("ev/unit-site/2026-12-25/12/0002.json", ev({ t: now - 60000, p: "/today-b", v: "t2", h: 12 }));

  const stats = await buildStats(db, site, 7, now, { fresh: true });
  assert.equal(stats.series.length, 7);
  assert.equal(stats.series[6].d, "2026-12-25");
  assert.equal(stats.series[6].pv, 2);
  assert.equal(stats.series[5].pv, 2);
  assert.equal(stats.series[4].pv, 5);
  assert.equal(stats.series[0].pv, 0);
  assert.equal(stats.range.pv, 9);
  assert.deepEqual(stats.range.entries.map(([k]) => k).sort(), ["/from-utm", "/legacy", "/today", "/today-b"].sort());
  assert.equal(stats.range.exits.find(([k]) => k === "/second")[1], 1);
  assert.equal(stats.range.exits.find(([k]) => k === "/legacy")[1], 4);
  const camp = Object.fromEntries(stats.range.campaigns);
  assert.equal(camp["zhihu / referral / 天气页"], 1);
  assert.equal(camp["wechat / social / launch"], 1);
  assert.deepEqual(stats.realtime, { pv: 2, uv: 2 });
  assert.equal(stats.range.newUv, 4);
  assert.equal(stats.range.returningUv, 0);
  assert.equal(stats.recent.length, 2);
  assert.equal(stats.recent[0].p, "/today-b");
  assert.equal(stats.recent[1].p, "/today");
  assert.equal("v" in stats.recent[0], false);

  // 昨天被结算为日聚合，明细已清理；前天的旧聚合未被改写
  assert.equal(await db.get("ev/unit-site/2026-12-24/10/0001.json"), null);
  const yAgg = await db.get("agg/unit-site/2026-12-24.json", { type: "json" });
  assert.equal(yAgg.final, true);
  assert.equal(yAgg.pv, 2);
  const legacy = await db.get("agg/unit-site/2026-12-23.json", { type: "json" });
  assert.equal(legacy.pv, 5);

  // 冷缓存重复请求结果稳定；90 天周期也能正常返回
  const again = await buildStats(db, site, 7, now + 1000, { fresh: true });
  assert.deepEqual(again, stats);
  const days90 = await buildStats(db, site, 90, now, { fresh: true });
  assert.equal(days90.days, 90);
  assert.equal(days90.series.length, 90);
  assert.equal(days90.range.pv, 9);
});

test("parseExclude / isExcluded 忽略规则：前缀、通配符与边界", () => {
  assert.deepEqual(parseExclude("/admin\n /preview/* , admin2；\n\n/admin"), ["/admin", "/preview/*", "/admin2"]);
  assert.deepEqual(parseExclude(""), []);
  assert.equal(parseExclude("x".repeat(100))[0].length, 80);
  assert.equal(parseExclude(Array.from({ length: 40 }, (_, i) => "/p" + i)).length, 30);

  const site = { exclude: ["/admin", "/preview/*", "/old-*"] };
  for (const p of ["/admin", "/admin/", "/admin/users?tab=1", "/preview/abc?x=1", "/old-page", "/old-1"]) {
    assert.equal(isExcluded(site, p), true, p);
  }
  for (const p of ["/administrator", "/preview", "/blog/admin", "/new-page", "/"]) {
    assert.equal(isExcluded(site, p), false, p);
  }
  assert.equal(isExcluded({}, "/admin"), false);
  assert.equal(isExcluded({ exclude: [] }, "/admin"), false);
});

test("新老访客：昨天来过的访客算回访，首次出现算新访客", async () => {
  dropLiveCache();
  const db = memoryDb();
  const site = { id: "ret-site", tz: TZ, domains: ["ret.test"], public: false };
  const now = Date.UTC(2026, 11, 25, 4, 0, 0);
  await db.setJSON("ev/ret-site/2026-12-24/10/0001.json", ev({ t: Date.UTC(2026, 11, 24, 2, 0, 0), p: "/a", v: "v1", h: 10 }));
  await db.setJSON("ev/ret-site/2026-12-25/12/0001.json", ev({ t: now - 120000, p: "/a", v: "v1", h: 12 }));
  await db.setJSON("ev/ret-site/2026-12-25/12/0002.json", ev({ t: now - 60000, p: "/b", v: "v3", h: 12 }));

  const todayStats = await buildStats(db, site, 1, now, { fresh: true });
  assert.equal(todayStats.range.uv, 2);
  assert.equal(todayStats.range.returningUv, 1);
  assert.equal(todayStats.range.newUv, 1);
  assert.equal(todayStats.recent.length, 2);
  assert.equal(todayStats.recent[0].p, "/b");

  const weekStats = await buildStats(db, site, 7, now, { fresh: true });
  assert.equal(weekStats.range.uv, 2);
  assert.equal(weekStats.range.returningUv, 1);
  assert.equal(weekStats.range.newUv, 1);
  assert.equal(weekStats.range.returningUv + weekStats.range.newUv, weekStats.range.uv);
});


test("parseGoal / parseLabels：目标与页面别名规范化", () => {
  assert.equal(parseGoal(" 复制代码 "), "复制代码");
  assert.equal(parseGoal("/signup"), "/signup");
  assert.equal(parseGoal(" /pricing?utm_source=x&a=1 "), "/pricing?a=1");
  assert.equal(parseGoal(""), "");
  assert.equal(parseGoal(null), "");
  assert.equal(parseGoal("x".repeat(60)).length, 40);
  assert.equal(parseGoal("/" + "p".repeat(200)).length, 160);

  assert.deepEqual(
    parseLabels("/pricing = 价格方案\n/tools/ = 工具页；\nno-eq\n\n = 空"),
    { "/pricing": "价格方案", "/tools/": "工具页" }
  );
  assert.deepEqual(parseLabels({ download: "下载页", "/a": "A", "": "x", "/b": "" }), { "/download": "下载页", "/a": "A" });
  const many = {};
  for (let i = 0; i < 40; i++) many["/p" + i] = "页" + i;
  assert.equal(Object.keys(parseLabels(many)).length, 30);
  assert.equal(parseLabels("/long = " + "名".repeat(50))["/long"].length, 40);
  assert.deepEqual(parseLabels("/x\u0000y = a\u001fb"), { "/xy": "ab" });
  assert.deepEqual(parseLabels(""), {});
});

test("事件属性聚合与轻量目标转化统计（事件目标 / 页面目标）", async () => {
  dropLiveCache();
  const t0 = Date.UTC(2026, 11, 25, 4, 0, 0);
  const events = [
    ev({ t: t0 - 120000, p: "/pricing", v: "g1", h: 12 }),
    ev({ t: t0 - 60000, p: "/", v: "g1", h: 12 }),
    ev({ t: t0 - 10000, p: "/about", v: "g3", h: 12 }),
    { t: t0 - 70000, k: "e", e: "复制代码", a: { lang: "zh", plan: "pro" }, p: "/pricing", v: "g1", h: 12 },
    { t: t0 - 50000, k: "e", e: "复制代码", a: { lang: "zh" }, p: "/pricing", v: "g2", h: 12 },
    { t: t0 - 40000, k: "e", e: "外链 · github.com", p: "/", v: "g2", h: 12 },
  ];
  const agg = aggregate(events, { siteId: "goal-site", date: "2026-12-25", scope: "day" });
  assert.equal(agg.events["复制代码"], 2);
  assert.deepEqual(agg.props, { "复制代码 · lang=zh": 2, "复制代码 · plan=pro": 1 });

  const db = memoryDb();
  const site = { id: "goal-site", tz: TZ, domains: ["goal.test"], public: false, goal: "复制代码", labels: { "/pricing": "价格" } };
  const now = t0;
  for (let i = 0; i < events.length; i++) {
    await db.setJSON(`ev/goal-site/2026-12-25/12/000${i + 1}.json`, events[i]);
  }
  const st = await buildStats(db, site, 1, now, { fresh: true });
  assert.equal(st.range.goal.name, "复制代码");
  assert.equal(st.range.goal.conversions, 2);
  assert.equal(st.range.sessions, 2);
  assert.equal(st.range.goal.rate, 100);
  assert.equal(st.range.goal.prevConversions, 0);
  assert.deepEqual(st.range.props, [["复制代码 · lang=zh", 2], ["复制代码 · plan=pro", 1]]);
  assert.equal(st.range.events.find(([k]) => k === "外链 · github.com")[1], 1);

  const sitePage = { ...site, id: "goal-page", goal: "/pricing" };
  const db2 = memoryDb();
  for (let i = 0; i < events.length; i++) {
    await db2.setJSON(`ev/goal-page/2026-12-25/12/000${i + 1}.json`, events[i]);
  }
  const st2 = await buildStats(db2, sitePage, 1, now, { fresh: true });
  assert.equal(st2.range.goal.name, "/pricing");
  assert.equal(st2.range.goal.conversions, 1);
  assert.equal(st2.range.goal.rate, 50);

  // 未设置目标时不返回 goal 字段
  const st3 = await buildStats(db2, { ...sitePage, goal: "" }, 1, now, { fresh: true });
  assert.equal("goal" in st3.range, false);
});


test("parseRetention / parseCors / corsAllowed：保留天数与跨域白名单规范化", () => {
  assert.equal(parseRetention(0), 0);
  assert.equal(parseRetention("0"), 0);
  assert.equal(parseRetention(30), 30);
  assert.equal(parseRetention("365"), 365);
  assert.equal(parseRetention(3650), 3650);
  assert.equal(parseRetention(29), 0);
  assert.equal(parseRetention(3651), 0);
  assert.equal(parseRetention("abc"), 0);
  assert.equal(parseRetention(null), 0);
  assert.equal(parseRetention(90.7), 90);

  assert.equal(normalizeOrigin("https://App.Example.com/path?x=1"), "https://app.example.com");
  assert.equal(normalizeOrigin("http://localhost:3000/"), "http://localhost:3000");
  assert.equal(normalizeOrigin("*"), "*");
  assert.equal(normalizeOrigin("javascript:alert(1)"), "");
  assert.equal(normalizeOrigin("https://user:pw@example.com"), "");
  assert.deepEqual(
    parseCors("https://App.Example.com/a\nhttp://localhost:3000\nftp://bad\nhttps://app.example.com\n*"),
    ["https://app.example.com", "http://localhost:3000", "*"]
  );
  const many = Array.from({ length: 15 }, (_, i) => "https://a" + i + ".test");
  assert.equal(parseCors(many).length, 10);

  const site = { cors: ["https://app.example.com"] };
  assert.equal(corsAllowed(site, "https://app.example.com/some"), "https://app.example.com");
  assert.equal(corsAllowed(site, "https://evil.test"), "");
  assert.equal(corsAllowed({ cors: ["*"] }, "https://anything.test"), "https://anything.test");
  assert.equal(corsAllowed({}, "https://app.example.com"), "");
  assert.equal(corsAllowed(site, ""), "");
});

test("purgeExpired 按保留天数清理过期日聚合、明细与小时缓存", async () => {
  const db = memoryDb();
  const now = Date.UTC(2026, 11, 25, 4, 0, 0); // 北京时间 2026-12-25 12:00
  const today = dateKeyInTz(now, TZ);
  const oldDate = shiftDate(today, -40);
  const keepDate = shiftDate(today, -29); // 30 天保留的最早一天（含今天共 30 天）
  const recent = shiftDate(today, -1);
  const dump = JSON.stringify({ v: 1, pv: 1, sessions: 1, bounces: 0, dur: 0, visitors: ["x"], visitorsOverflow: 0, hours: new Array(24).fill(0), pages: {}, entries: {}, exits: {}, refs: {}, devices: {}, browsers: {}, os: {}, countries: {}, events: {}, props: {}, campaigns: {} });
  db.store.set(`agg/purge-site/${oldDate}.json`, dump);
  db.store.set(`ev/purge-site/${oldDate}/10/a.json`, JSON.stringify({ t: now, k: "p", p: "/" }));
  db.store.set(`hour/purge-site/${oldDate}/10.json`, dump);
  db.store.set(`agg/purge-site/${keepDate}.json`, dump);
  db.store.set(`ev/purge-site/${recent}/10/a.json`, JSON.stringify({ t: now, k: "p", p: "/" }));
  db.store.set(`agg/purge-site/${recent}.json`, dump);

  const site = { id: "purge-site", tz: TZ, retention: 30 };
  const removed = await purgeExpired(db, site, now, { force: true });
  assert.equal(removed, 3);
  assert.equal(db.store.has(`agg/purge-site/${oldDate}.json`), false);
  assert.equal(db.store.has(`ev/purge-site/${oldDate}/10/a.json`), false);
  assert.equal(db.store.has(`hour/purge-site/${oldDate}/10.json`), false);
  assert.equal(db.store.has(`agg/purge-site/${keepDate}.json`), true);
  assert.equal(db.store.has(`ev/purge-site/${recent}/10/a.json`), true);
  assert.equal(db.store.has(`agg/purge-site/${recent}.json`), true);

  // 未设置保留天数不清理
  assert.equal(await purgeExpired(db, { id: "purge-site", tz: TZ }, now, { force: true }), 0);
});
