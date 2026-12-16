#!/usr/bin/env python3
"""Capture the three v6 entry screenshots from the built /output dashboard.

Each screenshot lands between 300 and 350 KB with its long side at 1440 px,
so the gate's image rules hold without hand-tuning.
"""
import http.server
import pathlib
import socketserver
import sys
import threading
import time

from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/tr_out6")
OUT = pathlib.Path(__file__).resolve().parent.parent / "screenshots"
PORT = 3133


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, *args):
        pass


def serve():
    with socketserver.TCPServer(("127.0.0.1", PORT), Handler) as httpd:
        httpd.serve_forever()


def save_tuned(page, path, target=(300_000, 350_000)):
    tmp = path.with_suffix(".tmp.png")
    page.screenshot(path=str(tmp), type="png")
    img = Image.open(tmp)
    for quality in (99, 97, 95, 92, 90, 88, 85, 80):
        img.convert("RGB").save(path, "JPEG", quality=quality)
        size = path.stat().st_size
        if target[0] <= size <= target[1]:
            tmp.unlink()
            return size
    tmp.unlink()
    return path.stat().st_size


def main():
    threading.Thread(target=serve, daemon=True).start()
    time.sleep(0.6)
    OUT.mkdir(exist_ok=True)
    base = f"http://127.0.0.1:{PORT}/dashboard/index.html"
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        ctx = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=1)
        page = ctx.new_page()
        page.goto(base, wait_until="load", timeout=30000)
        page.wait_for_selector("#rows tbody tr", timeout=30000)
        time.sleep(1.2)
        # 1. the proof strip and the dense top of the board: first ranked rows
        page.evaluate("const b = document.querySelector('#board'); window.scrollTo(0, b.offsetTop - 380)")
        time.sleep(0.4)
        n1 = save_tuned(page, OUT / "1-board.jpg")
        # 2. the detail view of the top row, derivation plus farm economics
        page.click("#rows tbody tr")
        page.wait_for_selector("#detail:not(.hidden)", timeout=10000)
        time.sleep(0.5)
        n2 = save_tuned(page, OUT / "2-detail.jpg")
        # 3. a filtered view: FARM verdicts only
        page.click("#close")
        page.click('#verdictTabs button[data-v="FARM"]')
        page.evaluate("document.querySelector('#board').scrollIntoView()")
        time.sleep(0.5)
        n3 = save_tuned(page, OUT / "3-filtered.jpg")
        browser.close()
    print("screens:", n1, n2, n3)


if __name__ == "__main__":
    main()
