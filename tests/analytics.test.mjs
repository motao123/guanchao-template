/* 观潮 · 聚合与统计单元测试（纯函数 + 内存存储） */
import test from "node:test";
import assert from "node:assert/strict";
import { memoryDb } from "./helpers.mjs";
import { utmOf, parseExclude, parseGoal, goalInfo, parseFunnelMode, parseGoals, parseLabels, parseGroups, parseFunnel, parseRetention, normalizeOrigin, parseCors, corsAllowed, isExcluded, hourInTz, dateKeyInTz, shiftDate, parseNotes, parseHook, screenBucket, cleanLang, channelOf, isAiHost, searchTermOf, parseViews } from "../cloud-functions/api/_core.js";
import { aggregate, mergeAggs, buildStats, dropLiveCache, purgeExpired, funnelCounts, topJourneys, topFlows, buildRetention, funnelSources, goalSources, recentSessions, goalBreakdown, funnelBreakdown } from "../cloud-functions/api/_agg.js";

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
  assert.equal(stats.realtime.pv, 2);
  assert.equal(stats.realtime.uv, 2);
  assert.equal(stats.realtime.minutes.length, 30);
  assert.equal(stats.realtime.minutes.reduce((a, m) => a + m.pv, 0), 2);
  assert.equal(stats.realtime.minutes[25].pv, 1); // now - 4 分钟
  assert.equal(stats.realtime.minutes[28].uv, 1); // now - 1 分钟
  assert.deepEqual(stats.realtime.pages, [["/today", 1], ["/today-b", 1]]);
  // 上一周期逐日序列（与当前 7 天按天对齐）
  assert.equal(stats.prevSeries.length, 7);
  assert.equal(stats.prevSeries[0].d, "2026-12-12");
  assert.equal(stats.prevSeries[6].d, "2026-12-18");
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
  // 带属性条件的事件目标（v27）
  assert.equal(parseGoal("下载 类型=PDF"), "下载 类型=PDF");
  assert.deepEqual(goalInfo("下载 类型=PDF"), { type: "prop", name: "下载", key: "类型", value: "PDF" });
  assert.deepEqual(goalInfo("/signup"), { type: "page", name: "/signup" });
  assert.deepEqual(goalInfo("复制代码"), { type: "event", name: "复制代码" });
  assert.equal(parseGoal("x".repeat(50) + " 类型=PDF").length, 40);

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

test("parseFunnel：2–6 步，页面路径与事件名规范化", () => {
  assert.deepEqual(parseFunnel(" /pricing?utm_source=x&a=1 \n 复制代码 \n\n"), ["/pricing?a=1", "复制代码"]);
  assert.deepEqual(parseFunnel(["/x", "", "注册", "a".repeat(50)]), ["/x", "注册", "a".repeat(40)]);
  assert.deepEqual(parseFunnel("仅一步"), []);
  assert.equal(parseFunnel(["/1", "/2", "/3", "/4", "/5", "/6", "/7"]).length, 6);
  assert.deepEqual(parseFunnel(["/a", "a\u0000b"]), ["/a", "ab"]);
  assert.deepEqual(parseFunnel(""), []);
  assert.deepEqual(parseFunnel(null), []);
});

test("aggregate 记录页面标题、停留/深度分布与会话步骤序列", () => {
  const t0 = Date.UTC(2026, 11, 25, 2, 0, 0);
  const events = [
    ev({ t: t0, p: "/a", v: "v1", h: 10, ti: "页面 A" }),
    ev({ t: t0 + 20000, p: "/b", v: "v1", h: 10, ti: "页面 B" }),
    ev({ t: t0 + 25000, p: "/b", v: "v1", h: 10 }),
    { t: t0 + 28000, k: "e", e: "注册", p: "/b", v: "v1", h: 10 },
    { t: t0 + 30000, k: "e", e: "复制代码", p: "/b", v: "v1", h: 10 },
    ev({ t: t0 + 31 * 60000, p: "/a", v: "v1", h: 10 }),
    ev({ t: t0 + 60000, p: "/c", v: "v2", h: 10, ti: "  C   页  " }),
  ];
  const agg = aggregate(events, { siteId: "s1", date: "2026-12-25", scope: "day" });
  assert.equal(agg.pv, 5);
  assert.equal(agg.sessions, 3);
  assert.deepEqual(agg.titles, { "/a": "页面 A", "/b": "页面 B", "/c": "C 页" });
  // 停留：25 秒 / 0 秒 / 0 秒；深度：3 页 / 1 页 / 1 页
  assert.deepEqual(agg.durHist, [2, 1, 0, 0, 0]);
  assert.deepEqual(agg.depthHist, [2, 0, 1, 0, 0]);
  assert.deepEqual(agg.jpages, ["/a", "/b", "/c"]);
  assert.deepEqual(agg.jevents, ["注册", "复制代码"]);
  assert.deepEqual(agg.journeys, ["0,1,e0,e1", "2", "0"]);
  assert.equal(agg.journeySkipped, 0);

  // 漏斗按会话内顺序匹配；先到 /a 再到 /b 最后到「复制代码」
  assert.deepEqual(funnelCounts(agg, ["/a", "/b", "复制代码"]), [2, 1, 1]);
  assert.deepEqual(funnelCounts(agg, ["/a", "注册"]), [2, 1]);
  assert.deepEqual(funnelCounts(agg, ["/b", "/a"]), [1, 0]); // 到过 /b，但之后没有再去 /a
  assert.deepEqual(funnelCounts(agg, ["/missing", "注册"]), [0, 0]);
  assert.deepEqual(topJourneys(agg), [[["/a", "/b"], 1]]);
  assert.deepEqual(topFlows(agg), [["/a", "/b", 1]]);

  // 连续重复页面不会重复占步骤；缺字段的旧聚合不影响漏斗
  assert.deepEqual(funnelCounts({ journeys: ["0"], jpages: ["/a"] }, ["/a", "/a"]), [1, 0]);
});

test("mergeAggs 跨日重映射路径索引并保留标题与分布", () => {
  const t0 = Date.UTC(2026, 11, 24, 2, 0, 0);
  const a1 = aggregate([
    ev({ t: t0, p: "/x", v: "m1", h: 9, ti: "X 页" }),
    ev({ t: t0 + 1000, p: "/y", v: "m1", h: 9, ti: "Y 页" }),
    ev({ t: t0 + 5000, p: "/y", v: "m2", h: 9 }),
  ], { siteId: "m1", date: "2026-12-24", scope: "day" });
  const a2 = aggregate([
    ev({ t: t0 + 60000, p: "/y", v: "m3", h: 10, ti: "Y 新" }),
    ev({ t: t0 + 120000, p: "/z", v: "m3", h: 10, ti: "Z 页" }),
  ], { siteId: "m1", date: "2026-12-25", scope: "day" });
  assert.deepEqual(a1.jpages, ["/x", "/y"]);
  assert.deepEqual(a2.jpages, ["/y", "/z"]);

  const merged = mergeAggs([a1, a2], { siteId: "m1", date: "2026-12-25", scope: "range" });
  assert.deepEqual(merged.jpages, ["/x", "/y", "/z"]);
  assert.deepEqual(merged.journeys, ["0,1", "1", "1,2"]);
  assert.equal(merged.titles["/y"], "Y 新");
  assert.deepEqual(merged.titles, { "/x": "X 页", "/y": "Y 新", "/z": "Z 页" });
  assert.deepEqual(merged.durHist, [2, 0, 0, 1, 0]);
  assert.deepEqual(merged.depthHist, [1, 2, 0, 0, 0]);
  assert.deepEqual(topJourneys(merged), [[["/x", "/y"], 1], [["/y", "/z"], 1]]);

  // 不需要路径序列时（例如上一周期概览）不合并 journeys
  const skipped = mergeAggs([a1, a2], { siteId: "m1", date: "2026-12-25", scope: "prev", journeys: false });
  assert.deepEqual(skipped.journeys, []);
  assert.equal(skipped.pv, 5);
});

test("buildStats：漏斗逐日统计、常见路径、标题、热力图与上期完成数", async () => {
  dropLiveCache();
  const db = memoryDb();
  const site = { id: "fn-site", tz: TZ, domains: ["fn.test"], public: false, funnel: ["/", "/signup", "注册"] };
  const now = Date.UTC(2026, 11, 25, 4, 20, 0); // 北京时间 2026-12-25（周五）12:20

  // 昨天（2026-12-24 周四 10 点）：3 个会话，漏斗 3 → 2 → 1，2 条 / → /signup 路径
  const y = Date.UTC(2026, 11, 24, 2, 0, 0);
  const yEvents = [
    ev({ t: y, p: "/", v: "y1", h: 10, ti: "首页" }),
    ev({ t: y + 60000, p: "/signup", v: "y1", h: 10, ti: "注册页" }),
    { t: y + 90000, k: "e", e: "注册", p: "/signup", v: "y1", h: 10 },
    ev({ t: y + 5 * 60000, p: "/", v: "y2", h: 10 }),
    ev({ t: y + 6 * 60000, p: "/signup", v: "y2", h: 10 }),
    ev({ t: y + 10 * 60000, p: "/", v: "y3", h: 10 }),
  ];
  for (let i = 0; i < yEvents.length; i++) await db.setJSON(`ev/fn-site/2026-12-24/10/000${i}.json`, yEvents[i]);

  // 今天（12 点）：2 个会话，漏斗 2 → 1 → 1
  const tEvents = [
    ev({ t: now - 10 * 60000, p: "/", v: "t1", h: 12, ti: "首页" }),
    ev({ t: now - 9 * 60000, p: "/signup", v: "t1", h: 12, ti: "注册页" }),
    { t: now - 8 * 60000, k: "e", e: "注册", p: "/signup", v: "t1", h: 12 },
    ev({ t: now - 5 * 60000, p: "/", v: "t2", h: 12 }),
  ];
  for (let i = 0; i < tEvents.length; i++) await db.setJSON(`ev/fn-site/2026-12-25/12/000${i}.json`, tEvents[i]);

  const today = await buildStats(db, site, 1, now, { fresh: true });
  assert.equal(today.range.pv, 3);
  assert.equal(today.range.sessions, 2);
  assert.equal(today.range.funnel.entered, 2);
  assert.equal(today.range.funnel.completed, 1);
  assert.equal(today.range.funnel.tracked, 2);
  assert.equal(today.range.funnel.prevCompleted, 1);
  assert.deepEqual(today.range.funnel.steps.map((x) => x.count), [2, 1, 1]);
  assert.equal(today.range.funnel.steps[1].rate, 50);
  assert.equal(today.range.funnel.steps[2].drop, 0);
  assert.equal(today.range.funnel.rate, 50);
  assert.equal(today.range.funnel.sampled, false);
  assert.deepEqual(today.range.journeys, [[["/", "/signup"], 1]]);
  assert.deepEqual(today.range.titles, { "/": "首页", "/signup": "注册页" });
  // 今天周五 → 行 4（周一为 0），12 点 3 次浏览
  assert.equal(today.range.heat.length, 7);
  assert.equal(today.range.heat[4][12], 3);
  assert.equal(today.range.durHist.length, 5);
  assert.equal(today.range.durHist[3], 1); // 1 分钟停留
  assert.equal(today.range.depthHist[1], 1); // 2 页

  const week = await buildStats(db, site, 7, now, { fresh: true });
  assert.equal(week.range.funnel.entered, 5);
  assert.equal(week.range.funnel.completed, 2);
  assert.equal(week.range.funnel.prevCompleted, 0); // 近 7 天的上一周期是 12-12 ~ 12-18，没有数据
  assert.equal(week.range.retention, null); // 不足 30 天不计算留存表
  assert.deepEqual(week.range.funnel.steps.map((x) => x.count), [5, 3, 2]);
  assert.equal(week.range.funnel.rate, 40);
  assert.deepEqual(week.range.journeys, [[["/", "/signup"], 3]]);
  // 周四 10 点 5 次；周五 12 点 3 次
  assert.equal(week.range.heat[3][10], 5);
  assert.equal(week.range.heat[4][12], 3);
  assert.deepEqual(week.range.durHist, [2, 0, 0, 3, 0]);
  assert.deepEqual(week.range.depthHist, [2, 3, 0, 0, 0]);
  assert.deepEqual(week.range.titles, { "/": "首页", "/signup": "注册页" });

  // 未设置漏斗时不返回 funnel 字段
  const noFunnel = await buildStats(db, { ...site, funnel: [] }, 1, now, { fresh: true });
  assert.equal("funnel" in noFunnel.range, false);

  // 近 30 天：返回留存表（两天数据都在最近 7 天桶内 → 只有 1 行队列）
  const month = await buildStats(db, site, 30, now, { fresh: true });
  assert.equal(month.range.retention.weeks, 8);
  assert.equal(month.range.retention.rows.length, 1);
  assert.equal(month.range.retention.rows[0].size, 5);
  assert.deepEqual(month.range.retention.rows[0].rates, [100]);
  assert.equal(month.range.retention.rows[0].start, "2026-12-19");
  assert.equal(month.range.retention.rows[0].end, "2026-12-25");
});

