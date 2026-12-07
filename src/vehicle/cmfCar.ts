import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CarShape } from './CarMeshBuilder';
import { buildLoftCar } from './loftCar';
import { CAR_SPECS } from './carSpecs';

/** Which .cmf file (public/models) replaces the hand-built body of each shape. The hatch has no custom model. */
const FILES: Partial<Record<CarShape, string>> = { coupe: 'sports_car', muscle: 'musclecar', hyper: 'supercar' };
/** One-piece .glb supercars (wheels are split into their own meshes). */
const GLB_FILES: Partial<Record<CarShape, string>> = { super1: 'supercar1', super2: 'supercar2', super3: 'supercar3', super4: 'supercar4', super5: 'supercar5', super6: 'supercar6', car1: 'car1', car2: 'car2', car3: 'car3', car4: 'car4', car5: 'car5', car6: 'car6', car7: 'car7', car8: 'car8', car9: 'car9', car10: 'car10', car11: 'car11' };

export interface CmfWheel { geo: THREE.BufferGeometry; cx: number; cy: number; cz: number; radius: number }

export interface CmfCar {
  /** Body mesh geometry in car space (length 1, ground at y = 0, front +z). */
  body: THREE.BufferGeometry;
  wheels: CmfWheel[];
  width: number;
  height: number;
  emissive: THREE.Texture | null;
  /** Extra PBR maps for the .glb cars. */
  maps?: { normal: THREE.Texture | null; metalRough: THREE.Texture | null };
  /** Roof height (without any wing), for fitting accessories. */
  roof?: number;
  /** Half length of the model, for scaling to the car's length. */
  length?: number;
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
    const geo = make(p.indexStart, p.indexCount, [cx, cy, cz]);
    geo.setAttribute('normal', (geo.getAttribute('normal') as THREE.BufferAttribute).clone()); // own copy: the stream is shared between parts
    straightenWheel(geo);
    return { geo, cx, cy, cz, radius: p.radius ?? 0.07 };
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

/** Swap the hue of saturated, bright pixels (the paint) for `color`, keeping the shading. */
function recolour(src: ImageData, color: number): HTMLCanvasElement {
  const tr = (color >> 16) & 255, tg = (color >> 8) & 255, tb = color & 255;
  const out = document.createElement('canvas');
  out.width = src.width; out.height = src.height;
  const ctx = out.getContext('2d')!;
  const d = ctx.createImageData(src.width, src.height);
  for (let i = 0; i < src.data.length; i += 4) {
    const r = src.data[i], g = src.data[i + 1], b = src.data[i + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mx > 60 && (mx - mn) / mx > 0.4) {
      const k = Math.min(1.25, mx / 215);
      d.data[i] = Math.min(255, tr * k); d.data[i + 1] = Math.min(255, tg * k); d.data[i + 2] = Math.min(255, tb * k);
    } else { d.data[i] = r; d.data[i + 1] = g; d.data[i + 2] = b; }
    d.data[i + 3] = 255;
  }
  ctx.putImageData(d, 0, 0);
  return out;
}

/** Some models come with the wheels already toed or steered: find the axle from the vertices (the thin direction of the disc) and turn it back to the X axis. */
function straightenWheel(g: THREE.BufferGeometry): void {
  const pos = g.getAttribute('position');
  const ix = g.getIndex();
  const used = ix ? Array.from(new Set(Array.from(ix.array as ArrayLike<number>))) : Array.from({ length: pos.count }, (_, i) => i);
  let mx = 0, mz = 0;
  for (const i of used) { mx += pos.getX(i); mz += pos.getZ(i); }
  mx /= used.length; mz /= used.length;
  let sxx = 0, szz = 0, sxz = 0;
  for (const i of used) { const x = pos.getX(i) - mx, z = pos.getZ(i) - mz; sxx += x * x; szz += z * z; sxz += x * z; }
  // axle = eigenvector of the xz covariance with the smaller eigenvalue
  const phiBig = 0.5 * Math.atan2(2 * sxz, sxx - szz); // angle of the major axis from +x
  let phi = phiBig + Math.PI / 2;                       // minor axis (the axle)
  while (phi > Math.PI / 2) phi -= Math.PI;
  while (phi < -Math.PI / 2) phi += Math.PI;
  if (Math.abs(phi) < 0.01 || Math.abs(phi) > 0.7) return; // already straight, or implausible
  g.rotateY(phi);
  g.computeBoundingBox();
}

async function decodeGlb(url: string): Promise<CmfCar> {
  const gltf = await new GLTFLoader().loadAsync(url);
  gltf.scene.updateWorldMatrix(true, true);
  const found: THREE.Mesh[] = [];
  gltf.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) found.push(o as THREE.Mesh); });
  const bodyMesh = found.find((m) => m.name.startsWith('body')) ?? found[0];
  if (!bodyMesh) throw new Error('no mesh in ' + url);
  const wheelMeshes = found.filter((m) => m !== bodyMesh && m.name.startsWith('wheel'));
  const world = (m: THREE.Mesh) => { const g = m.geometry.clone(); g.applyMatrix4(m.matrixWorld); return g; };
  const bodyGeo = world(bodyMesh);
  const wGeos = wheelMeshes.map(world);
  const box = new THREE.Box3();
  for (const g of [bodyGeo, ...wGeos]) { g.computeBoundingBox(); box.union(g.boundingBox!); }
  const len = box.max.z - box.min.z;
  const ox = (box.max.x + box.min.x) / 2, oy = box.min.y, oz = (box.max.z + box.min.z) / 2;
  const norm = (g: THREE.BufferGeometry) => { g.translate(-ox, -oy, -oz); g.scale(1 / len, 1 / len, 1 / len); };
  norm(bodyGeo);
  const wheels: CmfWheel[] = wheelMeshes.map((m, i) => {
    const c = (m.userData.center as number[]) ?? [0, 0, 0];
    const v = new THREE.Vector3(c[0], c[1], c[2]).applyMatrix4(m.matrixWorld).sub(new THREE.Vector3(ox, oy, oz)).multiplyScalar(1 / len);
    const g = wGeos[i];
    norm(g);
    g.translate(-v.x, -v.y, -v.z);
    straightenWheel(g);
    return { geo: g, cx: v.x, cy: v.y, cz: v.z, radius: ((m.userData.radius as number) ?? 0.08) / len };
  });
  const sm = bodyMesh.material as THREE.MeshStandardMaterial;
  const bmp = sm.map!.image as CanvasImageSource & { width: number; height: number };
  const cv = document.createElement('canvas');
  cv.width = bmp.width; cv.height = bmp.height;
  const c2 = cv.getContext('2d', { willReadFrequently: true })!;
  c2.drawImage(bmp, 0, 0);
  const src = c2.getImageData(0, 0, cv.width, cv.height);
  const paints = new Map<number, THREE.Texture>();
  const paintTexture = (color: number): THREE.Texture => {
    const hit = paints.get(color);
    if (hit) return hit;
    const t = new THREE.CanvasTexture(recolour(src, color));
    t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    paints.set(color, t);
    return t;
  };
  bodyGeo.computeBoundingBox();
  const size = new THREE.Vector3();
  bodyGeo.boundingBox!.getSize(size);
  return { body: bodyGeo, wheels, width: size.x, height: size.y, emissive: null, maps: { normal: sm.normalMap, metalRough: sm.metalnessMap }, paintTexture };
}

