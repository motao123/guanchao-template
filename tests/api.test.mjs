/* 观潮 · 接口集成测试：账号鉴权、站点管理、采集与统计（内存存储） */
import test from "node:test";
import assert from "node:assert/strict";
import { memoryDb, makeRequest, UA_CHROME } from "./helpers.mjs";

const db = memoryDb();
globalThis.__GC_TEST_DB = db;
// 故意保留旧部署口令环境变量，验证新代码完全忽略它
const env = { ADMIN_TOKEN: "legacy-master-token" };

const { onRequestPost: authPost } = await import("../cloud-functions/api/auth.js");
const { onRequestGet: captchaGet } = await import("../cloud-functions/api/captcha.js");
const { onRequestPost: adminPost, onRequestGet: adminGet } = await import("../cloud-functions/api/admin.js");
const { onRequestPost: collectPost, onRequestGet: collectGet } = await import("../cloud-functions/api/collect.js");
const { onRequestGet: statsGet, onRequestOptions: statsOptions } = await import("../cloud-functions/api/stats.js");
const { onRequestGet: badgeGet } = await import("../cloud-functions/api/badge.js");
const { onRequestGet: sessionsGet } = await import("../cloud-functions/api/sessions.js");
const { dateKeyInTz, shiftDate } = await import("../cloud-functions/api/_core.js");
const { aggregate, dropLiveCache } = await import("../cloud-functions/api/_agg.js");
const { makeCaptcha, baseSecret, readAuth, dropAuthCache, visitorHashWithSalt, totpCode, withLoginLog, LOGIN_LOG_MAX } = await import("../cloud-functions/api/_auth.js");

async function freshCaptcha() {
  const auth = await readAuth(db, { refresh: true });
  const c = makeCaptcha(baseSecret(env, auth), Date.now());
  return { id: c.id, answer: c.answer };
}
async function callAuth(body, { token, ip } = {}) {
  const res = await authPost({ request: makeRequest("https://chao.test/api/auth", { body, token, ip }), env });
  return { status: res.status, data: await res.json() };
}
async function callAdmin(body, { token, ip } = {}) {
  const res = await adminPost({ request: makeRequest("https://chao.test/api/admin", { body, token, ip }), env });
  return { status: res.status, data: await res.json() };
}
function collect(payload, { origin = "https://example.test", ua = UA_CHROME, ip = "1.2.3.4", headers = {} } = {}) {
  return collectPost({
    request: makeRequest("https://chao.test/api/collect", {
      body: JSON.stringify(payload),
      headers: { "content-type": "text/plain;charset=UTF-8", origin, "user-agent": ua, ...headers },
      ip,
    }),
    env,
  });
}
function evKeys() {
  return [...db.store.keys()].filter((k) => k.startsWith("ev/")).sort();
}

let token = "";
const PASSWORD = "GcTest-pass-2026";

test("验证码接口返回不含 text 节点的 SVG", async () => {
  const res = await captchaGet({ request: makeRequest("https://chao.test/api/captcha", { method: "GET" }), env });
  const data = await res.json();
  assert.equal(res.status, 200);
  assert.equal(data.ok, true);
  assert.match(data.svg, /^<svg /);
  assert.equal(data.svg.includes("<text"), false);
  assert.ok(data.id.length > 10);
});

test("未初始化状态不暴露部署口令字段", async () => {
  const r = await callAuth({ action: "status" });
  assert.equal(r.data.ok, true);
  assert.equal(r.data.initialized, false);
  assert.equal("needSetupToken" in r.data, false);
});

test("初始化校验验证码、账号与密码规则", async () => {
  let r = await callAuth({ action: "setup", username: "admin", password: PASSWORD, captchaId: "bad", captchaAnswer: "0000" });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /验证码/);

  let c = await freshCaptcha();
  r = await callAuth({ action: "setup", username: "a", password: PASSWORD, captchaId: c.id, captchaAnswer: c.answer });
  assert.equal(r.status, 400);

  c = await freshCaptcha();
  r = await callAuth({ action: "setup", username: "admin", password: "123", captchaId: c.id, captchaAnswer: c.answer });
  assert.equal(r.status, 400);
});

test("首次设置管理员：只需账号、密码、验证码，不要求部署口令", async () => {
  const c = await freshCaptcha();
  const r = await callAuth({ action: "setup", username: "admin", password: PASSWORD, captchaId: c.id, captchaAnswer: c.answer });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.ok, true);
  assert.equal(r.data.username, "admin");
  assert.ok(r.data.token);
  token = r.data.token;

  const stored = JSON.parse(db.store.get("meta/auth.json"));
  assert.equal(stored.username, "admin");
  assert.equal("password" in stored, false);
  assert.equal(stored.passHash.length, 64);
  assert.ok(stored.hashSalt.length >= 32);
  assert.equal(db.store.get("meta/auth.json").includes(PASSWORD), false);

  const c2 = await freshCaptcha();
  const again = await callAuth({ action: "setup", username: "other", password: PASSWORD, captchaId: c2.id, captchaAnswer: c2.answer });
  assert.equal(again.status, 409);

  const st = await callAuth({ action: "status" });
  assert.equal(st.data.initialized, true);
});

test("管理接口只认会话 token，旧部署口令与 reset 均已失效", async () => {
  let r = await callAdmin({ action: "sites.list" });
  assert.equal(r.status, 401);
  r = await callAdmin({ action: "sites.list", token: env.ADMIN_TOKEN });
  assert.equal(r.status, 401);
  r = await callAdmin({ action: "sites.list", token: "bad.token" });
  assert.equal(r.status, 401);
  r = await callAdmin({ action: "sites.list", token });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.sites, []);

  const reset = await callAuth({ action: "reset", setupToken: env.ADMIN_TOKEN, password: "whatever1" });
  assert.equal(reset.status, 400);
  assert.match(reset.data.error, /不支持的操作/);

  const getRes = await adminGet();
  assert.equal(getRes.status, 405);
});

test("站点新增、校验与列表", async () => {
  let r = await callAdmin({ action: "sites.create", id: "Bad ID", name: "非法", domains: "x.test" }, { token });
  assert.equal(r.status, 400);

  r = await callAdmin({ action: "sites.create", id: "a-site", name: "A 站", domains: "example.test, *.sub.example.test" }, { token });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.site.domains, ["example.test", "*.sub.example.test"]);
  assert.equal(r.data.site.public, false);

  r = await callAdmin({ action: "sites.create", id: "pub-site", name: "公开站", domains: "pub.test", public: true }, { token });
  assert.equal(r.status, 200);
  assert.equal(r.data.site.public, true);

  r = await callAdmin({ action: "sites.list", token });
  assert.deepEqual(r.data.sites.map((s) => s.id).sort(), ["a-site", "pub-site"]);

  r = await callAdmin({ action: "sites.update", id: "pub-site", name: "公开站 2", token });
  assert.equal(r.status, 200);
  assert.equal(r.data.site.name, "公开站 2");
});

test("忽略路径：创建、修改与采集过滤", async () => {
  let r = await callAdmin({ action: "sites.create", id: "excl-site", name: "忽略测试", domains: "excl.test", exclude: "/admin\n/preview/*" }, { token });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.site.exclude, ["/admin", "/preview/*"]);

  const before = evKeys().length;
  let res = await collect({ s: "excl-site", k: "p", p: "/admin", z: "Asia/Shanghai" }, { origin: "https://excl.test", ip: "6.6.6.1" });
  assert.equal(res.status, 204);
  res = await collect({ s: "excl-site", k: "p", p: "/admin/users?tab=1", z: "Asia/Shanghai" }, { origin: "https://excl.test", ip: "6.6.6.1" });
  assert.equal(res.status, 204);
  res = await collect({ s: "excl-site", k: "p", p: "/preview/123", z: "Asia/Shanghai" }, { origin: "https://excl.test", ip: "6.6.6.1" });
  assert.equal(res.status, 204);
  res = await collect({ s: "excl-site", k: "p", p: "/administrator", z: "Asia/Shanghai" }, { origin: "https://excl.test", ip: "6.6.6.1" });
  assert.equal(res.status, 204);
  assert.equal(evKeys().length, before + 1);
  const keep = evKeys()[evKeys().length - 1];
  assert.equal(JSON.parse(db.store.get(keep)).p, "/administrator");

  r = await callAdmin({ action: "sites.update", id: "excl-site", exclude: "/blog", token });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.site.exclude, ["/blog"]);
  res = await collect({ s: "excl-site", k: "p", p: "/blog/post", z: "Asia/Shanghai" }, { origin: "https://excl.test", ip: "6.6.6.2" });
  assert.equal(res.status, 204);
  assert.equal(evKeys().length, before + 1);
  res = await collect({ s: "excl-site", k: "p", p: "/admin", z: "Asia/Shanghai" }, { origin: "https://excl.test", ip: "6.6.6.2" });
  assert.equal(res.status, 204);
  assert.equal(evKeys().length, before + 2);

  r = await callAdmin({ action: "sites.delete", id: "excl-site", token });
  assert.equal(r.status, 200);
});

test("登录与修改密码：验证码、错误密码、旧 token 失效", async () => {
  let c = await freshCaptcha();
  let r = await callAuth({ action: "login", username: "admin", password: PASSWORD, captchaId: "x", captchaAnswer: "0000" });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /验证码/);

  c = await freshCaptcha();
  r = await callAuth({ action: "login", username: "admin", password: "wrong-pass", captchaId: c.id, captchaAnswer: c.answer });
  assert.equal(r.status, 401);
  assert.match(r.data.error, /账号或密码/);

  c = await freshCaptcha();
  r = await callAuth({ action: "login", username: "admin", password: PASSWORD, captchaId: c.id, captchaAnswer: c.answer });
  assert.equal(r.status, 200);
  assert.ok(r.data.token);

  c = await freshCaptcha();
  r = await callAuth({ action: "change-password", oldPassword: "wrong", newPassword: "NewPass-2026", captchaId: c.id, captchaAnswer: c.answer }, { token });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /当前密码/);

  c = await freshCaptcha();
  r = await callAuth({ action: "change-password", oldPassword: PASSWORD, newPassword: "NewPass-2026", captchaId: c.id, captchaAnswer: c.answer }, { token });
  assert.equal(r.status, 200);
  assert.ok(r.data.token);
  const newToken = r.data.token;

  let res = await callAdmin({ action: "sites.list", token });
  assert.equal(res.status, 401);
  res = await callAdmin({ action: "sites.list", token: newToken });
  assert.equal(res.status, 200);
  token = newToken;
});

test("采集：路径去 utm、解析推广渠道、按初始化盐做访客哈希", async () => {
  dropLiveCache();
  const ua = UA_CHROME;
  const ip = "1.2.3.4";
  const res = await collect({
    s: "a-site",
    k: "p",
    p: "/post?utm_source=wechat&utm_medium=social&utm_campaign=launch&utm_content=ignored&ref=1",
    r: "https://www.baidu.com/s?wd=test",
    z: "Asia/Shanghai",
  }, { ip });
  assert.equal(res.status, 204);

  let keys = evKeys();
  assert.equal(keys.length, 1);
  const raw = JSON.parse(db.store.get(keys[0]));
  assert.equal(raw.k, "p");
  assert.equal(raw.p, "/post?ref=1");
  assert.equal(raw.u, "wechat / social / launch");
  assert.equal(raw.r, "baidu.com");
  assert.equal(raw.d, "desktop");
  assert.equal(raw.b, "chrome");
  assert.equal(raw.o, "windows");
  assert.equal(raw.c, "CN");
  assert.equal(raw.e, undefined);

  const authRec = await readAuth(db, { refresh: true });
  const date = keys[0].split("/")[2];
  // 访客哈希按月轮换（同月内可跨天去重 / 识别回访）
  assert.equal(raw.v, visitorHashWithSalt(authRec.hashSalt, "a-site", date.slice(0, 7), ip, ua));

  // 自定义事件：只记事件名，不记推广渠道
  const evRes = await collect({ s: "a-site", k: "e", e: "复制代码", p: "/post?utm_source=wechat", z: "Asia/Shanghai" }, { ip: "1.2.3.5" });
  assert.equal(evRes.status, 204);
  const autoEv = await collect({ s: "a-site", k: "e", e: "外链 · github.com", p: "/post", z: "Asia/Shanghai" }, { ip: "1.2.3.7" });
  assert.equal(autoEv.status, 204);
  keys = evKeys();
  const evt = keys.map((k) => JSON.parse(db.store.get(k))).find((e) => e.k === "e" && e.e === "复制代码");
  assert.equal(evt.k, "e");
  assert.equal(evt.e, "复制代码");
  assert.equal(evt.u, undefined);
});

test("采集校验：域名、站点、机器人、预取与错误方法", async () => {
  const before = evKeys().length;
  let res = await collect({ s: "a-site", k: "p", p: "/" }, { origin: "https://evil.test" });
  assert.equal(res.status, 403);
  res = await collect({ s: "missing-site", k: "p", p: "/" });
  assert.equal(res.status, 404);
  res = await collect({ s: "a-site", k: "p", p: "/" }, { ua: "curl/8.2.1" });
  assert.equal(res.status, 204);
  res = await collect({ s: "a-site", k: "p", p: "/" }, { headers: { "sec-purpose": "prefetch" } });
  assert.equal(res.status, 204);
  res = await collect({ s: "a-site", k: "e", e: "", p: "/" }, { ip: "1.2.3.6" });
  assert.equal(res.status, 204);
  assert.equal(evKeys().length, before);

  const getRes = await collectGet();
  assert.equal(getRes.status, 405);
});

