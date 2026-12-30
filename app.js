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
    ovDays: 7,
    ovSort: "pv",
    ovQuery: "",
    ovData: null,
    embed: false,
    siteFrom: "",
    siteTo: "",
    siteCmpFrom: "",
    siteCmpTo: "",
    cmpOn: localStorage.getItem("gc_cmp") === "1",
    moreOpen: localStorage.getItem("gc_more") === "1",
    trendMetric: localStorage.getItem("gc_metric") || "pvuv",
    totpRequired: false,
    totpSetup: null,
    totpLeft: 0,
    totpRecovery: null,
    siteId: "",
    siteReadOnly: false,
    shareToken: "",
    lastStats: null,
    timer: null,
    installTimer: null,
    installStartedAt: 0,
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
  /** YYYY-MM-DD 加减天数（按 UTC 计算，只用于日期选择器） */
  function shiftDayStr(dateStr, delta) {
    const [y, m, d] = String(dateStr).split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
  }
  /** 对比基准的称呼：指定了自定义对比区间时叫「对比区间」，否则叫「上期」 */
  function cmpWordOf(data) {
    return data && data.cmp ? "对比区间" : "上期";
  }
  function icon(name, cls) { return `<svg${cls ? ` class="${cls}"` : ""} aria-hidden="true" focusable="false"><use href="#i-${name}"/></svg>`; }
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
    ["gemini.google.com", "Gemini"],
    ["bard.google.com", "Gemini"],
    ["aistudio.google.com", "Google AI Studio"],
    ["chatgpt.com", "ChatGPT"],
    ["chat.openai.com", "ChatGPT"],
    ["openai.com", "ChatGPT"],
    ["perplexity.ai", "Perplexity"],
    ["pplx.ai", "Perplexity"],
    ["claude.ai", "Claude"],
    ["claude.com", "Claude"],
    ["copilot.microsoft.com", "Copilot"],
    ["copilot.cloud.microsoft", "Copilot"],
    ["doubao.com", "豆包"],
    ["kimi.com", "Kimi"],
    ["kimi.moonshot.cn", "Kimi"],
    ["moonshot.cn", "Kimi"],
    ["deepseek.com", "DeepSeek"],
    ["yuanbao.tencent.com", "腾讯元宝"],
    ["metaso.cn", "秘塔 AI 搜索"],
    ["tongyi.aliyun.com", "通义"],
    ["tongyi.com", "通义"],
    ["yiyan.baidu.com", "文心一言"],
    ["chatglm.cn", "智谱清言"],
    ["z.ai", "智谱清言"],
    ["chat.z.ai", "智谱清言"],
    ["xinghuo.xfyun.cn", "讯飞星火"],
    ["poe.com", "Poe"],
    ["grok.com", "Grok"],
    ["x.ai", "Grok"],
    ["chat.mistral.ai", "Le Chat"],
    ["mistral.ai", "Le Chat"],
    ["meta.ai", "Meta AI"],
    ["manus.im", "Manus"],
    ["coze.cn", "扣子"],
    ["coze.com", "Coze"],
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
  const SCREEN_NAMES = { xs: "小屏手机 <480", sm: "手机 480–767", md: "平板 768–1023", lg: "笔记本 1024–1439", xl: "桌面 1440–1919", xxl: "大屏 ≥1920" };
  const LANG_NAMES = {
    zh: "中文", "zh-cn": "简体中文", "zh-sg": "简体中文（新加坡）", "zh-tw": "繁體中文", "zh-hk": "繁體中文（香港）", "zh-mo": "繁體中文（澳门）",
    en: "英语", "en-us": "英语（美国）", "en-gb": "英语（英国）", "en-au": "英语（澳大利亚）", "en-ca": "英语（加拿大）",
    ja: "日语", "ja-jp": "日语", ko: "韩语", "ko-kr": "韩语", fr: "法语", "fr-fr": "法语", de: "德语", "de-de": "德语",
    es: "西班牙语", "es-es": "西班牙语", ru: "俄语", "ru-ru": "俄语", pt: "葡萄牙语", "pt-br": "葡萄牙语（巴西）", it: "意大利语",
    ar: "阿拉伯语", th: "泰语", "th-th": "泰语", vi: "越南语", "vi-vn": "越南语", id: "印尼语", "id-id": "印尼语", ms: "马来语",
    tr: "土耳其语", nl: "荷兰语", pl: "波兰语", hi: "印地语", sv: "瑞典语", uk: "乌克兰语", fa: "波斯语", he: "希伯来语",
  };
  function langName(code) {
    const c = String(code || "").toLowerCase();
    if (LANG_NAMES[c]) return LANG_NAMES[c];
    const base = c.split("-")[0];
    if (LANG_NAMES[base]) {
      const region = c.split("-")[1];
      return LANG_NAMES[base] + (region ? "（" + region.toUpperCase() + "）" : "");
    }
    return c || "未知";
  }
  const CHANNEL_NAMES = { direct: "直接访问", search: "搜索引擎", social: "社交媒体", paid: "付费推广", email: "邮件营销", ai: "AI 助手", referral: "外部链接" };
  function channelName(code) { return CHANNEL_NAMES[code] || code || "其他"; }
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

  /** canonical / og:url / og:image 按当前部署的 origin 生成，避免 Docker / 自托管实例指向作者的线上站 */
  function applyRuntimeMeta() {
    try {
      const origin = location.origin;
      const pageUrl = origin + location.pathname;
      let canonical = document.head.querySelector('link[rel="canonical"]');
      if (!canonical) {
        canonical = document.createElement("link");
        canonical.rel = "canonical";
        document.head.appendChild(canonical);
      }
      canonical.href = pageUrl;
      const setMeta = (property, content) => {
        let el = document.head.querySelector(`meta[property="${property}"]`);
        if (!el) {
          el = document.createElement("meta");
          el.setAttribute("property", property);
          document.head.appendChild(el);
        }
        el.setAttribute("content", content);
      };
      setMeta("og:url", pageUrl);
      setMeta("og:image", origin + "/brand/og-cover.png");
    } catch (err) { /* ignore */ }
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
  function modalFocusables() {
    return $$('#modal button:not([disabled]):not([tabindex="-1"]), #modal a[href]:not([tabindex="-1"]), #modal input:not([disabled]):not([tabindex="-1"]), #modal select:not([disabled]):not([tabindex="-1"]), #modal textarea:not([disabled]):not([tabindex="-1"]), #modal [tabindex]:not([tabindex="-1"])')
      .filter((el) => el.getClientRects().length > 0);
  }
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
      const first = $("#modalBody input:not([disabled]), #modalBody textarea:not([disabled]), #modalBody select:not([disabled])");
      const target = first || $("#modal .modal-head [data-close]") || modalFocusables()[0];
      if (target && typeof target.focus === "function") {
        try { target.focus(); } catch (err) {}
      }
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

  /** 推广明细表：来源 / 媒介 / 活动 / 浏览量 */
  function utmTable(list) {
    const rows = Array.isArray(list) ? list : [];
    if (!rows.length) return `<div class="empty-mini">还没有推广明细数据：链接带上 <span class="ic">utm_source</span> 等参数后，这里会拆出来源、媒介与活动。</div>`;
    const body = rows.map(([src, med, camp, n, land]) => `<tr><td class="ps-page" title="${esc([src, med, camp].filter(Boolean).join(" / "))}">${esc(src || "—")}</td><td>${esc(med || "—")}</td><td class="ps-camp">${esc(camp || "—")}</td><td>${fmt(n)}</td><td class="ps-camp" title="${esc(land || "")}">${esc(land || "—")}</td></tr>`).join("");
    return `<div class="ps-wrap"><table class="ps-table ps-utm"><thead><tr><th>来源</th><th>媒介</th><th>活动</th><th>浏览</th><th>落地页</th></tr></thead><tbody>${body}</tbody></table></div>`;
  }

  function quickActionsHtml(site, data, name, canEdit) {
    if (!canEdit) return "";
    const s = (data && data.site) || {};
    const goals = Array.isArray(s.goals) && s.goals.length ? s.goals : (s.goal ? [s.goal] : []);
    const funnel = Array.isArray(s.funnel) ? s.funnel : [];
    const inGoal = goals.includes(name);
    const inFunnel = funnel.includes(name);
    let html = "";
    if (inGoal) html += `<button class="btn btn-soft" type="button" disabled>已是转化目标</button>`;
    else if (goals.length < 5) html += `<button class="btn btn-primary" type="button" data-quick-goal="${esc(name)}">设为转化目标</button>`;
    if (inFunnel) html += `<button class="btn btn-soft" type="button" disabled>已在漏斗第 ${funnel.indexOf(name) + 1} 步</button>`;
    else if (funnel.length >= 2 && funnel.length < 6) html += `<button class="btn btn-soft" type="button" data-quick-funnel="${esc(name)}">加入漏斗第 ${funnel.length + 1} 步</button>`;
    return html ? `<div class="modal-actions md-actions">${html}</div>` : "";
  }

  async function applySiteUpdate(site, patch, okMsg) {
    try {
      await api("/api/admin", { method: "POST", token: state.token, body: { action: "sites.update", id: site.id, ...patch } });
      toast(okMsg);
      closeModal();
      await refreshSite(site.id, state.siteReadOnly, { manual: true });
    } catch (err) {
      toast(err.message || "操作失败，请稍后再试");
    }
  }

  function bindQuickActions(site, data, canEdit) {
    if (!canEdit) return;
    const s = (data && data.site) || {};
    const goals = Array.isArray(s.goals) && s.goals.length ? s.goals.slice() : (s.goal ? [s.goal] : []);
    const funnel = Array.isArray(s.funnel) ? s.funnel.slice() : [];
    const gb = $("#modalBody [data-quick-goal]");
    if (gb) gb.addEventListener("click", () => {
      const name = gb.getAttribute("data-quick-goal");
      if (goals.includes(name)) return;
      if (goals.length >= 5) { toast("最多设置 5 个转化目标，请先在目标管理里调整"); return; }
      applySiteUpdate(site, { goals: [...goals, name] }, "已设为转化目标");
    });
    const fb = $("#modalBody [data-quick-funnel]");
    if (fb) fb.addEventListener("click", () => {
      const name = fb.getAttribute("data-quick-funnel");
      if (funnel.includes(name)) return;
      if (funnel.length >= 6) { toast("漏斗最多 6 步，请先修改漏斗"); return; }
      applySiteUpdate(site, { funnel: [...funnel, name] }, "已加入转化漏斗");
    });
  }

  function sessionsHtml(data, site, stats) {
    const list = Array.isArray(data.sessions) ? data.sessions : [];
    if (!list.length) return `<div class="empty-mini">今天还没有产生页面浏览会话。当天的原始明细在结算后清空，明天会重新开始。</div>`;
    const labels = site && site.labels && typeof site.labels === "object" ? site.labels : {};
    const titles = stats && stats.range && stats.range.titles && typeof stats.range.titles === "object" ? stats.range.titles : {};
    const rows = list.map((x) => {
      const dt = new Date(x.t);
      const hhmm = `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
      const meta = [DEVICE_NAMES[x.d] || x.d, BROWSER_NAMES[x.b] || x.b, x.o ? (OS_NAMES[x.o] || x.o) : "", x.c ? countryName(x.c) : "", prettySource(x.r)].filter(Boolean).join(" · ");
      const pages = (x.pages || []).map((p) => `<span class="sess-page" title="${esc(p)}">${esc(pageDisplayName(labels, titles, p))}</span>`).join(`<span class="jr-arrow">${icon("chevron")}</span>`);
      const more = x.n > (x.pages || []).length ? `<span class="sess-more">… 共 ${x.n} 页</span>` : "";
      const evs = Array.isArray(x.events) ? x.events : [];
      const evHtml = evs.length ? `<div class="sess-events">${evs.map(([name, p]) => `<span class="sess-ev" title="发生于：${esc(pageDisplayName(labels, titles, p))}">${esc(name)}</span>`).join("")}</div>` : "";
      return `<div class="sess-item">
          <div class="sess-top"><span class="sess-time">${hhmm}</span><span class="sess-dur">${x.n} 页 · 停留 ${esc(plainDur(x.dur))}</span><span class="sess-meta" title="${esc(meta)}">${esc(meta)}</span></div>
          <div class="sess-pages">${pages}${more}</div>
          ${evHtml}
        </div>`;
    }).join("");
    return `<div class="sess-head"><p class="detail-sub">今日最近 ${list.length} 个访问会话（同一访客 30 分钟内连续浏览算一次会话）· 不显示访客 IP</p><button class="btn btn-soft btn-sm" type="button" id="sessExport">导出 CSV</button></div><div class="sess-list">${rows}</div>`;
  }

  /** 导出最近会话明细为 CSV（只含当前展示的今日最近会话，不含访客哈希与 IP） */
  function exportSessionsCsv(data, site) {
    const list = data && Array.isArray(data.sessions) ? data.sessions : [];
    if (!list.length) { toast("没有可导出的会话"); return; }
    const labels = site && site.labels && typeof site.labels === "object" ? site.labels : {};
    const stats = state.lastStats;
    const titles = stats && stats.range && stats.range.titles && typeof stats.range.titles === "object" ? stats.range.titles : {};
    const nameOf = (p) => pageDisplayName(labels, titles, p);
    const pathCell = (p) => {
      const n = nameOf(p);
      return n && n !== p ? `${n}（${p}）` : (p || "");
    };
    const rows = [
      ["观潮 · 最近会话"],
      ["站点", (site && site.name) || (site && site.id) || "", "日期", (data && data.today) || "", "导出时间", new Date().toLocaleString("zh-CN", { hour12: false })],
      ["时间", "停留（秒）", "页数", "入口页面", "页面序列", "来源", "设备", "浏览器", "系统", "地区", "推广渠道", "事件"],
    ];
    for (const x of list) {
      const dt = new Date(x.t);
      const time = `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}:${pad2(dt.getSeconds())}`;
      rows.push([
        time, x.dur || 0, x.n || 0, pathCell(x.e), (x.pages || []).map(pathCell).join(" → "),
        prettySource(x.r || "direct"), DEVICE_NAMES[x.d] || x.d || "", BROWSER_NAMES[x.b] || x.b || "",
        OS_NAMES[x.o] || x.o || "", x.c ? countryName(x.c) : "", x.u || "",
        (x.events || []).map(([name, p]) => `${name} @ ${pathCell(p)}`).join("；"),
      ]);
    }
    const csv = "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
    try {
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `guanchao-${(site && site.id) || "site"}-sessions-${(data && data.today) || ""}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 3000);
      toast("会话 CSV 已开始下载");
    } catch (err) {
      toast("导出失败，请更换浏览器再试");
    }
  }

  async function openSessionsModal(site) {
    openModal(`${site.name || site.id} · 最近会话`, `<div id="sessionsBox"><div class="empty-mini">读取会话中…</div></div>`);
    try {
      const demo = typeof isDemoRole === "function" && isDemoRole();
      const readOnly = !!state.siteReadOnly && !demo;
      const share = readOnly ? state.shareToken : "";
      const qs = `site=${encodeURIComponent(site.id)}&fresh=1${share ? `&share=${encodeURIComponent(share)}` : ""}`;
      const data = await api(`/api/sessions?${qs}`, readOnly ? {} : { token: state.token });
      const box = $("#sessionsBox");
      if (box) {
        box.innerHTML = sessionsHtml(data, site, state.lastStats);
        const sessExp = $("#sessExport");
        if (sessExp) sessExp.addEventListener("click", () => exportSessionsCsv(data, site));
      }
    } catch (err) {
      const box = $("#sessionsBox");
      if (box) box.innerHTML = `<p class="form-error">${esc(err.message || "读取会话失败，请稍后再试。")}</p>`;
    }
  }

  /** 弹窗里的每日柱状图（复用实时柱图样式） */
  function detailBarsHtml(series, dates) {
    const vals = Array.isArray(series) ? series : [];
    const total = vals.reduce((a, b) => a + (Number(b) || 0), 0);
    if (!vals.length || !total) return `<div class="empty-mini">这个周期内没有数据</div>`;
    const max = Math.max(1, ...vals.map((v) => Number(v) || 0));
    const bars = vals.map((v, i) => {
      const num = Number(v) || 0;
      const h = num > 0 ? Math.max(8, Math.round((num / max) * 100)) : 3;
      const d = dates && dates[i] ? dates[i].slice(5) : "";
      return `<i class="${num > 0 ? "" : "is-zero"}" style="height:${h}%" title="${esc(d + "：" + num)}"></i>`;
    }).join("");
    const first = dates && dates[0] ? dates[0].slice(5) : "";
    const last = dates && dates[dates.length - 1] ? dates[dates.length - 1].slice(5) : "";
    return `<div class="live-bars md-bars">${bars}</div><div class="live-axis"><span>${esc(first)}</span><span>每日</span><span>${esc(last)}</span></div>`;
  }

  function periodText(data) {
    if (!data) return "";
    if (data.from && data.to) return data.from === data.to ? data.to : `${data.from} ~ ${data.to}`;
    return "";
  }

  /** 事件详情弹窗：每日次数、上期 / 日均 / 占比与属性分布 */
  function openEventModal(site, name, data, canEdit) {
    const list = data && data.range && Array.isArray(data.range.eventDetail) ? data.range.eventDetail : [];
    const d = list.find((x) => x.name === name);
    if (!d) { toast("这个事件没有更多明细"); return; }
    const labels = site && site.labels && typeof site.labels === "object" ? site.labels : {};
    const titles = data && data.range && data.range.titles && typeof data.range.titles === "object" ? data.range.titles : {};
    const nameOf = (p) => pageDisplayName(labels, titles, p);
    const dates = (data.series || []).map((x) => x.d);
    const total = d.total || 0;
    const prev = d.prevTotal || 0;
    const rate = data.range.sessions ? ((total / data.range.sessions) * 100).toFixed(1) + "%" : "—";
    const avg = dates.length ? (total / dates.length).toFixed(1) : "0";
    const props = Array.isArray(d.props) ? d.props : [];
    const devs = Array.isArray(d.devices) ? d.devices : [];
    const chans = Array.isArray(d.channels) ? d.channels : [];
    const pgs = Array.isArray(d.pages) ? d.pages : [];
    const propRows = props.length
      ? `<div class="md-rank">${props.map(([k, v], i) => `<div class="md-row"><span class="md-idx">${i + 1}</span><span class="md-name" title="${esc(k)}">${esc(k)}</span><b>${fmt(v)}</b></div>`).join("")}</div>`
      : `<div class="empty-mini">这个事件没有带属性；可用 <span class="ic">guanchao.track("事件名", { 键: "值" })</span> 传入。</div>`;
    openModal(`事件 · ${name}`, `<div class="detail-modal">
        <p class="detail-sub">自定义事件 · ${esc(periodText(data))}${d.total ? "" : " · 当前周期内未发生"}</p>
        <div class="md-stats">
          <div><small>区间次数</small><b>${fmt(total)}</b></div>
          <div><small>${cmpWordOf(data)}次数</small><b>${fmt(prev)}</b></div>
          <div><small>日均次数</small><b>${avg}</b></div>
          <div><small>占访问次数</small><b>${rate}</b></div>
        </div>
        <h3 class="md-title">每日次数</h3>
        <div class="md-bars-wrap">${detailBarsHtml(d.series, dates)}</div>
        ${devs.length || chans.length || pgs.length ? `<h3 class="md-title">分群与页面 <small>按事件发生时的会话 / 页面</small></h3>
        <div class="pd-split">
          <div><h3 class="md-title">设备</h3>${mdRank(devs, (k) => DEVICE_NAMES[k] || k)}</div>
          <div><h3 class="md-title">渠道</h3>${mdRank(chans, channelName)}</div>
        </div>
        <h3 class="md-title">常见页面</h3>
        ${mdRank(pgs, nameOf)}` : ""}
        <h3 class="md-title">属性分布 <small>Top ${props.length}</small></h3>
        ${propRows}
        ${quickActionsHtml(site, data, name, canEdit)}
      </div>`);
    bindQuickActions(site, data, canEdit);
  }

  /** 页面详情弹窗：每日浏览量、访问次数 / 跳出 / 平均停留、入口 / 退出 */
  /** 详情弹窗里的排行列表（序号 / 名称 / 次数 / 占比） */
  function mdRank(items, nameFn, total) {
    const rows = Array.isArray(items) ? items.slice(0, 8) : [];
    if (!rows.length) return `<div class="empty-mini">暂无数据</div>`;
    const sum = total || rows.reduce((a, b) => a + (Number(b[1]) || 0), 0) || 0;
    return `<div class="md-rank">${rows.map(([k, v], i) => {
      const pct = sum ? Math.round(((Number(v) || 0) / sum) * 100) : 0;
      return `<div class="md-row"><span class="md-idx">${i + 1}</span><span class="md-name" title="${esc(k)}">${esc(nameFn ? nameFn(k) : k)}</span><b>${fmt(v)}</b><em class="md-pct">${pct}%</em></div>`;
    }).join("")}</div>`;
  }

  /** 分群下钻弹窗：某个设备 / 渠道分群的浏览、访问表现，以及该分群下的热门页面与自定义事件 */
  function openSegModal(site, data, kind, key) {
    const seg = data && data.range && data.range.segments;
    const list = seg && Array.isArray(seg[kind]) ? seg[kind] : [];
    const row = list.find((x) => x[0] === key);
    if (!row) { toast("这个分群没有更多明细"); return; }
    const labels = site && site.labels && typeof site.labels === "object" ? site.labels : {};
    const titles = data && data.range && data.range.titles && typeof data.range.titles === "object" ? data.range.titles : {};
    const nameOf = (p) => pageDisplayName(labels, titles, p);
    const detailList = seg.detail && Array.isArray(seg.detail[kind]) ? seg.detail[kind] : [];
    const found = detailList.find((x) => x[0] === key);
    const pages = found && Array.isArray(found[1]) ? found[1] : [];
    const events = found && Array.isArray(found[2]) ? found[2] : [];
    const pv = Number(row[1]) || 0;
    const sess = Number(row[2]) || 0;
    const bounces = Number(row[3]) || 0;
    const dur = Number(row[4]) || 0;
    const br = sess ? ((bounces / sess) * 100).toFixed(1) + "%" : "—";
    const stay = sess && dur ? plainDur(Math.round(dur / sess)) : "—";
    const depth = sess ? (pv / sess).toFixed(1) : "0";
    const label = kind === "devices" ? (DEVICE_NAMES[key] || key) : channelName(key);
    const evTotal = events.reduce((a, b) => a + (Number(b[1]) || 0), 0);
    openModal(`分群 · ${label}`, `<div class="detail-modal">
        <p class="detail-sub">${kind === "devices" ? "按会话的设备类型拆分" : "按访问入口来源与 utm 媒介归类"} · ${esc(periodText(data))}</p>
        <div class="md-stats">
          <div><small>浏览</small><b>${fmt(pv)}</b></div>
          <div><small>访问次数</small><b>${fmt(sess)}</b></div>
          <div><small>跳出率</small><b>${br}</b></div>
          <div><small>平均停留</small><b>${esc(stay)}</b></div>
        </div>
        <p class="md-meta">页/次 <b>${depth}</b> · 该分群按访问会话归类</p>
        ${pages.length || events.length
          ? `<div class="pd-split">
              <div><h3 class="md-title">热门页面 <small>按浏览量</small></h3>${mdRank(pages, nameOf, pv)}</div>
              <div><h3 class="md-title">自定义事件 <small>按次数</small></h3>${events.length ? mdRank(events, null, evTotal) : `<div class="empty-mini">这个分群没有自定义事件</div>`}</div>
            </div>`
          : `<div class="empty-mini">升级前的旧聚合没有分群明细；升级后新产生的访问会显示这里的页面与事件。</div>`}
        <p class="ps-note">分群按每次访问的入口来源 / 设备归类，站内后续页面与事件跟随会话归入同一分群；页面和事件为对应的浏览次数 / 事件次数。</p>
      </div>`);
  }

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

  /* ================= 图表 ================= */

  const TREND_METRICS = {
    pvuv: { label: "浏览与访客", sub: "浏览量 / 访客数" },
    newret: { label: "新老访客", sub: "新访客 = 区间及上一周期内首次出现 · 回访 = 此前已出现" },
    sessions: { label: "访问次数", sub: "访问次数（会话）· 30 分钟内连续浏览算一次访问" },
    depth: { label: "页次", sub: "页次 = 浏览量 ÷ 访问次数，表示每次访问平均看了几个页面" },
    bounce: { label: "跳出率", sub: "跳出率 = 只浏览 1 个页面的访问 ÷ 访问次数" },
    stay: { label: "平均停留", sub: "平均停留 = 访问停留时长 ÷ 访问次数" },
  };
  function trendMetricKey() {
    return TREND_METRICS[state.trendMetric] ? state.trendMetric : "pvuv";
  }
  function trendVal(d, metric) {
    if (!d) return 0;
    if (metric === "sessions") return d.sessions || 0;
    if (metric === "depth") return d.sessions ? (d.pv || 0) / d.sessions : 0;
    if (metric === "bounce") return d.sessions ? ((d.bounces || 0) / d.sessions) * 100 : 0;
    if (metric === "stay") return d.sessions ? (d.dur || 0) / d.sessions : 0;
    return d.pv || 0;
  }
  function trendFmt(metric, v) {
    if (metric === "bounce") return (Number(v) || 0).toFixed(1) + "%";
    if (metric === "depth") return (Number(v) || 0).toFixed(1) + " 页";
    if (metric === "stay") return plainDur(v);
    return fmt(Math.round(Number(v) || 0));
  }
  function trendAxis(metric, v) {
    if (metric === "bounce") return Math.round(v) + "%";
    if (metric === "depth") return (Number(v) || 0).toFixed(1) + "页";
    if (metric === "stay") return v >= 600 ? Math.round(v / 60) + "分" : Math.round(v) + "秒";
    return axisNum(v);
  }
  function trendLegendHtml(metric, cmp, word) {
    const w = word || "上期";
    const item = (cls, text) => `<span><i class="${cls}"></i>${text}</span>`;
    if (metric === "pvuv") {
      return item("pv", "浏览量") + item("uv", "访客") + (cmp ? `<span class="cmp-legend"><i class="pv prev"></i>${w}浏览</span><span class="cmp-legend"><i class="uv prev"></i>${w}访客</span>` : "");
    }
    if (metric === "newret") {
      return item("pv", "新访客") + item("uv", "回访访客");
    }
    const name = TREND_METRICS[metric].label;
    return item("pv", name) + (cmp ? `<span class="cmp-legend"><i class="pv prev"></i>${w}${name}</span>` : "");
  }

  function trendDayCell(day) {
    const ymd = String(day || "").slice(5);
    if (!state.siteId || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return esc(ymd);
    const share = state.shareToken ? `&share=${encodeURIComponent(state.shareToken)}` : "";
    const embed = state.embed ? "&embed=1" : "";
    const cmpQ = state.siteCmpFrom && state.siteCmpTo ? `&cmpFrom=${state.siteCmpFrom}&cmpTo=${state.siteCmpTo}` : "";
    return `<a href="#/site/${encodeURIComponent(state.siteId)}?from=${day}&to=${day}${cmpQ}${share}${embed}">${esc(ymd)}</a>`;
  }
  function trendTableHtml(data, series, prevSeries, metric, cmp, cWord) {
    const dualNew = metric === "newret";
    const dual = metric === "pvuv" || dualNew;
    const head = ["日期"];
    if (dualNew) head.push("新访客", "回访访客", "访客合计");
    else if (metric === "pvuv") head.push("浏览量", "访客");
    else if (metric === "sessions") head.push("访问次数", "浏览量", "访客");
    else if (metric === "depth") head.push("页次", "浏览量", "访问次数");
    else if (metric === "bounce") head.push("跳出率", "访问次数");
    else head.push("平均停留", "访问次数");
    if (cmp) {
      if (dual) head.push(`${cWord}浏览量`, `${cWord}访客`);
      else if (!dualNew) head.push(`${cWord}${TREND_METRICS[metric].label}`);
    }
    const rows = series.map((d, i) => {
      const cells = [trendDayCell(d.d)];
      if (dualNew) {
        cells.push(fmt(d.newUv || 0), fmt(d.returningUv || 0), fmt(d.uv || 0));
      } else if (metric === "pvuv") {
        cells.push(fmt(d.pv || 0), fmt(d.uv || 0));
      } else if (metric === "sessions") {
        cells.push(fmt(d.sessions || 0), fmt(d.pv || 0), fmt(d.uv || 0));
      } else if (metric === "depth") {
        cells.push(trendFmt("depth", trendVal(d, "depth")), fmt(d.pv || 0), fmt(d.sessions || 0));
      } else if (metric === "bounce") {
        cells.push(trendFmt("bounce", trendVal(d, "bounce")), fmt(d.sessions || 0));
      } else if (metric === "stay") {
        cells.push(trendFmt("stay", trendVal(d, "stay")), fmt(d.sessions || 0));
      }
      if (cmp && prevSeries && prevSeries[i]) {
        if (dual) cells.push(fmt(prevSeries[i].pv || 0), fmt(prevSeries[i].uv || 0));
        else if (!dualNew) cells.push(trendFmt(metric, trendVal(prevSeries[i], metric)));
      }
      return `<tr>${cells.map((c, idx) => idx === 0 ? `<th scope="row">${c}</th>` : `<td>${esc(c)}</td>`).join("")}</tr>`;
    }).join("");
    return `<details class="chart-data"><summary>查看数据表（无障碍 / 键盘可用）</summary><div class="chart-data-wrap"><table class="chart-table"><caption>访问趋势 · ${esc(TREND_METRICS[metric].label)}${cmp ? `（含${esc(cWord)}）` : ""}</caption><thead><tr>${head.map((h) => `<th scope="col">${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div></details>`;
  }
  function hoursTableHtml(hours, prevRaw, cmp, isToday, prevLabel) {
    const head = ["时段", "浏览量"];
    if (cmp) head.push(prevLabel);
    const rows = hours.map((v, h) => {
      const cells = [`${pad2(h)}:00–${pad2((h + 1) % 24)}:00`, fmt(v || 0)];
      if (cmp) cells.push(fmt(prevRaw[h] || 0));
      return `<tr>${cells.map((c, idx) => idx === 0 ? `<th scope="row">${esc(c)}</th>` : `<td>${esc(c)}</td>`).join("")}</tr>`;
    }).join("");
    const total = hours.reduce((a, b) => a + (Number(b) || 0), 0);
    const prevTotal = cmp ? prevRaw.reduce((a, b) => a + (Number(b) || 0), 0) : 0;
    return `<details class="chart-data"><summary>查看数据表（无障碍 / 键盘可用）</summary><div class="chart-data-wrap"><table class="chart-table"><caption>${isToday ? "今日" : "当日"}时段分布 · 浏览量</caption><thead><tr>${head.map((h) => `<th scope="col">${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows}<tr><th scope="row">合计</th><td>${esc(fmt(total))}</td>${cmp ? `<td>${esc(fmt(prevTotal))}</td>` : ""}</tr></tbody></table></div></details>`;
  }

  function renderTrend(el, data) {
    const days = data.days;
    if (days === 1) {
      const cmpBtnS = $("#cmpBtn");
      if (cmpBtnS) { cmpBtnS.hidden = false; cmpBtnS.textContent = data.cmp ? "对比区间" : data.to === data.today ? "对比昨日" : "对比前一日"; }
      renderHours(el, data.range.hours || [], data);
      return;
    }
    const series = data.series || [];
    const prevSeries = Array.isArray(data.prevSeries) && data.prevSeries.length === series.length ? data.prevSeries : null;
    const metric = trendMetricKey();
    const dualNew = metric === "newret";
    const dual = metric === "pvuv" || dualNew;
    const cmp = !!(state.cmpOn && prevSeries && !dualNew);
    const cWord = data.cmp ? "对比区间" : "上期";
    const tableEl = $("#trendTable");
    if (tableEl) tableEl.innerHTML = trendTableHtml(data, series, prevSeries, metric, cmp, cWord);
    const W = el.clientWidth;
    const H = el.clientHeight;
    if (!W || !H || !series.length) return;
    const legendEl = $("#trendLegend");
    if (legendEl) legendEl.innerHTML = trendLegendHtml(metric, cmp, cWord);
    const subEl = $("#trendSub");
    if (subEl) subEl.textContent = TREND_METRICS[metric].sub;
    const cmpBtnEl = $("#cmpBtn");
    if (cmpBtnEl) { cmpBtnEl.textContent = data.cmp ? "对比区间" : "对比上期"; cmpBtnEl.hidden = dualNew; }

    const pad = { l: 40, r: 14, t: 14, b: 26 };
    const iw = W - pad.l - pad.r;
    const ih = H - pad.t - pad.b;
    const firstVal = (d) => (metric === "pvuv" ? d.pv || 0 : dualNew ? d.newUv || 0 : trendVal(d, metric));
    const secondVal = (d) => (metric === "pvuv" ? d.uv || 0 : d.returningUv || 0);
    const cur = series.map(firstVal);
    const sec = dual ? series.map(secondVal) : null;
    const prev = cmp ? prevSeries.map(firstVal) : null;
    const prevSec = cmp && metric === "pvuv" ? prevSeries.map(secondVal) : null;
    const maxV = Math.max(1, ...cur, ...(sec || []), ...(prev || []), ...(prevSec || []));
    let nice = niceMax(maxV, 4);
    if (metric === "bounce") nice = Math.min(100, Math.max(10, nice));
    if (metric === "depth") nice = Math.max(2, nice);
    if (metric === "stay") nice = Math.max(4, nice);

    const x = (i) => (series.length === 1 ? pad.l + iw / 2 : pad.l + (iw * i) / (series.length - 1));
    const y = (v) => pad.t + ih - (v / nice) * ih;

    const cAqua = cssVar("--aqua") || "#17879B";
    const cCoral = cssVar("--coral") || "#E8704F";
    const cLine = cssVar("--line-2") || "#EDF2F5";
    const cInk3 = cssVar("--ink-3") || "#768B9A";
    const cSurface = cssVar("--surface") || "#fff";
    const uid = "g" + Math.random().toString(36).slice(2, 7);

    const pts = cur.map((v, i) => ({ x: x(i), y: y(v) }));
    const mainLine = smoothPath(pts, 0.17);
    const mainArea = `${mainLine} L${pts[pts.length - 1].x.toFixed(2)} ${pad.t + ih} L${pts[0].x.toFixed(2)} ${pad.t + ih} Z`;
    const secPts = dual ? sec.map((v, i) => ({ x: x(i), y: y(v) })) : null;
    const secLine = dual ? smoothPath(secPts, 0.17) : "";

    let grid = "";
    for (let i = 0; i <= 4; i++) {
      const gy = pad.t + (ih * i) / 4;
      const val = nice * (1 - i / 4);
      grid += `<line x1="${pad.l}" y1="${gy.toFixed(1)}" x2="${W - pad.r}" y2="${gy.toFixed(1)}" stroke="${cLine}" stroke-width="1" ${i < 4 ? `stroke-dasharray="3 4"` : ""}/>`;
      grid += `<text x="${pad.l - 8}" y="${(gy + 3.5).toFixed(1)}" text-anchor="end" font-size="11" fill="${cInk3}" style="font-variant-numeric:tabular-nums">${trendAxis(metric, val)}</text>`;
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

    // 事件标注：在对应日期画一条竖向虚线 + 顶部圆点，悬停提示里也会显示文字
    const noteMap = new Map();
    for (const nt of (Array.isArray(data.notes) ? data.notes : [])) {
      if (nt && typeof nt.d === "string" && nt.t) noteMap.set(nt.d, nt.t);
    }
    let noteMarks = "";
    series.forEach((d, i) => {
      if (!noteMap.has(d.d)) return;
      const nx = x(i).toFixed(1);
      noteMarks += `<line x1="${nx}" y1="${pad.t}" x2="${nx}" y2="${(pad.t + ih).toFixed(1)}" stroke="${cCoral}" stroke-width="1" stroke-dasharray="3 4" opacity="0.6"/>`;
      noteMarks += `<circle cx="${nx}" cy="${pad.t - 4}" r="3.2" fill="${cCoral}"/>`;
    });

    const dots = n <= 14
      ? pts.map((p) => `<circle cx="${p.x.toFixed(2)}" cy="${p.y.toFixed(2)}" r="3" fill="${cSurface}" stroke="${cAqua}" stroke-width="2"/>`).join("") +
        (dual ? secPts.map((p) => `<circle cx="${p.x.toFixed(2)}" cy="${p.y.toFixed(2)}" r="3" fill="${cSurface}" stroke="${cCoral}" stroke-width="2"/>`).join("") : "")
      : "";
    // 对比上期：用虚线画上一周期同位置的指标
    let cmpPaths = "";
    if (cmp) {
      const prevMain = smoothPath(prev.map((v, i) => ({ x: x(i), y: y(v) })), 0.17);
      cmpPaths = `<path d="${prevMain}" fill="none" stroke="${cAqua}" stroke-opacity="0.45" stroke-width="1.8" stroke-dasharray="5 4" stroke-linecap="round"/>`;
      if (dual) {
        const prevSecLine = smoothPath(prevSec.map((v, i) => ({ x: x(i), y: y(v) })), 0.17);
        cmpPaths += `<path d="${prevSecLine}" fill="none" stroke="${cCoral}" stroke-opacity="0.45" stroke-width="1.8" stroke-dasharray="5 4" stroke-linecap="round"/>`;
      }
    }

    el.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="访问趋势图：${esc(TREND_METRICS[metric].label)}；可展开下方数据表查看每一天的具体数值">
        <defs>
          <linearGradient id="${uid}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="${cAqua}" stop-opacity="0.26"/>
            <stop offset="1" stop-color="${cAqua}" stop-opacity="0"/>
          </linearGradient>
        </defs>
        ${grid}
        ${xLabels}
        ${noteMarks}
        <path d="${mainArea}" fill="url(#${uid})"/>
        <path d="${mainLine}" fill="none" stroke="${cAqua}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
        ${dual ? `<path d="${secLine}" fill="none" stroke="${cCoral}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>` : ""}
        ${cmpPaths}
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
      dotPv.setAttribute("cy", y(cur[idx]).toFixed(1));
      dotPv.setAttribute("visibility", "visible");
      if (dual) {
        dotUv.setAttribute("cx", px.toFixed(1));
        dotUv.setAttribute("cy", y(sec[idx]).toFixed(1));
        dotUv.setAttribute("visibility", "visible");
      } else {
        dotUv.setAttribute("visibility", "hidden");
      }
      let rows = "";
      if (dualNew) {
        rows = `<div class="row"><span><i style="background:${cAqua}"></i>新访客</span><em>${fmt(p.newUv || 0)}</em></div>
          <div class="row"><span><i style="background:${cCoral}"></i>回访访客</span><em>${fmt(p.returningUv || 0)}</em></div>
          <div class="row"><span>访客合计</span><em>${fmt(p.uv)}</em></div>`;
      } else if (dual) {
        rows = `<div class="row"><span><i style="background:${cAqua}"></i>浏览量</span><em>${fmt(p.pv)}</em></div>
          <div class="row"><span><i style="background:${cCoral}"></i>访客</span><em>${fmt(p.uv)}</em></div>
          <div class="row"><span>访问次数</span><em>${fmt(p.sessions)}</em></div>`;
      } else {
        rows = `<div class="row"><span><i style="background:${cAqua}"></i>${TREND_METRICS[metric].label}</span><em>${trendFmt(metric, cur[idx])}</em></div>
          <div class="row"><span>浏览量</span><em>${fmt(p.pv)}</em></div>
          <div class="row"><span>访客</span><em>${fmt(p.uv)}</em></div>`;
      }
      const cmpRows = cmp
        ? (dual
            ? `<div class="row prev"><span>${cWord}浏览</span><em>${fmt(prevSeries[idx].pv)}</em></div><div class="row prev"><span>${cWord}访客</span><em>${fmt(prevSeries[idx].uv)}</em></div>`
            : `<div class="row prev"><span>${cWord}${TREND_METRICS[metric].label}</span><em>${trendFmt(metric, prev[idx])}</em></div>`)
        : "";
      tip.innerHTML = `<b>${p.d}</b>
        ${rows}
        ${cmpRows}
        ${noteMap.has(p.d) ? `<div class="row note"><span>标注</span><em>${esc(noteMap.get(p.d))}</em></div>` : ""}`;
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
    // 点击趋势图某一天：跳到该日单日视图（保留分享令牌与嵌入模式）
    if (state.siteId) {
      zone.style.cursor = "pointer";
      zone.addEventListener("click", (ev) => {
        const rect = svg.getBoundingClientRect();
        const mx = ev.clientX - rect.left;
        let idx = series.length === 1 ? 0 : Math.round(((mx - pad.l) / iw) * (series.length - 1));
        idx = Math.max(0, Math.min(series.length - 1, idx));
        const day = series[idx] && series[idx].d;
        if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
        if (data.from === day && data.to === day) return;
        const share = state.shareToken ? `&share=${encodeURIComponent(state.shareToken)}` : "";
        const embed = state.embed ? "&embed=1" : "";
        const cmpQ = state.siteCmpFrom && state.siteCmpTo ? `&cmpFrom=${state.siteCmpFrom}&cmpTo=${state.siteCmpTo}` : "";
        location.hash = `#/site/${encodeURIComponent(state.siteId)}?from=${day}&to=${day}${cmpQ}${share}${embed}`;
      });
    }
  }

  function renderHours(el, hours, data) {
    const W = el.clientWidth;
    const H = el.clientHeight;
    if (!W || !H) return;
    const prevHoursRaw = Array.isArray(data.prevHours) && data.prevHours.length === 24 ? data.prevHours.map((n) => Number(n) || 0) : null;
    const cmp = !!(state.cmpOn && prevHoursRaw);
    const isToday = data.to === data.today;
    const todayLabel = isToday ? "今日浏览" : "当日浏览";
    const prevLabel = data.cmp ? (data.prevDays > 1 ? "对比日均" : "对比区间") : isToday ? "昨日" : "前一日";
    const tableEl = $("#trendTable");
    if (tableEl) tableEl.innerHTML = hoursTableHtml(hours, prevHoursRaw || [], cmp, isToday, prevLabel);
    const legendEl = $("#trendLegend");
    if (legendEl) {
      legendEl.innerHTML = `<span><i class="pv"></i>${todayLabel}</span>${cmp ? `<span><i class="uv prev"></i>${prevLabel}浏览</span>` : ""}`;
    }
    const pad = { l: 36, r: 12, t: 14, b: 26 };
    const iw = W - pad.l - pad.r;
    const ih = H - pad.t - pad.b;
    const total = hours.reduce((a, b) => a + b, 0);
    const maxV = Math.max(1, ...hours, ...(cmp ? prevHoursRaw : []));
    const nice = niceMax(maxV, 4);
    const cAqua = cssVar("--aqua") || "#17879B";
    const cCoral = cssVar("--coral") || "#E8704F";
    const cLine = cssVar("--line-2") || "#EDF2F5";
    const cInk3 = cssVar("--ink-3") || "#768B9A";
    const cSurface = cssVar("--surface") || "#fff";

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
    const peakVal = Math.max(...hours);
    const peak = peakVal > 0 ? hours.indexOf(peakVal) : -1;
    hours.forEach((v, h) => {
      const cx = pad.l + slot * h + slot / 2;
      const bh = v > 0 ? Math.max(3, (v / nice) * ih) : 0;
      const isPeak = v > 0 && h === peak;
      const fill = isPeak ? cCoral : cAqua;
      if (bh > 0) {
        bars += `<rect x="${(cx - bw / 2).toFixed(2)}" y="${(base - bh).toFixed(2)}" width="${bw.toFixed(2)}" height="${bh.toFixed(2)}" rx="${Math.min(3, bw / 2).toFixed(1)}" fill="${fill}" opacity="${isPeak ? "0.95" : "0.88"}"/>`;
      }
      hits += `<rect x="${(pad.l + slot * h).toFixed(2)}" y="${pad.t}" width="${slot.toFixed(2)}" height="${ih}" fill="transparent" data-h="${h}" class="hour-hit"/>`;
      if (h % 3 === 0) labels += `<text x="${cx.toFixed(1)}" y="${H - 6}" text-anchor="middle" font-size="11" fill="${cInk3}" style="font-variant-numeric:tabular-nums">${h}时</text>`;
    });

    let prevLine = "";
    if (cmp) {
      const pts = prevHoursRaw.map((v, h) => ({ x: pad.l + slot * h + slot / 2, y: base - (v / nice) * ih }));
      const dPath = smoothPath(pts, 0.17);
      prevLine = `<path d="${dPath}" fill="none" stroke="${cCoral}" stroke-width="2" stroke-opacity="0.85" stroke-dasharray="5 4" stroke-linecap="round"/>` +
        pts.filter((_, h) => prevHoursRaw[h] > 0).map((p) => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="2.4" fill="${cSurface}" stroke="${cCoral}" stroke-width="1.8"/>`).join("");
    }

    el.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${isToday ? "今日" : "当日"}时段分布：按小时浏览量；可展开下方数据表查看每小时数值">
        ${grid}${bars}${prevLine}${hits}${labels}
      </svg>
      <div class="chart-tip" id="chartTip"></div>`;

    const svg = el.querySelector("svg");
    const tip = el.querySelector("#chartTip");
    const show = (hit, clientX) => {
      const h = Number(hit.getAttribute("data-h"));
      const v = hours[h] || 0;
      const pct = total > 0 ? Math.round((v / total) * 100) : 0;
      tip.innerHTML = `<b>${pad2(h)}:00 – ${pad2((h + 1) % 24)}:00</b>
        <div class="row"><span><i style="background:${v === peakVal && v > 0 ? cCoral : cAqua}"></i>浏览量</span><em>${fmt(v)}</em></div>
        ${cmp ? `<div class="row prev"><span><i style="background:${cCoral}"></i>${prevLabel}</span><em>${fmt(prevHoursRaw[h])}</em></div>` : ""}
        <div class="row"><span>占${isToday ? "今日" : "当日"}</span><em>${pct}%</em></div>`;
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

  /** 数据解读：根据当前周期数据自动归纳几句人话（纯本地规则，不调用外部服务） */
  function computeDigest(data) {
    const out = [];
    const r = (data && data.range) || {};
    const prev = (data && data.prev) || {};
    const days = Math.max(1, Number(data && data.days) || 1);
    const s = (data && data.site) || {};
    const labels = s.labels && typeof s.labels === "object" ? s.labels : {};
    const titles = r.titles && typeof r.titles === "object" ? r.titles : {};
    const nameOf = (k) => pageDisplayName(labels, titles, k);
    const pv = Number(r.pv) || 0;
    if (!pv) return out;
    const pct = (n, d) => (d ? Math.round((n / d) * 100) : 0);
    const cmpWord = data.cmp ? "较对比区间" : days === 1 && data.to === data.today ? "较昨日" : "较上期";
    const push = (tone, label, text) => out.push({ tone, label, text });

    // 1. 流量趋势
    const prevPv = Number(prev.pv) || 0;
    const avgPv = days > 1 ? `，日均 ${fmt(Math.round(pv / days))} 次` : "";
    if (prevPv > 0) {
      const chg = ((pv - prevPv) / prevPv) * 100;
      const tone = chg > 2 ? "up" : chg < -2 ? "down" : "flat";
      const desc = tone === "up" ? `增长 ${Math.abs(chg).toFixed(1)}%` : tone === "down" ? `下降 ${Math.abs(chg).toFixed(1)}%` : "基本持平";
      push(tone, "流量", `浏览量 ${fmt(pv)} 次，${cmpWord}${desc}${avgPv}`);
    } else {
      push("flat", "流量", `浏览量 ${fmt(pv)} 次${avgPv}；${data.cmp ? "对比区间" : "上期"}没有访问，暂时无法对比`);
    }

    // 2. 来源结构
    const refs = Array.isArray(r.refs) ? r.refs : [];
    if (refs.length) {
      const totalRef = refs.reduce((a, b) => a + (Number(b[1]) || 0), 0) || pv;
      const direct = refs.find(([k]) => k === "direct");
      const ext = refs.find(([k]) => k !== "direct");
      const seg = [];
      if (direct) seg.push(`直接访问占 ${pct(direct[1], totalRef)}%`);
      if (ext) seg.push(`最大外部来源是${prettySource(ext[0])}（${fmt(ext[1])} 次，占 ${pct(ext[1], totalRef)}%）`);
      if (!seg.length) seg.push(`第一大来源是${prettySource(refs[0][0])}，占 ${pct(refs[0][1], totalRef)}%`);
      let text = seg.join("，");
      if (r.ai && r.ai.pv) text += `；其中 AI 助手带来 ${fmt(r.ai.pv)} 次浏览`;
      push("note", "来源", text);
    }

    // 3. 内容
    const pages = Array.isArray(r.pages) ? r.pages : [];
    if (pages.length) {
      const [topPage, topPv] = pages[0];
      const searchTip = r.search && r.search.n ? `；站内搜索 ${fmt(r.search.n)} 次，热词「${r.search.terms[0][0]}」` : "";
      push("note", "内容", `「${nameOf(topPage)}」浏览最多（${fmt(topPv)} 次，占 ${pct(topPv, pv)}%）${pages.length > 1 ? `，共有 ${pages.length} 个页面有访问` : ""}${searchTip}`);
    }

    // 4. 访客质量
    const sessions = Number(r.sessions) || 0;
    if (sessions) {
      const bounce = ((Number(r.bounces) || 0) / sessions) * 100;
      const dur = Number(r.dur) || 0;
      let text = `跳出率 ${bounce.toFixed(1)}%，平均停留 ${plainDur(Math.round(dur / sessions))}`;
      if (prev.sessions) {
        const pb = ((Number(prev.bounces) || 0) / prev.sessions) * 100;
        const diff = bounce - pb;
        text += Math.abs(diff) < 0.05 ? `，与${cmpWord.replace("较", "")}持平` : `，较${cmpWord.slice(1)}${diff > 0 ? "上升" : "下降"} ${Math.abs(diff).toFixed(1)} 个百分点`;
      }
      push("note", "访客", text);
    }

    // 5. 转化
    const goals = Array.isArray(r.goals) && r.goals.length ? r.goals : (r.goal ? [r.goal] : []);
    const done = goals.filter((g) => (Number(g.conversions) || 0) > 0);
    const cparts = [];
    if (done.length) {
      const best = done.slice().sort((a, b) => (Number(b.conversions) || 0) - (Number(a.conversions) || 0))[0];
      cparts.push(`目标「${nameOf(best.name)}」完成最多（${fmt(best.conversions)} 次，转化率 ${(best.rate || 0).toFixed(1)}%）`);
    }
    if (r.funnel && r.funnel.entered > 0) cparts.push(`转化漏斗完整走完 ${fmt(r.funnel.completed || 0)} 次，整体转化率 ${(r.funnel.rate || 0).toFixed(1)}%`);
    if (cparts.length) push("note", "转化", cparts.join("；"));

    // 6. 设备、地区与时段
    const struct = [];
    const devices = Array.isArray(r.devices) ? r.devices : [];
    const devTotal = devices.reduce((a, b) => a + (Number(b[1]) || 0), 0);
    if (devTotal) {
      const mob = devices.filter(([k]) => k === "mobile" || k === "tablet").reduce((a, b) => a + (Number(b[1]) || 0), 0);
      struct.push(`手机与平板占 ${pct(mob, devTotal)}%`);
    }
    const countries = knownCountries(r.countries);
    if (countries.length) {
      const cTotal = countries.reduce((a, b) => a + (Number(b[1]) || 0), 0);
      struct.push(`访客最多来自${countryName(countries[0][0])}（${pct(countries[0][1], cTotal)}%）`);
    }
    const heat = Array.isArray(r.heat) ? r.heat : null;
    if (days > 1 && heat && heat.length === 7) {
      let best = { d: 0, h: 0, v: 0 };
      heat.forEach((row, d) => (row || []).forEach((v, h) => {
        const n = Number(v) || 0;
        if (n > best.v) best = { d, h, v: n };
      }));
      if (best.v > 0) struct.push(`最活跃在周${"一二三四五六日"[best.d]} ${pad2(best.h)}:00–${pad2((best.h + 1) % 24)}:00`);
    }
    if (struct.length) push("note", "结构", struct.join("；"));

    // 7. 体验
    const exp = [];
    let expWarn = false;
    if (r.perf && r.perf.lcp) {
      const rate = perfRating("lcp", r.perf.lcp);
      exp.push(`首屏 LCP 平均 ${msText(r.perf.lcp)}（${rate[1]}）${r.perf.fcp ? `，FCP 平均 ${msText(r.perf.fcp)}` : ""}`);
      if (rate[0] !== "good") expWarn = true;
    }
    if (r.frust && r.frust.rage) {
      exp.push(`出现 ${fmt(r.frust.rage)} 次连续快速点击${r.frust.els && r.frust.els.length ? `，集中在「${r.frust.els[0][0]}」` : ""}`);
      expWarn = true;
    }
    if (Array.isArray(r.errors) && r.errors.length) {
      const errTotal = r.errors.reduce((a, b) => a + (Number(b[1]) || 0), 0);
      exp.push(`记录到 ${fmt(errTotal)} 次脚本错误`);
      expWarn = true;
    }
    if (exp.length) push(expWarn ? "warn" : "note", "体验", exp.join("；"));

    return out.slice(0, 8);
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
    } else if (days === 1 && data.to === data.today) {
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

  function buildWeeklyReport(site, data, days) {
    const s = data.site || site || {};
    const r = data.range || {};
    const prev = data.prev || {};
    const reportDays = Number(days) === 30 ? 30 : 7;
    const reportLabel = reportDays === 30 ? "近 30 天月报" : "近 7 天周报";
    const cmpLabel = reportDays === 30 ? "前 30 天" : "前 7 天";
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
    const goals = Array.isArray(r.goals) && r.goals.length ? r.goals : (r.goal ? [r.goal] : []);
    for (const g of goals) {
      metrics.push(["目标转化 · " + g.name, fmt(g.conversions || 0) + " 次", `转化率 ${(g.rate || 0).toFixed(1)}%${g.prevConversions ? ` · 上期 ${fmt(g.prevConversions)} 次` : ""}`]);
    }
    if (r.funnel) {
      metrics.push(["转化漏斗", `完成 ${fmt(r.funnel.completed || 0)} 次`, `整体转化率 ${(r.funnel.rate || 0).toFixed(1)}%${r.funnel.prevCompleted ? ` · 上期 ${fmt(r.funnel.prevCompleted)} 次` : ""}`]);
    }
    const top = (title, arr, nameFn) => {
      const list = (arr || []).slice(0, 5);
      if (!list.length) return { html: "", lines: [] };
      const rows = list.map(([k, v], i) => `<div class="weekly-row"><span>${i + 1}. ${esc(nameFn ? nameFn(k) : k)}</span><b>${fmt(v)}</b></div>`).join("");
      const lines = list.map(([k, v], i) => `  ${i + 1}. ${nameFn ? nameFn(k) : k}  ${v}`);
      return { html: `<div class="weekly-block"><h3>${title}</h3>${rows}</div>`, lines: [title + "：", ...lines] };
    };
    const pagePerf = (() => {
      const list = Array.isArray(r.pageStats) ? r.pageStats.slice(0, 5) : [];
      if (!list.length) return { html: "", lines: [] };
      const rows = list.map(([p, pv, sess, bounces, avgSec], i) => {
        const br = sess ? ((bounces / sess) * 100).toFixed(0) + "%" : "—";
        const stay = avgSec ? plainDur(avgSec) : "—";
        return `<div class="weekly-row"><span>${i + 1}. ${esc(labelOf(p))}</span><b>${fmt(pv)} · 跳出 ${br} · ${stay}</b></div>`;
      }).join("");
      const lines = list.map(([p, pv, sess, bounces, avgSec], i) => `  ${i + 1}. ${labelOf(p)}  浏览 ${pv} · 跳出 ${sess ? ((bounces / sess) * 100).toFixed(0) + "%" : "—"} · 停留 ${avgSec ? plainDur(avgSec) : "—"}`);
      return { html: `<div class="weekly-block"><h3>页面表现</h3>${rows}</div>`, lines: ["页面表现：", ...lines] };
    })();
    const digest = computeDigest(data);
    const blocks = [
      top("热门页面", r.pages, labelOf),
      pagePerf,
      top("来源", r.refs, prettySource),
      top("渠道归类", r.channels, channelName),
      top("推广渠道", r.campaigns),
      top("自定义事件", r.events),
      top("站内搜索词", r.search ? r.search.terms : []),
    ].filter((b) => b.html);

    const lines = [`${s.name || s.id || ""} · ${reportLabel}（${period}）`, ""];
    for (const [k, v, sub] of metrics) lines.push(`${k}：${v}${sub ? `（${sub}）` : ""}`);
    if (digest.length) {
      lines.push("", "数据解读：");
      for (const d of digest) lines.push(`· ${d.label}：${d.text}`);
    }
    for (const b of blocks) lines.push("", ...b.lines);
    const text = lines.join("\n");
    const html = `<div class="weekly">
      <p class="weekly-sub">${esc(s.name || s.id || "")} · ${reportLabel} · 统计区间 ${esc(period)}（对比${cmpLabel}）</p>
      <div class="weekly-metrics">${metrics.map(([k, v, sub]) => `<div class="weekly-metric"><small>${esc(k)}</small><b>${esc(v)}</b><span title="${esc(sub || "")}">${esc(sub || "")}</span></div>`).join("")}</div>
      ${digest.length ? `<div class="weekly-digest"><h3>数据解读</h3><ul>${digest.map((x) => `<li><span class="weekly-dg-tag ${x.tone}">${esc(x.label)}</span><span>${esc(x.text)}</span></li>`).join("")}</ul></div>` : ""}
      ${blocks.length ? `<div class="weekly-grid">${blocks.map((b) => b.html).join("")}</div>` : ""}
      <div class="modal-actions weekly-actions">
        ${state.token && s.webhookOn ? `<button class="btn btn-soft" type="button" id="reportPush">推送到 Webhook</button>` : ""}
        <button class="btn btn-soft" type="button" data-close="1">关闭</button>
        <button class="btn btn-primary" type="button" data-copy="${esc(text)}">复制${reportDays === 30 ? "月报" : "周报"}文字</button>
      </div>
    </div>`;
    return { html, text, label: reportLabel };
  }

  async function openWeeklyReport(site, days) {
    const d = Number(days) === 30 ? 30 : 7;
    const label = d === 30 ? "近 30 天月报" : "近 7 天周报";
    openModal(`${site.name || site.id} · ${label}`, `<div class="mini-tabs report-tabs" role="tablist" aria-label="报告周期">
        <button type="button" role="tab" data-report-days="7" aria-selected="${d === 7}" class="${d === 7 ? "active" : ""}">近 7 天周报</button>
        <button type="button" role="tab" data-report-days="30" aria-selected="${d === 30}" class="${d === 30 ? "active" : ""}">近 30 天月报</button>
      </div>
      <div id="weeklyBox"><div class="empty-mini">生成报告中…</div></div>`);
    $$("#modalBody [data-report-days]").forEach((b) => {
      b.addEventListener("click", () => {
        const nd = Number(b.getAttribute("data-report-days")) === 30 ? 30 : 7;
        if (nd === d) return;
        openWeeklyReport(site, nd);
      });
    });
    try {
      const demo = typeof isDemoRole === "function" && isDemoRole();
      const shareArg = state.siteReadOnly && !state.token ? state.shareToken : "";
      const opts = state.token && (!state.siteReadOnly || demo) ? { token: state.token } : {};
      const data = await api(statsUrl(site.id, d, true, shareArg), opts);
      const box = $("#weeklyBox");
      const report = buildWeeklyReport(site, data, d);
      if (box) box.innerHTML = report.html;
      const pushBtn = $("#reportPush");
      if (pushBtn) pushBtn.addEventListener("click", async () => {
        const old = pushBtn.textContent;
        pushBtn.disabled = true;
        pushBtn.textContent = "推送中…";
        try {
          await api("/api/admin", { method: "POST", token: state.token, body: { action: "hook.report", site: site.id, title: `${site.name || site.id} · ${report.label}`, text: report.text } });
          pushBtn.textContent = "已推送";
          toast("已推送到 Webhook");
        } catch (ex2) {
          pushBtn.disabled = false;
          pushBtn.textContent = old;
          toast(ex2.message || "推送失败，请检查 Webhook 配置");
        }
      });
    } catch (err) {
      const box = $("#weeklyBox");
      if (box) box.innerHTML = `<p class="form-error">${esc(err.message || "报告生成失败，请稍后再试。")}</p>`;
    }
  }

  /* ================= 接入指南 ================= */

  function renderGuide() {
    markNav("guide");
    const sites = state.token ? (state.sites || []) : [];
    const defaultId = sites.length ? sites[0].id : "你的站点编号";
    const snip = (id) => `<script defer src="${BASE}/t.js" data-site="${id}"><\/script>`;
    const eventSnip = `<button onclick="guanchao.track('复制代码')">复制代码</button>`;
    const declSnip = `<button data-gc-event="复制代码" data-gc-prop-lang="zh">复制代码</button>`;
    const selector = sites.length > 1
      ? `<label class="guide-pick"><span>站点</span><select id="guideSite" class="guide-select">${sites.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}（${esc(s.id)}）</option>`).join("")}</select></label>`
      : "";

    $("#view").innerHTML = `<div class="page-head">
        <div><h1 class="page-title">接入指南</h1><p class="page-sub">四步把观潮接到你的站点上，全程不用改后端。</p></div>
      </div>
      <div class="guide-wrap">
        <div class="guide-steps">
          <div class="card guide-step">
            <div class="step-head"><span class="step-no">1</span><h2>新建站点，拿到站点编号</h2></div>
            <p>到「站点」页新建站点，填写站点名称和允许的域名（例如 <span class="ic">tools.imotao.com</span>）。每个站点有一个短编号（例如 <span class="ic">tools</span>），统计脚本靠它区分数据；不想统计的页面（如 <span class="ic">/admin</span>）可以填进「忽略路径」。</p>
          </div>
          <div class="card guide-step">
            <div class="step-head"><span class="step-no">2</span><h2>把统计脚本放进网页</h2>${selector}</div>
            <p>把下面这段代码放到网页的 <span class="ic">&lt;/head&gt;</span> 前或 <span class="ic">&lt;/body&gt;</span> 前。<span class="ic">defer</span> 会让它异步加载，不阻塞首屏。</p>
            <div class="code-block">
              <pre id="guideSnip">${esc(snip(defaultId))}</pre>
              <button class="code-copy" type="button" data-copy="${esc(snip(defaultId))}" title="复制代码" aria-label="复制代码">${icon("copy")}</button>
            </div>
            <p class="muted" style="font-size:12.5px">脚本约 8.3 KB（terser 压缩后，gzip 传输约 3.4 KB），只统计 http / https 页面；本地 localhost、file:// 打开不会上报。</p>
          </div>
          <div class="card guide-step">
            <div class="step-head"><span class="step-no">3</span><h2>记录自定义事件（可选）</h2></div>
            <p>外链点击与常见文件下载（pdf、zip、docx 等）会由脚本自动记为事件，例如 <span class="ic">外链 · github.com</span>、<span class="ic">下载 · report.pdf</span>，不需要额外代码；给 script 标签加 <span class="ic">data-clicks="off"</span> 可关闭，给单个链接加 <span class="ic">data-no-track</span> 可跳过。</p>
            <p>想统计「复制代码」按钮被点了多少次，调用 <span class="ic">guanchao.track("事件名")</span> 即可，事件名 40 字以内；还可以传第二个参数附上最多 5 个属性，例如 <span class="ic">guanchao.track(&quot;复制代码&quot;, { lang: &quot;zh&quot; })</span>：</p>
            <div class="code-block">
              <pre>${esc(eventSnip)}</pre>
              <button class="code-copy" type="button" data-copy="${esc(eventSnip)}" title="复制代码" aria-label="复制代码">${icon("copy")}</button>
            </div>
            <p>也可以完全不写 JS：给任意元素加 <span class="ic">data-gc-event="事件名"</span>，点击时自动上报；还能用 <span class="ic">data-gc-prop-键="值"</span> 带最多 5 个属性：</p>
            <div class="code-block">
              <pre>${esc(declSnip)}</pre>
              <button class="code-copy" type="button" data-copy="${esc(declSnip)}" title="复制代码" aria-label="复制代码">${icon("copy")}</button>
            </div>
            <p class="muted" style="font-size:12.5px">单页应用里路由切换会自动补发浏览量，无需额外代码；最近会话弹窗里也能看到每次会话中发生的自定义事件。</p>
          </div>
          <div class="card guide-step">
            <div class="step-head"><span class="step-no">4</span><h2>打开看板确认</h2></div>
            <p>新建站点后会自动进入该站点的接入页：空数据时看板会显示接入代码与「等待首条数据」自检，每 4 秒自动检测一次，也可以点「立即检测」。收到第一条访问后会自动切换到看板。</p>
            <p>如果一直提示还没有数据，先看接入页里的排查清单：脚本是否被广告拦截插件挡住、允许域名是否与实际访问域名一致（<span class="ic">www.</span> 前缀最容易漏）、浏览器是否开启 Do Not Track、页面是否被「忽略路径」排除。服务端会拒绝不在白名单里的域名，而浏览器端不会弹出报错。</p>
          </div>
        </div>
        <aside class="guide-side">
          <div class="card">
            <h2>${icon("check")}采集了什么</h2>
            <ul>
              <li>${icon("check")}<span>页面路径（自动去掉 utm 等跟踪参数）与页面标题（最多 80 字，用于页面排行显示）</span></li>
              <li>${icon("check")}<span>来源域名（站外引荐，站内跳转不算）</span></li>
              <li>${icon("check")}<span>推广渠道（链接里的 utm_source / utm_medium / utm_campaign）</span></li>
              <li>${icon("check")}<span>设备类型、浏览器、操作系统（按浏览器标识判断）、浏览器语言与屏幕宽度档位</span></li>
              <li>${icon("check")}<span>访问时间（以服务器时间为准）</span></li>
              <li>${icon("check")}<span>国家或地区（平台提供时）</span></li>
              <li>${icon("check")}<span>自定义事件名与事件属性（含自动记录的外链点击、文件下载）</span></li>
              <li>${icon("check")}<span>页面滚动深度、可见阅读时长与加载性能（首屏 LCP、首次内容绘制 FCP、TTFB、布局偏移 CLS，仅用于分布统计）</span></li>
            </ul>
            <p class="privacy-note">完整采集字段、访客标识 HMAC 公式、按月作用域边界、存储位置与保留期见 <a class="privacy-link" href="./privacy.html" target="_blank" rel="noopener">数据处理说明</a>。</p>
          </div>
          <div class="card">
            <h2>${icon("shield")}不采集什么</h2>
            <ul>
              <li class="off">${icon("shield")}<span>不用 Cookie，不写浏览器本地存储</span></li>
              <li class="off">${icon("shield")}<span>不保存访客原始 IP（原始 IP 只参与按年月作用域的 HMAC 与内存限流，随后丢弃）</span></li>
              <li class="off">${icon("shield")}<span>不记录鼠标轨迹、不录屏、不跨站追踪</span></li>
              <li class="off">${icon("shield")}<span>访客开启「请勿追踪」时不上报；同月内可跨天去重，次月自动换新，旧哈希保留至保留期结束</span></li>
            </ul>
          </div>
          <div class="card">
            <h2>${icon("wave")}小提示</h2>
            <ul>
              <li>${icon("check")}<span>站点页的复制按钮能直接拿到接入代码</span></li>
              <li>${icon("check")}<span>打开「公开看板」后可以把看板地址分享给别人</span></li>
              <li>${icon("check")}<span>数据按自然日切分，历史明细会自动汇总成日统计</span></li>
              <li>${icon("check")}<span>站点设置里可以填转化目标、页面别名、忽略路径、事件标注与异常提醒 Webhook；看板上可以设置转化漏斗；脚本错误会自动汇总到看板（可在 script 标签加 data-release / data-environment 标注版本与环境）</span></li>
              <li>${icon("check")}<span>看板右上角可以选自定义日期区间、生成带 utm 参数的推广链接；总览页有跨站点趋势与站点排行</span></li>
              <li>${icon("check")}<span>看板顶部有实时动态（近 30 分钟每分钟浏览与正在浏览的页面）；访问趋势可开启「对比上期」</span></li>
              <li>${icon("check")}<span>来源卡片支持按搜索引擎 / 社交媒体 / 付费推广等渠道归类；可设置最多 5 个转化目标并查看完成来源</span></li>
              <li>${icon("check")}<span>看板还提供页面表现（跳出率 / 平均停留）、趋势指标切换、浏览路径、活跃时段热力图、内容阅读、加载性能、慢页面与回访留存</span></li>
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
            <div class="step-head"><span class="step-no">1</span><h2>登录账号</h2></div>
            <p>当前账号：<span class="ic">${esc(user)}</span></p>
            <p class="muted" style="font-size:12.5px">登录有效期为 7 天；修改密码后，其他设备上的登录状态会立即失效。</p>
          </div>
          <div class="card guide-step">
            <div class="step-head"><span class="step-no">2</span><h2>修改密码</h2></div>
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
          <div class="card guide-step">
            <div class="step-head"><span class="step-no">3</span><h2>两步验证</h2></div>
            <div id="totpBox"><p class="muted" style="font-size:12.5px">读取两步验证状态…</p></div>
          </div>
          <div class="card guide-step">
            <div class="step-head"><span class="step-no">4</span><h2>最近登录</h2></div>
            <div id="loginLogBox"><p class="muted" style="font-size:12.5px">读取登录记录…</p></div>
          </div>
        </div>
        <aside class="guide-side">
          <div class="card">
            <h2>${icon("shield")}安全提示</h2>
            <ul>
              <li>${icon("check")}<span>密码只保存为加盐哈希，任何页面和接口都读不回原文</span></li>
              <li>${icon("check")}<span>登录状态 7 天有效，修改密码后其他设备立即失效</span></li>
              <li>${icon("check")}<span>忘记密码：EdgeOne Makers 在 Blob 存储删除 <span class="ic">meta/auth.json</span>；Docker / 自托管删除数据卷里的 <span class="ic">meta/auth.json</span> 并重启容器，然后重新设置。已统计的数据不受影响</span></li>
              <li>${icon("check")}<span>可开启两步验证（TOTP），用手机验证器生成 6 位动态码</span></li>
            </ul>
          </div>
          <div class="card">
            <h2>${icon("shield")}数据与隐私</h2>
            <ul>
              <li>${icon("check")}<span>访客侧无 Cookie、原始 IP 不落库；访客标识按年月作用域做 HMAC，同月内可跨天去重，次月换新</span></li>
              <li>${icon("check")}<span>数据保留期在站点设置里配置（默认永久保留）；过期数据在读取看板或保存设置时清理</span></li>
            </ul>
            <p class="privacy-note">采集字段、HMAC 公式、跨天关联边界、存储与删除方式见 <a class="privacy-link" href="./privacy.html" target="_blank" rel="noopener">数据处理说明</a>。</p>
          </div>
          <div class="card">
            <h2>${icon("logout")}退出登录</h2>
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
    state.totpSetup = null;
    loadTotpState();
    loadLoginLogs();
  }

  async function loadLoginLogs() {
    const box = $("#loginLogBox");
    if (!box) return;
    try {
      const res = await api("/api/auth", { method: "POST", token: state.token, body: { action: "login-log" } });
      const list = Array.isArray(res.logins) ? res.logins : [];
      if (!list.length) {
        box.innerHTML = `<p class="muted" style="font-size:12.5px">暂无登录记录：下次登录后会在这里显示时间、结果与设备。</p>`;
        return;
      }
      const viaText = { password: "密码", totp: "动态码", recovery: "恢复码" };
      box.innerHTML = `<div class="log-list">${list.map((x) => {
        const dt = new Date(x.t);
        const valid = !Number.isNaN(dt.getTime());
        const when = valid ? `${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())} ${pad2(dt.getHours())}:${pad2(dt.getMinutes())}` : "—";
        const dev = [BROWSER_NAMES[x.b] || x.b || "", OS_NAMES[x.o] || x.o || ""].filter(Boolean).join(" · ");
        return `<div class="log-row">
            <span class="log-time">${when}</span>
            <span class="${x.ok ? "log-ok" : "log-bad"}">${x.ok ? "成功" : "失败"}</span>
            <span class="log-via">${esc(viaText[x.via] || x.via || "密码")}</span>
            <span class="log-dev" title="${esc(dev || "未知设备")}">${esc(dev || "未知设备")}</span>
            ${x.ok ? "" : `<span class="log-note">${esc(x.note || "登录失败")}</span>`}
          </div>`;
      }).join("")}</div>
      <p class="ps-note">保留最近 20 次登录尝试（含失败），最新在上；只记录时间、结果、验证方式与浏览器 / 系统，不记录 IP 地址。</p>`;
    } catch (err) {
      box.innerHTML = `<p class="muted" style="font-size:12.5px">读取登录记录失败，请稍后刷新重试。</p>`;
    }
  }

  async function loadTotpState() {
    let on = false;
    let left = 0;
    try {
      const res = await api("/api/auth", { method: "POST", body: { action: "status" } });
      on = !!res.totp;
      left = Number(res.recoveryLeft) || 0;
    } catch (err) {
      on = false;
    }
    state.totpLeft = left;
    if (!on) state.totpRecovery = null;
    renderTotpBox(on);
  }

  function renderTotpBox(on) {
    const box = $("#totpBox");
    if (!box) return;
    const showMsg = (text) => {
      const m = $("#totpMsg");
      if (m) { m.textContent = text; m.hidden = false; }
    };
    // 刚开启或重新生成后：一次性展示恢复码（离开本页后不再显示原文）
    if (state.totpRecovery && state.totpRecovery.length) {
      const codes = state.totpRecovery.slice();
      box.innerHTML = `<p class="totp-state">${icon("check")} 恢复码已生成，请立即保存：每个恢复码只能使用一次，离开本页后不再显示。</p>
        <div class="totp-codes" id="totpCodes">${codes.map((c) => `<code>${esc(c)}</code>`).join("")}</div>
        <div class="settings-actions">
          <button class="btn btn-soft btn-sm" type="button" id="totpRecoveryCopy">${icon("copy")}<span>复制全部</span></button>
          <button class="btn btn-primary btn-sm" type="button" id="totpRecoveryDone">我已保存</button>
        </div>
        <p class="muted" style="font-size:12.5px">忘记带手机无法接收动态码时，在登录页「动态验证码」处输入其中一个恢复码即可登录。</p>`;
      const cp = $("#totpRecoveryCopy");
      if (cp) cp.addEventListener("click", async () => {
        const ok = await copyText(codes.join("\n"));
        toast(ok ? "恢复码已复制" : "复制失败，请手动选择复制");
      });
      const dn = $("#totpRecoveryDone");
      if (dn) dn.addEventListener("click", () => {
        state.totpRecovery = null;
        renderTotpBox(on);
      });
      return;
    }
    if (on) {
      box.innerHTML = `<p class="totp-state">${icon("check")} 两步验证已开启：登录时除账号密码外，还需输入手机验证器里的 6 位动态码。</p>
        <p class="totp-state">${icon("check")} 备用恢复码：${state.totpLeft ? `剩余 ${state.totpLeft} 个` : "未生成或已用完"}（忘记带手机时可在登录页输入恢复码登录）。</p>
        <div class="settings-actions"><button type="button" class="btn btn-soft btn-sm" id="totpRegenBtn">重新生成恢复码</button></div>
        <form id="totpRecoveryForm" class="settings-form" novalidate hidden>
          <label class="field" for="totpRecoverPwd"><span class="field-label">当前密码</span><input id="totpRecoverPwd" type="password" autocomplete="current-password" placeholder="输入当前密码后生成新的恢复码（旧的会全部作废）"></label>
          <div class="settings-actions"><button type="submit" class="btn btn-primary btn-sm" id="totpRecoverBtn">生成新恢复码</button><button type="button" class="btn btn-soft btn-sm" id="totpRecoverCancel">取消</button></div>
        </form>
        <form id="totpDisableForm" class="settings-form" novalidate>
          <label class="field" for="totpDisablePwd"><span class="field-label">当前密码</span><input id="totpDisablePwd" type="password" autocomplete="current-password" placeholder="输入当前密码后关闭两步验证"></label>
          <div class="settings-actions"><button type="submit" class="btn btn-soft" id="totpDisableBtn">关闭两步验证</button></div>
        </form>
        <p id="totpMsg" class="form-error" role="alert" hidden></p>`;
      const regenBtn = $("#totpRegenBtn");
      const recForm = $("#totpRecoveryForm");
      if (regenBtn && recForm) regenBtn.addEventListener("click", () => {
        recForm.hidden = !recForm.hidden;
        if (!recForm.hidden) { const inp = $("#totpRecoverPwd"); if (inp) inp.focus(); }
      });
      const recCancel = $("#totpRecoverCancel");
      if (recCancel && recForm) recCancel.addEventListener("click", () => { recForm.hidden = true; });
      if (recForm) recForm.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        const pwdEl = $("#totpRecoverPwd");
        const pwd = pwdEl ? pwdEl.value : "";
        if (!pwd) { showMsg("请输入当前密码。"); return; }
        const rb = $("#totpRecoverBtn");
        if (rb) { rb.disabled = true; rb.textContent = "生成中…"; }
        try {
          const res = await api("/api/auth", { method: "POST", token: state.token, body: { action: "totp-recovery", password: pwd } });
          state.totpRecovery = Array.isArray(res.recovery) ? res.recovery : null;
          state.totpLeft = state.totpRecovery ? state.totpRecovery.length : 0;
          toast("恢复码已重新生成");
          renderTotpBox(true);
        } catch (ex) {
          if (rb) { rb.disabled = false; rb.textContent = "生成新恢复码"; }
          if (ex.status === 401) { clearToken(); showLogin("登录已过期，请重新登录。"); return; }
          showMsg(ex.message || "生成失败，请稍后再试。");
        }
      });
      const f = $("#totpDisableForm");
      if (f) f.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        const pwd = $("#totpDisablePwd").value;
        if (!pwd) { showMsg("请输入当前密码。"); return; }
        const btn = $("#totpDisableBtn");
        btn.disabled = true;
        btn.textContent = "正在关闭…";
        try {
          await api("/api/auth", { method: "POST", token: state.token, body: { action: "totp-disable", password: pwd } });
          state.totpSetup = null;
          state.totpRecovery = null;
          state.totpLeft = 0;
          toast("两步验证已关闭");
          renderTotpBox(false);
        } catch (ex) {
          btn.disabled = false;
          btn.textContent = "关闭两步验证";
          if (ex.status === 401) { clearToken(); showLogin("登录已过期，请重新登录。"); return; }
          showMsg(ex.message || "关闭失败，请稍后再试。");
        }
      });
      return;
    }
    if (state.totpSetup && state.totpSetup.secret) {
      const { secret, uri } = state.totpSetup;
      box.innerHTML = `<p>用手机上的验证器（Google Authenticator、Microsoft Authenticator、腾讯身份验证器等）手动添加账号，或打开下面的链接：</p>
        <div class="totp-secret"><span class="field-label">密钥（手动输入）</span><code id="totpSecret">${esc(secret)}</code><button class="btn btn-ghost btn-sm" type="button" id="totpCopy">复制</button></div>
        <p class="muted" style="font-size:12.5px"><a href="${esc(uri)}">在验证器应用中打开</a> · 账号名 ${esc(state.user || "admin")} · 每 30 秒刷新一次动态码</p>
        <form id="totpEnableForm" class="settings-form" novalidate>
          <label class="field" for="totpCode"><span class="field-label">输入验证器里的 6 位动态码</span><input id="totpCode" type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="例如 123456"></label>
          <div class="settings-actions"><button type="submit" class="btn btn-primary" id="totpEnableBtn">确认开启</button><button type="button" class="btn btn-soft" id="totpCancelBtn">取消</button></div>
        </form>
        <p id="totpMsg" class="form-error" role="alert" hidden></p>`;
      const copyBtn = $("#totpCopy");
      if (copyBtn) copyBtn.addEventListener("click", async () => {
        const ok = await copyText(secret);
        toast(ok ? "密钥已复制" : "复制失败，请手动选择复制");
      });
      const cancelBtn = $("#totpCancelBtn");
      if (cancelBtn) cancelBtn.addEventListener("click", () => { state.totpSetup = null; loadTotpState(); });
      const ef = $("#totpEnableForm");
      if (ef) ef.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        const code = $("#totpCode").value.replace(/\s+/g, "");
        if (!/^\d{6}$/.test(code)) { showMsg("请输入验证器里的 6 位数字。"); return; }
        const btn = $("#totpEnableBtn");
        btn.disabled = true;
        btn.textContent = "正在开启…";
        try {
          const res = await api("/api/auth", { method: "POST", token: state.token, body: { action: "totp-enable", totpCode: code } });
          state.totpSetup = null;
          state.totpRecovery = Array.isArray(res.recovery) ? res.recovery : null;
          state.totpLeft = state.totpRecovery ? state.totpRecovery.length : 0;
          toast("两步验证已开启");
          renderTotpBox(true);
        } catch (ex) {
          btn.disabled = false;
          btn.textContent = "确认开启";
          showMsg(ex.message || "开启失败，请稍后再试。");
        }
      });
      return;
    }
    box.innerHTML = `<p>开启后，登录时除账号密码外还要输入验证器生成的 6 位动态码；验证器可以是 Google Authenticator、Microsoft Authenticator、腾讯身份验证器等，不需要短信或邮件。</p>
      <div class="settings-actions"><button class="btn btn-primary" type="button" id="totpSetupBtn">开启两步验证</button></div>
      <p id="totpMsg" class="form-error" role="alert" hidden></p>`;
    const sb = $("#totpSetupBtn");
    if (sb) sb.addEventListener("click", async () => {
      sb.disabled = true;
      sb.textContent = "正在生成密钥…";
      try {
        const res = await api("/api/auth", { method: "POST", token: state.token, body: { action: "totp-setup" } });
        state.totpSetup = { secret: res.secret, uri: res.uri };
        renderTotpBox(false);
      } catch (ex) {
        sb.disabled = false;
        sb.textContent = "开启两步验证";
        if (ex.status === 401) { clearToken(); showLogin("登录已过期，请重新登录。"); return; }
        showMsg(ex.message || "生成密钥失败，请稍后再试。");
      }
    });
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
    rows.push(["站点", s.name || s.id || "", "站点编号", s.id || "", "统计周期", data.from && data.to ? `${data.from} ~ ${data.to}（${data.days} 天）` : data.days === 1 ? "今日" : "近 " + data.days + " 天", "导出时间", new Date().toLocaleString("zh-CN", { hour12: false })]);
    if (data.cmp) rows.push(["对比区间", `${data.cmpFrom} ~ ${data.cmpTo}（${data.prevDays || 0} 天）`]);
    if (r.goal && !Array.isArray(r.goals)) rows.push(["转化目标", r.goal.name, "转化次数", r.goal.conversions, "转化率", (r.goal.rate || 0).toFixed(1) + "%"]);
    const labelOf = (k) => {
      const alias = s.labels && s.labels[k];
      const title = r.titles && r.titles[k];
      if (alias) return alias + "（" + k + "）";
      if (title && title !== k) return title + "（" + k + "）";
      return k;
    };
    const csvGoals = Array.isArray(r.goals) && r.goals.length ? r.goals : (r.goal ? [r.goal] : []);
    if (csvGoals.length) {
      rows.push(["转化目标", "转化次数", "转化率", "上期次数", "主要来源"]);
      for (const g of csvGoals) {
        const src = Array.isArray(g.sources) && g.sources.length ? g.sources.map(([ref, n]) => `${prettySource(ref)} ${n}`).join("；") : "";
        rows.push([labelOf(g.name), g.conversions, (g.rate || 0).toFixed(1) + "%", g.prevConversions || 0, src]);
      }
    }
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
    if (Array.isArray(r.pageGroups) && r.pageGroups.length) {
      rows.push(["页面分组", "浏览", "入口", "退出", "最大页面", "最大页面浏览"]);
      for (const [gname, gpv, gentries, gexits, gtop, gtopPv] of r.pageGroups) rows.push([gname, gpv, gentries, gexits, labelOf(gtop), gtopPv]);
      rows.push([]);
    }
    block("热门页面", "pages", labelOf);
    block("入口页面", "entries", labelOf);
    block("退出页面", "exits", labelOf);
    if (Array.isArray(r.pageStats) && r.pageStats.length) {
      rows.push(["页面表现", "浏览量", "访问次数", "跳出率", "平均停留"]);
      for (const [p, pv, sess, bounces, avgSec] of r.pageStats) {
        rows.push([labelOf(p), pv, sess, sess ? ((bounces / sess) * 100).toFixed(1) + "%" : "", avgSec ? plainDur(avgSec) : ""]);
      }
      rows.push([]);
    }
    block("来源", "refs", prettySource);
    block("渠道归类（按访问次数）", "channels", channelName);
    if (r.ai && r.ai.pv) {
      rows.push(["AI 引流", "浏览量", r.ai.pv]);
      rows.push(["AI 来源", "浏览量"]);
      for (const [k, v] of r.ai.sources || []) rows.push([prettySource(k), v]);
      rows.push(["AI 落地页", "浏览量"]);
      for (const [p, v] of r.ai.pages || []) rows.push([labelOf(p), v]);
      rows.push([]);
    }
    if (r.segments) {
      const segCsv = (title, arr, nameFn) => {
        if (!Array.isArray(arr) || !arr.length) return;
        rows.push([title, "浏览", "访问次数", "跳出率", "平均停留（秒）", "页/次"]);
        for (const [k, pv, sess, bounces, dur] of arr) rows.push([nameFn ? nameFn(k) : k, pv, sess, sess ? ((bounces / sess) * 100).toFixed(1) + "%" : "", sess ? Math.round(dur / sess) : 0, sess ? (pv / sess).toFixed(1) : "0"]);
        rows.push([]);
      };
      segCsv("分群表现 · 按设备", r.segments.devices, (k) => DEVICE_NAMES[k] || k);
      segCsv("分群表现 · 按渠道", r.segments.channels, channelName);
    }
    block("推广渠道", "campaigns");
    if (Array.isArray(r.utms) && r.utms.length) {
      rows.push(["推广明细"]);
      rows.push(["来源", "媒介", "活动", "浏览量", "主要落地页"]);
      for (const [src, med, camp, n, land] of r.utms) rows.push([src, med, camp, n, land ? labelOf(land) : ""]);
      rows.push([]);
    }
    block("设备", "devices", (k) => DEVICE_NAMES[k] || k);
    block("浏览器", "browsers", (k) => BROWSER_NAMES[k] || k);
    block("操作系统", "os", (k) => OS_NAMES[k] || k);
    block("语言", "languages", langName);
    block("屏幕尺寸", "screens", (k) => SCREEN_NAMES[k] || k);
    block("地区", "countries", countryName);
    block("自定义事件", "events");
    if (r.search && r.search.n) {
      rows.push(["站内搜索词", "搜索次数"]);
      for (const [k, v] of r.search.terms || []) rows.push([k, v]);
      rows.push([]);
    }
    block("事件属性", "props");
    block("脚本错误", "errors");
    block("错误页面", "errorPages", labelOf);
    if (r.frust && r.frust.rage) {
      rows.push(["体验信号 · 连续快速点击", "次数"]);
      for (const [k, v] of r.frust.els || []) rows.push([k, v]);
      rows.push(["体验信号 · 所在页面", "次数"]);
      for (const [p, v] of r.frust.pages || []) rows.push([labelOf(p), v]);
      rows.push([]);
    }
    const csvOutEvents = Array.isArray(r.events) ? r.events : [];
    const csvOut = csvOutEvents.filter(([k]) => k.indexOf("外链 · ") === 0).map(([k, v]) => [k.slice(5), v]);
    const csvDl = csvOutEvents.filter(([k]) => k.indexOf("下载 · ") === 0).map(([k, v]) => [k.slice(5), v]);
    if (csvOut.length) {
      rows.push(["外链点击", "次数"]);
      for (const [k, v] of csvOut) rows.push([k, v]);
      rows.push([]);
    }
    if (csvDl.length) {
      rows.push(["文件下载", "次数"]);
      for (const [k, v] of csvDl) rows.push([k, v]);
      rows.push([]);
    }
    if (r.funnel && Array.isArray(r.funnel.steps)) {
      rows.push(["转化漏斗", "到达次数", "到达率", "较上一步流失"]);
      r.funnel.steps.forEach((st, i) => rows.push([`${i + 1}. ` + labelOf(st.step), st.count, (st.rate || 0).toFixed(1) + "%", i > 0 ? (st.drop || 0).toFixed(1) + "%" : ""]));
      rows.push(["完整完成", r.funnel.completed || 0, "整体转化率 " + (r.funnel.rate || 0).toFixed(1) + "%"]);
      if (Array.isArray(r.funnel.sources) && r.funnel.sources.length) {
        rows.push(["完成来源", "完成会话数"]);
        for (const [ref, n] of r.funnel.sources) rows.push([prettySource(ref), n]);
      }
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
    if (Array.isArray(r.visitDays) && r.visitDays.some((v) => Number(v) > 0)) {
      rows.push(["访客到访天数", "访客数"]);
      ["1 天", "2–3 天", "4–7 天", "8 天以上"].forEach((label, i) => rows.push([label, r.visitDays[i] || 0]));
      rows.push([]);
    }
    if (Array.isArray(r.returnGaps) && r.returnGaps.some((v) => Number(v) > 0)) {
      rows.push(["访客回访间隔（相邻两次到访的天数）", "次数"]);
      ["次日", "2–3 天", "4–7 天", "8–14 天", "15 天以上"].forEach((label, i) => rows.push([label, r.returnGaps[i] || 0]));
      rows.push([]);
    }
    if (r.read) {
      rows.push(["内容阅读", "平均读完", (r.read.avgDepth || 0) + "%", "平均阅读（秒）", r.read.avgSec || 0, "样本", r.read.n || 0]);
      distCsv("滚动深度分布", ["25% 以下", "25–50%", "50–75%", "75–99%", "读完 100%"], r.read.sdHist);
      distCsv("阅读时长分布", ["10 秒内", "10–30 秒", "30–60 秒", "1–3 分钟", "3 分钟以上"], r.read.edHist);
      if (Array.isArray(r.read.pages) && r.read.pages.length) {
        rows.push(["页面阅读", "平均阅读（秒）", "平均读完", "样本"]);
        for (const [p, n, sec, depth] of r.read.pages) rows.push([labelOf(p), sec, depth + "%", n]);
        rows.push([]);
      }
    }
    if (r.perf) {
      rows.push(["加载性能", "首屏 LCP（毫秒）", r.perf.lcp || 0, "首次内容绘制 FCP（毫秒）", r.perf.fcp || 0, "首字节 TTFB（毫秒）", r.perf.ttfb || 0, "CLS", r.perf.cls || 0, "完整加载（毫秒）", r.perf.load || 0, "样本", r.perf.n || 0]);
      distCsv("首屏 LCP 分布", ["1.5 秒内", "1.5–2.5 秒", "2.5–4 秒", "4–6 秒", "6 秒以上"], r.perf.lcpHist);
      distCsv("首次内容绘制 FCP 分布", ["1.8 秒内", "1.8–3 秒", "3–4 秒", "4 秒以上"], r.perf.fcpHist);
      if (Array.isArray(r.perf.pages) && r.perf.pages.length) {
        rows.push(["页面加载性能", "LCP（毫秒）", "TTFB（毫秒）", "样本"]);
        for (const [p, n, lcp, ttfb] of r.perf.pages) rows.push([labelOf(p), lcp, ttfb, n]);
        rows.push([]);
      }
    }
    if (Array.isArray(data.notes) && data.notes.length) {
      rows.push(["事件标注", "日期", "内容"]);
      for (const n of data.notes) rows.push([n.t, n.d, ""]);
      rows.push([]);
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
      a.download = `guanchao-${s.id || "site"}-${data.from && data.to ? data.from + "_" + data.to : (data.days || 0) + "d"}-${data.today || ""}.csv`;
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
