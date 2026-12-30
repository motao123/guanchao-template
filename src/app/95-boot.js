  /* ================= 事件绑定与启动 ================= */

  function bindGlobal() {
    $("#loginForm").addEventListener("submit", onLoginSubmit);
    $("#nav").addEventListener("click", (ev) => { if (ev.target.closest("a")) closeDrawer(); });
    $("#menuBtn").addEventListener("click", openDrawer);
    $("#scrim").addEventListener("click", closeDrawer);
    $("#themeBtn").addEventListener("click", toggleTheme);
    $("#themeBtnM").addEventListener("click", toggleTheme);
    $("#modal").addEventListener("click", (ev) => { if (ev.target.closest("[data-close]")) closeModal(); });
    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") {
        if (!$("#modal").hidden) closeModal();
        closeDrawer();
        return;
      }
      if (ev.key === "Tab" && !$("#modal").hidden) {
        const list = modalFocusables();
        if (!list.length) { ev.preventDefault(); return; }
        const first = list[0];
        const last = list[list.length - 1];
        const active = document.activeElement;
        if (!active || !$("#modal").contains(active)) {
          ev.preventDefault();
          (ev.shiftKey ? last : first).focus();
          return;
        }
        if (ev.shiftKey && active === first) {
          ev.preventDefault();
          last.focus();
        } else if (!ev.shiftKey && active === last) {
          ev.preventDefault();
          first.focus();
        }
      }
    });
    document.addEventListener("click", async (ev) => {
      const copyBtn = ev.target.closest("[data-copy]");
      if (copyBtn) {
        const ok = await copyText(copyBtn.getAttribute("data-copy") || "");
        toast(ok ? "已复制" : "复制失败，请手动选择复制");
        return;
      }
      const moreBtn = ev.target.closest("[data-more]");
      if (moreBtn) {
        const list = moreBtn.previousElementSibling;
        if (list && list.classList.contains("rank-list")) {
          const expanded = list.classList.toggle("expanded");
          moreBtn.textContent = expanded ? "收起" : (moreBtn.getAttribute("data-more-label") || "展开全部");
        }
      }
    });
    window.addEventListener("resize", debounce(() => {
      if (state.route.name === "site" && state.lastStats) repaintCharts();
    }, 160));
    window.addEventListener("hashchange", onRoute);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) return;
      if (state.route.name === "site" && state.lastStats) refreshSite(state.route.id, state.siteReadOnly);
      else if (state.route.name === "overview") refreshOverview(false);
    });
  }

  function boot() {
    applyRuntimeMeta();
    applyTheme(currentTheme());
    bindGlobal();
    if (!location.hash) {
      try { history.replaceState(null, "", "#/"); } catch (err) { location.hash = "#/"; }
    }
    onRoute();
  }

  boot();
})();
