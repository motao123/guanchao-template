/* 观潮 · 前端合并脚本：把 src/app/*.js 按文件名顺序拼成 app.js
   用法：npm run build:app
   说明：前端仍是无依赖的原生 JS 单文件运行时；拆分只为源码可读、好定位。改完 src/app 下任意文件后重新运行一次即可。 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "src", "app");
const files = fs
  .readdirSync(SRC)
  .filter((f) => f.endsWith(".js"))
  .sort();
if (!files.length) {
  console.error("src/app 下没有 .js 源文件");
  process.exit(1);
}
const out = files.map((f) => fs.readFileSync(path.join(SRC, f), "utf8")).join("");
fs.writeFileSync(path.join(ROOT, "app.js"), out, "utf8");
const hash = crypto.createHash("sha256").update(out).digest("hex").slice(0, 12);
console.log(`app.js ← ${files.length} 个源文件（${(Buffer.byteLength(out) / 1024).toFixed(1)} KB，sha256 ${hash}）`);
