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
const { onRequestGet: statsGet } = await import("../cloud-functions/api/stats.js");
const { dropLiveCache } = await import("../cloud-functions/api/_agg.js");
const { makeCaptcha, baseSecret, readAuth, dropAuthCache, visitorHashWithSalt } = await import("../cloud-functions/api/_auth.js");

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
  assert.equal(raw.v, visitorHashWithSalt(authRec.hashSalt, "a-site", date, ip, ua));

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