test("看板接口：返回入口/退出/推广渠道；公开免登录、私有需登录", async () => {
  dropLiveCache();
  await collect({ s: "pub-site", k: "p", p: "/landing?utm_source=zhihu&utm_campaign=launch", z: "Asia/Shanghai" }, { origin: "https://pub.test", ip: "5.6.7.8" });
  await new Promise((r) => setTimeout(r, 8));
  await collect({ s: "pub-site", k: "p", p: "/next", z: "Asia/Shanghai" }, { origin: "https://pub.test", ip: "5.6.7.8" });

  let res = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=pub-site&days=1&fresh=1", { method: "GET" }), env });
  assert.equal(res.status, 200);
  let data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.days, 1);
  assert.equal(data.range.pv, 2);
  assert.deepEqual(data.range.entries, [["/landing", 1]]);
  assert.deepEqual(data.range.exits, [["/next", 1]]);
  assert.deepEqual(data.range.campaigns, [["zhihu / launch", 1]]);
  assert.equal(data.range.newUv, 1);
  assert.equal(data.range.returningUv, 0);
  assert.equal(data.recent.length, 2);
  assert.equal(data.recent[0].p, "/next");
  assert.equal(data.recent[1].p, "/landing");
  assert.equal("v" in data.recent[0], false);
  assert.ok(data.recent[0].t >= data.recent[1].t);

  // 90 天
  res = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=pub-site&days=90", { method: "GET" }), env });
  assert.equal(res.status, 200);
  data = await res.json();
  assert.equal(data.days, 90);
  assert.equal(data.series.length, 90);

  // 私有站点
  res = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=a-site&days=1", { method: "GET" }), env });
  assert.equal(res.status, 401);
  res = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=a-site&days=1&fresh=1", { method: "GET", token }), env });
  assert.equal(res.status, 200);
  data = await res.json();
  assert.equal(data.range.pv, 1);
  assert.equal(data.range.campaigns[0][0], "wechat / social / launch");
  assert.ok(data.range.events.some(([name]) => name === "外链 · github.com"));

  res = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=missing&days=1", { method: "GET" }), env });
  assert.equal(res.status, 404);
});

test("删除站点会清理该站点的明细与聚合", async () => {
  const r = await callAdmin({ action: "sites.delete", id: "pub-site", token });
  assert.equal(r.status, 200);
  assert.ok(r.data.removed.events >= 2);
  assert.equal(await db.get("meta/site/pub-site.json"), null);
  assert.equal(evKeys().filter((k) => k.includes("/pub-site/")).length, 0);
});

test("账号接口同 IP 每分钟最多 30 次尝试", async () => {
  let last = 0;
  for (let i = 0; i < 32; i++) {
    const r = await callAuth({ action: "login", username: "admin", password: "x", captchaId: "bad", captchaAnswer: "0000" }, { ip: "9.9.9.9" });
    last = r.status;
  }
  assert.equal(last, 429);
});

test("轻量目标、页面别名与事件属性接口联动", async () => {
  dropLiveCache();
  let r = await callAdmin({
    action: "sites.create",
    id: "feature-site",
    name: "目标测试站",
    domains: "feature.test",
    goal: "/signup",
    labels: "/signup = 注册页\n/ = 首页\ninvalid",
  }, { token });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.site.goal, "/signup");
  assert.deepEqual(r.data.site.labels, { "/signup": "注册页", "/": "首页" });

  await collect({ s: "feature-site", k: "p", p: "/signup", z: "Asia/Shanghai" }, { origin: "https://feature.test", ip: "7.7.7.1" });
  await new Promise((res) => setTimeout(res, 8));
  await collect({ s: "feature-site", k: "p", p: "/", z: "Asia/Shanghai" }, { origin: "https://feature.test", ip: "7.7.7.1" });
  await new Promise((res) => setTimeout(res, 8));
  await collect({ s: "feature-site", k: "p", p: "/blog", z: "Asia/Shanghai" }, { origin: "https://feature.test", ip: "7.7.7.2" });

  // 事件属性：合法键值保留，对象 / 数组 / 空值丢弃，最多 5 个键
  let res = await collect({
    s: "feature-site", k: "e", e: "复制代码",
    a: { lang: "zh", plan: "pro", nested: { x: 1 }, list: [1, 2], empty: "", flag: true, extra: "sixth", more: "seventh" },
    p: "/signup", z: "Asia/Shanghai",
  }, { origin: "https://feature.test", ip: "7.7.7.1" });
  assert.equal(res.status, 204);
  res = await collect({ s: "feature-site", k: "e", e: "复制代码", a: { lang: "zh" }, p: "/signup", z: "Asia/Shanghai" }, { origin: "https://feature.test", ip: "7.7.7.2" });
  assert.equal(res.status, 204);
  const evt = evKeys().map((k) => JSON.parse(db.store.get(k))).find((e) => e.k === "e" && e.e === "复制代码" && e.a && e.a.flag);
  assert.ok(evt, "should store event with props");
  assert.deepEqual(evt.a, { lang: "zh", plan: "pro", flag: "true", extra: "sixth", more: "seventh" });

  res = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=feature-site&days=1&fresh=1", { method: "GET", token }), env });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.site.goal, "/signup");
  assert.deepEqual(data.site.labels, { "/signup": "注册页", "/": "首页" });
  assert.equal(data.range.goal.name, "/signup");
  assert.equal(data.range.goal.conversions, 1);
  assert.equal(data.range.goal.rate, 50);
  assert.equal(data.range.goal.prevConversions, 0);
  const props = Object.fromEntries(data.range.props);
  assert.equal(props["复制代码 · lang=zh"], 2);
  assert.equal(props["复制代码 · plan=pro"], 1);
  assert.equal(props["复制代码 · flag=true"], 1);

  // 改成事件目标
  r = await callAdmin({ action: "sites.update", id: "feature-site", goal: "复制代码", token });
  assert.equal(r.status, 200);
  assert.equal(r.data.site.goal, "复制代码");
  res = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=feature-site&days=1&fresh=1", { method: "GET", token }), env });
  const data2 = await res.json();
  assert.equal(data2.range.goal.name, "复制代码");
  assert.equal(data2.range.goal.conversions, 2);
});

test("只读分享令牌：创建、分享查询、API 头、过期、越权、撤销与站点清理", async () => {
  dropLiveCache();
  let r = await callAdmin({ action: "shares.create", site: "a-site", days: 7 }, { token });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const sh = r.data.share;
  assert.match(sh.token, /^st_[a-z0-9]{24}$/);
  assert.equal(sh.site, "a-site");
  assert.equal(sh.days, 7);
  assert.ok(sh.expiresAt > Date.now());

  let res = await statsGet({ request: makeRequest(`https://chao.test/api/stats?site=a-site&days=1&fresh=1&share=${sh.token}`, { method: "GET" }), env });
  assert.equal(res.status, 200);
  let data = await res.json();
  assert.equal(data.ok, true);
  assert.ok(data.range.pv >= 1);

  res = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=a-site&days=1", { method: "GET", headers: { "x-share-token": sh.token } }), env });
  assert.equal(res.status, 200);

  // 没带令牌、伪造令牌
  res = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=a-site&days=1", { method: "GET" }), env });
  assert.equal(res.status, 401);
  res = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=a-site&days=1&share=st_000000000000000000000000", { method: "GET" }), env });
  assert.equal(res.status, 401);

  // 令牌不能跨站点使用
  r = await callAdmin({ action: "sites.create", id: "other-site", name: "另一个站", domains: "other.test" }, { token });
  assert.equal(r.status, 200);
  res = await statsGet({ request: makeRequest(`https://chao.test/api/stats?site=other-site&days=1&share=${sh.token}`, { method: "GET" }), env });
  assert.equal(res.status, 401);
  res = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=other-site&days=1", { method: "GET", headers: { "x-share-token": sh.token } }), env });
  assert.equal(res.status, 401);

  // 列表与状态
  r = await callAdmin({ action: "shares.list", site: "a-site" }, { token });
  assert.equal(r.status, 200);
  assert.equal(r.data.shares.length, 1);
  assert.equal(r.data.shares[0].token, sh.token);
  assert.equal(r.data.shares[0].expired, false);

  // 过期失效
  const rec = JSON.parse(db.store.get(`meta/share/${sh.token}.json`));
  rec.expiresAt = Date.now() - 1000;
  db.store.set(`meta/share/${sh.token}.json`, JSON.stringify(rec));
  res = await statsGet({ request: makeRequest(`https://chao.test/api/stats?site=a-site&days=1&share=${sh.token}`, { method: "GET" }), env });
  assert.equal(res.status, 401);
  const both = await res.json();
  assert.match(both.error, /分享链接无效或已过期/);
  r = await callAdmin({ action: "shares.list", site: "a-site" }, { token });
  assert.equal(r.data.shares[0].expired, true);

  // 越权撤销 / 正常撤销
  r = await callAdmin({ action: "shares.delete", site: "other-site", token: sh.token }, { token });
  assert.equal(r.status, 404);
  r = await callAdmin({ action: "shares.delete", site: "a-site", token: sh.token }, { token });
  assert.equal(r.status, 200);
  res = await statsGet({ request: makeRequest(`https://chao.test/api/stats?site=a-site&days=1&share=${sh.token}`, { method: "GET" }), env });
  assert.equal(res.status, 401);
  assert.equal(await db.get(`meta/share/${sh.token}.json`), null);

  // 删除站点会清掉分享令牌
  r = await callAdmin({ action: "shares.create", site: "other-site", days: 0 }, { token });
  assert.equal(r.status, 200);
  const tk2 = r.data.share.token;
  assert.equal(r.data.share.expiresAt, 0);
  assert.ok(db.store.has(`meta/share/${tk2}.json`));
  r = await callAdmin({ action: "sites.delete", id: "other-site", token });
  assert.equal(r.status, 200);
  assert.equal(r.data.removed.shares, 1);
  assert.equal(db.store.has(`meta/share/${tk2}.json`), false);

  // 清理 feature-site 供后续用例
  r = await callAdmin({ action: "sites.delete", id: "feature-site", token });
  assert.equal(r.status, 200);
});


