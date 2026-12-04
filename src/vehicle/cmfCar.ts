import * as THREE from 'three';
import type { CarShape } from './CarMeshBuilder';

/** Which .cmf file (public/models) replaces the hand-built body of each shape. The hatch has no custom model. */
const FILES: Partial<Record<CarShape, string>> = { coupe: 'sports_car', muscle: 'musclecar', hyper: 'supercar' };

export interface CmfWheel { geo: THREE.BufferGeometry; cx: number; cy: number; cz: number; radius: number }

export interface CmfCar {
  /** Body mesh geometry in car space (length 1, ground at y = 0, front +z). */
  body: THREE.BufferGeometry;
  wheels: CmfWheel[];
  width: number;
  height: number;
  emissive: THREE.Texture | null;
  /** Atlas texture with the body paint recoloured (cached per colour). */
  paintTexture(color: number): THREE.Texture;
}

const cache = new Map<CarShape, CmfCar>();

export const getCmfCar = (shape: CarShape): CmfCar | undefined => cache.get(shape);

interface StreamInfo { type: string; per: number; count: number; offset: number; length: number }

async function decode(buf: ArrayBuffer): Promise<CmfCar> {
  const dv = new DataView(buf);
  const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
  if (magic !== 'CMF1') throw new Error('not a .cmf file');
  const hl = dv.getUint32(8, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 12, hl)));
  const base = 12 + hl;
  const st = header.streams as Record<string, StreamInfo>;
  const f32 = (s: StreamInfo) => new Float32Array(buf.slice(base + s.offset, base + s.offset + s.length));
  const pos = f32(st.position), nor = f32(st.normal), uv = f32(st.uv);
  const idx = new Uint32Array(buf.slice(base + st.index.offset, base + st.index.offset + st.index.length));
  const make = (start: number, count: number, shift: [number, number, number]): THREE.BufferGeometry => {
    const g = new THREE.BufferGeometry();
    const p = new Float32Array(pos);
    for (let i = 0; i < p.length; i += 3) { p[i] -= shift[0]; p[i + 1] -= shift[1]; p[i + 2] -= shift[2]; }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(new THREE.BufferAttribute(idx.slice(start, start + count), 1));
    // drop unused vertices' cost: geometry shares the full vertex buffers, only the index subset differs
    return g;
  };
  const parts = header.parts as { name: string; indexStart: number; indexCount: number; center?: number[]; radius?: number }[];
  const bodyPart = parts.find((p) => p.name === 'body')!;
  const body = make(bodyPart.indexStart, bodyPart.indexCount, [0, 0, 0]);
  const wheels: CmfWheel[] = parts.filter((p) => p.center).map((p) => {
    const [cx, cy, cz] = p.center!;
    return { geo: make(p.indexStart, p.indexCount, [cx, cy, cz]), cx, cy, cz, radius: p.radius ?? 0.07 };
  });

  const tex = header.textures as Record<string, { mime: string; offset: number; length: number }>;
  const img = async (t: { mime: string; offset: number; length: number }) =>
    createImageBitmap(new Blob([new Uint8Array(buf, base + t.offset, t.length)], { type: t.mime }));
  const baseBmp = await img(tex.base);
  const cv = document.createElement('canvas');
  cv.width = baseBmp.width; cv.height = baseBmp.height;
  const cx2 = cv.getContext('2d', { willReadFrequently: true })!;
  cx2.drawImage(baseBmp, 0, 0);
  const src = cx2.getImageData(0, 0, cv.width, cv.height);
  let emissive: THREE.Texture | null = null;
  if (tex.emissive) {
    emissive = new THREE.Texture(await img(tex.emissive));
    emissive.flipY = false; emissive.colorSpace = THREE.SRGBColorSpace; emissive.needsUpdate = true;
  }
  const paints = new Map<number, THREE.Texture>();
  const out = document.createElement('canvas');
  out.width = cv.width; out.height = cv.height;
  const octx = out.getContext('2d')!;
  const paintTexture = (color: number): THREE.Texture => {
    const hit = paints.get(color);
    if (hit) return hit;
    const tr = (color >> 16) & 255, tg = (color >> 8) & 255, tb = color & 255;
    const d = octx.createImageData(src.width, src.height);
    for (let i = 0; i < src.data.length; i += 4) {
      const r = src.data[i], g = src.data[i + 1], b = src.data[i + 2];
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      // saturated, bright pixels are paint: swap the hue for the chosen colour but keep the shading
      if (mx > 60 && (mx - mn) / mx > 0.4) {
        const k = Math.min(1.25, mx / 215);
        d.data[i] = Math.min(255, tr * k); d.data[i + 1] = Math.min(255, tg * k); d.data[i + 2] = Math.min(255, tb * k);
      } else { d.data[i] = r; d.data[i + 1] = g; d.data[i + 2] = b; }
      d.data[i + 3] = 255;
    }
    octx.putImageData(d, 0, 0);
    const t = new THREE.CanvasTexture(document.createElement('canvas'));
    const c2 = t.image as HTMLCanvasElement;
    c2.width = out.width; c2.height = out.height;
    c2.getContext('2d')!.drawImage(out, 0, 0);
    t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.needsUpdate = true;
    paints.set(color, t);
    return t;
  };
  return { body, wheels, width: header.vehicle.width, height: header.vehicle.height, emissive, paintTexture };
}

/** Fetch and decode the custom car models; failures just leave the hand-built bodies in place. */
export async function loadCmfCars(): Promise<void> {
  if (typeof document === 'undefined') return;
  await Promise.all((Object.entries(FILES) as [CarShape, string][]).map(async ([shape, name]) => {
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}models/${name}.cmf`);
      if (!res.ok) return;
      cache.set(shape, await decode(await res.arrayBuffer()));
    } catch { /* keep the procedural body */ }
  }));
}
