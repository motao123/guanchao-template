  /* ================= 分享链接 / 只读 API ================= */

  function shareLinkFor(siteId, token) {
    return `${location.origin}${location.pathname}#/site/${encodeURIComponent(siteId)}?days=7&share=${encodeURIComponent(token)}`;
  }

  function shareExpiryText(sh) {
    if (sh.expired) return "已过期";
    if (!sh.expiresAt) return "永久有效";
    const d = new Date(sh.expiresAt);
    return `有效期至 ${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function shareRowsHtml(site, shares) {
    if (!shares.length) return `<div class="empty-mini">还没有分享链接。生成一条后，把链接发给对方即可只读查看看板。</div>`;
    const opts = [[7, "7 天"], [30, "30 天"], [90, "90 天"], [365, "365 天"], [0, "永久"]];
    return shares.map((sh) => `<div class="share-row${sh.expired ? " is-expired" : ""}">
        <div class="share-row-main">
          ${sh.label ? `<b class="share-label">${esc(sh.label)}</b>` : ""}
          <span class="share-link" title="${esc(shareLinkFor(site.id, sh.token))}">${esc(shareLinkFor(site.id, sh.token))}</span>
          <span class="share-meta">${shareExpiryText(sh)} · ${shareUsedText(sh.lastUsedAt)}</span>
        </div>
        <div class="share-row-actions">
          <select class="share-days" data-share-days="${esc(sh.token)}" title="修改有效期" aria-label="修改有效期">
            ${opts.map(([d, t]) => `<option value="${d}"${Number(sh.days) === d ? " selected" : ""}>${t}</option>`).join("")}
          </select>
          <button class="btn btn-ghost btn-sm" type="button" data-copy="${esc(shareLinkFor(site.id, sh.token))}">复制链接</button>
          <button class="btn btn-ghost btn-sm danger-text" type="button" data-share-revoke="${esc(sh.token)}">撤销</button>
        </div>
      </div>`).join("");
  }

  function renderShareBox(site, shares, error) {
    const body = $("#shareBox");
    if (!body) return;
    const apiExample = `${location.origin}/api/stats?site=${site.id}&days=7&share=<令牌>`;
    const apiKey = typeof site.apiKey === "string" ? site.apiKey : "";
    const apiCmd = `curl -H "X-API-Key: ${apiKey || "<密钥>"}" "${location.origin}/api/stats?site=${site.id}&days=7"`;
    const apiHtml = `<div class="badge-box api-box" id="apiBox">
        <h3>只读 API 密钥</h3>
        ${apiKey
          ? `<div class="api-key-line"><code id="apiKeyText">${esc(apiKey)}</code></div>
              <div class="api-key-acts">
                <button class="btn btn-ghost btn-sm" type="button" data-copy="${esc(apiKey)}">复制密钥</button>
                <button class="btn btn-ghost btn-sm" type="button" id="apiReset">重新生成</button>
                <button class="btn btn-ghost btn-sm danger-text" type="button" id="apiRevoke">撤销</button>
              </div>`
          : `<div class="settings-actions"><button class="btn btn-soft btn-sm" type="button" id="apiCreate">生成 API 密钥</button></div>`}
        <p class="modal-note" style="font-size:12.5px">给脚本或第三方工具只读读取这个站点的统计与会话（只对当前站点有效，不含站点配置、分享令牌与访客信息）。请求时带 <span class="ic">X-API-Key</span> 请求头或 <span class="ic">?key=</span> 参数，例如：</p>
        <div class="code-block"><pre>${esc(apiCmd)}</pre><button class="code-copy" type="button" data-copy="${esc(apiCmd)}" title="复制命令" aria-label="复制命令">${icon("copy")}</button></div>
      </div>`;
    const validShare = (shares || []).find((sh) => !sh.expired);
    const badgeToken = site.public ? "" : validShare ? "&share=" + encodeURIComponent(validShare.token) : "";
    const badgeUrl = `${location.origin}/api/badge?site=${encodeURIComponent(site.id)}&days=7&metric=uv${badgeToken}`;
    const badgeHref = `${location.origin}${location.pathname}#/site/${encodeURIComponent(site.id)}?days=7${badgeToken}`;
    const badgeSnip = `<a href="${badgeHref}" target="_blank" rel="noopener"><img src="${badgeUrl}" alt="观潮访客" height="20"></a>`;
    const embedBase = `${location.origin}${location.pathname}#/site/${encodeURIComponent(site.id)}?days=7&embed=1`;
    const embedUrl = site.public ? embedBase : validShare ? `${embedBase}&share=${encodeURIComponent(validShare.token)}` : "";
    const embedSnip = `<iframe src="${embedUrl}" title="${esc(site.name || site.id)} · 观潮看板" loading="lazy" style="width:100%;height:720px;border:1px solid #e2e8ee;border-radius:12px"></iframe>`;
    const embedHtml = `<div class="badge-box embed-box"><h3>嵌入看板</h3>
        ${embedUrl
          ? `<div class="code-block"><pre>${esc(embedSnip)}</pre><button class="code-copy" type="button" data-copy="${esc(embedSnip)}" title="复制嵌入代码" aria-label="复制嵌入代码">${icon("copy")}</button></div>
             <p class="modal-note" style="font-size:12.5px">把这段 iframe 放到其他页面即可嵌入精简看板（隐藏侧边导航与只读横幅），高度可按需要调整。${site.public ? "" : "链接已带最近一条有效分享令牌，撤销或过期后失效。"}</p>`
          : `<p class="modal-note" style="font-size:12.5px">生成一条有效的分享链接后，这里会给出可嵌入其他页面的 iframe 代码（嵌入模式会隐藏侧边导航）。</p>`}
      </div>`;
    const badgeHtml = site.public || validShare
      ? `<div class="badge-box"><h3>公开数据徽标</h3>
          <div class="badge-preview"><span>预览</span><img src="${esc(badgeUrl)}" alt="观潮访客" height="20" loading="lazy"></div>
          <div class="code-block"><pre>${esc(badgeSnip)}</pre><button class="code-copy" type="button" data-copy="${esc(badgeSnip)}" title="复制代码" aria-label="复制代码">${icon("copy")}</button></div>
          <p class="modal-note" style="font-size:12.5px">放到网站页脚即可显示近 7 天访客数（每分钟更新）。${site.public ? "" : "链接已带最近一条有效分享令牌，撤销或过期后徽标随之失效。"}</p>
        </div>`
      : `<div class="badge-box"><h3>公开数据徽标</h3><p class="modal-note" style="font-size:12.5px">生成一条有效的分享链接后，这里会给出可嵌入网站的访客数徽标。</p></div>`;
    body.innerHTML = `<div class="share-box">
        <div class="share-create">
          <label class="field"><span class="field-label">备注（可选）</span>
            <input id="shareLabel" type="text" maxlength="40" placeholder="例如：给同事看数据" autocomplete="off" spellcheck="false">
          </label>
          <label class="field"><span class="field-label">有效期</span>
            <select id="shareDays" class="share-select">
              <option value="7">7 天</option>
              <option value="30" selected>30 天</option>
              <option value="90">90 天</option>
              <option value="365">365 天</option>
              <option value="0">永久</option>
            </select>
          </label>
          <button class="btn btn-primary" id="shareCreate" type="button">生成分享链接</button>
        </div>
        <p class="share-error form-error" id="shareError"${error ? "" : " hidden"}>${esc(error || "")}</p>
        <div class="share-list" id="shareList">${shareRowsHtml(site, shares)}</div>
        <p class="modal-note" style="font-size:12.5px">分享链接只授予这个站点的只读看板与统计数据，不含站点管理权限，可随时撤销。只读 API 同样可用：<span class="ic">GET ${esc(apiExample)}</span>；或带请求头 <span class="ic">X-Share-Token</span>；站点设置可配置跨域来源白名单（CORS）。</p>
        ${badgeHtml}
        ${embedHtml}
        ${apiHtml}
      </div>`;
    const errEl = $("#shareError");
    const fail = (msg) => { if (errEl) { errEl.textContent = msg; errEl.hidden = false; } };
    const createBtn = $("#shareCreate");
    if (createBtn) {
      createBtn.addEventListener("click", async () => {
        const days = Number($("#shareDays").value);
        const label = ($("#shareLabel") && $("#shareLabel").value.trim()) || "";
        createBtn.disabled = true;
        createBtn.textContent = "生成中…";
        try {
          const res = await api("/api/admin", { method: "POST", token: state.token, body: { action: "shares.create", site: site.id, days, label } });
          const data = await loadShares(site.id);
          renderShareBox(site, data.shareList);
          const ok = await copyText(shareLinkFor(site.id, res.share.token));
          toast(ok ? "分享链接已生成并复制" : "分享链接已生成");
        } catch (err) {
          createBtn.disabled = false;
          createBtn.textContent = "生成分享链接";
          fail(err.message || "生成失败，请稍后再试");
        }
      });
    }
    $$("[data-share-days]", body).forEach((sel) => {
      sel.addEventListener("change", async () => {
        sel.disabled = true;
        try {
          await api("/api/admin", { method: "POST", token: state.token, body: { action: "shares.update", site: site.id, token: sel.getAttribute("data-share-days"), days: Number(sel.value) } });
          const data = await loadShares(site.id);
          renderShareBox(site, data.shareList);
          toast("有效期已更新");
        } catch (err) {
          sel.disabled = false;
          fail(err.message || "修改有效期失败，请稍后再试");
        }
      });
    });
    $$("[data-share-revoke]", body).forEach((btn) => {
      btn.addEventListener("click", async () => {
        const tk = btn.getAttribute("data-share-revoke");
        btn.disabled = true;
        try {
          await api("/api/admin", { method: "POST", token: state.token, body: { action: "shares.delete", site: site.id, token: tk } });
          const data = await loadShares(site.id);
          renderShareBox(site, data.shareList);
          toast("分享链接已撤销");
        } catch (err) {
          btn.disabled = false;
          fail(err.message || "撤销失败，请稍后再试");
        }
      });
    });
    const apiDo = async (action, okMsg) => {
      try {
        const res = await api("/api/admin", { method: "POST", token: state.token, body: { action, site: site.id } });
        site.apiKey = typeof res.apiKey === "string" ? res.apiKey : "";
        renderShareBox(site, shares);
        toast(okMsg);
      } catch (err) {
        fail(err.message || "操作失败，请稍后再试");
      }
    };
    const apiCreate = $("#apiCreate");
    if (apiCreate) apiCreate.addEventListener("click", () => { apiCreate.disabled = true; apiDo("apikey.reset", "API 密钥已生成"); });
    const apiReset = $("#apiReset");
    if (apiReset) apiReset.addEventListener("click", () => { apiReset.disabled = true; apiDo("apikey.reset", "API 密钥已重新生成"); });
    const apiRevoke = $("#apiRevoke");
    if (apiRevoke) apiRevoke.addEventListener("click", () => { apiRevoke.disabled = true; apiDo("apikey.revoke", "API 密钥已撤销"); });
  }

  async function loadShares(siteId) {
    const res = await api("/api/admin", { method: "POST", token: state.token, body: { action: "shares.list", site: siteId } });
    return {
      shareList: Array.isArray(res.shares) ? res.shares : [],
      apiKey: typeof res.apiKey === "string" ? res.apiKey : "",
      apiKeyAt: Number(res.apiKeyAt) || 0,
    };
  }

  async function openShareModal(site) {
    openModal("分享与只读 API", `<div id="shareBox"><div class="empty-mini">读取分享链接中…</div></div>`);
    try {
      const data = await loadShares(site.id);
      site.apiKey = data.apiKey;
      renderShareBox(site, data.shareList);
    } catch (err) {
      const box = $("#shareBox");
      if (box) box.innerHTML = `<p class="form-error">${esc(err.message || "读取分享链接失败，请稍后再试。")}</p>`;
    }
  }

