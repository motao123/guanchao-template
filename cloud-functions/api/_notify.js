import { hourInTz } from "./_core.js";

/* 观潮 · 异常提醒 Webhook：把看板上的健康提醒推送到企业微信 / 飞书 / 钉钉 / 通用 JSON Webhook。
   站点配置里的 hook 为 { url, type }，type 为 auto 时按域名自动识别。
   不依赖定时任务：读取看板统计时顺带检查，同一实例 15 分钟最多一次，同一站点同一天同样的提醒只推一次。 */

const NOTIFY_THROTTLE_MS = 15 * 60 * 1000;
const NOTIFY_FETCH_TIMEOUT_MS = 8000;
const notifyAt = new Map();

export function dropNotifyCache(siteId) {
  if (!siteId) notifyAt.clear();
  else notifyAt.delete(siteId);
}

export function detectHookType(url, explicit) {
  if (explicit && explicit !== "auto") return explicit;
  try {
    const h = new URL(url).hostname.toLowerCase();
    if (h === "qyapi.weixin.qq.com") return "wecom";
    if (h === "open.feishu.cn" || h === "open.larksuite.com" || h.endsWith(".feishu.cn")) return "feishu";
    if (h === "oapi.dingtalk.com") return "dingtalk";
  } catch (err) {
    /* ignore */
  }
  return "json";
}

/** 异常判断：与看板上的健康提醒保持一致（昨日无访问 / 流量突变 / 今日疑似中断 / 转化率下滑） */
export function computeAlertsFromStats(data, now = Date.now(), tz = "Asia/Shanghai") {
  const out = [];
  if (!data || typeof data !== "object") return out;
  const days = Number(data.days) || 0;
  const series = Array.isArray(data.series) ? data.series : [];
  const r = data.range || {};
  const prev = data.prev || {};
  const isToday = data.to === data.today;
  if (days >= 2 && series.length >= 2) {
    const y = series[series.length - 2];
    const prior = series.slice(0, -2).slice(-7).map((x) => Number(x.pv) || 0);
    const avg = prior.length ? prior.reduce((a, b) => a + b, 0) / prior.length : 0;
    const yPv = Number(y.pv) || 0;
    if (avg >= 3 && yPv === 0) {
      out.push({ level: "bad", text: `昨日（${y.d}）没有访问记录，采集可能中断` });
    } else if (avg >= 10 && yPv >= avg * 3) {
      out.push({ level: "warn", text: `昨日浏览量 ${yPv}，约为前 ${prior.length} 日均值的 ${(yPv / avg).toFixed(1)} 倍，流量明显上升` });
    } else if (avg >= 10 && yPv <= avg * 0.3) {
      out.push({ level: "bad", text: `昨日浏览量 ${yPv}，较前 ${prior.length} 日均值下降 ${Math.round((1 - yPv / avg) * 100)}%` });
    }
  } else if (days === 1 && isToday) {
    const hour = hourInTz(now, tz);
    if ((r.pv || 0) === 0 && (prev.pv || 0) > 0 && hour >= 10) {
      out.push({ level: "warn", text: `今日还没有访问记录（昨日 ${prev.pv} 次浏览），采集可能中断` });
    }
  }
  if (r.goal && days === 1 && isToday && (prev.sessions || 0) >= 20) {
    const prevRate = ((r.goal.prevConversions || 0) / prev.sessions) * 100;
    const curRate = r.goal.rate || 0;
    if (prevRate >= 10 && curRate <= prevRate * 0.4) {
      out.push({ level: "warn", text: `目标「${r.goal.name}」转化率 ${curRate.toFixed(1)}%，低于昨日 ${prevRate.toFixed(1)}%` });
    }
  }
  return out.slice(0, 3);
}

/** 按机器人类型拼装消息体：企业微信 markdown、飞书 text、钉钉 markdown、通用 JSON */
export function buildHookPayload(type, { title, lines, site, alerts, summary }) {
  const text = [title, ...lines].join("\n");
  if (type === "wecom") {
    return { msgtype: "markdown", markdown: { content: [`## ${title}`, ...lines.map((l) => `> ${l}`)].join("\n") } };
  }
  if (type === "feishu") {
    return { msg_type: "text", content: { text } };
  }
  if (type === "dingtalk") {
    return { msgtype: "markdown", markdown: { title, text: [`### ${title}`, "", ...lines].join("\n") } };
  }
  return {
    source: "guanchao",
    event: alerts && alerts.length ? "alerts" : "test",
    site: site ? { id: site.id, name: site.name } : null,
    title,
    alerts: alerts || [],
    summary: summary || null,
    text,
    sentAt: new Date().toISOString(),
  };
}

