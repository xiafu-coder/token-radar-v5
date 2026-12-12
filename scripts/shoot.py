from playwright.sync_api import sync_playwright
import time

def capture_screenshots():
    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            executable_path='/home/z/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome'
        )
        
        context = browser.new_context(viewport={"width": 1280, "height": 720})
        page = context.new_page()
        
        # Wait for server to start
        time.sleep(3)
        
        # Screenshot 1: Board view
        page.goto("http://localhost:3000/")
        page.wait_for_load_state("networkidle")
        time.sleep(5)  # Wait for JavaScript to render the board
        print("Page content:", page.content()[:500])  # Debug: print first 500 chars
        page.screenshot(
            path="screenshots/1-board.png",
            full_page=False,
            clip={"x": 0, "y": 0, "width": 1280, "height": 600}
        )
        
        # Screenshot 2: Detail view
        page.click("tr:first-child")
        time.sleep(2)
        page.screenshot(
            path="screenshots/2-detail.png",
            full_page=False,
            clip={"x": 0, "y": 0, "width": 1280, "height": 600}
        )
        
        # Screenshot 3: Filtered view
        page.fill('input[type="search"]', 'lending')
        time.sleep(3)
        page.screenshot(
            path="screenshots/3-filtered.png",
            full_page=False,
            clip={"x": 0, "y": 0, "width": 1280, "height": 600}
        )
        
        print("Screenshots captured successfully")
        browser.close()

if __name__ == "__main__":
    capture_screenshots()