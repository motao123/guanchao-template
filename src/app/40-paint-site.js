  function paintSite(data, readOnly) {
    const s = data.site;
    const r = data.range;
    const prev = data.prev || { pv: 0, uv: 0, sessions: 0, bounces: 0, dur: 0 };
    const days = data.days;
    const isCustom = !!(state.siteFrom && state.siteTo && data.from === state.siteFrom && data.to === state.siteTo);
    const singleDay = days === 1;
    const periodLabel = isCustom ? `${String(data.from).slice(5)} ~ ${String(data.to).slice(5)}` : singleDay ? "今日" : `近 ${days} 天`;
    const liveNow = data.to === data.today;
    // 自定义对比区间：KPI、趋势图和各处「上期」文案改成「对比区间」
    const cmpOn = !!data.cmp;
    const cmpLabel = cmpOn ? `对比 ${String(data.cmpFrom).slice(5)} ~ ${String(data.cmpTo).slice(5)}` : "";
    const pWord = cmpOn ? "对比区间" : "上期";
    const prevLabel = cmpOn ? "较对比区间" : singleDay && !isCustom ? "较昨日" : "较上期";
    const bounce = r.sessions ? (r.bounces / r.sessions) * 100 : 0;
    const prevBounce = prev.sessions ? ((prev.bounces || 0) / prev.sessions) * 100 : 0;
    const avgDur = r.sessions ? r.dur / r.sessions : 0;
    const prevAvg = prev.sessions ? (prev.dur || 0) / prev.sessions : 0;
    const empty = r.pv === 0 && (!r.events || r.events.length === 0);
    const pageMap = {};
    for (const [k, v] of (r.pages || [])) pageMap[k] = v;
    const totalUv = r.uv || 0;
    const newUv = r.newUv != null ? r.newUv : 0;
    const returningUv = r.returningUv != null ? r.returningUv : 0;
    const depth = r.sessions ? r.pv / r.sessions : 0;
    const recent = Array.isArray(data.recent) ? data.recent : [];
    const labels = s && s.labels && typeof s.labels === "object" ? s.labels : {};
    const titles = r.titles && typeof r.titles === "object" ? r.titles : {};
    const pageName = (k) => pageDisplayName(labels, titles, k);
    let pageTabs = [];
    let sourceTabs = [];
    let funnelEditSteps = [];
    let goalEditSteps = [];
    let journeyTabs = [];
    let outboundTabs = [];
    let segTabs = [];

    const sharedView = readOnly && state.shareToken;
    const banner = readOnly
      ? `<div class="readonly-banner">
          <span><i></i>${sharedView ? "分享看板 · 只读查看" : "公开看板 · 只读查看"}</span>
          <a class="btn btn-sm btn-soft" href="${state.token ? "#/" : "#/sites"}">${state.token ? "返回控制台" : "登录进入控制台"}</a>
        </div>`
      : "";
    const crumb = readOnly
      ? `<div class="crumb"><span>公开看板</span></div>`
      : `<div class="crumb"><a href="#/">总览</a>${icon("chevron")}<a href="#/sites">站点</a>${icon("chevron")}<span>看板</span></div>`;
    const domains = (s.domains || []).slice(0, 2).map(esc).join("、") || "未设置域名";

    let body = "";
    let canQuick = false;
    if (empty) {
      const snip = `<script defer src="${BASE}/t.js" data-site="${esc(s.id)}"><\/script>`;
      const canEdit = !!state.token && !readOnly;
      const domainTxt = (s.domains || []).map(esc).join("、") || "未设置";
      if (!canEdit) {
        body = `<div class="card empty-board">
          <div class="eb-icon">${icon("wave")}</div>
          <h2>还没有收到访问</h2>
          <p>这个站点还没有可展示的访问数据，请稍后再来看看。</p>
        </div>`;
      } else {
        body = `<div class="card empty-board install-board">
          <div class="eb-icon">${icon("wave")}</div>
          <h2>把观潮接入你的网站，等待第一条访问</h2>
          <p class="install-lead">复制下面一行代码，放到你网站所有页面的 <span class="ic">&lt;/head&gt;</span> 或 <span class="ic">&lt;/body&gt;</span> 前。保存后刷新你的网站页面，这里会自动检测并切换到看板。</p>
          <div class="install-steps">
            <div class="install-step">
              <div class="install-step-head"><span class="install-no">1</span>复制接入代码（站点编号：<span class="ic">${esc(s.id)}</span>）</div>
              <div class="code-block"><pre tabindex="0">${esc(snip)}</pre></div>
              <div class="install-copy-row"><button class="btn btn-primary btn-copy-code" type="button" id="ebCopy" data-copy="${esc(snip)}">${icon("copy")}<span>复制接入代码</span></button><a class="install-inline-link" href="#/guide">查看接入指南</a><a class="install-inline-link" href="./privacy.html" target="_blank" rel="noopener">数据处理说明</a></div>
              <p class="install-domains">当前允许的域名：<code>${domainTxt}</code>。脚本只接收来自这些域名的上报；<code>example.com</code> 与 <code>www.example.com</code> 视为不同域名，可分别填写，或写成 <code>*.example.com</code>。</p>
            </div>
            <div class="install-step">
              <div class="install-step-head"><span class="install-no">2</span>等待首条数据</div>
              <div class="install-status" id="installStatus"><span class="install-status-dot"></span><span class="install-poll" id="installPollTxt">正在等待你的网站上报数据…（每 4 秒自动检测一次）</span></div>
              <ul class="install-tips">
                <li><strong>脚本是否加载：</strong>打开你的网站页面，在浏览器开发者工具 Network 里看有没有请求 <code>t.js</code> 与 <code>/api/collect</code>；广告拦截插件可能拦截统计脚本。</li>
                <li><strong>域名为准：</strong>服务端会拒绝不在白名单的域名，浏览器端不会显示报错；<code>www.</code> 前缀不一致是最常见原因。本地测试请使用正式域名，<code>localhost / 127.0.0.1 / *.local / file://</code> 不会上报。</li>
                <li><strong>DNT 与忽略路径：</strong>浏览器开启「请勿追踪」时默认不上报（可在 script 上加 <code>data-dnt="off"</code> 临时排查）；确认页面没有被站点设置里的「忽略路径」排除。</li>
                <li><strong>刚改完代码：</strong>请刷新你的网站页面，而不是只刷新本看板；同一 IP 每分钟最多 120 次上报。</li>
              </ul>
              <div class="install-actions"><button class="btn btn-soft" type="button" id="installCheckBtn">${icon("refresh")}<span>立即检测</span></button><a class="btn btn-soft" href="#/sites">编辑站点 / 允许域名</a></div>
            </div>
          </div>
        </div>`;
      }
    } else {
      const kpis = `
        <section class="kpis" aria-label="核心指标">
          <div class="kpi"><div class="kpi-label">${icon("eye")}浏览量</div><div class="kpi-value">${fmt(r.pv)}</div><div class="kpi-foot">${deltaChip(r.pv, prev.pv, prevLabel)}</div></div>
          <div class="kpi"><div class="kpi-label">${icon("users")}访客</div><div class="kpi-value">${fmt(r.uv)}</div><div class="kpi-foot">${deltaChip(r.uv, prev.uv, prevLabel)}</div></div>
          <div class="kpi"><div class="kpi-label">${icon("layers")}访问次数</div><div class="kpi-value">${fmt(r.sessions)}</div><div class="kpi-foot">${deltaChip(r.sessions, prev.sessions, prevLabel)}</div></div>
          <div class="kpi"><div class="kpi-label">${icon("logout")}跳出率</div><div class="kpi-value">${r.sessions ? bounce.toFixed(1) + "<small>%</small>" : "—"}</div><div class="kpi-foot">${prev.sessions ? deltaChip(bounce, prevBounce, prevLabel, { kind: "pp", inverse: true }) : `<span class="delta flat">—</span><span>${prevLabel}</span>`}</div></div>
          <div class="kpi"><div class="kpi-label">${icon("clock")}平均停留</div><div class="kpi-value">${r.sessions ? kpiDur(avgDur) : "—"}</div><div class="kpi-foot">${prev.sessions && prevAvg > 0 ? deltaChip(avgDur, prevAvg, prevLabel) : `<span class="delta flat">—</span><span>${prevLabel}</span>`}</div></div>
        </section>`;

      const trendMetricNow = ["pvuv", "newret", "sessions", "depth", "bounce", "stay"].includes(state.trendMetric) ? state.trendMetric : "pvuv";
      const trendNotes = Array.isArray(data.notes) ? data.notes : [];
      const trendCard = `<div class="card trend-card">
          <div class="card-head">
            <div><h2 class="card-title">${singleDay ? (isCustom ? "当日时段分布" : "今日时段分布") : "访问趋势"}</h2><p class="card-sub" id="trendSub">${singleDay ? "按小时 · 浏览量" : "浏览量 / 访客数"}</p></div>
            <div class="trend-tools"><div class="legend" id="trendLegend"></div><button type="button" class="cmp-btn${state.cmpOn ? " active" : ""}" id="cmpBtn" aria-pressed="${state.cmpOn}">${cmpOn ? "对比区间" : "对比上期"}</button></div>
          </div>
          ${singleDay ? "" : `<div class="mini-tabs trend-metrics" id="trendMetrics" role="tablist" aria-label="趋势指标">
            ${[["pvuv", "浏览与访客"], ["newret", "新老访客"], ["sessions", "访问次数"], ["depth", "页次"], ["bounce", "跳出率"], ["stay", "平均停留"]].map(([k, t]) => `<button type="button" role="tab" data-metric="${k}" aria-selected="${trendMetricNow === k}" tabindex="${trendMetricNow === k ? 0 : -1}" class="${trendMetricNow === k ? "active" : ""}">${t}</button>`).join("")}
          </div>`}
          <div class="chart-wrap" id="trendChart"></div>
          <div id="trendTable"></div>
          ${trendNotes.length ? `<div class="trend-notes" aria-label="事件标注">${trendNotes.map((n) => `<span title="${esc(n.t)}"><b>${esc(String(n.d).slice(5))}</b>${esc(n.t)}</span>`).join("")}</div>` : ""}
        </div>`;
      const deviceCard = `<div class="card device-card">
          <div class="card-head"><div><h2 class="card-title">设备分布</h2><p class="card-sub">按浏览量</p></div></div>
          <div class="device-body" id="deviceChart"></div>
        </div>`;

      pageTabs = [
        { key: "pages", label: "浏览", title: "热门页面", sub: "按浏览量 · 共 " + (r.pages || []).length + " 个页面 · 点击查看明细", list: r.pages || [], total: r.pv, empty: "还没有页面访问", nameFn: pageName, act: "page" },
        { key: "entries", label: "入口", title: "入口页面", sub: "每次访问的第一个页面 · 按访问次数", list: r.entries || [], total: r.sessions, empty: "还没有入口页面数据", nameFn: pageName, act: "page" },
        { key: "exits", label: "退出", title: "退出页面", sub: "每次访问的最后一个页面 · 百分比为退出率", list: r.exits || [], total: r.sessions, pctFn: (k, v) => (r.sessions && pageMap[k] ? (v / pageMap[k]) * 100 : null), empty: "还没有退出页面数据", nameFn: pageName, act: "page" },
        { key: "stats", label: "表现", title: "页面表现", sub: "每页的访问次数、跳出率与平均停留 · 按浏览量 · 点击查看明细", list: [], total: 0, table: "pageStats", empty: "升级后新产生的访问才有页面表现数据" },
        { key: "groups", label: "分组", title: "页面分组", sub: "按站点设置的分组规则汇总 · 按浏览量", list: [], total: 0, table: "pageGroups" },
      ];
      sourceTabs = [
        { key: "refs", label: "来源域名", sub: "访客从哪里来 · 站内跳转记为直接访问", list: r.refs || [], total: r.pv, nameFn: prettySource, cls: "bars-coral", empty: "还没有来源数据" },
        { key: "channels", label: "渠道归类", sub: "按访问次数 · 按入口来源与 utm 媒介自动归类", list: r.channels || [], total: r.sessions, nameFn: channelName, cls: "bars-sea", empty: '还没有渠道数据<div class="empty-tip">来源会按搜索引擎 / 社交媒体 / 付费推广 / 邮件营销等自动归类</div>' },
        { key: "campaigns", label: "推广渠道", sub: "带 utm 参数的访问 · 按浏览量", list: r.campaigns || [], total: r.pv, empty: '还没有推广渠道数据<div class="empty-tip">在链接后加 <span class="ic">utm_source=wechat</span> 等参数，访问会自动归类到这里</div>' },
        { key: "utms", label: "推广明细", sub: "按来源 / 媒介 / 活动拆分 · 附主要落地页 · 按浏览量", list: [], total: 0, table: "utms", empty: "还没有推广明细数据" },
      ];
      const miniTabsHtml = (label, tabs) => `<div class="mini-tabs" role="tablist" aria-label="${label}">
          ${tabs.map((t, i) => `<button type="button" role="tab" data-tab="${t.key}" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}" class="${i === 0 ? "active" : ""}">${t.label}</button>`).join("")}
        </div>`;
      const pagesCard = `<div class="card" id="pagesCard">
          <div class="card-head">
            <div><h2 class="card-title" id="pagesTitle">${pageTabs[0].title}</h2><p class="card-sub" id="pagesSub">${pageTabs[0].sub}</p></div>
            ${miniTabsHtml("页面维度", pageTabs)}
          </div>
          <div class="card-body" id="pagesBody">${rankList(pageTabs[0].list, { total: pageTabs[0].total, limit: 8, empty: pageTabs[0].empty, nameFn: pageTabs[0].nameFn, act: pageTabs[0].act })}</div>
        </div>`;
      const refsCard = `<div class="card" id="sourcesCard">
          <div class="card-head">
            <div><h2 class="card-title">来源</h2><p class="card-sub" id="sourcesSub">${sourceTabs[0].sub}</p></div>
            ${miniTabsHtml("来源维度", sourceTabs)}
          </div>
          <div class="card-body" id="sourcesBody">${rankList(sourceTabs[0].list, { total: sourceTabs[0].total, limit: 8, nameFn: sourceTabs[0].nameFn, cls: sourceTabs[0].cls, empty: sourceTabs[0].empty })}</div>
        </div>`;

      const row4 = [];
      if (r.browsers && r.browsers.length) {
        row4.push(card("浏览器", "按浏览量", `<div class="card-body">${rankList(r.browsers, { total: r.pv, limit: 6, nameFn: (k) => BROWSER_NAMES[k] || k, cls: "bars-sea" })}</div>`));
      }
      if (r.os && r.os.length) {
        row4.push(card("操作系统", "按浏览量", `<div class="card-body">${rankList(r.os, { total: r.pv, limit: 6, nameFn: (k) => OS_NAMES[k] || k })}</div>`));
      }
      if (r.languages && r.languages.length) {
        const langTotal = r.languages.reduce((a, b) => a + b[1], 0);
        row4.push(card("语言", "按浏览器语言", `<div class="card-body">${rankList(r.languages, { total: langTotal, limit: 6, nameFn: langName })}</div>`));
      }
      if (r.screens && r.screens.length) {
        const scrTotal = r.screens.reduce((a, b) => a + b[1], 0);
        row4.push(card("屏幕尺寸", "按屏幕宽度（像素）", `<div class="card-body">${rankList(r.screens, { total: scrTotal, limit: 6, nameFn: (k) => SCREEN_NAMES[k] || k, cls: "bars-sea" })}</div>`));
      }
      const countries = knownCountries(r.countries);
      if (countries.length) {
        const knownTotal = countries.reduce((a, b) => a + b[1], 0);
        row4.push(card("地区", "按访客所在国家或地区", `<div class="card-body">${rankList(countries, { total: knownTotal, limit: 6, nameFn: countryName, cls: "bars-sea" })}</div>`));
      }
      // 外链点击与文件下载从自动事件里拆出来单独展示
      const outboundEvents = Array.isArray(r.events) ? r.events : [];
      const outboundList = outboundEvents.filter(([k]) => k.indexOf("外链 · ") === 0).map(([k, v]) => [k.slice(5), v]);
      const downloadList = outboundEvents.filter(([k]) => k.indexOf("下载 · ") === 0).map(([k, v]) => [k.slice(5), v]);
      if (outboundList.length || downloadList.length) {
        const outTotal = outboundList.reduce((a, b) => a + b[1], 0);
        const dlTotal = downloadList.reduce((a, b) => a + b[1], 0);
        outboundTabs = [
          { key: "out", label: "外链点击", sub: "点击站外链接 · 按次数", list: outboundList, total: outTotal, empty: "还没有外链点击" },
          { key: "dl", label: "文件下载", sub: "下载常见文件类型 · 按次数", list: downloadList, total: dlTotal, empty: "还没有文件下载" },
        ];
        row4.push(`<div class="card" id="outboundCard">
            <div class="card-head">
              <div><h2 class="card-title">外链与下载</h2><p class="card-sub" id="outboundSub">${outboundTabs[0].sub}</p></div>
              ${miniTabsHtml("外链与下载", outboundTabs)}
            </div>
            <div class="card-body" id="outboundBody">${rankList(outboundTabs[0].list, { total: outboundTabs[0].total, limit: 6, cls: "bars-coral", empty: outboundTabs[0].empty }).replace(/<em>[^<]*<\/em>/g, "")}</div>
          </div>`);
      }
      if (r.events && r.events.length) {
        const evTotal = r.events.reduce((a, b) => a + b[1], 0);
        row4.push(`<div class="card" id="eventsCard">
            <div class="card-head"><div><h2 class="card-title">自定义事件</h2><p class="card-sub">自动记录外链、下载、表单提交 · 也可用 guanchao.track 自定义</p></div></div>
            <div class="card-body">${rankList(r.events, { total: evTotal, limit: 6, nameFn: (k) => k, cls: "bars-coral", act: "event" }).replace(/<em>[^<]*<\/em>/g, "")}</div>
          </div>`);
      }
      if (r.props && r.props.length) {
        const propTotal = r.props.reduce((a, b) => a + b[1], 0);
        row4.push(card("事件属性", "事件名 · 属性", `<div class="card-body">${rankList(r.props, { total: propTotal, limit: 6, cls: "bars-coral" }).replace(/<em>[^<]*<\/em>/g, "")}</div>`));
      }
      if (r.errors && r.errors.length) {
        const errTotal = r.errors.reduce((a, b) => a + (Number(b[1]) || 0), 0);
        const errPages = Array.isArray(r.errorPages) ? r.errorPages.slice(0, 3).map(([p, n]) => `${pageName(p)} ${fmt(n)}`).join(" · ") : "";
        const errMeta = r.errorMeta && typeof r.errorMeta === "object" ? r.errorMeta : null;
        const errRel = errMeta && Array.isArray(errMeta.release) && errMeta.release.length ? errMeta.release.slice(0, 2).map(([k, n]) => `${k} ${fmt(n)}`).join(" · ") : "";
        const errEnv = errMeta && Array.isArray(errMeta.env) && errMeta.env.length ? errMeta.env.slice(0, 2).map(([k, n]) => `${k} ${fmt(n)}`).join(" · ") : "";
        const errMetaTxt = [errRel ? `版本 ${errRel}` : "", errEnv ? `环境 ${errEnv}` : ""].filter(Boolean).join(" · ");
        row4.push(`<div class="card" id="errorsCard">
            <div class="card-head"><div><h2 class="card-title">脚本错误</h2><p class="card-sub">共 ${fmt(errTotal)} 次 · 只记录错误信息与所在页面${errMetaTxt ? " · 可用 data-release / data-environment 标注版本与环境" : ""}</p></div></div>
            <div class="card-body">${rankList(r.errors, { total: errTotal, limit: 6, cls: "bars-coral", empty: "还没有脚本错误" }).replace(/<em>[^<]*<\/em>/g, "")}${errPages ? `<p class="err-pages" title="错误所在页面">${esc(errPages)}</p>` : ""}${errMetaTxt ? `<p class="err-pages" title="错误来源版本与环境">${esc(errMetaTxt)}</p>` : ""}</div>
          </div>`);
      }
      // 站内搜索：从页面地址的 q / wd / keyword / search 等参数自动识别搜索词
      if (r.search && r.search.n) {
        row4.push(`<div class="card" id="searchCard">
            <div class="card-head"><div><h2 class="card-title">站内搜索</h2><p class="card-sub">自动识别搜索词 · 共 ${fmt(r.search.n)} 次搜索</p></div></div>
            <div class="card-body">${rankList(r.search.terms, { total: r.search.n, limit: 6, cls: "bars-sea" })}</div>
          </div>`);
      }
      // AI 引流：来自 AI 助手 / AI 搜索的浏览、来源与落地页（有数据时才显示）
      if (r.ai && r.ai.pv) {
        const aiShare = r.pv ? (r.ai.pv / r.pv) * 100 : 0;
        const shareTxt = aiShare >= 10 ? Math.round(aiShare) + "%" : aiShare.toFixed(1) + "%";
        const aiPages = Array.isArray(r.ai.pages) ? r.ai.pages.slice(0, 3).map(([p, n]) => `${pageName(p)} ${fmt(n)}`).join(" · ") : "";
        row4.push(`<div class="card" id="aiCard">
            <div class="card-head"><div><h2 class="card-title">AI 引流</h2><p class="card-sub">来自 AI 助手回答里的链接 · 共 ${fmt(r.ai.pv)} 次浏览，占全部浏览 ${shareTxt}</p></div></div>
            <div class="card-body">${rankList(r.ai.sources, { total: r.ai.pv, limit: 5, nameFn: prettySource, cls: "bars-sea" }).replace(/<em>[^<]*<\/em>/g, "")}${aiPages ? `<p class="err-pages" title="AI 带来的落地页面">落地页面：${esc(aiPages)}</p>` : ""}</div>
          </div>`);
      }
      // 体验信号：连续快速点击（1 秒内同一元素被点 3 次及以上）
      if (r.frust && r.frust.rage) {
        const fPages = Array.isArray(r.frust.pages) ? r.frust.pages.slice(0, 3).map(([p, n]) => `${pageName(p)} ${fmt(n)}`).join(" · ") : "";
        row4.push(`<div class="card" id="frustCard">
            <div class="card-head"><div><h2 class="card-title">体验信号</h2><p class="card-sub">1 秒内连续点同一元素 3 次及以上 · 共 ${fmt(r.frust.rage)} 次</p></div></div>
            <div class="card-body">${rankList(r.frust.els || [], { total: r.frust.rage, limit: 6, cls: "bars-coral" }).replace(/<em>[^<]*<\/em>/g, "")}${fPages ? `<p class="err-pages" title="出现连续点击的页面">常见页面：${esc(fPages)}</p>` : ""}</div>
          </div>`);
      }
      const row4Cls = row4.length === 2 ? "grid-2" : row4.length === 3 ? "grid-3" : "grid-4";
      const row4Html = row4.length ? `<div class="${row4Cls}">${row4.join("")}</div>` : "";

      const pctOf = (n) => (totalUv ? Math.round((n / totalUv) * 100) : 0);
      const canEdit = !!state.token && !readOnly;
      canQuick = canEdit && !(typeof isDemoRole === "function" && isDemoRole());
      const insight = `<div class="card insight-card" aria-label="访客结构">
          <div class="insight-item"><small>新访客</small><b>${fmt(newUv)}</b><span>占访客 ${pctOf(newUv)}%</span></div>
          <div class="insight-item"><small>回访访客</small><b>${fmt(returningUv)}</b><span>${singleDay ? (isCustom ? "前一天也来过" : "昨天也来过") : "多日到访或上期来过"} · ${pctOf(returningUv)}%</span></div>
          <div class="insight-item"><small>访问深度</small><b>${depth ? depth.toFixed(1) : "0"}<i>页/次</i></b><span>浏览量 ÷ 访问次数</span></div>
        </div>`;

      const digest = computeDigest(data);
      const digestCard = digest.length
        ? `<div class="card digest-card" id="digestCard">
            <div class="card-head"><div><h2 class="card-title">数据解读</h2><p class="card-sub">根据当前周期数据自动归纳 · 仅作参考</p></div></div>
            <div class="card-body"><ul class="dg-list">${digest.map((x) => `<li class="dg-item"><span class="dg-tag ${x.tone}">${esc(x.label)}</span><span class="dg-text">${esc(x.text)}</span></li>`).join("")}</ul></div>
          </div>`
        : "";
      /* ---------- 转化目标（最多 5 个）与转化来源 ---------- */
      const goalsList = Array.isArray(r.goals) ? r.goals : (r.goal ? [r.goal] : []);
      const configuredGoals = Array.isArray(s.goals) && s.goals.length ? s.goals : (s.goal ? [s.goal] : []);
      goalEditSteps = goalsList.length ? goalsList.map((g) => g.name) : configuredGoals;
      let goalBody = "";
      if (goalsList.length) {
        goalBody = `<div class="goal-grid">${goalsList.map((g, gi) => {
          const isPage = g.name[0] === "/";
          const isProp = g.type === "prop";
          const src = Array.isArray(g.sources) ? g.sources.slice(0, 3) : [];
          const srcTxt = src.length ? `来源：${src.map(([ref, n]) => `${prettySource(ref)} ${fmt(n)}`).join(" · ")}` : "";
          const prevTxt = g.prevConversions ? `${pWord} ${fmt(g.prevConversions)} 次` : `${pWord}无`;
          const metaTxt = isProp ? `${prevTxt} · 属性条件，不统计来源` : `${prevTxt}${srcTxt ? ` · ${srcTxt}` : ""}`;
          const gsv = Array.isArray(g.series) ? g.series.slice(-30) : [];
          const gmax = Math.max(1, ...gsv);
          const spark = gsv.length > 1 ? `<span class="goal-spark" title="近 ${gsv.length} 天每日转化次数" aria-hidden="true">${gsv.map((v) => `<i style="height:${v > 0 ? Math.max(16, Math.round((v / gmax) * 100)) : 6}%"></i>`).join("")}</span>` : "";
          return `<div class="goal-item is-clickable" data-goal-idx="${gi}" role="button" tabindex="0" title="点击查看目标详情">
              <div class="goal-top"><em class="fn-tag${isPage ? "" : " is-event"}${isProp ? " is-prop" : ""}">${isPage ? "页面" : isProp ? "属性" : "事件"}</em><span class="goal-name" title="${esc(g.name)}">${esc(pageName(g.name))}</span></div>
              <div class="goal-num"><b>${fmt(g.conversions)}</b><i>次</i><em>转化率 ${(g.rate || 0).toFixed(1)}%</em></div>
              <div class="goal-meta">${esc(metaTxt)}</div>
              ${spark}
            </div>`;
        }).join("")}</div>`;
      } else if (configuredGoals.length) {
        goalBody = `<div class="fn-empty">
            <p>当前周期内还没有命中转化目标的页面浏览或事件。设置后需要新的访问才会出现数据。</p>
            ${canEdit ? `<button class="btn btn-primary btn-sm" type="button" data-goal-edit>${icon("edit")}<span>管理目标</span></button>` : ""}
          </div>`;
      } else {
        goalBody = `<div class="fn-empty">
            <p>设置最多 5 个转化目标（页面路径、自定义事件或带属性条件的事件），看板会显示每个目标的转化次数、转化率与主要来源。</p>
            ${canEdit ? `<button class="btn btn-primary btn-sm" type="button" data-goal-edit>${icon("plus")}<span>设置转化目标</span></button>` : `<span class="fn-hint">站长还没有设置转化目标</span>`}
          </div>`;
      }
      const goalCard = (goalsList.length || configuredGoals.length || canEdit) ? `<div class="card goal-card" id="goalCard">
          <div class="card-head">
            <div><h2 class="card-title">转化目标</h2><p class="card-sub">${goalsList.length ? `共 ${goalsList.length} 个目标 · 转化率 = 转化次数 ÷ 访问次数 · 点击卡片看详情` : "设置事件名或页面路径，跟踪关键动作"}</p></div>
            ${canEdit && (goalsList.length || configuredGoals.length) ? `<button class="btn btn-ghost btn-sm" type="button" data-goal-edit>${icon("edit")}<span>管理目标</span></button>` : ""}
          </div>
          <div class="card-body">${goalBody}</div>
        </div>` : "";

      /* ---------- 实时动态（近 30 分钟每分钟 + 正在浏览的页面） ---------- */
      const rt = data.realtime || {};
      const liveMins = Array.isArray(rt.minutes) ? rt.minutes : [];
      let liveCard = "";
      if (liveNow && liveMins.length) {
        const maxPv = Math.max(1, ...liveMins.map((m) => Number(m.pv) || 0));
        const sumPv = liveMins.reduce((a, m) => a + (Number(m.pv) || 0), 0);
        const hm = (t) => { const d = new Date(t); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
        const bars = liveMins.map((m) => {
          const pv = Number(m.pv) || 0;
          const h = pv ? Math.max(8, Math.round((pv / maxPv) * 100)) : 3;
          return `<i class="${pv ? "" : "is-zero"}" style="height:${h}%" title="${hm(m.t)} · ${pv} 次浏览 · ${Number(m.uv) || 0} 位访客"></i>`;
        }).join("");
        const livePages = Array.isArray(rt.pages) ? rt.pages : [];
        const pageHtml = livePages.length
          ? livePages.map(([p, n]) => `<div class="live-page"><span title="${esc(p)}">${esc(pageName(p))}</span><b>${fmt(n)}</b></div>`).join("")
          : `<div class="empty-mini">近 30 分钟还没有页面浏览</div>`;
        liveCard = `<div class="card live-card" id="liveCard">
            <div class="card-head">
              <div><h2 class="card-title">实时动态</h2><p class="card-sub">最近 5 分钟 ${fmt(rt.pv || 0)} 次浏览 · ${fmt(rt.uv || 0)} 位访客 · 近 30 分钟共 ${fmt(sumPv)} 次</p></div>
              <span class="recent-live"><i></i>实时</span>
            </div>
            <div class="card-body">
              <div class="live-grid">
                <div class="live-chart-wrap">
                  <div class="live-bars" role="img" aria-label="近 30 分钟每分钟浏览量">${bars}</div>
                  <div class="live-axis"><span>${hm(liveMins[0].t)}</span><span>每分钟浏览量</span><span>${hm(liveMins[liveMins.length - 1].t)}</span></div>
                </div>
                <div class="live-pages"><h3>正在浏览的页面</h3>${pageHtml}</div>
              </div>
            </div>
          </div>`;
      }
      const recentRows = recent.map((v) => {
        const dt = new Date(v.t);
        const time = `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}:${pad2(dt.getSeconds())}`;
        const meta = [prettySource(v.r || "direct"), DEVICE_NAMES[v.d] || "其他设备", BROWSER_NAMES[v.b] || v.b || "", v.c ? countryName(v.c) : ""].filter(Boolean).join(" · ");
        return `<div class="recent-row"><div class="recent-top"><span class="recent-time">${time}</span><span class="recent-path" title="${esc(v.p)}">${esc(pageName(v.p))}</span></div><span class="recent-meta" title="${esc(meta)}">${esc(meta)}</span></div>`;
      }).join("");
      const recentCard = `<div class="card recent-card">
          <div class="card-head">
            <div><h2 class="card-title">最近访问</h2><p class="card-sub">${liveNow ? `今日最新 ${recent.length} 次页面浏览 · 不显示访客 IP` : "最近访问只在包含今天的统计区间显示"}</p></div>
            <div class="recent-tools">${liveNow ? `<button class="btn btn-ghost btn-sm" id="sessionsBtn" type="button">查看会话</button>` : ""}${recent.length ? `<span class="recent-live"><i></i>实时</span>` : ""}</div>
          </div>
          <div class="card-body">${recent.length ? `<div class="recent-list">${recentRows}</div>` : `<div class="empty-mini">${liveNow ? "今天还没有页面访问" : "历史区间不显示最近访问"}</div>`}</div>
        </div>`;

      /* ---------- 转化漏斗 / 常见路径 ---------- */
      const funnel = r.funnel && Array.isArray(r.funnel.steps) ? r.funnel : null;
      const configuredFunnel = Array.isArray(s.funnel) && s.funnel.length >= 2 ? s.funnel : null;
      funnelEditSteps = funnel ? funnel.steps.map((x) => x.step) : (configuredFunnel || []);
      let funnelBody = "";
      if (funnel && funnel.entered > 0) {
        const funnelBase = funnel.tracked != null ? funnel.tracked : r.sessions;
        const lastStep = funnel.steps.length - 1;
        const fMode = funnelModeName(funnel);
        const fFlex = fMode === "flex";
        const fStrict = fMode === "strict";
        const rows = funnel.steps.map((st, i) => {
          const isEvent = st.step[0] !== "/";
          const isOpt = fFlex && i > 0 && i < lastStep;
          const w = Math.max(3, Math.round(((st.count || 0) / funnel.entered) * 100));
          const prevPart = funnel.prevTracked ? ` · ${pWord} ${fmt(st.prevCount || 0)} 次（${(st.prevRate || 0).toFixed(1)}%）` : "";
          let sub;
          if (i === 0) {
            const baseTxt = `占${funnelBase !== r.sessions ? "可统计" : "全部"}访问 ${funnelBase ? ((st.count / funnelBase) * 100).toFixed(1) : "0.0"}%`;
            sub = fStrict ? `严格连续走完整段链路的访问 · ${baseTxt}${prevPart}` : `进入漏斗的访问 · ${baseTxt}${prevPart}`;
          } else if (isOpt) sub = `可选步骤 · 经过人数占首步 ${(st.rate || 0).toFixed(1)}%${prevPart}`;
          else if (fFlex) sub = `从首步到达这一步的转化率 ${(st.rate || 0).toFixed(1)}%${prevPart}`;
          else if (fStrict) sub = `必须与上一步紧接着出现 · 整段连续走完 ${fmt(st.count)} 次${prevPart}`;
          else sub = `较上一步到达率 ${(100 - (st.drop || 0)).toFixed(1)}% · 流失 ${(st.drop || 0).toFixed(1)}%${prevPart}`;
          return `<div class="fn-step">
              <div class="fn-row">
                <span class="fn-name" title="${esc(st.step)}"><i class="fn-idx">${i + 1}</i><em class="fn-tag${isEvent ? " is-event" : ""}">${isEvent ? "事件" : "页面"}</em>${isOpt ? `<em class="fn-tag is-opt">可选</em>` : ""}<span class="fn-label">${esc(pageName(st.step))}</span></span>
                <span class="fn-val"><b>${fmt(st.count)}</b>${i > 0 && !fStrict ? `<em>${(st.rate || 0).toFixed(1)}%</em>` : ""}</span>
              </div>
              <div class="fn-bar"><i style="width:${w}%"></i></div>
              <div class="fn-meta">${sub}</div>
            </div>`;
        }).join("");
        const fSeries = Array.isArray(funnel.series) ? funnel.series : [];
        const fMax = Math.max(1, ...fSeries);
        const fSpark = fSeries.length > 1 && fSeries.some((v) => v > 0)
          ? `<div class="fn-trend"><span class="fn-trend-label">每日完成</span><div class="goal-spark" title="每日完整完成次数">${fSeries.map((v) => `<i style="height:${v > 0 ? Math.max(16, Math.round((v / fMax) * 100)) : 6}%"></i>`).join("")}</div></div>`
          : "";
        funnelBody = `<div class="fn-steps">${rows}</div>
          <div class="fn-sum">
            <span><small>完整完成</small><b>${fmt(funnel.completed)}</b></span>
            <span><small>整体转化率</small><b>${(funnel.rate || 0).toFixed(1)}<i>%</i></b></span>
            ${funnel.prevCompleted ? `<span><small>${pWord}完成</small><b>${fmt(funnel.prevCompleted)}</b></span>` : ""}
            ${funnel.prevTracked ? `<span><small>${pWord}转化率</small><b>${(funnel.prevRate || 0).toFixed(1)}<i>%</i></b></span>` : ""}
          </div>
          ${fSpark}
          ${Array.isArray(funnel.sources) && funnel.sources.length ? `<div class="fn-sources" title="按完成会话的入口来源计数"><span class="fn-src-title">完成来源</span>${funnel.sources.map(([ref, n]) => `<em title="${esc(ref)}">${esc(prettySource(ref))}<b>${fmt(n)}</b></em>`).join("")}</div>` : (funnel.completed > 0 ? `<p class="fn-note">完成来源需要升级后产生的会话记录；旧数据只统计次数。</p>` : "")}
          ${fMode === "strict" ? `<p class="fn-note">严格连续模式：相邻步骤之间不能夹杂其他页面或事件；任一步骤被跳过或被打断都不算完成，每步人数均为整段连续走完的访问次数。</p>` : ""}
          ${funnel.sampled ? `<p class="fn-note">访问量较大时，按每日最多 4000 次访问的步骤序列统计，结果为样本估算。</p>` : ""}`;
      } else if (configuredFunnel) {
        funnelBody = `<div class="fn-empty">
            <p>当前周期内还没有访问走完漏斗第一步。漏斗按新产生的访问统计，设置后需要新的访问才会出现数据。</p>
            ${canEdit ? `<button class="btn btn-primary btn-sm" type="button" data-funnel-edit>${icon("edit")}<span>修改漏斗</span></button>` : ""}
          </div>`;
      } else {
        funnelBody = `<div class="fn-empty">
            <p>设置 2–6 步转化步骤（页面路径或自定义事件），看清访客从进入到完成目标，每一步到了多少人、在哪一步流失。</p>
            ${canEdit ? `<button class="btn btn-primary btn-sm" type="button" data-funnel-edit>${icon("plus")}<span>设置转化漏斗</span></button>` : `<span class="fn-hint">站长还没有设置漏斗</span>`}
          </div>`;
      }
      const cardMode = funnel ? funnelModeName(funnel) : "";
      const funnelCard = `<div class="card funnel-card" id="funnelCard">
          <div class="card-head">
            <div><h2 class="card-title">转化漏斗</h2><p class="card-sub">${funnel ? (cardMode === "flex" ? `共 ${funnel.steps.length} 步 · 弹性模式：只要求首步与末步` : cardMode === "strict" ? `共 ${funnel.steps.length} 步 · 严格连续：每一步必须紧接着出现` : `共 ${funnel.steps.length} 步 · 按访问会话的先后顺序`) : "按访问会话的先后顺序，看每一步的到达与流失"}</p></div>
            ${funnel && funnel.entered > 0 ? `<button class="btn btn-ghost btn-sm" type="button" id="funnelDetailBtn">${icon("layers")}<span>分群拆解</span></button>` : ""}
            ${canEdit && (funnel || configuredFunnel) ? `<button class="btn btn-ghost btn-sm" type="button" data-funnel-edit>${icon("edit")}<span>修改漏斗</span></button>` : ""}
          </div>
          <div class="card-body">${funnelBody}</div>
        </div>`;

      const journeys = Array.isArray(r.journeys) ? r.journeys : [];
      const pathSeq = (seq) => (seq || []).map((p) => `<span class="jr-step" title="${esc(p)}">${esc(pageName(p))}</span>`).join(`<span class="jr-arrow">${icon("chevron")}</span>`);
      const journeysListHtml = journeys.length
        ? `<div class="jr-list">${journeys.map(([seq, n], i) => {
            const share = r.sessions ? (n / r.sessions) * 100 : 0;
            return `<div class="jr-row"><span class="jr-idx">${i + 1}</span><span class="jr-steps">${pathSeq(seq)}</span><span class="jr-num">${fmt(n)}<em>${share >= 10 ? Math.round(share) : share.toFixed(1)}%</em></span></div>`;
          }).join("")}</div>`
        : `<div class="empty-mini">还没有「连续看 2 个及以上页面」的访问路径。单页访问较多时，这里会保持为空。</div>`;
      const flows = Array.isArray(r.flows) ? r.flows : [];
      const flowsListHtml = flows.length
        ? `<div class="jr-list">${flows.map(([from, to, n], i) => {
            const share = r.sessions ? (n / r.sessions) * 100 : 0;
            return `<div class="jr-row"><span class="jr-idx">${i + 1}</span><span class="jr-steps">${pathSeq([from, to])}</span><span class="jr-num">${fmt(n)}<em>${share >= 10 ? Math.round(share) : share.toFixed(1)}%</em></span></div>`;
          }).join("")}</div>`
        : `<div class="empty-mini">还没有页面之间的连续跳转记录。</div>`;
      journeyTabs = [
        { key: "paths", label: "常见路径", sub: "访客在一个会话里连续浏览的页面路线 · 按访问次数", html: journeysListHtml },
        { key: "flows", label: "下一步去向", sub: "页面之后紧接着访问的下一个页面 · 按次数", html: flowsListHtml },
      ];
      const journeysCard = `<div class="card journeys-card" id="journeysCard">
          <div class="card-head">
            <div><h2 class="card-title">浏览路径</h2><p class="card-sub" id="journeysSub">${journeyTabs[0].sub}</p></div>
            <div class="mini-tabs" role="tablist" aria-label="路径维度">
              ${journeyTabs.map((t, i) => `<button type="button" role="tab" data-tab="${t.key}" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}" class="${i === 0 ? "active" : ""}">${t.label}</button>`).join("")}
            </div>
          </div>
          <div class="card-body" id="journeysBody">${journeysListHtml}</div>
        </div>`;

      /* ---------- 分群表现（按设备 / 按渠道） ---------- */
      const seg = r.segments && typeof r.segments === "object" ? r.segments : null;
      const segRows = (list, nameFn, kind) => {
        const arr = Array.isArray(list) ? list : [];
        if (!arr.length) return `<div class="empty-mini">升级后新产生的访问才会有分群表现数据。</div>`;
        const body = arr.map(([k, pv, sess, bounces, dur]) => {
          const br = sess ? ((bounces / sess) * 100).toFixed(1) + "%" : "—";
          const stay = sess && dur ? plainDur(Math.round(dur / sess)) : "—";
          const depth = sess ? (pv / sess).toFixed(1) : "0";
          return `<tr class="ps-row" data-seg-kind="${kind}" data-seg-key="${esc(k)}" title="点击查看该分群的页面与事件明细"><td class="ps-page"><button type="button" class="row-link" title="${esc(nameFn ? nameFn(k) : k)}">${esc(nameFn ? nameFn(k) : k)}</button></td><td>${fmt(pv)}</td><td>${fmt(sess)}</td><td>${br}</td><td>${esc(stay)}</td><td>${depth}</td></tr>`;
        }).join("");
        return `<div class="ps-wrap"><table class="ps-table"><thead><tr><th>分组</th><th>浏览</th><th>访问次数</th><th>跳出率</th><th>平均停留</th><th>页/次</th></tr></thead><tbody>${body}</tbody></table></div>
          <p class="ps-note">点击任意一行可查看该分群的热门页面与自定义事件；分群按每次访问的入口来源 / 设备归类。</p>`;
      };
      const segCrossRows = (list) => {
        const arr = Array.isArray(list) ? list : [];
        if (!arr.length) return `<div class="empty-mini">设备 × 渠道交叉数据从升级后开始统计：升级前结算的旧日聚合没有交叉明细。</div>`;
        const body = arr.map(([dev, ch, pv, sess, bounces, dur]) => {
          const br = sess ? ((bounces / sess) * 100).toFixed(1) + "%" : "—";
          const stay = sess && dur ? plainDur(Math.round(dur / sess)) : "—";
          const depth = sess ? (pv / sess).toFixed(1) : "0";
          const label = (DEVICE_NAMES[dev] || dev) + " × " + channelName(ch);
          return `<tr><td class="ps-page" title="${esc(label)}">${esc(DEVICE_NAMES[dev] || dev)} <span class="seg-cross-sep">×</span> ${esc(channelName(ch))}</td><td>${fmt(pv)}</td><td>${fmt(sess)}</td><td>${br}</td><td>${esc(stay)}</td><td>${depth}</td></tr>`;
        }).join("");
        return `<div class="ps-wrap"><table class="ps-table"><thead><tr><th>设备 × 渠道</th><th>浏览</th><th>访问次数</th><th>跳出率</th><th>平均停留</th><th>页/次</th></tr></thead><tbody>${body}</tbody></table></div>
          <p class="ps-note">按每次访问同时归入设备与入口渠道，最多显示 12 个组合；需要更多细分时可在渠道页签下点开单个渠道查看热门页面与事件。</p>`;
      };
      segTabs = [
        { key: "devices", label: "按设备", sub: "按访问会话的设备类型拆分 · 浏览与访问次数", html: segRows(seg && seg.devices, (k) => DEVICE_NAMES[k] || k, "devices") },
        { key: "channels", label: "按渠道", sub: "按访问入口来源与 utm 媒介归类 · 浏览与访问次数", html: segRows(seg && seg.channels, channelName, "channels") },
        { key: "cross", label: "设备 × 渠道", sub: "同时按设备与入口渠道拆分 · 按访问次数", html: segCrossRows(seg && seg.cross) },
      ];
      const segCard = `<div class="card" id="segCard">
          <div class="card-head">
            <div><h2 class="card-title">分群表现</h2><p class="card-sub" id="segSub">${segTabs[0].sub}</p></div>
            <div class="mini-tabs" role="tablist" aria-label="分群维度">
              ${segTabs.map((t, i) => `<button type="button" role="tab" data-tab="${t.key}" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}" class="${i === 0 ? "active" : ""}">${t.label}</button>`).join("")}
            </div>
          </div>
          <div class="card-body" id="segBody">${segTabs[0].html}</div>
        </div>`;

      /* ---------- 活跃时段热力图 ---------- */
      let heatCard = "";
      const heat = Array.isArray(r.heat) ? r.heat : null;
      if (days > 1 && heat && heat.length === 7) {
        const WK = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
        let maxHeat = 0;
        let totalHeat = 0;
        let peak = { d: 0, h: 0, v: 0 };
        heat.forEach((row, d) => (row || []).forEach((v, h) => {
          const n = Number(v) || 0;
          totalHeat += n;
          if (n > maxHeat) maxHeat = n;
          if (n > peak.v) peak = { d, h, v: n };
        }));
        const heatLevel = (v) => {
          if (!v) return 0;
          const q = v / maxHeat;
          return q >= 0.78 ? 5 : q >= 0.55 ? 4 : q >= 0.32 ? 3 : q >= 0.14 ? 2 : 1;
        };
        const hourHead = `<span class="hm-corner"></span>` + Array.from({ length: 24 }, (_, h) => `<span class="hm-hour">${h % 3 === 0 ? h : ""}</span>`).join("");
        const heatRows = heat.map((row, d) => `<span class="hm-day">${WK[d]}</span>` + (row || []).map((v, h) => {
          const n = Number(v) || 0;
          const tip = `${WK[d]} ${pad2(h)}:00–${pad2((h + 1) % 24)}:00 · ${fmt(n)} 次浏览${totalHeat ? ` · 占 ${((n / totalHeat) * 100).toFixed(1)}%` : ""}`;
          return `<span class="hm-cell l${heatLevel(n)}" title="${esc(tip)}"></span>`;
        }).join("")).join("");
        heatCard = `<div class="card heat-card" id="heatCard">
            <div class="card-head">
              <div><h2 class="card-title">活跃时段</h2><p class="card-sub">周一至周日 × 24 小时 · 按浏览量${peak.v ? ` · 最活跃 ${WK[peak.d]} ${peak.h} 时（${fmt(peak.v)} 次）` : ""}</p></div>
              <div class="hm-legend" aria-hidden="true"><span>少</span><i class="l1"></i><i class="l2"></i><i class="l3"></i><i class="l4"></i><i class="l5"></i><span>多</span></div>
            </div>
            <div class="card-body">
              <div class="hm-grid" role="img" aria-label="周一至周日各时段浏览量热力图${peak.v ? `：最活跃 ${WK[peak.d]} ${peak.h} 时，${fmt(peak.v)} 次浏览` : ""}">${hourHead}${heatRows}</div>
              ${totalHeat ? "" : `<div class="empty-mini" style="margin-top:8px">这个周期还没有时段数据</div>`}
            </div>
          </div>`;
      }

      /* ---------- 停留、深度、到访天数与回访间隔分布 ---------- */
      const vdArr = Array.isArray(r.visitDays) ? r.visitDays : [];
      const vdTotal = vdArr.reduce((a, b) => a + (Number(b) || 0), 0);
      const gapArr = Array.isArray(r.returnGaps) ? r.returnGaps : [];
      const gapTotal = gapArr.reduce((a, b) => a + (Number(b) || 0), 0);
      const dqHtml = [
        distBlock("停留时长", ["10 秒内", "10–30 秒", "30–60 秒", "1–3 分钟", "3 分钟以上"], r.durHist),
        distBlock("访问深度", ["1 页", "2 页", "3–5 页", "6–10 页", "11 页以上"], r.depthHist),
        days > 1 && vdTotal ? distBlock("到访天数", ["1 天", "2–3 天", "4–7 天", "8 天以上"], vdArr, "位访客") : "",
        days > 1 && gapTotal ? distBlock("回访间隔", ["次日", "2–3 天", "4–7 天", "8–14 天", "15 天以上"], gapArr, "次回访") : "",
      ].filter(Boolean).join("");
      const qualityCard = `<div class="card quality-card" id="qualityCard">
          <div class="card-head"><div><h2 class="card-title">停留、深度与回访</h2><p class="card-sub">按访问次数分布 · 停留为会话首末次浏览的间隔 · 到访天数为同一访客到访的日期数 · 回访间隔为相邻两次到访相隔的天数</p></div></div>
          <div class="card-body">${dqHtml ? `<div class="dq-grid">${dqHtml}</div>` : `<div class="empty-mini">这个周期还没有可统计的会话分布</div>`}${days > 1 && (vdTotal || gapTotal) ? `<p class="fn-note">到访天数与回访间隔按同一访客在统计周期内到访的日期统计；每日按最多 5000 位访客样本计算。</p>` : ""}</div>
        </div>`;

      /* ---------- 内容阅读（滚动深度 / 可见阅读时长） ---------- */
      const read = r.read || null;
      const readCard = `<div class="card read-card" id="readCard">
          <div class="card-head"><div><h2 class="card-title">内容阅读</h2><p class="card-sub">${read ? `基于 ${fmt(read.n)} 次页面浏览 · 离开页面时上报` : "滚动深度与可见阅读时长 · 离开页面时上报"}</p></div></div>
          <div class="card-body">${read
            ? `<div class="read-sum">
                 <span><small>平均读完</small><b>${read.avgDepth}<i>%</i></b></span>
                 <span><small>平均阅读</small><b>${plainDur(read.avgSec)}</b></span>
               </div>
               <div class="dq-grid">
                 ${distBlock("滚动深度", ["25% 以下", "25–50%", "50–75%", "75–99%", "读完 100%"], read.sdHist, "次浏览")}
                 ${distBlock("阅读时长", ["10 秒内", "10–30 秒", "30–60 秒", "1–3 分钟", "3 分钟以上"], read.edHist, "次浏览")}
               </div>
               ${Array.isArray(read.pages) && read.pages.length ? `<div class="rp-block"><h3>页面阅读</h3><div class="rp-list">${read.pages.slice(0, 6).map(([p, n, sec, depth]) => `<div class="rp-row"><span class="rp-name" title="${esc(p)}">${esc(pageName(p))}</span><span class="rp-meta">平均 ${plainDur(sec)} · 读完 ${depth}% · ${fmt(n)} 次</span></div>`).join("")}</div></div>` : ""}`
            : `<div class="empty-mini">升级后新产生的页面浏览才会统计滚动深度与阅读时长。</div>`}</div>
        </div>`;

      /* ---------- 加载性能（LCP / TTFB / CLS） ---------- */
      const perf = r.perf || null;
      const perfTile = (label, value, rating) => `<div class="perf-tile"><small>${label}</small><b>${value}</b>${rating ? `<em class="rate-badge ${rating[0]}">${rating[1]}</em>` : ""}</div>`;
      const perfCard = `<div class="card perf-card" id="perfCard">
          <div class="card-head"><div><h2 class="card-title">加载性能</h2><p class="card-sub">${perf ? `真实访客浏览器加载 · 共 ${fmt(perf.n)} 次样本` : "首屏 LCP、首次内容绘制 FCP、首字节 TTFB 与布局偏移 CLS"}</p></div></div>
          <div class="card-body">${perf
            ? `<div class="perf-tiles">
                 ${perfTile("首屏 LCP", perf.lcp ? msText(perf.lcp) : "—", perf.lcp ? perfRating("lcp", perf.lcp) : null)}
                 ${perfTile("首次内容绘制 FCP", perf.fcp ? msText(perf.fcp) : "—", perf.fcp ? perfRating("fcp", perf.fcp) : null)}
                 ${perfTile("首字节 TTFB", msText(perf.ttfb), perfRating("ttfb", perf.ttfb))}
                 ${perfTile("布局偏移 CLS", (Number(perf.cls) || 0).toFixed(3), perfRating("cls", perf.cls))}
                 <div class="perf-tile is-wide"><small>完整加载</small><b>${msText(perf.load)}</b></div>
               </div>
               <div class="dq-grid">${distBlock("首屏 LCP 分布", ["1.5 秒内", "1.5–2.5 秒", "2.5–4 秒", "4–6 秒", "6 秒以上"], perf.lcpHist, "次加载")}${Array.isArray(perf.fcpHist) && perf.fcpHist.some((v) => Number(v) > 0) ? distBlock("首次内容绘制 FCP 分布", ["1.8 秒内", "1.8–3 秒", "3–4 秒", "4 秒以上"], perf.fcpHist, "次加载") : ""}</div>
               ${Array.isArray(perf.pages) && perf.pages.length ? `<div class="rp-block perf-pages"><h3>较慢页面</h3><div class="rp-list">${perf.pages.slice(0, 5).map(([p, n, lcp, ttfb]) => {
                 const rate = lcp ? perfRating("lcp", lcp) : null;
                 return `<div class="rp-row"><span class="rp-name" title="${esc(p)}">${esc(pageName(p))}</span><span class="rp-meta">LCP ${lcp ? msText(lcp) : "—"} · TTFB ${msText(ttfb)} · ${fmt(n)} 次</span>${rate ? `<em class="rate-badge ${rate[0]}">${rate[1]}</em>` : ""}</div>`;
               }).join("")}</div></div>` : ""}`
            : `<div class="empty-mini">升级后新产生的页面加载才会统计性能（需要浏览器支持 Performance API）。</div>`}</div>
        </div>`;

      /* ---------- 回访留存（7 天滚动队列） ---------- */
      const ret = r.retention || null;
      let retentionBody = "";
      if (days < 30) {
        retentionBody = `<div class="empty-mini">切换到「近 30 天」或「近 90 天」，可查看最近 8 周的每周访客留存。</div>`;
      } else if (!ret || !Array.isArray(ret.rows) || !ret.rows.length) {
        retentionBody = `<div class="empty-mini">这个周期还没有足够的访客数据来计算留存。</div>`;
      } else {
        const wks = ret.weeks || 8;
        const head = `<tr><th>访客队列（7 天）</th><th>人数</th>${Array.from({ length: wks }, (_, j) => `<th>第 ${j} 周</th>`).join("")}</tr>`;
        const bodyRows = ret.rows.map((row) => {
          const cells = Array.from({ length: wks }, (_, j) => {
            if (j >= row.rates.length) return `<td class="rt-na">—</td>`;
            const pct = Number(row.rates[j]) || 0;
            if (j === 0) return `<td class="rt-cell rt-self" title="队列 ${fmt(row.size)} 人">100%</td>`;
            const lvl = pct >= 60 ? "h4" : pct >= 30 ? "h3" : pct >= 10 ? "h2" : pct > 0 ? "h1" : "h0";
            return `<td class="rt-cell ${lvl}" title="队列 ${fmt(row.size)} 人，第 ${j} 周回来 ${pct}%">${pct >= 10 ? Math.round(pct) + "%" : pct.toFixed(1) + "%"}</td>`;
          }).join("");
          return `<tr><td class="rt-cohort">${esc(row.start.slice(5))} ~ ${esc(row.end.slice(5))}</td><td class="rt-size">${fmt(row.size)}</td>${cells}</tr>`;
        }).join("");
        retentionBody = `<div class="rt-wrap"><table class="rt-table"><thead>${head}</thead><tbody>${bodyRows}</tbody></table></div>
          <p class="fn-note">队列 = 窗口内首次出现的访客；第 0 周为当周，之后各周看回访占比。访客标识按年月作用域生成，跨月换新、不延续。</p>`;
      }
      const retentionCard = `<div class="card retention-card" id="retentionCard">
          <div class="card-head"><div><h2 class="card-title">回访留存</h2><p class="card-sub">按 7 天滚动队列 · 最近 ${ret && ret.weeks ? ret.weeks : 8} 周 · 同一自然月内跨天识别回访</p></div></div>
          <div class="card-body">${retentionBody}</div>
        </div>`;

      const alerts = computeHealthAlerts(data);
      const alertHtml = alerts.length
        ? `<div class="alert-strip" role="status">${alerts.map((a) => `<div class="alert-item ${a.level}">${icon("shield")}<span>${esc(a.text)}</span></div>`).join("")}</div>`
        : "";
      const moreBody = `${segCard}${heatCard}
        <div class="grid-2">${readCard}${perfCard}</div>
        ${retentionCard}
        <div class="grid-2">${recentCard}${qualityCard}</div>
        ${row4Html}`;
      const moreHtml = `<details class="more-panel" id="morePanel"${state.moreOpen ? " open" : ""}>
          <summary class="more-summary">
            <span class="more-title">${icon("layers")}<b>更多分析</b><small>分群表现、活跃时段、内容阅读与加载性能、回访留存、最近访问、受众与体验</small></span>
            <span class="more-hint"><i id="moreCount"></i><span id="moreToggleTxt">展开全部</span>${icon("chevron")}</span>
          </summary>
          <div class="more-body">${moreBody}</div>
        </details>`;
      body = `${alertHtml}${kpis}${insight}
        <div class="dash-grid">${trendCard}${deviceCard}</div>
        ${goalCard}${liveCard}${digestCard}
        <div class="grid-2">${pagesCard}${refsCard}</div>
        <div class="grid-2">${funnelCard}${journeysCard}</div>
        ${moreHtml}`;
    }

    // 保存的视图：看板标题下方一行小标签，点击即可切到对应区间与对比区间
    const viewList = Array.isArray(s.views) ? s.views : [];
    const viewSpanTxt = (a, b, d) => (a && b ? `${String(a).slice(5)} ~ ${String(b).slice(5)}` : d === 1 ? "今日" : `近 ${d || 7} 天`);
    const viewHref = (v) => {
      const q = [];
      if (v.from && v.to) q.push(`from=${v.from}`, `to=${v.to}`);
      else q.push(`days=${v.days || 7}`);
      if (v.cmpFrom && v.cmpTo) q.push(`cmpFrom=${v.cmpFrom}`, `cmpTo=${v.cmpTo}`);
      if (state.shareToken) q.push(`share=${encodeURIComponent(state.shareToken)}`);
      if (state.embed) q.push("embed=1");
      return `#/site/${encodeURIComponent(s.id)}?${q.join("&")}`;
    };
    const viewIsActive = (v) => {
      const baseOk = v.from && v.to ? isCustom && data.from === v.from && data.to === v.to : !isCustom && data.days === (v.days || 7);
      const cmpOk = v.cmpFrom && v.cmpTo ? cmpOn && data.cmpFrom === v.cmpFrom && data.cmpTo === v.cmpTo : !cmpOn;
      return baseOk && cmpOk;
    };
    const viewTip = (v) => `${viewSpanTxt(v.from, v.to, v.days)}${v.cmpFrom && v.cmpTo ? ` · 对比 ${viewSpanTxt(v.cmpFrom, v.cmpTo, 0)}` : ""}`;
    const viewsHtml = viewList.length
      ? `<div class="view-chips" id="viewChips" aria-label="保存的视图"><span class="view-chips-label">${icon("book")}视图</span>${viewList.map((v) => `<a class="view-chip${viewIsActive(v) ? " active" : ""}" href="${esc(viewHref(v))}" title="${esc(viewTip(v))}">${esc(v.name)}</a>`).join("")}</div>`
      : "";

    $("#view").innerHTML = `${banner}
      <div class="dash-head">
        <div class="dash-title">
          ${crumb}
          <h1>${esc(s.name)} <span class="badge ${s.public ? "public" : "private"}">${s.public ? "公开看板" : "需登录"}</span></h1>
          ${viewsHtml}
          <div class="dash-meta">
            ${liveNow
              ? `<span class="live-pill"><i class="pulse"></i>最近 5 分钟 <b>${fmt(data.realtime.pv)}</b> 次浏览 · <b>${fmt(data.realtime.uv)}</b> 位访客</span>`
              : `<span class="live-pill is-history"><i class="pulse"></i>历史区间 · 截至 ${esc(data.to)}</span>`}
            ${cmpOn ? `<button type="button" class="cmp-chip" id="cmpClear" title="清除对比区间，恢复默认上期对比">${icon("calendar")}${esc(cmpLabel)}${icon("close")}</button>` : ""}
            <span class="meta-dot"></span><span>更新于 ${timeStr(data.generatedAt)}</span>
            <span class="meta-dot"></span><span>${esc(tzLabel(s.tz))}</span>
            <span class="meta-dot"></span><span>${domains}</span>
          </div>
        </div>
        <div class="dash-controls">
          ${s.public ? `<button class="icon-btn bordered" id="shareBtn" data-share-mode="copy" type="button" title="复制看板链接" aria-label="复制看板链接">${icon("link")}</button>` : state.token && !readOnly ? `<button class="icon-btn bordered" id="shareBtn" data-share-mode="manage" type="button" title="分享与只读 API" aria-label="分享与只读 API">${icon("link")}</button>` : ""}
          <div class="seg" id="segDays" role="tablist" aria-label="统计周期">
            ${[[1, "今日"], [7, "近 7 天"], [30, "近 30 天"], [90, "近 90 天"]].map(([d, t]) => `<button type="button" role="tab" aria-selected="${!isCustom && days === d}" data-days="${d}" class="${!isCustom && days === d ? "active" : ""}">${t}</button>`).join("")}
          </div>
          <button class="icon-btn bordered${isCustom || cmpOn ? " is-active" : ""}" id="rangeBtn" type="button" title="${isCustom || cmpOn ? `当前区间：${periodLabel}${cmpOn ? `，${cmpLabel}` : ""}（点击修改）` : "自定义日期范围"}" aria-label="自定义日期范围">${icon("range")}</button>
          ${state.token && !readOnly ? `<button class="icon-btn bordered" id="utmBtn" type="button" title="推广链接生成" aria-label="推广链接生成">${icon("tag")}</button>` : ""}
          <button class="icon-btn bordered" id="weeklyBtn" type="button" title="周报与月报" aria-label="周报与月报">${icon("calendar")}</button>
          <button class="icon-btn bordered" id="refreshBtn" type="button" title="刷新数据" aria-label="刷新数据">${icon("refresh")}</button>
          <button class="icon-btn bordered" id="exportBtn" type="button" title="导出 CSV" aria-label="导出 CSV">${icon("download")}</button>
        </div>
      </div>
      ${body}`;

    $$("#segDays button").forEach((b) => {
      b.addEventListener("click", () => {
        const d = Number(b.getAttribute("data-days"));
        if (!state.siteFrom && d === state.siteDays) return;
        const cmpQ = state.siteCmpFrom && state.siteCmpTo ? `&cmpFrom=${state.siteCmpFrom}&cmpTo=${state.siteCmpTo}` : "";
        const q = `days=${d}${cmpQ}${state.shareToken ? `&share=${encodeURIComponent(state.shareToken)}` : ""}${state.embed ? "&embed=1" : ""}`;
        location.hash = `#/site/${encodeURIComponent(s.id)}?${q}`;
      });
    });
    const rb = $("#refreshBtn");
    if (rb) {
      rb.addEventListener("click", async () => {
        rb.classList.add("is-spinning");
        await refreshSite(s.id, readOnly, { manual: true });
        rb.classList.remove("is-spinning");
      });
    }
    const rangeBtn = $("#rangeBtn");
    if (rangeBtn) rangeBtn.addEventListener("click", () => openRangeModal(s, data));
    const cmpClearBtn = $("#cmpClear");
    if (cmpClearBtn) {
      cmpClearBtn.addEventListener("click", () => {
        const base = isCustom ? `from=${data.from}&to=${data.to}` : `days=${days}`;
        const share = state.shareToken ? `&share=${encodeURIComponent(state.shareToken)}` : "";
        const embed = state.embed ? "&embed=1" : "";
        location.hash = `#/site/${encodeURIComponent(s.id)}?${base}${share}${embed}`;
      });
    }
    const utmBtn = $("#utmBtn");
    if (utmBtn) utmBtn.addEventListener("click", () => openUtmModal(s));
    const exb = $("#exportBtn");
    if (exb) exb.addEventListener("click", () => exportSiteCsv(data));
    const wb = $("#weeklyBtn");
    if (wb) wb.addEventListener("click", () => openWeeklyReport(s));
    const sb = $("#shareBtn");
    if (sb) {
      sb.addEventListener("click", async () => {
        if (sb.getAttribute("data-share-mode") === "manage") { openShareModal(s); return; }
        const link = `${location.origin}${location.pathname}#/site/${encodeURIComponent(s.id)}?days=${days}`;
        const ok = await copyText(link);
        toast(ok ? "看板链接已复制" : "复制失败，请手动复制地址栏链接");
      });
    }
    bindMiniTabs("#pagesCard", pageTabs, (key) => {
      const t = pageTabs.find((x) => x.key === key);
      if (!t) return;
      const title = $("#pagesTitle");
      if (title) title.textContent = t.title;
      const sub = $("#pagesSub");
      if (sub) sub.textContent = t.sub;
      const body = $("#pagesBody");
      if (body) body.innerHTML = t.table === "pageStats" ? pageStatsTable(r.pageStats, pageName) : t.table === "pageGroups" ? pageGroupsTable(r.pageGroups, pageName) : rankList(t.list, { total: t.total, limit: 8, empty: t.empty, pctFn: t.pctFn, nameFn: t.nameFn, act: t.act });
    });
    if (segTabs.length) {
      bindMiniTabs("#segCard", segTabs, (key) => {
        const t = segTabs.find((x) => x.key === key);
        if (!t) return;
        const sub = $("#segSub");
        if (sub) sub.textContent = t.sub;
        const sb = $("#segBody");
        if (sb) sb.innerHTML = t.html;
      });
    }
    const segCardEl = $("#segCard");
    if (segCardEl) {
      segCardEl.addEventListener("click", (ev) => {
        const tr = ev.target.closest("tr[data-seg-kind]");
        if (!tr) return;
        openSegModal(s, data, tr.getAttribute("data-seg-kind"), tr.getAttribute("data-seg-key"));
      });
    }
    const pagesCardEl = $("#pagesCard");
    if (pagesCardEl) {
      pagesCardEl.addEventListener("click", (ev) => {
        if (ev.target.closest("[data-more]")) return;
        const row = ev.target.closest(".rank[data-rank-act='page'], .ps-row[data-page]");
        if (!row) return;
        const page = row.getAttribute("data-page") || row.getAttribute("data-key");
        if (page) openPageModal(s, page, data, canQuick);
      });
    }
    const eventsCardEl = $("#eventsCard");
    if (eventsCardEl) {
      eventsCardEl.addEventListener("click", (ev) => {
        const row = ev.target.closest(".rank[data-rank-act='event']");
        if (!row) return;
        openEventModal(s, row.getAttribute("data-key"), data, canQuick);
      });
      pagesCardEl.addEventListener("keydown", (ev) => {
        if (ev.key !== "Enter" && ev.key !== " ") return;
        const row = ev.target.closest(".rank[data-rank-act='page']");
        if (!row) return;
        ev.preventDefault();
        const page = row.getAttribute("data-key");
        if (page) openPageModal(s, page, data, canQuick);
      });
      eventsCardEl.addEventListener("keydown", (ev) => {
        if (ev.key !== "Enter" && ev.key !== " ") return;
        const row = ev.target.closest(".rank[data-rank-act='event']");
        if (!row) return;
        ev.preventDefault();
        openEventModal(s, row.getAttribute("data-key"), data, canQuick);
      });
    }
    const sessionsBtnEl = $("#sessionsBtn");
    if (sessionsBtnEl) sessionsBtnEl.addEventListener("click", () => openSessionsModal(s));
    bindMiniTabs("#sourcesCard", sourceTabs, (key) => {
      const t = sourceTabs.find((x) => x.key === key);
      if (!t) return;
      const sub = $("#sourcesSub");
      if (sub) sub.textContent = t.sub;
      const body = $("#sourcesBody");
      if (body) body.innerHTML = t.table === "utms" ? utmTable(r.utms) : rankList(t.list, { total: t.total, limit: 8, nameFn: t.nameFn, cls: t.cls, empty: t.empty });
    });
    $$("#funnelCard [data-funnel-edit]").forEach((btn) => {
      btn.addEventListener("click", () => openFunnelModal(s, funnelEditSteps, data));
    });
    const funnelDetailBtn = $("#funnelDetailBtn");
    if (funnelDetailBtn) funnelDetailBtn.addEventListener("click", () => openFunnelDetailModal(s, data));
    $$("#goalCard [data-goal-edit]").forEach((btn) => {
      btn.addEventListener("click", () => openGoalsModal(s, goalEditSteps, data));
    });
    const goalCardEl = $("#goalCard");
    if (goalCardEl) {
      goalCardEl.addEventListener("click", (ev) => {
        if (ev.target.closest("[data-goal-edit]")) return;
        const item = ev.target.closest("[data-goal-idx]");
        if (item) openGoalModal(s, Number(item.getAttribute("data-goal-idx")), data);
      });
      goalCardEl.addEventListener("keydown", (ev) => {
        if (ev.key !== "Enter" && ev.key !== " ") return;
        const item = ev.target.closest("[data-goal-idx]");
        if (!item) return;
        ev.preventDefault();
        openGoalModal(s, Number(item.getAttribute("data-goal-idx")), data);
      });
    }
    const morePanel = $("#morePanel");
    if (morePanel) {
      const moreCountEl = $("#moreCount");
      const moreToggleTxt = $("#moreToggleTxt");
      if (moreCountEl) moreCountEl.textContent = `共 ${morePanel.querySelectorAll(".more-body .card").length} 张卡片`;
      const syncMore = () => { if (moreToggleTxt) moreToggleTxt.textContent = morePanel.open ? "收起" : "展开全部"; };
      syncMore();
      morePanel.addEventListener("toggle", () => {
        state.moreOpen = morePanel.open;
        try { localStorage.setItem("gc_more", morePanel.open ? "1" : "0"); } catch (err) { /* ignore */ }
        syncMore();
      });
    }
    const cmpBtn = $("#cmpBtn");
    if (cmpBtn) {
      cmpBtn.addEventListener("click", () => {
        state.cmpOn = !state.cmpOn;
        try { localStorage.setItem("gc_cmp", state.cmpOn ? "1" : "0"); } catch (err) { /* ignore */ }
        cmpBtn.classList.toggle("active", state.cmpOn);
        cmpBtn.setAttribute("aria-pressed", state.cmpOn ? "true" : "false");
        repaintCharts();
      });
    }
    const tmBtns = $$("#trendMetrics button");
    tmBtns.forEach((b) => {
      b.addEventListener("click", () => {
        const m = b.getAttribute("data-metric");
        if (!m || m === trendMetricKey()) return;
        state.trendMetric = m;
        try { localStorage.setItem("gc_metric", m); } catch (err) { /* ignore */ }
        tmBtns.forEach((x) => {
          const on = x === b;
          x.classList.toggle("active", on);
          x.setAttribute("aria-selected", on ? "true" : "false");
          x.tabIndex = on ? 0 : -1;
        });
        repaintCharts();
      });
    });
    if (outboundTabs.length) {
      bindMiniTabs("#outboundCard", outboundTabs, (key) => {
        const t = outboundTabs.find((x) => x.key === key);
        if (!t) return;
        const sub = $("#outboundSub");
        if (sub) sub.textContent = t.sub;
        const ob = $("#outboundBody");
        if (ob) ob.innerHTML = rankList(t.list, { total: t.total, limit: 6, cls: "bars-coral", empty: t.empty }).replace(/<em>[^<]*<\/em>/g, "");
      });
    }
    bindMiniTabs("#journeysCard", journeyTabs, (key) => {
      const t = journeyTabs.find((x) => x.key === key);
      if (!t) return;
      const sub = $("#journeysSub");
      if (sub) sub.textContent = t.sub;
      const jb = $("#journeysBody");
      if (jb) jb.innerHTML = t.html;
    });
    if (empty) {
      if (state.token && !readOnly) {
        const checkBtn = $("#installCheckBtn");
        if (checkBtn) checkBtn.addEventListener("click", async () => {
          checkBtn.disabled = true;
          const lbl = checkBtn.querySelector("span");
          if (lbl) lbl.textContent = "检测中…";
          stopInstallWatch();
          state.installStartedAt = Date.now();
          await refreshSite(s.id, readOnly, { manual: true, install: true });
          if (!$("#installPollTxt")) return;
          const again = $("#installCheckBtn");
          if (again) {
            again.disabled = false;
            const l2 = again.querySelector("span");
            if (l2) l2.textContent = "立即检测";
          }
          const st = $("#installPollTxt");
          if (st && $("#installStatus")) st.textContent = "还没有收到数据，请按下方清单排查后重试。";
          startInstallWatch(s.id, readOnly);
        });
        startInstallWatch(s.id, readOnly);
      }
    } else {
      stopInstallWatch();
      requestAnimationFrame(() => {
        const trendEl = $("#trendChart");
        if (trendEl) renderTrend(trendEl, data);
        const devEl = $("#deviceChart");
        if (devEl) renderDonut(devEl, data.range.devices, data.range.pv);
      });
    }
  }

