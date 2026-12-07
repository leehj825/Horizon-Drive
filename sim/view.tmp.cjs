const { chromium } = require('playwright');
(async () => {
  const [,, shape, out] = process.argv;
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox'] });
  for (const loft of [0, 1]) {
    const p = await b.newPage({ viewport: { width: 900, height: 420 } });
    const logs = []; p.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); }); p.on('pageerror', (e) => logs.push(e.message));
    await p.goto(`http://localhost:5173/sim-car.html?shape=${shape}&loft=${loft}`);
    await p.waitForFunction(() => window.done, null, { timeout: 20000 }).catch(() => {});
    await p.screenshot({ path: `${out}_${loft}.png` }); console.log(loft, logs.join('|')); await p.close();
  }
  await b.close();
})();
