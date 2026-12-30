  /* ================= 登录 / 初始化 ================= */

  function saveSession(token, username) {
    state.token = token;
    state.user = username || state.user || "";
    try {
      localStorage.setItem(TOKEN_KEY, token);
      if (username) localStorage.setItem("gc_user", username);
    } catch (err) {}
  }

  function authCaptchaField() {
    return `<label class="field" for="authCaptcha"><span class="field-label">验证码</span>
        <div class="captcha-row"><input id="authCaptcha" type="text" inputmode="numeric" maxlength="4" placeholder="输入右侧 4 位数字" autocomplete="off" spellcheck="false"><button type="button" class="captcha-img" id="authCaptchaImg" title="看不清？点击换一张" aria-label="图形验证码"></button></div>
      </label>`;
  }

  async function loadCaptcha() {
    const btn = $("#authCaptchaImg");
    if (!btn) return;
    btn.innerHTML = `<span class="captcha-loading">加载中</span>`;
    try {
      const res = await fetch("/api/captcha", { cache: "no-store" });
      const data = await res.json();
      if (!data || !data.ok || !data.svg) throw new Error("bad");
      state.captchaId = data.id;
      btn.innerHTML = data.svg;
    } catch (err) {
      state.captchaId = "";
      btn.innerHTML = `<span class="captcha-loading">点击重试</span>`;
    }
  }

  function focusFirstAuth() {
    setTimeout(() => {
      const inp = $("#authUser") || $("#authPass") || $("#authCaptcha");
      if (inp) inp.focus();
    }, 40);
  }

  function renderAuthForm(mode) {
    const box = $("#authBox");
    if (!box) return;
    state.authMode = mode;
    state.captchaId = "";
    let html = "";
    if (mode === "setup") {
      html = `<h2>设置管理员账号</h2>
        <p class="login-sub">首次打开，请设置登录账号和密码，以后用它们进入控制台。</p>
        <label class="field" for="authUser"><span class="field-label">账号</span><input id="authUser" name="username" type="text" placeholder="2–24 位中文、字母、数字或下划线" autocomplete="username" spellcheck="false"></label>
        <label class="field" for="authPass"><span class="field-label">密码</span><input id="authPass" name="password" type="password" placeholder="至少 6 位" autocomplete="new-password"></label>
        <label class="field" for="authPass2"><span class="field-label">确认密码</span><input id="authPass2" type="password" placeholder="再输入一次密码" autocomplete="new-password"></label>
        ${authCaptchaField()}
        <p id="loginError" class="form-error" role="alert" hidden></p>
        <button type="submit" class="btn btn-primary btn-block" id="loginBtn"><span>创建账号并进入</span></button>
        <p class="login-tip">账号、密码和访客哈希盐都保存在这个站点自己的数据里，不用配置任何环境变量。</p>`;
    } else {
      html = `<h2>进入控制台</h2>
        <p class="login-sub">输入账号、密码和验证码。</p>
        <label class="field" for="authUser"><span class="field-label">账号</span><input id="authUser" name="username" type="text" placeholder="请输入账号" autocomplete="username" spellcheck="false"></label>
        <label class="field" for="authPass"><span class="field-label">密码</span><input id="authPass" name="password" type="password" placeholder="请输入密码" autocomplete="current-password"></label>
        ${state.totpRequired ? `<label class="field" for="authTotp"><span class="field-label">动态验证码</span><input id="authTotp" name="totp" type="text" maxlength="12" autocomplete="one-time-code" placeholder="6 位动态码，或 XXXX-XXXX 恢复码"></label>` : ""}
        ${authCaptchaField()}
        <p id="loginError" class="form-error" role="alert" hidden></p>
        <button type="submit" class="btn btn-primary btn-block" id="loginBtn"><span>进入控制台</span></button>
        <p class="login-tip">登录状态保存在这台设备的浏览器里，7 天内免登录。</p>
        <p class="login-tip">忘记密码？EdgeOne Makers：在控制台删除 Blob 存储里的 <span class="ic">meta/auth.json</span> 后刷新页面；Docker / 自托管：删除数据卷里的 <span class="ic">meta/auth.json</span> 并重启容器。已统计的数据不受影响，重新打开站点即可重设管理员。</p>`;
    }
    box.innerHTML = html;
    const img = $("#authCaptchaImg");
    if (img) img.addEventListener("click", loadCaptcha);
    loadCaptcha();
  }

  async function showLogin(message) {
    clearInterval(state.timer);
    state.timer = null;
    $("#shell").hidden = true;
    $("#loginView").hidden = false;
    window.scrollTo(0, 0);
    let st = null;
    try {
      const res = await fetch("/api/auth", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "status" }) });
      st = await res.json();
    } catch (err) {
      st = null;
    }
    if (st && st.ok) {
      state.totpRequired = !!(st.initialized && st.totp);
      renderAuthForm(st.initialized ? "login" : "setup");
    } else {
      state.totpRequired = false;
      renderAuthForm("login");
    }
    const err = $("#loginError");
    if (message && err) { err.textContent = message; err.hidden = false; } else if (err) { err.hidden = true; err.textContent = ""; }
    focusFirstAuth();
  }
  function setLoginLoading(loading) {
    const btn = $("#loginBtn");
    if (!btn) return;
    btn.disabled = loading;
    const label = state.authMode === "setup" ? "创建账号并进入" : "进入控制台";
    btn.innerHTML = loading ? `<span>正在验证…</span>` : `<span>${label}</span>`;
  }
  function showShell() {
    $("#loginView").hidden = true;
    $("#shell").hidden = false;
    syncSideFoot();
  }
  function syncSideFoot() {
    const btn = $("#logoutBtn");
    if (!btn) return;
    const span = btn.querySelector("span");
    if (state.token) {
      span.textContent = "退出登录";
      btn.onclick = onLogout;
    } else {
      span.textContent = "登录控制台";
      btn.onclick = () => { if (location.hash === "#/" || !location.hash) showLogin(); else location.hash = "#/"; };
    }
    if ($("#themeBtn")) $("#themeBtn").innerHTML = `${icon(currentTheme() === "dark" ? "sun" : "moon")}<span>${currentTheme() === "dark" ? "浅色模式" : "深色模式"}</span>`;
  }
  function clearToken() {
    state.token = "";
    state.user = "";
    state.sites = null;
    try { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem("gc_user"); } catch (err) {}
  }
  function onLogout() {
    clearToken();
    state.lastStats = null;
    if (location.hash && location.hash !== "#/") location.hash = "#/";
    else showLogin();
  }
  async function onLoginSubmit(e) {
    e.preventDefault();
    const mode = state.authMode;
    const err = $("#loginError");
    const fail = (msg, sel) => {
      if (err) { err.textContent = msg; err.hidden = false; }
      if (sel) { const el = $(sel); if (el) el.focus(); }
    };
    if (err) err.hidden = true;
    const val = (sel) => { const el = $(sel); return el ? String(el.value || "").trim() : ""; };
    const raw = (sel) => { const el = $(sel); return el ? String(el.value || "") : ""; };
    const user = val("#authUser");
    const pass = raw("#authPass");
    const pass2 = raw("#authPass2");
    const captcha = val("#authCaptcha");
    const totp = val("#authTotp");
    const captchaId = state.captchaId;

    if (!user) { fail(mode === "setup" ? "请设置登录账号。" : "请输入账号。", "#authUser"); return; }
    if (mode === "setup") {
      if (!/^[A-Za-z0-9_\u4e00-\u9fa5]{2,24}$/.test(user)) { fail("账号需为 2–24 位中文、字母、数字或下划线。", "#authUser"); return; }
      if (pass.length < 6) { fail("密码至少 6 位。", "#authPass"); return; }
      if (pass !== pass2) { fail("两次输入的密码不一致。", "#authPass2"); return; }
    } else {
      if (!pass) { fail("请输入密码。", "#authPass"); return; }
      if (state.totpRequired) {
        const tc = totp.replace(/[\s-]/g, "");
        if (!/^\d{6}$/.test(tc) && !/^[A-Za-z0-9]{8}$/.test(tc)) { fail("请输入验证器里的 6 位动态码，或 8 位恢复码。", "#authTotp"); return; }
      }
    }
    if (!/^\d{4}$/.test(captcha)) { fail("请输入验证码图片上的 4 位数字。", "#authCaptcha"); return; }
    if (!captchaId) { fail("验证码还没加载出来，点一下验证码图片重试。"); return; }

    setLoginLoading(true);
    try {
      const payload = { action: mode === "setup" ? "setup" : "login", username: user, password: pass, captchaId, captchaAnswer: captcha };
      if (mode === "login" && state.totpRequired) payload.totpCode = totp;
      const res = await api("/api/auth", { method: "POST", body: payload });
      saveSession(res.token, res.username || user);
      state.sites = null;
      setLoginLoading(false);
      if (res.recoveryUsed) toast(`已使用恢复码登录，还剩 ${Number(res.recoveryLeft) || 0} 个`);
      const h = location.hash || "";
      if (!h || h === "#" || h === "#/") {
        try { history.replaceState(null, "", "#/"); } catch (e3) { location.hash = "#/"; }
      }
      await onRoute();
    } catch (ex) {
      setLoginLoading(false);
      if (mode === "setup" && ex.status === 409) { showLogin("管理员账号已经设置过了，请直接登录。"); return; }
      fail(ex.message || "操作失败，请稍后再试。");
      const ci = $("#authCaptcha");
      if (ci) ci.value = "";
      const ti = $("#authTotp");
      if (ti) ti.value = "";
      loadCaptcha();
      if (ex.message && /动态验证码|恢复码/.test(ex.message) && ti) ti.focus();
      else if (ex.message && /验证码/.test(ex.message) && ci) ci.focus();
    }
  }

  /* 漏斗匹配方式：统一从 stats 的 funnel（mode/flex）或站点配置（funnelMode/funnelFlex）推导 */
  function funnelModeName(src) {
    if (!src) return "order";
    if (src.mode) return src.mode === "strict" ? "strict" : (src.mode === "flex" || src.flex ? "flex" : "order");
    if (src.funnelMode === "strict") return "strict";
    if (src.funnelMode === "flex" || src.funnelFlex === true) return "flex";
    return "order";
  }

  function bounceRateTxt(bounces, sessions) {
    const b = Number(bounces) || 0;
    const s = Number(sessions) || 0;
    return s ? ((b / s) * 100).toFixed(1) + "%" : "—";
  }

