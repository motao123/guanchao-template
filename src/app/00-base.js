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

