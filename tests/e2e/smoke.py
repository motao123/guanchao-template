"""观潮 · 本地浏览器冒烟测试（E2E）

前置：
  1. 另开终端运行 `npm run preview`（内存 Blob 启动本地服务，默认 http://127.0.0.1:8099）
  2. 安装 Python Playwright：`pip install playwright && playwright install chromium`
运行：
  python tests/e2e/smoke.py --site preview        # 演示版仓库用 --site demo
"""
import argparse
import json
import os
import re
import sys
import tempfile

from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser()
ap.add_argument("--site", default=os.environ.get("GC_SITE", "preview"))
ap.add_argument("--base", default=os.environ.get("GC_BASE", "http://127.0.0.1:8099"))
args = ap.parse_args()

BASE = args.base.rstrip("/")
SITE = args.site
TOKEN_FILE = os.environ.get("GC_TOKEN_FILE") or os.path.join(tempfile.gettempdir(), "guanchao-preview-token.txt")
TOKEN = open(TOKEN_FILE, encoding="utf-8").read().strip()
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
results = []


def step(name, cond, detail=""):
    results.append((name, bool(cond), detail))
    print(("PASS " if cond else "FAIL ") + name + ((" | " + str(detail)[:240]) if detail and not cond else ""))


def new_page(b, w=1440, h=1000, theme="light"):
    ctx = b.new_context(viewport={"width": w, "height": h}, user_agent=UA)
    pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append("pageerror:" + str(e)[:300]))
    pg.on("console", lambda m: errs.append("console:" + m.text[:200]) if m.type == "error" else None)
    pg.add_init_script(
        "localStorage.setItem('gc_token', %s);localStorage.setItem('gc_user','admin');localStorage.setItem('gc_theme', %s);"
        % (json.dumps(TOKEN), json.dumps(theme))
    )
    return ctx, pg, errs


def wait_ready(pg):
    pg.wait_for_selector("#digestCard .dg-item", timeout=30000)
    pg.wait_for_timeout(400)


def close_modal(pg):
    pg.locator("#modal .modal-head [data-close]").click()
    pg.wait_for_timeout(250)