test("数据保留、只读 API 跨域（CORS）与分享令牌备注/改期/最近使用", async () => {
  dropLiveCache();
  // 1) 站点配置：保留 30 天 + CORS 白名单
  let r = await callAdmin({
    action: "sites.create",
    id: "ret-site",
    name: "保留与跨域测试",
    domains: "ret.test",
    public: true,
    retention: 30,
    cors: "https://app.example.com\nhttp://localhost:3000\nftp://bad",
  }, { token });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.site.retention, 30);
  assert.deepEqual(r.data.site.cors, ["https://app.example.com", "http://localhost:3000"]);

  // 写入过期与未过期的数据，读取统计时触发清理
  const tz = "Asia/Shanghai";
  const today = dateKeyInTz(Date.now(), tz);
  const oldDate = shiftDate(today, -40);
  const recent = shiftDate(today, -1);
  const dump = {
    v: 1, site: "ret-site", date: recent, scope: "day", final: true,
    pv: 2, sessions: 1, bounces: 0, dur: 10, visitors: ["x"], visitorsOverflow: 0,
    hours: new Array(24).fill(0), pages: { "/": 2 }, entries: { "/": 1 }, exits: { "/": 1 },
    refs: { direct: 2 }, devices: { desktop: 2 }, browsers: { chrome: 2 }, os: { windows: 2 },
    countries: { CN: 2 }, events: {}, props: {}, campaigns: {},
  };
  await db.setJSON(`agg/ret-site/${oldDate}.json`, { ...dump, date: oldDate });
  await db.setJSON(`ev/ret-site/${oldDate}/10/a.json`, { t: Date.now(), k: "p", p: "/" });
  await db.setJSON(`hour/ret-site/${oldDate}/10.json`, { ...dump, date: oldDate, scope: "hour", hour: 10 });
  await db.setJSON(`agg/ret-site/${recent}.json`, dump);

  let res = await statsGet({
    request: makeRequest("https://chao.test/api/stats?site=ret-site&days=7&fresh=1", { method: "GET", headers: { origin: "https://app.example.com" } }),
    env,
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("access-control-allow-origin"), "https://app.example.com");
  assert.equal(res.headers.get("vary"), "Origin");
  let data = await res.json();
  assert.equal(data.site.retention, 30);
  assert.equal(data.site.cors.length, 2);
  assert.equal(await db.get(`agg/ret-site/${oldDate}.json`), null);
  assert.equal(await db.get(`ev/ret-site/${oldDate}/10/a.json`), null);
  assert.equal(await db.get(`hour/ret-site/${oldDate}/10.json`), null);
  assert.ok(await db.get(`agg/ret-site/${recent}.json`, { type: "json" }));

  // 不在白名单的 Origin 不带 CORS 头
  res = await statsGet({
    request: makeRequest("https://chao.test/api/stats?site=ret-site&days=1", { method: "GET", headers: { origin: "https://evil.test" } }),
    env,
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("access-control-allow-origin"), null);

  // OPTIONS 预检：允许的来源 204，其余 403
  let opt = await statsOptions({
    request: makeRequest("https://chao.test/api/stats?site=ret-site", {
      method: "OPTIONS",
      headers: { origin: "https://app.example.com", "access-control-request-method": "GET", "access-control-request-headers": "x-share-token" },
    }),
    env,
  });
  assert.equal(opt.status, 204);
  assert.equal(opt.headers.get("access-control-allow-origin"), "https://app.example.com");
  assert.match(opt.headers.get("access-control-allow-headers") || "", /X-Share-Token/i);
  assert.match(opt.headers.get("access-control-allow-methods") || "", /GET/);
  opt = await statsOptions({
    request: makeRequest("https://chao.test/api/stats?site=ret-site", { method: "OPTIONS", headers: { origin: "https://evil.test" } }),
    env,
  });
  assert.equal(opt.status, 403);
  assert.equal(opt.headers.get("access-control-allow-origin"), null);

  // 2) 分享令牌：备注、最近使用时间、改期
  r = await callAdmin({ action: "sites.create", id: "share-meta", name: "分享元数据测试", domains: "share-meta.test" }, { token });
  assert.equal(r.status, 200);
  await collect({ s: "share-meta", k: "p", p: "/home", z: "Asia/Shanghai" }, { origin: "https://share-meta.test", ip: "6.6.6.6" });

  r = await callAdmin({ action: "shares.create", site: "share-meta", days: 30, label: "给同事看数据" }, { token });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const tk = r.data.share.token;
  assert.equal(r.data.share.label, "给同事看数据");
  assert.equal(r.data.share.days, 30);
  assert.equal(r.data.share.lastUsedAt, 0);
  assert.ok(r.data.share.expiresAt > Date.now());

  res = await statsGet({
    request: makeRequest(`https://chao.test/api/stats?site=share-meta&days=1&fresh=1&share=${tk}`, { method: "GET", ip: "6.6.6.8" }),
    env,
  });
  assert.equal(res.status, 200);

  r = await callAdmin({ action: "shares.list", site: "share-meta" }, { token });
  assert.equal(r.status, 200);
  assert.equal(r.data.shares.length, 1);
  assert.equal(r.data.shares[0].label, "给同事看数据");
  assert.ok(r.data.shares[0].lastUsedAt > 0, "lastUsedAt should be recorded on first use");

  r = await callAdmin({ action: "shares.update", site: "share-meta", token: tk, days: 7 }, { token });
  assert.equal(r.status, 200);
  assert.equal(r.data.share.days, 7);
  assert.equal(r.data.share.label, "给同事看数据");
  const expectExp = Date.now() + 7 * 86400000;
  assert.ok(Math.abs(r.data.share.expiresAt - expectExp) < 60000);

  r = await callAdmin({ action: "shares.update", site: "ret-site", token: tk, days: 7 }, { token });
  assert.equal(r.status, 404);
  r = await callAdmin({ action: "shares.update", site: "share-meta", token: tk }, { token });
  assert.equal(r.status, 400);

  res = await statsGet({
    request: makeRequest(`https://chao.test/api/stats?site=share-meta&days=1&share=${tk}`, { method: "GET", ip: "6.6.6.9" }),
    env,
  });
  assert.equal(res.status, 200);

  // 清理
  await callAdmin({ action: "sites.delete", id: "share-meta", token });
  await callAdmin({ action: "sites.delete", id: "ret-site", token });
});

test("页面标题采集、漏斗配置与统计接口联动", async () => {
  dropLiveCache();
  let r = await callAdmin({
    action: "sites.create",
    id: "fn-api",
    name: "漏斗站",
    domains: "fnapi.test",
    funnel: "/landing\n/thanks\n注册成功",
  }, { token });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.site.funnel, ["/landing", "/thanks", "注册成功"]);

  await collect({ s: "fn-api", k: "p", p: "/landing", ti: "落地页标题", z: "Asia/Shanghai" }, { origin: "https://fnapi.test", ip: "8.8.4.1" });
  await new Promise((res) => setTimeout(res, 8));
  await collect({ s: "fn-api", k: "p", p: "/thanks", ti: "感谢页", z: "Asia/Shanghai" }, { origin: "https://fnapi.test", ip: "8.8.4.1" });
  await new Promise((res) => setTimeout(res, 8));
  // 事件不存标题
  await collect({ s: "fn-api", k: "e", e: "注册成功", p: "/thanks", ti: "不应被记录", z: "Asia/Shanghai" }, { origin: "https://fnapi.test", ip: "8.8.4.1" });
  const stored = evKeys().map((k) => JSON.parse(db.store.get(k)));
  assert.equal(stored.find((e) => e.k === "p" && e.p === "/landing").ti, "落地页标题");
  assert.equal(stored.find((e) => e.k === "e").ti, undefined);

  let res = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=fn-api&days=1&fresh=1", { method: "GET", token }), env });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.site.funnel.length, 3);
  assert.equal(data.range.titles["/landing"], "落地页标题");
  assert.equal(data.range.titles["/thanks"], "感谢页");
  assert.equal(data.range.funnel.entered, 1);
  assert.equal(data.range.funnel.completed, 1);
  assert.deepEqual(data.range.funnel.steps.map((x) => x.count), [1, 1, 1]);
  assert.equal(data.range.funnel.rate, 100);
  assert.equal(data.range.funnel.prevCompleted, 0);
  assert.deepEqual(data.range.journeys[0], [["/landing", "/thanks"], 1]);
  assert.equal(data.range.heat.length, 7);
  assert.equal(data.range.durHist.length, 5);
  assert.equal(data.range.depthHist.length, 5);

  // 清除漏斗后不再返回 funnel 字段，标题与路径仍保留
  r = await callAdmin({ action: "sites.update", id: "fn-api", funnel: "", token });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.site.funnel, []);
  res = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=fn-api&days=1&fresh=1", { method: "GET", token }), env });
  const data2 = await res.json();
  assert.equal("funnel" in data2.range, false);
  assert.equal(data2.range.titles["/landing"], "落地页标题");

  // 单步漏斗视为未设置
  r = await callAdmin({ action: "sites.update", id: "fn-api", funnel: "/only-one", token });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.site.funnel, []);

  r = await callAdmin({ action: "sites.delete", id: "fn-api", token });
  assert.equal(r.status, 200);
});

test("阅读与加载性能事件：g/v 字段清洗入库、不计入浏览，统计接口返回 read/perf/flows", async () => {
  dropLiveCache();
  let r = await callAdmin({ action: "sites.create", id: "rp-api", name: "阅读性能测试", domains: "rp.test", public: true }, { token });
  assert.equal(r.status, 200, JSON.stringify(r.data));

  await collect({ s: "rp-api", k: "p", p: "/a", ti: "A 页", z: "Asia/Shanghai" }, { origin: "https://rp.test", ip: "8.8.5.1" });
  await new Promise((res) => setTimeout(res, 6));
  // 阅读：sd/ed 越界会被截断；缺省按 0
  await collect({ s: "rp-api", k: "g", p: "/a", sd: 120, ed: -5, z: "Asia/Shanghai" }, { origin: "https://rp.test", ip: "8.8.5.1" });
  await collect({ s: "rp-api", k: "g", p: "/a", sd: 60, ed: 42, z: "Asia/Shanghai" }, { origin: "https://rp.test", ip: "8.8.5.1" });
  await new Promise((res) => setTimeout(res, 6));
  await collect({ s: "rp-api", k: "p", p: "/b", z: "Asia/Shanghai" }, { origin: "https://rp.test", ip: "8.8.5.1" });
  // 性能：正常值 + 缺 LCP 的一次；越界 ttfb 截断到 60 秒
  await collect({ s: "rp-api", k: "v", p: "/a", ttfb: 150, dcl: 700, load: 1900, lcp: 2100, cls: 0.04, z: "Asia/Shanghai" }, { origin: "https://rp.test", ip: "8.8.5.1" });
  await collect({ s: "rp-api", k: "v", p: "/a", ttfb: 999999, dcl: 500, load: 1500, lcp: 0, cls: 0.06, z: "Asia/Shanghai" }, { origin: "https://rp.test", ip: "8.8.5.1" });

  const raws = evKeys().map((k) => JSON.parse(db.store.get(k)));
  const gs = raws.filter((e) => e.k === "g");
  const vs = raws.filter((e) => e.k === "v");
  assert.equal(gs.length, 2);
  assert.deepEqual(gs.map((e) => [e.sd, e.ed]).sort((a, b) => a[1] - b[1]), [[100, 0], [60, 42]]);
  assert.equal(vs.length, 2);
  const vFull = vs.find((e) => e.lcp === 2100);
  const vNoLcp = vs.find((e) => e.lcp === 0);
  assert.ok(vFull && vNoLcp);
  assert.equal(vFull.ttfb, 150);
  assert.equal(vNoLcp.ttfb, 60000);
  assert.equal(vNoLcp.cls, 0.06);
  assert.equal("e" in gs[0], false);

  const res = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=rp-api&days=1&fresh=1", { method: "GET" }), env });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.range.pv, 2); // g/v 不计入浏览量
  assert.equal(data.range.sessions, 1);
  assert.equal(data.range.read.n, 2);
  assert.equal(data.range.read.avgDepth, 80);
  assert.equal(data.range.read.avgSec, 21);
  assert.deepEqual(data.range.read.sdHist, [0, 0, 1, 0, 1]);
  assert.deepEqual(data.range.read.edHist, [1, 0, 1, 0, 0]);
  assert.equal(data.range.perf.n, 2);
  assert.equal(data.range.perf.lcp, 2100);
  assert.equal(data.range.perf.ttfb, 30075); // (150 + 60000 截断值) / 2
  assert.equal(data.range.perf.dcl, 600);
  assert.equal(data.range.perf.load, 1700);
  assert.equal(data.range.perf.cls, 0.05);
  assert.deepEqual(data.range.perf.lcpHist, [0, 1, 0, 0, 0]);
  assert.deepEqual(data.range.perf.ttfbHist, [1, 0, 0, 0, 1]);
  assert.deepEqual(data.range.perf.clsHist, [1, 1, 0, 0]);
  assert.deepEqual(data.range.flows, [["/a", "/b", 1]]);
  assert.equal(data.range.retention, null);

  r = await callAdmin({ action: "sites.delete", id: "rp-api", token });
  assert.equal(r.status, 200);
});

test("公开数据徽标：SVG 输出、公开站点直读、私有站点需分享令牌", async () => {
  dropLiveCache();
  let r = await callAdmin({ action: "sites.create", id: "badge-site", name: "徽标测试", domains: "badge.test", public: true }, { token });
  assert.equal(r.status, 200);
  await collect({ s: "badge-site", k: "p", p: "/", z: "Asia/Shanghai" }, { origin: "https://badge.test", ip: "8.8.6.1" });
  await new Promise((res) => setTimeout(res, 8));
  await collect({ s: "badge-site", k: "p", p: "/", z: "Asia/Shanghai" }, { origin: "https://badge.test", ip: "8.8.6.2" });

  let res = await badgeGet({ request: makeRequest("https://chao.test/api/badge?site=badge-site&days=1&metric=uv", { method: "GET" }), env });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") || "", /image\/svg\+xml/);
  assert.match(res.headers.get("cache-control") || "", /max-age=60/);
  let svg = await res.text();
  assert.match(svg, /^<svg /);
  assert.ok(svg.includes("观潮 · 今日访客"));
  assert.ok(svg.includes(">2<"));
  assert.equal(svg.includes("<script"), false);

  // 非法参数与不存在站点
  res = await badgeGet({ request: makeRequest("https://chao.test/api/badge?site=x", { method: "GET" }), env });
  assert.equal(res.status, 400);
  res = await badgeGet({ request: makeRequest("https://chao.test/api/badge?site=missing", { method: "GET" }), env });
  assert.equal(res.status, 404);

  // 私有站点：无令牌 401，带有效分享令牌 200，过期后 401
  res = await badgeGet({ request: makeRequest("https://chao.test/api/badge?site=a-site&days=7", { method: "GET" }), env });
  assert.equal(res.status, 401);
  r = await callAdmin({ action: "shares.create", site: "a-site", days: 7 }, { token });
  assert.equal(r.status, 200);
  const tk = r.data.share.token;
  res = await badgeGet({ request: makeRequest(`https://chao.test/api/badge?site=a-site&days=7&metric=pv&share=${tk}`, { method: "GET" }), env });
  assert.equal(res.status, 200);
  svg = await res.text();
  assert.ok(svg.includes("观潮 · 近 7 天浏览"));
  const rec = JSON.parse(db.store.get(`meta/share/${tk}.json`));
  rec.expiresAt = Date.now() - 1000;
  db.store.set(`meta/share/${tk}.json`, JSON.stringify(rec));
  res = await badgeGet({ request: makeRequest(`https://chao.test/api/badge?site=a-site&days=7&share=${tk}`, { method: "GET" }), env });
  assert.equal(res.status, 401);

  await callAdmin({ action: "sites.delete", id: "badge-site", token });
});

