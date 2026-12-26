import { randomBytes } from "node:crypto";
import {
  getDb,
  json,
  adminDenied,
  getSite,
  siteKey,
  dropSiteCache,
  parseDomains,
  parseExclude,
  parseGoal,
  parseGoals,
  parseLabels,
  parseGroups,
  parseFunnel,
  parseFunnelMode,
  funnelModeOf,
  parseRetention,
  parseCors,
  parseNotes,
  parseViews,
  parseHook,
  publicSite,
  validTz,
  DEFAULT_TZ,
  SITE_RE,
} from "./_core.js";
import { dropLiveCache, dropPurgeCache, purgeExpired } from "./_agg.js";
import { listShares, createShare, updateShareDays, deleteShare, publicShare, removeSiteShares, SHARE_RE, cleanShareDays, cleanShareLabel, shareKey } from "./_share.js";
import { sendTestWebhook, sendReport, dropNotifyCache } from "./_notify.js";

/* 观潮 · 管理接口：POST /api/admin，需 Authorization: Bearer <会话 token>
   action: sites.list / sites.create / sites.update / sites.clear / sites.delete / debug */

async function cleanupPrefix(db, prefix) {
  try {
    const { blobs } = await db.list({ prefix, consistency: "strong" });
    const keys = blobs.map((b) => b.key);
    const BATCH = 20;
    for (let i = 0; i < keys.length; i += BATCH) {
      await Promise.all(keys.slice(i, i + BATCH).map((k) => db.delete(k).catch(() => null)));
    }
    return keys.length;
  } catch (err) {
    return 0;
  }
}

async function listSites(db) {
  const { blobs } = await db.list({ prefix: "meta/site/", consistency: "strong" });
  const keys = blobs.map((b) => b.key).filter((k) => k.endsWith(".json"));
  const rows = [];
  for (let i = 0; i < keys.length; i += 12) {
    const batch = await Promise.all(
      keys.slice(i, i + 12).map((k) => db.get(k, { type: "json", consistency: "strong" }).catch(() => null))
    );
    for (const s of batch) {
      if (!s || typeof s !== "object" || !s.id) continue;
      // Webhook 地址与只读 API 密钥只在管理接口返回（不放进 publicSite，避免公开看板泄露）
      rows.push({
        ...publicSite(s),
        webhook: s.hook && s.hook.url ? { url: s.hook.url, type: s.hook.type || "auto" } : null,
        apiKey: typeof s.apiKey === "string" ? s.apiKey : "",
        apiKeyAt: Number(s.apiKeyAt) || 0,
      });
    }
  }
  rows.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  return rows;
}

function cleanName(raw) {
  const s = String(raw == null ? "" : raw).replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return s.slice(0, 40);
}

