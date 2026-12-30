"""观潮 · 可访问性检查（axe-core + Playwright）

前置：
  1. 另开终端运行 `npm run preview`（默认 http://127.0.0.1:8099）
  2. 安装 Python Playwright：`pip install playwright && playwright install chromium`
  3. axe-core：默认从 CDN 加载；离线／内网环境可用 `--axe-file` 指向本地 axe.min.js
     （例如 `npm i -D axe-core` 后传 `node_modules/axe-core/axe.min.js`）

运行：
  python tests/e2e/a11y.py --site preview          # 正式版仓库
  python tests/e2e/a11y.py --site demo             # 演示版仓库（额外检查一键只读演示看板）

检查范围（light 为主，含移动端与深色）：
  - 登录页（桌面 1440 / 移动 390）
  - 看板（浅色折叠 / 浅色展开更多分析 / 深色 / 移动端 390）
  - 空数据接入页（owner 安装引导 + 只读分享空状态，含 heading-order）
  - 隐私页 `privacy.html`（桌面 1440 / 移动 390）
  - 演示站的登录页 + 一键只读演示看板（无登录）
目标：0 个 axe violations（wcag2a / wcag2aa / wcag21a / wcag21aa / best-practice）。
"""
import argparse
import json
import os
import sys
import tempfile
import time

from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser()
ap.add_argument("--site", default=os.environ.get("GC_SITE", "preview"))
ap.add_argument("--base", default=os.environ.get("GC_BASE", "http://127.0.0.1:8099"))
ap.add_argument("--axe-file", default=os.environ.get("AXE_PATH", ""))
ap.add_argument("--axe-url", default=os.environ.get("AXE_URL", "https://cdnjs.cloudflare.com/ajax/libs/axe-core/4.10.2/axe.min.js"))
args = ap.parse_args()

BASE = args.base.rstrip("/")
SITE = args.site
TOKEN_FILE = os.environ.get("GC_TOKEN_FILE") or os.path.join(tempfile.gettempdir(), "guanchao-preview-token.txt")
TOKEN = open(TOKEN_FILE, encoding="utf-8").read().strip()
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
AXE_JS = open(args.axe_file, encoding="utf-8").read() if args.axe_file else None
results = []


def run_axe(pg, label):
    if AXE_JS:
        pg.add_script_tag(content=AXE_JS)
    else:
        pg.add_script_tag(url=args.axe_url)
    res = pg.evaluate(
        """async () => {
          const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','best-practice'] } });
          return { violations: r.violations.map(v => ({ id: v.id, impact: v.impact, nodes: v.nodes.length,
            samples: v.nodes.slice(0, 4).map(n => ({ target: n.target, summary: (n.failureSummary || '').split('\\n').slice(1, 3).join(' | ') })) })) };
        }"""
    )
    ok = len(res["violations"]) == 0
    results.append((label, ok, res["violations"]))
    print(("PASS " if ok else "FAIL ") + f"axe {label}: {len(res['violations'])} violation(s)")
    for v in res["violations"]:
        print(f"   - {v['id']} ({v['impact']}) x {v['nodes']}")
        for s in v["samples"]:
            print(f"       {s['target']} :: {s['summary'][:220]}")


def new_ctx(b, w=1440, h=900, theme="light", token=True):
    ctx = b.new_context(viewport={"width": w, "height": h}, locale="zh-CN", user_agent=UA)
    pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append("pageerror:" + str(e)[:300]))
    pg.on("console", lambda m: errs.append("console:" + m.text[:200]) if m.type == "error" else None)
    init = "localStorage.setItem('gc_theme', %s);" % json.dumps(theme)
    if token:
        init += "localStorage.setItem('gc_token', %s); localStorage.setItem('gc_user','admin');" % json.dumps(TOKEN)
    pg.add_init_script(init)
    return ctx, pg, errs


def wait_board(pg):
    pg.wait_for_selector(".kpis, .empty-board", timeout=30000)
    pg.wait_for_timeout(700)


