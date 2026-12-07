import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CmfCar, CmfWheel } from './cmfCar';

/** Compact description of a car body, measured from a reference model: top/bottom height fields over z stations × half-width columns. */
export interface CarSpec {
  S: number; C: number; SY: number; zmin: number; zmax: number; hmax: number; wmax: number;
  w: string; top: string; bot: string; col: string; side: string; mr: string; smr: string; wing: string;
  wheels: { x: number; y: number; z: number; r: number; wd: number }[];
}

const un = (b64: string): Uint8Array => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

// atlas layout: body plan map (left) and side view map (right) on top, flat swatches in the bottom strip
const AW = 512, AH = 512, MAPH = 0.86;
const SW = { tyre: 0.08, rim: 0.28, dark: 0.48, black: 0.68, chrome: 0.88 };
const swV = 0.94;

function swatch(g: THREE.BufferGeometry, u: number): THREE.BufferGeometry {
  const n = g.getAttribute('position').count;
  const uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { uv[i * 2] = u; uv[i * 2 + 1] = swV; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

function wheelGeo(r: number, wd: number): THREE.BufferGeometry {
  const h = wd / 2;
  const prof: THREE.Vector2[] = [[0.64, -0.95], [0.84, -1], [0.95, -0.82], [1, -0.45], [1, 0.45], [0.95, 0.82], [0.84, 1], [0.64, 0.95]]
    .map(([rr, a]) => new THREE.Vector2(rr * r, a * h));
  const tyre = new THREE.LatheGeometry(prof, 20); tyre.rotateZ(Math.PI / 2);
  const parts: THREE.BufferGeometry[] = [swatch(tyre, SW.tyre)];
  const barrel = new THREE.CylinderGeometry(r * 0.64, r * 0.64, wd * 0.78, 20, 1, true); barrel.rotateZ(Math.PI / 2);
  parts.push(swatch(barrel, SW.dark));
  for (const sx of [-1, 1]) {
    const disc = new THREE.CylinderGeometry(r * 0.5, r * 0.5, wd * 0.05, 18); disc.rotateZ(Math.PI / 2); disc.translate(sx * h * 0.55, 0, 0);
    parts.push(swatch(disc, SW.dark));
    const lip = new THREE.TorusGeometry(r * 0.63, wd * 0.045, 6, 20); lip.rotateY(Math.PI / 2); lip.translate(sx * h * 0.82, 0, 0);
    parts.push(swatch(lip, SW.chrome));
    for (let k = 0; k < 5; k++) {
      const sp = new THREE.BoxGeometry(wd * 0.07, r * 1.2, r * 0.17);
      sp.rotateX(k * Math.PI / 5 + (sx > 0 ? 0 : Math.PI / 10)); sp.translate(sx * h * 0.8, 0, 0);
      parts.push(swatch(sp, SW.rim));
    }
  }
  const hub = new THREE.CylinderGeometry(r * 0.15, r * 0.15, wd * 0.95, 8); hub.rotateZ(Math.PI / 2);
  parts.push(swatch(hub, SW.chrome));
  return mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)), false)!;
}

