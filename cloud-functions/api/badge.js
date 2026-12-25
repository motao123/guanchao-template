import { getDb, getSite, json, SITE_RE, clientIp } from "./_core.js";
import { buildStats } from "./_agg.js";
import { verifyShare } from "./_share.js";

/* 观潮 · 公开数据徽标：GET /api/badge?site=<id>&days=1|7|30&metric=uv|pv|sessions[&share=<只读分享令牌>]
   返回 SVG 小徽标（左：观潮 · 近 7 天访客；右：数值），可放在网站页脚。
   公开站点直接可读；私有站点需要该站点的有效分享令牌。同一实例每 IP 每分钟最多 120 次。 */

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
  return b.n > 120;
}

function escXml(s) {
  return String(s).replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" }[c]));
}

function textWidth(s) {
  let w = 0;
  for (const ch of String(s)) w += ch.charCodeAt(0) > 255 ? 12 : 6.8;
  return Math.ceil(w);
}

export function badgeSvg(label, value) {
  const h = 20;
  const pad = 8;
  const lw = Math.max(34, textWidth(label) + pad * 2);
  const vw = Math.max(28, textWidth(value) + pad * 2);
  const w = lw + vw;
  const lx = (lw / 2).toFixed(1);
  const vx = (lw + vw / 2).toFixed(1);
  const text = (x, s) => `<text x="${x}" y="14">${escXml(s)}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${escXml(label + " " + value)}"><rect width="${w}" height="${h}" rx="3" fill="#0E4C66"/><rect x="${lw}" width="${vw}" height="${h}" rx="3" fill="#17879B"/><rect x="${lw - 3}" width="4" height="${h}" fill="#17879B"/><rect width="${w}" height="${h}" rx="3" fill="#000" fill-opacity="0.04"/><g fill="#FFFFFF" font-family="-apple-system,'PingFang SC','Microsoft YaHei',sans-serif" font-size="11" font-weight="600" text-anchor="middle">${text(lx, label)}${text(vx, value)}</g></svg>`;
}

const DAY_LABEL = { 1: "今日", 7: "近 7 天", 30: "近 30 天" };
const METRIC_LABEL = { uv: "访客", pv: "浏览", sessions: "访问" };

export async function onRequestGet({ request }) {
  try {
    const url = new URL(request.url);
    const siteId = String(url.searchParams.get("site") || "").toLowerCase();
    if (!SITE_RE.test(siteId)) return json({ ok: false, error: "缺少合法的 site 参数。" }, 400);
    const now = Date.now();
    if (throttled(clientIp(request), now)) return json({ ok: false, error: "请求太频繁，请稍后再试。" }, 429);

    const db = getDb();
    const site = await getSite(db, siteId);
    if (!site) return json({ ok: false, error: "没有找到这个站点。" }, 404);
    if (!site.public) {
      const share = String(url.searchParams.get("share") || request.headers.get("x-share-token") || "").trim();
      const ok = share ? await verifyShare(db, site.id, share, now) : false;
      if (!ok) return json({ ok: false, error: "这个站点未公开，请使用有效的分享令牌。" }, 401);
    }

    const d = parseInt(url.searchParams.get("days") || "7", 10);
    const days = DAY_LABEL[d] ? d : 7;
    const m = String(url.searchParams.get("metric") || "uv");
    const metric = METRIC_LABEL[m] ? m : "uv";

    const data = await buildStats(db, site, days, now);
    const value = Math.max(0, Math.round((data.range && data.range[metric]) || 0));
    const label = `观潮 · ${DAY_LABEL[days]}${METRIC_LABEL[metric]}`;
    return new Response(badgeSvg(label, String(value)), {
      status: 200,
      headers: {
        "Content-Type": "image/svg+xml; charset=utf-8",
        "Cache-Control": "public, max-age=60",
        "Access-Control-Allow-Origin": "*",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    return json({ ok: false, error: "生成徽标失败，请稍后再试。" }, 500);
  }
}