test("采集语言与屏幕宽度、站点事件标注与统计接口联动", async () => {
  const today = dateKeyInTz(Date.now(), "Asia/Shanghai");
  let r = await callAdmin({ action: "sites.create", id: "lang-site", name: "语言屏幕", domains: "lang.test", notes: `${today} = 上线新版\nbad line` }, { token });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.site.notes, [{ d: today, t: "上线新版" }]);
  assert.equal(r.data.site.webhookOn, false);

  await collect({ s: "lang-site", k: "p", p: "/a", ti: "A 页", lg: "zh_CN", sw: 1600, z: "Asia/Shanghai" }, { origin: "https://lang.test" });
  await collect({ s: "lang-site", k: "p", p: "/a", ti: "A 页", lg: "en-US", sw: 390, z: "Asia/Shanghai" }, { origin: "https://lang.test" });
  await collect({ s: "lang-site", k: "p", p: "/b", lg: "bad lang!", sw: 0, z: "Asia/Shanghai" }, { origin: "https://lang.test" });
  const keys = evKeys().filter((k) => k.startsWith("ev/lang-site/"));
  assert.equal(keys.length, 3);
  const evs = await Promise.all(keys.map((k) => db.get(k, { type: "json" })));
  const aEvs = evs.filter((e) => e.p === "/a");
  assert.equal(aEvs.length, 2);
  const zhEv = aEvs.find((e) => e.lg === "zh-cn");
  const enEv = aEvs.find((e) => e.lg === "en-us");
  assert.ok(zhEv && enEv);
  assert.equal(zhEv.sb, "xl");
  assert.equal(enEv.sb, "xs");
  const bEv = evs.find((e) => e.p === "/b");
  assert.equal("lg" in bEv, false);
  assert.equal("sb" in bEv, false);

  const res = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=lang-site&days=1&fresh=1", { method: "GET", token }), env });
  const data = await res.json();
  assert.equal(res.status, 200);
  assert.deepEqual(Object.fromEntries(data.range.languages), { "zh-cn": 1, "en-us": 1 });
  assert.deepEqual(Object.fromEntries(data.range.screens), { xs: 1, xl: 1 });
  assert.deepEqual(data.notes, [{ d: today, t: "上线新版" }]);

  // 自定义区间参数：单日历史区间可读，非法区间回退近 N 天
  const dayRes = await statsGet({ request: makeRequest(`https://chao.test/api/stats?site=lang-site&from=${today}&to=${today}&fresh=1`, { method: "GET", token }), env });
  const dayData = await dayRes.json();
  assert.equal(dayData.days, 1);
  assert.equal(dayData.from, today);
  assert.equal(dayData.to, today);
  assert.equal(dayData.range.pv, 3);
  const badRes = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=lang-site&days=7&from=2026-12-31&to=2026-12-01", { method: "GET", token }), env });
  const badData = await badRes.json();
  assert.equal(badData.days, 7);

  await callAdmin({ action: "sites.delete", id: "lang-site", token });
});

test("Webhook 测试推送：企业微信 / 飞书 / 钉钉 / 通用 JSON 与错误处理", async () => {
  const realFetch = globalThis.fetch;
  const calls = [];
  let failMode = false;
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(init.body) });
    if (failMode) return new Response(JSON.stringify({ errcode: 93000, errmsg: "invalid webhook url" }), { status: 200, headers: { "content-type": "application/json" } });
    return new Response(JSON.stringify({ errcode: 0, errmsg: "ok" }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    // 非 https / 内网地址被拒绝
    let t = await callAdmin({ action: "hook.test", site: "a-site", url: "http://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=x", type: "auto" }, { token });
    assert.equal(t.status, 400);
    t = await callAdmin({ action: "hook.test", site: "a-site", url: "https://127.0.0.1/hook", type: "auto" }, { token });
    assert.equal(t.status, 400);

    t = await callAdmin({ action: "hook.test", site: "a-site", name: "站点甲", url: "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abc", type: "auto" }, { token });
    assert.equal(t.status, 200, JSON.stringify(t.data));
    assert.equal(t.data.type, "wecom");
    assert.equal(calls[0].body.msgtype, "markdown");
    assert.ok(calls[0].body.markdown.content.includes("测试推送"));

    t = await callAdmin({ action: "hook.test", site: "a-site", url: "https://open.feishu.cn/open-apis/bot/v2/hook/xxx", type: "auto" }, { token });
    assert.equal(t.data.type, "feishu");
    assert.equal(calls[1].body.msg_type, "text");
    assert.ok(calls[1].body.content.text.includes("测试推送"));

    t = await callAdmin({ action: "hook.test", site: "a-site", url: "https://oapi.dingtalk.com/robot/send?access_token=x", type: "auto" }, { token });
    assert.equal(t.data.type, "dingtalk");
    assert.equal(calls[2].body.msgtype, "markdown");
    assert.ok(calls[2].body.markdown.title.includes("测试推送"));

    t = await callAdmin({ action: "hook.test", site: "a-site", url: "https://hooks.example.test/notify", type: "json" }, { token });
    assert.equal(t.data.type, "json");
    assert.equal(calls[3].body.source, "guanchao");
    assert.equal(calls[3].body.event, "test");
    assert.equal(calls[3].body.site.id, "a-site");

    failMode = true;
    t = await callAdmin({ action: "hook.test", site: "a-site", url: "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=bad", type: "auto" }, { token });
    assert.equal(t.status, 502);
    assert.match(t.data.error, /93000/);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("异常提醒：读取看板时触发 Webhook 推送并当天去重，公开接口不泄露地址", async () => {
  const today = dateKeyInTz(Date.now(), "Asia/Shanghai");
  const mkAgg = (date, pv) => ({
    v: 1, site: "alert-site", date, scope: "day", final: true, pv, sessions: pv, bounces: 0, dur: 0,
    visitors: ["u" + date], visitorsOverflow: 0, hours: new Array(24).fill(0), pages: { "/": pv },
    entries: {}, exits: {}, refs: {}, devices: {}, browsers: {}, os: {}, countries: {}, events: {}, props: {}, campaigns: {},
    langs: {}, screens: {}, titles: {}, durHist: [pv, 0, 0, 0, 0], depthHist: [pv, 0, 0, 0, 0],
    jpages: [], jevents: [], journeys: [], journeySkipped: 0, pread: {}, pperf: {},
  });
  for (let i = 2; i <= 6; i++) await db.setJSON(`agg/alert-site/${shiftDate(today, -i)}.json`, mkAgg(shiftDate(today, -i), 5));
  await db.setJSON(`agg/alert-site/${shiftDate(today, -1)}.json`, mkAgg(shiftDate(today, -1), 0));
  let r = await callAdmin({
    action: "sites.create",
    id: "alert-site",
    name: "提醒触发",
    domains: "alert.test",
    webhookUrl: "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=alert-key",
    webhookType: "auto",
  }, { token });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.site.webhookOn, true);
  assert.equal(JSON.stringify(r.data.site).includes("alert-key"), false);

  // 管理列表返回 Webhook 配置（供编辑表单使用）
  r = await callAdmin({ action: "sites.list" }, { token });
  const listed = r.data.sites.find((s) => s.id === "alert-site");
  assert.equal(listed.webhook.url.includes("key=alert-key"), true);
  assert.equal(listed.webhook.type, "auto");

  const realFetch = globalThis.fetch;
  const sent = [];
  globalThis.fetch = async (url, init) => {
    sent.push({ url: String(url), body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ errcode: 0, errmsg: "ok" }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    dropLiveCache();
    let res = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=alert-site&days=7&fresh=1", { method: "GET", token }), env });
    let data = await res.json();
    assert.equal(res.status, 200);
    assert.equal(data.ok, true);
    assert.equal(sent.length, 1, JSON.stringify(sent));
    assert.equal(sent[0].url.includes("key=alert-key"), true);
    assert.equal(sent[0].body.msgtype, "markdown");
    assert.ok(sent[0].body.markdown.content.includes("没有访问记录"));
    assert.equal(JSON.stringify(data.site).includes("alert-key"), false);
    assert.equal(data.site.webhookOn, true);

    const notifyRec = await db.get("meta/notify/alert-site.json", { type: "json" });
    assert.equal(notifyRec.day, today);
    assert.ok(notifyRec.sent.some((x) => x.includes("没有访问记录")));

    // 同一实例 15 分钟内不重复推送
    res = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=alert-site&days=7&fresh=1", { method: "GET", token }), env });
    await res.json();
    assert.equal(sent.length, 1);

    // 清掉当天已推送记录后（模拟第二天），同样的提醒才会再推
    await db.delete("meta/notify/alert-site.json");
    res = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=alert-site&days=7&fresh=1", { method: "GET", token }), env });
    await res.json();
    assert.equal(sent.length, 1); // 仍受实例 15 分钟节流限制
  } finally {
    globalThis.fetch = realFetch;
  }
  await callAdmin({ action: "sites.delete", id: "alert-site", token });
});

test("多转化目标、渠道归类与转化来源归因接口联动", async () => {
  let r = await callAdmin({
    action: "sites.create",
    id: "goal-api",
    name: "目标接口",
    domains: "goal-api.test",
    goals: "复制代码\n/thanks\n/a\n/b\n/c\n/d",
    funnel: ["/", "/thanks", "注册"],
  }, { token });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.site.goals, ["复制代码", "/thanks", "/a", "/b", "/c"]);
  assert.equal(r.data.site.goal, "复制代码");

  // 旧字段 goal 仍兼容，写入时同步成单目标
  r = await callAdmin({ action: "sites.update", id: "goal-api", goal: "/signup" }, { token });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.site.goals, ["/signup"]);
  assert.equal(r.data.site.goal, "/signup");
  r = await callAdmin({ action: "sites.update", id: "goal-api", goals: ["注册", "/thanks"], funnel: ["/", "/thanks", "注册"] }, { token });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.site.goals, ["注册", "/thanks"]);

  await collect({ s: "goal-api", k: "p", p: "/", r: "https://www.baidu.com/s?wd=x", z: "Asia/Shanghai" }, { origin: "https://goal-api.test", ip: "7.7.1.1" });
  await new Promise((res) => setTimeout(res, 6));
  await collect({ s: "goal-api", k: "p", p: "/thanks", z: "Asia/Shanghai" }, { origin: "https://goal-api.test", ip: "7.7.1.1" });
  await new Promise((res) => setTimeout(res, 6));
  await collect({ s: "goal-api", k: "e", e: "注册", p: "/thanks", z: "Asia/Shanghai" }, { origin: "https://goal-api.test", ip: "7.7.1.1" });
  await new Promise((res) => setTimeout(res, 6));
  await collect({ s: "goal-api", k: "p", p: "/", r: "https://www.zhihu.com/question/1", z: "Asia/Shanghai" }, { origin: "https://goal-api.test", ip: "7.7.1.2" });

  const res = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=goal-api&days=1&fresh=1", { method: "GET", token }), env });
  const data = await res.json();
  assert.equal(res.status, 200);
  assert.equal(data.range.goals.length, 2);
  assert.equal(data.range.goals[0].name, "注册");
  assert.equal(data.range.goals[0].conversions, 1);
  assert.equal(data.range.goals[0].prevConversions, 0);
  assert.deepEqual(data.range.goals[0].sources, [["baidu.com", 1]]);
  assert.equal(data.range.goals[1].name, "/thanks");
  assert.equal(data.range.goals[1].conversions, 1);
  assert.deepEqual(data.range.goals[1].sources, [["baidu.com", 1]]);
  assert.equal(data.range.funnel.completed, 1);
  assert.deepEqual(data.range.funnel.sources, [["baidu.com", 1]]);
  const ch = Object.fromEntries(data.range.channels);
  assert.equal(ch.search, 1); // 百度
  assert.equal(ch.social, 1); // 知乎
  assert.equal(data.range.channels.length, 2);
  const today = dateKeyInTz(Date.now(), "Asia/Shanghai");
  assert.equal(data.prevSeries.length, 1);
  assert.equal(data.prevSeries[0].d, shiftDate(today, -1));
  assert.equal(data.realtime.minutes.length, 30);
  assert.ok(data.realtime.pages.some(([p, n]) => p === "/" && n === 2));

  await callAdmin({ action: "sites.delete", id: "goal-api", token });
});

test("采集脚本错误、页面表现、目标每日序列与趋势字段", async () => {
  let r = await callAdmin({ action: "sites.create", id: "err-api", name: "错误测试", domains: "err.test", public: true, goals: "注册\n/a" }, { token });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const O = { origin: "https://err.test" };
  // 同一访客：/a → /b（间隔 8 秒）+ 注册事件；另一访客单页 /b
  await collect({ s: "err-api", k: "p", p: "/a", z: "Asia/Shanghai" }, { ...O, ip: "7.8.1.1" });
  await new Promise((res) => setTimeout(res, 6));
  await collect({ s: "err-api", k: "p", p: "/b", z: "Asia/Shanghai" }, { ...O, ip: "7.8.1.1" });
  await new Promise((res) => setTimeout(res, 6));
  await collect({ s: "err-api", k: "e", e: "注册", p: "/b", z: "Asia/Shanghai" }, { ...O, ip: "7.8.1.1" });
  await collect({ s: "err-api", k: "p", p: "/b", z: "Asia/Shanghai" }, { ...O, ip: "7.8.1.2" });

  // 脚本错误：两条相同信息合并；空信息直接丢弃，不落库
  const before = evKeys().filter((k) => k.startsWith("ev/err-api/")).length;
  assert.equal((await collect({ s: "err-api", k: "x", p: "/b", m: "TypeError:  boom\n at x", z: "Asia/Shanghai" }, { ...O, ip: "7.8.1.1" })).status, 204);
  assert.equal((await collect({ s: "err-api", k: "x", p: "/b", m: "TypeError: boom at x", z: "Asia/Shanghai" }, { ...O, ip: "7.8.1.3" })).status, 204);
  assert.equal((await collect({ s: "err-api", k: "x", p: "/b", m: "   ", z: "Asia/Shanghai" }, { ...O, ip: "7.8.1.4" })).status, 204);
  const after = evKeys().filter((k) => k.startsWith("ev/err-api/"));
  assert.equal(after.length - before, 2);
  const xEv = (await Promise.all(after.map((k) => db.get(k, { type: "json" })))).find((e) => e && e.k === "x");
  assert.equal(xEv.m, "TypeError: boom at x");
  assert.equal("e" in xEv, false);
  assert.equal("ti" in xEv, false);

  const res = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=err-api&days=1&fresh=1", { method: "GET", token }), env });
  const data = await res.json();
  assert.equal(res.status, 200, JSON.stringify(data));
  // 页面表现：[页面, 浏览, 访问次数, 跳出次数, 平均停留秒]
  const byPage = Object.fromEntries(data.range.pageStats.map(([p, ...rest]) => [p, rest]));
  assert.equal(byPage["/a"][0], 1);
  assert.equal(byPage["/a"][1], 1);
  assert.equal(byPage["/a"][2], 0);
  assert.ok(byPage["/a"][3] >= 0);
  assert.equal(byPage["/b"][0], 2);
  assert.equal(byPage["/b"][1], 2); // 两页会话 + 单页会话各 1 次
  assert.equal(byPage["/b"][2], 1); // 单页会话 /b 计为跳出
  // 错误统计：两条相同信息合并为 1 个错误、2 次；错误事件不计入浏览
  assert.deepEqual(data.range.errors, [["TypeError: boom at x", 2]]);
  assert.deepEqual(data.range.errorPages, [["/b", 2]]);
  assert.equal(data.range.pv, 3);
  // 目标每日序列（今天 1 天）
  assert.deepEqual(data.range.goals[0].series, [1]);
  assert.deepEqual(data.range.goals[1].series, [1]);
  assert.equal(data.range.goals[0].conversions, 1);
  // 趋势序列与上期序列包含 sessions / bounces / dur
  assert.equal(data.series[0].sessions, 2);
  assert.equal(data.series[0].bounces, 1);
  assert.equal(typeof data.series[0].dur, "number");
  assert.equal(typeof data.prevSeries[0].bounces, "number");
  assert.equal(typeof data.prevSeries[0].dur, "number");
  await callAdmin({ action: "sites.delete", id: "err-api", token });
});

