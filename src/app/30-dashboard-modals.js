  /* ================= 看板：渲染 ================= */

  function deltaChip(cur, prev, label, opts) {
    opts = opts || {};
    if (!prev && !cur) return `<span class="delta flat">—</span><span>${label}</span>`;
    if (!prev) {
      if (opts.zeroIsFlat) return `<span class="delta flat">—</span><span>${label}</span>`;
      return `<span class="delta new">新增</span><span>${label}</span>`;
    }
    let val, text;
    if (opts.kind === "pp") {
      val = cur - prev;
      text = (val > 0 ? "+" : "") + val.toFixed(1) + " 个百分点";
    } else {
      val = ((cur - prev) / prev) * 100;
      text = (val > 0 ? "+" : "") + val.toFixed(1) + "%";
    }
    const dir = Math.abs(val) < 0.05 ? "flat" : val > 0 ? "up" : "down";
    const good = opts.inverse ? dir === "down" : dir === "up";
    const cls = dir === "flat" ? "flat" : good ? "good" : "bad";
    const arrow = dir === "up" ? icon("arrow-up") : dir === "down" ? icon("arrow-down") : "";
    return `<span class="delta ${cls}">${arrow}${text}</span><span>${label}</span>`;
  }

  function sparklineSvg(values) {
    const n = values.length;
    if (!n) return "";
    const W = 240, H = 34, padY = 4;
    const max = Math.max(1, ...values);
    const pts = values.map((v, i) => ({
      x: n === 1 ? W / 2 : 4 + (i * (W - 8)) / (n - 1),
      y: H - padY - (v / max) * (H - padY * 2),
    }));
    const line = smoothPath(pts, 0.16);
    const area = `${line} L${pts[n - 1].x.toFixed(2)} ${H} L${pts[0].x.toFixed(2)} ${H} Z`;
    return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
      <path d="${area}" fill="var(--aqua)" fill-opacity="0.12" stroke="none"/>
      <path d="${line}" fill="none" stroke="var(--aqua)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
    </svg>`;
  }

  function smoothPath(pts, tension) {
    const t = tension == null ? 0.18 : tension;
    if (!pts.length) return "";
    if (pts.length === 1) return `M${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
    let d = `M${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i - 1] || pts[i];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[i + 2] || p2;
      const c1x = p1.x + (p2.x - p0.x) * t;
      const c1y = p1.y + (p2.y - p0.y) * t;
      const c2x = p2.x - (p3.x - p1.x) * t;
      const c2y = p2.y - (p3.y - p1.y) * t;
      d += ` C${c1x.toFixed(2)} ${c1y.toFixed(2)} ${c2x.toFixed(2)} ${c2y.toFixed(2)} ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
    }
    return d;
  }

  function niceMax(max, ticks) {
    ticks = ticks || 4;
    if (max <= 0) return ticks;
    const rawStep = max / ticks;
    const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
    const mult = [1, 2, 2.5, 5, 10].find((m) => m * mag >= rawStep - 1e-9) || 10;
    return mult * mag * ticks;
  }
  function axisNum(n) {
    if (n >= 10000) {
      const w = n / 10000;
      return (Math.abs(w - Math.round(w)) < 0.05 ? Math.round(w) : w.toFixed(1)) + "万";
    }
    return fmt(Math.round(n));
  }

  /** 推广明细表：来源 / 媒介 / 活动 / 浏览量 */
  function utmTable(list) {
    const rows = Array.isArray(list) ? list : [];
    if (!rows.length) return `<div class="empty-mini">还没有推广明细数据：链接带上 <span class="ic">utm_source</span> 等参数后，这里会拆出来源、媒介与活动。</div>`;
    const body = rows.map(([src, med, camp, n, land]) => `<tr><td class="ps-page" title="${esc([src, med, camp].filter(Boolean).join(" / "))}">${esc(src || "—")}</td><td>${esc(med || "—")}</td><td class="ps-camp">${esc(camp || "—")}</td><td>${fmt(n)}</td><td class="ps-camp" title="${esc(land || "")}">${esc(land || "—")}</td></tr>`).join("");
    return `<div class="ps-wrap"><table class="ps-table ps-utm"><thead><tr><th>来源</th><th>媒介</th><th>活动</th><th>浏览</th><th>落地页</th></tr></thead><tbody>${body}</tbody></table></div>`;
  }

  function quickActionsHtml(site, data, name, canEdit) {
    if (!canEdit) return "";
    const s = (data && data.site) || {};
    const goals = Array.isArray(s.goals) && s.goals.length ? s.goals : (s.goal ? [s.goal] : []);
    const funnel = Array.isArray(s.funnel) ? s.funnel : [];
    const inGoal = goals.includes(name);
    const inFunnel = funnel.includes(name);
    let html = "";
    if (inGoal) html += `<button class="btn btn-soft" type="button" disabled>已是转化目标</button>`;
    else if (goals.length < 5) html += `<button class="btn btn-primary" type="button" data-quick-goal="${esc(name)}">设为转化目标</button>`;
    if (inFunnel) html += `<button class="btn btn-soft" type="button" disabled>已在漏斗第 ${funnel.indexOf(name) + 1} 步</button>`;
    else if (funnel.length >= 2 && funnel.length < 6) html += `<button class="btn btn-soft" type="button" data-quick-funnel="${esc(name)}">加入漏斗第 ${funnel.length + 1} 步</button>`;
    return html ? `<div class="modal-actions md-actions">${html}</div>` : "";
  }

  async function applySiteUpdate(site, patch, okMsg) {
    try {
      await api("/api/admin", { method: "POST", token: state.token, body: { action: "sites.update", id: site.id, ...patch } });
      toast(okMsg);
      closeModal();
      await refreshSite(site.id, state.siteReadOnly, { manual: true });
    } catch (err) {
      toast(err.message || "操作失败，请稍后再试");
    }
  }

  function bindQuickActions(site, data, canEdit) {
    if (!canEdit) return;
    const s = (data && data.site) || {};
    const goals = Array.isArray(s.goals) && s.goals.length ? s.goals.slice() : (s.goal ? [s.goal] : []);
    const funnel = Array.isArray(s.funnel) ? s.funnel.slice() : [];
    const gb = $("#modalBody [data-quick-goal]");
    if (gb) gb.addEventListener("click", () => {
      const name = gb.getAttribute("data-quick-goal");
      if (goals.includes(name)) return;
      if (goals.length >= 5) { toast("最多设置 5 个转化目标，请先在目标管理里调整"); return; }
      applySiteUpdate(site, { goals: [...goals, name] }, "已设为转化目标");
    });
    const fb = $("#modalBody [data-quick-funnel]");
    if (fb) fb.addEventListener("click", () => {
      const name = fb.getAttribute("data-quick-funnel");
      if (funnel.includes(name)) return;
      if (funnel.length >= 6) { toast("漏斗最多 6 步，请先修改漏斗"); return; }
      applySiteUpdate(site, { funnel: [...funnel, name] }, "已加入转化漏斗");
    });
  }

  function sessionsHtml(data, site, stats) {
    const list = Array.isArray(data.sessions) ? data.sessions : [];
    if (!list.length) return `<div class="empty-mini">今天还没有产生页面浏览会话。当天的原始明细在结算后清空，明天会重新开始。</div>`;
    const labels = site && site.labels && typeof site.labels === "object" ? site.labels : {};
    const titles = stats && stats.range && stats.range.titles && typeof stats.range.titles === "object" ? stats.range.titles : {};
    const rows = list.map((x) => {
      const dt = new Date(x.t);
      const hhmm = `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
      const meta = [DEVICE_NAMES[x.d] || x.d, BROWSER_NAMES[x.b] || x.b, x.o ? (OS_NAMES[x.o] || x.o) : "", x.c ? countryName(x.c) : "", prettySource(x.r)].filter(Boolean).join(" · ");
      const pages = (x.pages || []).map((p) => `<span class="sess-page" title="${esc(p)}">${esc(pageDisplayName(labels, titles, p))}</span>`).join(`<span class="jr-arrow">${icon("chevron")}</span>`);
      const more = x.n > (x.pages || []).length ? `<span class="sess-more">… 共 ${x.n} 页</span>` : "";
      const evs = Array.isArray(x.events) ? x.events : [];
      const evHtml = evs.length ? `<div class="sess-events">${evs.map(([name, p]) => `<span class="sess-ev" title="发生于：${esc(pageDisplayName(labels, titles, p))}">${esc(name)}</span>`).join("")}</div>` : "";
      return `<div class="sess-item">
          <div class="sess-top"><span class="sess-time">${hhmm}</span><span class="sess-dur">${x.n} 页 · 停留 ${esc(plainDur(x.dur))}</span><span class="sess-meta" title="${esc(meta)}">${esc(meta)}</span></div>
          <div class="sess-pages">${pages}${more}</div>
          ${evHtml}
        </div>`;
    }).join("");
    return `<div class="sess-head"><p class="detail-sub">今日最近 ${list.length} 个访问会话（同一访客 30 分钟内连续浏览算一次会话）· 不显示访客 IP</p><button class="btn btn-soft btn-sm" type="button" id="sessExport">导出 CSV</button></div><div class="sess-list">${rows}</div>`;
  }

  /** 导出最近会话明细为 CSV（只含当前展示的今日最近会话，不含访客哈希与 IP） */
  function exportSessionsCsv(data, site) {
    const list = data && Array.isArray(data.sessions) ? data.sessions : [];
    if (!list.length) { toast("没有可导出的会话"); return; }
    const labels = site && site.labels && typeof site.labels === "object" ? site.labels : {};
    const stats = state.lastStats;
    const titles = stats && stats.range && stats.range.titles && typeof stats.range.titles === "object" ? stats.range.titles : {};
    const nameOf = (p) => pageDisplayName(labels, titles, p);
    const pathCell = (p) => {
      const n = nameOf(p);
      return n && n !== p ? `${n}（${p}）` : (p || "");
    };
    const rows = [
      ["观潮 · 最近会话"],
      ["站点", (site && site.name) || (site && site.id) || "", "日期", (data && data.today) || "", "导出时间", new Date().toLocaleString("zh-CN", { hour12: false })],
      ["时间", "停留（秒）", "页数", "入口页面", "页面序列", "来源", "设备", "浏览器", "系统", "地区", "推广渠道", "事件"],
    ];
    for (const x of list) {
      const dt = new Date(x.t);
      const time = `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}:${pad2(dt.getSeconds())}`;
      rows.push([
        time, x.dur || 0, x.n || 0, pathCell(x.e), (x.pages || []).map(pathCell).join(" → "),
        prettySource(x.r || "direct"), DEVICE_NAMES[x.d] || x.d || "", BROWSER_NAMES[x.b] || x.b || "",
        OS_NAMES[x.o] || x.o || "", x.c ? countryName(x.c) : "", x.u || "",
        (x.events || []).map(([name, p]) => `${name} @ ${pathCell(p)}`).join("；"),
      ]);
    }
    const csv = "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
    try {
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `guanchao-${(site && site.id) || "site"}-sessions-${(data && data.today) || ""}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 3000);
      toast("会话 CSV 已开始下载");
    } catch (err) {
      toast("导出失败，请更换浏览器再试");
    }
  }

  async function openSessionsModal(site) {
    openModal(`${site.name || site.id} · 最近会话`, `<div id="sessionsBox"><div class="empty-mini">读取会话中…</div></div>`);
    try {
      const demo = typeof isDemoRole === "function" && isDemoRole();
      const readOnly = !!state.siteReadOnly && !demo;
      const share = readOnly ? state.shareToken : "";
      const qs = `site=${encodeURIComponent(site.id)}&fresh=1${share ? `&share=${encodeURIComponent(share)}` : ""}`;
      const data = await api(`/api/sessions?${qs}`, readOnly ? {} : { token: state.token });
      const box = $("#sessionsBox");
      if (box) {
        box.innerHTML = sessionsHtml(data, site, state.lastStats);
        const sessExp = $("#sessExport");
        if (sessExp) sessExp.addEventListener("click", () => exportSessionsCsv(data, site));
      }
    } catch (err) {
      const box = $("#sessionsBox");
      if (box) box.innerHTML = `<p class="form-error">${esc(err.message || "读取会话失败，请稍后再试。")}</p>`;
    }
  }

  /** 弹窗里的每日柱状图（复用实时柱图样式） */
  function detailBarsHtml(series, dates) {
    const vals = Array.isArray(series) ? series : [];
    const total = vals.reduce((a, b) => a + (Number(b) || 0), 0);
    if (!vals.length || !total) return `<div class="empty-mini">这个周期内没有数据</div>`;
    const max = Math.max(1, ...vals.map((v) => Number(v) || 0));
    const bars = vals.map((v, i) => {
      const num = Number(v) || 0;
      const h = num > 0 ? Math.max(8, Math.round((num / max) * 100)) : 3;
      const d = dates && dates[i] ? dates[i].slice(5) : "";
      return `<i class="${num > 0 ? "" : "is-zero"}" style="height:${h}%" title="${esc(d + "：" + num)}"></i>`;
    }).join("");
    const first = dates && dates[0] ? dates[0].slice(5) : "";
    const last = dates && dates[dates.length - 1] ? dates[dates.length - 1].slice(5) : "";
    return `<div class="live-bars md-bars">${bars}</div><div class="live-axis"><span>${esc(first)}</span><span>每日</span><span>${esc(last)}</span></div>`;
  }

  function periodText(data) {
    if (!data) return "";
    if (data.from && data.to) return data.from === data.to ? data.to : `${data.from} ~ ${data.to}`;
    return "";
  }

  /** 事件详情弹窗：每日次数、上期 / 日均 / 占比与属性分布 */
  function openEventModal(site, name, data, canEdit) {
    const list = data && data.range && Array.isArray(data.range.eventDetail) ? data.range.eventDetail : [];
    const d = list.find((x) => x.name === name);
    if (!d) { toast("这个事件没有更多明细"); return; }
    const labels = site && site.labels && typeof site.labels === "object" ? site.labels : {};
    const titles = data && data.range && data.range.titles && typeof data.range.titles === "object" ? data.range.titles : {};
    const nameOf = (p) => pageDisplayName(labels, titles, p);
    const dates = (data.series || []).map((x) => x.d);
    const total = d.total || 0;
    const prev = d.prevTotal || 0;
    const rate = data.range.sessions ? ((total / data.range.sessions) * 100).toFixed(1) + "%" : "—";
    const avg = dates.length ? (total / dates.length).toFixed(1) : "0";
    const props = Array.isArray(d.props) ? d.props : [];
    const devs = Array.isArray(d.devices) ? d.devices : [];
    const chans = Array.isArray(d.channels) ? d.channels : [];
    const pgs = Array.isArray(d.pages) ? d.pages : [];
    const propRows = props.length
      ? `<div class="md-rank">${props.map(([k, v], i) => `<div class="md-row"><span class="md-idx">${i + 1}</span><span class="md-name" title="${esc(k)}">${esc(k)}</span><b>${fmt(v)}</b></div>`).join("")}</div>`
      : `<div class="empty-mini">这个事件没有带属性；可用 <span class="ic">guanchao.track("事件名", { 键: "值" })</span> 传入。</div>`;
    openModal(`事件 · ${name}`, `<div class="detail-modal">
        <p class="detail-sub">自定义事件 · ${esc(periodText(data))}${d.total ? "" : " · 当前周期内未发生"}</p>
        <div class="md-stats">
          <div><small>区间次数</small><b>${fmt(total)}</b></div>
          <div><small>${cmpWordOf(data)}次数</small><b>${fmt(prev)}</b></div>
          <div><small>日均次数</small><b>${avg}</b></div>
          <div><small>占访问次数</small><b>${rate}</b></div>
        </div>
        <h3 class="md-title">每日次数</h3>
        <div class="md-bars-wrap">${detailBarsHtml(d.series, dates)}</div>
        ${devs.length || chans.length || pgs.length ? `<h3 class="md-title">分群与页面 <small>按事件发生时的会话 / 页面</small></h3>
        <div class="pd-split">
          <div><h3 class="md-title">设备</h3>${mdRank(devs, (k) => DEVICE_NAMES[k] || k)}</div>
          <div><h3 class="md-title">渠道</h3>${mdRank(chans, channelName)}</div>
        </div>
        <h3 class="md-title">常见页面</h3>
        ${mdRank(pgs, nameOf)}` : ""}
        <h3 class="md-title">属性分布 <small>Top ${props.length}</small></h3>
        ${propRows}
        ${quickActionsHtml(site, data, name, canEdit)}
      </div>`);
    bindQuickActions(site, data, canEdit);
  }

  /** 页面详情弹窗：每日浏览量、访问次数 / 跳出 / 平均停留、入口 / 退出 */
  /** 详情弹窗里的排行列表（序号 / 名称 / 次数 / 占比） */
  function mdRank(items, nameFn, total) {
    const rows = Array.isArray(items) ? items.slice(0, 8) : [];
    if (!rows.length) return `<div class="empty-mini">暂无数据</div>`;
    const sum = total || rows.reduce((a, b) => a + (Number(b[1]) || 0), 0) || 0;
    return `<div class="md-rank">${rows.map(([k, v], i) => {
      const pct = sum ? Math.round(((Number(v) || 0) / sum) * 100) : 0;
      return `<div class="md-row"><span class="md-idx">${i + 1}</span><span class="md-name" title="${esc(k)}">${esc(nameFn ? nameFn(k) : k)}</span><b>${fmt(v)}</b><em class="md-pct">${pct}%</em></div>`;
    }).join("")}</div>`;
  }

  /** 分群下钻弹窗：某个设备 / 渠道分群的浏览、访问表现，以及该分群下的热门页面与自定义事件 */
  function openSegModal(site, data, kind, key) {
    const seg = data && data.range && data.range.segments;
    const list = seg && Array.isArray(seg[kind]) ? seg[kind] : [];
    const row = list.find((x) => x[0] === key);
    if (!row) { toast("这个分群没有更多明细"); return; }
    const labels = site && site.labels && typeof site.labels === "object" ? site.labels : {};
    const titles = data && data.range && data.range.titles && typeof data.range.titles === "object" ? data.range.titles : {};
    const nameOf = (p) => pageDisplayName(labels, titles, p);
    const detailList = seg.detail && Array.isArray(seg.detail[kind]) ? seg.detail[kind] : [];
    const found = detailList.find((x) => x[0] === key);
    const pages = found && Array.isArray(found[1]) ? found[1] : [];
    const events = found && Array.isArray(found[2]) ? found[2] : [];
    const pv = Number(row[1]) || 0;
    const sess = Number(row[2]) || 0;
    const bounces = Number(row[3]) || 0;
    const dur = Number(row[4]) || 0;
    const br = sess ? ((bounces / sess) * 100).toFixed(1) + "%" : "—";
    const stay = sess && dur ? plainDur(Math.round(dur / sess)) : "—";
    const depth = sess ? (pv / sess).toFixed(1) : "0";
    const label = kind === "devices" ? (DEVICE_NAMES[key] || key) : channelName(key);
    const evTotal = events.reduce((a, b) => a + (Number(b[1]) || 0), 0);
    openModal(`分群 · ${label}`, `<div class="detail-modal">
        <p class="detail-sub">${kind === "devices" ? "按会话的设备类型拆分" : "按访问入口来源与 utm 媒介归类"} · ${esc(periodText(data))}</p>
        <div class="md-stats">
          <div><small>浏览</small><b>${fmt(pv)}</b></div>
          <div><small>访问次数</small><b>${fmt(sess)}</b></div>
          <div><small>跳出率</small><b>${br}</b></div>
          <div><small>平均停留</small><b>${esc(stay)}</b></div>
        </div>
        <p class="md-meta">页/次 <b>${depth}</b> · 该分群按访问会话归类</p>
        ${pages.length || events.length
          ? `<div class="pd-split">
              <div><h3 class="md-title">热门页面 <small>按浏览量</small></h3>${mdRank(pages, nameOf, pv)}</div>
              <div><h3 class="md-title">自定义事件 <small>按次数</small></h3>${events.length ? mdRank(events, null, evTotal) : `<div class="empty-mini">这个分群没有自定义事件</div>`}</div>
            </div>`
          : `<div class="empty-mini">升级前的旧聚合没有分群明细；升级后新产生的访问会显示这里的页面与事件。</div>`}
        <p class="ps-note">分群按每次访问的入口来源 / 设备归类，站内后续页面与事件跟随会话归入同一分群；页面和事件为对应的浏览次数 / 事件次数。</p>
      </div>`);
  }