with sync_playwright() as p:
    b = p.chromium.launch(headless=True)

    # 1) 登录页（未登录）
    for label, w, h in [("login-desktop", 1440, 900), ("login-mobile", 390, 844)]:
        ctx, pg, errs = new_ctx(b, w, h, "light", token=False)
        pg.goto(BASE + "/", wait_until="networkidle")
        pg.wait_for_selector("#loginView:not([hidden])", timeout=15000)
        pg.wait_for_timeout(500)
        run_axe(pg, label)
        if errs:
            print("  page errors on", label, errs[:3])
        ctx.close()

    # 2) 隐私页（桌面 / 移动）
    for label, w, h in [("privacy-page", 1440, 900), ("privacy-page-mobile", 390, 844)]:
        ctx, pg, errs = new_ctx(b, w, h, "light", token=False)
        pg.goto(BASE + "/privacy.html", wait_until="networkidle")
        pg.wait_for_timeout(350)
        run_axe(pg, label)
        ctx.close()

    # 3) 看板：浅色折叠 / 浅色展开 / 深色 / 移动端
    ctx, pg, errs = new_ctx(b, 1440, 900, "light")
    pg.goto(f"{BASE}/#/site/{SITE}?days=7", wait_until="networkidle")
    wait_board(pg)
    run_axe(pg, f"dashboard-{SITE}-light")
    if pg.locator("#morePanel").count():
        pg.locator("#morePanel .more-summary").click()
        pg.wait_for_timeout(500)
        run_axe(pg, f"dashboard-{SITE}-light-expanded")
    ctx.close()

    ctx, pg, errs = new_ctx(b, 1440, 900, "dark")
    pg.goto(f"{BASE}/#/site/{SITE}?days=7", wait_until="networkidle")
    wait_board(pg)
    run_axe(pg, f"dashboard-{SITE}-dark")
    ctx.close()

    ctx, pg, errs = new_ctx(b, 390, 844, "light")
    pg.goto(f"{BASE}/#/site/{SITE}?days=7", wait_until="networkidle")
    wait_board(pg)
    run_axe(pg, f"dashboard-{SITE}-mobile")
    ctx.close()

    # 4) 空数据接入页：owner（安装引导）与只读分享（简单空状态）
    api_ctx = b.new_context()
    api = api_ctx.request
    empty_id = "a11y-empty-" + str(int(time.time() * 1000))[-8:]
    auth_headers = {"Authorization": "Bearer " + TOKEN, "Content-Type": "application/json"}
    r = api.post(BASE + "/api/admin", headers=auth_headers, data=json.dumps({"action": "sites.create", "id": empty_id, "name": "A11y 空状态", "domains": "127.0.0.1"}))
    if not r.ok:
        print("FAIL setup empty site:", r.status, r.text()[:200])
        results.append(("empty-site-setup", False, None))
    else:
        rs = api.post(BASE + "/api/admin", headers=auth_headers, data=json.dumps({"action": "shares.create", "site": empty_id, "days": 7, "label": "a11y-empty"}))
        share_tok = ""
        try:
            share_tok = ((rs.json() or {}).get("share") or {}).get("token", "")
        except Exception:
            share_tok = ""
        ctx, pg, errs = new_ctx(b, 1440, 900, "light")
        pg.goto(f"{BASE}/#/site/{empty_id}?days=7", wait_until="networkidle")
        pg.wait_for_selector(".install-board, .empty-board", timeout=15000)
        pg.wait_for_timeout(600)
        h2s = pg.locator(".empty-board h2").all_inner_texts()
        print("  empty owner headings (h2):", h2s, "| h3 count:", pg.locator(".empty-board h3").count())
        run_axe(pg, "empty-install-owner")
        ctx.close()
        if share_tok:
            ctx, pg, errs = new_ctx(b, 1440, 900, "light", token=False)
            pg.goto(f"{BASE}/#/site/{empty_id}?days=7&share={share_tok}", wait_until="networkidle")
            pg.wait_for_selector(".empty-board", timeout=15000)
            pg.wait_for_timeout(600)
            print("  empty share headings (h2):", pg.locator(".empty-board h2").all_inner_texts(), "| h3 count:", pg.locator(".empty-board h3").count())
            run_axe(pg, "empty-share-readonly")
            ctx.close()
        else:
            print("FAIL no share token for empty site")
            results.append(("empty-share-readonly", False, None))
    api_ctx.close()

    # 5) 演示站：一键只读演示（未登录）
    if SITE == "demo":
        ctx, pg, errs = new_ctx(b, 1440, 900, "light", token=False)
        pg.goto(BASE + "/", wait_until="networkidle")
        pg.wait_for_selector("#demoDirect", timeout=15000)
        run_axe(pg, "demo-login")
        pg.locator("#demoDirect").click()
        wait_board(pg)
        run_axe(pg, "demo-share-dashboard")
        if errs:
            print("  page errors on demo share:", errs[:3])
        ctx.close()

    b.close()

fails = [r for r in results if not r[1]]
print(f"SUMMARY pass={len(results) - len(fails)} fail={len(fails)} total={len(results)}")
sys.exit(1 if fails else 0)
