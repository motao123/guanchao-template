/* 观潮 · 统计读取成本基准（本地内存 Blob，不上传任何数据）
   用法：npm run bench
   模拟 90 天 / 30 天 / 多站点读取，输出耗时与 Blob 操作次数（get / list / set / del）。
   用于观察 EdgeOne Blob 读取规模，帮助评估 Cloud Functions 额度与缓存策略。 */
import { memoryDb } from "../tests/helpers.mjs";
import { dateKeyInTz, shiftDate } from "../cloud-functions/api/_core.js";
import { aggregate, buildStats, dropLiveCache } from "../cloud-functions/api/_agg.js";

const TZ = "Asia/Shanghai";
const now = Date.now();
const today = dateKeyInTz(now, TZ);
const db = memoryDb();

function makeEvents(siteId, date, count) {
  const [y, m, d] = date.split("-").map(Number);
  const base = Date.UTC(y, m - 1, d, 2, 0, 0); // 上海时间 10:00
  const events = [];
  const pages = ["/", "/posts/weather-page", "/posts/toolbox", "/archive"];
  const refs = ["", "baidu.com", "zhihu.com", ""];
  for (let i = 0; i < count; i++) {
    const v = siteId + "-v" + (i % 60);
    const n = 1 + (i % 3);
    for (let k = 0; k < n; k++) {
      events.push({
        t: base + i * 60000 + k * 8000,
        k: "p",
        p: pages[(i + k) % pages.length],
        r: k === 0 ? refs[i % refs.length] : "",
        d: i % 4 === 0 ? "mobile" : "desktop",
        b: i % 5 === 0 ? "safari" : "chrome",
        o: i % 4 === 0 ? "ios" : "windows",
        c: "CN",
        h: 10,
        v,
      });
    }
    if (i % 4 === 0) {
      events.push({ t: base + i * 60000 + 20000, k: "e", e: "复制代码", p: pages[i % pages.length], a: { lang: "zh" }, d: "desktop", b: "chrome", o: "windows", c: "CN", h: 10, v });
    }
  }
  return events;
}

function seedSite(siteId, days) {
  const dates = [];
  for (let i = days; i >= 1; i--) {
    const date = shiftDate(today, -i);
    dates.push(date);
    const agg = aggregate(makeEvents(siteId, date, 40), { siteId, date, scope: "day" });
    db.store.set(`agg/${siteId}/${date}.json`, JSON.stringify(agg));
  }
  // 今天：写入原始事件，走实时聚合（与线上每天一致）
  const dayStart = Date.now() - Math.min(6 * 3600 * 1000, 3600 * 1000);
  for (let i = 0; i < 120; i++) {
    const t = dayStart + i * 10000;
    if (t >= now) break;
    const h = new Date(t + 8 * 3600 * 1000).getUTCHours();
    const ev = {
      t, k: "p", p: i % 3 === 0 ? "/posts/toolbox" : "/", r: i % 4 === 0 ? "baidu.com" : "",
      d: i % 3 === 0 ? "mobile" : "desktop", b: "chrome", o: i % 3 === 0 ? "ios" : "windows", c: "CN", h, v: siteId + "-t" + (i % 30),
    };
    const key = `ev/${siteId}/${today}/${String(h).padStart(2, "0")}/${String(i).padStart(6, "0")}.json`;
    db.store.set(key, JSON.stringify(ev));
  }
  return dates;
}

function opsOf(d) {
  return { get: d.ops.get, list: d.ops.list, set: d.ops.set, del: d.ops.del };
}
function diff(a, b) {
  return { get: b.get - a.get, list: b.list - a.list, set: b.set - a.set, del: b.del - a.del };
}
function resetOps() {
  db.ops.get = db.ops.list = db.ops.set = db.ops.del = 0;
}
async function run(label, fn) {
  resetOps();
  const t0 = performance.now();
  const out = await fn();
  const ms = Math.round(performance.now() - t0);
  const ops = opsOf(db);
  console.log(`${label}：${ms} ms · get ${ops.get} / list ${ops.list} / set ${ops.set} / del ${ops.del}`);
  return { label, ms, ops, out };
}

// 预置 90 天数据的主站 + 3 个 30 天站点
seedSite("bench", 90);
for (const id of ["site-b", "site-c", "site-d"]) seedSite(id, 30);
const site = { id: "bench", tz: TZ, domains: ["bench.test"], goals: ["复制代码"], funnel: ["/", "/posts/weather-page", "复制代码"] };

console.log("=== 读取成本基准（内存 Blob，仅用于比较相对成本）===");
const nowMs = Date.now();
dropLiveCache();
const r1 = await run("90 天区间（冷缓存）", () => buildStats(db, site, 90, nowMs, { fresh: true }));
const r2 = await run("90 天区间（12 秒内重复请求，命中统计缓存）", () => buildStats(db, site, 90, nowMs, { fresh: false }));
const r3 = await run("30 天区间（冷缓存）", () => {
  dropLiveCache();
  return buildStats(db, site, 30, nowMs, { fresh: true });
});

// 连续打开同一看板 3 次：fresh=1 每次都重读 vs 使用 12 秒缓存
dropLiveCache();
const a = await run("近 7 天连续打开 3 次（fresh=1，当前行为）", async () => {
  for (let i = 0; i < 3; i++) await buildStats(db, site, 7, nowMs, { fresh: true });
});
dropLiveCache();
const b = await run("近 7 天连续打开 3 次（fresh=0，命中缓存）", async () => {
  for (let i = 0; i < 3; i++) await buildStats(db, site, 7, nowMs, { fresh: false });
});

// 总览：4 个站点 × 近 30 天，同时读取
dropLiveCache();
const o = await run("总览 4 个站点 × 30 天（冷缓存，并行）", async () => {
  await Promise.all(
    ["bench", "site-b", "site-c", "site-d"].map((id) =>
      buildStats(db, { id, tz: TZ, domains: [id + ".test"], goals: [], funnel: [] }, 30, nowMs, { fresh: false })
    )
  );
});

console.log("\n=== 结论参考 ===");
console.log(`- 90 天冷缓存约 ${r1.ops.get} 次 Blob get（当前区间 + 上一周期各天日聚合），耗时以本地内存模拟 ${r1.ms} ms 为下限；`);
console.log(`- 12 秒内命中统计缓存：${r2.ops.get} 次 get；`);
console.log(`- 连续打开 3 次：fresh=1 共 ${a.ops.get} 次 get，改走缓存为 ${b.ops.get} 次 get（首次冷读 + 2 次命中）；`);
console.log(`- 总览 4 站 × 30 天冷读：约 ${o.ops.get} 次 get、${o.ops.list} 次 list，耗时 ${o.ms} ms（本地模拟）。`);
console.log(`- Blob 用量提示：EdgeOne Cloud Functions 额度按 GB-s 计；单段查询成本 ≈ 读取天数 × 2（区间 + 上期）。`);