test("清空站点统计数据：保留站点配置与分享令牌，只删明细 / 小时缓存 / 日聚合", async () => {
  let r = await callAdmin({ action: "sites.create", id: "clear-api", name: "清空测试", domains: "clear.test", public: false }, { token });
  assert.equal(r.status, 200);
  await collect({ s: "clear-api", k: "p", p: "/", z: "Asia/Shanghai" }, { origin: "https://clear.test", ip: "7.9.1.1" });
  r = await callAdmin({ action: "shares.create", site: "clear-api", days: 7, label: "保留" }, { token });
  assert.equal(r.status, 200);
  const shareToken = r.data.share.token;

  let res = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=clear-api&days=1&fresh=1", { method: "GET", token }), env });
  let data = await res.json();
  assert.equal(data.range.pv, 1);

  // 不存在的站点与非法编号
  r = await callAdmin({ action: "sites.clear", id: "no-such-site", token });
  assert.equal(r.status, 404);
  r = await callAdmin({ action: "sites.clear", id: "Bad_ID", token });
  assert.equal(r.status, 400);

  r = await callAdmin({ action: "sites.clear", id: "clear-api", token });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.ok, true);
  assert.ok(r.data.removed.events >= 1);
  assert.equal(evKeys().filter((k) => k.startsWith("ev/clear-api/")).length, 0);

  // 站点还在、配置还在、分享令牌还在，但统计数据清零
  res = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=clear-api&days=1&fresh=1", { method: "GET", token }), env });
  data = await res.json();
  assert.equal(res.status, 200);
  assert.equal(data.range.pv, 0);
  assert.equal(data.range.pageStats.length, 0);
  r = await callAdmin({ action: "sites.list", token });
  const site = r.data.sites.find((s) => s.id === "clear-api");
  assert.ok(site);
  assert.equal(site.name, "清空测试");
  r = await callAdmin({ action: "shares.list", site: "clear-api", token });
  assert.equal(r.data.shares.length, 1);
  assert.equal(r.data.shares[0].token, shareToken);
  // 分享令牌仍然可读（pv 0）
  res = await statsGet({ request: makeRequest(`https://chao.test/api/stats?site=clear-api&days=1&share=${shareToken}`, { method: "GET" }), env });
  data = await res.json();
  assert.equal(res.status, 200);
  assert.equal(data.range.pv, 0);

  await callAdmin({ action: "sites.delete", id: "clear-api", token });
});

test("统计接口返回新老访客逐日、事件 / 页面分析明细、漏斗每日完成与推广明细", async () => {
  let r = await callAdmin({ action: "sites.create", id: "detail-api", name: "明细接口", domains: "detail.test", public: true, goals: "注册", funnel: ["/a", "/b", "注册"] }, { token });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const O = { origin: "https://detail.test" };
  await collect({ s: "detail-api", k: "p", p: "/a?utm_source=wechat&utm_medium=social&utm_campaign=年终", r: "https://www.baidu.com/s?wd=1", z: "Asia/Shanghai" }, { ...O, ip: "7.6.1.1" });
  await new Promise((res) => setTimeout(res, 6));
  await collect({ s: "detail-api", k: "p", p: "/b", z: "Asia/Shanghai" }, { ...O, ip: "7.6.1.1" });
  await new Promise((res) => setTimeout(res, 6));
  await collect({ s: "detail-api", k: "e", e: "注册", p: "/b", a: { plan: "pro" }, z: "Asia/Shanghai" }, { ...O, ip: "7.6.1.1" });
  await collect({ s: "detail-api", k: "p", p: "/b", z: "Asia/Shanghai" }, { ...O, ip: "7.6.1.2" });

  const res = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=detail-api&days=1&fresh=1", { method: "GET", token }), env });
  const data = await res.json();
  assert.equal(res.status, 200, JSON.stringify(data));
  // 推广明细：来源 / 媒介 / 活动 / 浏览
  assert.deepEqual(data.range.utms, [["wechat", "social", "年终", 1, "/a"]]);
  // 事件明细：每日次数、上期、属性
  assert.equal(data.range.eventDetail.length, 1);
  assert.equal(data.range.eventDetail[0].name, "注册");
  assert.equal(data.range.eventDetail[0].total, 1);
  assert.equal(data.range.eventDetail[0].prevTotal, 0);
  assert.deepEqual(data.range.eventDetail[0].series, [1]);
  assert.deepEqual(data.range.eventDetail[0].props, [["plan=pro", 1]]);
  // 页面明细
  const pages = Object.fromEntries(data.range.pageDetail.map((x) => [x.page, x]));
  assert.equal(pages["/a"].pv, 1);
  assert.equal(pages["/a"].entries, 1);
  assert.equal(pages["/b"].pv, 2);
  assert.equal(pages["/b"].sessions, 2);
  assert.equal(pages["/b"].bounces, 1);
  assert.deepEqual(pages["/b"].series, [2]);
  // 漏斗每日完成 + 逐日新老访客
  assert.deepEqual(data.range.funnel.series, [1]);
  assert.equal(data.range.funnel.completed, 1);
  assert.equal(data.series.length, 1);
  assert.equal(data.series[0].newUv, 2);
  assert.equal(data.series[0].returningUv, 0);
  await callAdmin({ action: "sites.delete", id: "detail-api" }, { token });
});

test("采集体验信号与 AI 来源：字段清洗与统计接口联动", async () => {
  let r = await callAdmin({ action: "sites.create", id: "ai-api", name: "AI 来源", domains: "ai.test", public: true }, { token });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const O = { origin: "https://ai.test" };
  // AI 来源：ChatGPT 带来的浏览落入 /a（带 utm），同一访客 6ms 后到 /b；另一位访客从豆包进入 /b
  await collect({ s: "ai-api", k: "p", p: "/a?utm_source=wechat&utm_medium=social&utm_campaign=launch", r: "https://chatgpt.com/c/xyz", z: "Asia/Shanghai" }, { ...O, ip: "7.9.1.1" });
  await new Promise((res) => setTimeout(res, 6));
  await collect({ s: "ai-api", k: "p", p: "/b", z: "Asia/Shanghai" }, { ...O, ip: "7.9.1.1" });
  await new Promise((res) => setTimeout(res, 6));
  await collect({ s: "ai-api", k: "p", p: "/b", r: "https://www.doubao.com/chat", z: "Asia/Shanghai" }, { ...O, ip: "7.9.1.2" });
  // 体验信号：合法连续点击入库；缺元素描述或类型不符的丢弃
  let res = await collect({ s: "ai-api", k: "f", ft: "rage", el: "按钮 复制代码", p: "/b", z: "Asia/Shanghai" }, { ...O, ip: "7.9.1.3" });
  assert.equal(res.status, 204);
  res = await collect({ s: "ai-api", k: "f", ft: "rage", el: "按钮 复制代码", p: "/b", z: "Asia/Shanghai" }, { ...O, ip: "7.9.1.4" });
  assert.equal(res.status, 204);
  await collect({ s: "ai-api", k: "f", ft: "rage", el: "  ", p: "/b", z: "Asia/Shanghai" }, { ...O, ip: "7.9.1.5" });
  await collect({ s: "ai-api", k: "f", ft: "other", el: "按钮 X", p: "/b", z: "Asia/Shanghai" }, { ...O, ip: "7.9.1.6" });

  const raw = evKeys().filter((k) => k.startsWith("ev/ai-api/")).map((k) => JSON.parse(db.store.get(k)));
  const fr = raw.filter((e) => e.k === "f");
  assert.equal(fr.length, 2);
  assert.equal(fr[0].f, "rage");
  assert.equal(fr[0].el, "按钮 复制代码");
  assert.equal(fr[0].r, "");
  const aiRaw = raw.find((e) => e.k === "p" && e.p === "/a");
  assert.equal(aiRaw.r, "chatgpt.com");
  assert.equal(aiRaw.u, "wechat / social / launch");

  const stRes = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=ai-api&days=1&fresh=1", { method: "GET", token }), env });
  const data = await stRes.json();
  assert.equal(stRes.status, 200, JSON.stringify(data));
  assert.equal(data.range.pv, 3);
  assert.equal(data.range.sessions, 2);
  assert.equal(data.range.ai.pv, 2);
  assert.deepEqual(data.range.ai.sources, [["chatgpt.com", 1], ["doubao.com", 1]]);
  assert.deepEqual(data.range.ai.pages, [["/a", 1], ["/b", 1]]);
  // 带 utm_medium=social 的会话归社交渠道，豆包会话归 AI 助手
  assert.deepEqual(data.range.channels, [["ai", 1], ["social", 1]]);
  assert.deepEqual(data.range.utms, [["wechat", "social", "launch", 1, "/a"]]);
  assert.deepEqual(data.range.frust, { rage: 2, els: [["按钮 复制代码", 2]], pages: [["/b", 2]] });
  // 普通访客的陌生来源不会被误判为 AI
  await collect({ s: "ai-api", k: "p", p: "/c", r: "https://example.org/page", z: "Asia/Shanghai" }, { ...O, ip: "7.9.1.7" });
  const stRes2 = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=ai-api&days=1&fresh=1", { method: "GET", token }), env });
  const data2 = await stRes2.json();
  assert.equal(data2.range.ai.pv, 2);
  const chans = Object.fromEntries(data2.range.channels);
  assert.equal(chans.referral, 1);
  await callAdmin({ action: "sites.delete", id: "ai-api" }, { token });
});

test("采集站内搜索词与分群明细接口联动", async () => {
  let r = await callAdmin({ action: "sites.create", id: "search-api", name: "搜索接口", domains: "search.test", public: true }, { token });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const O = { origin: "https://search.test" };
  await collect({ s: "search-api", k: "p", p: "/search?q=天气 组件", r: "https://chatgpt.com/", z: "Asia/Shanghai" }, { ...O, ip: "7.8.1.1" });
  await new Promise((res) => setTimeout(res, 8));
  await collect({ s: "search-api", k: "p", p: "/", z: "Asia/Shanghai" }, { ...O, ip: "7.8.1.1" });
  await new Promise((res) => setTimeout(res, 8));
  await collect({ s: "search-api", k: "e", e: "注册", p: "/", a: { plan: "pro" }, z: "Asia/Shanghai" }, { ...O, ip: "7.8.1.1" });
  await new Promise((res) => setTimeout(res, 8));
  await collect({ s: "search-api", k: "p", p: "/search?q=a", z: "Asia/Shanghai" }, { ...O, ip: "7.8.1.2" });
  await new Promise((res) => setTimeout(res, 8));
  await collect({ s: "search-api", k: "p", p: "/", r: "https://www.baidu.com/s?wd=x", z: "Asia/Shanghai" }, { ...O, ip: "7.8.1.3" });

  const raw = evKeys().filter((k) => k.startsWith("ev/search-api/")).map((k) => JSON.parse(db.store.get(k)));
  const searchRaw = raw.find((e) => e.k === "p" && (e.p || "").startsWith("/search?q=%E5%A4%A9"));
  assert.ok(searchRaw, JSON.stringify(raw.map((e) => e.p)));
  assert.equal(searchRaw.q, "天气 组件");
  const shortRaw = raw.find((e) => e.k === "p" && (e.p || "").startsWith("/search?q=a"));
  assert.equal(shortRaw.q, undefined);

  const stRes = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=search-api&days=1&fresh=1", { method: "GET", token }), env });
  const data = await stRes.json();
  assert.equal(stRes.status, 200, JSON.stringify(data));
  assert.equal(data.range.pv, 4);
  assert.deepEqual(data.range.search, { n: 1, terms: [["天气 组件", 1]] });
  const searchPage = data.range.pages.map(([p]) => p).find((p) => p.startsWith("/search?q="));
  assert.ok(searchPage, JSON.stringify(data.range.pages));
  const pd = Object.fromEntries(data.range.pageDetail.map((x) => [x.page, x]));
  assert.deepEqual(pd["/"].channels, [["ai", 1], ["search", 1]]);
  assert.deepEqual(pd["/"].devices, [["desktop", 2]]);
  assert.deepEqual(pd[searchPage].channels, [["ai", 1]]);
  assert.deepEqual(pd[searchPage].devices, [["desktop", 1]]);
  const chDetail = Object.fromEntries(data.range.segments.detail.channels.map(([k, pages, evs]) => [k, { pages, evs }]));
  assert.deepEqual(chDetail.ai.pages, [["/", 1], [searchPage, 1]]);
  assert.deepEqual(chDetail.ai.evs, [["注册", 1]]);
  assert.deepEqual(chDetail.search.pages, [["/", 1]]);
  await callAdmin({ action: "sites.delete", id: "search-api" }, { token });
});