/** Build the loft body: a closed shell between the top and bottom surfaces, mirrored across x. */
function bodyGeo(sp: CarSpec): THREE.BufferGeometry {
  const { S, C } = sp;
  const w = un(sp.w), top = un(sp.top), bot = un(sp.bot);
  const dz = (sp.zmax - sp.zmin) / (S - 1);
  const M = 2 * C - 1;
  const X = (s: number, m: number) => Math.sign(m - (C - 1)) * (Math.abs(m - (C - 1)) / (C - 1)) * (w[s] / 255) * sp.wmax;
  const Y = (arr: Uint8Array, s: number, m: number) => (arr[s * C + Math.abs(m - (C - 1))] / 255) * sp.hmax;
  const pos: number[] = [], uvs: number[] = [], idx: number[] = [];
  const uvOf = (x: number, z: number): [number, number] => [(x / sp.wmax + 1) / 4 * 0.995 + 0.0025, ((sp.zmax - z) / (sp.zmax - sp.zmin)) * MAPH];
  const sideUv = (z: number, y: number): [number, number] => [0.5 + ((z - sp.zmin) / (sp.zmax - sp.zmin)) * 0.495 + 0.0025, (1 - y / sp.hmax) * MAPH];
  const addV = (x: number, y: number, z: number, uv: [number, number]) => { pos.push(x, y, z); uvs.push(uv[0], uv[1]); return pos.length / 3 - 1; };
  const dark: [number, number] = [SW.dark, swV];
  // top
  const t0 = pos.length / 3;
  for (let s = 0; s < S; s++) for (let m = 0; m < M; m++) { const x = X(s, m), z = sp.zmin + s * dz; addV(x, Y(top, s, m), z, uvOf(x, z)); }
  for (let s = 0; s < S - 1; s++) for (let m = 0; m < M - 1; m++) {
    const a = t0 + s * M + m, b = a + 1, c = a + M, d = c + 1;
    idx.push(a, b, c, b, d, c); // z increases with s, x with m: (a,b,c) faces +y
  }
  // bottom
  const b0 = pos.length / 3;
  for (let s = 0; s < S; s++) for (let m = 0; m < M; m++) { const x = X(s, m), z = sp.zmin + s * dz; addV(x, Y(bot, s, m), z, dark); }
  for (let s = 0; s < S - 1; s++) for (let m = 0; m < M - 1; m++) {
    const a = b0 + s * M + m, b = a + 1, c = a + M, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  // sides use the side-view map
  for (const m of [0, M - 1]) {
    const s0 = pos.length / 3;
    for (let s = 0; s < S; s++) {
      const x = X(s, m), z = sp.zmin + s * dz;
      const yt = Y(top, s, m), yb = Y(bot, s, m);
      addV(x, yt, z, sideUv(z, yt)); addV(x, yb, z, sideUv(z, yb));
    }
    for (let s = 0; s < S - 1; s++) {
      const a = s0 + s * 2, b = a + 1, c = a + 2, d = a + 3;
      if (m === 0) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
    }
  }
  // end caps
  for (const s of [0, S - 1]) {
    const c0 = pos.length / 3;
    for (let m = 0; m < M; m++) { const x = X(s, m), z = sp.zmin + s * dz; addV(x, Y(top, s, m), z, dark); addV(x, Y(bot, s, m), z, dark); }
    for (let m = 0; m < M - 1; m++) {
      const a = c0 + m * 2, b = a + 1, c = a + 2, d = a + 3; // a top(m), b bot(m), c top(m+1), d bot(m+1)
      if (s === 0) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
    }
  }
  // wing: thin slab over the cells flagged as floating above the deck, plus two uprights
  const wingA = un(sp.wing);
  const slabs: THREE.BufferGeometry[] = [];
  let wMin = M, wMax = -1, wsMin = S, wsMax = -1;
  for (let s = 0; s < S; s++) for (let m = 0; m < M; m++) {
    const wy = (wingA[s * C + Math.abs(m - (C - 1))] / 255) * sp.hmax;
    if (wy <= 0) continue;
    wMin = Math.min(wMin, m); wMax = Math.max(wMax, m); wsMin = Math.min(wsMin, s); wsMax = Math.max(wsMax, s);
    const x = X(s, m), z = sp.zmin + s * dz;
    const bx = new THREE.BoxGeometry(Math.abs(X(s, Math.min(M - 1, m + 1)) - x) + 0.002, 0.012, dz + 0.001);
    bx.translate(x, wy - 0.006, z);
    const uv = uvOf(x, z), n = bx.getAttribute('uv').count;
    const a = new Float32Array(n * 2); for (let i = 0; i < n; i++) { a[i * 2] = uv[0]; a[i * 2 + 1] = uv[1]; }
    bx.setAttribute('uv', new THREE.BufferAttribute(a, 2));
    slabs.push(bx);
  }
  if (slabs.length) {
    const sMid = Math.round((wsMin + wsMax) / 2);
    for (const m of [wMin + 2, wMax - 2]) {
      const x = X(sMid, m), z = sp.zmin + sMid * dz, y0 = Y(top, sMid, m), y1 = (wingA[sMid * C + Math.abs(m - (C - 1))] / 255) * sp.hmax;
      const bx = new THREE.BoxGeometry(0.012, Math.max(0.01, y1 - y0), 0.03);
      bx.translate(x, (y0 + y1) / 2, z);
      const n = bx.getAttribute('uv').count, a = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) { a[i * 2] = SW.black; a[i * 2 + 1] = swV; }
      bx.setAttribute('uv', new THREE.BufferAttribute(a, 2));
      slabs.push(bx);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; } // flip: faces point outwards
  g.setIndex(idx);
  g.computeVertexNormals();
  if (slabs.length) {
    const merged = mergeGeometries([g, ...slabs], false)!;
    merged.computeBoundingBox();
    return merged;
  }
  g.computeBoundingBox();
  return g;
}

/** Bake the plan and side maps (bilinear over the measured cell colours) plus the swatch strip. */
function atlas(sp: CarSpec): { img: ImageData; mrImg: ImageData } {
  const { S, C, SY } = sp;
  const col = un(sp.col), side = un(sp.side), w = un(sp.w), mr = un(sp.mr), smr = un(sp.smr);
  const img = new ImageData(AW, AH), mrImg = new ImageData(AW, AH);
  const d = img.data, md = mrImg.data;
  const half = AW / 2;
  for (let py = 0; py < AH; py++) {
    const v = py / AH;
    for (let px = 0; px < AW; px++) {
      const o = (py * AW + px) * 4;
      let r = 0, g = 0, b = 0, mg = 200, mb = 0;
      if (v < MAPH) {
        mg = 0; mb = 0;
        if (px < half) {
          const sf = (1 - v / MAPH) * (S - 1);
          const x = ((px + 0.5) / half * 2 - 1) * sp.wmax;
          const s0 = Math.max(0, Math.min(S - 2, Math.floor(sf))), ts = sf - s0;
          for (let k = 0; k < 2; k++) {
            const s = s0 + k, ws = Math.max(0.001, (w[s] / 255) * sp.wmax);
            const jf = Math.min(C - 1, Math.abs(x) / ws * (C - 1));
            const j0 = Math.min(C - 2, Math.floor(jf)), tj = jf - j0;
            const wt = k ? ts : 1 - ts;
            for (let l = 0; l < 2; l++) {
              const q = (s * C + j0 + l) * 3, ww = wt * (l ? tj : 1 - tj);
              r += col[q] * ww; g += col[q + 1] * ww; b += col[q + 2] * ww;
              const q2 = (s * C + j0 + l) * 2; mg += mr[q2] * ww; mb += mr[q2 + 1] * ww;
            }
          }
        } else {
          const sf = ((px - half + 0.5) / half) * (S - 1);
          const kf = Math.max(0, Math.min(SY - 1, (v / MAPH) * SY - 0.5));
          const s0 = Math.max(0, Math.min(S - 2, Math.floor(sf))), ts = sf - s0;
          const k0 = Math.max(0, Math.min(SY - 2, Math.floor(kf))), tk = kf - k0;
          for (let a = 0; a < 2; a++) for (let c = 0; c < 2; c++) {
            const q = ((s0 + a) * SY + k0 + c) * 3, ww = (a ? ts : 1 - ts) * (c ? tk : 1 - tk);
            r += side[q] * ww; g += side[q + 1] * ww; b += side[q + 2] * ww;
            const q2 = ((s0 + a) * SY + k0 + c) * 2; mg += smr[q2] * ww; mb += smr[q2 + 1] * ww;
          }
        }
      } else if (v > 0.9 && v < 0.98) {
        const u = px / AW;
        const hit = Object.entries(SW).sort((a, c) => Math.abs(a[1] - u) - Math.abs(c[1] - u))[0][0];
        [mg, mb] = hit === 'tyre' ? [230, 0] : hit === 'rim' ? [70, 230] : hit === 'dark' ? [150, 100] : hit === 'black' ? [200, 0] : [40, 255];
        [r, g, b] = hit === 'tyre' ? [22, 23, 27] : hit === 'rim' ? [205, 210, 218] : hit === 'dark' ? [48, 50, 56] : hit === 'black' ? [10, 10, 12] : [235, 238, 244];
      }
      d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = 255;
      md[o] = 0; md[o + 1] = mg; md[o + 2] = mb; md[o + 3] = 255;
    }
  }
  return { img, mrImg };
}

/** A car built entirely in code from its measured spec; plugs into the same slot as the loaded models. */
export function buildLoftCar(sp: CarSpec): CmfCar {
  const body = bodyGeo(sp);
  const { img, mrImg } = atlas(sp);
  const mrCv = document.createElement('canvas');
  mrCv.width = AW; mrCv.height = AH;
  mrCv.getContext('2d')!.putImageData(mrImg, 0, 0);
  const metalRough = new THREE.CanvasTexture(mrCv);
  metalRough.flipY = false; metalRough.colorSpace = THREE.NoColorSpace;
  const paints = new Map<number, THREE.Texture>();
  const paintTexture = (color: number): THREE.Texture => {
    const hit = paints.get(color);
    if (hit) return hit;
    const tr = (color >> 16) & 255, tg = (color >> 8) & 255, tb = color & 255;
    const cv = document.createElement('canvas');
    cv.width = AW; cv.height = AH;
    const ctx = cv.getContext('2d')!;
    const out = ctx.createImageData(AW, AH);
    for (let i = 0; i < img.data.length; i += 4) {
      const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if (mx > 60 && (mx - mn) / mx > 0.4) {
        const k = Math.min(1.25, mx / 215); // saturated bright pixels are paint: swap the hue, keep the shading
        out.data[i] = Math.min(255, tr * k); out.data[i + 1] = Math.min(255, tg * k); out.data[i + 2] = Math.min(255, tb * k);
      } else { out.data[i] = r; out.data[i + 1] = g; out.data[i + 2] = b; }
      out.data[i + 3] = 255;
    }
    ctx.putImageData(out, 0, 0);
    const t = new THREE.CanvasTexture(cv);
    t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    paints.set(color, t);
    return t;
  };
  const wheels: CmfWheel[] = sp.wheels.map((w) => ({ geo: wheelGeo(w.r, w.r * 0.7), cx: w.x, cy: w.y, cz: w.z, radius: w.r }));
  return { body, wheels, width: sp.wmax * 2, height: sp.hmax, emissive: null, maps: { normal: null, metalRough }, paintTexture };
}