/** 发送 Webhook：返回 { ok, status, error? }；企业微信 / 钉钉 errcode 与飞书 code 非 0 视为失败 */
export async function postWebhook(url, payload) {
  const ctrl = typeof AbortController === "function" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), NOTIFY_FETCH_TIMEOUT_MS) : null;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify(payload),
      signal: ctrl ? ctrl.signal : undefined,
    });
    const raw = await res.text().catch(() => "");
    let body = null;
    try { body = raw ? JSON.parse(raw) : null; } catch (err) { body = null; }
    if (!res.ok) return { ok: false, status: res.status, error: `目标返回 HTTP ${res.status}` };
    if (body && typeof body === "object") {
      const code = body.errcode != null ? Number(body.errcode) : body.code != null ? Number(body.code) : 0;
      if (Number.isFinite(code) && code !== 0) {
        const msg = String(body.errmsg || body.msg || "").slice(0, 120);
        return { ok: false, status: res.status, error: `目标返回错误码 ${code}${msg ? "：" + msg : ""}` };
      }
    }
    return { ok: true, status: res.status };
  } catch (err) {
    return { ok: false, status: 0, error: err && err.name === "AbortError" ? "请求超时" : "网络请求失败" };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function notifyKey(siteId) {
  return `meta/notify/${siteId}.json`;
}

/** 读取看板统计后顺带检查：有新异常就推送一次；返回本次推送的提醒条数 */
export async function maybeNotify(db, site, data, now = Date.now()) {
  const hook = site && site.hook;
  if (!hook || !hook.url) return 0;
  const last = notifyAt.get(site.id) || 0;
  if (now - last < NOTIFY_THROTTLE_MS) return 0;
  if (notifyAt.size > 500) notifyAt.clear();
  notifyAt.set(site.id, now);

  const tz = site.tz || "Asia/Shanghai";
  const alerts = computeAlertsFromStats(data, now, tz);
  if (!alerts.length) return 0;

  const day = data.to || data.today || "";
  const rec = await db.get(notifyKey(site.id), { type: "json", consistency: "strong" }).catch(() => null);
  const sent = rec && rec.day === day && Array.isArray(rec.sent) ? rec.sent : [];
  const fresh = alerts.filter((a) => !sent.includes(a.text));
  if (!fresh.length) return 0;

  const type = detectHookType(hook.url, hook.type);
  const lines = [
    ...fresh.map((a) => `${a.level === "bad" ? "【异常】" : "【提醒】"}${a.text}`),
    `统计区间：${data.from || ""} ~ ${data.to || ""}`,
  ];
  const payload = buildHookPayload(type, {
    title: `观潮 · ${site.name || site.id} 流量提醒`,
    lines,
    site,
    alerts: fresh,
    summary: {
      pv: data.range ? data.range.pv : 0,
      uv: data.range ? data.range.uv : 0,
      sessions: data.range ? data.range.sessions : 0,
      from: data.from,
      to: data.to,
    },
  });
  const res = await postWebhook(hook.url, payload);
  if (!res.ok) return 0;
  const nextSent = sent.concat(fresh.map((a) => a.text)).slice(-20);
  await db.setJSON(notifyKey(site.id), { day, sent: nextSent, at: now }).catch(() => null);
  return fresh.length;
}

/** 管理端「发送测试」：用当前填写的地址与类型立刻推一条测试消息 */
export async function sendTestWebhook(site, hook) {
  const type = detectHookType(hook.url, hook.type);
  const payload = buildHookPayload(type, {
    title: `观潮 · ${site.name || site.id} 测试推送`,
    lines: [
      "如果你收到这条消息，说明异常提醒已经配置成功。",
      "之后站点出现流量突变、采集中断或转化率骤降时，会推送到这里。",
    ],
    site,
    alerts: [],
    summary: null,
  });
  const res = await postWebhook(hook.url, payload);
  return { ...res, type };
}

/** 按机器人类型拼装报告消息体（周报 / 月报文字，通用 JSON 的 event 为 report） */
export function buildReportPayload(type, site, title, lines) {
  const text = [title, ...lines].join("\n");
  if (type === "wecom") {
    return { msgtype: "markdown", markdown: { content: [`## ${title}`, ...lines.map((l) => `> ${l}`)].join("\n") } };
  }
  if (type === "feishu") return { msg_type: "text", content: { text } };
  if (type === "dingtalk") return { msgtype: "markdown", markdown: { title, text: [`### ${title}`, "", ...lines].join("\n") } };
  return {
    source: "guanchao",
    event: "report",
    site: { id: site.id, name: site.name || site.id },
    title,
    text,
    lines,
    sentAt: new Date().toISOString(),
  };
}

/** 把周报 / 月报文字推送到站点配置的 Webhook；返回 { ok, status, error?, type } */
export async function sendReport(site, title, text) {
  const hook = site && site.hook;
  if (!hook || !hook.url) return { ok: false, error: "站点还没有配置 Webhook 地址。" };
  const lines = String(text || "")
    .split("\n")
    .map((l) => l.replace(/\s+$/, ""))
    .filter((l) => l.trim())
    .slice(0, 80);
  if (!lines.length) return { ok: false, error: "报告内容为空。" };
  const type = detectHookType(hook.url, hook.type);
  const payload = buildReportPayload(type, site, String(title || "观潮数据报告").slice(0, 80), lines);
  const res = await postWebhook(hook.url, payload);
  return { ...res, type };
}

