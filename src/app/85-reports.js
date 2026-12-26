  /* ================= 周报与健康提醒 ================= */

  function plainDur(sec) {
    const n = Math.max(0, Math.round(Number(sec) || 0));
    if (n < 60) return n + " 秒";
    const m = Math.floor(n / 60);
    const r = n % 60;
    if (m < 60) return m + " 分" + (r ? " " + r + " 秒" : "");
    const h = Math.floor(m / 60);
    const mm = m % 60;
    return h + " 小时" + (mm ? " " + mm + " 分" : "");
  }

  function pctText(cur, prev) {
    if (!prev) return cur ? "上期无数据" : "";
    const diff = ((cur - prev) / prev) * 100;
    if (Math.abs(diff) < 0.05) return "与上期持平";
    return `较上期 ${diff > 0 ? "+" : ""}${diff.toFixed(1)}%`;
  }

  function shareUsedText(ts) {
    if (!ts) return "尚未使用";
    const d = new Date(ts);
    return `最近使用 ${d.getMonth() + 1}-${d.getDate()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  /** 数据解读：根据当前周期数据自动归纳几句人话（纯本地规则，不调用外部服务） */
  function computeDigest(data) {
    const out = [];
    const r = (data && data.range) || {};
    const prev = (data && data.prev) || {};
    const days = Math.max(1, Number(data && data.days) || 1);
    const s = (data && data.site) || {};
    const labels = s.labels && typeof s.labels === "object" ? s.labels : {};
    const titles = r.titles && typeof r.titles === "object" ? r.titles : {};
    const nameOf = (k) => pageDisplayName(labels, titles, k);
    const pv = Number(r.pv) || 0;
    if (!pv) return out;
    const pct = (n, d) => (d ? Math.round((n / d) * 100) : 0);
    const cmpWord = data.cmp ? "较对比区间" : days === 1 && data.to === data.today ? "较昨日" : "较上期";
    const push = (tone, label, text) => out.push({ tone, label, text });

    // 1. 流量趋势
    const prevPv = Number(prev.pv) || 0;
    const avgPv = days > 1 ? `，日均 ${fmt(Math.round(pv / days))} 次` : "";
    if (prevPv > 0) {
      const chg = ((pv - prevPv) / prevPv) * 100;
      const tone = chg > 2 ? "up" : chg < -2 ? "down" : "flat";
      const desc = tone === "up" ? `增长 ${Math.abs(chg).toFixed(1)}%` : tone === "down" ? `下降 ${Math.abs(chg).toFixed(1)}%` : "基本持平";
      push(tone, "流量", `浏览量 ${fmt(pv)} 次，${cmpWord}${desc}${avgPv}`);
    } else {
      push("flat", "流量", `浏览量 ${fmt(pv)} 次${avgPv}；${data.cmp ? "对比区间" : "上期"}没有访问，暂时无法对比`);
    }

    // 2. 来源结构
    const refs = Array.isArray(r.refs) ? r.refs : [];
    if (refs.length) {
      const totalRef = refs.reduce((a, b) => a + (Number(b[1]) || 0), 0) || pv;
      const direct = refs.find(([k]) => k === "direct");
      const ext = refs.find(([k]) => k !== "direct");
      const seg = [];
      if (direct) seg.push(`直接访问占 ${pct(direct[1], totalRef)}%`);
      if (ext) seg.push(`最大外部来源是${prettySource(ext[0])}（${fmt(ext[1])} 次，占 ${pct(ext[1], totalRef)}%）`);
      if (!seg.length) seg.push(`第一大来源是${prettySource(refs[0][0])}，占 ${pct(refs[0][1], totalRef)}%`);
      let text = seg.join("，");
      if (r.ai && r.ai.pv) text += `；其中 AI 助手带来 ${fmt(r.ai.pv)} 次浏览`;
      push("note", "来源", text);
    }

    // 3. 内容
    const pages = Array.isArray(r.pages) ? r.pages : [];
    if (pages.length) {
      const [topPage, topPv] = pages[0];
      const searchTip = r.search && r.search.n ? `；站内搜索 ${fmt(r.search.n)} 次，热词「${r.search.terms[0][0]}」` : "";
      push("note", "内容", `「${nameOf(topPage)}」浏览最多（${fmt(topPv)} 次，占 ${pct(topPv, pv)}%）${pages.length > 1 ? `，共有 ${pages.length} 个页面有访问` : ""}${searchTip}`);
    }

    // 4. 访客质量
    const sessions = Number(r.sessions) || 0;
    if (sessions) {
      const bounce = ((Number(r.bounces) || 0) / sessions) * 100;
      const dur = Number(r.dur) || 0;
      let text = `跳出率 ${bounce.toFixed(1)}%，平均停留 ${plainDur(Math.round(dur / sessions))}`;
      if (prev.sessions) {
        const pb = ((Number(prev.bounces) || 0) / prev.sessions) * 100;
        const diff = bounce - pb;
        text += Math.abs(diff) < 0.05 ? `，与${cmpWord.replace("较", "")}持平` : `，较${cmpWord.slice(1)}${diff > 0 ? "上升" : "下降"} ${Math.abs(diff).toFixed(1)} 个百分点`;
      }
      push("note", "访客", text);
    }

    // 5. 转化
    const goals = Array.isArray(r.goals) && r.goals.length ? r.goals : (r.goal ? [r.goal] : []);
    const done = goals.filter((g) => (Number(g.conversions) || 0) > 0);
    const cparts = [];
    if (done.length) {
      const best = done.slice().sort((a, b) => (Number(b.conversions) || 0) - (Number(a.conversions) || 0))[0];
      cparts.push(`目标「${nameOf(best.name)}」完成最多（${fmt(best.conversions)} 次，转化率 ${(best.rate || 0).toFixed(1)}%）`);
    }
    if (r.funnel && r.funnel.entered > 0) cparts.push(`转化漏斗完整走完 ${fmt(r.funnel.completed || 0)} 次，整体转化率 ${(r.funnel.rate || 0).toFixed(1)}%`);
    if (cparts.length) push("note", "转化", cparts.join("；"));

    // 6. 设备、地区与时段
    const struct = [];
    const devices = Array.isArray(r.devices) ? r.devices : [];
    const devTotal = devices.reduce((a, b) => a + (Number(b[1]) || 0), 0);
    if (devTotal) {
      const mob = devices.filter(([k]) => k === "mobile" || k === "tablet").reduce((a, b) => a + (Number(b[1]) || 0), 0);
      struct.push(`手机与平板占 ${pct(mob, devTotal)}%`);
    }
    const countries = knownCountries(r.countries);
    if (countries.length) {
      const cTotal = countries.reduce((a, b) => a + (Number(b[1]) || 0), 0);
      struct.push(`访客最多来自${countryName(countries[0][0])}（${pct(countries[0][1], cTotal)}%）`);
    }
    const heat = Array.isArray(r.heat) ? r.heat : null;
    if (days > 1 && heat && heat.length === 7) {
      let best = { d: 0, h: 0, v: 0 };
      heat.forEach((row, d) => (row || []).forEach((v, h) => {
        const n = Number(v) || 0;
        if (n > best.v) best = { d, h, v: n };
      }));
      if (best.v > 0) struct.push(`最活跃在周${"一二三四五六日"[best.d]} ${pad2(best.h)}:00–${pad2((best.h + 1) % 24)}:00`);
    }
    if (struct.length) push("note", "结构", struct.join("；"));

    // 7. 体验
    const exp = [];
    let expWarn = false;
    if (r.perf && r.perf.lcp) {
      const rate = perfRating("lcp", r.perf.lcp);
      exp.push(`首屏 LCP 平均 ${msText(r.perf.lcp)}（${rate[1]}）${r.perf.fcp ? `，FCP 平均 ${msText(r.perf.fcp)}` : ""}`);
      if (rate[0] !== "good") expWarn = true;
    }
    if (r.frust && r.frust.rage) {
      exp.push(`出现 ${fmt(r.frust.rage)} 次连续快速点击${r.frust.els && r.frust.els.length ? `，集中在「${r.frust.els[0][0]}」` : ""}`);
      expWarn = true;
    }
    if (Array.isArray(r.errors) && r.errors.length) {
      const errTotal = r.errors.reduce((a, b) => a + (Number(b[1]) || 0), 0);
      exp.push(`记录到 ${fmt(errTotal)} 次脚本错误`);
      expWarn = true;
    }
    if (exp.length) push(expWarn ? "warn" : "note", "体验", exp.join("；"));

    return out.slice(0, 8);
  }

  function computeHealthAlerts(data) {
    const out = [];
    if (typeof isDemoRole === "function" && isDemoRole()) return out;
    const days = Number(data && data.days) || 0;
    const series = Array.isArray(data && data.series) ? data.series : [];
    const r = (data && data.range) || {};
    const prev = (data && data.prev) || {};
    if (days >= 2 && series.length >= 2) {
      const y = series[series.length - 2];
      const prior = series.slice(0, -2).slice(-7).map((x) => Number(x.pv) || 0);
      const avg = prior.length ? prior.reduce((a, b) => a + b, 0) / prior.length : 0;
      const yPv = Number(y.pv) || 0;
      if (avg >= 3 && yPv === 0) {
        out.push({ level: "bad", text: `昨日（${y.d}）没有访问记录，采集可能中断` });
      } else if (avg >= 10 && yPv >= avg * 3) {
        out.push({ level: "warn", text: `昨日浏览量 ${fmt(yPv)}，约为前 ${prior.length} 日均值的 ${(yPv / avg).toFixed(1)} 倍，流量明显上升` });
      } else if (avg >= 10 && yPv <= avg * 0.3) {
        out.push({ level: "bad", text: `昨日浏览量 ${fmt(yPv)}，较前 ${prior.length} 日均值下降 ${Math.round((1 - yPv / avg) * 100)}%` });
      }
    } else if (days === 1 && data.to === data.today) {
      const hour = new Date().getHours();
      if ((r.pv || 0) === 0 && (prev.pv || 0) > 0 && hour >= 10) {
        out.push({ level: "warn", text: `今日还没有访问记录（昨日 ${fmt(prev.pv)} 次浏览），采集可能中断` });
      }
    }
    if (r.goal && days === 1 && (prev.sessions || 0) >= 20) {
      const prevRate = ((r.goal.prevConversions || 0) / prev.sessions) * 100;
      const curRate = r.goal.rate || 0;
      if (prevRate >= 10 && curRate <= prevRate * 0.4) {
        out.push({ level: "warn", text: `目标「${r.goal.name}」转化率 ${curRate.toFixed(1)}%，低于昨日 ${prevRate.toFixed(1)}%` });
      }
    }
    return out.slice(0, 3);
  }

  function buildWeeklyReport(site, data, days) {
    const s = data.site || site || {};
    const r = data.range || {};
    const prev = data.prev || {};
    const reportDays = Number(days) === 30 ? 30 : 7;
    const reportLabel = reportDays === 30 ? "近 30 天月报" : "近 7 天周报";
    const cmpLabel = reportDays === 30 ? "前 30 天" : "前 7 天";
    const labels = s.labels && typeof s.labels === "object" ? s.labels : {};
    const titles = r.titles && typeof r.titles === "object" ? r.titles : {};
    const series = data.series || [];
    const period = series.length ? `${series[0].d} ~ ${series[series.length - 1].d}` : (data.today || "");
    const labelOf = (k) => pageDisplayName(labels, titles, k);
    const bounce = r.sessions ? (r.bounces / r.sessions) * 100 : 0;
    const prevBounce = prev.sessions ? (prev.bounces / prev.sessions) * 100 : 0;
    const avgDur = r.sessions ? r.dur / r.sessions : 0;
    const prevDur = prev.sessions ? (prev.dur || 0) / prev.sessions : 0;
    const depth = r.sessions ? r.pv / r.sessions : 0;
    const metrics = [
      ["浏览量", fmt(r.pv || 0), pctText(r.pv || 0, prev.pv || 0)],
      ["访客", fmt(r.uv || 0), pctText(r.uv || 0, prev.uv || 0)],
      ["访问次数", fmt(r.sessions || 0), pctText(r.sessions || 0, prev.sessions || 0)],
      ["跳出率", bounce.toFixed(1) + "%", prev.sessions ? pctText(bounce, prevBounce) : ""],
      ["平均停留", plainDur(avgDur), prev.sessions && prevDur > 0 ? pctText(avgDur, prevDur) : ""],
      ["访客结构", `新 ${fmt(r.newUv || 0)} / 回访 ${fmt(r.returningUv || 0)}`, `访问深度 ${depth.toFixed(1)} 页/次`],
    ];
    const goals = Array.isArray(r.goals) && r.goals.length ? r.goals : (r.goal ? [r.goal] : []);
    for (const g of goals) {
      metrics.push(["目标转化 · " + g.name, fmt(g.conversions || 0) + " 次", `转化率 ${(g.rate || 0).toFixed(1)}%${g.prevConversions ? ` · 上期 ${fmt(g.prevConversions)} 次` : ""}`]);
    }
    if (r.funnel) {
      metrics.push(["转化漏斗", `完成 ${fmt(r.funnel.completed || 0)} 次`, `整体转化率 ${(r.funnel.rate || 0).toFixed(1)}%${r.funnel.prevCompleted ? ` · 上期 ${fmt(r.funnel.prevCompleted)} 次` : ""}`]);
    }
    const top = (title, arr, nameFn) => {
      const list = (arr || []).slice(0, 5);
      if (!list.length) return { html: "", lines: [] };
      const rows = list.map(([k, v], i) => `<div class="weekly-row"><span>${i + 1}. ${esc(nameFn ? nameFn(k) : k)}</span><b>${fmt(v)}</b></div>`).join("");
      const lines = list.map(([k, v], i) => `  ${i + 1}. ${nameFn ? nameFn(k) : k}  ${v}`);
      return { html: `<div class="weekly-block"><h4>${title}</h4>${rows}</div>`, lines: [title + "：", ...lines] };
    };
    const pagePerf = (() => {
      const list = Array.isArray(r.pageStats) ? r.pageStats.slice(0, 5) : [];
      if (!list.length) return { html: "", lines: [] };
      const rows = list.map(([p, pv, sess, bounces, avgSec], i) => {
        const br = sess ? ((bounces / sess) * 100).toFixed(0) + "%" : "—";
        const stay = avgSec ? plainDur(avgSec) : "—";
        return `<div class="weekly-row"><span>${i + 1}. ${esc(labelOf(p))}</span><b>${fmt(pv)} · 跳出 ${br} · ${stay}</b></div>`;
      }).join("");
      const lines = list.map(([p, pv, sess, bounces, avgSec], i) => `  ${i + 1}. ${labelOf(p)}  浏览 ${pv} · 跳出 ${sess ? ((bounces / sess) * 100).toFixed(0) + "%" : "—"} · 停留 ${avgSec ? plainDur(avgSec) : "—"}`);
      return { html: `<div class="weekly-block"><h4>页面表现</h4>${rows}</div>`, lines: ["页面表现：", ...lines] };
    })();
    const digest = computeDigest(data);
    const blocks = [
      top("热门页面", r.pages, labelOf),
      pagePerf,
      top("来源", r.refs, prettySource),
      top("渠道归类", r.channels, channelName),
      top("推广渠道", r.campaigns),
      top("自定义事件", r.events),
      top("站内搜索词", r.search ? r.search.terms : []),
    ].filter((b) => b.html);

    const lines = [`${s.name || s.id || ""} · ${reportLabel}（${period}）`, ""];
    for (const [k, v, sub] of metrics) lines.push(`${k}：${v}${sub ? `（${sub}）` : ""}`);
    if (digest.length) {
      lines.push("", "数据解读：");
      for (const d of digest) lines.push(`· ${d.label}：${d.text}`);
    }
    for (const b of blocks) lines.push("", ...b.lines);
    const text = lines.join("\n");
    const html = `<div class="weekly">
      <p class="weekly-sub">${esc(s.name || s.id || "")} · ${reportLabel} · 统计区间 ${esc(period)}（对比${cmpLabel}）</p>
      <div class="weekly-metrics">${metrics.map(([k, v, sub]) => `<div class="weekly-metric"><small>${esc(k)}</small><b>${esc(v)}</b><span title="${esc(sub || "")}">${esc(sub || "")}</span></div>`).join("")}</div>
      ${digest.length ? `<div class="weekly-digest"><h4>数据解读</h4><ul>${digest.map((x) => `<li><span class="weekly-dg-tag ${x.tone}">${esc(x.label)}</span><span>${esc(x.text)}</span></li>`).join("")}</ul></div>` : ""}
      ${blocks.length ? `<div class="weekly-grid">${blocks.map((b) => b.html).join("")}</div>` : ""}
      <div class="modal-actions weekly-actions">
        ${state.token && s.webhookOn ? `<button class="btn btn-soft" type="button" id="reportPush">推送到 Webhook</button>` : ""}
        <button class="btn btn-soft" type="button" data-close="1">关闭</button>
        <button class="btn btn-primary" type="button" data-copy="${esc(text)}">复制${reportDays === 30 ? "月报" : "周报"}文字</button>
      </div>
    </div>`;
    return { html, text, label: reportLabel };
  }

  async function openWeeklyReport(site, days) {
    const d = Number(days) === 30 ? 30 : 7;
    const label = d === 30 ? "近 30 天月报" : "近 7 天周报";
    openModal(`${site.name || site.id} · ${label}`, `<div class="mini-tabs report-tabs" role="tablist" aria-label="报告周期">
        <button type="button" role="tab" data-report-days="7" aria-selected="${d === 7}" class="${d === 7 ? "active" : ""}">近 7 天周报</button>
        <button type="button" role="tab" data-report-days="30" aria-selected="${d === 30}" class="${d === 30 ? "active" : ""}">近 30 天月报</button>
      </div>
      <div id="weeklyBox"><div class="empty-mini">生成报告中…</div></div>`);
    $$("#modalBody [data-report-days]").forEach((b) => {
      b.addEventListener("click", () => {
        const nd = Number(b.getAttribute("data-report-days")) === 30 ? 30 : 7;
        if (nd === d) return;
        openWeeklyReport(site, nd);
      });
    });
    try {
      const demo = typeof isDemoRole === "function" && isDemoRole();
      const shareArg = state.siteReadOnly && !state.token ? state.shareToken : "";
      const opts = state.token && (!state.siteReadOnly || demo) ? { token: state.token } : {};
      const data = await api(statsUrl(site.id, d, true, shareArg), opts);
      const box = $("#weeklyBox");
      const report = buildWeeklyReport(site, data, d);
      if (box) box.innerHTML = report.html;
      const pushBtn = $("#reportPush");
      if (pushBtn) pushBtn.addEventListener("click", async () => {
        const old = pushBtn.textContent;
        pushBtn.disabled = true;
        pushBtn.textContent = "推送中…";
        try {
          await api("/api/admin", { method: "POST", token: state.token, body: { action: "hook.report", site: site.id, title: `${site.name || site.id} · ${report.label}`, text: report.text } });
          pushBtn.textContent = "已推送";
          toast("已推送到 Webhook");
        } catch (ex2) {
          pushBtn.disabled = false;
          pushBtn.textContent = old;
          toast(ex2.message || "推送失败，请检查 Webhook 配置");
        }
      });
    } catch (err) {
      const box = $("#weeklyBox");
      if (box) box.innerHTML = `<p class="form-error">${esc(err.message || "报告生成失败，请稍后再试。")}</p>`;
    }
  }

