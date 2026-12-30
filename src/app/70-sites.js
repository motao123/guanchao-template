  /* ================= 站点管理 ================= */

  function renderSites() {
    markNav("sites");
    renderSitesInner();
  }
  async function renderSitesInner() {
    const seq = ++state.viewSeq;
    $("#view").innerHTML = `<div class="page-head">
        <div><h1 class="page-title">站点</h1><p class="page-sub">每个站点对应一个统计编号与一组允许的域名。删除站点会同时清掉它的历史数据。</p></div>
        <div class="head-actions">
          <button class="btn btn-soft" id="backupCfgBtn" type="button" title="导出站点配置与分享令牌">${icon("download")}备份配置</button>
          <button class="btn btn-soft" id="restoreCfgBtn" type="button" title="从备份文件恢复站点配置与分享令牌">${icon("refresh")}恢复配置</button>
          <input type="file" id="restoreCfgFile" accept="application/json,.json" hidden>
          <button class="btn btn-primary" id="newSiteBtn" type="button">${icon("plus")}新建站点</button>
        </div>
      </div>
      <div class="sites-list">${'<div class="skel" style="height:82px;border-radius:16px"></div>'.repeat(2)}</div>`;
    $("#newSiteBtn").addEventListener("click", () => openSiteForm(null));
    const backupCfgBtn = $("#backupCfgBtn");
    if (backupCfgBtn) backupCfgBtn.addEventListener("click", exportConfigBackup);
    const restoreCfgBtn = $("#restoreCfgBtn");
    const restoreCfgFile = $("#restoreCfgFile");
    if (restoreCfgBtn && restoreCfgFile) {
      restoreCfgBtn.addEventListener("click", () => { restoreCfgFile.value = ""; restoreCfgFile.click(); });
      restoreCfgFile.addEventListener("change", () => {
        const f = restoreCfgFile.files && restoreCfgFile.files[0];
        if (f) importConfigBackup(f);
      });
    }
    let sites;
    try {
      sites = await loadSites();
    } catch (err) {
      if (seq !== state.viewSeq) return;
      if (err.status === 401) { clearToken(); showLogin("登录已过期，请重新登录。"); return; }
      $("#view").innerHTML += `<div class="card empty-board"><h3>没能读取站点</h3><p>${esc(err.message)}</p></div>`;
      return;
    }
    if (seq !== state.viewSeq) return;
    paintSites(sites);
  }

  function snippetFor(id) {
    return `<script defer src="${BASE}/t.js" data-site="${id}"><\/script>`;
  }

  function paintSites(sites) {
    const list = $(".sites-list");
    if (!sites.length) {
      list.innerHTML = `<div class="card empty-board">
        <div class="eb-icon">${icon("wave")}</div>
        <h3>还没有站点</h3>
        <p>新建一个站点，把统计脚本放到你的网站上，数据就会出现在看板里。</p>
        <div class="eb-actions"><button class="btn btn-primary" id="emptyNew" type="button">${icon("plus")}新建站点</button></div>
      </div>`;
      const b = $("#emptyNew");
      if (b) b.addEventListener("click", () => openSiteForm(null));
      return;
    }
    list.innerHTML = sites.map((s) => `<div class="site-row" data-id="${esc(s.id)}">
        <div class="site-row-main">
          <div class="site-row-title"><b>${esc(s.name)}</b><span class="mono">${esc(s.id)}</span><span class="badge ${s.public ? "public" : "private"}">${s.public ? "公开看板" : "需登录"}</span></div>
          <div class="site-row-domains">${(s.domains || []).map((d) => `<span>${esc(d)}</span>`).join("")}</div>
        </div>
        <div class="site-row-actions">
          <button class="btn btn-ghost" type="button" data-act="view">查看看板</button>
          <button class="icon-btn bordered" type="button" data-act="copy" title="复制接入代码" aria-label="复制接入代码">${icon("copy")}</button>
          <button class="icon-btn bordered" type="button" data-act="edit" title="编辑站点" aria-label="编辑站点">${icon("edit")}</button>
          <button class="icon-btn bordered" type="button" data-act="clear" title="清空统计数据" aria-label="清空统计数据">${icon("reset")}</button>
          <button class="icon-btn bordered danger" type="button" data-act="del" title="删除站点" aria-label="删除站点">${icon("trash")}</button>
        </div>
      </div>`).join("");

    list.onclick = async (ev) => {
      const btn = ev.target.closest("[data-act]");
      if (!btn) return;
      const row = btn.closest(".site-row");
      const id = row.getAttribute("data-id");
      const site = sites.find((x) => x.id === id);
      if (!site) return;
      const act = btn.getAttribute("data-act");
      if (act === "view") { location.hash = `#/site/${encodeURIComponent(id)}`; return; }
      if (act === "copy") {
        const ok = await copyText(snippetFor(id));
        toast(ok ? "接入代码已复制" : "复制失败，请手动选择复制");
        return;
      }
      if (act === "edit") { openSiteForm(site); return; }
      if (act === "clear") {
        openConfirm({
          title: "清空统计数据",
          html: `确定清空站点「<b>${esc(site.name)}</b>」（${esc(site.id)}）的全部访问数据吗？<br>访问明细、小时缓存与日聚合会被删除，<b>站点配置与只读分享令牌会保留</b>；清空后数据不可恢复。`,
          button: "确认清空",
          onConfirm: async () => {
            await api("/api/admin", { method: "POST", token: state.token, body: { action: "sites.clear", id } });
            state.sites = null;
            closeModal();
            toast("统计数据已清空");
            await renderSitesInner();
          },
        });
        return;
      }
      if (act === "del") {
        openConfirm({
          title: "删除站点",
          html: `确定删除站点「<b>${esc(site.name)}</b>」（${esc(site.id)}）吗？<br>它的全部访问明细、日统计与聚合数据会一并删除，且不可恢复。`,
          button: "确认删除",
          onConfirm: async () => {
            await api("/api/admin", { method: "POST", token: state.token, body: { action: "sites.delete", id } });
            state.sites = null;
            closeModal();
            toast("站点已删除");
            await renderSitesInner();
          },
        });
      }
    };
  }

  function randomSiteSlug() {
    const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
    let s = "site-";
    try {
      const arr = new Uint32Array(6);
      crypto.getRandomValues(arr);
      for (let i = 0; i < 6; i++) s += chars[arr[i] % chars.length];
    } catch (err) {
      for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
    }
    return s;
  }

  function openSiteForm(site) {
    const editing = !!site;
    const labelsText = Object.entries(site && site.labels && typeof site.labels === "object" ? site.labels : {}).map(([k, v]) => `${k} = ${v}`).join("\n");
    const groupsText = site && Array.isArray(site.groups) ? site.groups.map((g) => `${g.p} = ${g.n}`).join("\n") : "";
    const retention = site && Number(site.retention) ? Number(site.retention) : 0;
    const retentionOpts = [[0, "永久保留"], [90, "90 天"], [180, "180 天"], [365, "365 天"], [730, "730 天"], [1825, "1825 天（5 年）"]];
    if (retention && !retentionOpts.some(([d]) => d === retention)) retentionOpts.push([retention, retention + " 天"]);
    const corsText = site && Array.isArray(site.cors) ? site.cors.join("\n") : "";
    const goalsText = site && Array.isArray(site.goals) && site.goals.length ? site.goals.join("\n") : (site && site.goal ? site.goal : "");
    const notesText = site && Array.isArray(site.notes) ? site.notes.map((n) => `${n.d} = ${n.t}`).join("\n") : "";
    const hook = site && site.webhook ? site.webhook : null;
    const hookTypes = [["auto", "自动识别（按域名）"], ["wecom", "企业微信机器人"], ["feishu", "飞书机器人"], ["dingtalk", "钉钉机器人"], ["json", "通用 JSON Webhook"]];
    const hasAdvanced = !!(site && (
      (site.exclude && site.exclude.length) || (site.goals && site.goals.length) || site.goal ||
      Object.keys(site.labels || {}).length || (site.groups || []).length || Number(site.retention) ||
      (site.cors || []).length || (site.notes || []).length || site.webhook || site.public
    ));
    const generatedId = editing ? site.id : randomSiteSlug();
    openModal(editing ? "编辑站点" : "新建站点", `<form class="modal-form" id="siteForm" novalidate autocomplete="off">
        <label class="field"><span class="field-label">站点名称</span>
          <input id="sfName" type="text" maxlength="40" placeholder="例如：一箱工具" value="${esc(site ? site.name : "")}">
        </label>
        <label class="field"><span class="field-label">站点编号</span>
          <div class="field-row">
            <input id="sfId" type="text" maxlength="24" placeholder="小写字母、数字或短横线，例如 tools" value="${esc(generatedId)}" ${editing ? "disabled" : ""} spellcheck="false" autocomplete="off">
            ${editing ? "" : `<button type="button" class="field-inline-btn" id="sfIdRegen" title="重新生成站点编号">换一个</button>`}
          </div>
          <span class="field-hint">${editing ? "站点编号创建后不能修改，脚本里的 data-site 用它。" : "已自动生成，可直接使用，也可以改成好记的编号（2–24 位小写字母、数字或短横线）；创建后不能修改。"}</span>
        </label>
        <label class="field"><span class="field-label">允许的域名</span>
          <textarea id="sfDomains" placeholder="tools.imotao.com&#10;*.imotao.com" spellcheck="false">${esc((site && site.domains ? site.domains : []).join("\n"))}</textarea>
          <span class="field-hint">每行一个，也可以用逗号分隔；子域名可以写成 *.example.com。只有来自这些域名的上报才会被接收。如果同时用 example.com 和 www.example.com，建议两个都填，或写成 *.example.com。</span>
        </label>
        <details class="advanced-fields" id="siteAdvanced"${hasAdvanced ? " open" : ""}>
        <summary>高级设置（可选）</summary>
        <label class="field"><span class="field-label">忽略路径（可选）</span>
          <textarea id="sfExclude" placeholder="/admin&#10;/preview/*" spellcheck="false">${esc((site && site.exclude ? site.exclude : []).join("\n"))}</textarea>
          <span class="field-hint">每行一条，也可以用逗号分隔；<span class="ic">/admin</span> 会忽略 /admin 及其下的页面，支持 <span class="ic">*</span> 通配符。命中的访问不会记入统计。</span>
        </label>
        <label class="field"><span class="field-label">转化目标（可选）</span>
          <textarea id="sfGoals" placeholder="复制代码&#10;/signup" spellcheck="false">${esc(goalsText)}</textarea>
          <span class="field-hint">每行一个，最多 5 个：事件名（<span class="ic">guanchao.track</span> 记录的名称）或以 <span class="ic">/</span> 开头的页面路径；看板会显示每个目标的转化次数、转化率与主要来源。</span>
        </label>
        <label class="field"><span class="field-label">页面别名（可选）</span>
          <textarea id="sfLabels" placeholder="/pricing = 价格方案&#10;/download = 下载页" spellcheck="false">${esc(labelsText)}</textarea>
          <span class="field-hint">每行一条，写成 <span class="ic">路径 = 名称</span>；看板的页面排行会用别名代替原始路径。</span>
        </label>
        <label class="field"><span class="field-label">页面分组（可选）</span>
          <textarea id="sfGroups" placeholder="/posts = 文章&#10;/tools/* = 工具" spellcheck="false">${esc(groupsText)}</textarea>
          <span class="field-hint">每行一条，写成 <span class="ic">规则 = 分组名</span>（最多 20 条）：以 <span class="ic">/</span> 开头为路径前缀（/posts 会包含子路径），可用 <span class="ic">*</span> 通配；页面卡片「分组」页签会按规则汇总。</span>
        </label>
        <label class="field"><span class="field-label">数据保留</span>
          <select id="sfRetention" class="guide-select">${retentionOpts.map(([d, t]) => `<option value="${d}"${d === retention ? " selected" : ""}>${t}</option>`).join("")}</select>
          <span class="field-hint">超过保留期的日聚合、明细与小时缓存会在下次读取看板或保存设置时自动清理；永久保留则不清理。</span>
        </label>
        <label class="field"><span class="field-label">只读 API 跨域来源（可选）</span>
          <textarea id="sfCors" placeholder="https://app.example.com&#10;http://localhost:3000" spellcheck="false">${esc(corsText)}</textarea>
          <span class="field-hint">每行一个来源（scheme + host，最多 10 条），只有白名单里的 Origin 才会收到跨域响应头；填 <span class="ic">*</span> 允许所有来源，请谨慎使用。</span>
        </label>
        <label class="field"><span class="field-label">事件标注（可选）</span>
          <textarea id="sfNotes" placeholder="2026-12-25 = 上线新版首页&#10;2026-12-20 = 公众号发文" spellcheck="false">${esc(notesText)}</textarea>
          <span class="field-hint">每行一条，写成 <span class="ic">日期 = 文字</span>（日期格式 YYYY-MM-DD，最多 20 条）。标注会画在访问趋势图上，方便对照活动、发版或投放带来的变化。</span>
        </label>
        <div class="field hook-field">
          <span class="field-label">异常提醒 Webhook（可选）</span>
          <div class="hook-row">
            <select id="sfWebhookType" class="guide-select" aria-label="Webhook 类型">
              ${hookTypes.map(([v, t]) => `<option value="${v}"${(hook && (hook.type || "auto")) === v ? " selected" : ""}>${t}</option>`).join("")}
            </select>
            <input id="sfWebhook" type="url" maxlength="500" placeholder="https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=..." value="${esc(hook && hook.url ? hook.url : "")}" spellcheck="false" autocomplete="off">
          </div>
          <div class="hook-foot">
            <span class="field-hint">站点出现流量突变、昨日无访问或转化率骤降时，把看板上的健康提醒推送到群机器人；支持企业微信、飞书、钉钉或自建地址（只接受 https）。</span>
            <button type="button" class="btn btn-soft btn-sm" id="sfHookTest">发送测试</button>
          </div>
          <p class="hook-msg" id="sfHookMsg" role="status" hidden></p>
        </div>
        <label class="check"><input type="checkbox" id="sfPublic" ${site && site.public ? "checked" : ""}>
          <span><b>公开看板</b><small>开启后无需登录，任何人知道站点编号就能查看这个站点的看板。</small></span>
        </label>
        </details>
        <p class="form-error" id="sfError" hidden></p>
        <div class="modal-actions">
          <button type="button" class="btn btn-soft" data-close="1">取消</button>
          <button type="submit" class="btn btn-primary" id="sfSubmit">${editing ? "保存修改" : "创建站点"}</button>
        </div>
      </form>`);

    const form = $("#siteForm");
    const errEl = $("#sfError");
    const fail = (msg) => { errEl.textContent = msg; errEl.hidden = false; };
    const regenBtn = $("#sfIdRegen");
    if (regenBtn) regenBtn.addEventListener("click", () => {
      const input = $("#sfId");
      if (!input) return;
      input.value = randomSiteSlug();
      input.focus();
      input.select();
    });
    const hookTest = $("#sfHookTest");
    const hookMsg = $("#sfHookMsg");
    if (hookTest) {
      hookTest.addEventListener("click", async () => {
        const url = $("#sfWebhook").value.trim();
        const type = $("#sfWebhookType").value;
        if (!hookMsg) return;
        hookMsg.hidden = true;
        if (!url) {
          hookMsg.className = "hook-msg is-bad";
          hookMsg.textContent = "请先填写 Webhook 地址。";
          hookMsg.hidden = false;
          return;
        }
        hookTest.disabled = true;
        const label = hookTest.textContent;
        hookTest.textContent = "发送中…";
        try {
          const res = await api("/api/admin", {
            method: "POST",
            token: state.token,
            body: { action: "hook.test", site: editing ? site.id : $("#sfId").value.trim().toLowerCase(), name: $("#sfName").value.trim(), url, type },
          });
          const typeLabel = { wecom: "企业微信", feishu: "飞书", dingtalk: "钉钉", json: "通用 JSON" }[res.type] || res.type;
          hookMsg.className = "hook-msg is-ok";
          hookMsg.textContent = `测试消息已发送（${typeLabel}），请到群里确认是否收到。`;
        } catch (ex) {
          hookMsg.className = "hook-msg is-bad";
          hookMsg.textContent = ex.message || "测试推送失败，请检查地址与机器人设置。";
        } finally {
          hookMsg.hidden = false;
          hookTest.disabled = false;
          hookTest.textContent = label;
        }
      });
    }
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      errEl.hidden = true;
      const name = $("#sfName").value.trim();
      const id = editing ? site.id : $("#sfId").value.trim().toLowerCase();
      const domains = $("#sfDomains").value.trim();
      const exclude = $("#sfExclude").value.trim();
      const goals = $("#sfGoals").value.trim();
      const labels = $("#sfLabels").value.trim();
      const groups = $("#sfGroups").value.trim();
      const retentionVal = Number($("#sfRetention").value) || 0;
      const cors = $("#sfCors").value.trim();
      const notes = $("#sfNotes").value.trim();
      const webhookUrl = $("#sfWebhook").value.trim();
      const webhookType = $("#sfWebhookType").value;
      const isPublic = $("#sfPublic").checked;
      if (!name) return fail("请填写站点名称。");
      if (!editing && !/^[a-z0-9][a-z0-9-]{0,22}[a-z0-9]$/.test(id)) return fail("站点编号需为 2–24 位小写字母、数字或短横线，且首尾不能是短横线。");
      if (!domains) return fail("至少填写一个允许的域名。");
      if (webhookUrl && !/^https:\/\//i.test(webhookUrl)) return fail("Webhook 地址需以 https:// 开头。");
      const btn = $("#sfSubmit");
      const label = btn.textContent;
      btn.disabled = true;
      btn.textContent = "保存中…";
      try {
        const body = { action: editing ? "sites.update" : "sites.create", id, name, domains, public: isPublic, exclude, goals, labels, groups, retention: retentionVal, cors, notes, webhookUrl, webhookType };
        await api("/api/admin", { method: "POST", token: state.token, body });
        state.sites = null;
        closeModal();
        if (editing) {
          toast("站点已保存");
          await onRoute();
        } else {
          toast("站点已创建，接下来把接入代码放到你的网站上");
          const target = `#/site/${encodeURIComponent(id)}`;
          if (location.hash === target) await onRoute();
          else location.hash = target;
        }
      } catch (err) {
        btn.disabled = false;
        btn.textContent = label;
        fail(err.message || "保存失败，请稍后再试。");
      }
    });
  }