with sync_playwright() as p:
    b = p.chromium.launch(headless=True)
    ctx, pg, errs = new_page(b)
    pg.goto(f"{BASE}/#/site/{SITE}?days=7", wait_until="networkidle")
    wait_ready(pg)

    # 0. 首屏与公开数据处理说明
    step("看板有数据处理说明入口", pg.locator('a[href="./privacy.html"]').count() >= 1 and pg.locator(".side-link").is_visible())
    tops = pg.evaluate("() => ({ trend: Math.round(document.querySelector('.trend-card').getBoundingClientRect().top + scrollY), digest: Math.round(document.querySelector('#digestCard').getBoundingClientRect().top + scrollY) })")
    step("首屏趋势图在数据解读之前", tops["trend"] < tops["digest"], tops)
    step("趋势图提供可展开数据表", pg.locator("#trendTable details").count() == 1 and pg.locator("#trendTable tbody tr").count() >= 1)
    pg.locator("#trendTable summary").click()
    pg.wait_for_timeout(250)
    step("展开趋势数据表可见日期行", pg.locator("#trendTable table").is_visible() and pg.locator("#trendTable tbody tr").count() >= 1)
    pg.locator("#trendTable summary").click()
    pg.wait_for_timeout(150)

    # 1. 默认收口：核心卡片直接可见，更多分析折叠
    step("核心卡片直接可见", pg.locator("#goalCard").is_visible() and pg.locator("#pagesCard").is_visible() and pg.locator("#sourcesCard").is_visible() and pg.locator("#funnelCard").is_visible())
    panel = pg.locator("#morePanel")
    step("更多分析区存在且默认收起", panel.count() == 1 and not panel.evaluate("el => el.open") and not pg.locator("#perfCard").is_visible())
    n_cards = pg.locator("#morePanel .more-body .card").count()
    count_txt = pg.locator("#moreCount").inner_text()
    step("折叠区卡片数量正确显示", n_cards >= 8 and str(n_cards) in count_txt and "展开全部" in pg.locator("#moreToggleTxt").inner_text(), f"{n_cards} / {count_txt}")

    # 2. 展开 / 记忆 / 收起
    pg.locator("#morePanel .more-summary").click()
    pg.wait_for_timeout(350)
    step("点击后展开并显示进阶卡片", panel.evaluate("el => el.open") and pg.locator("#perfCard").is_visible() and "收起" in pg.locator("#moreToggleTxt").inner_text())
    stored = pg.evaluate("() => localStorage.getItem('gc_more')")
    step("展开状态写入 localStorage", stored == "1", stored)
    pg.reload(wait_until="networkidle")
    wait_ready(pg)
    step("刷新后保持展开", pg.locator("#morePanel").evaluate("el => el.open"))
    pg.locator("#morePanel .more-summary").click()
    pg.wait_for_timeout(300)
    step("再次点击可收起并记忆", not pg.locator("#morePanel").evaluate("el => el.open") and pg.evaluate("() => localStorage.getItem('gc_more')") == "0")

    # 3. 核心交互：目标 / 漏斗 / 页面 / 事件 / 趋势
    pg.locator("#goalCard .goal-item[data-goal-idx='0']").click()
    pg.wait_for_selector("#modal:not([hidden])", timeout=8000)
    pg.wait_for_timeout(300)
    step("目标详情弹窗正常", "完成会话" in pg.locator("#modalBody").inner_text() and "分群转化拆解" in pg.locator("#modalBody").inner_text())
    trapped = True
    for _ in range(40):
        pg.keyboard.press("Tab")
        if not pg.evaluate("() => !!document.activeElement.closest('#modal')"):
            trapped = False
            break
    step("弹窗内连续 Tab 不逃逸（40 次）", trapped)
    close_modal(pg)
    step("关闭弹窗后焦点回到触发元素", pg.evaluate("() => !!(document.activeElement && document.activeElement.classList.contains('goal-item'))"))

    pg.locator("#funnelDetailBtn").scroll_into_view_if_needed()
    pg.wait_for_timeout(200)
    pg.locator("#funnelDetailBtn").click()
    pg.wait_for_selector("#modal:not([hidden])", timeout=8000)
    pg.wait_for_timeout(300)
    step("漏斗分群拆解弹窗正常", "漏斗 · 分群拆解" in pg.locator("#modalTitle").inner_text() and pg.locator("#fbdBody .fbd-table tbody tr").count() >= 1)
    close_modal(pg)

    pg.locator("#pagesCard .rank[data-rank-act='page']").first.click()
    pg.wait_for_selector("#modal:not([hidden])", timeout=8000)
    pg.wait_for_timeout(300)
    step("页面详情弹窗（含上一页 / 下一页）", "上一页" in pg.locator("#modalBody").inner_text() and "下一页" in pg.locator("#modalBody").inner_text())
    close_modal(pg)

    # 页面行支持键盘 Enter 打开
    pg.locator("#pagesCard .rank[data-rank-act='page']").first.focus()
    pg.keyboard.press("Enter")
    pg.wait_for_selector("#modal:not([hidden])", timeout=8000)
    pg.wait_for_timeout(300)
    step("页面排行行支持键盘 Enter 打开", "页面 ·" in pg.locator("#modalTitle").inner_text() and "上一页" in pg.locator("#modalBody").inner_text())
    close_modal(pg)

    # 展开更多分析后点击事件
    pg.locator("#morePanel .more-summary").click()
    pg.wait_for_timeout(300)
    pg.locator("#eventsCard .rank[data-rank-act='event']").first.click()
    pg.wait_for_selector("#modal:not([hidden])", timeout=8000)
    pg.wait_for_timeout(300)
    step("事件详情弹窗（分群与页面）", "分群与页面" in pg.locator("#modalBody").inner_text() and pg.locator("#modalBody .md-row").count() >= 4)
    close_modal(pg)

    # 3b. 保存的视图与自定义对比区间
    dates = pg.evaluate(
        "() => { const f = (n) => { const d = new Date(new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date()) + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }; return { today: f(0), d2: f(-2), d3: f(-3), d4: f(-4) }; }"
    )
    step("看板显示保存的视图标签", pg.locator("#viewChips .view-chip").count() >= 2, pg.locator("#viewChips .view-chip").count())
    pg.locator("#viewChips .view-chip").first.click()
    pg.wait_for_timeout(1300)
    h2 = pg.evaluate("() => location.hash")
    step("点击视图切到对应区间与对比区间", "cmpFrom=" in h2 and "cmpTo=" in h2, h2)
    step("KPI 文案切为较对比区间", "较对比区间" in pg.locator(".kpis").inner_text(), pg.locator(".kpis").inner_text()[:140])
    step("标题栏显示对比区间标签", pg.locator("#cmpClear").count() == 1 and "对比" in pg.locator("#cmpClear").inner_text(), "")
    pg.locator("#cmpClear").click()
    pg.wait_for_timeout(1100)
    h3 = pg.evaluate("() => location.hash")
    step("清除对比区间后恢复默认上期", "cmpFrom" not in h3 and "较对比区间" not in pg.locator(".kpis").inner_text(), h3)
    pg.locator("#rangeBtn").click()
    pg.wait_for_selector("#modal:not([hidden])", timeout=8000)
    pg.wait_for_timeout(250)
    step("区间弹窗包含对比区间与保存视图区", pg.locator("#rangeCmpFrom").count() == 1 and pg.locator("#viewSave").count() == 1 and pg.locator("#viewList .view-tag").count() >= 2, pg.locator("#viewList .view-tag").count())
    pg.fill("#rangeCmpFrom", dates["d3"])
    pg.fill("#rangeCmpTo", dates["d2"])
    pg.locator("#rangeApply").click()
    pg.wait_for_timeout(1300)
    h4 = pg.evaluate("() => location.hash")
    step("指定对比区间后生效", ("cmpFrom=" + dates["d3"]) in h4 and ("cmpTo=" + dates["d2"]) in h4 and "较对比区间" in pg.locator(".kpis").inner_text(), h4)
    pg.locator("#rangeBtn").click()
    pg.wait_for_selector("#modal:not([hidden])", timeout=8000)
    pg.wait_for_timeout(250)
    pg.fill("#viewName", "冒烟视图")
    pg.locator("#viewSave").click()
    pg.wait_for_timeout(1000)
    step("保存视图后出现在弹窗列表", "冒烟视图" in pg.locator("#viewList").inner_text(), pg.locator("#viewList").inner_text()[:120])
    close_modal(pg)
    pg.wait_for_timeout(900)
    step("保存视图后看板显示新标签", "冒烟视图" in pg.locator("#viewChips").inner_text(), pg.locator("#viewChips").inner_text()[:120])
    pg.locator("#rangeBtn").click()
    pg.wait_for_selector("#modal:not([hidden])", timeout=8000)
    pg.wait_for_timeout(250)
    pg.locator("#viewList [data-view-del='冒烟视图']").click()
    pg.wait_for_timeout(1000)
    step("删除视图后从列表消失", "冒烟视图" not in pg.locator("#viewList").inner_text(), pg.locator("#viewList").inner_text()[:120])
    close_modal(pg)
    pg.wait_for_timeout(500)
    pg.goto(f"{BASE}/#/site/{SITE}?days=7", wait_until="networkidle")
    wait_ready(pg)

    chart = pg.locator(".trend-card .chart").first
    pg.locator(".trend-card").scroll_into_view_if_needed()
    pg.wait_for_timeout(300)
    box = chart.bounding_box()
    pg.mouse.click(box["x"] + box["width"] * 0.45, box["y"] + box["height"] * 0.5)
    pg.wait_for_timeout(1200)
    h = pg.evaluate("() => location.hash")
    step("点击趋势图某天进入当日视图", "from=" in h and "to=" in h, h)
    step("桌面端无控制台报错", len(errs) == 0, errs)
    ctx.close()

    # 4. 移动端深色
    ctx2, pg2, errs2 = new_page(b, 390, 844, "dark")
    pg2.goto(f"{BASE}/#/site/{SITE}?days=7", wait_until="networkidle")
    wait_ready(pg2)
    ov0 = pg2.evaluate("() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })")
    pg2.locator("#morePanel .more-summary").scroll_into_view_if_needed()
    pg2.wait_for_timeout(200)
    pg2.locator("#morePanel .more-summary").click()
    pg2.wait_for_timeout(350)
    ov1 = pg2.evaluate("() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })")
    step("移动端展开更多分析后无横向溢出", ov0["sw"] <= ov0["iw"] + 1 and ov1["sw"] <= ov1["iw"] + 1 and pg2.locator("#perfCard").is_visible(), f"{ov0} / {ov1}")
    pg2.locator("#eventsCard .rank[data-rank-act='event']").first.scroll_into_view_if_needed()
    pg2.wait_for_timeout(200)
    pg2.locator("#eventsCard .rank[data-rank-act='event']").first.click()
    pg2.wait_for_selector("#modal:not([hidden])", timeout=8000)
    pg2.wait_for_timeout(300)
    ov2 = pg2.evaluate("() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })")
    step("移动端事件弹窗无溢出", ov2["sw"] <= ov2["iw"] + 1 and "分群与页面" in pg2.locator("#modalBody").inner_text())
    close_modal(pg2)
    step("移动端无控制台报错", len(errs2) == 0, errs2)
    ctx2.close()

    # 5. 首次接入闭环（新建 → 直达接入页 → 复制代码 → 模拟首条上报 → 自检切到看板）
    ctx3, pg3, errs3 = new_page(b, 1440, 900, "light")
    pg3.goto(f"{BASE}/#/", wait_until="networkidle")
    pg3.wait_for_selector("#ovBody .ov-summary, #ovBody .empty-board", timeout=15000)
    pg3.wait_for_timeout(400)
    pg3.locator("#ovNew").click()
    pg3.wait_for_selector("#modal:not([hidden])", timeout=8000)
    pg3.wait_for_timeout(300)
    auto_id = pg3.input_value("#sfId")
    adv_open = pg3.locator("#siteAdvanced").evaluate("el => el.open")
    step("新建站点自动生成合法站点编号且高级设置默认折叠", bool(re.match(r"^[a-z0-9][a-z0-9-]{1,22}[a-z0-9]$", auto_id)) and not adv_open, auto_id)
    pg3.fill("#sfName", "E2E 接入站")
    pg3.fill("#sfDomains", "127.0.0.1")
    pg3.locator("#sfSubmit").click()
    pg3.wait_for_function("() => location.hash.startsWith('#/site/')", timeout=10000)
    new_id = pg3.evaluate("() => decodeURIComponent(location.hash.split('?')[0].replace('#/site/', ''))")
    pg3.wait_for_selector(".install-board", timeout=10000)
    pg3.wait_for_timeout(450)
    step("创建后直达接入页并显示复制按钮与自检", pg3.locator("#ebCopy").is_visible() and pg3.locator("#installPollTxt").count() == 1 and pg3.locator(".install-tips li").count() >= 3, new_id)
    step("空数据接入页标题为 h2（h1→h2）", pg3.locator(".install-board h2").count() == 1 and pg3.locator(".install-board h3").count() == 0, pg3.locator(".install-board h2").all_inner_texts())
    data_copy = pg3.locator("#ebCopy").get_attribute("data-copy") or ""
    step("接入代码含站点编号与统计脚本", f'data-site="{new_id}"' in data_copy and "/t.js" in data_copy, data_copy[:100])

    # 只读分享的空状态分支：h2、无接入代码 / 自检
    share_resp = pg3.request.post(
        BASE + "/api/admin",
        headers={"Authorization": "Bearer " + TOKEN, "Content-Type": "application/json"},
        data=json.dumps({"action": "shares.create", "site": new_id, "days": 7, "label": "e2e-empty"}),
    )
    share_token = ""
    try:
        share_token = ((share_resp.json() or {}).get("share") or {}).get("token", "")
    except Exception:
        share_token = ""
    ctx5 = b.new_context(viewport={"width": 1440, "height": 900}, locale="zh-CN", user_agent=UA)
    pg5 = ctx5.new_page()
    if share_token:
        pg5.goto(f"{BASE}/#/site/{new_id}?days=7&share={share_token}", wait_until="networkidle")
        pg5.wait_for_selector(".empty-board", timeout=10000)
        pg5.wait_for_timeout(350)
        empty_txt = pg5.locator(".empty-board").inner_text()
        step("只读空状态标题为 h2 且不展示接入代码", pg5.locator(".empty-board h2").count() == 1 and pg5.locator(".empty-board h3").count() == 0 and "还没有收到访问" in empty_txt and pg5.locator("#ebCopy").count() == 0, empty_txt[:80])
    else:
        step("创建空站点只读分享令牌", False, share_resp.status)
    ctx5.close()

    resp = pg3.request.post(
        BASE + "/api/collect",
        headers={"Origin": BASE, "User-Agent": UA, "Content-Type": "text/plain"},
        data=json.dumps({"s": new_id, "k": "p", "p": "/welcome", "r": "", "z": "Asia/Shanghai"}),
    )
    step("模拟首条上报返回 204", resp.status == 204, resp.status)
    detected = True
    try:
        pg3.wait_for_selector(".kpis", timeout=15000)
    except Exception:
        detected = False
    step("接入自检收到首条数据后切换到看板", detected and pg3.locator(".kpi-value").first.inner_text().strip() == "1", pg3.locator("#installPollTxt").inner_text() if pg3.locator("#installPollTxt").count() else "已切换")
    step("首次接入流程无控制台报错", len(errs3) == 0, errs3)
    ctx3.close()

    # 6. 演示站：一键只读演示（仅 demo 仓库）
    if SITE == "demo":
        ctx4 = b.new_context(viewport={"width": 1440, "height": 900}, locale="zh-CN", user_agent=UA)
        pg4 = ctx4.new_page()
        errs4 = []
        pg4.on("pageerror", lambda e: errs4.append("pageerror:" + str(e)[:300]))
        pg4.on("console", lambda m: errs4.append("console:" + m.text[:200]) if m.type == "error" else None)
        pg4.goto(BASE + "/", wait_until="networkidle")
        pg4.wait_for_selector("#demoDirect", timeout=10000)
        pg4.wait_for_timeout(400)
        href = pg4.locator("#demoDirect").get_attribute("href") or ""
        step("演示站登录页有一键只读演示入口", pg4.locator("#demoDirect").is_visible() and "share=st_" in href, href[:90])
        pg4.locator("#demoDirect").click()
        pg4.wait_for_selector(".kpis", timeout=15000)
        pg4.wait_for_timeout(500)
        banner = pg4.locator(".demo-banner").inner_text() if pg4.locator(".demo-banner").count() else ""
        step("一键演示无需登录直接看到只读看板", pg4.locator(".kpis").is_visible() and "只读" in banner and pg4.locator("#utmBtn, #shareBtn").count() == 0, banner[:90])
        step("一键演示无控制台报错", len(errs4) == 0, errs4)
        ctx4.close()

    b.close()

fails = [r for r in results if not r[1]]
print(f"SUMMARY pass={len(results) - len(fails)} fail={len(fails)} total={len(results)}")
sys.exit(1 if fails else 0)
