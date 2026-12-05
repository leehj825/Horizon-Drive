import { Game, type GameOptions } from './game';
import './ui/style.css';
import { setupTouch } from './ui/touch';
import { setSafeMode } from './world/surface';
import { CARS, type CarId } from './data/cars';
import { loadCmfCars } from './vehicle/cmfCar';
import type { BiomeId } from './data/biomes';
import type { RaceMode } from './data/progression';

const q = new URLSearchParams(location.search);
const opts: GameOptions = {};
const auto = q.get('autostart');
if (auto) {
  const [biome, mode] = auto.split(':');
  opts.autostart = { biome: (biome || 'neon_street') as BiomeId, mode: (mode || 'time_attack') as RaceMode, extra: { weather: (q.get('weather') || 'default') as 'default' | 'rain' | 'fog' | 'night', reverse: q.get('reverse') === '1', routeSeed: Number(q.get('seed')) || 0 } };
}
if (q.has('level')) opts.level = Math.max(1, Math.min(5, Number(q.get('level')) || 1));
if (q.get('bot') === '1') opts.autopilot = true;
if (q.get('bloom') === '0') opts.quality = { ...opts.quality, bloom: false };
if (q.get('shadows') === '0') opts.quality = { ...opts.quality, shadows: false };

// surface any start-up failure on the loading splash instead of hanging silently
const showFail = (m: string): void => {
  const sp = document.getElementById('splash');
  if (sp && !(window as unknown as { __hd?: unknown }).__hd) {
    let n = document.getElementById('bootErr');
    if (!n) { n = document.createElement('pre'); n.id = 'bootErr'; n.style.cssText = 'position:absolute;left:12px;right:12px;bottom:12px;color:#ff8a8a;font:12px monospace;white-space:pre-wrap;max-height:40%;overflow:auto'; sp.appendChild(n); }
    n.textContent += m + '\n';
  }
};
window.addEventListener('error', (e) => showFail(String(e.message || e.error)));
window.addEventListener('unhandledrejection', (e) => showFail(String((e.reason && e.reason.message) || e.reason)));

function savedShape(): ReturnType<() => (typeof CARS)[CarId]['shape']> | undefined {
  try { const id = (JSON.parse(localStorage.getItem('hd_save_v1') || '{}') as { car?: CarId }).car; return CARS[id ?? 'coupe']?.shape; } catch { return undefined; }
}

let safe = q.get('safe') === '1';

async function boot(): Promise<void> {
  // custom car bodies: never block start-up on them (slow network / missing files keep the built-in bodies)
  await Promise.race([loadCmfCars(savedShape()).catch(() => {}), new Promise<void>((r) => setTimeout(r, 6000))]);
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const ui = document.getElementById('ui') as HTMLElement;
  setSafeMode(safe);
  if (safe) opts.quality = { ...opts.quality, bloom: false, shadows: false, pixelRatio: 1 };
  const game = new Game(canvas, ui, opts);
  setupTouch(game.input);
  (window as unknown as { __hd: Game }).__hd = game;
  // the first frame is up: fade the loading splash out
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const sp = document.getElementById('splash');
    if (!sp) return;
    sp.style.opacity = '0';
    setTimeout(() => sp.remove(), 600);
  }));
}
boot().catch((e) => {
  if (!safe) { safe = true; console.warn('start-up failed, retrying in safe mode', e); void boot().catch((e2) => showFail('Failed to start: ' + (e2 instanceof Error ? (e2.stack || e2.message) : String(e2)))); return; }
  showFail('Failed to start: ' + (e instanceof Error ? (e.stack || e.message) : String(e)));
  console.error(e);
});

// a stuck start-up offers the safe mode (plain materials, no bloom/shadows)
window.setTimeout(() => {
  const sp = document.getElementById('splash');
  if (!sp || (window as unknown as { __hd?: unknown }).__hd || document.getElementById('safeBtn')) return;
  const a = document.createElement('a');
  a.id = 'safeBtn'; a.href = '?safe=1'; a.textContent = 'Taking long? Start in safe mode';
  a.style.cssText = 'position:absolute;left:50%;top:70%;transform:translateX(-50%);color:#19e6ff;font:14px sans-serif;padding:10px 16px;border:1px solid #19e6ff;border-radius:10px;text-decoration:none';
  sp.appendChild(a);
}, 12000);
