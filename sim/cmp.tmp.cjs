const { chromium } = require('playwright');
(async () => {
  const [,, car, out] = process.argv;
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox'] });
  for (const loft of [0, 1]) {
    const page = await browser.newPage({ viewport: { width: 900, height: 520 } });
    const logs = [];
    page.on('console', (m) => { if (['error'].includes(m.type())) logs.push(m.text()); });
    page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
    await page.addInitScript((c) => { localStorage.setItem('hd_save_v1', JSON.stringify({ car: c })); }, car);
    await page.goto(`http://localhost:5173/?autostart=neon_street:time_attack&level=3&bloom=0&loft=${loft}`);
    await page.waitForTimeout(4000);
    await page.evaluate(() => { const g = window.__hd; g.camera?.position && 0; });
    await page.screenshot({ path: `${out}_${loft}.png` });
    console.log(loft, logs.join('|'));
    await page.close();
  }
  await browser.close();
})();