export async function onRequestPost({ request, env }) {
  let body = {};
  try {
    body = await request.json();
  } catch (err) {
    body = {};
  }
  if (!body || typeof body !== "object") body = {};

  const denied = await adminDenied(request, env, body.token);
  if (denied) return json({ ok: false, error: denied }, 401);

  const db = getDb();
  const action = String(body.action || "");
  const now = Date.now();

  try {
    if (action === "sites.list") {
      return json({ ok: true, sites: await listSites(db) });
    }

    if (action === "sites.create") {
      const id = String(body.id || "").trim().toLowerCase();
      if (!SITE_RE.test(id)) {
        return json({ ok: false, error: "站点编号需为 2–24 位小写字母、数字或短横线，且首尾不能是短横线。" }, 400);
      }
      const name = cleanName(body.name);
      if (!name) return json({ ok: false, error: "请填写站点名称。" }, 400);
      const domains = parseDomains(body.domains);
      if (!domains.length) return json({ ok: false, error: "至少填写一个允许的域名（例如 tools.imotao.com）。" }, 400);
      const tz = validTz(body.tz) ? body.tz : DEFAULT_TZ;
      const existing = await db.get(siteKey(id), { type: "json", consistency: "strong" }).catch(() => null);
      if (existing) return json({ ok: false, error: `站点编号「${id}」已被使用。` }, 409);
      const exclude = parseExclude(body.exclude);
      const goals = parseGoals(body.goals !== undefined ? body.goals : body.goal);
      const goal = goals[0] || "";
      const labels = parseLabels(body.labels);
      const groups = parseGroups(body.groups);
      const funnel = parseFunnel(body.funnel);
      const retention = parseRetention(body.retention);
      const cors = parseCors(body.cors);
      const notes = parseNotes(body.notes);
      const views = parseViews(body.views);
      let hook = null;
      const hookRaw = String(body.webhookUrl == null ? "" : body.webhookUrl).trim();
      if (hookRaw) {
        hook = parseHook(hookRaw, body.webhookType);
        if (!hook) return json({ ok: false, error: "Webhook 地址需为 https:// 开头的公网地址。" }, 400);
      }
      const site = { id, name, domains, tz, public: !!body.public, exclude, goal, goals, labels, groups, funnel, funnelMode: parseFunnelMode(body.funnelMode, body.funnelFlex), retention, cors, notes, views, createdAt: now, updatedAt: now };
      if (hook) site.hook = hook;
      await db.setJSON(siteKey(id), site);
      dropSiteCache(id);
      return json({ ok: true, site: publicSite(site) });
    }

    if (action === "sites.update") {
      const id = String(body.id || "").trim().toLowerCase();
      const existing = await getSite(db, id, { refresh: true });
      if (!existing) return json({ ok: false, error: "没有找到这个站点。" }, 404);
      const next = { ...existing, updatedAt: now };
      if (body.name !== undefined) {
        const name = cleanName(body.name);
        if (!name) return json({ ok: false, error: "站点名称不能为空。" }, 400);
        next.name = name;
      }
      if (body.domains !== undefined) {
        const domains = parseDomains(body.domains);
        if (!domains.length) return json({ ok: false, error: "至少保留一个允许的域名。" }, 400);
        next.domains = domains;
      }
      if (body.tz !== undefined) {
        if (!validTz(body.tz)) return json({ ok: false, error: "时区写法不对，例如 Asia/Shanghai。" }, 400);
        next.tz = body.tz;
      }
      if (body.public !== undefined) next.public = !!body.public;
      if (body.exclude !== undefined) next.exclude = parseExclude(body.exclude);
      if (body.goals !== undefined || body.goal !== undefined) {
        const goals = parseGoals(body.goals !== undefined ? body.goals : body.goal);
        next.goals = goals;
        next.goal = goals[0] || "";
      }
      if (body.labels !== undefined) next.labels = parseLabels(body.labels);
      if (body.groups !== undefined) next.groups = parseGroups(body.groups);
      if (body.funnel !== undefined) next.funnel = parseFunnel(body.funnel);
      if (body.funnelMode !== undefined) next.funnelMode = parseFunnelMode(body.funnelMode);
      else if (body.funnelFlex !== undefined) next.funnelMode = body.funnelFlex ? "flex" : "order";
      else next.funnelMode = funnelModeOf(existing);
      delete next.funnelFlex;
      if (body.retention !== undefined) next.retention = parseRetention(body.retention);
      if (body.cors !== undefined) next.cors = parseCors(body.cors);
      if (body.notes !== undefined) next.notes = parseNotes(body.notes);
      if (body.views !== undefined) next.views = parseViews(body.views);
      if (body.webhookUrl !== undefined) {
        const raw = String(body.webhookUrl == null ? "" : body.webhookUrl).trim();
        if (!raw) {
          delete next.hook;
        } else {
          const hook = parseHook(raw, body.webhookType);
          if (!hook) return json({ ok: false, error: "Webhook 地址需为 https:// 开头的公网地址。" }, 400);
          next.hook = hook;
        }
      } else if (body.webhookType !== undefined && next.hook) {
        const hook = parseHook(next.hook.url, body.webhookType);
        if (hook) next.hook = hook;
      }
      await db.setJSON(siteKey(id), next);
      if (next.retention) await purgeExpired(db, next, now, { force: true }).catch(() => 0);
      dropSiteCache(id);
      dropLiveCache(id);
      dropNotifyCache(id);
      return json({ ok: true, site: publicSite(next) });
    }

    if (action === "sites.clear") {
      const id = String(body.id || "").trim().toLowerCase();
      if (!SITE_RE.test(id)) return json({ ok: false, error: "站点编号不合法。" }, 400);
      const existing = await getSite(db, id, { refresh: true });
      if (!existing) return json({ ok: false, error: "没有找到这个站点。" }, 404);
      // 只清空访问数据（明细、小时缓存、日聚合与提醒去重记录），保留站点配置与只读分享令牌
      dropLiveCache(id);
      dropPurgeCache(id);
      dropNotifyCache(id);
      await db.delete(`meta/notify/${id}.json`).catch(() => null);
      const removed = {
        events: await cleanupPrefix(db, `ev/${id}/`),
        hours: await cleanupPrefix(db, `hour/${id}/`),
        days: await cleanupPrefix(db, `agg/${id}/`),
      };
      return json({ ok: true, id, removed });
    }

    if (action === "sites.delete") {
      const id = String(body.id || "").trim().toLowerCase();
      if (!SITE_RE.test(id)) return json({ ok: false, error: "站点编号不合法。" }, 400);
      const existing = await getSite(db, id, { refresh: true });
      if (!existing) return json({ ok: false, error: "没有找到这个站点。" }, 404);
      await db.delete(siteKey(id)).catch(() => null);
      dropSiteCache(id);
      dropLiveCache(id);
      dropPurgeCache(id);
      dropNotifyCache(id);
      await db.delete(`meta/notify/${id}.json`).catch(() => null);
      const removed = {
        events: await cleanupPrefix(db, `ev/${id}/`),
        hours: await cleanupPrefix(db, `hour/${id}/`),
        days: await cleanupPrefix(db, `agg/${id}/`),
        shares: await removeSiteShares(db, id).catch(() => 0),
      };
      return json({ ok: true, id, removed });
    }

    if (action === "apikey.reset") {
      const id = String(body.site || "").trim().toLowerCase();
      if (!SITE_RE.test(id)) return json({ ok: false, error: "站点编号不合法。" }, 400);
      const site = await getSite(db, id, { refresh: true });
      if (!site) return json({ ok: false, error: "没有找到这个站点。" }, 404);
      const apiKey = "gck_" + randomBytes(16).toString("hex");
      const next = { ...site, apiKey, apiKeyAt: now, updatedAt: now };
      await db.setJSON(siteKey(id), next);
      dropSiteCache(id);
      return json({ ok: true, apiKey, apiKeyAt: now });
    }

    if (action === "apikey.revoke") {
      const id = String(body.site || "").trim().toLowerCase();
      if (!SITE_RE.test(id)) return json({ ok: false, error: "站点编号不合法。" }, 400);
      const site = await getSite(db, id, { refresh: true });
      if (!site) return json({ ok: false, error: "没有找到这个站点。" }, 404);
      const next = { ...site, updatedAt: now };
      delete next.apiKey;
      delete next.apiKeyAt;
      await db.setJSON(siteKey(id), next);
      dropSiteCache(id);
      return json({ ok: true });
    }

    if (action === "shares.list") {
      const id = String(body.site || "").trim().toLowerCase();
      if (!SITE_RE.test(id)) return json({ ok: false, error: "站点编号不合法。" }, 400);
      const site = await getSite(db, id, { refresh: true });
      if (!site) return json({ ok: false, error: "没有找到这个站点。" }, 404);
      return json({
        ok: true,
        shares: await listShares(db, site.id, now),
        apiKey: typeof site.apiKey === "string" ? site.apiKey : "",
        apiKeyAt: Number(site.apiKeyAt) || 0,
      });
    }

    if (action === "shares.create") {
      const id = String(body.site || "").trim().toLowerCase();
      if (!SITE_RE.test(id)) return json({ ok: false, error: "站点编号不合法。" }, 400);
      const site = await getSite(db, id, { refresh: true });
      if (!site) return json({ ok: false, error: "没有找到这个站点。" }, 404);
      const rec = await createShare(db, site.id, body.days, now, body.label);
      return json({ ok: true, share: publicShare(rec, now) });
    }

    if (action === "shares.update") {
      const id = String(body.site || "").trim().toLowerCase();
      if (!SITE_RE.test(id)) return json({ ok: false, error: "站点编号不合法。" }, 400);
      const site = await getSite(db, id, { refresh: true });
      if (!site) return json({ ok: false, error: "没有找到这个站点。" }, 404);
      if (body.days === undefined) return json({ ok: false, error: "请选择新的有效期。" }, 400);
      const share = await updateShareDays(db, site.id, body.token, body.days, now);
      if (!share) return json({ ok: false, error: "没有找到这条分享链接。" }, 404);
      return json({ ok: true, share });
    }

    if (action === "shares.delete") {
      const id = String(body.site || "").trim().toLowerCase();
      if (!SITE_RE.test(id)) return json({ ok: false, error: "站点编号不合法。" }, 400);
      const site = await getSite(db, id, { refresh: true });
      if (!site) return json({ ok: false, error: "没有找到这个站点。" }, 404);
      const done = await deleteShare(db, site.id, body.token);
      if (!done) return json({ ok: false, error: "没有找到这条分享链接。" }, 404);
      return json({ ok: true });
    }

    if (action === "hook.test") {
      const id = String(body.site || "").trim().toLowerCase();
      const site = SITE_RE.test(id) ? await getSite(db, id) : null;
      const hook = parseHook(body.url, body.type);
      if (!hook) return json({ ok: false, error: "Webhook 地址需为 https:// 开头的公网地址。" }, 400);
      const target = site || { id: id || "site", name: cleanName(body.name) || id || "站点" };
      const res = await sendTestWebhook(target, hook);
      if (!res.ok) return json({ ok: false, error: "测试推送失败：" + (res.error || "目标没有返回成功") }, 502);
      return json({ ok: true, type: res.type, status: res.status });
    }

    if (action === "hook.report") {
      const id = String(body.site || "").trim().toLowerCase();
      if (!SITE_RE.test(id)) return json({ ok: false, error: "站点编号不合法。" }, 400);
      const site = await getSite(db, id, { refresh: true });
      if (!site) return json({ ok: false, error: "没有找到这个站点。" }, 404);
      if (!site.hook || !site.hook.url) return json({ ok: false, error: "站点还没有配置 Webhook 地址，请先到站点设置里填写。" }, 400);
      const text = String(body.text || "").slice(0, 8000);
      if (!text.trim()) return json({ ok: false, error: "报告内容为空。" }, 400);
      const res = await sendReport(site, body.title, text);
      if (!res.ok) return json({ ok: false, error: "推送失败：" + (res.error || "目标没有返回成功") }, 502);
      return json({ ok: true, type: res.type, status: res.status });
    }

    if (action === "backup.export") {
      const sites = [];
      const sl = await db.list({ prefix: "meta/site/", consistency: "strong" }).catch(() => ({ blobs: [] }));
      const siteKeys = sl.blobs.map((b) => b.key).filter((k) => k.endsWith(".json"));
      for (let i = 0; i < siteKeys.length; i += 12) {
        const batch = await Promise.all(siteKeys.slice(i, i + 12).map((k) => db.get(k, { type: "json", consistency: "strong" }).catch(() => null)));
        for (const s of batch) if (s && typeof s === "object" && s.id) sites.push(s);
      }
      sites.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      const shares = [];
      const shl = await db.list({ prefix: "meta/share/", consistency: "strong" }).catch(() => ({ blobs: [] }));
      const shareKeys = shl.blobs.map((b) => b.key).filter((k) => k.endsWith(".json"));
      for (let i = 0; i < shareKeys.length; i += 20) {
        const batch = await Promise.all(shareKeys.slice(i, i + 20).map((k) => db.get(k, { type: "json", consistency: "strong" }).catch(() => null)));
        for (const rec of batch) if (rec && typeof rec === "object" && SHARE_RE.test(rec.token || "")) shares.push(rec);
      }
      return json({ ok: true, data: { version: 1, exportedAt: now, sites, shares } });
    }

    if (action === "backup.import") {
      let data = body.data;
      if (typeof data === "string") {
        try {
          data = JSON.parse(data);
        } catch (err) {
          return json({ ok: false, error: "备份文件不是合法的 JSON。" }, 400);
        }
      }
      if (!data || typeof data !== "object" || Array.isArray(data)) return json({ ok: false, error: "备份文件格式不正确。" }, 400);
      const rawSites = Array.isArray(data.sites) ? data.sites.slice(0, 100) : [];
      const rawShares = Array.isArray(data.shares) ? data.shares.slice(0, 500) : [];
      let sitesOk = 0;
      let skipped = 0;
      const importedIds = new Set();
      for (const raw of rawSites) {
        if (!raw || typeof raw !== "object") { skipped += 1; continue; }
        const id = String(raw.id || "").trim().toLowerCase();
        if (!SITE_RE.test(id)) { skipped += 1; continue; }
        const domains = parseDomains(raw.domains);
        if (!domains.length) { skipped += 1; continue; }
        const goals = parseGoals(raw.goals !== undefined ? raw.goals : raw.goal);
        const hook = raw.hook && raw.hook.url ? parseHook(raw.hook.url, raw.hook.type) : null;
        const site = {
          id,
          name: cleanName(raw.name) || id,
          domains,
          tz: raw.tz && validTz(raw.tz) ? raw.tz : DEFAULT_TZ,
          public: !!raw.public,
          exclude: parseExclude(raw.exclude),
          goal: goals[0] || "",
          goals,
          labels: parseLabels(raw.labels),
          funnel: parseFunnel(raw.funnel),
          funnelMode: parseFunnelMode(raw.funnelMode, raw.funnelFlex),
          retention: parseRetention(raw.retention),
          cors: parseCors(raw.cors),
          notes: parseNotes(raw.notes),
          views: parseViews(raw.views),
          groups: parseGroups(raw.groups),
          createdAt: Number(raw.createdAt) || now,
          updatedAt: Number(raw.updatedAt) || now,
        };
        if (hook) site.hook = hook;
        // 只读 API 密钥随备份一起保留（格式不合法则忽略）
        if (/^gck_[a-f0-9]{32}$/.test(String(raw.apiKey || ""))) {
          site.apiKey = raw.apiKey;
          site.apiKeyAt = Number(raw.apiKeyAt) || now;
        }
        await db.setJSON(siteKey(id), site);
        importedIds.add(id);
        sitesOk += 1;
      }
      let sharesOk = 0;
      for (const raw of rawShares) {
        if (!raw || typeof raw !== "object") { skipped += 1; continue; }
        const token = String(raw.token || "");
        const siteId = String(raw.site || "").trim().toLowerCase();
        if (!SHARE_RE.test(token) || !SITE_RE.test(siteId)) { skipped += 1; continue; }
        const exists = importedIds.has(siteId) || !!(await getSite(db, siteId, { refresh: true }));
        if (!exists) { skipped += 1; continue; }
        const rec = {
          token,
          site: siteId,
          days: cleanShareDays(raw.days),
          label: cleanShareLabel(raw.label),
          createdAt: Number(raw.createdAt) || now,
          expiresAt: Number(raw.expiresAt) || 0,
          lastUsedAt: Number(raw.lastUsedAt) || 0,
        };
        await db.setJSON(shareKey(token), rec);
        sharesOk += 1;
      }
      for (const id of importedIds) dropSiteCache(id);
      dropLiveCache();
      dropNotifyCache();
      return json({ ok: true, sites: sitesOk, shares: sharesOk, skipped });
    }

    if (action === "debug") {
      const names = [];
      const interesting = {};
      for (const [k, v] of request.headers.entries()) {
        names.push(k);
        if (/ip|country|region|geo|city|province|purpose/i.test(k)) {
          if (typeof v === "string") interesting[k] = v.slice(0, 200);
          else {
            let jsonStr = "";
            try { jsonStr = JSON.stringify(v); } catch (err) { jsonStr = String(v); }
            interesting[k] = { type: typeof v, keys: v && typeof v === "object" ? Object.keys(v) : undefined, json: String(jsonStr).slice(0, 300), str: String(v).slice(0, 200) };
          }
        }
      }
      let eo = null;
      try {
        const e = request.eo;
        if (e) {
          let geo = null;
          try { geo = e.geo ? JSON.parse(JSON.stringify(e.geo)) : null; } catch (err) { geo = String(e.geo); }
          eo = { keys: Object.keys(e), geo };
        }
      } catch (err) {
        eo = { error: String(err) };
      }
      return json({ ok: true, headerNames: names.sort(), interesting, eo });
    }

    return json({ ok: false, error: "不支持的操作。" }, 400);
  } catch (err) {
    return json({ ok: false, error: "操作失败，请稍后再试。" }, 500);
  }
}

export async function onRequestGet() {
  return json({ ok: false, error: "管理接口只接受 POST。" }, 405);
}