test("最近会话接口：鉴权、会话分组与分享令牌", async () => {
  let r = await callAdmin({ action: "sites.create", id: "sess-api", name: "会话接口", domains: "sess.test", public: false }, { token });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const O = { origin: "https://sess.test" };
  await collect({ s: "sess-api", k: "p", p: "/a", z: "Asia/Shanghai" }, { ...O, ip: "7.5.1.1" });
  await new Promise((res) => setTimeout(res, 6));
  await collect({ s: "sess-api", k: "p", p: "/b", z: "Asia/Shanghai" }, { ...O, ip: "7.5.1.1" });
  await collect({ s: "sess-api", k: "p", p: "/b", z: "Asia/Shanghai" }, { ...O, ip: "7.5.1.2" });

  // 未登录 401；登录后返回 2 个会话（多页会话 + 单页会话）
  let res = await sessionsGet({ request: makeRequest("https://chao.test/api/sessions?site=sess-api", { method: "GET" }), env });
  assert.equal(res.status, 401);
  res = await sessionsGet({ request: makeRequest("https://chao.test/api/sessions?site=sess-api&fresh=1", { method: "GET", token }), env });
  let data = await res.json();
  assert.equal(res.status, 200, JSON.stringify(data));
  assert.equal(data.sessions.length, 2);
  assert.ok(data.today);
  const multi = data.sessions.find((x) => x.n === 2);
  assert.ok(multi, JSON.stringify(data.sessions));
  assert.equal(multi.e, "/a");
  assert.equal(multi.x, "/b");
  assert.deepEqual(multi.pages, ["/a", "/b"]);
  assert.equal("v" in multi, false);

  // 分享令牌可读；公开站点免登录
  r = await callAdmin({ action: "shares.create", site: "sess-api", days: 7 }, { token });
  const share = r.data.share.token;
  res = await sessionsGet({ request: makeRequest(`https://chao.test/api/sessions?site=sess-api&share=${share}`, { method: "GET" }), env });
  data = await res.json();
  assert.equal(res.status, 200);
  assert.equal(data.sessions.length, 2);
  await callAdmin({ action: "sites.update", id: "sess-api", public: true }, { token });
  res = await sessionsGet({ request: makeRequest("https://chao.test/api/sessions?site=sess-api", { method: "GET" }), env });
  assert.equal(res.status, 200);
  res = await sessionsGet({ request: makeRequest("https://chao.test/api/sessions?site=Bad_ID", { method: "GET" }), env });
  assert.equal(res.status, 400);
  res = await sessionsGet({ request: makeRequest("https://chao.test/api/sessions?site=no-such-site", { method: "GET" }), env });
  assert.equal(res.status, 404);
  await callAdmin({ action: "sites.delete", id: "sess-api" }, { token });
});

test("两步验证（TOTP）：开启、登录校验与关闭", async () => {
  let r = await callAuth({ action: "status" });
  assert.equal(r.data.totp, false);
  r = await callAuth({ action: "totp-setup" });
  assert.equal(r.status, 401);
  r = await callAuth({ action: "totp-setup", token });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.match(r.data.secret, /^[A-Z2-7]+$/);
  assert.ok(r.data.uri.startsWith("otpauth:" + "//" + "totp/"));
  const secret = r.data.secret;

  const code = totpCode(secret, Math.floor(Date.now() / 30000));
  r = await callAuth({ action: "totp-enable", token, totpCode: "000000" });
  assert.equal(r.status, 400);
  r = await callAuth({ action: "totp-enable", token, totpCode: code });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  r = await callAuth({ action: "status" });
  assert.equal(r.data.totp, true);
  r = await callAuth({ action: "totp-setup", token });
  assert.equal(r.status, 409);

  // 登录：不带动态码 / 错误动态码都失败，带正确动态码成功
  let c = await freshCaptcha();
  r = await callAuth({ action: "login", username: "admin", password: "NewPass-2026", captchaId: c.id, captchaAnswer: c.answer });
  assert.equal(r.status, 401);
  assert.match(r.data.error, /动态验证码/);
  c = await freshCaptcha();
  r = await callAuth({ action: "login", username: "admin", password: "NewPass-2026", captchaId: c.id, captchaAnswer: c.answer, totpCode: "111111" });
  assert.equal(r.status, 401);
  c = await freshCaptcha();
  const code2 = totpCode(secret, Math.floor(Date.now() / 30000));
  r = await callAuth({ action: "login", username: "admin", password: "NewPass-2026", captchaId: c.id, captchaAnswer: c.answer, totpCode: code2 });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(r.data.token);
  // 已有会话不受影响
  r = await callAdmin({ action: "sites.list", token });
  assert.equal(r.status, 200);

  // 关闭：密码错误 400，密码正确 200
  r = await callAuth({ action: "totp-disable", token, password: "wrong" });
  assert.equal(r.status, 400);
  r = await callAuth({ action: "totp-disable", token, password: "NewPass-2026" });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal((await callAuth({ action: "status" })).data.totp, false);
});

test("报告推送 Webhook：发送周报文字并校验站点配置", async () => {
  let r = await callAdmin({ action: "sites.create", id: "report-api", name: "报告测试", domains: "report.test", webhookUrl: "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=report-key" }, { token });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const realFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ errcode: 0, errmsg: "ok" }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    r = await callAdmin({ action: "hook.report", site: "report-api", title: "报告测试 · 近 7 天周报", text: "浏览量：321\n访客：123" }, { token });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.type, "wecom");
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /key=report-key/);
    assert.match(calls[0].body.markdown.content, /近 7 天周报/);
    assert.match(calls[0].body.markdown.content, /浏览量：321/);
    r = await callAdmin({ action: "hook.report", site: "report-api", title: "x", text: "  " }, { token });
    assert.equal(r.status, 400);
    r = await callAdmin({ action: "hook.report", site: "no-such-site", title: "x", text: "y" }, { token });
    assert.equal(r.status, 404);
  } finally {
    globalThis.fetch = realFetch;
  }
  await callAdmin({ action: "sites.create", id: "report-api2", name: "无钩子", domains: "report2.test" }, { token });
  r = await callAdmin({ action: "hook.report", site: "report-api2", title: "x", text: "y" }, { token });
  assert.equal(r.status, 400);
  await callAdmin({ action: "sites.delete", id: "report-api" }, { token });
  await callAdmin({ action: "sites.delete", id: "report-api2" }, { token });
});

test("页面分组配置、分群接口与配置备份恢复", async () => {
  // 站点分组配置
  let r = await callAdmin({ action: "sites.create", id: "v24-api", name: "分组接口", domains: "v24.test", public: true, groups: "/posts = 文章\n/tools = 工具", goals: "注册", funnel: ["/posts/a", "/posts/b"], notes: "2026-12-25 = 上线" }, { token });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.site.groups, [{ p: "/posts", n: "文章" }, { p: "/tools", n: "工具" }]);
  r = await callAdmin({ action: "sites.update", id: "v24-api", groups: "/posts = 内容" }, { token });
  assert.deepEqual(r.data.site.groups, [{ p: "/posts", n: "内容" }]);
  r = await callAdmin({ action: "sites.update", id: "v24-api", groups: "/posts = 文章\n/tools = 工具" }, { token });
  assert.deepEqual(r.data.site.groups, [{ p: "/posts", n: "文章" }, { p: "/tools", n: "工具" }]);

  const O = { origin: "https://v24.test" };
  await collect({ s: "v24-api", k: "p", p: "/posts/a", r: "https://www.baidu.com/s?wd=1", z: "Asia/Shanghai" }, { ...O, ip: "7.3.1.1" });
  await new Promise((res) => setTimeout(res, 6));
  await collect({ s: "v24-api", k: "p", p: "/posts/b", z: "Asia/Shanghai" }, { ...O, ip: "7.3.1.1" });
  await collect({ s: "v24-api", k: "p", p: "/tools/x", r: "https://zhihu.com/q/1", z: "Asia/Shanghai" }, { ...O, ip: "7.3.1.2" });
  const res = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=v24-api&days=1&fresh=1", { method: "GET", token }), env });
  const data = await res.json();
  assert.equal(res.status, 200, JSON.stringify(data));
  assert.ok(Array.isArray(data.range.segments.devices) && data.range.segments.devices.length >= 1);
  assert.ok(data.range.segments.channels.some((x) => x[0] === "search"));
  assert.deepEqual(data.range.pageGroups.map((x) => [x[0], x[1]]), [["文章", 2], ["工具", 1]]);
  assert.equal(data.prevHours.length, 24);

  // 备份导出：包含刚建的站点与分享令牌
  r = await callAdmin({ action: "shares.create", site: "v24-api", days: 7, label: "备份用" }, { token });
  const shareToken = r.data.share.token;
  r = await callAdmin({ action: "backup.export" }, { token });
  assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 120));
  const backup = r.data.data;
  assert.equal(backup.version, 1);
  assert.ok(Array.isArray(backup.sites) && backup.sites.some((s) => s.id === "v24-api" && s.groups && s.groups.length === 2));
  assert.ok(Array.isArray(backup.shares) && backup.shares.some((s) => s.token === shareToken));
  assert.equal(JSON.stringify(backup).includes("passHash"), false);

  // 删除站点后再导入：配置与分享令牌恢复（统计数据不随备份恢复）
  await callAdmin({ action: "sites.delete", id: "v24-api" }, { token });
  r = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=v24-api&days=1", { method: "GET", token }), env });
  assert.equal(r.status, 404);
  r = await callAdmin({ action: "backup.import", data: backup }, { token });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(r.data.sites >= 1);
  assert.ok(r.data.shares >= 1);
  r = await callAdmin({ action: "sites.list" }, { token });
  const restored = r.data.sites.find((s) => s.id === "v24-api");
  assert.ok(restored, "站点应已恢复");
  assert.equal(restored.name, "分组接口");
  assert.deepEqual(restored.groups, [{ p: "/posts", n: "文章" }, { p: "/tools", n: "工具" }]);
  assert.deepEqual(restored.goals, ["注册"]);
  assert.deepEqual(restored.funnel, ["/posts/a", "/posts/b"]);
  assert.equal(restored.notes.length, 1);
  // 分享令牌恢复后可读（统计为 0）
  const sr = await statsGet({ request: makeRequest(`https://chao.test/api/stats?site=v24-api&days=1&share=${shareToken}`, { method: "GET" }), env });
  const sd = await sr.json();
  assert.equal(sr.status, 200, JSON.stringify(sd).slice(0, 100));
  assert.equal(sd.range.pv, 0);

  // 字符串形式导入 + 非法/不存在的条目跳过
  const extra = {
    sites: [
      { id: "Bad ID", name: "x", domains: "x.test" },
      { id: "ok-restore", name: "恢复站点", domains: "ok.test", groups: "/a = A", goals: ["注册"], funnel: ["/a", "/b"], notes: "2026-12-25 = 恢复", public: true },
    ],
    shares: [
      { token: "st_" + "a".repeat(24), site: "ok-restore", days: 7, label: "恢复令牌" },
      { token: "bad-token", site: "ok-restore", days: 7 },
      { token: "st_" + "b".repeat(24), site: "no-such-site", days: 7 },
    ],
  };
  r = await callAdmin({ action: "backup.import", data: JSON.stringify(extra) }, { token });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.sites, 1);
  assert.equal(r.data.shares, 1);
  assert.ok(r.data.skipped >= 3);
  r = await callAdmin({ action: "backup.import", data: "not json" }, { token });
  assert.equal(r.status, 400);
  r = await callAdmin({ action: "backup.import", data: [] }, { token });
  assert.equal(r.status, 400);
  r = await callAdmin({ action: "sites.delete", id: "ok-restore" }, { token });
  assert.equal(r.status, 200);
  await callAdmin({ action: "sites.delete", id: "v24-api" }, { token });
});