test("aggregate 记录阅读深度与加载性能，g/v 事件不进入浏览与会话", () => {
  const t0 = Date.UTC(2026, 11, 25, 2, 0, 0);
  const events = [
    ev({ t: t0, p: "/", v: "v1", h: 10 }),
    { t: t0 + 5000, k: "g", p: "/", v: "v1", h: 10, sd: 100, ed: 45 },
    { t: t0 + 6000, k: "v", p: "/", v: "v1", h: 10, ttfb: 120, dcl: 800, load: 2100, lcp: 1800, cls: 0.04 },
    { t: t0 + 7000, k: "g", p: "/", v: "v2", h: 10, sd: 50, ed: 5 },
    { t: t0 + 8000, k: "v", p: "/", v: "v2", h: 10, ttfb: 5000, dcl: 7000, load: 9000, lcp: 7000, cls: 0.3 },
    { t: t0 + 9000, k: "v", p: "/", v: "v2", h: 10, ttfb: 100, dcl: 300, load: 900, lcp: 0, cls: 0 },
  ];
  const agg = aggregate(events, { siteId: "s1", date: "2026-12-25", scope: "day" });
  assert.equal(agg.pv, 1);
  assert.equal(agg.sessions, 1);
  assert.equal(agg.bounces, 1);
  assert.equal(agg.engN, 2);
  assert.equal(agg.engSum, 50);
  assert.equal(agg.sdSum, 150);
  assert.deepEqual(agg.engHist, [1, 0, 1, 0, 0]); // 5 秒 / 45 秒
  assert.deepEqual(agg.sdHist, [0, 0, 1, 0, 1]); // 50% / 100%
  assert.equal(agg.perfN, 3);
  assert.equal(agg.perfLcp, 8800);
  assert.equal(agg.perfTtfb, 5220);
  assert.equal(agg.perfDcl, 8100);
  assert.equal(agg.perfLoad, 12000);
  assert.equal(Math.round(agg.perfCls * 1000) / 1000, 0.34);
  assert.deepEqual(agg.lcpHist, [0, 1, 0, 0, 1]); // 缺 LCP 的那次不计入分布
  assert.deepEqual(agg.ttfbHist, [2, 0, 0, 0, 1]);
  assert.deepEqual(agg.clsHist, [2, 0, 0, 1]);

  // 合并：阅读与性能计数、分布求和
  const merged = mergeAggs([agg, agg], { siteId: "s1", date: "2026-12-25", scope: "range" });
  assert.equal(merged.engN, 4);
  assert.equal(merged.perfN, 6);
  assert.deepEqual(merged.engHist, [2, 0, 2, 0, 0]);
  assert.deepEqual(merged.lcpHist, [0, 2, 0, 0, 2]);
  assert.deepEqual(merged.clsHist, [4, 0, 0, 2]);
  assert.equal(merged.pv, 2);

  // 旧聚合没有这些字段：补默认值，不报错
  const old = { v: 1, pv: 2, sessions: 1, bounces: 0, dur: 5, visitors: ["x"], hours: new Array(24).fill(0), pages: { "/": 2 } };
  const mergedOld = mergeAggs([old, agg], { siteId: "s1", date: "2026-12-25", scope: "range" });
  assert.equal(mergedOld.engN, 2);
  assert.equal(mergedOld.perfN, 3);
});

test("buildStats 返回阅读、性能与页面流向；buildRetention 按队列计算回访留存", async () => {
  dropLiveCache();
  const db = memoryDb();
  const site = { id: "rp-site", tz: TZ, domains: ["rp.test"], public: false };
  const now = Date.UTC(2026, 11, 25, 4, 20, 0); // 北京时间 2026-12-25 12:20
  const events = [
    ev({ t: now - 40000, p: "/landing", v: "r1", h: 12, ti: "落地页" }),
    { t: now - 35000, k: "g", p: "/landing", v: "r1", h: 12, sd: 80, ed: 25 },
    { t: now - 34000, k: "v", p: "/landing", v: "r1", h: 12, ttfb: 200, dcl: 600, load: 1800, lcp: 2000, cls: 0.04 },
    ev({ t: now - 30000, p: "/thanks", v: "r1", h: 12 }),
    { t: now - 20000, k: "g", p: "/thanks", v: "r1", h: 12, sd: 100, ed: 35 },
    { t: now - 19000, k: "v", p: "/thanks", v: "r1", h: 12, ttfb: 400, dcl: 900, load: 2600, lcp: 3000, cls: 0.1 },
  ];
  for (let i = 0; i < events.length; i++) await db.setJSON(`ev/rp-site/2026-12-25/12/000${i}.json`, events[i]);
  const st = await buildStats(db, site, 1, now, { fresh: true });
  assert.equal(st.range.pv, 2);
  assert.equal(st.range.sessions, 1);
  assert.equal(st.range.read.n, 2);
  assert.equal(st.range.read.avgSec, 30);
  assert.equal(st.range.read.avgDepth, 90);
  assert.deepEqual(st.range.read.sdHist, [0, 0, 0, 1, 1]);
  assert.deepEqual(st.range.read.edHist, [0, 1, 1, 0, 0]);
  assert.equal(st.range.perf.n, 2);
  assert.equal(st.range.perf.lcp, 2500);
  assert.equal(st.range.perf.ttfb, 300);
  assert.equal(st.range.perf.dcl, 750);
  assert.equal(st.range.perf.load, 2200);
  assert.equal(st.range.perf.cls, 0.07);
  assert.deepEqual(st.range.perf.lcpHist, [0, 1, 1, 0, 0]);
  assert.deepEqual(st.range.perf.ttfbHist, [1, 1, 0, 0, 0]);
  assert.deepEqual(st.range.perf.clsHist, [1, 0, 1, 0]); // 0.04 良好；0.1 落在 0.1–0.25
  assert.deepEqual(st.range.flows, [["/landing", "/thanks", 1]]);
  assert.equal(st.range.retention, null);

  // 留存：桶 0（12-19~12-25）a,b,c；桶 1（12-12~12-18）a,b,d；桶 2（12-05~12-11）a
  const aggByDate = new Map();
  const mk = (visitors) => ({ visitors });
  aggByDate.set("2026-12-25", mk(["a", "b", "c"]));
  aggByDate.set("2026-12-18", mk(["a", "b", "d"]));
  aggByDate.set("2026-12-11", mk(["a"]));
  const ret = buildRetention(aggByDate, "2026-12-25", 8);
  assert.equal(ret.weeks, 8);
  assert.equal(ret.rows.length, 3);
  assert.deepEqual(ret.rows.map((r) => [r.start, r.end, r.size]), [
    ["2026-12-19", "2026-12-25", 1],
    ["2026-12-12", "2026-12-18", 2],
    ["2026-12-05", "2026-12-11", 1],
  ]);
  assert.deepEqual(ret.rows[0].rates, [100]);
  assert.deepEqual(ret.rows[1].rates, [100, 50]);
  assert.deepEqual(ret.rows[2].rates, [100, 100, 100]);
  assert.equal(buildRetention(new Map(), "2026-12-25", 8), null);
});

test("事件标注、Webhook 配置、屏幕宽度归档与浏览器语言解析", () => {
  assert.deepEqual(
    parseNotes("2026-12-25 = 上线新版首页\n2026-12-24：发文章\n2026-12-25 = 上线新版首页\nbad\n2026-13-40 = x\n2026-12-20 公众号发文"),
    [
      { d: "2026-12-20", t: "公众号发文" },
      { d: "2026-12-24", t: "发文章" },
      { d: "2026-12-25", t: "上线新版首页" },
    ]
  );
  assert.equal(parseNotes(Array.from({ length: 30 }, (_, i) => ({ d: "2026-12-01", t: "事件" + i }))).length, 20);
  assert.equal(parseNotes("2026-12-25 = " + "长".repeat(80))[0].t.length, 60);
  assert.equal(parseNotes([{ d: "bad", t: "x" }, { d: "2026-12-25", t: "  " }]).length, 0);
  assert.deepEqual(parseNotes([{ d: "2026-12-25", t: "  上线\n新版  " }]), [{ d: "2026-12-25", t: "上线 新版" }]);

  const wecom = parseHook("https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abc", "auto");
  assert.equal(wecom.url, "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abc");
  assert.equal(wecom.type, "auto");
  assert.deepEqual(parseHook("https://example.test/hook", "feishu"), { url: "https://example.test/hook", type: "feishu" });
  assert.equal(parseHook("https://example.test/hook", "unknown").type, "auto");
  assert.equal(parseHook("http://example.test/hook", ""), null);
  assert.equal(parseHook("https://localhost/hook", ""), null);
  assert.equal(parseHook("https://127.0.0.1/hook", ""), null);
  assert.equal(parseHook("https://192.168.1.5/hook", ""), null);
  assert.equal(parseHook("https://user:pass@example.test/hook", ""), null);
  assert.equal(parseHook("https://example.test/" + "a".repeat(600), ""), null);
  assert.equal(parseHook("", "wecom"), null);

  assert.equal(screenBucket(320), "xs");
  assert.equal(screenBucket(480), "sm");
  assert.equal(screenBucket(768), "md");
  assert.equal(screenBucket(1024), "lg");
  assert.equal(screenBucket(1440), "xl");
  assert.equal(screenBucket(1920), "xxl");
  assert.equal(screenBucket("abc"), "");
  assert.equal(screenBucket(0), "");
  assert.equal(cleanLang("zh_CN"), "zh-cn");
  assert.equal(cleanLang("EN-us"), "en-us");
  assert.equal(cleanLang("bad lang!"), "");
  assert.equal(cleanLang(null), "");
});

