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

