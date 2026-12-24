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

  function send(kind, name, isSpa) {
    try {
      var tz = "";
      try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (err) {}
      var body = JSON.stringify({
        s: site,
        k: kind,
        e: name || "",
        p: (loc.pathname || "/") + (loc.search || ""),
        r: isSpa ? "" : (d.referrer || ""),
        z: tz
      });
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

  w.guanchao = {
    track: function (name) {
      name = String(name == null ? "" : name).trim().slice(0, 40);
      if (name) send("e", name, false);
    }
  };
})();
