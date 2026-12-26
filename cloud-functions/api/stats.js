import { getDb, getSite, json, adminDenied, publicSite, SITE_RE, clientIp, corsAllowed, sameSecret } from "./_core.js";
import { buildStats, RANGE_DAYS_MAX } from "./_agg.js";
import { verifyShare } from "./_share.js";
import { maybeNotify } from "./_notify.js";

/* 观潮 · 看板数据：GET /api/stats?site=<id>&days=1|7|30|90[&from=YYYY-MM-DD&to=YYYY-MM-DD][&share=<只读分享令牌>]
   公开站点（public:true）不登录也能看；其余站点需会话 token（Authorization: Bearer）或该站点的只读分享令牌（query share / 请求头 X-Share-Token）。
   传 from / to 时按自定义区间统计（最多 90 天），此时 days 由区间跨度决定；可选 cmpFrom / cmpTo 指定任意对比区间（最多 90 天、不晚于今天），不传则对比紧邻前一段。
   站点配置 cors 时，白名单内的 Origin 可跨域读取（含 OPTIONS 预检）；同一实例内每个 IP 每分钟最多 240 次统计读取。 */

function withCors(res, origin) {
  if (!origin) return res;
  const headers = new Headers(res.headers);
  headers.set("Access-Control-Allow-Origin", origin);
  headers.set("Vary", "Origin");
  headers.set("Access-Control-Expose-Headers", "Content-Type");
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

const buckets = new Map();
function throttled(ip, now) {
  if (!ip) return false;
  let b = buckets.get(ip);
  if (!b || now - b.at > 60 * 1000) {
    b = { at: now, n: 0 };
    buckets.set(ip, b);
    if (buckets.size > 4000) {
      for (const [k, v] of buckets) if (now - v.at > 120 * 1000) buckets.delete(k);
      if (buckets.size > 4000) buckets.clear();
    }
  }
  b.n += 1;
  return b.n > 240;
}

export async function onRequestOptions({ request }) {
  try {
    const url = new URL(request.url);
    const siteId = String(url.searchParams.get("site") || "").toLowerCase();
    if (!SITE_RE.test(siteId)) return new Response(null, { status: 403, headers: { "Cache-Control": "no-store" } });
    const site = await getSite(getDb(), siteId);
    const origin = corsAllowed(site, request.headers.get("origin") || "");
    if (!origin) return new Response(null, { status: 403, headers: { "Cache-Control": "no-store" } });
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "GET, OPTIONS",
        "Access-Control-Allow-Headers": "Authorization, X-Share-Token, X-API-Key, Content-Type",
        "Access-Control-Max-Age": "600",
        "Vary": "Origin",
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return new Response(null, { status: 403, headers: { "Cache-Control": "no-store" } });
  }
}

export async function onRequestGet({ request, env }) {
  try {
    const url = new URL(request.url);
    const siteId = String(url.searchParams.get("site") || "").toLowerCase();
    if (!SITE_RE.test(siteId)) return json({ ok: false, error: "缺少合法的 site 参数。" }, 400);

    const now = Date.now();
    if (throttled(clientIp(request), now)) return json({ ok: false, error: "请求太频繁，请稍后再试。" }, 429);

    const db = getDb();
    const site = await getSite(db, siteId);
    if (!site) return json({ ok: false, error: "没有找到这个站点。" }, 404);

    const origin = corsAllowed(site, request.headers.get("origin") || "");
    const send = (data, status = 200) => withCors(json(data, status), origin);

    if (!site.public) {
      const share = String(url.searchParams.get("share") || request.headers.get("x-share-token") || "").trim();
      // 只读 API 密钥：管理端在「分享与只读 API」里生成，只对所属站点有效
      const apiKey = String(url.searchParams.get("key") || request.headers.get("x-api-key") || "").trim();
      let allowed = false;
      if (share) allowed = await verifyShare(db, site.id, share, now);
      if (!allowed && apiKey && site.apiKey && sameSecret(apiKey, site.apiKey)) allowed = true;
      if (!allowed) {
        const denied = await adminDenied(request, env);
        if (denied) {
          const msg = share ? "分享链接无效或已过期。" : apiKey ? "API 密钥无效或已撤销。" : denied;
          return send({ ok: false, error: msg }, 401);
        }
      }
    }

    let days = parseInt(url.searchParams.get("days") || "7", 10);
    if (!Number.isFinite(days)) days = 7;
    days = Math.max(1, Math.min(RANGE_DAYS_MAX, days));
    const from = String(url.searchParams.get("from") || "");
    const to = String(url.searchParams.get("to") || "");
    const cmpFrom = String(url.searchParams.get("cmpFrom") || "");
    const cmpTo = String(url.searchParams.get("cmpTo") || "");

    const fresh = url.searchParams.get("fresh") === "1";
    const data = await buildStats(db, site, days, now, { fresh, from, to, cmpFrom, cmpTo });
    // 站点配置了异常提醒 Webhook 时顺带检查一次（内部有实例节流与当天去重，不会重复推送）
    if (site.hook && site.hook.url) await maybeNotify(db, site, data, now).catch(() => 0);
    return send({
      ok: true,
      site: publicSite(site),
      ...data,
      generatedAt: Date.now(),
    });
  } catch (err) {
    return json({ ok: false, error: "读取统计失败，请稍后再试。" }, 500);
  }
}
