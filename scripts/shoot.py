#!/usr/bin/env python3
"""Capture the three entry screenshots from the /output-layout dev server."""
import sys, time, pathlib
from playwright.sync_api import sync_playwright

CHROME = "/home/z/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome"
BASE = "http://127.0.0.1:3111/dashboard/index.html"
OUT = pathlib.Path(__file__).resolve().parent.parent / "screenshots"

def wait_board_ready(page):
    page.wait_for_function(
        "() => { const b = document.querySelector('#board');"
        " return b && b.getAttribute('aria-busy') !== 'true' && (b.querySelectorAll('tr,[data-rank],.row,.protocol-row').length > 0); }",
        timeout=40000)

def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, executable_path=CHROME)
        ctx = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=1)
        page = ctx.new_page()
        page.goto(BASE, wait_until="domcontentloaded", timeout=30000)
        wait_board_ready(page)
        time.sleep(1.5)
        page.screenshot(path=str(OUT / "1-board.png"))
        # detail: click first row / first protocol card
        clicked = False
        for sel in ("#board tbody tr", "[data-rank]", ".row", ".protocol-row"):
            el = page.query_selector(sel)
            if el:
                try:
                    el.click(); clicked = True; break
                except Exception:
                    continue
        time.sleep(1.5)
        page.screenshot(path=str(OUT / "2-detail.png"))
        # filtered: try a category filter select/button then sort by TVL
        try:
            page.select_option("select >> nth=0", index=1)
        except Exception:
            try:
                btn = page.query_selector("button:has-text('Live'), button:has-text('filter'), select")
                if btn:
                    btn.click()
            except Exception:
                pass
        try:
            th = page.query_selector("th:has-text('TVL'), th:has-text('Tvl'), th:has-text('tvl')")
            if th:
                th.click(); time.sleep(0.6)
        except Exception:
            pass
        time.sleep(1.2)
        page.screenshot(path=str(OUT / "3-filtered.png"))
        browser.close()
    for f in sorted(OUT.glob("*.png")):
        print(f.name, f.stat().st_size)

if __name__ == "__main__":
    sys.exit(main())
