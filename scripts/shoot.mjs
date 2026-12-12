import { chromium } from '/home/z/.venv/lib/node_modules/playwright';

(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath: '/home/z/.cache/ms-playwright/chromium-1200/chromium-linux'
  });
  
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 }
  });
  
  const page = await context.newPage();
  
  // Wait for dashboard server to start
  await new Promise(resolve => setTimeout(resolve, 2000));
  
  // Screenshot 1: Board view
  await page.goto('http://localhost:3000/');
  await page.waitForSelector('.table-wrap');
  await page.screenshot({ 
    path: '/home/z/my-project/work/tr_v5/screenshots/1-board.png',
    fullPage: false,
    clip: { x: 0, y: 0, width: 1280, height: 600 }
  });
  
  // Screenshot 2: Detail view
  await page.click('tr:first-child');
  await page.waitForSelector('.detail');
  await page.screenshot({ 
    path: '/home/z/my-project/work/tr_v5/screenshots/2-detail.png',
    fullPage: false,
    clip: { x: 0, y: 0, width: 1280, height: 600 }
  });
  
  // Screenshot 3: Filtered view
  await page.fill('input[type="search"]', 'lending');
  await page.waitForFunction(() => {
    return document.querySelector('.count').textContent.includes('rows shown');
  });
  await page.screenshot({ 
    path: '/home/z/my-project/work/tr_v5/screenshots/3-filtered.png',
    fullPage: false,
    clip: { x: 0, y: 0, width: 1280, height: 600 }
  });
  
  console.log('Screenshots captured successfully');
  await browser.close();
})();