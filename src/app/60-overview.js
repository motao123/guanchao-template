  /* ================= 总览 ================= */

  function overviewSkeleton() {
    return `<div class="skel" style="height:88px;border-radius:18px;margin-top:20px"></div>
      <div class="site-grid">${'<div class="skel" style="height:196px;border-radius:18px"></div>'.repeat(3)}</div>`;
  }

  function overviewDays() {
    return state.ovDays === 1 || state.ovDays === 30 ? state.ovDays : 7;
  }

  function repaintOverview() {
    const d = state.ovData;
    if (d) paintOverview(d.sites, d.results, d.totalSites);
  }

  async function renderOverview() {
    markNav("overview");
    state.ovData = null;
    const seq = ++state.viewSeq;
    $("#view").innerHTML = `<div class="page-head">
        <div><h1 class="page-title">总览</h1><p class="page-sub">所有站点的访问概况，每 30 秒自动更新；点开卡片进入单个站点的看板。</p></div>
        <div class="head-actions">
          <button class="btn btn-soft" id="ovRefresh" type="button">${icon("refresh")}刷新</button>
          <button class="btn btn-primary" id="ovNew" type="button">${icon("plus")}新建站点</button>
        </div>
      </div>
      <div class="ov-tools">
        <div class="seg" id="ovDays" role="tablist" aria-label="总览统计周期">
          ${[[1, "今日"], [7, "近 7 天"], [30, "近 30 天"]].map(([d, t]) => `<button type="button" role="tab" data-ov-days="${d}" aria-selected="${state.ovDays === d}" class="${state.ovDays === d ? "active" : ""}">${t}</button>`).join("")}
        </div>
        <select id="ovSort" class="guide-select ov-sort" aria-label="站点排序方式">
          ${[["pv", "按浏览量排序"], ["uv", "按访客数排序"], ["name", "按名称排序"]].map(([v, t]) => `<option value="${v}"${state.ovSort === v ? " selected" : ""}>${t}</option>`).join("")}
        </select>
        <input id="ovSearch" class="ov-search" type="search" maxlength="40" placeholder="搜索站点名称、编号或域名" value="${esc(state.ovQuery)}" autocomplete="off" spellcheck="false" aria-label="搜索站点">
      </div>
      <div id="ovBody">${overviewSkeleton()}</div>`;
    $("#ovNew").addEventListener("click", () => openSiteForm(null));
    const ovRefreshBtn = $("#ovRefresh");
    if (ovRefreshBtn) ovRefreshBtn.addEventListener("click", () => refreshOverview(true));
    $$("#ovDays [data-ov-days]").forEach((btn) => btn.addEventListener("click", () => {
      const d = Number(btn.getAttribute("data-ov-days")) || 7;
      if (d === state.ovDays) return;
      state.ovDays = d;
      renderOverview();
    }));
    const ovSortEl = $("#ovSort");
    if (ovSortEl) ovSortEl.addEventListener("change", () => { state.ovSort = ovSortEl.value; repaintOverview(); });
    const ovSearchEl = $("#ovSearch");
    if (ovSearchEl) ovSearchEl.addEventListener("input", debounce(() => { state.ovQuery = ovSearchEl.value.trim(); repaintOverview(); }, 160));

    let sites;
    try {
      sites = await loadSites();
    } catch (err) {
      if (seq !== state.viewSeq) return;
      if (err.status === 401) { clearToken(); showLogin("登录已过期，请重新登录。"); return; }
      $("#ovBody").innerHTML = `<div class="card empty-board"><h3>没能读取站点</h3><p>${esc(err.message)}</p><div class="eb-actions"><button class="btn btn-soft" id="ovRetry" type="button">重试</button></div></div>`;
      const rt = $("#ovRetry");
      if (rt) rt.onclick = renderOverview;
      return;
    }
    if (seq !== state.viewSeq) return;

    if (!sites.length) {
      $("#ovBody").innerHTML = `<div class="card empty-board">
        <div class="eb-icon">${icon("wave")}</div>
        <h3>还没有站点</h3>
        <p>新建一个站点、放进统计脚本，几分钟后就能在这里看到访问数据。</p>
        <div class="eb-actions"><button class="btn btn-primary" id="ovCreate" type="button">${icon("plus")}新建第一个站点</button><a class="btn btn-soft" href="#/guide">先看接入指南</a></div>
      </div>`;
      const b = $("#ovCreate");
      if (b) b.onclick = () => openSiteForm(null);
      return;
    }

    const showList = sites.slice(0, 12);
    const results = await Promise.all(showList.map((s) => api(statsUrl(s.id, overviewDays()), { token: state.token }).catch(() => null)));
    if (seq !== state.viewSeq) return;
    state.ovData = { sites: showList, results, totalSites: sites.length };
    paintOverview(showList, results, sites.length);
    scheduleOverview();
  }

  function scheduleOverview() {
    clearInterval(state.timer);
    state.timer = setInterval(() => {
      if (document.hidden) return;
      if (state.route.name !== "overview") return;
      refreshOverview(false);
    }, 30000);
  }

  /* 总览静默刷新：不闪骨架屏，重新拉站点与近 7 天数据后重绘 */
  async function refreshOverview(manual) {
    if (state.route.name !== "overview") return;
    const seq = state.viewSeq;
    const btn = $("#ovRefresh");
    if (manual && btn) { btn.disabled = true; btn.classList.add("is-loading"); }
    try {
      let sites;
      try {
        sites = await loadSites();
      } catch (err) {
        if (manual) toast(err.message || "刷新失败，请稍后再试");
        return;
      }
      if (seq !== state.viewSeq || state.route.name !== "overview") return;
      if (!sites.length) return;
      const showList = sites.slice(0, 12);
      const results = await Promise.all(showList.map((s) => api(statsUrl(s.id, overviewDays(), manual), { token: state.token }).catch(() => null)));
      if (seq !== state.viewSeq || state.route.name !== "overview") return;
      state.ovData = { sites: showList, results, totalSites: sites.length };
      paintOverview(showList, results, sites.length);
      if (manual) toast("已刷新");
    } finally {
      if (btn) { btn.disabled = false; btn.classList.remove("is-loading"); }
    }
  }

  function paintOverview(sites, results, totalSites) {
    const body = $("#ovBody");
    if (!body || state.route.name !== "overview") return;
    const loadedSites = sites.length;
    const days = overviewDays();
    const periodTxt = days === 1 ? "今日" : `近 ${days} 天`;
    const sortKey = state.ovSort === "uv" || state.ovSort === "name" ? state.ovSort : "pv";
    const sortLabel = sortKey === "name" ? "按名称排序" : sortKey === "uv" ? "按访客数排序" : "按浏览量排序";
    const q = String(state.ovQuery || "").trim().toLowerCase();
    const viewItems = sites
      .map((s, i) => ({ s, res: results[i] }))
      .filter(({ s }) => !q || [s.name, s.id, (s.domains || []).join(" ")].some((v) => String(v || "").toLowerCase().includes(q)));
    if (sortKey === "name") viewItems.sort((a, b) => String(a.s.name || "").localeCompare(String(b.s.name || ""), "zh-CN"));
    else {
      viewItems.sort((a, b) => {
        const av = a.res && a.res.range ? Number(a.res.range[sortKey]) || 0 : 0;
        const bv = b.res && b.res.range ? Number(b.res.range[sortKey]) || 0 : 0;
        return bv - av;
      });
    }
    sites = viewItems.map((x) => x.s);
    results = viewItems.map((x) => x.res);
    if (!sites.length) {
      const moreNote = totalSites > loadedSites ? `当前仅在已加载的前 ${loadedSites} 个站点中搜索，其余请到「站点」页查看。` : "";
      body.innerHTML = `<div class="card empty-board"><div class="eb-icon">${icon("wave")}</div><h3>没有匹配的站点</h3><p>换个关键词试试，或清空搜索框查看全部站点。${moreNote}</p></div>`;
      return;
    }
    let todayPv = 0, todayUv = 0, weekPv = 0, okCount = 0, todaySessions = 0, todayBounces = 0;
    results.forEach((res) => {
      if (!res) return;
      okCount += 1;
      const last = res.series[res.series.length - 1] || { pv: 0, uv: 0 };
      todayPv += last.pv;
      todayUv += last.uv;
      todaySessions += last.sessions || 0;
      todayBounces += last.bounces || 0;
      weekPv += res.series.reduce((a, b) => a + b.pv, 0);
    });
    const summary = `<div class="ov-summary">
        <svg class="ov-sum-wave" viewBox="0 0 360 120" preserveAspectRatio="none" aria-hidden="true"><path d="M0 70 C60 30 110 30 170 70 S280 110 360 60" fill="none" stroke="#fff" stroke-width="22" stroke-linecap="round"/></svg>
        <div class="ov-sum-item"><small>今日浏览量</small><b>${fmt(todayPv)}</b></div>
        <div class="ov-sum-item"><small>今日访客</small><b>${fmt(todayUv)}</b></div>
        <div class="ov-sum-item"><small>${days === 1 ? "今日跳出率" : periodTxt + "浏览量"}</small><b>${days === 1 ? bounceRateTxt(todayBounces, todaySessions) : fmt(weekPv)}</b></div>
        <div class="ov-sum-note"><i></i>${sites.length} 个站点 · 已加载 ${okCount} 个 · 更新于 ${timeStr()}</div>
      </div>`;

    const cards = sites.map((s, i) => {
      const res = results[i];
      const last = res ? (res.series[res.series.length - 1] || { pv: 0, uv: 0 }) : null;
      const week = res ? res.series.reduce((a, b) => a + b.pv, 0) : 0;
      const spark = res ? sparklineSvg(res.series.map((x) => x.pv)) : "";
      return `<a class="site-card" href="#/site/${encodeURIComponent(s.id)}">
        <div class="site-card-head">
          <div><div class="site-card-name">${esc(s.name)}</div><div class="site-card-id">${esc(s.id)}</div></div>
          <span class="badge ${s.public ? "public" : "private"}">${s.public ? "公开看板" : "需登录"}</span>
        </div>
        <div class="site-card-domains" title="${esc((s.domains || []).join("，"))}">${esc((s.domains || []).join(" · "))}</div>
        <div class="site-card-metrics">
          <div><small>今日浏览</small><b>${last ? fmt(last.pv) : "—"}</b></div>
          <div><small>今日访客</small><b>${last ? fmt(last.uv) : "—"}</b></div>
          <div><small>${days === 1 ? "今日跳出率" : periodTxt}</small><b>${res ? (days === 1 ? bounceRateTxt(last && last.bounces, last && last.sessions) : fmt(week)) : "—"}</b></div>
        </div>
        <div class="site-card-spark">${spark}</div>
      </a>`;
    }).join("");

    // 跨站点汇总：近 7 天每日浏览量合计（柱状）与站点排行
    const seriesMap = new Map();
    results.forEach((res) => {
      if (!res || !Array.isArray(res.series)) return;
      for (const pt of res.series) seriesMap.set(pt.d, (seriesMap.get(pt.d) || 0) + (Number(pt.pv) || 0));
    });
    const combined = Array.from(seriesMap.entries()).sort((a, b) => (a[0] < b[0] ? -1 : 1));
    let trendBars = "";
    if (combined.length) {
      const maxV = Math.max(1, ...combined.map((x) => x[1]));
      const W = 640;
      const H = 150;
      const pad = { l: 8, r: 8, t: 14, b: 22 };
      const bw = (W - pad.l - pad.r) / combined.length;
      // 超过 16 个日期点时按间隔显示横轴标签，避免挤在一起
      const labelStep = combined.length > 16 ? Math.ceil(combined.length / 10) : 1;
      const bars = combined.map(([d, v], i) => {
        const h = Math.max(2, (v / maxV) * (H - pad.t - pad.b));
        const x = pad.l + i * bw + bw * 0.18;
        const y = H - pad.b - h;
        const label = i % labelStep === 0 ? `<text x="${(x + bw * 0.32).toFixed(1)}" y="${H - 6}" text-anchor="middle" font-size="10" fill="var(--ink-3)">${esc(d.slice(5))}</text>` : "";
        return `<g><rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${(bw * 0.64).toFixed(1)}" height="${h.toFixed(1)}" rx="4" fill="var(--aqua)" opacity="${v ? 0.85 : 0.2}"><title>${esc(d)} · ${fmt(v)} 次浏览</title></rect>${label}</g>`;
      }).join("");
      trendBars = `<svg class="ov-trend" viewBox="0 0 ${W} ${H}" role="img" aria-label="跨站点${periodTxt}浏览趋势">${bars}</svg>`;
    }
    const rankKey = sortKey === "uv" ? "uv" : "pv";
    const ranked = sites
      .map((s, i) => {
        const rr = results[i] && results[i].range;
        return { s, week: rr ? Number(rr[rankKey]) || 0 : 0 };
      })
      .filter((x) => x.week > 0)
      .sort((a, b) => b.week - a.week)
      .slice(0, 5);
    const maxWeek = ranked.length ? Math.max(1, ranked[0].week) : 1;
    const rankHtml = ranked.length
      ? `<div class="ov-rank">${ranked.map((x, i) => `<a class="ov-rank-row" href="#/site/${encodeURIComponent(x.s.id)}"><span class="ov-rank-no">${i + 1}</span><span class="ov-rank-name">${esc(x.s.name)}</span><div class="ov-rank-bar"><i style="width:${Math.max(4, (x.week / maxWeek) * 100)}%"></i></div><b>${fmt(x.week)}</b></a>`).join("")}</div>`
      : `<div class="empty-mini">${periodTxt}还没有访问数据</div>`;
    const ovCharts = `<div class="ov-charts">
        <div class="card"><div class="card-head"><div><h2 class="card-title">跨站点趋势</h2><p class="card-sub">所有站点${periodTxt}每日浏览量合计</p></div></div><div class="card-body">${trendBars || `<div class="empty-mini">${periodTxt}还没有访问数据</div>`}</div></div>
        <div class="card"><div class="card-head"><div><h2 class="card-title">站点排行</h2><p class="card-sub">按${periodTxt}${rankKey === "uv" ? "访客数" : "浏览量"} · 前 5 名</p></div></div><div class="card-body">${rankHtml}</div></div>
      </div>`;

    // 站点对比表：近 7 天核心指标横向对比
    const compareRows = sites
      .map((s, i) => {
        const res = results[i];
        if (!res || !res.range) return null;
        const r = res.range;
        const sessions = r.sessions || 0;
        return {
          s,
          pv: r.pv || 0,
          uv: r.uv || 0,
          sessions,
          bounce: sessions ? ((r.bounces || 0) / sessions) * 100 : 0,
          avgDur: sessions ? (r.dur || 0) / sessions : 0,
          depth: sessions ? (r.pv || 0) / sessions : 0,
        };
      })
      .filter(Boolean);
    const ovCompare = compareRows.length
      ? `<div class="card ov-compare-card">
          <div class="card-head"><div><h2 class="card-title">站点对比</h2><p class="card-sub">${periodTxt}核心指标横向对比 · ${sortLabel}</p></div></div>
          <div class="card-body"><div class="ps-wrap"><table class="ps-table ov-compare">
            <thead><tr><th>站点</th><th>浏览</th><th>访客</th><th>访问次数</th><th>跳出率</th><th>平均停留</th><th>页/次</th></tr></thead>
            <tbody>${compareRows.map((x) => `<tr>
              <td class="ps-page"><a href="#/site/${encodeURIComponent(x.s.id)}">${esc(x.s.name)}</a></td>
              <td>${fmt(x.pv)}</td><td>${fmt(x.uv)}</td><td>${fmt(x.sessions)}</td>
              <td>${x.sessions ? x.bounce.toFixed(1) + "%" : "—"}</td>
              <td>${x.sessions && x.avgDur ? esc(plainDur(Math.round(x.avgDur))) : "—"}</td>
              <td>${x.depth ? x.depth.toFixed(1) : "0"}</td>
            </tr>`).join("")}</tbody>
          </table></div></div>
        </div>`
      : "";

    const addCard = `<button class="site-card is-add" id="ovAddCard" type="button">
        <i>${icon("plus")}</i><b>新建站点</b><span>接入另一个站点</span>
      </button>`;

    body.innerHTML = `${summary}${ovCharts}${ovCompare}<div class="site-grid">${cards}${addCard}</div>${totalSites > 12 ? `<p class="muted" style="margin-top:14px;font-size:12.5px">仅展示前 12 个站点，其余请到「站点」页查看。</p>` : ""}`;
    const add = $("#ovAddCard");
    if (add) add.addEventListener("click", () => openSiteForm(null));
  }

  async function exportConfigBackup() {
    try {
      const res = await api("/api/admin", { method: "POST", token: state.token, body: { action: "backup.export" } });
      const data = res.data || {};
      const payload = { ...data, exportedAt: data.exportedAt || Date.now(), app: "guanchao" };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const d = new Date();
      a.href = url;
      a.download = `guanchao-backup-${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      toast(`已导出 ${(data.sites || []).length} 个站点与 ${(data.shares || []).length} 条分享令牌`);
    } catch (err) {
      toast(err.message || "导出配置失败");
    }
  }

  async function importConfigBackup(file) {
    if (file.size > 2 * 1024 * 1024) {
      toast("备份文件过大（最多 2 MB）");
      return;
    }
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch (err) {
      toast("备份文件不是合法的 JSON");
      return;
    }
    if (!data || typeof data !== "object" || !Array.isArray(data.sites)) {
      toast("备份文件格式不正确");
      return;
    }
    const siteCount = data.sites.length;
    const shareCount = Array.isArray(data.shares) ? data.shares.length : 0;
    openConfirm({
      title: "恢复配置",
      html: `将导入备份中的 <b>${siteCount}</b> 个站点配置与 <b>${shareCount}</b> 条分享令牌。<br>同编号站点会被备份里的配置覆盖，统计数据不受影响；备份里没有的站点不会被删除。`,
      button: "确认导入",
      onConfirm: async () => {
        const res = await api("/api/admin", { method: "POST", token: state.token, body: { action: "backup.import", data } });
        state.sites = null;
        closeModal();
        toast(`已恢复 ${res.sites || 0} 个站点、${res.shares || 0} 条分享` + (res.skipped ? `，跳过 ${res.skipped} 项` : ""));
        await renderSitesInner();
      },
    });
  }

