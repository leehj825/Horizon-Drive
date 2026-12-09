const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox'] });
  const p = await b.newPage({ viewport: { width: 800, height: 380 } });
  p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.addInitScript(() => localStorage.setItem('hd_save_v1', JSON.stringify({ credits: 99999, techParts: 99 })));
  await p.goto('http://localhost:5173/?bloom=0&safe=1');
  await p.waitForTimeout(3500);
  const g = await p.evaluate(() => { const h = window.__hd; return Object.keys(h).filter((k) => /menu/i.test(k)); });
  console.log(g);
  await p.evaluate(() => { const h = window.__hd; (h.menus || h.menu).show('garage'); });
  await p.waitForTimeout(800);
  const r = await p.evaluate(async () => {
    const root = document.getElementById('screen');
    const sc = [root, ...root.querySelectorAll('*')].filter((e) => e.scrollHeight > e.clientHeight + 1 && ['auto', 'scroll'].includes(getComputedStyle(e).overflowY));
    sc.forEach((e) => (e.scrollTop = 9999));
    const before = sc.map((e) => Math.round(e.scrollTop));
    const btn = root.querySelector('[data-act="paint"]:not(.on)') || root.querySelector('[data-act="glow"]') || root.querySelector('[data-act="equip"]');
    const act = btn && btn.getAttribute('data-act');
    btn && btn.click();
    await new Promise((r) => setTimeout(r, 400));
    const root2 = document.getElementById('screen');
    const sc2 = [root2, ...root2.querySelectorAll('*')].filter((e) => e.scrollHeight > e.clientHeight + 1 && ['auto', 'scroll'].includes(getComputedStyle(e).overflowY));
    return { act, before, after: sc2.map((e) => Math.round(e.scrollTop)) };
  });
  console.log(JSON.stringify(r));
  await b.close();
})();
