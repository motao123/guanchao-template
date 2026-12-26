  /* ================= 自定义日期范围 ================= */

  /** 保存视图时，若区间正好等于某个快捷周期则存成相对周期（days），避免日期过期 */
  function viewPresetDays(from, to, today) {
    if (to !== today) return 0;
    if (from === today) return 1;
    if (from === shiftDayStr(today, -6)) return 7;
    if (from === shiftDayStr(today, -29)) return 30;
    if (from === shiftDayStr(today, -89)) return 90;
    return 0;
  }
  function viewSummaryText(v) {
    const base = v.from && v.to ? `${v.from.slice(5)} ~ ${v.to.slice(5)}` : v.days === 1 ? "今日" : `近 ${v.days || 7} 天`;
    return base + (v.cmpFrom && v.cmpTo ? ` · 对比 ${v.cmpFrom.slice(5)} ~ ${v.cmpTo.slice(5)}` : "");
  }

  function openRangeModal(site, data) {
    const today = (data && data.today) || new Date().toISOString().slice(0, 10);
    const curFrom = state.siteFrom || (data && data.from) || shiftDayStr(today, -6);
    const curTo = state.siteTo || (data && data.to) || today;
    const curCmpFrom = state.siteCmpFrom || "";
    const curCmpTo = state.siteCmpTo || "";
    const canManage = !!(state.token && !state.siteReadOnly);
    const views = Array.isArray(site.views) ? site.views.slice() : [];
    const viewsListHtml = () => views.length
      ? views.map((v) => `<span class="view-tag"><b>${esc(v.name)}</b><em>${esc(viewSummaryText(v))}</em><button type="button" class="view-tag-x" data-view-del="${esc(v.name)}" title="删除视图" aria-label="删除视图 ${esc(v.name)}">${icon("close")}</button></span>`).join("")
      : `<span class="view-empty">还没有保存的视图，设置好区间后可以在下面存下来。</span>`;
    openModal("自定义日期范围", `<form class="modal-form range-form" id="rangeForm" novalidate autocomplete="off">
        <div class="range-presets" role="group" aria-label="快捷区间">
          ${[[7, "近 7 天"], [14, "近 14 天"], [30, "近 30 天"], [60, "近 60 天"]].map(([n, t]) => `<button type="button" class="btn btn-soft btn-sm" data-preset="${n}">${t}</button>`).join("")}
          <button type="button" class="btn btn-soft btn-sm" data-preset="month">本月</button>
          <button type="button" class="btn btn-soft btn-sm" data-preset="lastmonth">上月</button>
        </div>
        <div class="range-inputs">
          <label class="field"><span class="field-label">开始日期</span><input id="rangeFrom" type="date" max="${esc(today)}" value="${esc(curFrom)}"></label>
          <label class="field"><span class="field-label">结束日期</span><input id="rangeTo" type="date" max="${esc(today)}" value="${esc(curTo)}"></label>
        </div>
        <div class="range-cmp">
          <div class="range-cmp-head"><span class="field-label">对比区间（可选）</span><button type="button" class="link-btn" id="rangeCmpClear">恢复默认对比</button></div>
          <div class="range-inputs">
            <label class="field"><span class="field-label">对比开始</span><input id="rangeCmpFrom" type="date" max="${esc(today)}" value="${esc(curCmpFrom)}"></label>
            <label class="field"><span class="field-label">对比结束</span><input id="rangeCmpTo" type="date" max="${esc(today)}" value="${esc(curCmpTo)}"></label>
          </div>
          <p class="field-hint">留空时自动对比紧邻的前一段等长区间；填写后改为对比这段任意日期（同样最长 90 天，趋势图按结束日对齐）。</p>
        </div>
        ${canManage ? `<div class="range-views" id="rangeViews">
          <span class="field-label">保存的视图</span>
          <div class="range-view-list" id="viewList">${viewsListHtml()}</div>
          <div class="range-view-save">
            <input id="viewName" type="text" maxlength="16" placeholder="给这组区间起个名字（最多 16 字）" aria-label="视图名称" autocomplete="off">
            <button type="button" class="btn btn-soft btn-sm" id="viewSave">${icon("book")}<span>保存为视图</span></button>
          </div>
          <p class="field-hint">视图最多 8 个，保存在站点里；看板标题下方会显示视图标签，点一下即可切换到对应的区间与对比区间。</p>
        </div>` : ""}
        <p class="form-error" id="rangeError" hidden></p>
        <div class="modal-actions">
          <button type="button" class="btn btn-soft" data-close="1">取消</button>
          <button type="submit" class="btn btn-primary" id="rangeApply">应用区间</button>
        </div>
      </form>`);

    const fail = (msg) => {
      const err = $("#rangeError");
      if (err) { err.textContent = msg; err.hidden = false; }
      return null;
    };
    const spanOf = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000) + 1;
    const setRange = (from, to) => {
      const f = $("#rangeFrom");
      const t = $("#rangeTo");
      if (f) f.value = from;
      if (t) t.value = to;
      const err = $("#rangeError");
      if (err) err.hidden = true;
    };
    // 读取并校验当前区间与对比区间；不合法时把原因显示在 #rangeError 并返回 null
    const readRange = () => {
      const from = $("#rangeFrom").value;
      const to = $("#rangeTo").value;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return fail("请选择开始和结束日期。");
      if (from > to) return fail("开始日期不能晚于结束日期。");
      if (to > today) return fail("结束日期不能晚于今天。");
      if (spanOf(from, to) > 90) return fail("区间最长 90 天，请缩短后再试。");
      const cf = (($("#rangeCmpFrom") || {}).value || "").trim();
      const ct = (($("#rangeCmpTo") || {}).value || "").trim();
      let cmpFrom = "";
      let cmpTo = "";
      if (cf || ct) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(cf) || !/^\d{4}-\d{2}-\d{2}$/.test(ct)) return fail("对比区间需要同时填写开始和结束日期。");
        if (cf > ct) return fail("对比区间的开始日期不能晚于结束日期。");
        if (ct > today) return fail("对比区间的结束日期不能晚于今天。");
        if (spanOf(cf, ct) > 90) return fail("对比区间最长 90 天，请缩短后再试。");
        cmpFrom = cf;
        cmpTo = ct;
      }
      return { from, to, cmpFrom, cmpTo };
    };
    $$("#modalBody [data-preset]").forEach((b) => {
      b.addEventListener("click", () => {
        const p = b.getAttribute("data-preset");
        if (p === "month") {
          setRange(today.slice(0, 8) + "01", today);
        } else if (p === "lastmonth") {
          const first = today.slice(0, 8) + "01";
          const lastPrev = shiftDayStr(first, -1);
          setRange(lastPrev.slice(0, 8) + "01", lastPrev);
        } else {
          const n = Math.max(1, Math.min(90, Number(p) || 7));
          setRange(shiftDayStr(today, -(n - 1)), today);
        }
      });
    });
    const cmpClearBtn = $("#rangeCmpClear");
    if (cmpClearBtn) {
      cmpClearBtn.addEventListener("click", () => {
        const a = $("#rangeCmpFrom");
        const b = $("#rangeCmpTo");
        if (a) a.value = "";
        if (b) b.value = "";
        const err = $("#rangeError");
        if (err) err.hidden = true;
      });
    }
    const form = $("#rangeForm");
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const cur = readRange();
      if (!cur) return;
      closeModal();
      const share = state.shareToken ? `&share=${encodeURIComponent(state.shareToken)}` : "";
      const embed = state.embed ? "&embed=1" : "";
      const cmpQ = cur.cmpFrom ? `&cmpFrom=${cur.cmpFrom}&cmpTo=${cur.cmpTo}` : "";
      location.hash = `#/site/${encodeURIComponent(site.id)}?from=${cur.from}&to=${cur.to}${cmpQ}${share}${embed}`;
    });

    // 保存的视图：保存 / 删除（仅登录且非只读时显示）
    if (canManage) {
      const rerenderViews = () => {
        const listEl = $("#viewList");
        if (listEl) listEl.innerHTML = viewsListHtml();
      };
      const persistViews = async (list, okMsg) => {
        const res = await api("/api/admin", { method: "POST", token: state.token, body: { action: "sites.update", id: site.id, views: list } });
        const next = Array.isArray(res.site && res.site.views) ? res.site.views : list;
        views.length = 0;
        for (const v of next) views.push(v);
        site.views = next;
        if (data && data.site) data.site.views = next;
        rerenderViews();
        if (okMsg) toast(okMsg);
        // 用当前统计数据直接重绘看板，让标题下方的视图标签立即出现 / 消失（避免命中 12 秒统计缓存拿到旧视图）
        if (state.lastStats && state.lastStats.site && state.lastStats.site.id === site.id && state.route.name === "site") {
          paintSite(state.lastStats, state.siteReadOnly);
        } else if (state.route.name === "site") {
          refreshSite(site.id, state.siteReadOnly, { manual: true });
        }
      };
      const listEl = $("#viewList");
      if (listEl) {
        listEl.addEventListener("click", async (ev) => {
          const del = ev.target.closest("[data-view-del]");
          if (!del) return;
          const name = del.getAttribute("data-view-del");
          try {
            await persistViews(views.filter((v) => v.name !== name), `视图「${name}」已删除`);
          } catch (err) {
            fail(err.message || "删除视图失败，请稍后再试");
          }
        });
      }
      const saveBtn = $("#viewSave");
      if (saveBtn) {
        saveBtn.addEventListener("click", async () => {
          const cur = readRange();
          if (!cur) return;
          const nameEl = $("#viewName");
          const name = String((nameEl && nameEl.value) || "").replace(/\s+/g, " ").trim().slice(0, 16);
          if (!name) return fail("请先给视图起个名字。");
          const preset = viewPresetDays(cur.from, cur.to, today);
          const view = { name, days: preset || spanOf(cur.from, cur.to), from: preset ? "" : cur.from, to: preset ? "" : cur.to, cmpFrom: cur.cmpFrom, cmpTo: cur.cmpTo };
          const next = views.slice();
          const idx = next.findIndex((v) => v.name === name);
          if (idx >= 0) next[idx] = view;
          else next.push(view);
          if (next.length > 8) return fail("视图最多保存 8 个，请先删除一个。");
          saveBtn.disabled = true;
          try {
            await persistViews(next, idx >= 0 ? `视图「${name}」已更新` : `视图「${name}」已保存`);
            if (nameEl) nameEl.value = "";
          } catch (err) {
            fail(err.message || "保存视图失败，请稍后再试");
          } finally {
            saveBtn.disabled = false;
          }
        });
      }
    }
  }

  /* ================= 推广链接生成 ================= */

  function openUtmModal(site) {
    const domain = (site.domains || []).find((d) => d && d !== "*" && !d.startsWith("*.")) || "example.com";
    const base = `https://${domain}/`;
    openModal("推广链接生成", `<div class="utm-box">
        <label class="field"><span class="field-label">目标链接</span>
          <input id="utmBase" type="url" value="${esc(base)}" placeholder="https://example.com/page" spellcheck="false" autocomplete="off">
        </label>
        <div class="utm-grid">
          <label class="field"><span class="field-label">来源 source</span><input id="utmSource" type="text" list="utmSourceList" placeholder="wechat" spellcheck="false" autocomplete="off"></label>
          <label class="field"><span class="field-label">媒介 medium</span><input id="utmMedium" type="text" list="utmMediumList" placeholder="social" spellcheck="false" autocomplete="off"></label>
          <label class="field"><span class="field-label">活动名称 campaign</span><input id="utmCampaign" type="text" placeholder="launch-2027" spellcheck="false" autocomplete="off"></label>
          <label class="field"><span class="field-label">内容 content（可选）</span><input id="utmContent" type="text" placeholder="header-link" spellcheck="false" autocomplete="off"></label>
        </div>
        <datalist id="utmSourceList">
          <option value="wechat"></option><option value="weibo"></option><option value="zhihu"></option><option value="xiaohongshu"></option><option value="douyin"></option><option value="github"></option><option value="newsletter"></option><option value="baidu"></option><option value="google"></option>
        </datalist>
        <datalist id="utmMediumList">
          <option value="social"></option><option value="cpc"></option><option value="email"></option><option value="banner"></option><option value="referral"></option><option value="qr"></option>
        </datalist>
        <p class="field-hint">带 utm 参数的访问会自动归到看板的「推广渠道」（来源 / 媒介 / 活动名称）。</p>
        <div class="utm-out-wrap">
          <span class="field-label">生成的链接</span>
          <div class="utm-out"><code id="utmOut"></code><button type="button" class="btn btn-primary btn-sm" id="utmCopy">${icon("copy")}<span>复制</span></button></div>
        </div>
      </div>`);

    const build = () => {
      const out = $("#utmOut");
      if (!out) return;
      let url;
      try {
        url = new URL($("#utmBase").value.trim());
      } catch (err) {
        out.textContent = "请填写完整链接，例如 https://example.com/page";
        out.classList.add("is-error");
        return;
      }
      if (url.protocol !== "http:" && url.protocol !== "https:") {
        out.textContent = "链接需以 http:// 或 https:// 开头";
        out.classList.add("is-error");
        return;
      }
      out.classList.remove("is-error");
      const fields = [["utm_source", "#utmSource"], ["utm_medium", "#utmMedium"], ["utm_campaign", "#utmCampaign"], ["utm_content", "#utmContent"]];
      for (const [key, sel] of fields) {
        const val = $(sel).value.trim();
        if (val) url.searchParams.set(key, val);
        else url.searchParams.delete(key);
      }
      const text = url.toString();
      out.textContent = text;
      const copyBtn = $("#utmCopy");
      if (copyBtn) copyBtn.setAttribute("data-utm", text);
    };
    ["#utmBase", "#utmSource", "#utmMedium", "#utmCampaign", "#utmContent"].forEach((sel) => {
      const el = $(sel);
      if (el) el.addEventListener("input", build);
    });
    const copyBtn = $("#utmCopy");
    if (copyBtn) {
      copyBtn.addEventListener("click", async () => {
        const text = copyBtn.getAttribute("data-utm") || "";
        if (!text) return;
        const ok = await copyText(text);
        toast(ok ? "推广链接已复制" : "复制失败，请手动选择复制");
      });
    }
    build();
  }

  /* ================= 转化目标配置 ================= */

  function openGoalsModal(site, goals, data) {
    const current = Array.isArray(goals) ? goals.slice(0, 5) : [];
    const r = (data && data.range) || {};
    const labels = site.labels && typeof site.labels === "object" ? site.labels : {};
    const titles = r.titles && typeof r.titles === "object" ? r.titles : {};
    const opts = [];
    const seen = new Set();
    const addOpt = (v) => { if (v && !seen.has(v)) { seen.add(v); opts.push(v); } };
    current.forEach(addOpt);
    (r.pages || []).forEach(([k]) => addOpt(k));
    (r.events || []).forEach(([k]) => addOpt(k));
    const datalist = `<datalist id="glList">${opts.map((v) => {
      const nm = pageDisplayName(labels, titles, v);
      const hint = nm && nm !== v ? nm : (v[0] === "/" ? "页面路径" : "自定义事件");
      return `<option value="${esc(v)}">${esc(hint)}</option>`;
    }).join("")}</datalist>`;
    const rowHtml = (val, i) => `<div class="fn-field" data-gl-row>
        <span class="fn-field-no">${i + 1}</span>
        <input type="text" list="glList" maxlength="160" data-gl-input placeholder="${i === 0 ? "事件名、页面路径或带属性条件，例如 下载 类型=PDF 或 /signup" : "再添加一个目标（可留空）"}" value="${esc(val || "")}" spellcheck="false" autocomplete="off">
        <button class="icon-btn fn-del" type="button" data-gl-del title="删除这个目标" aria-label="删除这个目标">${icon("close")}</button>
      </div>`;
    const rowsInit = current.length ? current : [""];
    openModal("设置转化目标", `<form class="modal-form fn-form" id="glForm" novalidate>
        <p class="modal-note">最多 5 个目标：以 <span class="ic">/</span> 开头的是页面路径（按浏览量计数），其余按自定义事件名匹配（按事件次数计数）；事件后可加属性条件，写成「事件名 键=值」（例如 <span class="ic">下载 类型=PDF</span>，只按该属性值的次数计数，不统计来源）。转化率 = 转化次数 ÷ 访问次数。</p>
        <div class="fn-fields" id="glFields">${rowsInit.map(rowHtml).join("")}</div>
        <button class="btn btn-soft btn-sm fn-add" id="glAdd" type="button"${rowsInit.length >= 5 ? " disabled" : ""}>${icon("plus")}<span>添加目标</span></button>
        ${datalist}
        <p class="form-error" id="glError" hidden></p>
        <div class="modal-actions">
          <button type="button" class="btn btn-soft" data-close="1">取消</button>
          ${current.length ? `<button type="button" class="btn btn-ghost danger-text" id="glClear">清除目标</button>` : ""}
          <button type="submit" class="btn btn-primary" id="glSave">保存目标</button>
        </div>
      </form>`);
    const form = $("#glForm");
    const fields = $("#glFields");
    const errEl = $("#glError");
    const fail = (msg) => { if (errEl) { errEl.textContent = msg; errEl.hidden = false; } };
    const renumber = () => {
      const rows = $$("[data-gl-row]", fields);
      rows.forEach((row, i) => { const n = $(".fn-field-no", row); if (n) n.textContent = String(i + 1); });
      const add = $("#glAdd");
      if (add) add.disabled = rows.length >= 5;
    };
    if (fields) {
      fields.addEventListener("click", (ev) => {
        const del = ev.target.closest("[data-gl-del]");
        if (!del) return;
        const rows = $$("[data-gl-row]", fields);
        if (rows.length <= 1) {
          const inp = $("[data-gl-input]", rows[0]);
          if (inp) inp.value = "";
          return;
        }
        del.closest("[data-gl-row]").remove();
        renumber();
      });
    }
    const addBtn = $("#glAdd");
    if (addBtn) {
      addBtn.addEventListener("click", () => {
        const rows = $$("[data-gl-row]", fields);
        if (rows.length >= 5) return;
        fields.insertAdjacentHTML("beforeend", rowHtml("", rows.length));
        renumber();
        const inputs = $$("[data-gl-input]", fields);
        const last = inputs[inputs.length - 1];
        if (last) last.focus();
      });
    }
    const saveGoals = async (list, okMsg) => {
      const res = await api("/api/admin", { method: "POST", token: state.token, body: { action: "sites.update", id: site.id, goals: list } });
      state.sites = null;
      if (res && res.site) {
        site.goals = Array.isArray(res.site.goals) ? res.site.goals : [];
        site.goal = res.site.goal || "";
      }
      closeModal();
      toast(okMsg);
      if (state.route.name === "site" && state.route.id === site.id) await refreshSite(site.id, state.siteReadOnly, { manual: true });
    };
    if (form) {
      form.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        if (errEl) errEl.hidden = true;
        const vals = $$("[data-gl-input]", fields).map((el) => el.value.trim()).filter(Boolean);
        const uniq = Array.from(new Set(vals));
        if (!uniq.length) return fail("至少填写 1 个转化目标（事件名或页面路径）。");
        if (uniq.length > 5) return fail("最多设置 5 个转化目标。");
        if (uniq.some((v) => v[0] !== "/" && v.length > 40)) return fail("事件名最多 40 个字。");
        if (uniq.some((v) => v.length > 160)) return fail("页面路径太长了。");
        if (uniq.some((v) => {
          if (v[0] === "/") return false;
          const m = /^(.+?)\s+[^\s=]{1,20}=[^=]{1,40}$/.exec(v);
          const nm = m ? m[1].trim() : v;
          return nm.length > 40 || v.length > 80;
        })) return fail("事件名最多 40 个字；带属性条件写成「事件名 键=值」，键最多 20 字、值最多 40 字（如 下载 类型=PDF）。");
        const btn = $("#glSave");
        if (btn) { btn.disabled = true; btn.textContent = "保存中…"; }
        try {
          await saveGoals(uniq, "转化目标已保存");
        } catch (err) {
          if (btn) { btn.disabled = false; btn.textContent = "保存目标"; }
          fail(err.message || "保存失败，请稍后再试。");
        }
      });
    }
    const clearBtn = $("#glClear");
    if (clearBtn) {
      clearBtn.addEventListener("click", async () => {
        clearBtn.disabled = true;
        try {
          await saveGoals([], "转化目标已清除");
        } catch (err) {
          clearBtn.disabled = false;
          fail(err.message || "清除失败，请稍后再试。");
        }
      });
    }
  }

  /* ================= 转化漏斗配置 ================= */

  function openFunnelModal(site, steps, data) {
    const current = Array.isArray(steps) ? steps.slice(0, 6) : [];
    while (current.length < 2) current.push("");
    const r = (data && data.range) || {};
    const labels = site.labels && typeof site.labels === "object" ? site.labels : {};
    const titles = r.titles && typeof r.titles === "object" ? r.titles : {};
    const opts = [];
    const seen = new Set();
    const addOpt = (v) => { if (v && !seen.has(v)) { seen.add(v); opts.push(v); } };
    current.forEach(addOpt);
    (Array.isArray(site.funnel) ? site.funnel : []).forEach(addOpt);
    (r.pages || []).forEach(([k]) => addOpt(k));
    (r.events || []).forEach(([k]) => addOpt(k));
    const datalist = `<datalist id="fnList">${opts.map((v) => {
      const nm = pageDisplayName(labels, titles, v);
      const hint = nm && nm !== v ? nm : (v[0] === "/" ? "页面路径" : "自定义事件");
      return `<option value="${esc(v)}">${esc(hint)}</option>`;
    }).join("")}</datalist>`;
    const rowHtml = (val, i) => `<div class="fn-field" data-fn-row>
        <span class="fn-field-no">${i + 1}</span>
        <input type="text" list="fnList" maxlength="160" data-fn-input placeholder="${i === 0 ? "页面路径，例如 /" : i === 1 ? "下一步：页面 / 或事件，例如 复制代码" : "再添加一步（可留空）"}" value="${esc(val || "")}" spellcheck="false" autocomplete="off">
        <button class="icon-btn fn-del" type="button" data-fn-del title="删除这一步" aria-label="删除这一步">${icon("close")}</button>
      </div>`;
    openModal("设置转化漏斗", `<form class="modal-form fn-form" id="fnForm" novalidate>
        <p class="modal-note">按访客在一个会话里的先后顺序填写 2–6 步：以 <span class="ic">/</span> 开头的是页面路径，其余按自定义事件名匹配（例如 <span class="ic">复制代码</span>）。可手动输入，也可以从下拉建议里选。</p>
        <div class="fn-fields" id="fnFields">${current.map(rowHtml).join("")}</div>
        <button class="btn btn-soft btn-sm fn-add" id="fnAdd" type="button"${current.length >= 6 ? " disabled" : ""}>${icon("plus")}<span>添加一步</span></button>
        <div class="fn-mode" role="radiogroup" aria-label="漏斗匹配方式">
          ${[["order", "按顺序", "访客按先后顺序走完全部步骤即可，中间可以有其他页面或事件（默认）。"], ["flex", "弹性漏斗", "只要求访客完成第一步和最后一步，中间步骤可以跳过；仍会显示每步的经过人数。"], ["strict", "严格连续", "每一步必须是紧接着的下一个页面浏览或事件，中间不能夹杂其他动作。"]].map(([v, t, d]) => `<label class="check fn-mode-opt"><input type="radio" name="fnMode" value="${v}" ${funnelModeName(site) === v ? "checked" : ""}><span><b>${t}</b><small>${d}</small></span></label>`).join("")}
        </div>
        ${datalist}
        <p class="form-error" id="fnError" hidden></p>
        <div class="modal-actions">
          <button type="button" class="btn btn-soft" data-close="1">取消</button>
          ${site.funnel && site.funnel.length ? `<button type="button" class="btn btn-ghost danger-text" id="fnClear">清除漏斗</button>` : ""}
          <button type="submit" class="btn btn-primary" id="fnSave">保存漏斗</button>
        </div>
      </form>`);

    const form = $("#fnForm");
    const fields = $("#fnFields");
    const errEl = $("#fnError");
    const fail = (msg) => { if (errEl) { errEl.textContent = msg; errEl.hidden = false; } };
    const renumber = () => {
      const rows = $$("[data-fn-row]", fields);
      rows.forEach((row, i) => { const n = $(".fn-field-no", row); if (n) n.textContent = String(i + 1); });
      const add = $("#fnAdd");
      if (add) add.disabled = rows.length >= 6;
    };
    if (fields) {
      fields.addEventListener("click", (ev) => {
        const del = ev.target.closest("[data-fn-del]");
        if (!del) return;
        const rows = $$("[data-fn-row]", fields);
        if (rows.length <= 2) { toast("漏斗至少需要 2 步"); return; }
        del.closest("[data-fn-row]").remove();
        renumber();
      });
    }
    const addBtn = $("#fnAdd");
    if (addBtn) {
      addBtn.addEventListener("click", () => {
        const rows = $$("[data-fn-row]", fields);
        if (rows.length >= 6) return;
        fields.insertAdjacentHTML("beforeend", rowHtml("", rows.length));
        renumber();
        const inputs = $$("[data-fn-input]", fields);
        const last = inputs[inputs.length - 1];
        if (last) last.focus();
      });
    }
    const saveFunnel = async (list, okMsg, mode) => {
      const res = await api("/api/admin", { method: "POST", token: state.token, body: { action: "sites.update", id: site.id, funnel: list, funnelMode: mode || "order" } });
      state.sites = null;
      if (res && res.site) {
        site.funnel = Array.isArray(res.site.funnel) ? res.site.funnel : [];
        site.funnelMode = res.site.funnelMode || "order";
        site.funnelFlex = res.site.funnelFlex === true;
      }
      closeModal();
      toast(okMsg);
      if (state.route.name === "site" && state.route.id === site.id) await refreshSite(site.id, state.siteReadOnly, { manual: true });
    };
    if (form) {
      form.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        if (errEl) errEl.hidden = true;
        const vals = $$("[data-fn-input]", fields).map((el) => el.value.trim()).filter(Boolean);
        if (vals.length < 2) return fail("至少填写 2 个步骤（页面路径或事件名）。");
        if (vals.some((v) => v[0] !== "/" && v.length > 40)) return fail("事件名最多 40 个字。");
        if (vals.some((v) => v.length > 160)) return fail("页面路径太长了。");
        const btn = $("#fnSave");
        if (btn) { btn.disabled = true; btn.textContent = "保存中…"; }
        try {
          const modeEl = document.querySelector('#fnForm input[name="fnMode"]:checked');
          await saveFunnel(vals, "漏斗已保存", modeEl ? modeEl.value : "order");
        } catch (err) {
          if (btn) { btn.disabled = false; btn.textContent = "保存漏斗"; }
          fail(err.message || "保存失败，请稍后再试。");
        }
      });
    }
    const clearBtn = $("#fnClear");
    if (clearBtn) {
      clearBtn.addEventListener("click", async () => {
        clearBtn.disabled = true;
        try {
          await saveFunnel([], "漏斗已清除", false);
        } catch (err) {
          clearBtn.disabled = false;
          fail(err.message || "清除失败，请稍后再试。");
        }
      });
    }
  }

