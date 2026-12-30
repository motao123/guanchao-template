/* 观潮 · Docker 自托管运行时测试：文件系统 Blob 适配器与独立 HTTP 服务器（不需要 Docker） */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { fileDb } from "../selfhost/fs-db.mjs";
import { createGuanchaoServer } from "../selfhost/server.mjs";
import { hashPassword, makeSessionToken } from "../cloud-functions/api/_auth.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const UA_CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function rawRequest(url, { method = "GET", headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const rq = http.request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, method, headers }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    rq.on("error", reject);
    if (body !== undefined) rq.write(body);
    rq.end();
  });
}

test("文件系统 Blob：读写 JSON / 文本、列举、删除与持久化", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gc-fsdb-"));
  try {
    const db = fileDb(dir);
    assert.equal(await db.get("meta/site/a.json", { type: "json" }), null);
    await db.setJSON("meta/site/a.json", { id: "a", n: 1 });
    await db.setJSON("meta/share/st_1.json", { token: "st_1" });
    await db.setJSON("ev/a/2026-12-26/08/m1-aaaa.json", { t: 1 });
    await db.setJSON("ev/a/2026-12-26/09/m2-bbbb.json", { t: 2 });

    assert.deepEqual(await db.get("meta/site/a.json", { type: "json" }), { id: "a", n: 1 });
    assert.equal(await db.get("meta/site/a.json"), '{"id":"a","n":1}');
    assert.deepEqual((await db.list({ prefix: "ev/a/2026-12-26/" })).blobs.map((b) => b.key), [
      "ev/a/2026-12-26/08/m1-aaaa.json",
      "ev/a/2026-12-26/09/m2-bbbb.json",
    ]);
    assert.deepEqual((await db.list({ prefix: "meta/" })).blobs.map((b) => b.key), ["meta/share/st_1.json", "meta/site/a.json"]);
    assert.deepEqual((await db.list({ prefix: "ev/a/2026-12-26/08/" })).blobs.map((b) => b.key), ["ev/a/2026-12-26/08/m1-aaaa.json"]);
    assert.deepEqual((await db.list({ prefix: "nope/" })).blobs, []);
    assert.equal((await db.list({ prefix: "ev/" })).blobs.length, 2);

    const db2 = fileDb(dir);
    assert.deepEqual(await db2.get("ev/a/2026-12-26/09/m2-bbbb.json", { type: "json" }), { t: 2 });
    await db2.delete("meta/site/a.json");
    assert.equal(await db2.get("meta/site/a.json"), null);
    await db2.delete("meta/site/a.json");
    assert.deepEqual((await db2.list({ prefix: "meta/site/" })).blobs, []);
    await db2.delete("ev/a/2026-12-26/08/m1-aaaa.json");
    await db2.delete("ev/a/2026-12-26/09/m2-bbbb.json");
    assert.deepEqual((await db2.list({ prefix: "ev/" })).blobs, []);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("文件系统 Blob：拒绝目录穿越与非法键", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gc-fsdb-bad-"));
  try {
    const db = fileDb(dir);
    for (const bad of ["../x.json", "/etc/passwd", "a/../../b.json", "a\\b.json", "meta/site/.x.json", "", "a//b.json", "a/b c.json", "meta/site/a.json/"]) {
      await assert.rejects(() => db.setJSON(bad, {}), undefined, bad);
      await assert.rejects(() => db.get(bad), undefined, bad);
    }
    await assert.rejects(() => db.list({ prefix: "ev/../../etc/" }));
    await assert.rejects(() => db.setJSON("a/" + "b".repeat(300) + ".json", {}));
    assert.deepEqual(await fs.readdir(dir), []);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("独立服务器：静态资源白名单、缓存、ETag 与 gzip", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gc-srv-"));
  const app = await createGuanchaoServer({ root: ROOT, dataDir: dir, env: { HASH_SALT: "docker-test-salt" }, trustProxy: true });
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  try {
    let r = await rawRequest(base + "/healthz");
    assert.equal(r.status, 200);
    assert.equal(r.body.toString(), "ok");

    r = await rawRequest(base + "/");
    assert.equal(r.status, 200);
    assert.match(r.headers["content-type"], /text\/html/);
    assert.equal(r.headers["cache-control"], "no-cache");
    assert.match(r.body.toString(), /观潮/);

    // 公开数据处理说明：Docker 静态白名单可访问，且为 no-cache；Dockerfile 同步 COPY
    r = await rawRequest(base + "/privacy.html");
    assert.equal(r.status, 200);
    assert.match(r.headers["content-type"], /text\/html/);
    assert.equal(r.headers["cache-control"], "no-cache");
    assert.match(r.body.toString(), /数据处理说明/);
    assert.match(r.body.toString(), /HMAC-SHA256/);
    const dockerfile = await fs.readFile(path.join(ROOT, "Dockerfile"), "utf8");
    assert.match(dockerfile, /COPY[^\n]*privacy\.html/);

    r = await rawRequest(base + "/app.js");
    assert.equal(r.status, 200);
    assert.match(r.headers["cache-control"], /immutable/);
    assert.ok(r.headers.etag);
    const plain = r.body;
    const etag = r.headers.etag;

    r = await rawRequest(base + "/app.js", { headers: { "if-none-match": etag } });
    assert.equal(r.status, 304);
    assert.equal(r.body.length, 0);

    r = await rawRequest(base + "/app.js", { headers: { "accept-encoding": "gzip" } });
    assert.equal(r.headers["content-encoding"], "gzip");
    assert.equal(r.headers.vary, "Accept-Encoding");
    assert.deepEqual(zlib.gunzipSync(r.body), plain);

    r = await rawRequest(base + "/t.js");
    assert.equal(r.status, 200);
    assert.match(r.headers["cache-control"], /max-age=300/);

    r = await rawRequest(base + "/brand/mark.svg?v=1");
    assert.equal(r.status, 200);
    assert.match(r.headers["content-type"], /image\/svg\+xml/);

    for (const p of ["/.secrets.json", "/package.json", "/selfhost/server.mjs", "/cloud-functions/api/_core.js", "/docs/limits.md", "/CHANGELOG.md", "/LICENSE", "/brand/../package.json", "/brand/x.js", "/.env"]) {
      r = await rawRequest(base + p);
      assert.equal(r.status, 404, p);
    }
    r = await rawRequest(base + "/app.js", { method: "POST" });
    assert.equal(r.status, 405);
  } finally {
    await new Promise((resolve) => app.server.close(resolve));
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("独立服务器：接口路由、管理员鉴权、采集与统计落盘", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gc-srv-api-"));
  const env = { HASH_SALT: "docker-test-salt" };
  const app = await createGuanchaoServer({ root: ROOT, dataDir: dir, env, trustProxy: true });
  const now = Date.now();
  const pw = hashPassword("GcDocker-pass-2026");
  const auth = {
    v: 1,
    username: "admin",
    passSalt: pw.salt,
    passHash: pw.hash,
    hashSalt: "0123456789abcdef0123456789abcdef01234567",
    createdAt: now,
    updatedAt: now,
  };
  await app.db.setJSON("meta/auth.json", auth);
  const token = makeSessionToken(auth, env, now);
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const postJson = async (pathname, payload, extra = {}) => {
    const r = await rawRequest(base + pathname, {
      method: "POST",
      headers: { "content-type": "application/json", ...extra },
      body: JSON.stringify(payload),
    });
    return { status: r.status, headers: r.headers, data: JSON.parse(r.body.toString()) };
  };
  try {
    let r = await postJson("/api/auth", { action: "status" });
    assert.equal(r.status, 200);
    assert.equal(r.data.initialized, true);

    // 管理接口需要会话 token；新建站点写入文件系统
    r = await postJson("/api/admin", { action: "sites.list" });
    assert.equal(r.status, 401);
    r = await postJson("/api/admin", { action: "sites.create", id: "docker-site", name: "Docker 测试站", domains: "example.test", public: true }, { authorization: "Bearer " + token });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const siteOnDisk = JSON.parse(await fs.readFile(path.join(dir, "meta", "site", "docker-site.json"), "utf8"));
    assert.equal(siteOnDisk.id, "docker-site");

    // 采集：CORS 预检 + text/plain 上报，访客 IP 来自 X-Real-IP 且不落原始 IP
    let c = await rawRequest(base + "/api/collect", { method: "OPTIONS" });
    assert.equal(c.status, 204);
    assert.equal(c.headers["access-control-allow-origin"], "*");
    const evBody = (p) => JSON.stringify({ s: "docker-site", k: "p", p, r: "https://www.baidu.com/s?wd=x", z: "Asia/Shanghai" });
    c = await rawRequest(base + "/api/collect", {
      method: "POST",
      headers: { "content-type": "text/plain;charset=UTF-8", origin: "https://example.test", "user-agent": UA_CHROME, "x-real-ip": "203.0.113.9" },
      body: evBody("/docker-test"),
    });
    assert.equal(c.status, 204);
    const evList = await app.db.list({ prefix: "ev/docker-site/" });
    assert.equal(evList.blobs.length, 1);
    const evText = await app.db.get(evList.blobs[0].key);
    assert.equal(evText.includes("203.0.113.9"), false);

    let s = await rawRequest(base + "/api/stats?site=docker-site&days=1");
    assert.equal(s.status, 200);
    let stats = JSON.parse(s.body.toString());
    assert.equal(stats.ok, true);
    assert.equal(stats.range.pv, 1);
    assert.equal(stats.range.uv, 1);

    // 不带代理头时回落到连接地址，同样可以正常上报
    c = await rawRequest(base + "/api/collect", {
      method: "POST",
      headers: { "content-type": "text/plain;charset=UTF-8", origin: "https://example.test", "user-agent": UA_CHROME },
      body: evBody("/second"),
    });
    assert.equal(c.status, 204);
    s = await rawRequest(base + "/api/stats?site=docker-site&days=1&fresh=1");
    stats = JSON.parse(s.body.toString());
    assert.equal(stats.range.pv, 2);
    assert.equal(stats.range.uv, 2);

    const cap = await rawRequest(base + "/api/captcha");
    assert.equal(cap.status, 200);
    assert.match(JSON.parse(cap.body.toString()).svg, /^<svg /);

    let u = await rawRequest(base + "/api/nope");
    assert.equal(u.status, 404);
    assert.equal(JSON.parse(u.body.toString()).ok, false);
    u = await rawRequest(base + "/api/admin");
    assert.equal(u.status, 405);
    u = await rawRequest(base + "/api/collect");
    assert.equal(u.status, 405);
  } finally {
    await new Promise((resolve) => app.server.close(resolve));
    await fs.rm(dir, { recursive: true, force: true });
  }
});
