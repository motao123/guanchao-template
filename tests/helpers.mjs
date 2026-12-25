/* 观潮 · 测试公共夹具：内存 Blob 与请求构造（不依赖 EdgeOne 运行时） */

export function memoryDb(seed = {}) {
  const store = new Map(Object.entries(seed).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]));
  const db = {
    store,
    ops: { get: 0, set: 0, del: 0, list: 0 },
    async get(key, opts) {
      db.ops.get++;
      if (!store.has(key)) return null;
      const raw = store.get(key);
      return opts && opts.type === "json" ? JSON.parse(raw) : raw;
    },
    async setJSON(key, value) {
      db.ops.set++;
      store.set(key, JSON.stringify(value));
    },
    async set(key, value) {
      db.ops.set++;
      store.set(key, String(value));
    },
    async delete(key) {
      db.ops.del++;
      store.delete(key);
    },
    async list({ prefix = "" } = {}) {
      db.ops.list++;
      const keys = [...store.keys()].filter((k) => k.startsWith(prefix)).sort();
      return { blobs: keys.map((key) => ({ key })) };
    },
  };
  return db;
}

let ipSeq = 0;
export function makeRequest(url, { method = "POST", body, token, headers, ip } = {}) {
  const h = new Headers(headers || {});
  if (body !== undefined && !h.has("content-type")) h.set("content-type", "application/json");
  if (token) h.set("authorization", "Bearer " + token);
  if (!h.has("eo-connecting-ip")) h.set("eo-connecting-ip", ip || `10.9.1.${(++ipSeq) % 240 + 1}`);
  const payload = body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body);
  return new Request(url, { method, headers: h, body: payload });
}

export const UA_CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