test("语言 / 屏幕尺寸分布与页面阅读、慢页面明细", async () => {
  dropLiveCache();
  const db = memoryDb();
  const site = { id: "lp-site", tz: TZ, domains: ["lp.test"] };
  const now = Date.UTC(2026, 11, 25, 6, 0, 0);
  const t0 = now - 3600000;
  const raw = [
    ev({ t: t0, p: "/a", lg: "zh-cn", sb: "xl", v: "v1" }),
    ev({ t: t0 + 1000, p: "/b", lg: "en-us", sb: "sm", v: "v2" }),
    ev({ t: t0 + 2000, p: "/a", lg: "zh-cn", sb: "xl", v: "v3" }),
    { t: t0 + 3000, k: "g", p: "/a", ed: 60, sd: 80, v: "v1" },
    { t: t0 + 4000, k: "g", p: "/a", ed: 20, sd: 40, v: "v3" },
    { t: t0 + 5000, k: "g", p: "/b", ed: 100, sd: 100, v: "v2" },
    { t: t0 + 6000, k: "v", p: "/a", lcp: 2000, ttfb: 400, dcl: 800, load: 2500, cls: 0.02, v: "v1" },
    { t: t0 + 7000, k: "v", p: "/b", lcp: 5000, ttfb: 900, dcl: 1500, load: 6000, cls: 0.3, v: "v2" },
  ];
  for (let i = 0; i < raw.length; i++) {
    await db.setJSON(`ev/lp-site/2026-12-25/12/${String(i).padStart(4, "0")}.json`, raw[i]);
  }
  const st = await buildStats(db, site, 1, now, { fresh: true });
  assert.deepEqual(st.range.languages, [["zh-cn", 2], ["en-us", 1]]);
  assert.deepEqual(st.range.screens, [["xl", 2], ["sm", 1]]);
  // 页面阅读：按次数降序，[页面, 次数, 平均阅读秒, 平均读完%]
  assert.deepEqual(st.range.read.pages, [["/a", 2, 40, 60], ["/b", 1, 100, 100]]);
  // 慢页面：按平均 LCP 降序，[页面, 次数, 平均 LCP, 平均 TTFB, LCP 样本数]
  assert.equal(st.range.perf.pages.length, 2);
  assert.deepEqual(st.range.perf.pages[0], ["/b", 1, 5000, 900, 1]);
  assert.deepEqual(st.range.perf.pages[1], ["/a", 1, 2000, 400, 1]);
});

test("自定义日期区间：from/to 统计、对比前一段等长区间、校验回退与区间内标注", async () => {
  dropLiveCache();
  const db = memoryDb();
  const now = Date.UTC(2026, 11, 25, 6, 0, 0);
  const site = {
    id: "rg-site",
    tz: TZ,
    domains: ["rg.test"],
    notes: [
      { d: "2026-12-21", t: "发版" },
      { d: "2026-12-25", t: "今天" },
      { d: "2026-12-01", t: "范围外" },
    ],
  };
  const mk = (date, pv) => ({
    v: 1, site: "rg-site", date, scope: "day", final: true, pv, sessions: pv, bounces: 0, dur: 0,
    visitors: ["v" + date], visitorsOverflow: 0, hours: new Array(24).fill(0), pages: { "/": pv },
    entries: { "/": pv }, exits: { "/": pv }, refs: { direct: pv }, devices: { desktop: pv },
    browsers: { chrome: pv }, os: { windows: pv }, countries: { CN: pv }, events: {}, props: {}, campaigns: {},
  });
  await db.setJSON("agg/rg-site/2026-12-19.json", mk("2026-12-19", 4));
  await db.setJSON("agg/rg-site/2026-12-20.json", mk("2026-12-20", 6));
  await db.setJSON("agg/rg-site/2026-12-21.json", mk("2026-12-21", 10));
  await db.setJSON("agg/rg-site/2026-12-22.json", mk("2026-12-22", 20));
  await db.setJSON("agg/rg-site/2026-12-23.json", mk("2026-12-23", 30));

  const st = await buildStats(db, site, 7, now, { fresh: true, from: "2026-12-21", to: "2026-12-23" });
  assert.equal(st.from, "2026-12-21");
  assert.equal(st.to, "2026-12-23");
  assert.equal(st.days, 3);
  assert.deepEqual(st.series.map((x) => x.d), ["2026-12-21", "2026-12-22", "2026-12-23"]);
  assert.deepEqual(st.series.map((x) => x.pv), [10, 20, 30]);
  assert.equal(st.range.pv, 60);
  assert.equal(st.prev.pv, 10); // 前一段等长区间 12-18 ~ 12-20：0 + 4 + 6
  assert.deepEqual(st.notes, [{ d: "2026-12-21", t: "发版" }]);
  assert.equal(st.realtime.pv, 0);
  assert.equal(st.recent.length, 0);

  // 区间倒置、结束晚于今天、超过 90 天都回退到近 N 天
  const bad = await buildStats(db, site, 7, now, { fresh: true, from: "2026-12-23", to: "2026-12-21" });
  assert.equal(bad.days, 7);
  assert.equal(bad.to, "2026-12-25");
  const future = await buildStats(db, site, 7, now, { fresh: true, from: "2026-12-20", to: "2026-12-26" });
  assert.equal(future.days, 7);
  const long = await buildStats(db, site, 7, now, { fresh: true, from: "2026-09-01", to: "2026-12-25" });
  assert.equal(long.days, 7);

  // 单日区间：按当日统计，对比前一天
  const single = await buildStats(db, site, 7, now, { fresh: true, from: "2026-12-22", to: "2026-12-22" });
  assert.equal(single.days, 1);
  assert.equal(single.range.pv, 20);
  assert.equal(single.prev.pv, 10);
});

test("流量渠道归类、会话来源记录与多目标归因", () => {
  assert.equal(channelOf("baidu.com", ""), "search");
  assert.equal(channelOf("www.google.com", ""), "search");
  assert.equal(channelOf("news.google.co.jp", ""), "search");
  assert.equal(channelOf("zhihu.com", ""), "social");
  assert.equal(channelOf("mp.weixin.qq.com", ""), "social");
  assert.equal(channelOf("github.com", ""), "referral");
  assert.equal(channelOf("direct", ""), "direct");
  assert.equal(channelOf("", ""), "direct");
  assert.equal(channelOf("", "wechat / social / 年终回顾"), "social");
  assert.equal(channelOf("baidu.com", "baidu / cpc / 品牌词"), "paid");
  assert.equal(channelOf("", "mail / email / 周报"), "email");
  assert.equal(channelOf("direct", "zhihu / referral / 天气页"), "referral");
  assert.deepEqual(parseGoals("复制代码\n/signup; 复制代码\n\n" + "x".repeat(60) + "\n/a\n/b\n/c"), ["复制代码", "/signup", "x".repeat(40), "/a", "/b"]);

  const t0 = Date.UTC(2026, 11, 25, 4, 0, 0);
  const agg = aggregate([
    ev({ t: t0, p: "/", r: "baidu.com", v: "v1", u: "baidu / cpc / 品牌词" }),
    ev({ t: t0 + 60000, p: "/thanks", r: "", v: "v1" }),
    { t: t0 + 120000, k: "e", e: "注册", p: "/thanks", r: "", v: "v1", h: 12 },
    ev({ t: t0 + 180000, p: "/", r: "zhihu.com", v: "v2" }),
    ev({ t: t0 + 240000, p: "/blog", r: "", v: "v2" }),
  ], { siteId: "ch-site", date: "2026-12-25", scope: "day" });
  // 渠道按访问的入口来源归类：v1 付费推广、v2 社交媒体（站内后续浏览不重复计入）
  assert.deepEqual(agg.channels, { paid: 1, social: 1 });
  assert.deepEqual(agg.jrefList, ["baidu.com", "zhihu.com"]);
  assert.deepEqual(agg.jrefIdx, [0, 1]);
  assert.deepEqual(goalSources(agg, "注册"), { total: 1, refs: [["baidu.com", 1]] });
  assert.deepEqual(goalSources(agg, "/thanks"), { total: 1, refs: [["baidu.com", 1]] });
  assert.deepEqual(goalSources(agg, "不存在"), { total: 0, refs: [] });
  assert.deepEqual(funnelSources(agg, ["/", "/thanks", "注册"]), { total: 1, refs: [["baidu.com", 1]] });
  assert.deepEqual(funnelSources(agg, ["/", "/blog", "注册"]), { total: 0, refs: [] });

  // 合并时来源索引跟着重映射
  const merged = mergeAggs([agg, agg], { siteId: "ch-site", date: "2026-12-25", scope: "range" });
  assert.deepEqual(merged.jrefList, ["baidu.com", "zhihu.com"]);
  assert.equal(merged.jrefIdx.length, merged.journeys.length);
  assert.deepEqual(goalSources(merged, "注册"), { total: 2, refs: [["baidu.com", 2]] });
  // 旧聚合没有 jref 字段时归因为空，不报错
  const oldAgg = { ...agg, jrefList: undefined, jrefIdx: undefined };
  assert.deepEqual(goalSources(oldAgg, "注册"), { total: 1, refs: [] });
});

test("多转化目标、完成来源与上一周期逐日序列", async () => {
  dropLiveCache();
  const db = memoryDb();
  const now = Date.UTC(2026, 11, 25, 6, 0, 0);
  const t0 = now - 3600000;
  const y0 = Date.UTC(2026, 11, 24, 4, 0, 0);
  const todayEvents = [
    ev({ t: t0, p: "/", r: "baidu.com", v: "a1", u: "baidu / cpc / 品牌词" }),
    ev({ t: t0 + 60000, p: "/thanks", r: "", v: "a1" }),
    { t: t0 + 120000, k: "e", e: "注册", p: "/thanks", r: "", v: "a1", h: 12 },
    ev({ t: t0 + 180000, p: "/", r: "zhihu.com", v: "a2" }),
  ];
  for (let i = 0; i < todayEvents.length; i++) {
    await db.setJSON(`ev/goal-site/2026-12-25/12/${String(i).padStart(4, "0")}.json`, todayEvents[i]);
  }
  const yEvents = [
    ev({ t: y0, p: "/", r: "direct", v: "b1", h: 12 }),
    ev({ t: y0 + 60000, p: "/thanks", r: "", v: "b1", h: 12 }),
  ];
  for (let i = 0; i < yEvents.length; i++) {
    await db.setJSON(`ev/goal-site/2026-12-24/12/${String(i).padStart(4, "0")}.json`, yEvents[i]);
  }
  const site = { id: "goal-site", tz: TZ, domains: ["goal.test"], goals: ["注册", "/thanks", "不存在"], funnel: ["/", "/thanks", "注册"] };
  const st = await buildStats(db, site, 1, now, { fresh: true });
  assert.equal(st.range.goals.length, 3);
  assert.equal(st.range.goals[0].name, "注册");
  assert.equal(st.range.goals[0].conversions, 1);
  assert.equal(st.range.goals[0].rate, 50); // 2 个会话
  assert.equal(st.range.goals[0].prevConversions, 0);
  assert.deepEqual(st.range.goals[0].sources, [["baidu.com", 1]]);
  assert.equal(st.range.goals[1].name, "/thanks");
  assert.equal(st.range.goals[1].conversions, 1);
  assert.equal(st.range.goals[1].prevConversions, 1);
  assert.equal(st.range.goals[2].conversions, 0);
  assert.deepEqual(st.range.goal, st.range.goals[0]); // 兼容旧字段
  assert.equal(st.range.funnel.completed, 1);
  assert.deepEqual(st.range.funnel.sources, [["baidu.com", 1]]);
  assert.equal(st.range.funnel.sourceTotal, 1);
  assert.deepEqual(st.range.channels, [["paid", 1], ["social", 1]]);
  assert.equal(st.prevSeries.length, 1);
  assert.equal(st.prevSeries[0].d, "2026-12-24");
  assert.equal(st.prevSeries[0].pv, 2);
  assert.equal(st.prevSeries[0].uv, 1);
});