test("只读 API 密钥、弹性漏斗与带属性条件的目标接口联动（v27）", async () => {
  dropLiveCache();
  let r = await callAdmin({
    action: "sites.create",
    id: "v27-api",
    name: "v27 接口",
    domains: "v27.test",
    funnel: "/\n/thanks\n注册",
    funnelFlex: true,
    goals: "注册 渠道=app\n注册\n/thanks",
  }, { token });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.site.goals, ["注册 渠道=app", "注册", "/thanks"]);
  assert.equal(r.data.site.funnelFlex, true);
  // v30：旧站点只有 funnelFlex、没有 funnelMode 时，只改其它字段也必须保留弹性漏斗
  r = await callAdmin({ action: "sites.update", id: "v27-api", name: "v27 接口改名" }, { token });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.site.funnelMode, "flex");
  assert.equal(r.data.site.funnelFlex, true);
  assert.equal(r.data.site.apiKeyOn, false);
  assert.equal("apiKey" in r.data.site, false);

  // 两个会话：v1 顺序完成；v2 的「注册」在 /thanks 之前（严格漏斗不完成，弹性漏斗完成）
  await collect({ s: "v27-api", k: "p", p: "/", r: "https://www.baidu.com/s?wd=x", z: "Asia/Shanghai" }, { origin: "https://v27.test", ip: "9.9.1.1" });
  await new Promise((res) => setTimeout(res, 6));
  await collect({ s: "v27-api", k: "p", p: "/thanks", z: "Asia/Shanghai" }, { origin: "https://v27.test", ip: "9.9.1.1" });
  await new Promise((res) => setTimeout(res, 6));
  await collect({ s: "v27-api", k: "e", e: "注册", p: "/thanks", a: { 渠道: "app" }, z: "Asia/Shanghai" }, { origin: "https://v27.test", ip: "9.9.1.1" });
  await new Promise((res) => setTimeout(res, 6));
  await collect({ s: "v27-api", k: "p", p: "/", r: "https://www.zhihu.com/question/1", z: "Asia/Shanghai" }, { origin: "https://v27.test", ip: "9.9.1.2" });
  await new Promise((res) => setTimeout(res, 6));
  await collect({ s: "v27-api", k: "e", e: "注册", p: "/", a: { 渠道: "web" }, z: "Asia/Shanghai" }, { origin: "https://v27.test", ip: "9.9.1.2" });
  await new Promise((res) => setTimeout(res, 6));
  await collect({ s: "v27-api", k: "p", p: "/thanks", z: "Asia/Shanghai" }, { origin: "https://v27.test", ip: "9.9.1.2" });

  let res = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=v27-api&days=1&fresh=1", { method: "GET", token }), env });
  let data = await res.json();
  assert.equal(res.status, 200, JSON.stringify(data));
  assert.equal(data.range.pv, 4);
  assert.equal(data.range.funnel.flex, true);
  assert.equal(data.range.funnel.entered, 2);
  assert.equal(data.range.funnel.completed, 2);
  assert.deepEqual(data.range.funnel.steps.map((x) => x.count), [2, 1, 2]);
  assert.equal(data.range.goals[0].type, "prop");
  assert.equal(data.range.goals[0].conversions, 1);
  assert.deepEqual(data.range.goals[0].sources, []);
  assert.equal(data.range.goals[1].type, "event");
  assert.equal(data.range.goals[1].conversions, 2);
  assert.equal(data.range.goals[1].sources.length, 2);
  assert.equal(data.range.goals[2].type, "page");

  // 只读 API 密钥：生成 → 无登录读取统计与会话 → 错误密钥 401 → 撤销后失效
  r = await callAdmin({ action: "apikey.reset", site: "v27-api" }, { token });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.match(r.data.apiKey, /^gck_[a-f0-9]{32}$/);
  const apiKey = r.data.apiKey;
  const keyUrl = "https://chao.test/api/stats?site=v27-api&days=1&fresh=1&key=" + apiKey;
  res = await statsGet({ request: makeRequest(keyUrl, { method: "GET" }), env });
  data = await res.json();
  assert.equal(res.status, 200, JSON.stringify(data));
  assert.equal(data.range.pv, 4);
  assert.equal("apiKey" in data.site, false);
  res = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=v27-api&days=1&fresh=1&key=gck_" + "0".repeat(32), { method: "GET" }), env });
  assert.equal(res.status, 401);
  res = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=v27-api&days=1&fresh=1", { method: "GET", headers: { "x-api-key": apiKey } }), env });
  assert.equal(res.status, 200);
  const sess = await sessionsGet({ request: makeRequest("https://chao.test/api/sessions?site=v27-api&fresh=1", { method: "GET", headers: { "x-api-key": apiKey } }), env });
  const sdata = await sess.json();
  assert.equal(sess.status, 200, JSON.stringify(sdata));
  assert.equal(sdata.sessions.length, 2);
  r = await callAdmin({ action: "sites.list" }, { token });
  assert.equal(r.data.sites.find((x) => x.id === "v27-api").apiKey, apiKey);
  r = await callAdmin({ action: "apikey.revoke", site: "v27-api" }, { token });
  assert.equal(r.status, 200);
  res = await statsGet({ request: makeRequest(keyUrl, { method: "GET" }), env });
  assert.equal(res.status, 401);

  // 关闭弹性后按严格顺序统计
  r = await callAdmin({ action: "sites.update", id: "v27-api", funnelFlex: false }, { token });
  assert.equal(r.status, 200);
  assert.equal(r.data.site.funnelFlex, false);
  res = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=v27-api&days=1&fresh=1", { method: "GET", token }), env });
  data = await res.json();
  assert.equal(data.range.funnel.flex, false);
  assert.equal(data.range.funnel.completed, 1);
  // 严格连续模式（v28）与设备 × 渠道交叉
  r = await callAdmin({ action: "sites.update", id: "v27-api", funnelMode: "strict" }, { token });
  assert.equal(r.status, 200);
  assert.equal(r.data.site.funnelMode, "strict");
  assert.equal(r.data.site.funnelFlex, false);
  res = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=v27-api&days=1&fresh=1", { method: "GET", token }), env });
  data = await res.json();
  assert.equal(data.range.funnel.mode, "strict");
  assert.equal(data.range.funnel.flex, false);
  assert.equal(data.range.funnel.completed, 1);
  assert.deepEqual(data.range.funnel.steps.map((x) => x.count), [1, 1, 1]);
  assert.deepEqual(data.range.segments.cross.map((x) => x.slice(0, 4)), [["desktop", "search", 2, 1], ["desktop", "social", 2, 1]]);

  await callAdmin({ action: "sites.delete", id: "v27-api", token });
});

test("两步验证备用恢复码：开启时生成、登录可用一次、可重新生成（v27）", async () => {
  let r = await callAuth({ action: "totp-setup", token });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const secret = r.data.secret;
  const code = totpCode(secret, Math.floor(Date.now() / 30000));
  r = await callAuth({ action: "totp-enable", token, totpCode: code });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.totp, true);
  assert.equal(r.data.recovery.length, 8);
  assert.ok(r.data.recovery.every((c) => /^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(c)), JSON.stringify(r.data.recovery));
  let st = await callAuth({ action: "status" });
  assert.equal(st.data.totp, true);
  assert.equal(st.data.recoveryLeft, 8);

  // 恢复码只能使用一次；乱码报恢复码错误
  const rec = r.data.recovery;
  let c = await freshCaptcha();
  r = await callAuth({ action: "login", username: "admin", password: "NewPass-2026", captchaId: c.id, captchaAnswer: c.answer, totpCode: rec[0] });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.recoveryUsed, true);
  assert.equal(r.data.recoveryLeft, 7);
  c = await freshCaptcha();
  r = await callAuth({ action: "login", username: "admin", password: "NewPass-2026", captchaId: c.id, captchaAnswer: c.answer, totpCode: "ABCD-EFGH" });
  assert.equal(r.status, 401);
  assert.match(r.data.error, /恢复码/);
  c = await freshCaptcha();
  r = await callAuth({ action: "login", username: "admin", password: "NewPass-2026", captchaId: c.id, captchaAnswer: c.answer, totpCode: rec[0] });
  assert.equal(r.status, 401);
  assert.match(r.data.error, /恢复码/);
  assert.equal((await callAuth({ action: "status" })).data.recoveryLeft, 7);

  // 重新生成：未登录 401、密码错误 400、正确后返回 8 个新码并作废旧码
  r = await callAuth({ action: "totp-recovery", password: "NewPass-2026" });
  assert.equal(r.status, 401);
  r = await callAuth({ action: "totp-recovery", token, password: "wrong" });
  assert.equal(r.status, 400);
  r = await callAuth({ action: "totp-recovery", token, password: "NewPass-2026" });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.recovery.length, 8);
  const next = r.data.recovery;
  assert.equal((await callAuth({ action: "status" })).data.recoveryLeft, 8);
  c = await freshCaptcha();
  r = await callAuth({ action: "login", username: "admin", password: "NewPass-2026", captchaId: c.id, captchaAnswer: c.answer, totpCode: rec[1] });
  assert.equal(r.status, 401);
  c = await freshCaptcha();
  r = await callAuth({ action: "login", username: "admin", password: "NewPass-2026", captchaId: c.id, captchaAnswer: c.answer, totpCode: next[0] });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.recoveryUsed, true);
  assert.equal(r.data.recoveryLeft, 7);

  // 关闭两步验证后恢复码一并清除
  r = await callAuth({ action: "totp-disable", token, password: "NewPass-2026" });
  assert.equal(r.status, 200);
  st = await callAuth({ action: "status" });
  assert.equal(st.data.totp, false);
  assert.equal(st.data.recoveryLeft, 0);
  r = await callAuth({ action: "totp-recovery", token, password: "NewPass-2026" });
  assert.equal(r.status, 409);
});

test("登录记录：失败与成功均记录、不存 IP、最多保留 20 条（v28）", async () => {
  let c = await freshCaptcha();
  let r = await callAuth({ action: "login", username: "admin", password: "wrong-pass", captchaId: c.id, captchaAnswer: c.answer });
  assert.equal(r.status, 401);
  r = await callAuth({ action: "login-log", token });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(Array.isArray(r.data.logins) && r.data.logins.length >= 1);
  assert.equal(r.data.logins[0].ok, false);
  assert.equal(r.data.logins[0].via, "password");
  assert.match(r.data.logins[0].note, /账号或密码错误/);
  assert.equal("ip" in r.data.logins[0], false);
  assert.equal(typeof r.data.logins[0].t, "number");
  assert.equal(typeof r.data.logins[0].b, "string");
  assert.equal(typeof r.data.logins[0].o, "string");

  c = await freshCaptcha();
  r = await callAuth({ action: "login", username: "admin", password: "NewPass-2026", captchaId: c.id, captchaAnswer: c.answer });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  r = await callAuth({ action: "login-log", token });
  assert.equal(r.data.logins[0].ok, true);
  assert.equal(r.data.logins[0].via, "password");
  // 未登录不可读
  r = await callAuth({ action: "login-log" });
  assert.equal(r.status, 401);
  // 最多保留 LOGIN_LOG_MAX 条（FIFO）
  let rec = { username: "admin" };
  for (let i = 0; i < LOGIN_LOG_MAX + 5; i++) rec = withLoginLog(rec, { t: i, ok: i % 2 === 0, via: "password", b: "chrome", o: "windows" });
  assert.equal(rec.logins.length, LOGIN_LOG_MAX);
  assert.equal(rec.logins[0].t, 5);
  assert.equal(rec.logins[rec.logins.length - 1].t, LOGIN_LOG_MAX + 4);
  assert.equal("ip" in rec.logins[0], false);
  // 显式时间戳 0 不当作缺失（v30）
  const zeroRec = withLoginLog({ username: "admin" }, { t: 0, ok: true, via: "password", b: "chrome", o: "windows" });
  assert.equal(zeroRec.logins[0].t, 0);

  // 两步验证相关的登录记录：动态码错误 / 恢复码错误 / 恢复码成功（v30）
  r = await callAuth({ action: "totp-setup", token });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const secret2 = r.data.secret;
  const code2 = totpCode(secret2, Math.floor(Date.now() / 30000));
  r = await callAuth({ action: "totp-enable", token, totpCode: code2 });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const rec2 = r.data.recovery;
  assert.equal(rec2.length, 8);

  c = await freshCaptcha();
  r = await callAuth({ action: "login", username: "admin", password: "NewPass-2026", captchaId: c.id, captchaAnswer: c.answer, totpCode: "000000" });
  assert.equal(r.status, 401);
  r = await callAuth({ action: "login-log", token });
  assert.equal(r.data.logins[0].ok, false);
  assert.equal(r.data.logins[0].via, "totp");
  assert.match(r.data.logins[0].note, /动态验证码错误/);

  c = await freshCaptcha();
  r = await callAuth({ action: "login", username: "admin", password: "NewPass-2026", captchaId: c.id, captchaAnswer: c.answer, totpCode: "ABCD-EFGH" });
  assert.equal(r.status, 401);
  r = await callAuth({ action: "login-log", token });
  assert.equal(r.data.logins[0].ok, false);
  assert.equal(r.data.logins[0].via, "recovery");

  // 恢复码登录时登录记录写入失败：必须整体失败、不签发 token，且恢复码不被消耗（可重放防护）
  const origSetJSON = db.setJSON;
  db.setJSON = async () => { throw new Error("storage down"); };
  c = await freshCaptcha();
  r = await callAuth({ action: "login", username: "admin", password: "NewPass-2026", captchaId: c.id, captchaAnswer: c.answer, totpCode: rec2[0] });
  db.setJSON = origSetJSON;
  assert.equal(r.status, 500, JSON.stringify(r.data));
  assert.equal(r.data.ok, false);
  assert.equal("token" in r.data, false);
  assert.equal((await callAuth({ action: "status" })).data.recoveryLeft, 8);

  c = await freshCaptcha();
  r = await callAuth({ action: "login", username: "admin", password: "NewPass-2026", captchaId: c.id, captchaAnswer: c.answer, totpCode: rec2[0] });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.recoveryUsed, true);
  assert.equal(r.data.recoveryLeft, 7);
  r = await callAuth({ action: "login-log", token });
  assert.equal(r.data.logins[0].ok, true);
  assert.equal(r.data.logins[0].via, "recovery");

  r = await callAuth({ action: "totp-disable", token, password: "NewPass-2026" });
  assert.equal(r.status, 200, JSON.stringify(r.data));
});


