  /* ================= 路由 ================= */

  function parseRoute() {
    const raw = (location.hash || "").replace(/^#/, "") || "/";
    const qi = raw.indexOf("?");
    const path = qi >= 0 ? raw.slice(0, qi) : raw;
    const params = new URLSearchParams(qi >= 0 ? raw.slice(qi + 1) : "");
    const parts = path.split("/").filter(Boolean);
    if (!parts.length) return { name: "overview", params };
    if (parts[0] === "sites") return { name: "sites", params };
    if (parts[0] === "guide") return { name: "guide", params };
    if (parts[0] === "settings") return { name: "settings", params };
    if (parts[0] === "site" && parts[1]) return { name: "site", id: decodeURIComponent(parts[1]), params };
    return { name: "overview", params };
  }

  function markNav(name) {
    $$("#nav a").forEach((a) => {
      const on = a.getAttribute("data-nav") === name;
      a.classList.toggle("active", on);
      if (on) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
  }

  async function onRoute() {
    clearInterval(state.timer);
    state.timer = null;
    stopInstallWatch();
    closeDrawer();
    const route = parseRoute();
    state.route = route;
    // 嵌入模式：?embed=1 时隐藏侧边导航与只读横幅，只保留看板内容（仍支持公开站点或分享令牌）
    // 记住嵌入状态：看板内切换周期 / 自定义区间会重写 hash，需要继续带上 embed=1，避免 iframe 里突然露出侧边栏
    const embed = route.name === "site" && (route.params.get("embed") === "1" || state.embed);
    state.embed = embed;
    document.documentElement.classList.toggle("embed-mode", embed);

    if (route.name === "site") {
      const d = parseInt(route.params.get("days") || "7", 10);
      state.siteDays = [1, 7, 30, 90].includes(d) ? d : 7;
      const from = String(route.params.get("from") || "");
      const to = String(route.params.get("to") || "");
      const cmpFrom = String(route.params.get("cmpFrom") || "");
      const cmpTo = String(route.params.get("cmpTo") || "");
      const dateOk = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s);
      const spanOk = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000) + 1 <= 90;
      state.siteFrom = dateOk(from) && dateOk(to) && from <= to ? from : "";
      state.siteTo = state.siteFrom ? to : "";
      // 自定义对比区间：成对合法、顺序正确且不超过 90 天才采用，否则当作未指定
      state.siteCmpFrom = dateOk(cmpFrom) && dateOk(cmpTo) && cmpFrom <= cmpTo && spanOk(cmpFrom, cmpTo) ? cmpFrom : "";
      state.siteCmpTo = state.siteCmpFrom ? cmpTo : "";
      state.shareToken = String(route.params.get("share") || "").trim();
      await openSite(route.id);
      return;
    }

    if (!state.token) {
      showLogin();
      return;
    }
    showShell();
    markNav(route.name);
    if (route.name === "settings") { renderSettings(); return; }
    if (route.name === "overview") { await renderOverview(); return; }
    if (route.name === "sites") { await renderSites(); return; }
    if (route.name === "guide") {
      if (!state.sites) {
        try { await loadSites(); } catch (err) {
          if (err.status === 401) { clearToken(); showLogin("登录已过期，请重新登录。"); return; }
        }
      }
      renderGuide();
      return;
    }
    location.hash = "#/";
  }

  /* ================= 看板：打开与刷新 ================= */

  function statsUrl(id, days, fresh, share, from, to, cmpFrom, cmpTo) {
    const range = from && to ? `&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}` : "";
    const cmp = cmpFrom && cmpTo ? `&cmpFrom=${encodeURIComponent(cmpFrom)}&cmpTo=${encodeURIComponent(cmpTo)}` : "";
    return `/api/stats?site=${encodeURIComponent(id)}&days=${days}${range}${cmp}${fresh ? "&fresh=1" : ""}${share ? "&share=" + encodeURIComponent(share) : ""}`;
  }

  async function openSite(id) {
    showShell();
    markNav("");
    $("#view").innerHTML = dashboardSkeleton();
    window.scrollTo(0, 0);
    const seq = ++state.viewSeq;
    const share = state.shareToken || "";
    const from = state.siteFrom;
    const to = state.siteTo;
    const cmpFrom = state.siteCmpFrom;
    const cmpTo = state.siteCmpTo;
    let data = null;
    let readOnly = false;

    try {
      if (state.token) {
        try {
          data = await api(statsUrl(id, state.siteDays, false, "", from, to, cmpFrom, cmpTo), { token: state.token });
        } catch (err) {
          if (err.status === 401) {
            clearToken();
          } else if (err.status === 404) {
            if (seq === state.viewSeq) renderNotFound(id);
            return;
          } else {
            throw err;
          }
        }
      }
      if (!data) {
        data = await api(statsUrl(id, state.siteDays, false, share, from, to, cmpFrom, cmpTo));
        readOnly = true;
      }
    } catch (err) {
      if (seq !== state.viewSeq) return;
      if (err.status === 401) {
        showLogin(share ? "分享链接无效或已过期，请登录后查看。" : "这个站点需要登录后查看。");
        return;
      }
      if (err.status === 404) { renderNotFound(id); return; }
      renderErrorView(err.message, () => openSite(id));
      return;
    }
    if (seq !== state.viewSeq) return;

    // 服务端不认可的对比区间（例如晚于今天）会被忽略，前端同步清空，避免定时刷新时参数一直对不上
    if (!data.cmp && state.siteCmpFrom) { state.siteCmpFrom = ""; state.siteCmpTo = ""; }
    state.lastStats = data;
    state.siteReadOnly = readOnly;
    state.siteId = id;
    paintSite(data, readOnly);
    scheduleRefresh(id, readOnly);
  }

  function scheduleRefresh(id, readOnly) {
    clearInterval(state.timer);
    state.timer = setInterval(() => {
      if (document.hidden) return;
      if (state.route.name !== "site" || state.route.id !== id) return;
      refreshSite(id, readOnly);
    }, 30000);
  }

  /* 空数据站点的接入自检：每 4 秒轮询一次，最多 3 分钟；收到首条数据后由 paintSite 停止 */
  function stopInstallWatch() {
    if (state.installTimer) {
      clearInterval(state.installTimer);
      state.installTimer = null;
    }
    state.installStartedAt = 0;
  }

  function startInstallWatch(id, readOnly) {
    if (readOnly || !state.token || state.installTimer) return;
    const startedAt = Date.now();
    state.installStartedAt = startedAt;
    state.installTimer = setInterval(async () => {
      if (state.route.name !== "site" || state.route.id !== id) { stopInstallWatch(); return; }
      if (document.hidden) return;
      const st = $("#installPollTxt");
      if (Date.now() - startedAt > 180000) {
        stopInstallWatch();
        if (st) st.textContent = "已等待 3 分钟仍未收到数据，请按下方清单排查，或点「立即检测」重试。";
        return;
      }
      const elapsed = Math.round((Date.now() - startedAt) / 1000);
      if (st) st.textContent = `正在等待你的网站上报数据… 已等待 ${elapsed} 秒（每 4 秒自动检测一次）`;
      await refreshSite(id, readOnly, { install: true });
    }, 4000);
  }

  async function refreshSite(id, readOnly, opts) {
    if (state.refreshing) return;
    state.refreshing = true;
    try {
      const manual = !!(opts && opts.manual);
      const from = state.siteFrom;
      const to = state.siteTo;
      const cmpFrom = state.siteCmpFrom;
      const cmpTo = state.siteCmpTo;
      const data = await api(
        statsUrl(id, state.siteDays, manual, readOnly ? state.shareToken : "", from, to, cmpFrom, cmpTo),
        readOnly ? {} : { token: state.token }
      );
      const sameRange = (from && to ? data.from === from && data.to === to : data.days === state.siteDays) &&
        (data.cmpFrom || "") === (cmpFrom || "") && (data.cmpTo || "") === (cmpTo || "");
      const emptyNow = data && data.range && data.range.pv === 0 && (!data.range.events || data.range.events.length === 0);
      // 空站点轮询时保持当前接入引导 DOM 不动，避免每 4 秒重绘 / 重置滚动位置
      if (opts && opts.install && emptyNow) {
        state.lastStats = data;
        return;
      }
      if (state.route.name === "site" && state.route.id === id && sameRange) {
        state.lastStats = data;
        state.siteReadOnly = readOnly;
        paintSite(data, readOnly, opts || {});
        if (opts && opts.install) toast("已收到第一条访问，看板已更新");
      }
    } catch (err) {
      if (opts && opts.manual) toast(err.message || "刷新失败，请稍后再试");
    } finally {
      state.refreshing = false;
      const btn = $("#refreshBtn");
      if (btn) btn.classList.remove("is-spinning");
    }
  }

  function repaintCharts() {
    const data = state.lastStats;
    if (!data) return;
    const trendEl = $("#trendChart");
    if (trendEl) renderTrend(trendEl, data);
    const devEl = $("#deviceChart");
    if (devEl) renderDonut(devEl, data.range.devices, data.range.pv);
  }

  function dashboardSkeleton() {
    return `<div class="dash-head"><div class="dash-title">
        <div class="skel" style="width:120px;height:12px"></div>
        <div class="skel" style="width:220px;height:26px;margin-top:12px"></div>
        <div class="skel" style="width:300px;height:13px;margin-top:12px"></div>
      </div></div>
      <div class="kpis">${'<div class="skel sk-kpi"></div>'.repeat(5)}</div>
      <div class="dash-grid"><div class="skel sk-card"></div><div class="skel sk-card"></div></div>`;
  }

  function renderNotFound(id) {
    $("#view").innerHTML = `<div class="card empty-board" style="margin-top:6px">
      <div class="eb-icon">${icon("wave")}</div>
      <h3>没有找到站点「${esc(id)}」</h3>
      <p>这个站点可能已被删除，或者编号写错了。</p>
      <div class="eb-actions"><a class="btn btn-primary" href="#/">回到总览</a></div>
    </div>`;
  }
  function renderErrorView(message, retry) {
    $("#view").innerHTML = `<div class="card empty-board" style="margin-top:6px">
      <div class="eb-icon">${icon("wave")}</div>
      <h3>数据没能加载出来</h3>
      <p>${esc(message || "请稍后再试。")}</p>
      <div class="eb-actions"><button class="btn btn-primary" id="errRetry" type="button">重新加载</button></div>
    </div>`;
    const b = $("#errRetry");
    if (b) b.onclick = retry;
  }

