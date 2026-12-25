import { randomBytes } from "node:crypto";

/* 观潮 · 只读分享令牌：meta/share/<token>.json
   令牌只授予单个站点的只读看板与 /api/stats 读取权限，不含站点管理与写权限。 */

export const SHARE_RE = /^st_[a-z0-9]{24}$/;
export const SHARE_DAYS = [0, 7, 30, 90, 365];
export const SHARE_LIST_MAX = 50;

export function shareKey(token) {
  return `meta/share/${token}.json`;
}

export function newShareToken() {
  return "st_" + randomBytes(12).toString("hex");
}

export function cleanShareDays(v) {
  const n = Number(v);
  return SHARE_DAYS.includes(n) ? n : 30;
}

export function publicShare(rec, now = Date.now()) {
  return {
    token: rec.token,
    site: rec.site,
    days: rec.days || 0,
    createdAt: rec.createdAt || 0,
    expiresAt: rec.expiresAt || 0,
    expired: !!(rec.expiresAt && now > rec.expiresAt),
  };
}

export async function createShare(db, siteId, days, now = Date.now()) {
  const token = newShareToken();
  const d = cleanShareDays(days);
  const rec = {
    token,
    site: siteId,
    days: d,
    createdAt: now,
    expiresAt: d ? now + d * 86400000 : 0,
  };
  await db.setJSON(shareKey(token), rec);
  return rec;
}

export async function getShare(db, token) {
  const t = String(token || "").trim();
  if (!SHARE_RE.test(t)) return null;
  const rec = await db.get(shareKey(t), { type: "json", consistency: "strong" }).catch(() => null);
  if (!rec || typeof rec !== "object" || rec.token !== t) return null;
  return rec;
}

export function shareValid(rec, siteId, now = Date.now()) {
  if (!rec || rec.site !== siteId) return false;
  if (rec.expiresAt && now > rec.expiresAt) return false;
  return true;
}

export async function verifyShare(db, siteId, token, now = Date.now()) {
  return shareValid(await getShare(db, token), siteId, now);
}

export async function listShares(db, siteId, now = Date.now()) {
  const { blobs } = await db.list({ prefix: "meta/share/", consistency: "strong" }).catch(() => ({ blobs: [] }));
  const keys = blobs.map((b) => b.key).filter((k) => k.endsWith(".json"));
  const rows = [];
  for (let i = 0; i < keys.length; i += 20) {
    const batch = await Promise.all(
      keys.slice(i, i + 20).map((k) => db.get(k, { type: "json", consistency: "strong" }).catch(() => null))
    );
    for (const rec of batch) {
      if (rec && typeof rec === "object" && rec.site === siteId && SHARE_RE.test(rec.token || "")) {
        rows.push(publicShare(rec, now));
      }
    }
  }
  rows.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  return rows.slice(0, SHARE_LIST_MAX);
}

export async function deleteShare(db, siteId, token) {
  const rec = await getShare(db, token);
  if (!rec || rec.site !== siteId) return false;
  await db.delete(shareKey(rec.token)).catch(() => null);
  return true;
}

/** 删除站点时一并清掉它的分享令牌 */
export async function removeSiteShares(db, siteId) {
  const { blobs } = await db.list({ prefix: "meta/share/", consistency: "strong" }).catch(() => ({ blobs: [] }));
  const keys = blobs.map((b) => b.key).filter((k) => k.endsWith(".json"));
  let removed = 0;
  for (let i = 0; i < keys.length; i += 20) {
    const batch = keys.slice(i, i + 20);
    const recs = await Promise.all(
      batch.map((k) => db.get(k, { type: "json", consistency: "strong" }).catch(() => null))
    );
    for (let j = 0; j < recs.length; j++) {
      const rec = recs[j];
      if (rec && typeof rec === "object" && rec.site === siteId) {
        await db.delete(batch[j]).catch(() => null);
        removed += 1;
      }
    }
  }
  return removed;
}