test("错误版本与环境、目标与漏斗分群拆解接口联动（v33）", async () => {
  dropLiveCache();
  let r = await callAdmin({
    action: "sites.create",
    id: "v33-api",
    name: "v33 接口",
    domains: "v33.test",
    funnel: "/\n/thanks\n注册",
    goals: "注册",
  }, { token });
  assert.equal(r.status, 200, JSON.stringify(r.data));

  const UA_SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
  const origin = "https://v33.test";
  const wait = () => new Promise((res) => setTimeout(res, 6));
  // 访客 1：手机 Safari，完成注册
  await collect({ s: "v33-api", k: "p", p: "/", r: "https://www.baidu.com/s?wd=x", z: "Asia/Shanghai" }, { origin, ua: UA_SAFARI, ip: "9.9.3.1" });
  await wait();
  await collect({ s: "v33-api", k: "p", p: "/thanks", z: "Asia/Shanghai" }, { origin, ua: UA_SAFARI, ip: "9.9.3.1" });
  await wait();
  await collect({ s: "v33-api", k: "e", e: "注册", p: "/thanks", z: "Asia/Shanghai" }, { origin, ua: UA_SAFARI, ip: "9.9.3.1" });
  await wait();
  // 访客 2：桌面 Chrome，只看首页；页面浏览带 rel/env 应被忽略
  await collect({ s: "v33-api", k: "p", p: "/", rel: "should-ignore", env: "should-ignore", z: "Asia/Shanghai" }, { origin, ip: "9.9.3.2" });
  await wait();
  // 脚本错误：版本 / 环境字段清洗与截断
  await collect({ s: "v33-api", k: "x", m: "TypeError: boom", p: "/", rel: " v1.0.0 ", env: "production", z: "Asia/Shanghai" }, { origin, ip: "9.9.3.1" });
  await wait();
  await collect({ s: "v33-api", k: "x", m: "ReferenceError: nope", p: "/", rel: "v1.1.0", env: "staging", z: "Asia/Shanghai" }, { origin, ip: "9.9.3.2" });
  await wait();
  await collect({ s: "v33-api", k: "x", m: "TypeError: boom", p: "/", rel: "x".repeat(40), env: "y".repeat(30), z: "Asia/Shanghai" }, { origin, ip: "9.9.3.1" });

  const stat = async () => {
    const res = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=v33-api&days=1&fresh=1", { method: "GET", token }), env });
    return { status: res.status, data: await res.json() };
  };
  const st = await stat();
  assert.equal(st.status, 200, JSON.stringify(st.data));
  // 错误版本 / 环境汇总（trim 后去空格、超长截断）
  assert.ok(st.data.range.errorMeta.release.some(([k, n]) => k === "v1.0.0" && n === 1), JSON.stringify(st.data.range.errorMeta.release));
  assert.equal(st.data.range.errorMeta.release.some(([k]) => k === "x".repeat(20)), true);
  assert.equal(st.data.range.errorMeta.release.every(([k]) => k.length <= 20), true);
  assert.equal(st.data.range.errorMeta.env.some(([k]) => k === "y".repeat(16)), true);
  assert.equal(st.data.range.errorMeta.env.some(([k]) => k === "should-ignore"), false);
  // 目标详情：完成会话、重复转化与按设备 / 渠道的转化拆解
  const g = st.data.range.goals[0];
  assert.equal(g.sessions, 1);
  assert.equal(g.repeat, 1);
  assert.ok(g.breakdown && Array.isArray(g.breakdown.devices), JSON.stringify(g.breakdown));
  assert.equal(g.breakdown.devices.some(([k, c, t]) => k === "mobile" && c === 1 && t === 1), true);
  assert.equal(g.breakdown.devices.some(([k, c, t]) => k === "desktop" && c === 0 && t === 1), true);
  assert.equal(g.breakdown.channels.some(([k, c]) => k === "search" && c === 1), true);
  assert.equal(g.breakdown.browsers.some(([k, c]) => k === "safari" && c === 1), true);
  // 漏斗分群拆解：手机 Safari 完成 3 步，桌面 Chrome 停在第 1 步
  const fb = st.data.range.funnel.breakdown;
  assert.deepEqual(fb.devices.find((x) => x[0] === "mobile"), ["mobile", 1, 1, 1, 1]);
  assert.deepEqual(fb.devices.find((x) => x[0] === "desktop"), ["desktop", 1, 0, 0, 1]);
  assert.deepEqual(fb.channels.find((x) => x[0] === "search"), ["search", 1, 1, 1, 1]);

  await callAdmin({ action: "sites.delete", id: "v33-api", token });
});


test("页面流转、事件拆解、目标经过页面与 FCP 接口联动（v34）", async () => {
  dropLiveCache();
  let r = await callAdmin({ action: "sites.create", id: "v34-api", name: "v34 接口", domains: "v34.test", goals: "注册" }, { token });
  assert.equal(r.status, 200, JSON.stringify(r.data));

  const origin = "https://v34.test";
  const UA_SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
  const wait = () => new Promise((res) => setTimeout(res, 6));
  // 桌面 Chrome：/ → /a → /b → 注册（百度进入）；带一次 FCP 性能样本
  await collect({ s: "v34-api", k: "p", p: "/", r: "https://www.baidu.com/s?wd=x", z: "Asia/Shanghai" }, { origin, ip: "9.9.4.1" });
  await wait();
  await collect({ s: "v34-api", k: "p", p: "/a", z: "Asia/Shanghai" }, { origin, ip: "9.9.4.1" });
  await wait();
  await collect({ s: "v34-api", k: "p", p: "/b", z: "Asia/Shanghai" }, { origin, ip: "9.9.4.1" });
  await wait();
  await collect({ s: "v34-api", k: "e", e: "注册", p: "/b", z: "Asia/Shanghai" }, { origin, ip: "9.9.4.1" });
  await wait();
  await collect({ s: "v34-api", k: "v", p: "/", ttfb: 200, dcl: 600, load: 1400, lcp: 1000, fcp: 1200, cls: 0.05, z: "Asia/Shanghai" }, { origin, ip: "9.9.4.1" });
  await wait();
  // 手机 Safari：/ → /a → 注册（知乎进入），页面浏览带 fcp 应被忽略
  await collect({ s: "v34-api", k: "p", p: "/", r: "https://www.zhihu.com/question/1", fcp: 9999, z: "Asia/Shanghai" }, { origin, ua: UA_SAFARI, ip: "9.9.4.2" });
  await wait();
  await collect({ s: "v34-api", k: "p", p: "/a", z: "Asia/Shanghai" }, { origin, ua: UA_SAFARI, ip: "9.9.4.2" });
  await wait();
  await collect({ s: "v34-api", k: "e", e: "注册", p: "/a", z: "Asia/Shanghai" }, { origin, ua: UA_SAFARI, ip: "9.9.4.2" });

  const res = await statsGet({ request: makeRequest("https://chao.test/api/stats?site=v34-api&days=1&fresh=1", { method: "GET", token }), env });
  const data = await res.json();
  assert.equal(res.status, 200, JSON.stringify(data));
  const rng = data.range;
  // 页面流转
  const pd = Object.fromEntries(rng.pageDetail.map((x) => [x.page, x]));
  assert.deepEqual(pd["/"].next, [["/a", 2]]);
  assert.deepEqual(pd["/a"].prev, [["/", 2]]);
  assert.deepEqual(pd["/a"].next, [["/b", 1]]);
  assert.deepEqual(pd["/b"].prev, [["/a", 1]]);
  // 事件拆解：设备 / 渠道 / 常见页面
  const evd = Object.fromEntries(rng.eventDetail.map((x) => [x.name, x]));
  assert.deepEqual(evd["注册"].devices, [["desktop", 1], ["mobile", 1]]);
  assert.deepEqual(evd["注册"].channels, [["search", 1], ["social", 1]]);
  assert.deepEqual(evd["注册"].pages, [["/a", 1], ["/b", 1]]);
  // 目标经过页面
  assert.deepEqual(rng.goals[0].pages, [["/", 2], ["/a", 2], ["/b", 1]]);
  // FCP：只取性能事件，页面里的 fcp 被忽略
  assert.equal(rng.perf.fcpN, 1);
  assert.equal(rng.perf.fcp, 1200);
  assert.deepEqual(rng.perf.fcpHist, [1, 0, 0, 0]);
  assert.equal(rng.returnGaps.length, 5);

  await callAdmin({ action: "sites.delete", id: "v34-api", token });
});


test("自定义对比区间与保存视图接口联动（v36）", async () => {
  dropLiveCache();
  const tz = "Asia/Shanghai";
  const today = dateKeyInTz(Date.now(), tz);
  // 1) 创建站点时带 views：过滤非法项并按名称去重
  let r = await callAdmin({
    action: "sites.create",
    id: "v36-api",
    name: "v36 对比与视图",
    domains: "v36.test",
    tz,
    views: [
      { name: "发布周", from: "2026-12-01", to: "2026-12-07", cmpFrom: "2026-11-01", cmpTo: "2026-11-07" },
      { name: "近 7 天", days: 7 },
      { name: "近 7 天", days: 30 },
      { name: "  ", days: 7 },
      { name: "坏区间", from: "2026-12-10", to: "2026-12-01", days: 30, cmpFrom: "2026-12-05", cmpTo: "2026-12-01" },
    ],
  }, { token });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.site.views, [
    { name: "发布周", days: 7, from: "2026-12-01", to: "2026-12-07", cmpFrom: "2026-11-01", cmpTo: "2026-11-07" },
    { name: "近 7 天", days: 7, from: "", to: "", cmpFrom: "", cmpTo: "" },
    { name: "坏区间", days: 30, from: "", to: "", cmpFrom: "", cmpTo: "" },
  ]);

  // 2) 准备几天的日聚合：d1 / d2 / d3 / d4
  const d1 = shiftDate(today, -10);
  const d2 = shiftDate(today, -9);
  const d3 = shiftDate(today, -3);
  const d4 = shiftDate(today, -2);
  const mk = async (date, n, visitor) => {
    const t = Date.parse(date + "T02:00:00Z");
    const evs = Array.from({ length: n }, (_, i) => ({ t: t + i * 1000, k: "p", p: "/", r: "", d: "desktop", b: "chrome", o: "windows", c: "CN", h: 10, v: visitor }));
    const agg = aggregate(evs, { siteId: "v36-api", date, scope: "day" });
    agg.final = true;
    await db.setJSON(`agg/v36-api/${date}.json`, agg);
  };
  await mk(d1, 3, "va");
  await mk(d2, 2, "vb");
  await mk(d3, 4, "vc");
  await mk(d4, 1, "vd");

  // 3) 自定义对比区间：d3~d4 对比 d1~d2
  let res = await statsGet({
    request: makeRequest(`https://chao.test/api/stats?site=v36-api&days=7&fresh=1&from=${d3}&to=${d4}&cmpFrom=${d1}&cmpTo=${d2}`, { method: "GET", token }),
    env,
  });
  let data = await res.json();
  assert.equal(res.status, 200, JSON.stringify(data));
  assert.equal(data.cmp, true);
  assert.equal(data.cmpFrom, d1);
  assert.equal(data.cmpTo, d2);
  assert.equal(data.prevFrom, d1);
  assert.equal(data.prevTo, d2);
  assert.equal(data.prevDays, 2);
  assert.equal(data.range.pv, 5);
  assert.equal(data.prev.pv, 5);
  assert.deepEqual(data.prevSeries.map((x) => [x.d, x.pv]), [[d1, 3], [d2, 2]]);
  // 视图随统计接口一起返回，公开/分享看板可见
  assert.equal(data.site.views.length, 3);

  // 4) 不传对比区间：默认对比紧邻前一段（today-5 ~ today-4，无数据）
  res = await statsGet({ request: makeRequest(`https://chao.test/api/stats?site=v36-api&days=7&fresh=1&from=${d3}&to=${d4}`, { method: "GET", token }), env });
  data = await res.json();
  assert.equal(data.cmp, false);
  assert.equal(data.cmpFrom, "");
  assert.equal(data.prevFrom, shiftDate(d3, -2));
  assert.equal(data.prevTo, shiftDate(d3, -1));
  assert.equal(data.prev.pv, 0);

  // 5) 对比区间结束日晚于今天：服务端忽略并退回默认
  res = await statsGet({ request: makeRequest(`https://chao.test/api/stats?site=v36-api&days=7&fresh=1&from=${d3}&to=${d4}&cmpFrom=${d4}&cmpTo=${shiftDate(today, 1)}`, { method: "GET", token }), env });
  data = await res.json();
  assert.equal(data.cmp, false);
  assert.equal(data.prevFrom, shiftDate(d3, -2));

  // 6) sites.update：更新视图；只改名字不会清掉视图
  r = await callAdmin({ action: "sites.update", id: "v36-api", views: [{ name: "只看对比", from: d3, to: d4, cmpFrom: d1, cmpTo: d2 }] }, { token });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.site.views, [{ name: "只看对比", days: 2, from: d3, to: d4, cmpFrom: d1, cmpTo: d2 }]);
  r = await callAdmin({ action: "sites.update", id: "v36-api", name: "v36 改名" }, { token });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.site.name, "v36 改名");
  assert.equal(r.data.site.views.length, 1);
  assert.equal(r.data.site.views[0].name, "只看对比");

  // 7) 备份导出 / 导入保留视图
  r = await callAdmin({ action: "backup.export" }, { token });
  const exported = r.data.data.sites.find((x) => x.id === "v36-api");
  assert.ok(exported && exported.views.length === 1, JSON.stringify(r.data.data.sites.map((x) => x.id)));
  r = await callAdmin({ action: "backup.import", data: { version: 1, sites: [{ ...exported, id: "v36-imp", name: "导入视图", domains: "v36imp.test" }], shares: [] } }, { token });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  r = await callAdmin({ action: "sites.list" }, { token });
  const imp = r.data.sites.find((x) => x.id === "v36-imp");
  assert.ok(imp && imp.views.length === 1 && imp.views[0].name === "只看对比", JSON.stringify(imp && imp.views));

  await callAdmin({ action: "sites.delete", id: "v36-api", token });
  await callAdmin({ action: "sites.delete", id: "v36-imp", token });
});
