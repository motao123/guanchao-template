(function () {
  var w = window, d = document;
  if (w.__guanchaoLoaded) return;
  w.__guanchaoLoaded = 1;

  var s = d.currentScript;
  if (!s) {
    var all = d.getElementsByTagName("script");
    for (var i = all.length - 1; i >= 0; i--) {
      if (/\/t\.js(\?|$)/.test(all[i].src || "")) { s = all[i]; break; }
    }
  }
  if (!s) return;
  var site = s.getAttribute("data-site");
  if (!site) return;
  var host = s.getAttribute("data-host");
  if (!host) {
    var m = /^(https?:\/\/[^\/]+)/.exec(s.src || "");
    if (!m) return;
    host = m[1];
  }
  var endpoint = host + "/api/collect";

  // 脚本错误标注版本与环境：script 标签上可加 data-release / data-environment（例如 v1.2.3 / production）
  function attrText(name, max) {
    var v = "";
    try { v = String(s.getAttribute(name) || ""); } catch (err) {}
    return v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
  }
  var release = attrText("data-release", 20);
  var envName = attrText("data-environment", 16);

  var nav = w.navigator || {};
  var loc = w.location || {};
  var lang = "";
  try { lang = String(nav.language || (nav.languages && nav.languages[0]) || ""); } catch (err) {}
  var screenW = 0;
  try { screenW = Math.round((w.screen && w.screen.width) || w.innerWidth || 0); } catch (err) {}
  if (s.getAttribute("data-dnt") !== "off") {
    if (nav.doNotTrack === "1" || w.doNotTrack === "1" || nav.msDoNotTrack === "1") return;
  }
  var hn = loc.hostname || "";
  if (!hn || hn === "localhost" || hn === "127.0.0.1" || hn === "::1" || /^\[?::1\]?$/.test(hn) || /\.local$/.test(hn)) return;
  if (loc.protocol !== "http:" && loc.protocol !== "https:") return;

  var lastPath = "";
  var perfPath = (loc.pathname || "/") + (loc.search || "");

  function send(kind, name, isSpa, props, extra, path) {
    try {
      var tz = "";
      try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (err) {}
      var payload = {
        s: site,
        k: kind,
        e: name || "",
        p: path || ((loc.pathname || "/") + (loc.search || "")),
        r: isSpa ? "" : (d.referrer || ""),
        z: tz
      };
      // 页面标题：给看板的页面排行显示可读名称（最多 80 字，服务端还会再清洗）
      if (kind === "p") {
        var ti = String(d.title || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 80);
        if (ti) payload.ti = ti;
        // 浏览器语言与屏幕宽度（服务端只保存语言标签与宽度档位，用于语言 / 屏幕尺寸分布）
        if (lang) payload.lg = lang;
        if (screenW > 0) payload.sw = screenW;
      }
      if (props) payload.a = props;
      if (extra) {
        for (var k in extra) {
          if (Object.prototype.hasOwnProperty.call(extra, k)) payload[k] = extra[k];
        }
      }
      var body = JSON.stringify(payload);
      if (nav.sendBeacon && !isSpa) {
        var blob = new Blob([body], { type: "text/plain;charset=UTF-8" });
        if (nav.sendBeacon(endpoint, blob)) return;
      }
      if (w.fetch) {
        w.fetch(endpoint, {
          method: "POST",
          body: body,
          headers: { "Content-Type": "text/plain;charset=UTF-8" },
          keepalive: true,
          mode: isSpa ? "cors" : "no-cors",
          credentials: "omit"
        }).catch(function () {});
      }
    } catch (err) {}
  }

  /* ---------- 内容阅读（滚动深度 / 可见阅读时长）与加载性能 ---------- */
  var pageSent = false;
  var engagedMs = 0;
  var visibleSince = d.visibilityState === "hidden" ? 0 : Date.now();
  var depth = 0;
  var scrollTick = 0;

  function curDepth() {
    try {
      var doc = d.documentElement, body = d.body || doc;
      var top = w.pageYOffset || doc.scrollTop || body.scrollTop || 0;
      var vh = w.innerHeight || doc.clientHeight || 0;
      var full = Math.max(body.scrollHeight || 0, doc.scrollHeight || 0);
      if (full <= vh + 4) return 100;
      var pct = Math.round(((top + vh) / full) * 100);
      return pct < 0 ? 0 : pct > 100 ? 100 : pct;
    } catch (err) { return 0; }
  }
  function takeEngaged() {
    if (visibleSince) { engagedMs += Date.now() - visibleSince; visibleSince = Date.now(); }
    return engagedMs;
  }
  // 每次页面浏览只上报一次阅读数据：切到后台、离开页面或 SPA 切换路由前
  function flushRead(isSpa, path) {
    if (pageSent) return;
    pageSent = true;
    var sec = Math.round(takeEngaged() / 1000);
    var sd = curDepth();
    if (sd > depth) depth = sd;
    send("g", "", isSpa, null, { sd: depth, ed: sec > 1800 ? 1800 : sec < 0 ? 0 : sec }, path);
  }
  function resetRead() {
    pageSent = false;
    engagedMs = 0;
    depth = 0;
    visibleSince = d.visibilityState === "hidden" ? 0 : Date.now();
  }

  var lcpVal = 0;
  var clsVal = 0;
  var perfSent = false;
  try {
    if (w.PerformanceObserver) {
      new w.PerformanceObserver(function (list) {
        var es = list.getEntries(), e = es[es.length - 1];
        if (e) lcpVal = Math.round(e.startTime || 0);
      }).observe({ type: "largest-contentful-paint", buffered: true });
    }
  } catch (err) {}
  try {
    if (w.PerformanceObserver) {
      new w.PerformanceObserver(function (list) {
        var es = list.getEntries();
        for (var i = 0; i < es.length; i++) if (!es[i].hadRecentInput) clsVal += es[i].value || 0;
      }).observe({ type: "layout-shift", buffered: true });
    }
  } catch (err) {}
  // 每次页面加载上报一次加载性能：load 后 1.5 秒、切到后台或离开页面时（取最早的一次）
  function flushPerf() {
    if (perfSent) return;
    try {
      var perf = w.performance;
      if (!perf || !perf.getEntriesByType) return;
      var list = perf.getEntriesByType("navigation");
      var n = list && list[0];
      if (!n || !(n.responseStart > 0)) return;
      perfSent = true;
      var dcl = Math.round(n.domContentLoadedEventEnd || 0);
      var extra = {
        ttfb: Math.round(n.responseStart),
        dcl: dcl,
        load: Math.round(n.loadEventEnd > 0 ? n.loadEventEnd : dcl),
        cls: Math.round(clsVal * 1000) / 1000
      };
      var fcpVal = 0;
      try {
        var paints = perf.getEntriesByType("paint") || [];
        for (var pi = 0; pi < paints.length; pi++) {
          if (paints[pi] && paints[pi].name === "first-contentful-paint") fcpVal = Math.round(paints[pi].startTime || 0);
        }
      } catch (err2) {}
      if (fcpVal > 0) extra.fcp = fcpVal;
      if (lcpVal > 0) extra.lcp = lcpVal;
      send("v", "", false, null, extra, perfPath);
    } catch (err) {}
  }
  function onScroll() {
    if (scrollTick) return;
    scrollTick = setTimeout(function () {
      scrollTick = 0;
      var p = curDepth();
      if (p > depth) depth = p;
    }, 200);
  }
  w.addEventListener("scroll", onScroll, { passive: true });
  d.addEventListener("visibilitychange", function () {
    if (d.visibilityState === "hidden") {
      flushRead(false);
      if (d.readyState === "complete") flushPerf();
      visibleSince = 0;
    }
  });
  w.addEventListener("pagehide", function () {
    flushRead(false);
    flushPerf();
  });
  if (d.readyState === "complete") setTimeout(flushPerf, 1500);
  else w.addEventListener("load", function () { setTimeout(flushPerf, 1500); });

  function pageview(isSpa) {
    var cur = (loc.pathname || "/") + (loc.search || "");
    if (isSpa) {
      if (cur === lastPath) return;
      lastPath = cur;
      resetRead();
    } else {
      lastPath = cur;
    }
    send("p", "", !!isSpa);
  }

  pageview(false);

  /* ---------- 脚本错误：只记录错误信息与所在页面（不含堆栈），每次加载最多 5 条 ---------- */
  var errCount = 0;
  var errSeen = {};
  function sendError(msg) {
    if (errCount >= 5) return;
    var text = String(msg == null ? "" : msg).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
    if (!text || errSeen[text]) return;
    errSeen[text] = 1;
    errCount++;
    var extra = { m: text };
    if (release) extra.rel = release;
    if (envName) extra.env = envName;
    send("x", "", false, null, extra);
  }
  w.addEventListener("error", function (ev) {
    try {
      if (ev && ev.message) sendError(ev.message);
    } catch (err) {}
  });
  w.addEventListener("unhandledrejection", function (ev) {
    try {
      var r = ev && ev.reason;
      sendError("未处理的 Promise 拒绝 · " + (r && r.message ? r.message : String(r || "")));
    } catch (err) {}
  });

  // 外链与文件下载：点击时自动记为事件，可用 data-clicks="off" 关闭；单个链接可加 data-no-track 跳过
  var DOWNLOAD_RE = /\.(pdf|zip|rar|7z|gz|tgz|tar|docx?|xlsx?|pptx?|csv|txt|rtf|epub|apk|dmg|exe|msi|mp3|wav|flac|mp4|mov|webm|avi|png|jpe?g|gif|svg|webp)$/i;
  // 元素自身或祖先带 data-gc-event 时由声明式事件统一上报，避免与自动外链/下载重复
  function hasDec(el) {
    while (el && el !== d) {
      if (el.getAttribute && el.hasAttribute("data-gc-event")) return true;
      el = el.parentNode;
    }
    return false;
  }
  function trackClick(a, ev) {
    if (ev && typeof ev.button === "number" && ev.button !== 0) return;
    if (a.hasAttribute("data-no-track")) return;
    if (hasDec(a)) return;
    var href = a.getAttribute("href") || "";
    if (!href || href.charAt(0) === "#") return;
    var u;
    try { u = new URL(a.href, loc.href); } catch (err) { return; }
    if (u.protocol !== "http:" && u.protocol !== "https:") return;
    var name = "";
    if (a.hasAttribute("download") || DOWNLOAD_RE.test(u.pathname)) {
      var base = "";
      try { base = decodeURIComponent(u.pathname.split("/").pop() || ""); } catch (err) { base = u.pathname.split("/").pop() || ""; }
      var fname = String(a.getAttribute("download") || "").trim() || base || "文件";
      name = "下载 · " + fname;
    } else if (u.hostname.replace(/^www\./, "") !== String(loc.hostname || "").replace(/^www\./, "")) {
      name = "外链 · " + u.hostname;
    }
    name = name.trim().slice(0, 40);
    if (name) send("e", name, false);
  }
  if (s.getAttribute("data-clicks") !== "off") {
    d.addEventListener("click", function (ev) {
      var el = ev.target;
      while (el && el !== d) {
        if (el.tagName && el.tagName.toLowerCase() === "a") { trackClick(el, ev); return; }
        el = el.parentNode;
      }
    }, true);
  }

  // 表单提交：提交时自动记为事件「表单提交 · 标识」（标识取表单 name / id / action），可用 data-forms="off" 关闭；单个表单加 data-no-track 跳过
  if (s.getAttribute("data-forms") !== "off") {
    d.addEventListener("submit", function (ev) {
      try {
        var f = ev && ev.target;
        if (!f || !f.tagName || f.tagName.toLowerCase() !== "form" || f.hasAttribute("data-no-track")) return;
        var label = String(f.getAttribute("name") || f.id || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 24);
        if (!label) label = String(f.getAttribute("action") || "").replace(/^https?:\/\/[^\/]+/i, "").split("?")[0].replace(/^\/+|\/+$/g, "").slice(0, 24) || "未命名表单";
        send("e", ("表单提交 · " + label).slice(0, 40), false, { "表单": label });
      } catch (err) {}
    }, true);
  }

  /* ---------- 体验信号：同一元素 1 秒内被连续点击 3 次及以上（连续点击 / 暴怒点击），每次加载每个元素只报一次 ---------- */
  var RAGE_MAP = { a: "链接", button: "按钮", input: "输入框", select: "下拉框", textarea: "输入框", label: "标签", summary: "折叠项", li: "列表项", img: "图片" };
  var rageEl = null, rageAt = 0, rageN = 0, rageSent = {};
  function rageLabel(el) {
    try {
      var tag = String(el.tagName || "").toLowerCase();
      var name = RAGE_MAP[tag] || tag || "元素";
      var txt = String(el.innerText || el.textContent || el.getAttribute("aria-label") || el.getAttribute("title") || el.id || "");
      txt = txt.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 24);
      return (name + (txt ? " " + txt : "")).slice(0, 40);
    } catch (err) { return ""; }
  }
  d.addEventListener("click", function (ev) {
    try {
      var target = ev.target;
      if (!target || target.nodeType !== 1) return;
      // 点到图标 / 文字时归到最近的可点击元素，避免同一按钮因内部节点不同被拆开
      var el = target;
      while (el && el !== d && el.tagName && !/^(a|button|input|select|textarea|label|summary)$/i.test(el.tagName) && !el.getAttribute("onclick") && el.getAttribute("role") !== "button") el = el.parentNode;
      if (!el || el === d || !el.tagName) el = target;
      var now = Date.now();
      if (el === rageEl && now - rageAt <= 1000) rageN++;
      else { rageEl = el; rageN = 1; }
      rageAt = now;
      if (rageN < 3) return;
      var label = rageLabel(el);
      if (!label || rageSent[label]) return;
      rageSent[label] = 1;
      send("f", "", false, null, { ft: "rage", el: label });
    } catch (err) {}
  }, true);

  // 单页应用：监听路由变化，自动补发浏览；切换前先上报上一页的阅读数据
  if (w.history && w.history.pushState) {
    var wrap = function (fn) {
      return function () {
        var before = (loc.pathname || "/") + (loc.search || "");
        var ret = fn.apply(this, arguments);
        var after = (loc.pathname || "/") + (loc.search || "");
        if (after !== before) {
          flushRead(true, before);
          setTimeout(function () { pageview(true); }, 0);
        }
        return ret;
      };
    };
    w.history.pushState = wrap(w.history.pushState);
    w.history.replaceState = wrap(w.history.replaceState);
    w.addEventListener("popstate", function () {
      flushRead(true, lastPath);
      pageview(true);
    });
  }

  // 事件属性：最多 5 个键值，键 ≤ 20 字、值 ≤ 40 字，只接受简单类型
  function cleanProps(props) {
    if (!props || typeof props !== "object" || Object.prototype.toString.call(props) === "[object Array]") return null;
    var out = {};
    var n = 0;
    for (var k in props) {
      if (!Object.prototype.hasOwnProperty.call(props, k) || n >= 5) continue;
      var key = String(k).trim().slice(0, 20);
      var val = props[k];
      if (!key || val == null || typeof val === "object") continue;
      var sval = String(val).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 40);
      if (!sval) continue;
      out[key] = sval;
      n++;
    }
    return n ? out : null;
  }

  // 声明式事件：给任意元素加 data-gc-event="事件名"，可带 data-gc-prop-键="值"（最多 5 个）；点击时自动上报
  d.addEventListener("click", function (ev) {
    try {
      if (ev && typeof ev.button === "number" && ev.button !== 0) return;
      var el = ev.target;
      while (el && el !== d && !(el.getAttribute && el.hasAttribute("data-gc-event"))) el = el.parentNode;
      if (!el || el === d || !el.getAttribute || el.hasAttribute("data-no-track")) return;
      var name = String(el.getAttribute("data-gc-event") || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
      if (!name) return;
      var props = null, attrs = el.attributes || [], pn = 0;
      for (var i = 0; i < attrs.length; i++) {
        var an = attrs[i].name || "";
        if (an.indexOf("data-gc-prop-") === 0 && pn < 5) {
          var pk = an.slice(13).trim().slice(0, 20);
          var pv = String(attrs[i].value || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 40);
          if (pk && pv) { if (!props) props = {}; props[pk] = pv; pn++; }
        }
      }
      send("e", name, false, cleanProps(props));
    } catch (err) {}
  }, true);

  w.guanchao = {
    track: function (name, props) {
      name = String(name == null ? "" : name).trim().slice(0, 40);
      if (name) send("e", name, false, cleanProps(props));
    }
  };
})();
