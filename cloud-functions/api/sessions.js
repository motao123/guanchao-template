import { getDb, getSite, json, adminDenied, SITE_RE, dateKeyInTz, DEFAULT_TZ, sameSecret } from "./_core.js";
import { recentSessions } from "./_agg.js";
import { verifyShare } from "./_share.js";

/* 观潮 · 最近会话：GET /api/sessions?site=<id>[&share=<只读分享令牌>][&fresh=1]
   只读当天原始明细，按访客 30 分钟会话分组，返回最新最多 12 个会话（不包含访客哈希与 IP）。
   鉴权与 /api/stats 一致：公开站点免登录；私有站点需会话 token（Authorization: Bearer）或该站点的只读分享令牌。 */

export async function onRequestGet({ request, env }) {
  try {
    const url = new URL(request.url);
    const siteId = String(url.searchParams.get("site") || "").toLowerCase();
    if (!SITE_RE.test(siteId)) return json({ ok: false, error: "缺少合法的 site 参数。" }, 400);
    const db = getDb();
    const site = await getSite(db, siteId);
    if (!site) return json({ ok: false, error: "没有找到这个站点。" }, 404);
    if (!site.public) {
      const share = String(url.searchParams.get("share") || request.headers.get("x-share-token") || "").trim();
      const apiKey = String(url.searchParams.get("key") || request.headers.get("x-api-key") || "").trim();
      let allowed = false;
      if (share) allowed = await verifyShare(db, site.id, share, Date.now());
      if (!allowed && apiKey && site.apiKey && sameSecret(apiKey, site.apiKey)) allowed = true;
      if (!allowed) {
        const denied = await adminDenied(request, env);
        if (denied) return json({ ok: false, error: share ? "分享链接无效或已过期。" : apiKey ? "API 密钥无效或已撤销。" : denied }, 401);
      }
    }
    const now = Date.now();
    const fresh = url.searchParams.get("fresh") === "1";
    const sessions = await recentSessions(db, site, now, { fresh });
    return json({
      ok: true,
      today: dateKeyInTz(now, site.tz || DEFAULT_TZ),
      sessions,
      generatedAt: Date.now(),
    });
  } catch (err) {
    return json({ ok: false, error: "读取会话失败，请稍后再试。" }, 500);
  }
}
