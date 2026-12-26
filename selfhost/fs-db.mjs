/* 观潮 · 本地文件系统 Blob 适配器（Docker / VPS 自托管用）
   接口与 @edgeone/pages-blob 在观潮里用到的部分保持一致：
     get(key, { type: "json" })  setJSON(key, value)  set(key, text)  delete(key)  list({ prefix })
   存储键（如 meta/site/demo.json、ev/demo/2026-12-26/08/xxx.json）直接映射为数据目录下的相对路径；
   写入先写临时文件再原子重命名，避免进程中断留下半个 JSON；只接受安全字符，拒绝目录穿越。 */
import fs from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";

const SEG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

function parseKey(key, { allowTrailingSlash = false } = {}) {
  if (typeof key !== "string" || !key || key.length > 512) throw new Error("非法的存储键");
  if (key.includes("\\") || key.includes("\0")) throw new Error("非法的存储键");
  let k = key;
  if (allowTrailingSlash && k.endsWith("/")) k = k.slice(0, -1);
  if (!k) throw new Error("非法的存储键");
  const parts = k.split("/");
  for (const p of parts) {
    if (!SEG_RE.test(p)) throw new Error("非法的存储键");
  }
  return parts;
}

export function fileDb(dir) {
  const root = path.resolve(dir);

  function resolveKey(key) {
    const parts = parseKey(key);
    const full = path.resolve(root, ...parts);
    if (!full.startsWith(root + path.sep)) throw new Error("非法的存储键");
    return full;
  }

  async function get(key, opts) {
    const file = resolveKey(key);
    let raw;
    try {
      raw = await fs.readFile(file, "utf8");
    } catch (err) {
      if (err.code === "ENOENT" || err.code === "ENOTDIR") return null;
      throw err;
    }
    if (opts && opts.type === "json") return JSON.parse(raw);
    return raw;
  }

  async function writeAtomic(file, data) {
    await fs.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
    try {
      await fs.writeFile(tmp, data, "utf8");
      await fs.rename(tmp, file);
    } catch (err) {
      await fs.rm(tmp, { force: true }).catch(() => {});
      throw err;
    }
  }

  async function setJSON(key, value) {
    await writeAtomic(resolveKey(key), JSON.stringify(value));
  }

  async function set(key, value) {
    await writeAtomic(resolveKey(key), typeof value === "string" ? value : String(value));
  }

  async function deleteKey(key) {
    const file = resolveKey(key);
    try {
      await fs.unlink(file);
    } catch (err) {
      if (err.code !== "ENOENT") throw err;
    }
    // 不清理空目录：与并发写入同一目录的请求竞争时可能误删刚建好的目录，空目录本身无害
  }

  async function walk(dir, keyPrefix, out) {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch (err) {
      if (err.code === "ENOENT" || err.code === "ENOTDIR") return;
      throw err;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.name.endsWith(".tmp")) continue;
      const full = path.join(dir, entry.name);
      const key = keyPrefix + entry.name;
      if (entry.isDirectory()) await walk(full, key + "/", out);
      else if (entry.isFile()) out.push(key);
    }
  }

  async function list({ prefix = "" } = {}) {
    let baseDir = root;
    let baseKey = "";
    let filter = "";
    if (prefix) {
      if (typeof prefix !== "string" || prefix.length > 512) throw new Error("非法的存储键");
      const hasSlash = prefix.endsWith("/");
      const parts = parseKey(prefix, { allowTrailingSlash: true });
      if (hasSlash) {
        baseDir = path.resolve(root, ...parts);
        baseKey = parts.join("/") + "/";
        filter = baseKey;
      } else {
        baseDir = parts.length > 1 ? path.resolve(root, ...parts.slice(0, -1)) : root;
        baseKey = parts.length > 1 ? parts.slice(0, -1).join("/") + "/" : "";
        filter = parts.join("/");
      }
      if (!baseDir.startsWith(root) || (baseDir !== root && !baseDir.startsWith(root + path.sep))) {
        throw new Error("非法的存储键");
      }
    }
    const keys = [];
    await walk(baseDir, baseKey, keys);
    const out = (filter ? keys.filter((k) => k.startsWith(filter)) : keys).sort();
    return { blobs: out.map((key) => ({ key })) };
  }

  return { root, get, setJSON, set, delete: deleteKey, list };
}
