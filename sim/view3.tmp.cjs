const { chromium } = require('playwright');
(async () => {
  const [,, out, qs] = process.argv;
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox'] });
  const p = await b.newPage({ viewport: { width: 900, height: 420 } });
  p.on('pageerror', (e) => console.log(e.message));
  await p.goto(`http://localhost:5173/sim-car.html?${qs}`);
  await p.waitForFunction(() => window.done, null, { timeout: 20000 }).catch(() => {});
  await p.screenshot({ path: out, clip: { x: 0, y: 0, width: 450, height: 210 } });
  await b.close();
})();