test("页面表现（访问次数 / 跳出 / 平均停留）与脚本错误聚合", () => {
  const t0 = Date.UTC(2026, 11, 25, 4, 0, 0);
  const events = [
    ev({ t: t0, p: "/a", v: "v1" }),
    ev({ t: t0 + 10000, p: "/b", v: "v1" }),
    ev({ t: t0 + 25000, p: "/a", v: "v1" }),
    ev({ t: t0 + 35000, p: "/c", v: "v1" }),
    ev({ t: t0 + 40000, p: "/b", v: "v2" }),
    { t: t0 + 50000, k: "x", p: "/b", m: "TypeError: x is undefined", v: "v1" },
    { t: t0 + 51000, k: "x", p: "/b", m: "TypeError:  x   is undefined", v: "v2" },
    { t: t0 + 52000, k: "x", p: "/a", m: "ReferenceError: gtag is not defined", v: "v3" },
  ];
  const agg = aggregate(events, { siteId: "ps-site", date: "2026-12-25", scope: "day" });
  assert.equal(agg.pv, 5);
  assert.equal(agg.sessions, 2);
  // 会话 v1：/a → /b(10s) → /a(15s) → /c(10s)；/a 停留 10+10=20 秒（2 次），/b 15 秒（1 次）
  assert.deepEqual(agg.pstat["/a"], [1, 0, 20, 2]);
  assert.deepEqual(agg.pstat["/b"], [2, 1, 15, 1]);
  assert.deepEqual(agg.pstat["/c"], [1, 0, 0, 0]);
  // 错误事件不计入浏览、会话与跳出，信息压缩空白后合并
  assert.deepEqual(agg.errors, { "TypeError: x is undefined": 2, "ReferenceError: gtag is not defined": 1 });
  assert.deepEqual(agg.errorPages, { "/b": 2, "/a": 1 });
  const merged = mergeAggs([agg, agg], { siteId: "ps-site", date: "2026-12-25", scope: "range" });
  assert.deepEqual(merged.pstat["/a"], [2, 0, 40, 4]);
  assert.deepEqual(merged.pstat["/b"], [4, 2, 30, 2]);
  assert.equal(merged.errors["TypeError: x is undefined"], 4);
  assert.equal(merged.errorPages["/b"], 4);
  // 升级前的旧聚合没有 pstat / errors 字段时按空值兼容
  const old = { v: 1, site: "ps-site", date: "2026-12-24", scope: "day", pv: 1, sessions: 1, bounces: 1, dur: 0, visitors: ["o"], hours: new Array(24).fill(0), pages: { "/old": 1 } };
  const m2 = mergeAggs([old], { siteId: "ps-site", date: "2026-12-24", scope: "range" });
  assert.deepEqual(m2.pstat, {});
  assert.deepEqual(m2.errors, {});
});

test("buildStats 返回页面表现、脚本错误、目标每日转化与趋势序列字段", async () => {
  dropLiveCache();
  const db = memoryDb();
  const site = { id: "ps2", tz: TZ, domains: ["ps2.test"], goals: ["注册", "/thanks"] };
  const now = Date.UTC(2026, 11, 25, 6, 0, 0);
  const y = Date.UTC(2026, 11, 24, 2, 0, 0);
  // 昨天：两页会话（/ → /thanks，间隔 8 秒）+ 注册事件 + 一条脚本错误
  await db.setJSON("ev/ps2/2026-12-24/10/0001.json", ev({ t: y, p: "/", v: "a", h: 10 }));
  await db.setJSON("ev/ps2/2026-12-24/10/0002.json", ev({ t: y + 8000, p: "/thanks", v: "a", h: 10 }));
  await db.setJSON("ev/ps2/2026-12-24/10/0003.json", { t: y + 12000, k: "e", e: "注册", p: "/thanks", v: "a", h: 10 });
  await db.setJSON("ev/ps2/2026-12-24/10/0004.json", { t: y + 13000, k: "x", p: "/thanks", m: "TypeError: boom", v: "a", h: 10 });
  // 今天：单页会话 /thanks（跳出）
  await db.setJSON("ev/ps2/2026-12-25/12/0001.json", ev({ t: now - 3600000, p: "/thanks", v: "b", h: 12 }));
  const st = await buildStats(db, site, 2, now, { fresh: true });
  assert.equal(st.range.pageStats.length, 2);
  const byPage = Object.fromEntries(st.range.pageStats.map(([p, ...rest]) => [p, rest]));
  assert.deepEqual(byPage["/"], [1, 1, 0, 8]); // 浏览 1、访问 1、跳出 0、平均停留 8 秒（到下一页的间隔）
  assert.deepEqual(byPage["/thanks"], [2, 2, 1, 0]); // 浏览 2、访问 2、跳出 1、最后一页不计停留
  assert.deepEqual(st.range.errors, [["TypeError: boom", 1]]);
  assert.deepEqual(st.range.errorPages, [["/thanks", 1]]);
  // 目标逐日转化序列（与 series 对齐）
  assert.deepEqual(st.series.map((x) => x.d), ["2026-12-24", "2026-12-25"]);
  assert.deepEqual(st.range.goals[0].series, [1, 0]);
  assert.deepEqual(st.range.goals[1].series, [1, 1]);
  // 趋势序列与上期序列带上访问次数 / 跳出 / 停留
  assert.equal(st.series[0].sessions, 1);
  assert.equal(st.series[0].bounces, 0);
  assert.equal(st.series[0].dur, 8);
  assert.equal(st.series[1].sessions, 1);
  assert.equal(st.series[1].bounces, 1);
  assert.equal(st.prevSeries.length, 2);
  assert.equal(typeof st.prevSeries[0].bounces, "number");
  assert.equal(typeof st.prevSeries[0].dur, "number");
});

test("新老访客逐日、事件/页面分析明细、漏斗每日完成与推广明细", async () => {
  dropLiveCache();
  const db = memoryDb();
  const site = { id: "d19", tz: TZ, domains: ["d19.test"], goals: ["注册"], funnel: ["/", "/thanks", "注册"] };
  const now = Date.UTC(2026, 11, 25, 6, 0, 0);
  const y = Date.UTC(2026, 11, 24, 2, 0, 0);
  // 昨天：会话 a（/ → /thanks → 注册，带属性 plan=pro，来自百度 cpc）；会话 b（单页 /，来自知乎 referral）
  await db.setJSON("ev/d19/2026-12-24/10/0001.json", ev({ t: y, p: "/", r: "https://www.baidu.com/s?wd=1", u: "baidu / cpc / 品牌词", v: "a", h: 10 }));
  await db.setJSON("ev/d19/2026-12-24/10/0002.json", ev({ t: y + 8000, p: "/thanks", v: "a", h: 10 }));
  await db.setJSON("ev/d19/2026-12-24/10/0003.json", { t: y + 12000, k: "e", e: "注册", p: "/thanks", v: "a", h: 10, a: { plan: "pro" } });
  await db.setJSON("ev/d19/2026-12-24/10/0004.json", ev({ t: y + 3600000, p: "/", r: "https://zhihu.com/q/1", u: "zhihu / referral", v: "b", h: 10 }));
  // 今天：老访客 a 再次访问 /thanks（单页跳出）
  await db.setJSON("ev/d19/2026-12-25/13/0001.json", ev({ t: now - 3600000, p: "/thanks", v: "a", h: 13 }));

  const st = await buildStats(db, site, 2, now, { fresh: true });
  // 逐日新老访客：昨天 2 位新访客，今天 1 位回访
  assert.deepEqual(st.series.map((x) => [x.newUv, x.returningUv]), [[2, 0], [0, 1]]);
  // 推广明细拆成 来源 / 媒介 / 活动 / 浏览
  assert.deepEqual(st.range.utms, [["baidu", "cpc", "品牌词", 1, "/"], ["zhihu", "referral", "", 1, "/"]]);
  // 事件分析明细
  assert.equal(st.range.eventDetail.length, 1);
  const evd = st.range.eventDetail[0];
  assert.equal(evd.name, "注册");
  assert.equal(evd.total, 1);
  assert.equal(evd.prevTotal, 0);
  assert.deepEqual(evd.series, [1, 0]);
  assert.deepEqual(evd.props, [["plan=pro", 1]]);
  // 页面分析明细
  const byPage = Object.fromEntries(st.range.pageDetail.map((x) => [x.page, x]));
  assert.equal(byPage["/"].pv, 2);
  assert.equal(byPage["/"].sessions, 2);
  assert.equal(byPage["/"].bounces, 1);
  assert.equal(byPage["/"].avgSec, 8);
  assert.equal(byPage["/"].entries, 2);
  assert.equal(byPage["/"].exits, 1);
  assert.deepEqual(byPage["/"].series, [2, 0]);
  assert.equal(byPage["/thanks"].pv, 2);
  assert.equal(byPage["/thanks"].sessions, 2);
  assert.equal(byPage["/thanks"].bounces, 1);
  assert.equal(byPage["/thanks"].avgSec, 0);
  assert.deepEqual(byPage["/thanks"].series, [1, 1]);
  // 漏斗每日完整完成次数
  assert.deepEqual(st.range.funnel.series, [1, 0]);
  assert.equal(st.range.funnel.completed, 1);
});

test("recentSessions 按访客 30 分钟会话分组并返回最新会话", async () => {
  dropLiveCache();
  const db = memoryDb();
  const site = { id: "sess", tz: TZ, domains: ["sess.test"] };
  const now = Date.UTC(2026, 11, 25, 6, 0, 0);
  const base = now - 3600000;
  // 访客 va：/ → /b（8 秒）→ 40 分钟后 /c（新会话）；访客 vb：单页 /b；事件与阅读上报不算页面步骤
  await db.setJSON("ev/sess/2026-12-25/12/0001.json", ev({ t: base, p: "/", r: "baidu.com", v: "va", h: 12 }));
  await db.setJSON("ev/sess/2026-12-25/12/0002.json", ev({ t: base + 8000, p: "/b", v: "va", h: 12 }));
  await db.setJSON("ev/sess/2026-12-25/12/0003.json", ev({ t: base + 9000, p: "/b", v: "vb", d: "mobile", h: 12 }));
  await db.setJSON("ev/sess/2026-12-25/12/0004.json", ev({ t: base + 10000, k: "e", e: "注册", p: "/b", v: "va", h: 12 }));
  await db.setJSON("ev/sess/2026-12-25/12/0005.json", ev({ t: base + 12000, k: "g", p: "/b", v: "va", h: 12, sd: 80, ed: 30 }));
  await db.setJSON("ev/sess/2026-12-25/12/0006.json", ev({ t: base + 40 * 60000, p: "/c", v: "va", h: 12 }));
  const list = await recentSessions(db, site, now, { fresh: true });
  assert.equal(list.length, 3);
  assert.equal(list[0].e, "/c");
  assert.equal(list[0].n, 1);
  assert.equal(list[0].dur, 0);
  // v31：自定义事件跟随所在会话（/ → /b 后 10 秒的「注册」），会话最后活动时间顺延到事件时刻
  assert.equal(list[1].e, "/");
  assert.equal(list[1].x, "/b");
  assert.equal(list[1].n, 2);
  assert.equal(list[1].dur, 10);
  assert.deepEqual(list[1].pages, ["/", "/b"]);
  assert.equal(list[1].r, "baidu.com");
  assert.deepEqual(list[1].events, [["注册", "/b"]]);
  assert.equal(list[2].e, "/b");
  assert.equal(list[2].d, "mobile");
  assert.equal(list[2].n, 1);
  assert.equal(list[2].dur, 0);
  assert.deepEqual(list[2].events, []);
  assert.equal("v" in list[0], false);
  // 限制条数
  const one = await recentSessions(db, site, now, { fresh: true, limit: 1 });
  assert.equal(one.length, 1);
  assert.equal(one[0].e, "/c");
});

