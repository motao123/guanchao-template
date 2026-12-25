import { getDb, getSite, json, adminDenied, publicSite, SITE_RE } from "./_core.js";
import { buildStats, RANGE_DAYS_MAX } from "./_agg.js";

/* 观潮 · 看板数据：GET /api/stats?site=<id>&days=1|7|30
   公开站点（public:true）不登录也能看；其余站点需在 Authorization: Bearer <会话 token> 里带上登录后的 token */

export async function onRequestGet({ request, env }) {
  try {
    const url = new URL(request.url);
    const siteId = String(url.searchParams.get("site") || "").toLowerCase();
    if (!SITE_RE.test(siteId)) return json({ ok: false, error: "缺少合法的 site 参数。" }, 400);

    const db = getDb();
    const site = await getSite(db, siteId);
    if (!site) return json({ ok: false, error: "没有找到这个站点。" }, 404);

    if (!site.public) {
      const denied = await adminDenied(request, env);
      if (denied) return json({ ok: false, error: denied }, 401);
    }

    let days = parseInt(url.searchParams.get("days") || "7", 10);
    if (!Number.isFinite(days)) days = 7;
    days = Math.max(1, Math.min(RANGE_DAYS_MAX, days));

    const fresh = url.searchParams.get("fresh") === "1";
    const data = await buildStats(db, site, days, Date.now(), { fresh });
    return json({
      ok: true,
      site: publicSite(site),
      days,
      ...data,
      generatedAt: Date.now(),
    });
  } catch (err) {
    return json({ ok: false, error: "读取统计失败，请稍后再试。" }, 500);
  }
}