const listeners: ((shape: CarShape) => void)[] = [];
/** Called whenever a car model finishes loading (the garage rebuilds the showroom car if it was waiting for it). */
export const onCarLoaded = (cb: (shape: CarShape) => void): void => { listeners.push(cb); };

async function loadOne(shape: CarShape): Promise<void> {
  if (cache.has(shape)) return;
  // default: cars generated in code from their measured specs; ?loft=0 loads the reference model files instead
  if (CAR_SPECS[shape] && !(typeof location !== 'undefined' && /[?&]loft=0/.test(location.search))) { cache.set(shape, buildLoftCar(CAR_SPECS[shape])); for (const cb of listeners) cb(shape); return; }
  try {
    const cmf = (FILES as Partial<Record<CarShape, string>>)[shape];
    const glb = (GLB_FILES as Partial<Record<CarShape, string>>)[shape];
    if (cmf) {
      const res = await fetch(`${import.meta.env.BASE_URL}models/${cmf}.cmf`);
      if (!res.ok) return;
      cache.set(shape, await decode(await res.arrayBuffer()));
    } else if (glb) cache.set(shape, await decodeGlb(`${import.meta.env.BASE_URL}models/${glb}.glb`));
    else return;
    for (const cb of listeners) cb(shape);
  } catch { /* keep the procedural body */ }
}

/**
 * Fetch and decode the custom car models; failures just leave the hand-built bodies in place.
 * The `first` shape is awaited; the others load in the background so the game starts quickly.
 */
export async function loadCmfCars(first?: CarShape): Promise<void> {
  if (typeof document === 'undefined') return;
  const all = [...Object.keys(FILES), ...Object.keys(GLB_FILES)] as CarShape[];
  if (first) await loadOne(first);
  let chain = Promise.resolve();
  for (const s of all) if (s !== first) chain = chain.then(() => loadOne(s));
  if (!first) await chain;
}
