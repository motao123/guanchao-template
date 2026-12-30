  /* ---------- 目标详情与漏斗分群拆解（参考 Umami 的目标 / 漏斗深入分析） ---------- */
  const BD_DIMS = [
    ["devices", "设备", (k) => DEVICE_NAMES[k] || k || "其他"],
    ["browsers", "浏览器", (k) => BROWSER_NAMES[k] || k || "其他"],
    ["os", "系统", (k) => OS_NAMES[k] || k || "其他"],
    ["countries", "地区", (k) => (k === "unknown" ? "未知" : countryName(k) || k)],
    ["channels", "渠道", (k) => channelName(k)],
  ];

  /** 分群转化拆解列表：每行 分群 · 转化率条 · 完成会话 / 该分群会话 · 转化率 */
  function bdListHtml(rows, nameFn) {
    const list = Array.isArray(rows) ? rows.filter((x) => Array.isArray(x) && x.length >= 3) : [];
    if (!list.length) return `<div class="empty-mini">这个维度暂无分群明细（旧聚合没有会话分群记录）</div>`;
    return `<div class="bd-list">${list.map(([k, conv, tot]) => {
      const c = Number(conv) || 0;
      const t = Number(tot) || 0;
      const rate = t ? (c / t) * 100 : 0;
      return `<div class="bd-row">
          <span class="bd-name" title="${esc(String(k))}">${esc(nameFn ? nameFn(k) : k)}</span>
          <span class="bd-bar" aria-hidden="true"><i style="width:${Math.max(0, Math.min(100, rate)).toFixed(1)}%"></i></span>
          <span class="bd-num">${fmt(c)} / ${fmt(t)}</span>
          <b class="bd-rate">${rate.toFixed(1)}%</b>
        </div>`;
    }).join("")}</div>
    <p class="ps-note">完成会话 / 该分群总会话 · 分群按进入站点时的入口归类，最多显示 8 个分群</p>`;
  }

  function bdTabsHtml() {
    return `<div class="mini-tabs bd-tabs" role="tablist" aria-label="分群维度">${BD_DIMS.map(([key, label], i) => `<button type="button" role="tab" data-bd="${key}" aria-selected="${i === 0 ? "true" : "false"}" tabindex="${i === 0 ? "0" : "-1"}" class="${i === 0 ? "active" : ""}">${label}</button>`).join("")}</div>`;
  }

  function bindBdTabs(paint) {
    const btns = $$("#modalBody [data-bd]");
    btns.forEach((b) => b.addEventListener("click", () => {
      btns.forEach((x) => {
        const on = x === b;
        x.classList.toggle("active", on);
        x.setAttribute("aria-selected", on ? "true" : "false");
        x.tabIndex = on ? 0 : -1;
      });
      paint(b.getAttribute("data-bd"));
    }));
  }

  /** 目标详情弹窗：转化次数 / 转化率 / 完成会话 / 重复转化，每日转化与分群转化拆解 */
  function openGoalModal(site, idx, data) {
    const r = data && data.range;
    const g = r && Array.isArray(r.goals) ? r.goals[idx] : null;
    if (!g) { toast("这个目标没有更多明细"); return; }
    const labels = site && site.labels && typeof site.labels === "object" ? site.labels : {};
    const titles = r && r.titles && typeof r.titles === "object" ? r.titles : {};
    const nameOf = (p) => pageDisplayName(labels, titles, p);
    const isPage = g.name[0] === "/";
    const isProp = g.type === "prop";
    const total = Number(g.conversions) || 0;
    const sess = g.sessions == null ? null : Number(g.sessions) || 0;
    const repeat = sess ? total / sess : 0;
    const dates = (data.series || []).map((x) => x.d);
    const src = Array.isArray(g.sources) ? g.sources : [];
    const bd = g.breakdown && typeof g.breakdown === "object" ? g.breakdown : null;
    const modeLabel = isPage ? "页面目标" : isProp ? "属性条件目标" : "事件目标";
    const html = `<div class="detail-modal">
        <p class="detail-sub">${modeLabel} · ${esc(periodText(data))}${isProp ? " · 属性条件，不统计来源与会话拆解" : ""}</p>
        <div class="md-stats">
          <div><small>转化次数</small><b>${fmt(total)}</b></div>
          <div><small>转化率</small><b>${(g.rate || 0).toFixed(1)}%</b></div>
          <div><small>完成会话</small><b>${sess == null ? "—" : fmt(sess)}</b></div>
          <div><small>重复转化</small><b>${sess ? repeat.toFixed(2) + " 次" : "—"}</b></div>
        </div>
        <p class="md-meta">转化率 = 转化次数 ÷ 访问次数 · 重复转化 = 转化次数 ÷ 完成会话 · ${g.prevConversions ? `${cmpWordOf(data)} ${fmt(g.prevConversions)} 次` : `${cmpWordOf(data)}无`}</p>
        <h3 class="md-title">每日转化次数</h3>
        <div class="md-bars-wrap">${detailBarsHtml(g.series || [], dates)}</div>
        ${isProp
          ? `<div class="empty-mini" style="margin-top:14px">带属性条件的目标只统计命中次数，不支持按会话分群拆解；可以改用事件名本身作为目标查看分群。</div>`
          : `<h3 class="md-title">分群转化拆解 <small>完成会话 / 分群会话</small></h3>
             ${bd ? `<div class="bd-head">${bdTabsHtml()}</div><div id="bdBody"></div>` : `<div class="empty-mini">当前周期没有会话路径记录（旧聚合数据或区间内没有会话），无法按分群拆解。</div>`}`}
        ${!isProp && Array.isArray(g.pages) && g.pages.length ? `<h3 class="md-title">完成会话常经过的页面 <small>按包含该页的完成会话数</small></h3>${mdRank(g.pages, nameOf, sess || 0)}` : ""}
        ${!isProp && src.length ? `<h3 class="md-title">主要来源 <small>按完成会话数</small></h3>${mdRank(src, prettySource, g.sourceTotal || src.reduce((a, b) => a + (Number(b[1]) || 0), 0))}` : ""}
      </div>`;
    openModal(`目标 · ${nameOf(g.name)}`, html);
    if (bd && !isProp) {
      const paint = (key) => {
        const box = $("#bdBody");
        const dim = BD_DIMS.find((x) => x[0] === key) || BD_DIMS[0];
        if (box) box.innerHTML = bdListHtml(bd[dim[0]], dim[2]);
      };
      bindBdTabs(paint);
      paint(BD_DIMS[0][0]);
    }
  }

  /** 漏斗分群拆解弹窗：汇总指标、各步人数，以及按设备 / 浏览器 / 系统 / 地区 / 渠道的各步到达人数 */
  function openFunnelDetailModal(site, data) {
    const f = data && data.range && data.range.funnel;
    if (!f || !Array.isArray(f.steps) || !f.steps.length) { toast("当前周期还没有漏斗数据"); return; }
    const labels = site && site.labels && typeof site.labels === "object" ? site.labels : {};
    const titles = data.range.titles && typeof data.range.titles === "object" ? data.range.titles : {};
    const nameOf = (p) => pageDisplayName(labels, titles, p);
    const steps = f.steps;
    const n = steps.length;
    const bd = f.breakdown && typeof f.breakdown === "object" ? f.breakdown : null;
    const modeTxt = f.mode === "strict" ? "严格连续" : f.mode === "flex" ? "弹性漏斗" : "按顺序";
    const overallRate = f.entered ? ((Number(steps[n - 1].count) || 0) / f.entered) * 100 : 0;
    const stepHead = steps.map((st, i) => `<th title="${esc(st.step)}">${i + 1}. ${esc(nameOf(st.step))}</th>`).join("");
    const paintBd = (key) => {
      const box = $("#fbdBody");
      if (!box) return;
      const dim = BD_DIMS.find((x) => x[0] === key) || BD_DIMS[0];
      const rows = bd && Array.isArray(bd[dim[0]]) ? bd[dim[0]] : [];
      if (!rows.length) { box.innerHTML = `<div class="empty-mini">这个维度暂无分群明细（旧聚合没有会话分群记录）</div>`; return; }
      const body = rows.map((row) => {
        const seg = row[0];
        const counts = row.slice(1, 1 + n);
        const tot = Number(row[1 + n]) || 0;
        const first = Number(counts[0]) || 0;
        const last = Number(counts[n - 1]) || 0;
        const rate = first ? (last / first) * 100 : 0;
        return `<tr>
            <td class="fbd-seg" title="${esc(String(seg))}">${esc(dim[2](seg))}<em>${fmt(tot)} 次访问</em></td>
            ${steps.map((_, i) => `<td>${fmt(Number(counts[i]) || 0)}</td>`).join("")}
            <td><b>${first ? rate.toFixed(1) + "%" : "—"}</b></td>
          </tr>`;
      }).join("");
      box.innerHTML = `<div class="fbd-wrap"><table class="fbd-table">
          <thead><tr><th>分群</th>${stepHead}<th>转化率</th></tr></thead>
          <tbody>${body}</tbody>
        </table></div>
        <p class="ps-note">每步人数为到达该步的会话数；分群按进入站点时的入口归类，最多显示 6 个分群${f.mode === "strict" ? "；严格连续模式下各步人数均为整段连续走完的访问次数" : ""}。</p>`;
    };
    const html = `<div class="detail-modal">
        <p class="detail-sub">${modeTxt} · 共 ${n} 步 · ${esc(periodText(data))}</p>
        <div class="md-stats">
          <div><small>进入漏斗</small><b>${fmt(f.entered || 0)}</b></div>
          <div><small>完整完成</small><b>${fmt(f.completed || 0)}</b></div>
          <div><small>整体转化率</small><b>${overallRate.toFixed(1)}%</b></div>
          <div><small>${cmpWordOf(data)}完成</small><b>${f.prevTracked ? fmt(f.prevCompleted || 0) : "—"}</b></div>
        </div>
        <p class="md-meta">整体转化率 = 完整完成 ÷ 进入漏斗${f.prevTracked ? ` · ${cmpWordOf(data)}转化率 ${(f.prevRate || 0).toFixed(1)}%` : ` · ${cmpWordOf(data)}没有可对比的访问记录`}</p>
        <h3 class="md-title">各步人数</h3>
        <div class="md-rank">${steps.map((st, i) => `<div class="md-row"><span class="md-idx">${i + 1}</span><span class="md-name" title="${esc(st.step)}">${esc(nameOf(st.step))}</span><b>${fmt(st.count || 0)}</b><em class="md-pct">${f.entered ? (((st.count || 0) / f.entered) * 100).toFixed(1) + "%" : "—"}</em></div>`).join("")}</div>
        <h3 class="md-title">分群拆解 <small>各步到达人数</small></h3>
        ${bd ? `<div class="bd-head">${bdTabsHtml()}</div><div id="fbdBody"></div>` : `<div class="empty-mini">当前周期没有会话路径记录（旧聚合数据或区间内没有会话），无法按分群拆解。</div>`}
      </div>`;
    openModal("漏斗 · 分群拆解", html);
    if (bd) {
      bindBdTabs(paintBd);
      paintBd(BD_DIMS[0][0]);
    }
  }

  function openPageModal(site, page, data, canEdit) {
    const labels = site && site.labels && typeof site.labels === "object" ? site.labels : {};
    const titles = data && data.range && data.range.titles && typeof data.range.titles === "object" ? data.range.titles : {};
    const list = data && data.range && Array.isArray(data.range.pageDetail) ? data.range.pageDetail : [];
    const d = list.find((x) => x.page === page);
    if (!d) { toast("这个页面没有更多明细"); return; }
    const nameOf = (p) => pageDisplayName(labels, titles, p);
    const name = nameOf(page);
    const dates = (data.series || []).map((x) => x.d);
    const br = d.sessions ? ((d.bounces / d.sessions) * 100).toFixed(1) + "%" : "—";
    const stay = d.avgSec ? plainDur(d.avgSec) : "—";
    openModal(`页面 · ${name}`, `<div class="detail-modal">
        <p class="detail-sub">页面路径 <span class="ic">${esc(page)}</span>${d.title && d.title !== name ? ` · 标题：${esc(d.title)}` : ""} · ${esc(periodText(data))}</p>
        <div class="md-stats">
          <div><small>浏览量</small><b>${fmt(d.pv)}</b></div>
          <div><small>访问次数</small><b>${fmt(d.sessions)}</b></div>
          <div><small>跳出率</small><b>${br}</b></div>
          <div><small>平均停留</small><b>${esc(stay)}</b></div>
        </div>
        <p class="md-meta">入口页面 <b>${fmt(d.entries)}</b> 次 · 退出页面 <b>${fmt(d.exits)}</b> 次</p>
        ${(Array.isArray(d.channels) && d.channels.length) || (Array.isArray(d.devices) && d.devices.length) ? `<div class="pd-split">
            <div><h3 class="md-title">访问渠道 <small>按该页访问的会话入口来源</small></h3>${mdRank(d.channels || [], channelName, d.pv)}</div>
            <div><h3 class="md-title">设备</h3>${mdRank(d.devices || [], (k) => DEVICE_NAMES[k] || k, d.pv)}</div>
          </div>` : ""}
        ${(Array.isArray(d.prev) && d.prev.length) || (Array.isArray(d.next) && d.next.length) ? `<div class="pd-split">
            <div><h3 class="md-title">上一页 <small>进入本页前所在页面</small></h3>${mdRank(d.prev || [], nameOf)}</div>
            <div><h3 class="md-title">下一页 <small>离开本页后前往页面</small></h3>${mdRank(d.next || [], nameOf)}</div>
          </div>` : ""}
        <h3 class="md-title">每日浏览量</h3>
        <div class="md-bars-wrap">${detailBarsHtml(d.series, dates)}</div>
        <p class="ps-note">平均停留为页面到下一次浏览的间隔（每次访问的最后一页与单页访问不计入）；跳出率 = 只浏览这一页的访问 ÷ 含该页的访问。</p>
        ${quickActionsHtml(site, data, page, canEdit)}
      </div>`);
    bindQuickActions(site, data, canEdit);
  }

  function pageGroupsTable(list, nameFn) {
    const rows = Array.isArray(list) ? list : [];
    if (!rows.length) return `<div class="empty-mini">还没有页面分组：在站点设置里按「规则 = 分组名」配置，例如 <span class="ic">/posts = 文章</span>、<span class="ic">/tools/* = 工具</span>。</div>`;
    const body = rows.map(([name, pv, entries, exits, topPage, topPv]) => {
      const label = nameFn ? nameFn(topPage) : topPage;
      return `<tr><td class="ps-page" title="${esc(name)}">${esc(name)}</td><td>${fmt(pv)}</td><td>${fmt(entries)}</td><td>${fmt(exits)}</td><td class="ps-camp" title="${esc(topPage)}">${esc(label)} <em>${fmt(topPv)}</em></td></tr>`;
    }).join("");
    return `<div class="ps-wrap"><table class="ps-table"><thead><tr><th>分组</th><th>浏览</th><th>入口</th><th>退出</th><th>最大页面</th></tr></thead><tbody>${body}</tbody></table></div>
      <p class="ps-note">分组规则在站点设置里配置（每行一条「规则 = 分组名」，支持 <span class="ic">*</span> 通配）；未命中规则的页面归入「未分组」。</p>`;
  }

  /** 页面表现表：每页浏览量、访问次数、跳出率与平均停留 */
  function pageStatsTable(list, nameFn) {
    const rows = Array.isArray(list) ? list : [];
    if (!rows.length) return `<div class="empty-mini">升级后新产生的访问才有页面表现数据：每页的访问次数、跳出率与平均停留。</div>`;
    const body = rows.map(([p, pv, sess, bounces, avgSec]) => {
      const br = sess ? (bounces / sess) * 100 : 0;
      const label = nameFn ? nameFn(p) : p;
      return `<tr class="ps-row" data-page="${esc(p)}" title="点击查看页面明细"><td class="ps-page"><button type="button" class="row-link">${esc(label)}</button></td><td>${fmt(pv)}</td><td>${fmt(sess)}</td><td>${sess ? br.toFixed(1) + "%" : "—"}</td><td>${avgSec ? esc(plainDur(avgSec)) : "—"}</td></tr>`;
    }).join("");
    return `<div class="ps-wrap"><table class="ps-table">
        <thead><tr><th>页面</th><th>浏览</th><th>访问</th><th>跳出率</th><th>平均停留</th></tr></thead>
        <tbody>${body}</tbody>
      </table></div>
      <p class="ps-note">平均停留为页面到下一次浏览的间隔，每次访问的最后一页与单页访问不计入；跳出率 = 只浏览这一页的访问 ÷ 含该页的访问。</p>`;
  }

  function rankList(items, opt) {
    opt = opt || {};
    const total = opt.total || 0;
    const limit = opt.limit || 8;
    const maxShown = limit + 12;
    if (!items || !items.length) return `<div class="empty-mini">${opt.empty || "暂无数据"}</div>`;
    const max = items[0][1] || 1;
    const rows = [];
    items.slice(0, maxShown).forEach(([k, v], i) => {
      const label = (opt.nameFn || ((x) => x))(k);
      const w = Math.max(2, Math.round((v / max) * 100));
      const pct = opt.pctFn ? opt.pctFn(k, v) : (total > 0 ? (v / total) * 100 : 0);
      const pctTxt = pct == null ? "" : pct >= 10 ? Math.round(pct) + "%" : pct.toFixed(1) + "%";
      const actAttr = opt.act ? ` data-rank-act="${esc(opt.act)}" data-key="${esc(k)}"` : "";
      rows.push(`<div class="rank${i >= limit ? " extra" : ""}${opt.act ? " is-clickable" : ""}"${actAttr}${opt.act ? ' role="button" tabindex="0"' : ""}>
        <div class="rank-line">
          <span class="rank-name" title="${esc(label)}"><span class="rank-idx">${i + 1}</span>${esc(label)}</span>
          <span class="rank-num">${fmt(v)}<em>${pctTxt}</em></span>
        </div>
        <div class="rank-bar"><i style="width:${w}%"></i></div>
      </div>`);
    });
    const rest = items.length - limit;
    const more = rest > 0
      ? `<button class="more-btn" type="button" data-more data-more-label="展开全部 ${Math.min(items.length, maxShown)} 项">展开全部 ${Math.min(items.length, maxShown)} 项</button>`
      : "";
    return `<div class="rank-list${opt.cls ? " " + opt.cls : ""}">${rows.join("")}</div>${more}`;
  }

  /* 卡片内维度切换：点击或方向键切换，只更新当前卡片，不重绘整页 */
  function bindMiniTabs(rootSel, tabs, onPick) {
    const root = $(rootSel);
    if (!root) return;
    const btns = $$(".mini-tabs button", root);
    const pick = (key, moveFocus) => {
      btns.forEach((b) => {
        const on = b.getAttribute("data-tab") === key;
        b.classList.toggle("active", on);
        b.setAttribute("aria-selected", on ? "true" : "false");
        b.tabIndex = on ? 0 : -1;
        if (on && moveFocus) b.focus();
      });
      onPick(key);
    };
    btns.forEach((b, i) => {
      b.addEventListener("click", () => pick(b.getAttribute("data-tab")));
      b.addEventListener("keydown", (ev) => {
        if (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight" && ev.key !== "Home" && ev.key !== "End") return;
        ev.preventDefault();
        let next = i;
        if (ev.key === "ArrowLeft") next = (i - 1 + btns.length) % btns.length;
        else if (ev.key === "ArrowRight") next = (i + 1) % btns.length;
        else if (ev.key === "Home") next = 0;
        else next = btns.length - 1;
        pick(btns[next].getAttribute("data-tab"), true);
      });
    });
  }

  function card(title, sub, bodyHtml, extraCls) {
    return `<div class="card${extraCls ? " " + extraCls : ""}">
      <div class="card-head"><div><h2 class="card-title">${title}</h2>${sub ? `<p class="card-sub">${sub}</p>` : ""}</div></div>
      ${bodyHtml}
    </div>`;
  }

  /** 页面展示名：站点设置的别名 → 自动采集的页面标题 → 原始路径 */
  function pageDisplayName(labels, titles, k) {
    return (labels && labels[k]) || (titles && titles[k]) || k;
  }

  /** 分布条：5 档（或 4 档）占比列表，用于停留/深度/阅读/性能分布 */
  function distBlock(title, names, vals, unit) {
    const arr = Array.isArray(vals) ? vals : [];
    const sum = arr.reduce((a, b) => a + (Number(b) || 0), 0);
    if (!sum) return "";
    const max = Math.max(1, ...arr.map((v) => Number(v) || 0));
    const rows = names.map((label, i) => {
      const v = Number(arr[i]) || 0;
      const pct = (v / sum) * 100;
      return `<div class="dq-row"><span class="dq-label">${label}</span><div class="dq-bar"><i style="width:${v ? Math.max(3, (v / max) * 100) : 0}%"></i></div><b>${pct >= 10 ? Math.round(pct) + "%" : pct.toFixed(1) + "%"}</b></div>`;
    }).join("");
    return `<div class="dq-block"><h3>${title}<small>共 ${fmt(sum)} ${unit || "次访问"}</small></h3><div class="dq-rows">${rows}</div></div>`;
  }
  function msText(ms) {
    const n = Math.max(0, Math.round(Number(ms) || 0));
    if (n < 1000) return n + " 毫秒";
    return (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, "") + " 秒";
  }
  function perfRating(kind, v) {
    const n = Number(v) || 0;
    if (kind === "lcp") return n <= 2500 ? ["good", "良好"] : n <= 4000 ? ["mid", "待改进"] : ["bad", "较差"];
    if (kind === "fcp") return n <= 1800 ? ["good", "良好"] : n <= 3000 ? ["mid", "待改进"] : ["bad", "较差"];
    if (kind === "ttfb") return n <= 800 ? ["good", "良好"] : n <= 1800 ? ["mid", "待改进"] : ["bad", "较差"];
    return n <= 0.1 ? ["good", "良好"] : n <= 0.25 ? ["mid", "待改进"] : ["bad", "较差"];
  }