test("AI 引流、体验信号、到访天数分布与推广落地页", async () => {
  // AI 来源识别与渠道归类：AI 助手优先于搜索引擎，付费媒介优先于来源
  assert.equal(isAiHost("chatgpt.com"), true);
  assert.equal(isAiHost("www.kimi.moonshot.cn"), true);
  assert.equal(isAiHost("baidu.com"), false);
  assert.equal(isAiHost(""), false);
  assert.equal(channelOf("chatgpt.com"), "ai");
  assert.equal(channelOf("www.doubao.com"), "ai");
  assert.equal(channelOf("gemini.google.com"), "ai");
  assert.equal(channelOf("www.google.com"), "search");
  assert.equal(channelOf("chatgpt.com", "cpc"), "paid");

  const t0 = Date.UTC(2026, 11, 25, 4, 0, 0);
  const events = [
    ev({ t: t0, p: "/land", r: "chatgpt.com", v: "a1", u: "wechat / social / 新品" }),
    ev({ t: t0 + 8000, p: "/next", v: "a1" }),
    ev({ t: t0 + 20000, p: "/post", r: "www.doubao.com", v: "a2", d: "mobile" }),
    ev({ t: t0 + 30000, p: "/land", r: "baidu.com", v: "a3", u: "baidu / cpc / 品牌词" }),
    { t: t0 + 35000, k: "f", f: "rage", el: "按钮 复制代码", p: "/post", v: "a2" },
    { t: t0 + 36000, k: "f", f: "rage", el: "  按钮   复制代码 ", p: "/post", v: "a2" },
    { t: t0 + 37000, k: "f", f: "other", el: "按钮 X", p: "/post", v: "a2" },
    { t: t0 + 38000, k: "f", f: "rage", el: "", p: "/post", v: "a2" },
  ];
  const agg = aggregate(events, { siteId: "ai1", date: "2026-12-25", scope: "day" });
  // 体验信号不进入浏览、会话与跳出
  assert.equal(agg.pv, 4);
  assert.equal(agg.sessions, 3);
  assert.deepEqual(agg.aiRefs, { "chatgpt.com": 1, "doubao.com": 1 });
  assert.deepEqual(agg.aiPages, { "/land": 1, "/post": 1 });
  assert.deepEqual(agg.channels, { social: 1, ai: 1, paid: 1 });
  assert.deepEqual(agg.segCh.ai, [1, 1, 1, 0]);
  assert.deepEqual(agg.rageEls, { "按钮 复制代码": 2 });
  assert.deepEqual(agg.ragePages, { "/post": 2 });
  assert.equal(agg.campLands["wechat / social / 新品\t/land"], 1);
  assert.equal(agg.campLands["baidu / cpc / 品牌词\t/land"], 1);
  // 旧聚合缺少新字段时合并仍正常
  const legacy = { pv: 1, sessions: 1, bounces: 0, dur: 0, visitors: ["z"], hours: new Array(24).fill(0), pages: { "/": 1 }, refs: { direct: 1 } };
  const merged = mergeAggs([legacy, agg], { siteId: "ai1", date: "2026-12-25", scope: "range" });
  assert.equal(merged.aiRefs["chatgpt.com"], 1);
  assert.equal(merged.rageEls["按钮 复制代码"], 2);

  dropLiveCache();
  const db = memoryDb();
  const site = { id: "ai1", tz: TZ, domains: ["ai1.test"] };
  const now = Date.UTC(2026, 11, 25, 6, 0, 0);
  const y = Date.UTC(2026, 11, 24, 2, 0, 0);
  // 昨天：v1 从 ChatGPT 进入 /land（带 utm）→ /next；v2 从豆包进入 /post
  await db.setJSON("ev/ai1/2026-12-24/10/0001.json", ev({ t: y, p: "/land", r: "chatgpt.com", u: "wechat / social / 新品", v: "v1", h: 10 }));
  await db.setJSON("ev/ai1/2026-12-24/10/0002.json", ev({ t: y + 8000, p: "/next", v: "v1", h: 10 }));
  await db.setJSON("ev/ai1/2026-12-24/10/0003.json", ev({ t: y + 60000, p: "/post", r: "doubao.com", v: "v2", h: 10 }));
  // 今天：v1 再次从 ChatGPT 进入（2 天到访）；v3 从 Perplexity 进入；2 次连续点击
  await db.setJSON("ev/ai1/2026-12-25/13/0001.json", ev({ t: now - 3600000, p: "/land", r: "chatgpt.com", v: "v1", h: 13 }));
  await db.setJSON("ev/ai1/2026-12-25/13/0002.json", ev({ t: now - 3595000, p: "/next", v: "v1", h: 13 }));
  await db.setJSON("ev/ai1/2026-12-25/13/0003.json", ev({ t: now - 3000000, p: "/post", r: "perplexity.ai", v: "v3", h: 13 }));
  await db.setJSON("ev/ai1/2026-12-25/13/0004.json", { t: now - 2900000, k: "f", f: "rage", el: "按钮 复制代码", p: "/post", v: "v3", h: 13 });
  await db.setJSON("ev/ai1/2026-12-25/13/0005.json", { t: now - 2890000, k: "f", f: "rage", el: "按钮 复制代码", p: "/post", v: "v3", h: 13 });

  const st = await buildStats(db, site, 2, now, { fresh: true });
  // AI 引流：4 次浏览；来源与落地页（站内后续页面不算 AI 进入）
  assert.equal(st.range.ai.pv, 4);
  assert.deepEqual(st.range.ai.sources, [["chatgpt.com", 2], ["doubao.com", 1], ["perplexity.ai", 1]]);
  assert.deepEqual(st.range.ai.pages, [["/land", 2], ["/post", 2]]);
  // 渠道归类中 AI 助手按会话计数：昨天 v2（豆包）、今天 v1 与 v3 共 3 个 AI 会话，v1 昨天带 social 媒介算社交
  assert.deepEqual(st.range.channels, [["ai", 3], ["social", 1]]);
  // 推广明细带主要落地页
  assert.deepEqual(st.range.utms, [["wechat", "social", "新品", 1, "/land"]]);
  // 体验信号
  assert.deepEqual(st.range.frust, { rage: 2, els: [["按钮 复制代码", 2]], pages: [["/post", 2]] });
  // 到访天数：v1 到访 2 天，v2 与 v3 各 1 天
  assert.deepEqual(st.range.visitDays, [2, 1, 0, 0]);
  assert.equal(st.to, "2026-12-25");
  assert.equal(st.range.frust.rage, 2);
  const st1 = await buildStats(db, site, 1, now, { fresh: true });
  assert.equal(st1.range.ai.pv, 2);
  assert.deepEqual(st1.range.visitDays, [2, 0, 0, 0]);
  const empty = aggregate([ev({ t: t0, p: "/", v: "z1" })], { siteId: "ai1", date: "2026-12-25", scope: "day" });
  const m2 = mergeAggs([empty], { siteId: "ai1", date: "2026-12-25", scope: "range" });
  assert.equal(m2.aiRefs && Object.keys(m2.aiRefs).length, 0);
});

test("站内搜索词、分群下钻与页面渠道/设备构成", async () => {
  // 站内搜索词识别：常见参数、解码、长度过滤
  assert.equal(searchTermOf("/search?q=观潮 统计"), "观潮 统计");
  assert.equal(searchTermOf("https://x.test/s?wd=EdgeOne&x=1"), "EdgeOne");
  assert.equal(searchTermOf("/list?keyword=%E5%A4%A9%E6%B0%94"), "天气");
  assert.equal(searchTermOf("/search?q=  a  "), "");
  assert.equal(searchTermOf("/search?q=a"), "");
  assert.equal(searchTermOf("/about?tab=1"), "");
  assert.equal(searchTermOf(""), "");

  const t0 = Date.UTC(2026, 11, 26, 4, 0, 0);
  const events = [
    // V1：桌面，ChatGPT 入口（渠道 ai），/ → /search?q=天气 → 注册 → /thanks
    ev({ t: t0, p: "/", r: "chatgpt.com", v: "v1", d: "desktop" }),
    ev({ t: t0 + 8000, p: "/search?q=天气", q: "天气", v: "v1", d: "desktop" }),
    { t: t0 + 12000, k: "e", e: "注册", a: { plan: "pro" }, p: "/search?q=天气", v: "v1", d: "desktop" },
    ev({ t: t0 + 20000, p: "/thanks", v: "v1", d: "desktop" }),
    // V2：手机，百度入口（渠道 search），/ → 注册
    ev({ t: t0 + 60000, p: "/", r: "baidu.com", v: "v2", d: "mobile" }),
    { t: t0 + 65000, k: "e", e: "注册", p: "/", v: "v2", d: "mobile" },
    // V3：桌面，直接访问，带搜索词的首页
    ev({ t: t0 + 120000, p: "/", q: "工具", v: "v3", d: "desktop" }),
  ];
  const agg = aggregate(events, { siteId: "s26", date: "2026-12-26", scope: "day" });
  assert.deepEqual(agg.searches, { "天气": 1, "工具": 1 });
  assert.deepEqual(agg.pageCh, { "ai\t/": 1, "ai\t/search?q=天气": 1, "ai\t/thanks": 1, "search\t/": 1, "direct\t/": 1 });
  assert.deepEqual(agg.pageDev, { "desktop\t/": 2, "desktop\t/search?q=天气": 1, "desktop\t/thanks": 1, "mobile\t/": 1 });
  assert.deepEqual(agg.evCh, { "ai\t注册": 1, "search\t注册": 1 });
  assert.deepEqual(agg.evDev, { "desktop\t注册": 1, "mobile\t注册": 1 });
  assert.equal(agg.segCh.ai[0], 3);
  assert.equal(agg.segCh.search[0], 1);
  assert.equal(agg.segCh.direct[0], 1);

  // 合并后统计：搜索词、分群明细、页面渠道/设备构成
  dropLiveCache();
  const db = memoryDb();
  const site = { id: "s26", tz: TZ, domains: ["s26.test"] };
  const d0 = Date.UTC(2026, 11, 25, 4, 0, 0);
  for (let i = 0; i < events.length; i++) await db.setJSON(`ev/s26/2026-12-25/12/000${i}.json`, { ...events[i], t: d0 + (events[i].t - t0), h: 12 });
  const now = Date.UTC(2026, 11, 25, 6, 0, 0);
  const st = await buildStats(db, site, 1, now, { fresh: true });
  const R = st.range;
  assert.deepEqual(R.search, { n: 2, terms: [["天气", 1], ["工具", 1]] });
  assert.equal(R.pv, 5);
  assert.equal(R.sessions, 3);
  // 分群下钻：渠道 → 页面与事件
  const detailCh = Object.fromEntries(R.segments.detail.channels.map(([k, pages, evs]) => [k, { pages, evs }]));
  assert.deepEqual(detailCh.ai.pages, [["/", 1], ["/search?q=天气", 1], ["/thanks", 1]]);
  assert.deepEqual(detailCh.ai.evs, [["注册", 1]]);
  assert.deepEqual(detailCh.search.pages, [["/", 1]]);
  assert.deepEqual(detailCh.search.evs, [["注册", 1]]);
  assert.deepEqual(detailCh.direct.pages, [["/", 1]]);
  assert.deepEqual(detailCh.direct.evs, []);
  const detailDev = Object.fromEntries(R.segments.detail.devices.map(([k, pages, evs]) => [k, { pages, evs }]));
  assert.deepEqual(detailDev.desktop.pages, [["/", 2], ["/search?q=天气", 1], ["/thanks", 1]]);
  assert.deepEqual(detailDev.desktop.evs, [["注册", 1]]);
  assert.deepEqual(detailDev.mobile.pages, [["/", 1]]);
  assert.deepEqual(detailDev.mobile.evs, [["注册", 1]]);
  // 页面明细：渠道与设备构成（首页 3 个渠道、桌面 2 + 手机 1）
  const pd = Object.fromEntries(R.pageDetail.map((x) => [x.page, x]));
  assert.deepEqual(pd["/"].channels, [["ai", 1], ["direct", 1], ["search", 1]]);
  assert.deepEqual(pd["/"].devices, [["desktop", 2], ["mobile", 1]]);
  assert.deepEqual(pd["/thanks"].channels, [["ai", 1]]);
  assert.deepEqual(pd["/thanks"].devices, [["desktop", 1]]);
  assert.equal(R.search && R.segments.detail.channels.length, 3);
});

