/* 观潮 · 公开文档 / 门面一致性守卫（只读检查，不依赖网络） */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("公开数据处理说明存在且覆盖关键口径", () => {
  const p = read("privacy.html");
  assert.match(p, /数据处理说明/);
  assert.match(p, /HMAC-SHA256\(站点盐, 年月\|站点编号\|原始IP\|User-Agent\)/);
  assert.match(p, /原始 IP/);
  assert.match(p, /同月内可跨天去重/);
  assert.match(p, /次月/);
  assert.match(p, /保留期/);
  assert.match(p, /Do Not Track/);
  assert.match(p, /删除站点/);
  assert.match(p, /Webhook/);
  assert.match(p, /2026-12-30/);
});

test("隐私文案与实现一致：按月作用域、旧哈希保留、不写当日哈希", () => {
  const files = ["README.md", "index.html", "docs/storage.md", "docs/features.md", "docs/limits.md", "docs/api.md", "privacy.html"];
  for (const f of files) {
    const t = read(f);
    assert.doesNotMatch(t, /当日 HMAC|当日哈希|按天加盐/, `${f} 仍含旧的按日哈希表述`);
    assert.doesNotMatch(t, /按月加盐|按月换盐/, `${f} 仍含不精确的加盐简写`);
    assert.match(t, /年月|自然月/, `${f} 未说明年月作用域`);
  }
  const idx = read("index.html");
  assert.match(idx, /站点盐固定/);
  assert.match(idx, /年月作用域/);
  assert.match(read("privacy.html"), /站点盐本身固定/);
  assert.match(read("docs/storage.md"), /站点盐固定/);
  assert.match(read("docs/storage.md"), /旧哈希会保留到站点保留期结束/);
  assert.match(read("README.md"), /原始 IP 只参与按年月作用域的 HMAC/);
  assert.match(read("README.md"), /旧哈希保留到站点保留期结束/);
});

test("读取成本与最近会话数字已与实际基准 / 代码一致", () => {
  const s = read("docs/storage.md");
  assert.match(s, /350 次 get/);
  assert.match(s, /1070 次 get/);
  assert.match(s, /434 次 get/);
  assert.match(s, /154 次 get/);
  assert.doesNotMatch(s, /230 次 Blob get|约 135 次|约 239 次|约 645 次/);
  const f = read("docs/features.md");
  assert.match(f, /最多 160 条/);
  assert.doesNotMatch(f, /最多 120 条/);
  assert.match(read("docs/limits.md"), /最多读取当天最近 160 条/);
  assert.doesNotMatch(read("docs/limits.md"), /最多读取最近 120 条/);
});

test("许可证、更新记录与版本号齐备", () => {
  assert.match(read("LICENSE"), /MIT License/);
  assert.match(read("CHANGELOG.md"), /## v1\.2\.0/);
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.version, "1.2.0");
  assert.equal(pkg.license, "MIT");
  const lock = JSON.parse(read("package-lock.json"));
  assert.equal(lock.version, "1.2.0");
  assert.equal(lock.packages[""].version, "1.2.0");
  const readme = read("README.md");
  assert.match(readme, /MIT License/);
  assert.match(readme, /privacy\.html/);
  assert.match(readme, /CHANGELOG\.md/);
});

test("正式版门面不出现演示入口，也不写死作者域名", () => {
  const idx = read("index.html");
  assert.doesNotMatch(idx, /demoDirect|demo-cred|demoCred|一键只读演示|guanchao-demo/);
  assert.doesNotMatch(idx, /chao\.imotao\.com/);
  assert.match(idx, /数据处理说明/);
  assert.match(idx, /privacy\.html/);
  assert.match(idx, /\?v=39/);
  assert.match(read("src/app/70-sites.js"), /randomSiteSlug/);
  assert.match(read("src/app/70-sites.js"), /advanced-fields/);
  assert.match(read("src/app/40-paint-site.js"), /installPollTxt/);
  assert.match(read("src/app/00-base.js"), /modalFocusables/);
  assert.match(read("src/app/95-boot.js"), /applyRuntimeMeta/);
  assert.match(read("src/app/50-charts.js"), /chart-data/);
});

test("正式版 README 明确演示入口只在演示站，不进入正式版登录页", () => {
  const readme = read("README.md");
  assert.match(readme, /在线演示\]\(https:\/\/guanchao-demo\.imotao\.com\/\)/);
  assert.match(readme, /正式版登录页不提供演示入口/);
  assert.match(read("CHANGELOG.md"), /仅 `guanchao-demo`/);
});
