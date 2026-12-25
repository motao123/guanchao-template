/* 观潮 · 控制台前端（原生 JS，无外部依赖） */
(function () {
  "use strict";

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const TOKEN_KEY = "gc_token";
  const THEME_KEY = "gc_theme";
  const BASE = location.origin;

  const state = {
    token: localStorage.getItem(TOKEN_KEY) || "",
    user: localStorage.getItem("gc_user") || "",
    authMode: "login",
    captchaId: "",
    sites: null,
    route: { name: "overview" },
    siteDays: 7,
    siteId: "",
    siteReadOnly: false,
    shareToken: "",
    lastStats: null,
    timer: null,
    viewSeq: 0,
    refreshing: false,
  };

  /* ================= 小工具 ================= */

  const ESC_MAP = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ESC_MAP[c]);
  }
  function fmt(n) {
    const v = Number(n);
    if (!Number.isFinite(v)) return "0";
    return v.toLocaleString("zh-CN");
  }
  function pad2(n) { return String(n).padStart(2, "0"); }
  function icon(name, cls) { return `<svg${cls ? ` class="${cls}"` : ""}><use href="#i-${name}"/></svg>`; }
  function timeStr(ts) {
    const d = new Date(ts || Date.now());
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  }
  function debounce(fn, ms) {
    let t = 0;
    return function () {
      clearTimeout(t);
      t = setTimeout(() => fn.apply(this, arguments), ms);
    };
  }
  function cssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }
  function tzLabel(tz) {
    if (!tz || tz === "Asia/Shanghai") return "按北京时间切分";
    return "时区 " + tz;
  }
  function kpiDur(sec) {
    sec = Math.max(0, Math.round(sec || 0));
    if (sec < 60) return `${sec}<small>秒</small>`;
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    if (m < 60) return `${m}<small>分</small>${s ? " " + s + "<small>秒</small>" : ""}`;
    const h = Math.floor(m / 60);
    const mm = m % 60;
    return `${h}<small>小时</small>${mm ? " " + mm + "<small>分</small>" : ""}`;
  }

  /* 展示名映射 */
  const SOURCE_MAP = [
    ["baidu.com", "百度"],
    ["google.", "Google"],
    ["bing.com", "必应"],
    ["sogou.com", "搜狗"],
    ["so.com", "360 搜索"],
    ["zhihu.com", "知乎"],
    ["github.com", "GitHub"],
    ["mp.weixin.qq.com", "微信公众号"],
    ["weixin.qq.com", "微信"],
    ["weixin.com", "微信"],
    ["xiaohongshu.com", "小红书"],
    ["xhslink.com", "小红书"],
    ["douyin.com", "抖音"],
    ["toutiao.com", "今日头条"],
    ["weibo.com", "微博"],
    ["weibo.cn", "微博"],
    ["juejin.cn", "掘金"],
    ["csdn.net", "CSDN"],
    ["qq.com", "腾讯"],
    ["bilibili.com", "哔哩哔哩"],
    ["jianshu.com", "简书"],
    ["cnblogs.com", "博客园"],
    ["segmentfault.com", "思否"],
    ["v2ex.com", "V2EX"],
    ["douban.com", "豆瓣"],
    ["youtube.com", "YouTube"],
    ["twitter.com", "X"],
    ["x.com", "X"],
    ["facebook.com", "Facebook"],
    ["reddit.com", "Reddit"],
    ["duckduckgo.com", "DuckDuckGo"],
    ["yandex.", "Yandex"],
    ["t.me", "Telegram"],
    ["telegram.me", "Telegram"],
    ["notion.so", "Notion"],
    ["producthunt.com", "Product Hunt"],
  ];
  function prettySource(host) {
    if (!host || host === "direct") return "直接访问";
    const h = String(host).toLowerCase();
    for (const [key, name] of SOURCE_MAP) {
      if (h === key || h.endsWith("." + key) || (key.endsWith(".") && h.includes(key))) return name;
    }
    return host;
  }
  const BROWSER_NAMES = { chrome: "Chrome", edge: "Edge", safari: "Safari", firefox: "Firefox", wechat: "微信内置", qq: "QQ 浏览器", quark: "夸克", "360": "360 浏览器", sogou: "搜狗浏览器", opera: "Opera", ie: "IE", other: "其他" };
  const OS_NAMES = { windows: "Windows", macos: "macOS", ios: "iOS", android: "Android", harmony: "鸿蒙", linux: "Linux", chromeos: "ChromeOS", other: "其他" };
  const DEVICE_NAMES = { desktop: "桌面设备", mobile: "手机", tablet: "平板", other: "其他" };
  const DEVICE_COLORS = { desktop: "var(--aqua)", mobile: "var(--coral)", tablet: "--sea", other: "var(--ink-4)" };
  const COUNTRY_NAMES = {
    CN: "中国", HK: "中国香港", MO: "中国澳门", TW: "中国台湾", US: "美国", JP: "日本", SG: "新加坡", GB: "英国",
    DE: "德国", CA: "加拿大", AU: "澳大利亚", KR: "韩国", FR: "法国", RU: "俄罗斯", IN: "印度", MY: "马来西亚",
    TH: "泰国", VN: "越南", ID: "印度尼西亚", PH: "菲律宾", NL: "荷兰", IT: "意大利", ES: "西班牙", BR: "巴西",
    NZ: "新西兰", CH: "瑞士", SE: "瑞典", IE: "爱尔兰", BE: "比利时", PL: "波兰", TR: "土耳其", AE: "阿联酋",
    SA: "沙特阿拉伯", MX: "墨西哥", AR: "阿根廷", CL: "智利", ZA: "南非", EG: "埃及", UA: "乌克兰", CZ: "捷克",
    AT: "奥地利", PT: "葡萄牙", NO: "挪威", DK: "丹麦", FI: "芬兰", IL: "以色列", PK: "巴基斯坦", BD: "孟加拉国",
  };
  const PROVINCES = {
    BJ: "北京", TJ: "天津", HE: "河北", SX: "山西", NM: "内蒙古", LN: "辽宁", JL: "吉林", HL: "黑龙江", SH: "上海",
    JS: "江苏", ZJ: "浙江", AH: "安徽", FJ: "福建", JX: "江西", SD: "山东", HA: "河南", HB: "湖北", HN: "湖南",
    GD: "广东", GX: "广西", HI: "海南", CQ: "重庆", SC: "四川", GZ: "贵州", YN: "云南", XZ: "西藏", SN: "陕西",
    GS: "甘肃", QH: "青海", NX: "宁夏", XJ: "新疆",
  };
  function countryName(code) {
    if (!code || code === "unknown") return "未知";
    const c = String(code).toUpperCase();
    if (c.startsWith("CN-")) {
      const p = PROVINCES[c.slice(3)];
      return p ? "中国 · " + p : "中国";
    }
    return COUNTRY_NAMES[c] || c;
  }
  function knownCountries(list) {
    return (list || []).filter(([k]) => k && k !== "unknown");
  }

  /* ================= 主题 ================= */

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    try { localStorage.setItem(THEME_KEY, theme); } catch (e) {}
    const meta = $('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme === "dark" ? "#08131B" : "#0E4C66");
    const isDark = theme === "dark";
    const tb = $("#themeBtn");
    if (tb) {
      tb.innerHTML = `${icon(isDark ? "sun" : "moon")}<span>${isDark ? "浅色模式" : "深色模式"}</span>`;
    }
    const tbm = $("#themeBtnM");
    if (tbm) tbm.innerHTML = icon(isDark ? "sun" : "moon");
  }
  function currentTheme() {
    return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
  }
  function toggleTheme() {
    applyTheme(currentTheme() === "dark" ? "light" : "dark");
    if (state.route.name === "site" && state.lastStats) repaintCharts();
  }

  /* ================= 请求 ================= */

  async function api(path, opts) {
    opts = opts || {};
    const headers = {};
    if (opts.token) headers.Authorization = "Bearer " + opts.token;
    let body;
    if (opts.body !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(opts.body);
    }
    let res;
    try {
      res = await fetch(path, { method: opts.method || "GET", headers, body, cache: "no-store" });
    } catch (err) {
      const e = new Error("网络连接失败，请检查网络后重试。");
      e.status = 0;
      throw e;
    }
    let data = null;
    try { data = await res.json(); } catch (err) { data = null; }
    if (!res.ok || (data && data.ok === false)) {
      const e = new Error((data && data.error) || "请求失败（" + res.status + "）");
      e.status = res.status;
      throw e;
    }
    return data;
  }

  async function loadSites() {
    const res = await api("/api/admin", { method: "POST", token: state.token, body: { action: "sites.list" } });
    state.sites = res.sites || [];
    return state.sites;
  }

  /* ================= 提示 / 弹窗 / 复制 ================= */

  let toastTimer = 0;
  function toast(msg) {
    const el = $("#toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2300);
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (err) { /* fallthrough */ }
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      ta.style.top = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch (err) {
      return false;
    }
  }

  let modalTrigger = null;
  function openModal(title, html) {
    if ($("#modal").hidden) {
      const active = document.activeElement;
      modalTrigger = active && active !== document.body ? active : null;
    }
    $("#modalTitle").textContent = title;
    $("#modalBody").innerHTML = html;
    $("#modal").hidden = false;
    document.body.style.overflow = "hidden";
    setTimeout(() => {
      const first = $("#modalBody input:not([disabled]), #modalBody textarea:not([disabled]), #modalBody select");
      if (first) first.focus();
    }, 30);
  }
  function closeModal() {
    $("#modal").hidden = true;
    $("#modalBody").innerHTML = "";
    document.body.style.overflow = "";
    const back = modalTrigger;
    modalTrigger = null;
    if (back && back.isConnected && typeof back.focus === "function") {
      try { back.focus(); } catch (err) {}
    }
  }
  function openConfirm(opt) {
    openModal(opt.title, `<p class="modal-note">${opt.html}</p>
      <div class="modal-actions">
        <button type="button" class="btn btn-soft" data-close="1">取消</button>
        <button type="button" class="btn btn-danger" id="confirmBtn">${esc(opt.button || "确认")}</button>
      </div>`);
    const btn = $("#confirmBtn");
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      btn.textContent = "处理中…";
      try {
        await opt.onConfirm();
      } catch (err) {
        btn.disabled = false;
        btn.textContent = opt.button || "确认";
        toast(err.message || "操作失败");
      }
    });
  }

  /* ================= 抽屉（移动端） ================= */

  function openDrawer() { $("#sidebar").classList.add("open"); $("#scrim").hidden = false; }
  function closeDrawer() { $("#sidebar").classList.remove("open"); $("#scrim").hidden = true; }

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
        ${authCaptchaField()}
        <p id="loginError" class="form-error" role="alert" hidden></p>
        <button type="submit" class="btn btn-primary btn-block" id="loginBtn"><span>进入控制台</span></button>
        <p class="login-tip">登录状态保存在这台设备的浏览器里，7 天内免登录。</p>
        <p class="login-tip">忘记密码？在 Makers 控制台删除 Blob 存储里的 <span class="ic">meta/auth.json</span>，刷新页面后重新设置。</p>`;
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
      renderAuthForm(st.initialized ? "login" : "setup");
    } else {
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
    const captchaId = state.captchaId;

    if (!user) { fail(mode === "setup" ? "请设置登录账号。" : "请输入账号。", "#authUser"); return; }
    if (mode === "setup") {
      if (!/^[A-Za-z0-9_\u4e00-\u9fa5]{2,24}$/.test(user)) { fail("账号需为 2–24 位中文、字母、数字或下划线。", "#authUser"); return; }
      if (pass.length < 6) { fail("密码至少 6 位。", "#authPass"); return; }
      if (pass !== pass2) { fail("两次输入的密码不一致。", "#authPass2"); return; }
    } else {
      if (!pass) { fail("请输入密码。", "#authPass"); return; }
    }
    if (!/^\d{4}$/.test(captcha)) { fail("请输入验证码图片上的 4 位数字。", "#authCaptcha"); return; }
    if (!captchaId) { fail("验证码还没加载出来，点一下验证码图片重试。"); return; }

    setLoginLoading(true);
    try {
      const payload = { action: mode === "setup" ? "setup" : "login", username: user, password: pass, captchaId, captchaAnswer: captcha };
      const res = await api("/api/auth", { method: "POST", body: payload });
      saveSession(res.token, res.username || user);
      state.sites = null;
      setLoginLoading(false);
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
      loadCaptcha();
      if (ex.message && /验证码/.test(ex.message) && ci) ci.focus();
    }
  }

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
    $$("#nav a").forEach((a) => a.classList.toggle("active", a.getAttribute("data-nav") === name));
  }

  async function onRoute() {
    clearInterval(state.timer);
    state.timer = null;
    closeDrawer();
    const route = parseRoute();
    state.route = route;

    if (route.name === "site") {
      const d = parseInt(route.params.get("days") || "7", 10);
      state.siteDays = [1, 7, 30, 90].includes(d) ? d : 7;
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

  function statsUrl(id, days, fresh, share) {
    return `/api/stats?site=${encodeURIComponent(id)}&days=${days}${fresh ? "&fresh=1" : ""}${share ? "&share=" + encodeURIComponent(share) : ""}`;
  }

  async function openSite(id) {
    showShell();
    markNav("");
    $("#view").innerHTML = dashboardSkeleton();
    window.scrollTo(0, 0);
    const seq = ++state.viewSeq;
    const share = state.shareToken || "";
    let data = null;
    let readOnly = false;

    try {
      if (state.token) {
        try {
          data = await api(statsUrl(id, state.siteDays, true), { token: state.token });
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
        data = await api(statsUrl(id, state.siteDays, true, share));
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

  async function refreshSite(id, readOnly, opts) {
    if (state.refreshing) return;
    state.refreshing = true;
    try {
      const manual = !!(opts && opts.manual);
      const data = await api(
        statsUrl(id, state.siteDays, manual, readOnly ? state.shareToken : ""),
        readOnly ? {} : { token: state.token }
      );
      if (state.route.name === "site" && state.route.id === id && data.days === state.siteDays) {
        state.lastStats = data;
        state.siteReadOnly = readOnly;
        paintSite(data, readOnly, opts || {});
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
      rows.push(`<div class="rank${i >= limit ? " extra" : ""}">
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
    if (kind === "ttfb") return n <= 800 ? ["good", "良好"] : n <= 1800 ? ["mid", "待改进"] : ["bad", "较差"];
    return n <= 0.1 ? ["good", "良好"] : n <= 0.25 ? ["mid", "待改进"] : ["bad", "较差"];
  }

  function paintSite(data, readOnly) {
    const s = data.site;
    const r = data.range;
    const prev = data.prev || { pv: 0, uv: 0, sessions: 0, bounces: 0, dur: 0 };
    const days = data.days;
    const prevLabel = days === 1 ? "较昨日" : "较上期";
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
    let journeyTabs = [];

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
    if (empty) {
      const snip = `<script defer src="${BASE}/t.js" data-site="${esc(s.id)}"><\/script>`;
      body = `<div class="card empty-board">
        <div class="eb-icon">${icon("wave")}</div>
        <h3>还没有收到访问</h3>
        <p>把下面这段代码放到站点页面里，等第一位访客打开页面，这里就会出现数据。</p>
        <div class="code-block" style="max-width:640px;margin:18px auto 0;text-align:left">
          <pre>${esc(snip)}</pre>
          <button class="code-copy" type="button" id="ebCopy" title="复制代码" aria-label="复制代码">${icon("copy")}</button>
        </div>
        <div class="eb-actions"><a class="btn btn-soft" href="#/guide">查看接入指南</a></div>
      </div>`;
    } else {
      const kpis = `
        <section class="kpis" aria-label="核心指标">
          <div class="kpi"><div class="kpi-label">${icon("eye")}浏览量</div><div class="kpi-value">${fmt(r.pv)}</div><div class="kpi-foot">${deltaChip(r.pv, prev.pv, prevLabel)}</div></div>
          <div class="kpi"><div class="kpi-label">${icon("users")}访客</div><div class="kpi-value">${fmt(r.uv)}</div><div class="kpi-foot">${deltaChip(r.uv, prev.uv, prevLabel)}</div></div>
          <div class="kpi"><div class="kpi-label">${icon("layers")}访问次数</div><div class="kpi-value">${fmt(r.sessions)}</div><div class="kpi-foot">${deltaChip(r.sessions, prev.sessions, prevLabel)}</div></div>
          <div class="kpi"><div class="kpi-label">${icon("logout")}跳出率</div><div class="kpi-value">${r.sessions ? bounce.toFixed(1) + "<small>%</small>" : "—"}</div><div class="kpi-foot">${prev.sessions ? deltaChip(bounce, prevBounce, prevLabel, { kind: "pp", inverse: true }) : `<span class="delta flat">—</span><span>${prevLabel}</span>`}</div></div>
          <div class="kpi"><div class="kpi-label">${icon("clock")}平均停留</div><div class="kpi-value">${r.sessions ? kpiDur(avgDur) : "—"}</div><div class="kpi-foot">${prev.sessions && prevAvg > 0 ? deltaChip(avgDur, prevAvg, prevLabel) : `<span class="delta flat">—</span><span>${prevLabel}</span>`}</div></div>
        </section>`;

      const trendCard = `<div class="card trend-card">
          <div class="card-head">
            <div><h2 class="card-title">${days === 1 ? "今日时段分布" : "访问趋势"}</h2><p class="card-sub">${days === 1 ? "按小时 · 浏览量" : "浏览量 / 访客数"}</p></div>
            ${days === 1 ? "" : `<div class="legend"><span><i class="pv"></i>浏览量</span><span><i class="uv"></i>访客</span></div>`}
          </div>
          <div class="chart-wrap" id="trendChart"></div>
        </div>`;
      const deviceCard = `<div class="card device-card">
          <div class="card-head"><div><h2 class="card-title">设备分布</h2><p class="card-sub">按浏览量</p></div></div>
          <div class="device-body" id="deviceChart"></div>
        </div>`;

      pageTabs = [
        { key: "pages", label: "浏览", title: "热门页面", sub: "按浏览量 · 共 " + (r.pages || []).length + " 个页面", list: r.pages || [], total: r.pv, empty: "还没有页面访问", nameFn: pageName },
        { key: "entries", label: "入口", title: "入口页面", sub: "每次访问的第一个页面 · 按访问次数", list: r.entries || [], total: r.sessions, empty: "还没有入口页面数据", nameFn: pageName },
        { key: "exits", label: "退出", title: "退出页面", sub: "每次访问的最后一个页面 · 百分比为退出率", list: r.exits || [], total: r.sessions, pctFn: (k, v) => (r.sessions && pageMap[k] ? (v / pageMap[k]) * 100 : null), empty: "还没有退出页面数据", nameFn: pageName },
      ];
      sourceTabs = [
        { key: "refs", label: "来源域名", sub: "访客从哪里来 · 站内跳转记为直接访问", list: r.refs || [], total: r.pv, nameFn: prettySource, cls: "bars-coral", empty: "还没有来源数据" },
        { key: "campaigns", label: "推广渠道", sub: "带 utm 参数的访问 · 按浏览量", list: r.campaigns || [], total: r.pv, empty: '还没有推广渠道数据<div class="empty-tip">在链接后加 <span class="ic">utm_source=wechat</span> 等参数，访问会自动归类到这里</div>' },
      ];
      const miniTabsHtml = (label, tabs) => `<div class="mini-tabs" role="tablist" aria-label="${label}">
          ${tabs.map((t, i) => `<button type="button" role="tab" data-tab="${t.key}" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}" class="${i === 0 ? "active" : ""}">${t.label}</button>`).join("")}
        </div>`;
      const pagesCard = `<div class="card" id="pagesCard">
          <div class="card-head">
            <div><h2 class="card-title" id="pagesTitle">${pageTabs[0].title}</h2><p class="card-sub" id="pagesSub">${pageTabs[0].sub}</p></div>
            ${miniTabsHtml("页面维度", pageTabs)}
          </div>
          <div class="card-body" id="pagesBody">${rankList(pageTabs[0].list, { total: pageTabs[0].total, limit: 8, empty: pageTabs[0].empty, nameFn: pageTabs[0].nameFn })}</div>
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
      const countries = knownCountries(r.countries);
      if (countries.length) {
        const knownTotal = countries.reduce((a, b) => a + b[1], 0);
        row4.push(card("地区", "按访客所在国家或地区", `<div class="card-body">${rankList(countries, { total: knownTotal, limit: 6, nameFn: countryName, cls: "bars-sea" })}</div>`));
      }
      if (r.events && r.events.length) {
        const evTotal = r.events.reduce((a, b) => a + b[1], 0);
        row4.push(card("自定义事件", "由 guanchao.track 记录", `<div class="card-body">${rankList(r.events, { total: evTotal, limit: 6, nameFn: (k) => k, cls: "bars-coral" }).replace(/<em>[^<]*<\/em>/g, "")}</div>`));
      }
      if (r.props && r.props.length) {
        const propTotal = r.props.reduce((a, b) => a + b[1], 0);
        row4.push(card("事件属性", "事件名 · 属性", `<div class="card-body">${rankList(r.props, { total: propTotal, limit: 6, cls: "bars-coral" }).replace(/<em>[^<]*<\/em>/g, "")}</div>`));
      }
      const row4Cls = row4.length === 4 ? "grid-4" : row4.length === 2 ? "grid-2" : "grid-3";
      const row4Html = row4.length ? `<div class="${row4Cls}">${row4.join("")}</div>` : "";

      const pctOf = (n) => (totalUv ? Math.round((n / totalUv) * 100) : 0);
      const goal = r.goal || null;
      const goalItem = goal
        ? `<div class="insight-item"><small>目标转化</small><b>${fmt(goal.conversions)}</b><span title="${esc(goal.name)}">${esc(goal.name)} · 转化率 ${(goal.rate || 0).toFixed(1)}%${goal.prevConversions ? ` · 上期 ${fmt(goal.prevConversions)}` : ""}</span></div>`
        : "";
      const insight = `<div class="card insight-card${goal ? " cols-4" : ""}" aria-label="访客结构">
          <div class="insight-item"><small>新访客</small><b>${fmt(newUv)}</b><span>占访客 ${pctOf(newUv)}%</span></div>
          <div class="insight-item"><small>回访访客</small><b>${fmt(returningUv)}</b><span>${days === 1 ? "昨天也来过" : "多日到访或上期来过"} · ${pctOf(returningUv)}%</span></div>
          <div class="insight-item"><small>访问深度</small><b>${depth ? depth.toFixed(1) : "0"}<i>页/次</i></b><span>浏览量 ÷ 访问次数</span></div>
          ${goalItem}
        </div>`;
      const recentRows = recent.map((v) => {
        const dt = new Date(v.t);
        const time = `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}:${pad2(dt.getSeconds())}`;
        const meta = [prettySource(v.r || "direct"), DEVICE_NAMES[v.d] || "其他设备", BROWSER_NAMES[v.b] || v.b || "", v.c ? countryName(v.c) : ""].filter(Boolean).join(" · ");
        return `<div class="recent-row"><div class="recent-top"><span class="recent-time">${time}</span><span class="recent-path" title="${esc(v.p)}">${esc(pageName(v.p))}</span></div><span class="recent-meta" title="${esc(meta)}">${esc(meta)}</span></div>`;
      }).join("");
      const recentCard = `<div class="card recent-card">
          <div class="card-head">
            <div><h2 class="card-title">最近访问</h2><p class="card-sub">今日最新 ${recent.length} 次页面浏览 · 不显示访客 IP</p></div>
            ${recent.length ? `<span class="recent-live"><i></i>实时</span>` : ""}
          </div>
          <div class="card-body">${recent.length ? `<div class="recent-list">${recentRows}</div>` : `<div class="empty-mini">今天还没有页面访问</div>`}</div>
        </div>`;

      /* ---------- 转化漏斗 / 常见路径 ---------- */
      const canEdit = !!state.token && !readOnly;
      const funnel = r.funnel && Array.isArray(r.funnel.steps) ? r.funnel : null;
      const configuredFunnel = Array.isArray(s.funnel) && s.funnel.length >= 2 ? s.funnel : null;
      funnelEditSteps = funnel ? funnel.steps.map((x) => x.step) : (configuredFunnel || []);
      let funnelBody = "";
      if (funnel && funnel.entered > 0) {
        const funnelBase = funnel.tracked != null ? funnel.tracked : r.sessions;
        const rows = funnel.steps.map((st, i) => {
          const isEvent = st.step[0] !== "/";
          const w = Math.max(3, Math.round(((st.count || 0) / funnel.entered) * 100));
          const sub = i === 0
            ? `进入漏斗的访问 · 占${funnelBase !== r.sessions ? "可统计" : "全部"}访问 ${funnelBase ? ((st.count / funnelBase) * 100).toFixed(1) : "0.0"}%`
            : `较上一步到达率 ${(100 - (st.drop || 0)).toFixed(1)}% · 流失 ${(st.drop || 0).toFixed(1)}%`;
          return `<div class="fn-step">
              <div class="fn-row">
                <span class="fn-name" title="${esc(st.step)}"><i class="fn-idx">${i + 1}</i><em class="fn-tag${isEvent ? " is-event" : ""}">${isEvent ? "事件" : "页面"}</em><span class="fn-label">${esc(pageName(st.step))}</span></span>
                <span class="fn-val"><b>${fmt(st.count)}</b>${i > 0 ? `<em>${(st.rate || 0).toFixed(1)}%</em>` : ""}</span>
              </div>
              <div class="fn-bar"><i style="width:${w}%"></i></div>
              <div class="fn-meta">${sub}</div>
            </div>`;
        }).join("");
        funnelBody = `<div class="fn-steps">${rows}</div>
          <div class="fn-sum">
            <span><small>完整完成</small><b>${fmt(funnel.completed)}</b></span>
            <span><small>整体转化率</small><b>${(funnel.rate || 0).toFixed(1)}<i>%</i></b></span>
            ${funnel.prevCompleted ? `<span><small>上期完成</small><b>${fmt(funnel.prevCompleted)}</b></span>` : ""}
          </div>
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
      const funnelCard = `<div class="card funnel-card" id="funnelCard">
          <div class="card-head">
            <div><h2 class="card-title">转化漏斗</h2><p class="card-sub">${funnel ? `共 ${funnel.steps.length} 步 · 按访问会话的先后顺序` : "按访问会话的先后顺序，看每一步的到达与流失"}</p></div>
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
          return `<span class="hm-cell l${heatLevel(n)}" title="${esc(tip)}" aria-label="${esc(tip)}"></span>`;
        }).join("")).join("");
        heatCard = `<div class="card heat-card" id="heatCard">
            <div class="card-head">
              <div><h2 class="card-title">活跃时段</h2><p class="card-sub">周一至周日 × 24 小时 · 按浏览量${peak.v ? ` · 最活跃 ${WK[peak.d]} ${peak.h} 时（${fmt(peak.v)} 次）` : ""}</p></div>
              <div class="hm-legend" aria-hidden="true"><span>少</span><i class="l1"></i><i class="l2"></i><i class="l3"></i><i class="l4"></i><i class="l5"></i><span>多</span></div>
            </div>
            <div class="card-body">
              <div class="hm-grid" role="img" aria-label="周一至周日各时段浏览量热力图">${hourHead}${heatRows}</div>
              ${totalHeat ? "" : `<div class="empty-mini" style="margin-top:8px">这个周期还没有时段数据</div>`}
            </div>
          </div>`;
      }

      /* ---------- 停留与访问深度分布 ---------- */
      const dqHtml = [
        distBlock("停留时长", ["10 秒内", "10–30 秒", "30–60 秒", "1–3 分钟", "3 分钟以上"], r.durHist),
        distBlock("访问深度", ["1 页", "2 页", "3–5 页", "6–10 页", "11 页以上"], r.depthHist),
      ].filter(Boolean).join("");
      const qualityCard = `<div class="card quality-card" id="qualityCard">
          <div class="card-head"><div><h2 class="card-title">停留与访问深度</h2><p class="card-sub">按访问次数分布 · 停留为会话首末次浏览的间隔</p></div></div>
          <div class="card-body">${dqHtml ? `<div class="dq-grid">${dqHtml}</div>` : `<div class="empty-mini">这个周期还没有可统计的会话分布</div>`}</div>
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
               </div>`
            : `<div class="empty-mini">升级后新产生的页面浏览才会统计滚动深度与阅读时长。</div>`}</div>
        </div>`;

      /* ---------- 加载性能（LCP / TTFB / CLS） ---------- */
      const perf = r.perf || null;
      const perfTile = (label, value, rating) => `<div class="perf-tile"><small>${label}</small><b>${value}</b>${rating ? `<em class="rate-badge ${rating[0]}">${rating[1]}</em>` : ""}</div>`;
      const perfCard = `<div class="card perf-card" id="perfCard">
          <div class="card-head"><div><h2 class="card-title">加载性能</h2><p class="card-sub">${perf ? `真实访客浏览器加载 · 共 ${fmt(perf.n)} 次样本` : "首屏 LCP、首字节 TTFB 与布局偏移 CLS"}</p></div></div>
          <div class="card-body">${perf
            ? `<div class="perf-tiles">
                 ${perfTile("首屏 LCP", perf.lcp ? msText(perf.lcp) : "—", perf.lcp ? perfRating("lcp", perf.lcp) : null)}
                 ${perfTile("首字节 TTFB", msText(perf.ttfb), perfRating("ttfb", perf.ttfb))}
                 ${perfTile("布局偏移 CLS", (Number(perf.cls) || 0).toFixed(3), perfRating("cls", perf.cls))}
                 ${perfTile("完整加载", msText(perf.load), null)}
               </div>
               <div class="dq-grid">${distBlock("首屏 LCP 分布", ["1.5 秒内", "1.5–2.5 秒", "2.5–4 秒", "4–6 秒", "6 秒以上"], perf.lcpHist, "次加载")}</div>`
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
          <p class="fn-note">队列 = 窗口内首次出现的访客；第 0 周为当周，之后各周看回访占比。访客标识按月轮换，跨月不延续。</p>`;
      }
      const retentionCard = `<div class="card retention-card" id="retentionCard">
          <div class="card-head"><div><h2 class="card-title">回访留存</h2><p class="card-sub">按 7 天滚动队列 · 最近 ${ret && ret.weeks ? ret.weeks : 8} 周 · 同一自然月内跨天识别回访</p></div></div>
          <div class="card-body">${retentionBody}</div>
        </div>`;

      const alerts = computeHealthAlerts(data);
      const alertHtml = alerts.length
        ? `<div class="alert-strip" role="status">${alerts.map((a) => `<div class="alert-item ${a.level}">${icon("shield")}<span>${esc(a.text)}</span></div>`).join("")}</div>`
        : "";
      body = `${alertHtml}${kpis}${insight}
        <div class="dash-grid">${trendCard}${deviceCard}</div>
        <div class="grid-2">${pagesCard}${refsCard}</div>
        <div class="grid-2">${funnelCard}${journeysCard}</div>
        ${heatCard}
        <div class="grid-2">${readCard}${perfCard}</div>
        ${retentionCard}
        <div class="grid-2">${recentCard}${qualityCard}</div>
        ${row4Html}`;
    }

    $("#view").innerHTML = `${banner}
      <div class="dash-head">
        <div class="dash-title">
          ${crumb}
          <h1>${esc(s.name)} <span class="badge ${s.public ? "public" : "private"}">${s.public ? "公开看板" : "需登录"}</span></h1>
          <div class="dash-meta">
            <span class="live-pill"><i class="pulse"></i>最近 5 分钟 <b>${fmt(data.realtime.pv)}</b> 次浏览 · <b>${fmt(data.realtime.uv)}</b> 位访客</span>
            <span class="meta-dot"></span><span>更新于 ${timeStr(data.generatedAt)}</span>
            <span class="meta-dot"></span><span>${esc(tzLabel(s.tz))}</span>
            <span class="meta-dot"></span><span>${domains}</span>
          </div>
        </div>
        <div class="dash-controls">
          ${s.public ? `<button class="icon-btn bordered" id="shareBtn" data-share-mode="copy" type="button" title="复制看板链接" aria-label="复制看板链接">${icon("link")}</button>` : state.token && !readOnly ? `<button class="icon-btn bordered" id="shareBtn" data-share-mode="manage" type="button" title="分享与只读 API" aria-label="分享与只读 API">${icon("link")}</button>` : ""}
          <div class="seg" id="segDays" role="tablist" aria-label="统计周期">
            ${[[1, "今日"], [7, "近 7 天"], [30, "近 30 天"], [90, "近 90 天"]].map(([d, t]) => `<button type="button" role="tab" aria-selected="${days === d}" data-days="${d}" class="${days === d ? "active" : ""}">${t}</button>`).join("")}
          </div>
          <button class="icon-btn bordered" id="weeklyBtn" type="button" title="近 7 天周报" aria-label="近 7 天周报">${icon("calendar")}</button>
          <button class="icon-btn bordered" id="refreshBtn" type="button" title="刷新数据" aria-label="刷新数据">${icon("refresh")}</button>
          <button class="icon-btn bordered" id="exportBtn" type="button" title="导出 CSV" aria-label="导出 CSV">${icon("download")}</button>
        </div>
      </div>
      ${body}`;

    $$("#segDays button").forEach((b) => {
      b.addEventListener("click", () => {
        const d = Number(b.getAttribute("data-days"));
        if (d === state.siteDays) return;
        const q = `days=${d}${state.shareToken ? `&share=${encodeURIComponent(state.shareToken)}` : ""}`;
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
      if (body) body.innerHTML = rankList(t.list, { total: t.total, limit: 8, empty: t.empty, pctFn: t.pctFn, nameFn: t.nameFn });
    });
    bindMiniTabs("#sourcesCard", sourceTabs, (key) => {
      const t = sourceTabs.find((x) => x.key === key);
      if (!t) return;
      const sub = $("#sourcesSub");
      if (sub) sub.textContent = t.sub;
      const body = $("#sourcesBody");
      if (body) body.innerHTML = rankList(t.list, { total: t.total, limit: 8, nameFn: t.nameFn, cls: t.cls, empty: t.empty });
    });
    $$("#funnelCard [data-funnel-edit]").forEach((btn) => {
      btn.addEventListener("click", () => openFunnelModal(s, funnelEditSteps, data));
    });
    bindMiniTabs("#journeysCard", journeyTabs, (key) => {
      const t = journeyTabs.find((x) => x.key === key);
      if (!t) return;
      const sub = $("#journeysSub");
      if (sub) sub.textContent = t.sub;
      const jb = $("#journeysBody");
      if (jb) jb.innerHTML = t.html;
    });
    const ebCopy = $("#ebCopy");
    if (ebCopy) {
      ebCopy.addEventListener("click", async () => {
        const ok = await copyText(`<script defer src="${BASE}/t.js" data-site="${s.id}"><\/script>`);
        toast(ok ? "接入代码已复制" : "复制失败，请手动选择复制");
      });
    }

    if (!empty) {
      requestAnimationFrame(() => {
        const trendEl = $("#trendChart");
        if (trendEl) renderTrend(trendEl, data);
        const devEl = $("#deviceChart");
        if (devEl) renderDonut(devEl, data.range.devices, data.range.pv);
      });
    }
  }

  /* ================= 图表 ================= */

  function renderTrend(el, data) {
    const days = data.days;
    if (days === 1) { renderHours(el, data.range.hours || [], data); return; }
    const series = data.series || [];
    const W = el.clientWidth;
    const H = el.clientHeight;
    if (!W || !H || !series.length) return;

    const pad = { l: 36, r: 14, t: 14, b: 26 };
    const iw = W - pad.l - pad.r;
    const ih = H - pad.t - pad.b;
    const maxV = Math.max(1, ...series.map((d) => Math.max(d.pv, d.uv)));
    const nice = niceMax(maxV, 4);

    const x = (i) => (series.length === 1 ? pad.l + iw / 2 : pad.l + (iw * i) / (series.length - 1));
    const y = (v) => pad.t + ih - (v / nice) * ih;

    const cAqua = cssVar("--aqua") || "#17879B";
    const cCoral = cssVar("--coral") || "#E8704F";
    const cLine = cssVar("--line-2") || "#EDF2F5";
    const cInk3 = cssVar("--ink-3") || "#768B9A";
    const cSurface = cssVar("--surface") || "#fff";
    const uid = "g" + Math.random().toString(36).slice(2, 7);

    const ptsPv = series.map((d, i) => ({ x: x(i), y: y(d.pv) }));
    const ptsUv = series.map((d, i) => ({ x: x(i), y: y(d.uv) }));
    const pvLine = smoothPath(ptsPv, 0.17);
    const uvLine = smoothPath(ptsUv, 0.17);
    const pvArea = `${pvLine} L${ptsPv[ptsPv.length - 1].x.toFixed(2)} ${pad.t + ih} L${ptsPv[0].x.toFixed(2)} ${pad.t + ih} Z`;

    let grid = "";
    for (let i = 0; i <= 4; i++) {
      const gy = pad.t + (ih * i) / 4;
      const val = nice * (1 - i / 4);
      grid += `<line x1="${pad.l}" y1="${gy.toFixed(1)}" x2="${W - pad.r}" y2="${gy.toFixed(1)}" stroke="${cLine}" stroke-width="1" ${i < 4 ? `stroke-dasharray="3 4"` : ""}/>`;
      grid += `<text x="${pad.l - 8}" y="${(gy + 3.5).toFixed(1)}" text-anchor="end" font-size="11" fill="${cInk3}" style="font-variant-numeric:tabular-nums">${axisNum(val)}</text>`;
    }

    // X 轴标签
    const n = series.length;
    const labelStep = n <= 3 ? 1 : W < 480 ? Math.ceil(n / 4) : n <= 8 ? 1 : Math.ceil(n / 6);
    let xLabels = "";
    series.forEach((d, i) => {
      if (i % labelStep !== 0 && i !== n - 1) return;
      if (i !== n - 1 && n - 1 - i < labelStep * 0.6) return;
      const label = d.d.slice(5);
      xLabels += `<text x="${x(i).toFixed(1)}" y="${H - 6}" text-anchor="${i === 0 ? "start" : i === n - 1 ? "end" : "middle"}" font-size="11" fill="${cInk3}" style="font-variant-numeric:tabular-nums">${label}</text>`;
    });

    const dots = n <= 14
      ? ptsPv.map((p, i) => `<circle cx="${p.x.toFixed(2)}" cy="${p.y.toFixed(2)}" r="3" fill="${cSurface}" stroke="${cAqua}" stroke-width="2"/>`).join("") +
        ptsUv.map((p, i) => `<circle cx="${p.x.toFixed(2)}" cy="${p.y.toFixed(2)}" r="3" fill="${cSurface}" stroke="${cCoral}" stroke-width="2"/>`).join("")
      : "";

    el.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="访问趋势图">
        <defs>
          <linearGradient id="${uid}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="${cAqua}" stop-opacity="0.26"/>
            <stop offset="1" stop-color="${cAqua}" stop-opacity="0"/>
          </linearGradient>
        </defs>
        ${grid}
        ${xLabels}
        <path d="${pvArea}" fill="url(#${uid})"/>
        <path d="${pvLine}" fill="none" stroke="${cAqua}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="${uvLine}" fill="none" stroke="${cCoral}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
        ${dots}
        <line id="hoverLine" x1="0" y1="${pad.t}" x2="0" y2="${pad.t + ih}" stroke="${cInk3}" stroke-width="1" stroke-dasharray="4 4" visibility="hidden"/>
        <circle id="hoverPv" r="4.5" fill="${cAqua}" stroke="${cSurface}" stroke-width="2" visibility="hidden"/>
        <circle id="hoverUv" r="4.5" fill="${cCoral}" stroke="${cSurface}" stroke-width="2" visibility="hidden"/>
        <rect id="hoverZone" x="${pad.l}" y="${pad.t}" width="${iw}" height="${ih}" fill="transparent" style="cursor:crosshair"/>
      </svg>
      <div class="chart-tip" id="chartTip"></div>`;

    const svg = el.querySelector("svg");
    const zone = el.querySelector("#hoverZone");
    const line = el.querySelector("#hoverLine");
    const dotPv = el.querySelector("#hoverPv");
    const dotUv = el.querySelector("#hoverUv");
    const tip = el.querySelector("#chartTip");
    const show = (clientX) => {
      const rect = svg.getBoundingClientRect();
      const mx = clientX - rect.left;
      let idx = series.length === 1 ? 0 : Math.round(((mx - pad.l) / iw) * (series.length - 1));
      idx = Math.max(0, Math.min(series.length - 1, idx));
      const p = series[idx];
      const px = x(idx);
      line.setAttribute("x1", px.toFixed(1));
      line.setAttribute("x2", px.toFixed(1));
      line.setAttribute("visibility", "visible");
      dotPv.setAttribute("cx", px.toFixed(1));
      dotPv.setAttribute("cy", y(p.pv).toFixed(1));
      dotPv.setAttribute("visibility", "visible");
      dotUv.setAttribute("cx", px.toFixed(1));
      dotUv.setAttribute("cy", y(p.uv).toFixed(1));
      dotUv.setAttribute("visibility", "visible");
      tip.innerHTML = `<b>${p.d}</b>
        <div class="row"><span><i style="background:${cAqua}"></i>浏览量</span><em>${fmt(p.pv)}</em></div>
        <div class="row"><span><i style="background:${cCoral}"></i>访客</span><em>${fmt(p.uv)}</em></div>
        <div class="row"><span>访问次数</span><em>${fmt(p.sessions)}</em></div>`;
      tip.classList.add("show");
      const tw = tip.offsetWidth || 140;
      const th = tip.offsetHeight || 96;
      let left = px + 14;
      if (left + tw > W - 4) left = px - tw - 14;
      if (left < 4) left = 4;
      let top = Math.min(pad.t + 12, H - th - 8);
      if (top < 4) top = 4;
      tip.style.left = left + "px";
      tip.style.top = top + "px";
    };
    const hide = () => {
      line.setAttribute("visibility", "hidden");
      dotPv.setAttribute("visibility", "hidden");
      dotUv.setAttribute("visibility", "hidden");
      tip.classList.remove("show");
    };
    zone.addEventListener("pointermove", (ev) => show(ev.clientX));
    zone.addEventListener("pointerdown", (ev) => show(ev.clientX));
    zone.addEventListener("pointerleave", hide);
  }

  function renderHours(el, hours, data) {
    const W = el.clientWidth;
    const H = el.clientHeight;
    if (!W || !H) return;
    const pad = { l: 36, r: 12, t: 14, b: 26 };
    const iw = W - pad.l - pad.r;
    const ih = H - pad.t - pad.b;
    const total = hours.reduce((a, b) => a + b, 0);
    const maxV = Math.max(1, ...hours);
    const nice = niceMax(maxV, 4);
    const cAqua = cssVar("--aqua") || "#17879B";
    const cCoral = cssVar("--coral") || "#E8704F";
    const cLine = cssVar("--line-2") || "#EDF2F5";
    const cInk3 = cssVar("--ink-3") || "#768B9A";

    let grid = "";
    for (let i = 0; i <= 4; i++) {
      const gy = pad.t + (ih * i) / 4;
      const val = nice * (1 - i / 4);
      grid += `<line x1="${pad.l}" y1="${gy.toFixed(1)}" x2="${W - pad.r}" y2="${gy.toFixed(1)}" stroke="${cLine}" stroke-width="1" ${i < 4 ? 'stroke-dasharray="3 4"' : ""}/>`;
      grid += `<text x="${pad.l - 8}" y="${(gy + 3.5).toFixed(1)}" text-anchor="end" font-size="11" fill="${cInk3}" style="font-variant-numeric:tabular-nums">${axisNum(val)}</text>`;
    }

    const slot = iw / 24;
    const bw = Math.max(4, Math.min(18, slot * 0.58));
    const base = pad.t + ih;
    let bars = "";
    let hits = "";
    let labels = "";
    const peak = hours.indexOf(maxV);
    hours.forEach((v, h) => {
      const cx = pad.l + slot * h + slot / 2;
      const bh = v > 0 ? Math.max(3, (v / nice) * ih) : 0;
      const isPeak = v > 0 && h === peak && v > 0;
      const fill = isPeak ? cCoral : cAqua;
      if (bh > 0) {
        bars += `<rect x="${(cx - bw / 2).toFixed(2)}" y="${(base - bh).toFixed(2)}" width="${bw.toFixed(2)}" height="${bh.toFixed(2)}" rx="${Math.min(3, bw / 2).toFixed(1)}" fill="${fill}" opacity="${isPeak ? "0.95" : "0.88"}"/>`;
      }
      hits += `<rect x="${(pad.l + slot * h).toFixed(2)}" y="${pad.t}" width="${slot.toFixed(2)}" height="${ih}" fill="transparent" data-h="${h}" class="hour-hit"/>`;
      if (h % 3 === 0) labels += `<text x="${cx.toFixed(1)}" y="${H - 6}" text-anchor="middle" font-size="11" fill="${cInk3}" style="font-variant-numeric:tabular-nums">${h}时</text>`;
    });

    el.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="今日时段分布">
        ${grid}${bars}${hits}${labels}
      </svg>
      <div class="chart-tip" id="chartTip"></div>`;

    const svg = el.querySelector("svg");
    const tip = el.querySelector("#chartTip");
    const show = (hit, clientX) => {
      const h = Number(hit.getAttribute("data-h"));
      const v = hours[h] || 0;
      const pct = total > 0 ? Math.round((v / total) * 100) : 0;
      tip.innerHTML = `<b>${pad2(h)}:00 – ${pad2((h + 1) % 24)}:00</b>
        <div class="row"><span><i style="background:${v === maxV && v > 0 ? cCoral : cAqua}"></i>浏览量</span><em>${fmt(v)}</em></div>
        <div class="row"><span>占今日</span><em>${pct}%</em></div>`;
      tip.classList.add("show");
      const rect = svg.getBoundingClientRect();
      const rel = clientX != null ? clientX - rect.left : pad.l + slot * h + slot / 2;
      const tw = tip.offsetWidth || 136;
      const th = tip.offsetHeight || 84;
      let left = rel + 12;
      if (left + tw > W - 4) left = rel - tw - 12;
      if (left < 4) left = 4;
      let top = pad.t + 8;
      if (top + th > H - 6) top = Math.max(4, H - th - 6);
      tip.style.left = left + "px";
      tip.style.top = top + "px";
    };
    $$(".hour-hit", svg).forEach((hit) => {
      hit.addEventListener("pointerenter", (ev) => show(hit, ev.clientX));
      hit.addEventListener("pointermove", (ev) => show(hit, ev.clientX));
      hit.addEventListener("pointerdown", (ev) => show(hit, ev.clientX));
    });
    svg.addEventListener("pointerleave", () => tip.classList.remove("show"));
  }

  function renderDonut(el, devices, totalPv) {
    const order = ["desktop", "mobile", "tablet", "other"];
    const items = [];
    const map = {};
    (devices || []).forEach(([k, v]) => { map[k] = (map[k] || 0) + v; });
    order.forEach((k) => { if (map[k]) items.push([k, map[k]]); });
    Object.keys(map).forEach((k) => { if (!order.includes(k) && map[k]) items.push([k, map[k]]); });
    const sum = items.reduce((a, b) => a + b[1], 0);
    if (!sum) {
      el.innerHTML = `<div class="empty-mini" style="flex:1">暂无设备数据</div>`;
      return;
    }
    const colors = { desktop: cssVar("--aqua") || "#17879B", mobile: cssVar("--coral") || "#E8704F", tablet: cssVar("--sea-2") || "#2C7B9B", other: cssVar("--ink-4") || "#A9B8C2" };
    const R = 58;
    const C = 2 * Math.PI * R;
    let offset = 0;
    let segs = "";
    items.forEach(([k, v]) => {
      const frac = v / sum;
      const len = Math.max(0, frac * C - 2.5);
      segs += `<circle cx="74" cy="74" r="${R}" fill="none" stroke="${colors[k] || colors.other}" stroke-width="16" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-offset * C).toFixed(2)}" stroke-linecap="butt"/>`;
      offset += frac;
    });
    el.innerHTML = `<div class="donut-box">
        <svg viewBox="0 0 148 148" role="img" aria-label="设备分布">
          <circle cx="74" cy="74" r="${R}" fill="none" stroke="${cssVar("--surface-3") || "#EBF1F4"}" stroke-width="16"/>
          ${segs}
        </svg>
        <div class="donut-center"><b>${fmt(totalPv)}</b><span>浏览量</span></div>
      </div>
      <div class="donut-legend">
        ${items.map(([k, v]) => `<div class="dl-row"><i style="background:${colors[k] || colors.other}"></i><span>${DEVICE_NAMES[k] || k}</span><b>${fmt(v)}</b><em>${Math.round((v / sum) * 100)}%</em></div>`).join("")}
      </div>`;
  }

  /* ================= 总览 ================= */

  function overviewSkeleton() {
    return `<div class="skel" style="height:88px;border-radius:18px;margin-top:20px"></div>
      <div class="site-grid">${'<div class="skel" style="height:196px;border-radius:18px"></div>'.repeat(3)}</div>`;
  }

  async function renderOverview() {
    markNav("overview");
    const seq = ++state.viewSeq;
    $("#view").innerHTML = `<div class="page-head">
        <div><h1 class="page-title">总览</h1><p class="page-sub">所有站点的访问概况，每 30 秒自动更新；点开卡片进入单个站点的看板。</p></div>
        <div class="head-actions">
          <button class="btn btn-soft" id="ovRefresh" type="button">${icon("refresh")}刷新</button>
          <button class="btn btn-primary" id="ovNew" type="button">${icon("plus")}新建站点</button>
        </div>
      </div>
      <div id="ovBody">${overviewSkeleton()}</div>`;
    $("#ovNew").addEventListener("click", () => openSiteForm(null));
    const ovRefreshBtn = $("#ovRefresh");
    if (ovRefreshBtn) ovRefreshBtn.addEventListener("click", () => refreshOverview(true));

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
    const results = await Promise.all(showList.map((s) => api(statsUrl(s.id, 7), { token: state.token }).catch(() => null)));
    if (seq !== state.viewSeq) return;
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
      const results = await Promise.all(showList.map((s) => api(statsUrl(s.id, 7, manual), { token: state.token }).catch(() => null)));
      if (seq !== state.viewSeq || state.route.name !== "overview") return;
      paintOverview(showList, results, sites.length);
      if (manual) toast("已刷新");
    } finally {
      if (btn) { btn.disabled = false; btn.classList.remove("is-loading"); }
    }
  }

  function paintOverview(sites, results, totalSites) {
    let todayPv = 0, todayUv = 0, weekPv = 0, okCount = 0;
    results.forEach((res) => {
      if (!res) return;
      okCount += 1;
      const last = res.series[res.series.length - 1] || { pv: 0, uv: 0 };
      todayPv += last.pv;
      todayUv += last.uv;
      weekPv += res.series.reduce((a, b) => a + b.pv, 0);
    });
    const summary = `<div class="ov-summary">
        <svg class="ov-sum-wave" viewBox="0 0 360 120" preserveAspectRatio="none" aria-hidden="true"><path d="M0 70 C60 30 110 30 170 70 S280 110 360 60" fill="none" stroke="#fff" stroke-width="22" stroke-linecap="round"/></svg>
        <div class="ov-sum-item"><small>今日浏览量</small><b>${fmt(todayPv)}</b></div>
        <div class="ov-sum-item"><small>今日访客</small><b>${fmt(todayUv)}</b></div>
        <div class="ov-sum-item"><small>近 7 天浏览量</small><b>${fmt(weekPv)}</b></div>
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
          <div><small>近 7 天</small><b>${res ? fmt(week) : "—"}</b></div>
        </div>
        <div class="site-card-spark">${spark}</div>
      </a>`;
    }).join("");

    const addCard = `<button class="site-card is-add" id="ovAddCard" type="button">
        <i>${icon("plus")}</i><b>新建站点</b><span>接入另一个站点</span>
      </button>`;

    $("#ovBody").innerHTML = `${summary}<div class="site-grid">${cards}${addCard}</div>${totalSites > 12 ? `<p class="muted" style="margin-top:14px;font-size:12.5px">仅展示前 12 个站点，其余请到「站点」页查看。</p>` : ""}`;
    const add = $("#ovAddCard");
    if (add) add.addEventListener("click", () => openSiteForm(null));
  }

  /* ================= 站点管理 ================= */

  function renderSites() {
    markNav("sites");
    renderSitesInner();
  }
  async function renderSitesInner() {
    const seq = ++state.viewSeq;
    $("#view").innerHTML = `<div class="page-head">
        <div><h1 class="page-title">站点</h1><p class="page-sub">每个站点对应一个统计编号与一组允许的域名。删除站点会同时清掉它的历史数据。</p></div>
        <button class="btn btn-primary" id="newSiteBtn" type="button">${icon("plus")}新建站点</button>
      </div>
      <div class="sites-list">${'<div class="skel" style="height:82px;border-radius:16px"></div>'.repeat(2)}</div>`;
    $("#newSiteBtn").addEventListener("click", () => openSiteForm(null));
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

  function openSiteForm(site) {
    const editing = !!site;
    const labelsText = Object.entries(site && site.labels && typeof site.labels === "object" ? site.labels : {}).map(([k, v]) => `${k} = ${v}`).join("\n");
    const retention = site && Number(site.retention) ? Number(site.retention) : 0;
    const retentionOpts = [[0, "永久保留"], [90, "90 天"], [180, "180 天"], [365, "365 天"], [730, "730 天"], [1825, "1825 天（5 年）"]];
    if (retention && !retentionOpts.some(([d]) => d === retention)) retentionOpts.push([retention, retention + " 天"]);
    const corsText = site && Array.isArray(site.cors) ? site.cors.join("\n") : "";
    openModal(editing ? "编辑站点" : "新建站点", `<form class="modal-form" id="siteForm" novalidate autocomplete="off">
        <label class="field"><span class="field-label">站点名称</span>
          <input id="sfName" type="text" maxlength="40" placeholder="例如：一箱工具" value="${esc(site ? site.name : "")}">
        </label>
        <label class="field"><span class="field-label">站点编号</span>
          <input id="sfId" type="text" maxlength="24" placeholder="小写字母、数字或短横线，例如 tools" value="${esc(site ? site.id : "")}" ${editing ? "disabled" : ""} spellcheck="false">
          <span class="field-hint">脚本里的 data-site 用它；创建后不能修改。</span>
        </label>
        <label class="field"><span class="field-label">允许的域名</span>
          <textarea id="sfDomains" placeholder="tools.imotao.com&#10;*.imotao.com" spellcheck="false">${esc((site && site.domains ? site.domains : []).join("\n"))}</textarea>
          <span class="field-hint">每行一个，也可以用逗号分隔；子域名可以写成 *.example.com。只有来自这些域名的上报才会被接收。</span>
        </label>
        <label class="field"><span class="field-label">忽略路径（可选）</span>
          <textarea id="sfExclude" placeholder="/admin&#10;/preview/*" spellcheck="false">${esc((site && site.exclude ? site.exclude : []).join("\n"))}</textarea>
          <span class="field-hint">每行一条，也可以用逗号分隔；<span class="ic">/admin</span> 会忽略 /admin 及其下的页面，支持 <span class="ic">*</span> 通配符。命中的访问不会记入统计。</span>
        </label>
        <label class="field"><span class="field-label">转化目标（可选）</span>
          <input id="sfGoal" type="text" maxlength="40" placeholder="例如：复制代码 或 /signup" value="${esc(site && site.goal ? site.goal : "")}" spellcheck="false">
          <span class="field-hint">填事件名（<span class="ic">guanchao.track</span> 记录的名称）或以 <span class="ic">/</span> 开头的页面路径；看板会显示转化次数与转化率（转化次数 ÷ 访问次数）。</span>
        </label>
        <label class="field"><span class="field-label">页面别名（可选）</span>
          <textarea id="sfLabels" placeholder="/pricing = 价格方案&#10;/download = 下载页" spellcheck="false">${esc(labelsText)}</textarea>
          <span class="field-hint">每行一条，写成 <span class="ic">路径 = 名称</span>；看板的页面排行会用别名代替原始路径。</span>
        </label>
        <label class="field"><span class="field-label">数据保留</span>
          <select id="sfRetention" class="guide-select">${retentionOpts.map(([d, t]) => `<option value="${d}"${d === retention ? " selected" : ""}>${t}</option>`).join("")}</select>
          <span class="field-hint">超过保留期的日聚合、明细与小时缓存会在下次读取看板或保存设置时自动清理；永久保留则不清理。</span>
        </label>
        <label class="field"><span class="field-label">只读 API 跨域来源（可选）</span>
          <textarea id="sfCors" placeholder="https://app.example.com&#10;http://localhost:3000" spellcheck="false">${esc(corsText)}</textarea>
          <span class="field-hint">每行一个来源（scheme + host，最多 10 条），只有白名单里的 Origin 才会收到跨域响应头；填 <span class="ic">*</span> 允许所有来源，请谨慎使用。</span>
        </label>
        <label class="check"><input type="checkbox" id="sfPublic" ${site && site.public ? "checked" : ""}>
          <span><b>公开看板</b><small>开启后无需登录，任何人知道站点编号就能查看这个站点的看板。</small></span>
        </label>
        <p class="form-error" id="sfError" hidden></p>
        <div class="modal-actions">
          <button type="button" class="btn btn-soft" data-close="1">取消</button>
          <button type="submit" class="btn btn-primary" id="sfSubmit">${editing ? "保存修改" : "创建站点"}</button>
        </div>
      </form>`);

    const form = $("#siteForm");
    const errEl = $("#sfError");
    const fail = (msg) => { errEl.textContent = msg; errEl.hidden = false; };
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      errEl.hidden = true;
      const name = $("#sfName").value.trim();
      const id = editing ? site.id : $("#sfId").value.trim().toLowerCase();
      const domains = $("#sfDomains").value.trim();
      const exclude = $("#sfExclude").value.trim();
      const goal = $("#sfGoal").value.trim();
      const labels = $("#sfLabels").value.trim();
      const retentionVal = Number($("#sfRetention").value) || 0;
      const cors = $("#sfCors").value.trim();
      const isPublic = $("#sfPublic").checked;
      if (!name) return fail("请填写站点名称。");
      if (!editing && !/^[a-z0-9][a-z0-9-]{0,22}[a-z0-9]$/.test(id)) return fail("站点编号需为 2–24 位小写字母、数字或短横线，且首尾不能是短横线。");
      if (!domains) return fail("至少填写一个允许的域名。");
      const btn = $("#sfSubmit");
      const label = btn.textContent;
      btn.disabled = true;
      btn.textContent = "保存中…";
      try {
        const body = { action: editing ? "sites.update" : "sites.create", id, name, domains, public: isPublic, exclude, goal, labels, retention: retentionVal, cors };
        await api("/api/admin", { method: "POST", token: state.token, body });
        state.sites = null;
        closeModal();
        toast(editing ? "站点已保存" : "站点已创建");
        await onRoute();
      } catch (err) {
        btn.disabled = false;
        btn.textContent = label;
        fail(err.message || "保存失败，请稍后再试。");
      }
    });
  }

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
    const validShare = (shares || []).find((sh) => !sh.expired);
    const badgeToken = site.public ? "" : validShare ? "&share=" + encodeURIComponent(validShare.token) : "";
    const badgeUrl = `${location.origin}/api/badge?site=${encodeURIComponent(site.id)}&days=7&metric=uv${badgeToken}`;
    const badgeHref = `${location.origin}${location.pathname}#/site/${encodeURIComponent(site.id)}?days=7${badgeToken}`;
    const badgeSnip = `<a href="${badgeHref}" target="_blank" rel="noopener"><img src="${badgeUrl}" alt="观潮访客" height="20"></a>`;
    const badgeHtml = site.public || validShare
      ? `<div class="badge-box"><h4>公开数据徽标</h4>
          <div class="badge-preview"><span>预览</span><img src="${esc(badgeUrl)}" alt="观潮访客" height="20" loading="lazy"></div>
          <div class="code-block"><pre>${esc(badgeSnip)}</pre><button class="code-copy" type="button" data-copy="${esc(badgeSnip)}" title="复制代码" aria-label="复制代码">${icon("copy")}</button></div>
          <p class="modal-note" style="font-size:12.5px">放到网站页脚即可显示近 7 天访客数（每分钟更新）。${site.public ? "" : "链接已带最近一条有效分享令牌，撤销或过期后徽标随之失效。"}</p>
        </div>`
      : `<div class="badge-box"><h4>公开数据徽标</h4><p class="modal-note" style="font-size:12.5px">生成一条有效的分享链接后，这里会给出可嵌入网站的访客数徽标。</p></div>`;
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
  }

  async function loadShares(siteId) {
    const res = await api("/api/admin", { method: "POST", token: state.token, body: { action: "shares.list", site: siteId } });
    return { shareList: Array.isArray(res.shares) ? res.shares : [] };
  }

  async function openShareModal(site) {
    openModal("分享与只读 API", `<div id="shareBox"><div class="empty-mini">读取分享链接中…</div></div>`);
    try {
      const data = await loadShares(site.id);
      renderShareBox(site, data.shareList);
    } catch (err) {
      const box = $("#shareBox");
      if (box) box.innerHTML = `<p class="form-error">${esc(err.message || "读取分享链接失败，请稍后再试。")}</p>`;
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
    const saveFunnel = async (list, okMsg) => {
      const res = await api("/api/admin", { method: "POST", token: state.token, body: { action: "sites.update", id: site.id, funnel: list } });
      state.sites = null;
      if (res && res.site) site.funnel = Array.isArray(res.site.funnel) ? res.site.funnel : [];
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
          await saveFunnel(vals, "漏斗已保存");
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
          await saveFunnel([], "漏斗已清除");
        } catch (err) {
          clearBtn.disabled = false;
          fail(err.message || "清除失败，请稍后再试。");
        }
      });
    }
  }

  /* ================= 周报与健康提醒 ================= */

  function plainDur(sec) {
    const n = Math.max(0, Math.round(Number(sec) || 0));
    if (n < 60) return n + " 秒";
    const m = Math.floor(n / 60);
    const r = n % 60;
    if (m < 60) return m + " 分" + (r ? " " + r + " 秒" : "");
    const h = Math.floor(m / 60);
    const mm = m % 60;
    return h + " 小时" + (mm ? " " + mm + " 分" : "");
  }

  function pctText(cur, prev) {
    if (!prev) return cur ? "上期无数据" : "";
    const diff = ((cur - prev) / prev) * 100;
    if (Math.abs(diff) < 0.05) return "与上期持平";
    return `较上期 ${diff > 0 ? "+" : ""}${diff.toFixed(1)}%`;
  }

  function shareUsedText(ts) {
    if (!ts) return "尚未使用";
    const d = new Date(ts);
    return `最近使用 ${d.getMonth() + 1}-${d.getDate()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function computeHealthAlerts(data) {
    const out = [];
    if (typeof isDemoRole === "function" && isDemoRole()) return out;
    const days = Number(data && data.days) || 0;
    const series = Array.isArray(data && data.series) ? data.series : [];
    const r = (data && data.range) || {};
    const prev = (data && data.prev) || {};
    if (days >= 2 && series.length >= 2) {
      const y = series[series.length - 2];
      const prior = series.slice(0, -2).slice(-7).map((x) => Number(x.pv) || 0);
      const avg = prior.length ? prior.reduce((a, b) => a + b, 0) / prior.length : 0;
      const yPv = Number(y.pv) || 0;
      if (avg >= 3 && yPv === 0) {
        out.push({ level: "bad", text: `昨日（${y.d}）没有访问记录，采集可能中断` });
      } else if (avg >= 10 && yPv >= avg * 3) {
        out.push({ level: "warn", text: `昨日浏览量 ${fmt(yPv)}，约为前 ${prior.length} 日均值的 ${(yPv / avg).toFixed(1)} 倍，流量明显上升` });
      } else if (avg >= 10 && yPv <= avg * 0.3) {
        out.push({ level: "bad", text: `昨日浏览量 ${fmt(yPv)}，较前 ${prior.length} 日均值下降 ${Math.round((1 - yPv / avg) * 100)}%` });
      }
    } else if (days === 1) {
      const hour = new Date().getHours();
      if ((r.pv || 0) === 0 && (prev.pv || 0) > 0 && hour >= 10) {
        out.push({ level: "warn", text: `今日还没有访问记录（昨日 ${fmt(prev.pv)} 次浏览），采集可能中断` });
      }
    }
    if (r.goal && days === 1 && (prev.sessions || 0) >= 20) {
      const prevRate = ((r.goal.prevConversions || 0) / prev.sessions) * 100;
      const curRate = r.goal.rate || 0;
      if (prevRate >= 10 && curRate <= prevRate * 0.4) {
        out.push({ level: "warn", text: `目标「${r.goal.name}」转化率 ${curRate.toFixed(1)}%，低于昨日 ${prevRate.toFixed(1)}%` });
      }
    }
    return out.slice(0, 3);
  }

  function buildWeeklyReport(site, data) {
    const s = data.site || site || {};
    const r = data.range || {};
    const prev = data.prev || {};
    const labels = s.labels && typeof s.labels === "object" ? s.labels : {};
    const titles = r.titles && typeof r.titles === "object" ? r.titles : {};
    const series = data.series || [];
    const period = series.length ? `${series[0].d} ~ ${series[series.length - 1].d}` : (data.today || "");
    const labelOf = (k) => pageDisplayName(labels, titles, k);
    const bounce = r.sessions ? (r.bounces / r.sessions) * 100 : 0;
    const prevBounce = prev.sessions ? (prev.bounces / prev.sessions) * 100 : 0;
    const avgDur = r.sessions ? r.dur / r.sessions : 0;
    const prevDur = prev.sessions ? (prev.dur || 0) / prev.sessions : 0;
    const depth = r.sessions ? r.pv / r.sessions : 0;
    const metrics = [
      ["浏览量", fmt(r.pv || 0), pctText(r.pv || 0, prev.pv || 0)],
      ["访客", fmt(r.uv || 0), pctText(r.uv || 0, prev.uv || 0)],
      ["访问次数", fmt(r.sessions || 0), pctText(r.sessions || 0, prev.sessions || 0)],
      ["跳出率", bounce.toFixed(1) + "%", prev.sessions ? pctText(bounce, prevBounce) : ""],
      ["平均停留", plainDur(avgDur), prev.sessions && prevDur > 0 ? pctText(avgDur, prevDur) : ""],
      ["访客结构", `新 ${fmt(r.newUv || 0)} / 回访 ${fmt(r.returningUv || 0)}`, `访问深度 ${depth.toFixed(1)} 页/次`],
    ];
    if (r.goal) {
      metrics.push(["目标转化 · " + r.goal.name, fmt(r.goal.conversions || 0) + " 次", `转化率 ${(r.goal.rate || 0).toFixed(1)}%${r.goal.prevConversions ? ` · 上期 ${fmt(r.goal.prevConversions)} 次` : ""}`]);
    }
    if (r.funnel) {
      metrics.push(["转化漏斗", `完成 ${fmt(r.funnel.completed || 0)} 次`, `整体转化率 ${(r.funnel.rate || 0).toFixed(1)}%${r.funnel.prevCompleted ? ` · 上期 ${fmt(r.funnel.prevCompleted)} 次` : ""}`]);
    }
    const top = (title, arr, nameFn) => {
      const list = (arr || []).slice(0, 5);
      if (!list.length) return { html: "", lines: [] };
      const rows = list.map(([k, v], i) => `<div class="weekly-row"><span>${i + 1}. ${esc(nameFn ? nameFn(k) : k)}</span><b>${fmt(v)}</b></div>`).join("");
      const lines = list.map(([k, v], i) => `  ${i + 1}. ${nameFn ? nameFn(k) : k}  ${v}`);
      return { html: `<div class="weekly-block"><h4>${title}</h4>${rows}</div>`, lines: [title + "：", ...lines] };
    };
    const blocks = [
      top("热门页面", r.pages, labelOf),
      top("来源", r.refs, prettySource),
      top("推广渠道", r.campaigns),
      top("自定义事件", r.events),
    ].filter((b) => b.html);

    const lines = [`${s.name || s.id || ""} · 近 7 天周报（${period}）`, ""];
    for (const [k, v, sub] of metrics) lines.push(`${k}：${v}${sub ? `（${sub}）` : ""}`);
    for (const b of blocks) lines.push("", ...b.lines);
    const text = lines.join("\n");
    const html = `<div class="weekly">
      <p class="weekly-sub">${esc(s.name || s.id || "")} · 统计区间 ${esc(period)}（对比前 7 天）</p>
      <div class="weekly-metrics">${metrics.map(([k, v, sub]) => `<div class="weekly-metric"><small>${esc(k)}</small><b>${esc(v)}</b><span title="${esc(sub || "")}">${esc(sub || "")}</span></div>`).join("")}</div>
      ${blocks.length ? `<div class="weekly-grid">${blocks.map((b) => b.html).join("")}</div>` : ""}
      <div class="modal-actions weekly-actions">
        <button class="btn btn-soft" type="button" data-close="1">关闭</button>
        <button class="btn btn-primary" type="button" data-copy="${esc(text)}">复制周报文字</button>
      </div>
    </div>`;
    return { html, text };
  }

  async function openWeeklyReport(site) {
    openModal(`${site.name || site.id} · 近 7 天周报`, `<div id="weeklyBox"><div class="empty-mini">生成周报中…</div></div>`);
    try {
      const demo = typeof isDemoRole === "function" && isDemoRole();
      const shareArg = state.siteReadOnly && !state.token ? state.shareToken : "";
      const opts = state.token && (!state.siteReadOnly || demo) ? { token: state.token } : {};
      const data = await api(statsUrl(site.id, 7, true, shareArg), opts);
      const box = $("#weeklyBox");
      if (box) box.innerHTML = buildWeeklyReport(site, data).html;
    } catch (err) {
      const box = $("#weeklyBox");
      if (box) box.innerHTML = `<p class="form-error">${esc(err.message || "周报生成失败，请稍后再试。")}</p>`;
    }
  }

  /* ================= 接入指南 ================= */

  function renderGuide() {
    markNav("guide");
    const sites = state.token ? (state.sites || []) : [];
    const defaultId = sites.length ? sites[0].id : "你的站点编号";
    const snip = (id) => `<script defer src="${BASE}/t.js" data-site="${id}"><\/script>`;
    const eventSnip = `<button onclick="guanchao.track('复制代码')">复制代码</button>`;
    const selector = sites.length > 1
      ? `<label class="guide-pick"><span>站点</span><select id="guideSite" class="guide-select">${sites.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}（${esc(s.id)}）</option>`).join("")}</select></label>`
      : "";

    $("#view").innerHTML = `<div class="page-head">
        <div><h1 class="page-title">接入指南</h1><p class="page-sub">四步把观潮接到你的站点上，全程不用改后端。</p></div>
      </div>
      <div class="guide-wrap">
        <div class="guide-steps">
          <div class="card guide-step">
            <div class="step-head"><span class="step-no">1</span><h3>新建站点，拿到站点编号</h3></div>
            <p>到「站点」页新建站点，填写站点名称和允许的域名（例如 <span class="ic">tools.imotao.com</span>）。每个站点有一个短编号（例如 <span class="ic">tools</span>），统计脚本靠它区分数据；不想统计的页面（如 <span class="ic">/admin</span>）可以填进「忽略路径」。</p>
          </div>
          <div class="card guide-step">
            <div class="step-head"><span class="step-no">2</span><h3>把统计脚本放进网页</h3>${selector}</div>
            <p>把下面这段代码放到网页的 <span class="ic">&lt;/head&gt;</span> 前或 <span class="ic">&lt;/body&gt;</span> 前。<span class="ic">defer</span> 会让它异步加载，不阻塞首屏。</p>
            <div class="code-block">
              <pre id="guideSnip">${esc(snip(defaultId))}</pre>
              <button class="code-copy" type="button" data-copy="${esc(snip(defaultId))}" title="复制代码" aria-label="复制代码">${icon("copy")}</button>
            </div>
            <p class="muted" style="font-size:12.5px">脚本约 5.1 KB（terser 压缩后，gzip 传输约 2.3 KB），只统计 http / https 页面；本地 localhost、file:// 打开不会上报。</p>
          </div>
          <div class="card guide-step">
            <div class="step-head"><span class="step-no">3</span><h3>记录自定义事件（可选）</h3></div>
            <p>外链点击与常见文件下载（pdf、zip、docx 等）会由脚本自动记为事件，例如 <span class="ic">外链 · github.com</span>、<span class="ic">下载 · report.pdf</span>，不需要额外代码；给 script 标签加 <span class="ic">data-clicks="off"</span> 可关闭，给单个链接加 <span class="ic">data-no-track</span> 可跳过。</p>
            <p>想统计「复制代码」按钮被点了多少次，调用 <span class="ic">guanchao.track("事件名")</span> 即可，事件名 40 字以内；还可以传第二个参数附上最多 5 个属性，例如 <span class="ic">guanchao.track(&quot;复制代码&quot;, { lang: &quot;zh&quot; })</span>：</p>
            <div class="code-block">
              <pre>${esc(eventSnip)}</pre>
              <button class="code-copy" type="button" data-copy="${esc(eventSnip)}" title="复制代码" aria-label="复制代码">${icon("copy")}</button>
            </div>
            <p class="muted" style="font-size:12.5px">单页应用里路由切换会自动补发浏览量，无需额外代码。</p>
          </div>
          <div class="card guide-step">
            <div class="step-head"><span class="step-no">4</span><h3>打开看板确认</h3></div>
            <p>进入该站点的看板，切到「今日」，能看到浏览量、最近 5 分钟动态就说明接好了。第一次访问通常一两秒内出现，若刚建好站点请等半分钟再试。</p>
          </div>
        </div>
        <aside class="guide-side">
          <div class="card">
            <h4>${icon("check")}采集了什么</h4>
            <ul>
              <li>${icon("check")}<span>页面路径（自动去掉 utm 等跟踪参数）与页面标题（最多 80 字，用于页面排行显示）</span></li>
              <li>${icon("check")}<span>来源域名（站外引荐，站内跳转不算）</span></li>
              <li>${icon("check")}<span>推广渠道（链接里的 utm_source / utm_medium / utm_campaign）</span></li>
              <li>${icon("check")}<span>设备类型、浏览器、操作系统（按浏览器标识判断）</span></li>
              <li>${icon("check")}<span>访问时间（以服务器时间为准）</span></li>
              <li>${icon("check")}<span>国家或地区（平台提供时）</span></li>
              <li>${icon("check")}<span>自定义事件名与事件属性（含自动记录的外链点击、文件下载）</span></li>
              <li>${icon("check")}<span>页面滚动深度、可见阅读时长与加载性能（首屏 LCP、TTFB、布局偏移 CLS，仅用于分布统计）</span></li>
            </ul>
          </div>
          <div class="card">
            <h4>${icon("shield")}不采集什么</h4>
            <ul>
              <li class="off">${icon("shield")}<span>不用 Cookie，不写浏览器本地存储</span></li>
              <li class="off">${icon("shield")}<span>不保存访客原始 IP（按月加盐哈希后只用于去重）</span></li>
              <li class="off">${icon("shield")}<span>不记录鼠标轨迹、不录屏、不跨站追踪</span></li>
              <li class="off">${icon("shield")}<span>访客开启「请勿追踪」时不上报</span></li>
            </ul>
          </div>
          <div class="card">
            <h4>${icon("wave")}小提示</h4>
            <ul>
              <li>${icon("check")}<span>站点页的复制按钮能直接拿到接入代码</span></li>
              <li>${icon("check")}<span>打开「公开看板」后可以把看板地址分享给别人</span></li>
              <li>${icon("check")}<span>数据按自然日切分，历史明细会自动汇总成日统计</span></li>
              <li>${icon("check")}<span>站点设置里可以填转化目标、页面别名与忽略路径；看板上可以设置转化漏斗</span></li>
              <li>${icon("check")}<span>看板还提供浏览路径、活跃时段热力图、内容阅读、加载性能与每周留存</span></li>
              <li>${icon("check")}<span>私有看板可在右上角生成分享链接或只读 API 令牌，支持过期与撤销</span></li>
            </ul>
          </div>
        </aside>
      </div>`;

    const sel = $("#guideSite");
    if (sel) {
      sel.addEventListener("change", () => {
        const id = sel.value;
        const pre = $("#guideSnip");
        const btn = $(".guide-step .code-copy");
        pre.textContent = `<script defer src="${BASE}/t.js" data-site="${id}"><\/script>`;
        btn.setAttribute("data-copy", `<script defer src="${BASE}/t.js" data-site="${id}"><\/script>`);
      });
    }
  }

  /* ================= 设置 ================= */

  function renderSettings() {
    markNav("settings");
    const user = state.user || "管理员";
    $("#view").innerHTML = `<div class="page-head">
        <div><h1 class="page-title">设置</h1><p class="page-sub">管理登录账号与密码。</p></div>
      </div>
      <div class="guide-wrap">
        <div class="guide-steps">
          <div class="card guide-step">
            <div class="step-head"><span class="step-no">1</span><h3>登录账号</h3></div>
            <p>当前账号：<span class="ic">${esc(user)}</span></p>
            <p class="muted" style="font-size:12.5px">登录有效期为 7 天；修改密码后，其他设备上的登录状态会立即失效。</p>
          </div>
          <div class="card guide-step">
            <div class="step-head"><span class="step-no">2</span><h3>修改密码</h3></div>
            <form id="pwdForm" class="settings-form" novalidate>
              <label class="field" for="pwdOld"><span class="field-label">当前密码</span><input id="pwdOld" type="password" autocomplete="current-password" placeholder="请输入当前密码"></label>
              <label class="field" for="pwdNew"><span class="field-label">新密码</span><input id="pwdNew" type="password" autocomplete="new-password" placeholder="至少 6 位"></label>
              <label class="field" for="pwdNew2"><span class="field-label">确认新密码</span><input id="pwdNew2" type="password" autocomplete="new-password" placeholder="再输入一次新密码"></label>
              <label class="field" for="pwdCaptcha"><span class="field-label">验证码</span>
                <div class="captcha-row"><input id="pwdCaptcha" type="text" inputmode="numeric" maxlength="4" placeholder="输入右侧 4 位数字" autocomplete="off" spellcheck="false"><button type="button" class="captcha-img" id="pwdCaptchaImg" title="看不清？点击换一张" aria-label="图形验证码"></button></div>
              </label>
              <p id="pwdError" class="form-error" role="alert" hidden></p>
              <div class="settings-actions"><button type="submit" class="btn btn-primary" id="pwdBtn">保存新密码</button></div>
            </form>
          </div>
        </div>
        <aside class="guide-side">
          <div class="card">
            <h4>${icon("shield")}安全提示</h4>
            <ul>
              <li>${icon("check")}<span>密码只保存为加盐哈希，任何页面和接口都读不回原文</span></li>
              <li>${icon("check")}<span>登录状态 7 天有效，修改密码后其他设备立即失效</span></li>
              <li>${icon("check")}<span>忘记密码：在 Makers 控制台删除 Blob 中的 meta/auth.json 后重新设置</span></li>
            </ul>
          </div>
          <div class="card">
            <h4>${icon("logout")}退出登录</h4>
            <ul><li>${icon("check")}<span>在公共设备上用完建议退出，并考虑修改密码</span></li></ul>
            <button class="btn btn-soft btn-block" id="settingsLogout" type="button" style="margin-top:12px">退出登录</button>
          </div>
        </aside>
      </div>`;

    let pwdCaptchaId = "";
    const capBtn = $("#pwdCaptchaImg");
    const loadPwdCaptcha = async () => {
      if (!capBtn) return;
      capBtn.innerHTML = `<span class="captcha-loading">加载中</span>`;
      try {
        const res = await fetch("/api/captcha", { cache: "no-store" });
        const data = await res.json();
        if (!data || !data.ok || !data.svg) throw new Error("bad");
        pwdCaptchaId = data.id;
        capBtn.innerHTML = data.svg;
      } catch (err) {
        pwdCaptchaId = "";
        capBtn.innerHTML = `<span class="captcha-loading">点击重试</span>`;
      }
    };
    if (capBtn) capBtn.addEventListener("click", loadPwdCaptcha);
    loadPwdCaptcha();

    const form = $("#pwdForm");
    const pwdErr = $("#pwdError");
    const pwdFail = (msg, sel) => { if (pwdErr) { pwdErr.textContent = msg; pwdErr.hidden = false; } if (sel) { const el = $(sel); if (el) el.focus(); } };
    if (form) {
      form.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        if (pwdErr) pwdErr.hidden = true;
        const oldPwd = $("#pwdOld").value;
        const newPwd = $("#pwdNew").value;
        const newPwd2 = $("#pwdNew2").value;
        const cap = $("#pwdCaptcha").value.trim();
        if (!oldPwd) { pwdFail("请输入当前密码。", "#pwdOld"); return; }
        if (newPwd.length < 6) { pwdFail("新密码至少 6 位。", "#pwdNew"); return; }
        if (newPwd !== newPwd2) { pwdFail("两次输入的新密码不一致。", "#pwdNew2"); return; }
        if (!/^\d{4}$/.test(cap)) { pwdFail("请输入验证码图片上的 4 位数字。", "#pwdCaptcha"); return; }
        if (!pwdCaptchaId) { pwdFail("验证码还没加载出来，点一下验证码图片重试。"); return; }
        const btn = $("#pwdBtn");
        if (btn) { btn.disabled = true; btn.textContent = "正在保存…"; }
        try {
          const res = await api("/api/auth", { method: "POST", token: state.token, body: { action: "change-password", oldPassword: oldPwd, newPassword: newPwd, captchaId: pwdCaptchaId, captchaAnswer: cap } });
          saveSession(res.token, res.username || state.user);
          toast("密码已修改，其他设备需重新登录");
          renderSettings();
        } catch (ex) {
          if (btn) { btn.disabled = false; btn.textContent = "保存新密码"; }
          if (ex.status === 401) { clearToken(); showLogin("登录已过期，请重新登录。"); return; }
          pwdFail(ex.message || "保存失败，请稍后再试。");
          const ci = $("#pwdCaptcha");
          if (ci) ci.value = "";
          loadPwdCaptcha();
        }
      });
    }
    const out = $("#settingsLogout");
    if (out) out.addEventListener("click", onLogout);
  }

  /* ================= 导出 CSV ================= */

  function csvCell(v) {
    const s = v == null ? "" : String(v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function exportSiteCsv(data) {
    if (!data) return;
    const s = data.site || {};
    const r = data.range || {};
    const rows = [];
    rows.push(["观潮流量报表"]);
    rows.push(["站点", s.name || s.id || "", "站点编号", s.id || "", "统计周期", data.days === 1 ? "今日" : "近 " + data.days + " 天", "导出时间", new Date().toLocaleString("zh-CN", { hour12: false })]);
    if (r.goal) rows.push(["转化目标", r.goal.name, "转化次数", r.goal.conversions, "转化率", (r.goal.rate || 0).toFixed(1) + "%"]);
    rows.push([]);
    rows.push(["日期", "浏览量", "访客数", "访问次数"]);
    for (const d of data.series || []) rows.push([d.d, d.pv, d.uv, d.sessions]);
    rows.push([]);
    const block = (title, key, nameFn) => {
      const list = r[key] || [];
      if (!list.length) return;
      rows.push([title, "浏览量"]);
      for (const [k, v] of list) rows.push([nameFn ? nameFn(k) : k, v]);
      rows.push([]);
    };
    const labelOf = (k) => {
      const alias = s.labels && s.labels[k];
      const title = r.titles && r.titles[k];
      if (alias) return alias + "（" + k + "）";
      if (title && title !== k) return title + "（" + k + "）";
      return k;
    };
    block("热门页面", "pages", labelOf);
    block("入口页面", "entries", labelOf);
    block("退出页面", "exits", labelOf);
    block("来源", "refs", prettySource);
    block("推广渠道", "campaigns");
    block("设备", "devices", (k) => DEVICE_NAMES[k] || k);
    block("浏览器", "browsers", (k) => BROWSER_NAMES[k] || k);
    block("操作系统", "os", (k) => OS_NAMES[k] || k);
    block("地区", "countries", countryName);
    block("自定义事件", "events");
    block("事件属性", "props");
    if (r.funnel && Array.isArray(r.funnel.steps)) {
      rows.push(["转化漏斗", "到达次数", "到达率", "较上一步流失"]);
      r.funnel.steps.forEach((st, i) => rows.push([`${i + 1}. ` + labelOf(st.step), st.count, (st.rate || 0).toFixed(1) + "%", i > 0 ? (st.drop || 0).toFixed(1) + "%" : ""]));
      rows.push(["完整完成", r.funnel.completed || 0, "整体转化率 " + (r.funnel.rate || 0).toFixed(1) + "%"]);
      rows.push([]);
    }
    if (Array.isArray(r.journeys) && r.journeys.length) {
      rows.push(["常见路径", "访问次数"]);
      for (const [seq, n] of r.journeys) rows.push([(seq || []).map(labelOf).join(" → "), n]);
      rows.push([]);
    }
    const distCsv = (title, names, vals) => {
      if (!Array.isArray(vals) || !vals.some((v) => Number(v) > 0)) return;
      rows.push([title, "访问次数"]);
      names.forEach((label, i) => rows.push([label, vals[i] || 0]));
      rows.push([]);
    };
    distCsv("停留时长分布", ["10 秒内", "10–30 秒", "30–60 秒", "1–3 分钟", "3 分钟以上"], r.durHist);
    distCsv("访问深度分布", ["1 页", "2 页", "3–5 页", "6–10 页", "11 页以上"], r.depthHist);
    if (r.read) {
      rows.push(["内容阅读", "平均读完", (r.read.avgDepth || 0) + "%", "平均阅读（秒）", r.read.avgSec || 0, "样本", r.read.n || 0]);
      distCsv("滚动深度分布", ["25% 以下", "25–50%", "50–75%", "75–99%", "读完 100%"], r.read.sdHist);
      distCsv("阅读时长分布", ["10 秒内", "10–30 秒", "30–60 秒", "1–3 分钟", "3 分钟以上"], r.read.edHist);
    }
    if (r.perf) {
      rows.push(["加载性能", "首屏 LCP（毫秒）", r.perf.lcp || 0, "首字节 TTFB（毫秒）", r.perf.ttfb || 0, "CLS", r.perf.cls || 0, "完整加载（毫秒）", r.perf.load || 0, "样本", r.perf.n || 0]);
      distCsv("首屏 LCP 分布", ["1.5 秒内", "1.5–2.5 秒", "2.5–4 秒", "4–6 秒", "6 秒以上"], r.perf.lcpHist);
    }
    if (Array.isArray(r.flows) && r.flows.length) {
      rows.push(["页面流向", "次数"]);
      for (const [from, to, n] of r.flows) rows.push([labelOf(from) + " → " + labelOf(to), n]);
      rows.push([]);
    }
    if (r.retention && Array.isArray(r.retention.rows) && r.retention.rows.length) {
      const wks = r.retention.weeks || 8;
      rows.push(["回访留存", "队列开始", "队列结束", "人数", ...Array.from({ length: wks }, (_, j) => "第 " + j + " 周")]);
      for (const row of r.retention.rows) {
        rows.push(["", row.start, row.end, row.size, ...Array.from({ length: wks }, (_, j) => (j < row.rates.length ? (row.rates[j] || 0).toFixed(1) + "%" : ""))]);
      }
      rows.push([]);
    }
    const csv = "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
    try {
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `guanchao-${s.id || "site"}-${data.days || 0}d-${data.today || ""}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 3000);
      toast("CSV 已开始下载");
    } catch (err) {
      toast("导出失败，请更换浏览器再试");
    }
  }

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
    applyTheme(currentTheme());
    bindGlobal();
    if (!location.hash) {
      try { history.replaceState(null, "", "#/"); } catch (err) { location.hash = "#/"; }
    }
    onRoute();
  }

  boot();
})();