test("页面分组规则、分群表现与今日对比昨日", async () => {
  // 规则解析：文本行 / 数组、通配与前缀、去重与非法过滤
  assert.deepEqual(parseGroups("/posts = 文章\n/articles/* = 文章\ntools = 工具\nbad\n/pages = 页面\n/posts = 文章"), [
    { p: "/posts", n: "文章" },
    { p: "/articles/*", n: "文章" },
    { p: "/pages", n: "页面" },
  ]);
  assert.deepEqual(parseGroups([{ p: "/a", n: "A" }, { path: "/b", name: "B" }, { p: "/c", n: "" }, null]), [
    { p: "/a", n: "A" },
    { p: "/b", n: "B" },
  ]);
  assert.equal(parseGroups(Array.from({ length: 30 }, (_, i) => ({ p: "/p" + i, n: "组" + i }))).length, 20);
  assert.equal(parseGroups("/x = 超长分组名称超长分组名称超长分组名称超长")[0].n.length, 20);

  const t0 = Date.UTC(2026, 11, 25, 4, 0, 0);
  const events = [
    ev({ t: t0, p: "/posts/a", r: "baidu.com", v: "v1", d: "desktop" }),
    ev({ t: t0 + 8000, p: "/posts/b", v: "v1", d: "desktop" }),
    ev({ t: t0 + 20000, p: "/tools/x", r: "zhihu.com", v: "v2", d: "mobile" }),
    ev({ t: t0 + 25000, p: "/other", v: "v2", d: "mobile" }),
  ];
  const agg = aggregate(events, { siteId: "s24", date: "2026-12-25", scope: "day" });
  // segDev / segCh: [浏览, 访问次数, 跳出, 停留秒]
  assert.deepEqual(agg.segDev, { desktop: [2, 1, 0, 8], mobile: [2, 1, 0, 5] });
  assert.deepEqual(agg.segCh, { search: [2, 1, 0, 8], social: [2, 1, 0,5] });
  const merged = mergeAggs([agg, agg], { siteId: "s24", date: "2026-12-25", scope: "range" });
  assert.deepEqual(merged.segDev.desktop, [4, 2, 0, 16]);

  dropLiveCache();
  const db = memoryDb();
  const site = { id: "s24", tz: TZ, domains: ["s24.test"], groups: parseGroups("/posts = 文章\n/tools = 工具") };
  const now = Date.UTC(2026, 11, 25, 6, 0, 0);
  const y = Date.UTC(2026, 11, 24, 2, 0, 0);
  for (let i = 0; i < events.length; i++) await db.setJSON(`ev/s24/2026-12-25/12/000${i}.json`, events[i]);
  // 前一天同一小时 2 次浏览，其余小时为空
  await db.setJSON("ev/s24/2026-12-24/10/0001.json", ev({ t: y, p: "/", v: "y1", h: 10 }));
  await db.setJSON("ev/s24/2026-12-24/10/0002.json", ev({ t: y + 1000, p: "/", v: "y2", h: 10 }));
  const st = await buildStats(db, site, 1, now, { fresh: true });
  assert.deepEqual(st.range.segments.devices, [["desktop", 2, 1, 0, 8], ["mobile", 2, 1, 0, 5]]);
  assert.deepEqual(st.range.segments.channels, [["search", 2, 1, 0, 8], ["social", 2, 1, 0, 5]]);
  // 页面分组：[分组, 浏览, 入口, 退出, 最大页面, 最大页面浏览]；未命中规则归入「未分组」
  assert.deepEqual(st.range.pageGroups, [
    ["文章", 2, 1, 1, "/posts/a", 1],
    ["工具", 1, 1, 0, "/tools/x", 1],
    ["未分组", 1, 0, 1, "/other", 1],
  ]);
  assert.equal(st.prevHours.length, 24);
  assert.equal(st.prevHours[10], 2);
  assert.equal(st.prevHours[12], 0);
  // 多天视图不返回 prevHours；未配置分组时 pageGroups 为空
  const st7 = await buildStats(db, site, 7, now, { fresh: true });
  assert.equal("prevHours" in st7, false);
  const noGroups = await buildStats(db, { ...site, groups: [] }, 1, now, { fresh: true });
  assert.deepEqual(noGroups.range.pageGroups, []);
});

test("弹性漏斗、漏斗上期对比与带属性条件的目标（v27）", async () => {
  const t0 = Date.UTC(2026, 11, 25, 2, 0, 0);
  const events = [
    ev({ t: t0, p: "/", v: "v1", h: 10, r: "baidu.com" }),
    ev({ t: t0 + 10000, p: "/thanks", v: "v1", h: 10 }),
    { t: t0 + 20000, k: "e", e: "注册", p: "/thanks", v: "v1", h: 10, a: { 渠道: "app" } },
    ev({ t: t0 + 40000, p: "/", v: "v2", h: 10, r: "zhihu.com" }),
    { t: t0 + 50000, k: "e", e: "注册", p: "/", v: "v2", h: 10, a: { 渠道: "web" } },
    ev({ t: t0 + 60000, p: "/thanks", v: "v2", h: 10 }),
    ev({ t: t0 + 90000, p: "/", v: "v3", h: 10 }),
  ];
  const agg = aggregate(events, { siteId: "v27", date: "2026-12-25", scope: "day" });
  // 严格顺序：访客 2 的「注册」出现在 /thanks 之前，不算完成
  assert.deepEqual(funnelCounts(agg, ["/", "/thanks", "注册"]), [3, 2, 1]);
  // 弹性漏斗：只要求首步与末步，中间 /thanks 可选（仍统计经过人数）
  // 弹性：中间步骤只统计「到达末步之前经过」的会话，所以可以是 1（访客 2 在到达 /thanks 前已经完成末步）
  assert.deepEqual(funnelCounts(agg, ["/", "/thanks", "注册"], true), [3, 1, 2]);
  // 完成来源：严格 1 个、弹性 2 个
  assert.equal(funnelSources(agg, ["/", "/thanks", "注册"], 6, false).total, 1);
  assert.equal(funnelSources(agg, ["/", "/thanks", "注册"], 6, true).total, 2);
  // 带属性条件的目标不统计来源，命中次数按属性值计数（聚合里的键为「事件 · 键=值」）
  assert.deepEqual(goalSources(agg, "注册 渠道=app"), { total: 0, refs: [] });
  assert.equal(agg.props["注册 · 渠道=app"], 1);
  assert.equal(agg.props["注册 · 渠道=web"], 1);

  // buildStats：弹性标记、每步上期对比与属性目标命中
  const db = memoryDb();
  for (let i = 0; i < events.length; i++) {
    await db.setJSON("ev/v27/2026-12-25/10/" + String(i).padStart(4, "0") + ".json", events[i]);
  }
  const site = { id: "v27", tz: TZ, domains: ["v27.test"], funnel: ["/", "/thanks", "注册"], funnelFlex: true, goals: ["注册 渠道=app", "注册", "/thanks"] };
  const now = Date.UTC(2026, 11, 25, 8, 0, 0);
  const st = await buildStats(db, site, 1, now, { fresh: true });
  assert.equal(st.range.funnel.flex, true);
  assert.equal(st.range.funnel.entered, 3);
  assert.equal(st.range.funnel.completed, 2);
  assert.deepEqual(st.range.funnel.steps.map((x) => x.count), [3, 1, 2]);
  assert.deepEqual(st.range.funnel.steps.map((x) => x.prevCount), [0, 0, 0]);
  assert.equal(st.range.funnel.prevTracked, 0);
  assert.equal(st.range.funnel.prevRate, 0);
  assert.equal(st.range.goals[0].name, "注册 渠道=app");
  assert.equal(st.range.goals[0].type, "prop");
  assert.equal(st.range.goals[0].conversions, 1);
  assert.deepEqual(st.range.goals[0].sources, []);
  assert.equal(st.range.goals[1].name, "注册");
  assert.equal(st.range.goals[1].type, "event");
  assert.equal(st.range.goals[1].conversions, 2);
  assert.deepEqual(st.range.goals[1].sources, [["baidu.com", 1], ["zhihu.com", 1]]);
  assert.equal(st.range.goals[2].type, "page");
  // 关闭弹性后按严格顺序：只有访客 1 完成
  const strict = await buildStats(db, { ...site, funnelFlex: false }, 1, now, { fresh: true });
  assert.equal(strict.range.funnel.flex, false);
  assert.equal(strict.range.funnel.completed, 1);
  assert.deepEqual(strict.range.funnel.steps.map((x) => x.count), [3, 2, 1]);
  // 严格连续（v28）：v1 的 / → /thanks → 注册 连续出现；v2 的注册在 /thanks 之前不算完成
  const stStrict = await buildStats(db, { ...site, funnelMode: "strict", funnelFlex: false }, 1, now, { fresh: true });
  assert.equal(stStrict.range.funnel.mode, "strict");
  assert.equal(stStrict.range.funnel.flex, false);
  assert.equal(stStrict.range.funnel.completed, 1);
  assert.deepEqual(stStrict.range.funnel.steps.map((x) => x.count), [1, 1, 1]);
  // 设备 × 渠道交叉分群（同为桌面访客：搜索 / 社交 / 直接），停留秒数取整
  assert.deepEqual(stStrict.range.segments.cross.map((x) => x.slice(0, 4)), [["desktop", "search", 2, 1], ["desktop", "social", 2, 1], ["desktop", "direct", 1, 1]]);
  assert.ok(stStrict.range.segments.cross.every((x) => Number.isInteger(x[5])));
  // 漏斗模式统一走 funnelModeOf（v30）：显式 order + 遗留 funnelFlex=true 时与 publicSite 一样按弹性计算
  const stLegacy = await buildStats(db, { ...site, funnelMode: "order", funnelFlex: true }, 1, now, { fresh: true });
  assert.equal(stLegacy.range.funnel.mode, "flex");
  assert.equal(stLegacy.range.funnel.flex, true);
  assert.equal(stLegacy.range.funnel.completed, 2);
  assert.deepEqual(stLegacy.range.funnel.steps.map((x) => x.count), [3, 1, 2]);
  // 漏斗匹配方式解析（兼容旧 funnelFlex）
  assert.equal(parseFunnelMode("strict"), "strict");
  assert.equal(parseFunnelMode("flex"), "flex");
  assert.equal(parseFunnelMode("order"), "order");
  assert.equal(parseFunnelMode(undefined, true), "flex");
  assert.equal(parseFunnelMode(undefined, false), "order");
  assert.equal(parseFunnelMode("bogus"), "order");
});

test("严格连续漏斗：中间夹杂其他页面时按顺序算完成、严格连续不算（v28）", () => {
  const t0 = Date.UTC(2026, 11, 25, 2, 0, 0);
  const ag2 = aggregate([
    ev({ t: t0, p: "/", v: "w1", h: 10 }),
    ev({ t: t0 + 1000, p: "/other", v: "w1", h: 10 }),
    ev({ t: t0 + 2000, p: "/thanks", v: "w1", h: 10 }),
    { t: t0 + 3000, k: "e", e: "注册", p: "/thanks", v: "w1", h: 10 },
  ], { siteId: "v28", date: "2026-12-25", scope: "day" });
  assert.deepEqual(funnelCounts(ag2, ["/", "/thanks", "注册"], "order"), [1, 1, 1]);
  assert.deepEqual(funnelCounts(ag2, ["/", "/thanks", "注册"], "strict"), [0, 0, 0]);
  assert.equal(funnelSources(ag2, ["/", "/thanks", "注册"], 6, "order").total, 1);
  assert.equal(funnelSources(ag2, ["/", "/thanks", "注册"], 6, "strict").total, 0);
  // 连续的 / → /thanks → 注册（事件）在严格模式下算完成
  const ag3 = aggregate([
    ev({ t: t0, p: "/", v: "x1", h: 10 }),
    ev({ t: t0 + 1000, p: "/thanks", v: "x1", h: 10 }),
    { t: t0 + 2000, k: "e", e: "注册", p: "/thanks", v: "x1", h: 10 },
  ], { siteId: "v28", date: "2026-12-25", scope: "day" });
  assert.deepEqual(funnelCounts(ag3, ["/", "/thanks", "注册"], "strict"), [1, 1, 1]);
  assert.equal(funnelSources(ag3, ["/", "/thanks", "注册"], 6, "strict").total, 1);
  // 严格模式的两步漏斗（只要求连续出现两个步骤）
  assert.deepEqual(funnelCounts(ag2, ["/thanks", "注册"], "strict"), [1, 1]);
});


