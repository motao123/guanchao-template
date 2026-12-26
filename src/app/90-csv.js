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

