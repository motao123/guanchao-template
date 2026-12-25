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

  var nav = w.navigator || {};
  var loc = w.location || {};
  if (s.getAttribute("data-dnt") !== "off") {
    if (nav.doNotTrack === "1" || w.doNotTrack === "1" || nav.msDoNotTrack === "1") return;
  }
  var hn = loc.hostname || "";
  if (!hn || hn === "localhost" || hn === "127.0.0.1" || hn === "::1" || /^\[?::1\]?$/.test(hn) || /\.local$/.test(hn)) return;
  if (loc.protocol !== "http:" && loc.protocol !== "https:") return;

  var lastPath = "";

  function send(kind, name, isSpa, props) {
    try {
      var tz = "";
      try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (err) {}
      var payload = {
        s: site,
        k: kind,
        e: name || "",
        p: (loc.pathname || "/") + (loc.search || ""),
        r: isSpa ? "" : (d.referrer || ""),
        z: tz
      };
      // 页面标题：给看板的页面排行显示可读名称（最多 80 字，服务端还会再清洗）
      if (kind === "p") {
        var ti = String(d.title || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 80);
        if (ti) payload.ti = ti;
      }
      if (props) payload.a = props;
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

  function pageview(isSpa) {
    var cur = (loc.pathname || "/") + (loc.search || "");
    if (isSpa) {
      if (cur === lastPath) return;
      lastPath = cur;
    } else {
      lastPath = cur;
    }
    send("p", "", !!isSpa);
  }

  pageview(false);

  // 外链与文件下载：点击时自动记为事件，可用 data-clicks="off" 关闭；单个链接可加 data-no-track 跳过
  var DOWNLOAD_RE = /\.(pdf|zip|rar|7z|gz|tgz|tar|docx?|xlsx?|pptx?|csv|txt|rtf|epub|apk|dmg|exe|msi|mp3|wav|flac|mp4|mov|webm|avi|png|jpe?g|gif|svg|webp)$/i;
  function trackClick(a, ev) {
    if (ev && typeof ev.button === "number" && ev.button !== 0) return;
    if (a.hasAttribute("data-no-track")) return;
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

  // 单页应用：监听路由变化，自动补发浏览
  if (w.history && w.history.pushState) {
    var wrap = function (fn) {
      return function () {
        var ret = fn.apply(this, arguments);
        setTimeout(function () { pageview(true); }, 0);
        return ret;
      };
    };
    w.history.pushState = wrap(w.history.pushState);
    w.history.replaceState = wrap(w.history.replaceState);
    w.addEventListener("popstate", function () { pageview(true); });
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

  w.guanchao = {
    track: function (name, props) {
      name = String(name == null ? "" : name).trim().slice(0, 40);
      if (name) send("e", name, false, cleanProps(props));
    }
  };
})();