test("目标与漏斗分群拆解、脚本错误版本与环境（v33）", async () => {
  const t0 = Date.UTC(2026, 11, 25, 2, 0, 0);
  const events = [
    // 访客 1：手机 / Chrome / Android / CN / 搜索，完成注册
    ev({ t: t0, p: "/", v: "m1", h: 10, d: "mobile", b: "chrome", o: "android", c: "CN", r: "baidu.com" }),
    ev({ t: t0 + 10000, p: "/thanks", v: "m1", h: 10, d: "mobile", b: "chrome", o: "android", c: "CN" }),
    { t: t0 + 20000, k: "e", e: "注册", p: "/thanks", v: "m1", h: 10, d: "mobile", b: "chrome", o: "android", c: "CN" },
    // 访客 2：手机 / Chrome / Android / CN / 直接，只到 /thanks
    ev({ t: t0 + 30000, p: "/", v: "m2", h: 10, d: "mobile", b: "chrome", o: "android", c: "CN" }),
    ev({ t: t0 + 40000, p: "/thanks", v: "m2", h: 10, d: "mobile", b: "chrome", o: "android", c: "CN" }),
    // 访客 3：桌面 / Safari / macOS / US / 社交，完成注册两次
    ev({ t: t0 + 50000, p: "/", v: "m3", h: 10, d: "desktop", b: "safari", o: "macos", c: "US", r: "zhihu.com" }),
    ev({ t: t0 + 60000, p: "/thanks", v: "m3", h: 10, d: "desktop", b: "safari", o: "macos", c: "US" }),
    { t: t0 + 70000, k: "e", e: "注册", p: "/thanks", v: "m3", h: 10, d: "desktop", b: "safari", o: "macos", c: "US" },
    { t: t0 + 80000, k: "e", e: "注册", p: "/thanks", v: "m3", h: 10, d: "desktop", b: "safari", o: "macos", c: "US" },
    // 访客 4：桌面 / Firefox / Windows / CN / 直接，只看首页
    ev({ t: t0 + 90000, p: "/", v: "m4", h: 10, d: "desktop", b: "firefox", o: "windows", c: "CN" }),
    // 脚本错误：带版本与环境
    { t: t0 + 100000, k: "x", m: "TypeError: boom", v: "m1", h: 10, p: "/", rel: "v1.2.3", env: "production" },
    { t: t0 + 110000, k: "x", m: "ReferenceError: x is not defined", v: "m3", h: 10, p: "/", rel: "v1.2.4", env: "staging" },
    { t: t0 + 120000, k: "x", m: "TypeError: boom", v: "m4", h: 10, p: "/", rel: "v1.2.3", env: "production" },
  ];
  const agg = aggregate(events, { siteId: "v33", date: "2026-12-25", scope: "day" });
  // 错误版本 / 环境计数
  assert.deepEqual(agg.errRel, { "v1.2.3": 2, "v1.2.4": 1 });
  assert.deepEqual(agg.errEnv, { production: 2, staging: 1 });
  // 会话路径与入口分群一一对应
  assert.ok(agg.jmetaList.length >= 3, JSON.stringify(agg.jmetaList));
  assert.equal(agg.jmeta.length, agg.journeys.length);

  // 目标分群拆解：手机 1/2、桌面 1/2；渠道：搜索 1/1、社交 1/1、直接 0/2
  const gb = goalBreakdown(agg, "注册");
  assert.equal(gb.sessions, 2);
  assert.deepEqual(gb.breakdown.devices.find((r) => r[0] === "mobile"), ["mobile", 1, 2]);
  assert.deepEqual(gb.breakdown.devices.find((r) => r[0] === "desktop"), ["desktop", 1, 2]);
  assert.deepEqual(gb.breakdown.channels.find((r) => r[0] === "search"), ["search", 1, 1]);
  assert.deepEqual(gb.breakdown.channels.find((r) => r[0] === "social"), ["social", 1, 1]);
  assert.deepEqual(gb.breakdown.channels.find((r) => r[0] === "direct"), ["direct", 0, 2]);
  assert.equal(gb.breakdown.countries[0][0], "CN");
  // 属性目标没有会话拆解
  assert.equal(goalBreakdown(agg, "注册 渠道=app"), null);

  // 漏斗分群拆解：行格式 [分群, 第 1 步, 第 2 步, 第 3 步, 该分群访问次数]
  const fb = funnelBreakdown(agg, ["/", "/thanks", "注册"], "order", 6);
  assert.deepEqual(fb.devices.find((r) => r[0] === "mobile"), ["mobile", 2, 2, 1, 2]);
  assert.deepEqual(fb.devices.find((r) => r[0] === "desktop"), ["desktop", 2, 1, 1, 2]);
  assert.deepEqual(fb.channels.find((r) => r[0] === "direct"), ["direct", 2, 1, 0, 2]);
  assert.deepEqual(fb.countries.find((r) => r[0] === "US"), ["US", 1, 1, 1, 1]);

  // buildStats 输出：目标 sessions / repeat / breakdown、漏斗 breakdown 与错误版本环境
  const db = memoryDb();
  for (let i = 0; i < events.length; i++) await db.setJSON("ev/v33/2026-12-25/10/" + String(i).padStart(4, "0") + ".json", events[i]);
  const site = { id: "v33", tz: TZ, domains: ["v33.test"], funnel: ["/", "/thanks", "注册"], goals: ["注册", "注册 渠道=app"] };
  const now = Date.UTC(2026, 11, 25, 8, 0, 0);
  const st = await buildStats(db, site, 1, now, { fresh: true });
  const g0 = st.range.goals[0];
  assert.equal(g0.conversions, 3);
  assert.equal(g0.sessions, 2);
  assert.equal(Number(g0.repeat.toFixed(2)), 1.5);
  assert.deepEqual(g0.breakdown.devices.find((r) => r[0] === "mobile"), ["mobile", 1, 2]);
  assert.deepEqual(g0.breakdown.os.find((r) => r[0] === "ios" || r[0] === "android"), ["android", 1, 2]);
  const g1 = st.range.goals[1];
  assert.equal(g1.type, "prop");
  assert.equal(g1.sessions, null);
  assert.equal(g1.repeat, 0);
  assert.equal(g1.breakdown, null);
  assert.deepEqual(st.range.funnel.breakdown.devices.find((r) => r[0] === "mobile"), ["mobile", 2, 2, 1, 2]);
  assert.deepEqual(st.range.errorMeta.release, [["v1.2.3", 2], ["v1.2.4", 1]]);
  assert.deepEqual(st.range.errorMeta.env, [["production", 2], ["staging", 1]]);

  // 旧聚合没有 jmeta：不报错，分群明细为空
  const old = { ...agg };
  delete old.jmeta;
  delete old.jmetaList;
  assert.equal(goalBreakdown(old, "注册"), null);
  assert.deepEqual(funnelBreakdown(old, ["/", "/thanks", "注册"]), { devices: [], browsers: [], os: [], countries: [], channels: [] });
});


test("页面流转、事件分群与目标经过页面（v34）", async () => {
  const t0 = Date.UTC(2026, 11, 25, 2, 0, 0);
  const events = [
    // 访客 a1：/ → /a → /b，在 /b 触发「注册」（百度搜索进入）
    ev({ t: t0, p: "/", v: "a1", h: 10, d: "desktop", r: "baidu.com" }),
    ev({ t: t0 + 10000, p: "/a", v: "a1", h: 10, d: "desktop" }),
    ev({ t: t0 + 20000, p: "/b", v: "a1", h: 10, d: "desktop" }),
    { t: t0 + 25000, k: "e", e: "注册", p: "/b", v: "a1", h: 10, d: "desktop" },
    // 访客 a2：/ → /a（直接进入，未转化）
    ev({ t: t0 + 30000, p: "/", v: "a2", h: 10, d: "desktop" }),
    ev({ t: t0 + 40000, p: "/a", v: "a2", h: 10, d: "desktop" }),
    // 访客 a3：/ → /a，在 /a 触发「注册」（知乎社交进入，手机）
    ev({ t: t0 + 50000, p: "/", v: "a3", h: 10, d: "mobile", r: "zhihu.com" }),
    ev({ t: t0 + 60000, p: "/a", v: "a3", h: 10, d: "mobile" }),
    { t: t0 + 65000, k: "e", e: "注册", p: "/a", v: "a3", h: 10, d: "mobile" },
  ];
  const agg = aggregate(events, { siteId: "v34", date: "2026-12-25", scope: "day" });
  // 事件 × 页面聚合
  assert.equal(agg.evPages["注册\t/b"], 1);
  assert.equal(agg.evPages["注册\t/a"], 1);

  const db = memoryDb();
  for (let i = 0; i < events.length; i++) await db.setJSON("ev/v34/2026-12-25/10/" + String(i).padStart(4, "0") + ".json", events[i]);
  const site = { id: "v34", tz: TZ, domains: ["v34.test"], goals: ["注册"] };
  const now = Date.UTC(2026, 11, 25, 8, 0, 0);
  const st = await buildStats(db, site, 1, now, { fresh: true });

  // 页面流转：上一页 / 下一页
  const pd = Object.fromEntries(st.range.pageDetail.map((x) => [x.page, x]));
  assert.deepEqual(pd["/"].next, [["/a", 3]]);
  assert.deepEqual(pd["/"].prev, []);
  assert.deepEqual(pd["/a"].prev, [["/", 3]]);
  assert.deepEqual(pd["/a"].next, [["/b", 1]]);
  assert.deepEqual(pd["/b"].prev, [["/a", 1]]);
  assert.deepEqual(pd["/b"].next, []);

  // 事件详情：设备 / 渠道 / 常见页面
  const evd = Object.fromEntries(st.range.eventDetail.map((x) => [x.name, x]));
  assert.deepEqual(evd["注册"].devices, [["desktop", 1], ["mobile", 1]]);
  assert.deepEqual(evd["注册"].channels, [["search", 1], ["social", 1]]);
  assert.deepEqual(evd["注册"].pages, [["/a", 1], ["/b", 1]]);
  // 其它自动事件（如外链）没有设备 / 页面记录时为空数组
  assert.deepEqual(evd["注册"].props, []);

  // 目标详情：完成会话常经过的页面（a1: / /a /b；a3: / /a）
  const g = st.range.goals[0];
  assert.equal(g.sessions, 2);
  assert.deepEqual(g.pages, [["/", 2], ["/a", 2], ["/b", 1]]);
  // 直接调用 goalBreakdown 返回同样的 pages
  const gb = goalBreakdown(agg, "注册");
  assert.deepEqual(gb.pages, [["/", 2], ["/a", 2], ["/b", 1]]);
  // 页面目标：经过页面只按路径 token 匹配
  assert.equal(goalBreakdown(agg, "/a").sessions, 3);
});

