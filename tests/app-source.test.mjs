/* 前端源码与产物一致性守卫：app.js 必须等于 src/app/*.js 按文件名顺序拼接的结果。
   修改前端后请运行 `npm run build:app`，不要直接改 app.js（否则本测试会失败）。 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("app.js 与 src/app 源文件保持一致（先 npm run build:app）", () => {
  const dir = path.join(ROOT, "src", "app");
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".js")).sort();
  assert.ok(files.length >= 10, `src/app 源文件数量异常：${files.length}`);
  const built = files.map((f) => fs.readFileSync(path.join(dir, f), "utf8")).join("");
  const app = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
  const hash = (s) => crypto.createHash("sha256").update(s).digest("hex").slice(0, 12);
  assert.equal(hash(app), hash(built), "app.js 与 src/app 不一致：请运行 npm run build:app 重新生成");
  // 每个源文件都是完整可读的片段（至少包含一个顶层函数或注释分区）
  for (const f of files) {
    const text = fs.readFileSync(path.join(dir, f), "utf8");
    assert.ok(text.trim().length > 100, `${f} 内容异常`);
  }
});
