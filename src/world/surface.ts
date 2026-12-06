import * as THREE from 'three';

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')!];
}

function rngOf(seed: number): () => number {
  let s = Math.floor(seed) % 2147483647 || 1;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

/** Tileable asphalt: speckle, dark smudges, hairline cracks. Mean brightness is high so the road colour stays in charge. */
export function asphaltTexture(seed = 5): THREE.CanvasTexture {
  const N = 256;
  const [c, g] = canvas(N, N);
  const rnd = rngOf(seed * 131 + 7);
  g.fillStyle = '#e4e4e4'; g.fillRect(0, 0, N, N);
  for (let i = 0; i < 9000; i++) {
    const v = 150 + Math.floor(rnd() * 105);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(Math.floor(rnd() * N), Math.floor(rnd() * N), 1 + (rnd() < 0.15 ? 1 : 0), 1);
  }
  const wrap = (fn: (ox: number, oy: number) => void) => { for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) fn(ox, oy); };
  for (let i = 0; i < 26; i++) { // oil / wear smudges
    const x = rnd() * N, y = rnd() * N, r = 10 + rnd() * 26, a = 0.1 + rnd() * 0.16;
    wrap((ox, oy) => {
      const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      gr.addColorStop(0, `rgba(70,70,76,${a})`); gr.addColorStop(1, 'rgba(70,70,76,0)');
      g.fillStyle = gr; g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
    });
  }
  g.lineWidth = 1;
  for (let i = 0; i < 9; i++) { // cracks
    let x = rnd() * N, y = rnd() * N, a = rnd() * Math.PI * 2;
    const pts: [number, number][] = [[x, y]];
    for (let k = 0; k < 9; k++) { a += (rnd() - 0.5) * 1.1; x += Math.cos(a) * (6 + rnd() * 12); y += Math.sin(a) * (6 + rnd() * 12); pts.push([x, y]); }
    wrap((ox, oy) => {
      g.strokeStyle = 'rgba(40,40,46,0.55)';
      g.beginPath(); pts.forEach(([px, py], k) => (k ? g.lineTo(px + ox, py + oy) : g.moveTo(px + ox, py + oy))); g.stroke();
    });
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// ---- road materials: world-space texture + wetness -----------------------------------------------------------------

const roadMats: { mat: THREE.MeshStandardMaterial; rough: number; metal: number }[] = [];

/** Texture a road material in world space (so long ribbons and instanced street planes tile at the same scale). */
/** Safe mode: plain materials, no custom shader patches or env reflections (for GPUs that choke on them). */
let safe = false;
export const setSafeMode = (v: boolean): void => { safe = v; };

export function applyAsphalt(mat: THREE.MeshStandardMaterial, tex: THREE.Texture, metersPerTile = 8): THREE.MeshStandardMaterial {
  if (safe) return mat;
  mat.map = tex;
  mat.roughnessMap = tex;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTile = { value: 1 / metersPerTile };
    sh.vertexShader = sh.vertexShader
      .replace('void main() {', 'uniform float uTile;\nvoid main() {')
      .replace('#include <uv_vertex>', `#include <uv_vertex>
#ifdef USE_MAP
{
  vec4 wp = vec4(position, 1.0);
  #ifdef USE_INSTANCING
    wp = instanceMatrix * wp;
  #endif
  wp = modelMatrix * wp;
  vMapUv = wp.xz * uTile;
  #ifdef USE_ROUGHNESSMAP
    vRoughnessMapUv = vMapUv;
  #endif
}
#endif`);
  };
  mat.customProgramCacheKey = () => 'asphalt-world-uv';
  roadMats.push({ mat, rough: mat.roughness, metal: mat.metalness });
  return mat;
}

export function resetRoadMats(): void { roadMats.length = 0; }

/** Wet roads reflect the environment (the same blurred sky/neon the cars use) and get glossy. 0 = dry, 1 = soaked. */
export function setRoadWetness(env: THREE.Texture | null, wet: number): void {
  if (safe) return;
  for (const r of roadMats) {
    const w = env ? wet : 0;
    r.mat.envMap = w > 0 ? env : null;
    r.mat.envMapIntensity = 0.2 + w * 1.5;
    r.mat.roughness = r.rough + (Math.min(r.rough, 0.3) - r.rough) * w;
    r.mat.metalness = r.metal + (0.3 - r.metal) * w;
    r.mat.needsUpdate = true;
  }
}

// ---- backdrop: skyline / ridge ring, clouds, sun glow -----------------------------------------------------------------

export type SkylineKind = 'city' | 'town' | 'ridge' | 'mesa';

/** A 360° silhouette strip (transparent above the skyline). `lit` adds window lights for night looks. */
export function skylineTexture(kind: SkylineKind, fill: string, lit: 'neon' | 'warm' | null, seed = 3): THREE.CanvasTexture {
  const W = 2048, H = 256;
  const [c, g] = canvas(W, H);
  const rnd = rngOf(seed * 977 + 11);
  g.fillStyle = fill;
  if (kind === 'ridge' || kind === 'mesa') {
    // layered noise ridge; the strip wraps, so the profile is a sum of whole-number sine waves
    const waves = Array.from({ length: 7 }, (_, k) => ({ f: Math.round(2 + k * 2.3 + rnd() * 2), p: rnd() * 6.28, a: (kind === 'ridge' ? 1 : 0.6) / (1 + k * 0.55) }));
    g.beginPath(); g.moveTo(0, H);
    for (let x = 0; x <= W; x += 4) {
      let h = 0;
      for (const w of waves) h += Math.sin((x / W) * Math.PI * 2 * w.f + w.p) * w.a;
      h = (h + 2) / 4; // ~0..1
      if (kind === 'mesa') h = Math.floor(h * 6) / 6 + 0.04; // stepped buttes
      g.lineTo(x, H - (0.18 + h * 0.62) * H);
    }
    g.lineTo(W, H); g.closePath(); g.fill();
    if (kind === 'ridge') { // snow caps
      g.fillStyle = 'rgba(235,242,250,0.55)';
      for (let x = 0; x < W; x += 4) {
        let h = 0; for (const w of waves) h += Math.sin((x / W) * Math.PI * 2 * w.f + w.p) * w.a;
        h = (h + 2) / 4;
        const y = H - (0.18 + h * 0.62) * H;
        if (h > 0.62) g.fillRect(x, y, 4, (h - 0.62) * 70);
      }
    }
    return finish(c);
  }
  const maxH = kind === 'city' ? 0.86 : 0.45;
  let x = 0;
  const winCols = lit === 'neon' ? ['#19e6ff', '#ff3fa6', '#ffd24a', '#ffffff', '#8a5bff'] : ['#ffcf8a', '#ffe9b8', '#ffb45a'];
  while (x < W) {
    const w = 14 + rnd() * (kind === 'city' ? 34 : 26);
    const h = (0.12 + Math.pow(rnd(), kind === 'city' ? 1.7 : 2.2) * maxH) * H;
    g.fillStyle = fill;
    g.fillRect(x, H - h, w, h);
    if (rnd() < 0.3) g.fillRect(x + w / 2 - 1, H - h - 14 - rnd() * 16, 2, 22); // antenna
    if (lit) {
      for (let wy = H - h + 6; wy < H - 4; wy += 7) for (let wx = x + 3; wx < x + w - 3; wx += 6) {
        if (rnd() < 0.22) { g.fillStyle = winCols[Math.floor(rnd() * winCols.length)]; g.fillRect(wx, wy, 3, 3); }
      }
    }
    x += w + (rnd() < 0.25 ? 6 + rnd() * 14 : 0);
  }
  return finish(c);
}

function finish(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Puffy cloud strip (white on transparent). */
export function cloudTexture(seed = 9): THREE.CanvasTexture {
  const W = 1024, H = 256;
  const [c, g] = canvas(W, H);
  const rnd = rngOf(seed * 313 + 5);
  for (let i = 0; i < 22; i++) {
    const cx = rnd() * W, cy = 70 + rnd() * 120, n = 6 + Math.floor(rnd() * 7), size = 24 + rnd() * 34;
    for (const ox of [-W, 0, W]) for (let k = 0; k < n; k++) {
      const x = cx + ox + (k - n / 2) * size * 0.8 + (rnd() - 0.5) * size * 0.4, y = cy + (rnd() - 0.5) * size * 0.5, r = size * (0.6 + rnd() * 0.7);
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(255,255,255,0.55)'); gr.addColorStop(0.6, 'rgba(255,255,255,0.22)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }
  return finish(c);
}

export function sunGlowTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(128, 128);
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.18, 'rgba(255,255,255,0.35)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.08)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