test("FCP 性能指标与访客回访间隔分布（v34）", async () => {
  const TZB = "Asia/Shanghai";
  const mk = (t, over = {}) => ev({ t, v: "r1", h: 10, ...over });
  const vEv = (t, v, fcp, lcp) =>
    ev({ t, k: "v", p: "/", v, h: 10, ttfb: 200, dcl: 600, load: 1400, lcp, cls: 0.05, fcp });
  const day1 = Date.UTC(2026, 11, 21, 2, 0, 0); // 上海 12-21 10:00
  const day2 = Date.UTC(2026, 11, 22, 2, 0, 0); // 上海 12-22 10:00
  const day4 = Date.UTC(2026, 11, 24, 2, 0, 0); // 上海 12-24 10:00

  // 单日聚合：FCP 均值样本与分布（无效 / 0 值忽略）
  const agg1 = aggregate(
    [
      mk(day1, { p: "/", v: "r1" }),
      vEv(day1 + 5000, "r1", 400, 900),
      vEv(day1 + 9000, "r1", 0, 900),
    ],
    { siteId: "fcp", date: "2026-12-21", scope: "day" }
  );
  assert.equal(agg1.perfN, 2);
  assert.equal(agg1.fcpN, 1);
  assert.equal(agg1.perfFcp, 400);
  assert.deepEqual(agg1.fcpHist, [1, 0, 0, 0]);

  // 多日数据：r1 21/22 到访（间隔 1 天），r2 21/24 到访（间隔 3 天），r3 只来 1 天
  const db = memoryDb();
  const put = async (date, n, payload) => db.setJSON(`ev/fcp/${date}/10/${String(n).padStart(4, "0")}.json`, payload);
  await put("2026-12-21", 1, ev({ t: day1, p: "/", v: "r1", h: 10 }));
  await put("2026-12-21", 2, ev({ t: day1 + 10000, p: "/a", v: "r1", h: 10 }));
  await put("2026-12-21", 3, ev({ t: day1 + 20000, p: "/", v: "r2", h: 10 }));
  await put("2026-12-21", 4, ev({ t: day1 + 30000, p: "/", v: "r3", h: 10 }));
  await put("2026-12-21", 5, vEv(day1 + 40000, "r1", 400, 900));
  await put("2026-12-22", 1, ev({ t: day2, p: "/b", v: "r1", h: 10 }));
  await put("2026-12-22", 2, vEv(day2 + 40000, "r1", 800, 1500));
  await put("2026-12-24", 1, ev({ t: day4, p: "/", v: "r2", h: 10 }));

  const site = { id: "fcp", tz: TZB, domains: ["fcp.test"] };
  const now = Date.UTC(2026, 11, 24, 8, 0, 0); // 上海 12-24 16:00
  const st = await buildStats(db, site, 4, now, { fresh: true });
  assert.deepEqual(st.range.returnGaps, [1, 1, 0, 0, 0]);
  assert.equal(st.range.perf.fcpN, 2);
  assert.equal(st.range.perf.fcp, 600);
  assert.deepEqual(st.range.perf.fcpHist, [2, 0, 0, 0]);
  assert.equal(st.range.perf.lcp, 1200);
  // 单日视图没有回访间隔
  const st1 = await buildStats(db, site, 1, now, { fresh: true });
  assert.deepEqual(st1.range.returnGaps, [0, 0, 0, 0, 0]);
});


test("parseViews 解析保存的视图：合法性、去重、上限与相对周期（v36）", () => {
  const out = parseViews([
    { name: "  发布 周  ", from: "2026-12-01", to: "2026-12-10", cmpFrom: "2026-11-01", cmpTo: "2026-11-10" },
    { name: "预置七天", days: 30 },
    { name: "", days: 7 },
    "bad",
    { name: "预置七天", days: 1 },
    { name: "非法区间", from: "2026-12-10", to: "2026-12-01", days: 90 },
    { name: "超长区间", from: "2026-01-01", to: "2026-12-31", days: 7 },
    { name: "怪天数", days: 45 },
  ]);
  assert.equal(out.length, 5);
  assert.deepEqual(out[0], { name: "发布 周", days: 10, from: "2026-12-01", to: "2026-12-10", cmpFrom: "2026-11-01", cmpTo: "2026-11-10" });
  assert.deepEqual(out[1], { name: "预置七天", days: 30, from: "", to: "", cmpFrom: "", cmpTo: "" });
  assert.deepEqual(out[2], { name: "非法区间", days: 90, from: "", to: "", cmpFrom: "", cmpTo: "" });
  assert.deepEqual(out[3], { name: "超长区间", days: 7, from: "", to: "", cmpFrom: "", cmpTo: "" });
  assert.deepEqual(out[4], { name: "怪天数", days: 7, from: "", to: "", cmpFrom: "", cmpTo: "" });
  // 非法对比区间会被清掉；最多 8 个；名称最长 16 字
  const many = parseViews(Array.from({ length: 12 }, (_, i) => ({ name: "视图" + i, days: 7, cmpFrom: "2026-12-05", cmpTo: "2026-12-01" })));
  assert.equal(many.length, 8);
  assert.equal(many[0].cmpFrom, "");
  assert.equal(parseViews([{ name: "很长的视图名称".repeat(4), days: 7 }])[0].name.length, 16);
  assert.deepEqual(parseViews(null), []);
});

test("自定义对比区间：任意两段日期对比、结束日对齐、非法回退与留存窗口补齐（v36）", async () => {
  dropLiveCache();
  const db = memoryDb();
  const site = { id: "cmp-site", tz: TZ, domains: ["cmp.test"] };
  const now = Date.UTC(2026, 11, 25, 8, 0, 0); // 上海 12-25 16:00
  const put = async (date, n, v, h = 10) => {
    const [y, m, d] = date.split("-").map(Number);
    const t = Date.UTC(y, m - 1, d, 2, 0, 0);
    await db.setJSON(`ev/cmp-site/${date}/10/${String(n).padStart(4, "0")}.json`, ev({ t, p: "/", v, h }));
  };
  await put("2026-12-20", 1, "p1");
  await put("2026-12-20", 2, "p2");
  await put("2026-12-20", 3, "p3");
  await put("2026-12-20", 4, "p4");
  await put("2026-12-20", 5, "p5");
  await put("2026-12-21", 1, "q1");
  await put("2026-12-21", 2, "q2");
  await put("2026-12-21", 3, "q3");
  await put("2026-12-22", 1, "r1");
  await put("2026-12-22", 2, "r2");
  await put("2026-12-23", 1, "s1");
  await put("2026-12-23", 2, "s2");
  await put("2026-12-23", 3, "s3");
  await put("2026-12-23", 4, "s4");
  await put("2026-12-23", 5, "s5");
  await put("2026-12-23", 6, "s6");
  await put("2026-12-23", 7, "s7");
  await put("2026-12-24", 1, "t1");
  await put("2026-12-24", 2, "t2");
  await put("2026-12-24", 3, "t3");
  await put("2026-12-24", 4, "t4");

  // 1) 默认（不传对比区间）：对比紧邻前一段等长区间
  const stDef = await buildStats(db, site, 7, now, { fresh: true, from: "2026-12-23", to: "2026-12-24" });
  assert.equal(stDef.cmp, false);
  assert.equal(stDef.cmpFrom, "");
  assert.equal(stDef.cmpTo, "");
  assert.equal(stDef.prevFrom, "2026-12-21");
  assert.equal(stDef.prevTo, "2026-12-22");
  assert.equal(stDef.prevDays, 2);
  assert.equal(stDef.prev.pv, 5);
  assert.deepEqual(stDef.prevSeries.map((x) => [x.d, x.pv]), [["2026-12-21", 3], ["2026-12-22", 2]]);

  // 2) 自定义对比区间（等长）
  const st = await buildStats(db, site, 7, now, { fresh: true, from: "2026-12-23", to: "2026-12-24", cmpFrom: "2026-12-20", cmpTo: "2026-12-21" });
  assert.equal(st.cmp, true);
  assert.equal(st.from, "2026-12-23");
  assert.equal(st.to, "2026-12-24");
  assert.equal(st.cmpFrom, "2026-12-20");
  assert.equal(st.cmpTo, "2026-12-21");
  assert.equal(st.prevFrom, "2026-12-20");
  assert.equal(st.prevTo, "2026-12-21");
  assert.equal(st.prevDays, 2);
  assert.equal(st.range.pv, 11);
  assert.equal(st.prev.pv, 8);
  assert.deepEqual(st.prevSeries.map((x) => [x.d, x.pv]), [["2026-12-20", 5], ["2026-12-21", 3]]);

  // 3) 长度不同：按结束日对齐，对比区间较短时前面补 0
  const st2 = await buildStats(db, site, 7, now, { fresh: true, from: "2026-12-22", to: "2026-12-24", cmpFrom: "2026-12-20", cmpTo: "2026-12-20" });
  assert.equal(st2.cmp, true);
  assert.equal(st2.days, 3);
  assert.equal(st2.prevDays, 1);
  assert.equal(st2.prev.pv, 5);
  assert.deepEqual(st2.prevSeries.map((x) => [x.d, x.pv]), [["2026-12-18", 0], ["2026-12-19", 0], ["2026-12-20", 5]]);

  // 4) 单日视图：跨多天的对比区间按日均折算 24 小时分布
  const st3 = await buildStats(db, site, 1, now, { fresh: true, from: "2026-12-24", to: "2026-12-24", cmpFrom: "2026-12-20", cmpTo: "2026-12-21" });
  assert.equal(st3.cmp, true);
  assert.equal(st3.prevDays, 2);
  assert.equal(st3.prevHours.length, 24);
  assert.equal(st3.prevHours[10], 4); // (5 + 3) / 2

  // 5) 非法对比区间（晚于今天 / 倒序 / 超过 90 天）直接忽略并退回默认对比
  for (const bad of [
    { cmpFrom: "2026-12-26", cmpTo: "2026-12-26" },
    { cmpFrom: "2026-12-22", cmpTo: "2026-12-20" },
    { cmpFrom: "2026-09-01", cmpTo: "2026-12-01" },
    { cmpFrom: "2026-12-20", cmpTo: "" },
  ]) {
    const sx = await buildStats(db, site, 7, now, { fresh: true, from: "2026-12-23", to: "2026-12-24", ...bad });
    assert.equal(sx.cmp, false, JSON.stringify(bad));
    assert.equal(sx.prevFrom, "2026-12-21");
    assert.equal(sx.prevTo, "2026-12-22");
  }

  // 6) 30 天区间的留存表：自定义对比区间只覆盖 1 天时，仍需补齐 8 周窗口，结果与默认对比一致
  const db2 = memoryDb();
  const site2 = { id: "cmp-ret", tz: TZ, domains: ["cmp-ret.test"] };
  for (let back = 0; back < 56; back++) {
    const date = shiftDate("2026-12-24", -back);
    const [y, m, d] = date.split("-").map(Number);
    const t = Date.UTC(y, m - 1, d, 2, 0, 0);
    for (let k = 0; k < 2; k++) {
      await db2.setJSON(`ev/cmp-ret/${date}/10/${String(k).padStart(4, "0")}.json`, ev({ t: t + k * 1000, p: "/", v: "rv" + ((back + k) % 5), h: 10 }));
    }
  }
  const retDef = await buildStats(db2, site2, 30, Date.UTC(2026, 11, 25, 8, 0, 0), { fresh: true, from: "2026-11-25", to: "2026-12-24" });
  const retCmp = await buildStats(db2, site2, 30, Date.UTC(2026, 11, 25, 8, 0, 0), { fresh: true, from: "2026-11-25", to: "2026-12-24", cmpFrom: "2026-11-20", cmpTo: "2026-11-20" });
  assert.equal(retCmp.cmp, true);
  assert.equal(retDef.range.retention.rows.length, 8);
  assert.deepEqual(retCmp.range.retention, retDef.range.retention);
  assert.equal(retCmp.prevDays, 1);
  assert.equal(retCmp.prev.pv, 2);
});
