// Timeframe menu (all Hyperliquid intervals), log / % scale, and undo / redo for drawings and indicators.
const { chromium } = require('playwright');
const SHOT = process.env.SHOT || '.';
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://localhost:4173/?debug#/trade/BTC');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector('.ladder-row', { timeout: 30000 });
  await page.waitForTimeout(2000);
  const box = await page.locator('.chart-host').boundingBox();
  const X = (f) => box.x + box.width * f;
  const Y = (f) => box.y + box.height * f;
  const drawings = () => page.evaluate(() => JSON.parse(localStorage.getItem('hs.drawings.BTC') || '[]').length);
  const bars = () => page.evaluate(() => window.__hl.series.data().length);
  const gap = () => page.evaluate(() => { const d = window.__hl.series.data(); return d.length > 1 ? (d[1].time - d[0].time) / 3600 : null; });

  // Timeframes: open the menu, pick 3 days, pin 2 hours.
  await page.getByRole('button', { name: 'All timeframes' }).click();
  console.log('menu rows:', await page.locator('.tf-row').count());
  await page.screenshot({ path: SHOT + '/after-timeframes.png' });
  await page.getByRole('button', { name: 'Pin 2 hours' }).click();
  await page.locator('.tf-pick', { hasText: '3 days' }).click();
  await page.waitForTimeout(2500);
  console.log('3d bars:', await bars(), 'hours apart:', await gap(), '| buttons:', (await page.locator('.market-bar .intervals > button, .intervals > button').allInnerTexts()).join(' '));
  await page.locator('.intervals > button', { hasText: /^2h$/ }).click();
  await page.waitForTimeout(2500);
  console.log('2h bars:', await bars(), 'hours apart:', await gap());
  await page.reload();
  await page.waitForSelector('.ladder-row', { timeout: 30000 });
  await page.waitForTimeout(2000);
  console.log('after reload interval:', await page.locator('.intervals > button.on').innerText());

  // Scale modes.
  await page.getByRole('button', { name: 'log', exact: true }).click();
  await page.waitForTimeout(400);
  console.log('mode after log click:', await page.evaluate(() => window.__hl.chart.priceScale('right').options().mode));
  await page.keyboard.press('Alt+KeyP');
  await page.waitForTimeout(400);
  console.log('mode after Alt+P:', await page.evaluate(() => window.__hl.chart.priceScale('right').options().mode));
  await page.screenshot({ path: SHOT + '/after-percent.png' });
  await page.keyboard.press('Alt+KeyL');
  await page.waitForTimeout(800);

  // Undo / redo drawings.
  await page.keyboard.press('t');
  await page.mouse.click(X(0.3), Y(0.4)); await page.waitForTimeout(80);
  await page.mouse.click(X(0.6), Y(0.25)); await page.waitForTimeout(300);
  await page.keyboard.press('h');
  await page.mouse.click(X(0.5), Y(0.6)); await page.waitForTimeout(300);
  console.log('drawings:', await drawings());
  await page.screenshot({ path: SHOT + '/after-log-drawings.png' });
  await page.keyboard.press('Control+z'); await page.waitForTimeout(150);
  console.log('after undo:', await drawings());
  await page.keyboard.press('Control+z'); await page.waitForTimeout(150);
  console.log('after 2nd undo:', await drawings());
  await page.keyboard.press('Control+y'); await page.waitForTimeout(150);
  console.log('after redo:', await drawings());
  // Remove all, then undo brings them back.
  await page.getByRole('button', { name: 'Remove all drawings' }).click(); await page.waitForTimeout(150);
  console.log('after clear:', await drawings());
  await page.getByRole('button', { name: 'Undo' }).click(); await page.waitForTimeout(150);
  console.log('after undo clear:', await drawings(), '| undo title:', await page.getByRole('button', { name: 'Undo' }).getAttribute('title'));
  // Drag the trend line, undo puts it back.
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem('hs.drawings.BTC'))[0].a.p);
  await page.mouse.move(X(0.45), Y(0.325)); await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(X(0.45), Y(0.325 + i * 0.02));
  await page.mouse.up(); await page.waitForTimeout(200);
  const moved = await page.evaluate(() => JSON.parse(localStorage.getItem('hs.drawings.BTC'))[0].a.p);
  await page.keyboard.press('Control+z'); await page.waitForTimeout(150);
  const back = await page.evaluate(() => JSON.parse(localStorage.getItem('hs.drawings.BTC'))[0].a.p);
  console.log('drag moved:', moved !== before, 'undo restored:', back === before);

  // Undo indicators.
  const series = () => page.evaluate(() => window.__hl.chart.panes()[0].getSeries().length);
  const s0 = await series();
  await page.getByRole('button', { name: /Indicators/ }).click();
  await page.locator('.ind-add', { hasText: 'Bollinger' }).first().click();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  const s1 = await series();
  await page.keyboard.press('Control+z'); await page.waitForTimeout(500);
  console.log('indicator series:', s0, '→ add', s1, '→ undo', await series());
  console.log('errors:', JSON.stringify(errors.slice(0, 5)));
  await browser.close();
})();
