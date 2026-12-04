import * as THREE from 'three';
import type { BiomePreset } from '../data/biomes';
import { featuresFor, type LocationFeatures } from '../data/upgrades';
import type { Rect, TrackFeatures } from '../vehicle/CarController';
import { Fireworks } from '../fx/Particles';
import { dashGeometry, ribbonGeometry, wallGeometry } from './ribbon';
import { along, instanceParts, mulberry32, scatter, stdMat, unitBox, unitCone, unitCyl, type Placement } from './PropFactory';
import { adTexture, bannerTexture, checkerTexture, chevronTexture, glowTexture, jumbotronTexture, kerbTexture, windowTexture } from './textures';
import type { Track } from './track';
import { buildCity } from './CityBuilder';
import { applyAsphalt, asphaltTexture } from './surface';
import { mergeStatic } from './mergeStatic';

export type SignalState = 'green' | 'amber' | 'red';

/** A signalled crossroads (cross traffic runs while racers face red). */
export interface Intersection {
  s: number;
  x: number;
  z: number;
  /** Unit vector along the cross street (the track's left normal). */
  cx: number;
  cz: number;
  /** Track heading at the junction. */
  heading: number;
  /** Half-width of the cross street. */
  halfStreet: number;
  setSignal(state: SignalState): void;
}

export interface BuiltTrack {
  intersections: Intersection[];
  group: THREE.Group;
  features: TrackFeatures;
  /** Extra coins (ramp bonus arcs) in world coordinates. */
  bonusCoins: { x: number; y: number; z: number }[];
  fireworks: Fireworks | null;
  update(dt: number, time: number): void;
  dispose(): void;
}

/** Builds road, walls, scenery and the Location Lv.1~5 additions for one biome. */
export function buildTrack(track: Track, preset: BiomePreset, level: number, opts: { perk?: string | null } = {}): BuiltTrack {
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const mats = <T extends { dispose(): void }>(m: T): T => { disposables.push(m); return m; };
  const geom = (g: THREE.BufferGeometry): THREE.BufferGeometry => { disposables.push(g); return g; };
  const feat: LocationFeatures = featuresFor(level);
  const rng = mulberry32(preset.trackShape.seed * 977 + level);
  const hw = track.halfWidth;
  const W = hw + track.shoulder;
  const L = track.length;
  const animators: ((dt: number, time: number) => void)[] = [];
  const addMesh = (g: THREE.BufferGeometry, m: THREE.Material, y = 0, receive = true): THREE.Mesh => {
    const mesh = new THREE.Mesh(geom(g), m);
    mesh.position.y = y;
    mesh.receiveShadow = receive;
    group.add(mesh);
    return mesh;
  };
  const wantInst = (placements: Placement[], parts: Parameters<typeof instanceParts>[2]) => {
    for (const p of parts) { disposables.push(p.geo); disposables.push(p.mat); }
    return instanceParts(group, placements, parts);
  };

  // ---- ground ----
  const isCoast = preset.id === 'coast_highway';
  const isWater = isCoast || preset.id === 'harbor_docks';
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(9000, 9000),
    mats(new THREE.MeshStandardMaterial({ color: preset.groundColor, roughness: isWater ? 0.25 : 0.95, metalness: isWater ? 0.1 : 0, flatShading: true })),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = isWater ? -0.9 : -0.06;
  ground.receiveShadow = true;
  disposables.push(ground.geometry);
  group.add(ground);

  const dbl = <T extends THREE.Material>(m: T): T => { m.side = THREE.DoubleSide; return m; };

  if (isCoast) {
    // sand causeway the road sits on
    for (const sgn of [1, -1]) {
      addMesh(ribbonGeometry(track, { latA: sgn * (W - 0.5), latB: sgn * (W + 34), y: -0.04, vScale: 30 }), mats(dbl(stdMat(preset.shoulderColor))));
    }
  }

  const city = !!track.city;
  const asphaltTex = asphaltTexture(preset.trackShape.seed);
  disposables.push(asphaltTex);
  if (city) animators.push(...buildCity(track, preset, group, disposables, asphaltTex));

  // ---- road surface ----
  const road = applyAsphalt(mats(dbl(stdMat(preset.roadColor, { roughness: preset.id === 'neon_street' ? 0.32 : 0.9, metalness: preset.id === 'neon_street' ? 0.25 : 0 }))), asphaltTex);
  addMesh(ribbonGeometry(track, { latA: -hw, latB: hw, y: 0.02, vScale: 12 }), road);
  for (const sgn of [1, -1]) {
    addMesh(ribbonGeometry(track, { latA: sgn * hw, latB: sgn * (W + 0.1), y: 0.0, vScale: 12 }), mats(dbl(stdMat(preset.shoulderColor))));
  }

  // lane markings
  const laneMat = mats(dbl(new THREE.MeshBasicMaterial({ color: preset.laneColor })));
  // lane dividers: none on a race circuit, one centre line on two-lane roads, evenly spaced on a highway
  for (let k = 1; k < Math.max(1, preset.lanes); k++) {
    addMesh(dashGeometry(track, -hw + (k * 2 * hw) / preset.lanes, 0.35, 4.5, 11, 0.035), laneMat, 0, false);
  }
  const glowL = preset.id === 'neon_street' ? 0xff3fa6 : preset.laneColor;
  const glowR = preset.id === 'neon_street' ? 0x19e6ff : preset.laneColor;
  addMesh(ribbonGeometry(track, { latA: hw - 0.7, latB: hw - 0.35, y: 0.035 }), mats(dbl(new THREE.MeshBasicMaterial({ color: glowL }))), 0, false);
  addMesh(ribbonGeometry(track, { latA: -hw + 0.35, latB: -hw + 0.7, y: 0.035 }), mats(dbl(new THREE.MeshBasicMaterial({ color: glowR }))), 0, false);
  if (preset.id !== 'neon_street' && !city) {
    const kerb = kerbTexture(preset.id === 'alpine_pass' ? '#d94a2b' : '#e23b3b');
    disposables.push(kerb);
    const kerbMat = mats(dbl(new THREE.MeshBasicMaterial({ map: kerb })));
    for (const sgn of [1, -1]) addMesh(ribbonGeometry(track, { latA: sgn * hw, latB: sgn * (hw + 1.1), y: 0.03, vScale: 2.2 }), kerbMat, 0, false);
  }

  // start / finish line
  const checker = checkerTexture();
  disposables.push(checker);
  addMesh(ribbonGeometry(track, { latA: -hw, latB: hw, y: 0.045, s0: L - 1.2, s1: L + 1.2, vScale: 2.4 }), mats(dbl(new THREE.MeshBasicMaterial({ map: checker }))), 0, false);

  // neon drift zones
  const zoneCol = preset.cityStyle === 'harbor' ? [0xffa23a, 0xffc27a] : preset.cityStyle === 'day' ? [0x2f8cff, 0x8ac4ff] : [0xff3fa6, 0xff7ac8];
  for (const [a, b] of track.driftZones) {
    addMesh(ribbonGeometry(track, { latA: -hw + 0.8, latB: hw - 0.8, y: 0.04, s0: a * L, s1: b * L }), mats(dbl(new THREE.MeshBasicMaterial({ color: zoneCol[0], transparent: true, opacity: 0.14, depthWrite: false }))), 0, false);
    addMesh(dashGeometry(track, 0, 1.2, 5, 14, 0.042, a * L, b * L), mats(dbl(new THREE.MeshBasicMaterial({ color: zoneCol[1], transparent: true, opacity: 0.8 }))), 0, false);
  }

  // ---- signalled junctions (street racing): open the walls, add cross street, crosswalks and signals ----
  const intersections: Intersection[] = [];
  const STREET = preset.route ? hw : 6.5;
  if (preset.traffic.cross > 0) {
    const avoidS = [0, L, ...track.driftZones.map(([a, b]) => ((a + b) / 2) * L)];
    let spots: number[];
    if (city) {
      // signalled junctions: spread over the lap, away from the start line and corners
      const pool = track.crossings.filter((s) => s > 90 && s < L - 90);
      spots = [];
      const want = preset.traffic.cross;
      for (let k = 0; k < want; k++) {
        const target = ((k + 0.5) / want) * L;
        const pick = pool.filter((s) => !spots.includes(s)).sort((a, b) => Math.abs(a - target) - Math.abs(b - target))[0];
        if (pick !== undefined) spots.push(pick);
      }
      spots.sort((a, b) => a - b);
    } else {
      spots = track.pickStraights(preset.traffic.cross, Math.max(260, L / (preset.traffic.cross + 1) * 0.8), avoidS);
    }
    const signalCol: Record<SignalState, number> = { green: 0x35ff7a, amber: 0xffc928, red: 0xff2a3a };
    const crossMat = applyAsphalt(mats(dbl(stdMat(preset.roadColor, { roughness: preset.id === 'neon_street' ? 0.32 : 0.9, metalness: preset.id === 'neon_street' ? 0.25 : 0, flatShading: false }))), asphaltTex);
    const white = mats(new THREE.MeshBasicMaterial({ color: 0x8a93ad }));
    const stripeP: Placement[] = [];
    const dashP: Placement[] = [];
    const poleP: Placement[] = [];
    const stopP: Placement[] = [];
    const poleBodyMat = stdMat(0x232734, { metalness: 0.5, roughness: 0.5 });
    const arrowGeo = (() => { const sh = new THREE.Shape(); sh.moveTo(0, 2.2); sh.lineTo(0.9, 0.8); sh.lineTo(0.3, 0.8); sh.lineTo(0.3, -1.6); sh.lineTo(-0.3, -1.6); sh.lineTo(-0.3, 0.8); sh.lineTo(-0.9, 0.8); sh.closePath(); const g = new THREE.ShapeGeometry(sh); g.rotateX(-Math.PI / 2); return geom(g); })();
    for (const s of spots) {
      track.wallGaps.push([s - STREET - 1, s + STREET + 1, 0]);
      const i = track.indexAt(s);
      const x = track.px[i], z = track.pz[i], h = track.heading(i);
      const cx = track.nx(i), cz = track.nz(i);
      if (!city) {
        const sg = new THREE.PlaneGeometry(2 * (W + 80), STREET * 2);
        sg.rotateX(-Math.PI / 2);
        const street = new THREE.Mesh(geom(sg), crossMat);
        street.position.set(x, 0.037, z); street.rotation.y = h; street.receiveShadow = true;
        group.add(street);
      }
      for (const dir of [-1, 1]) {
        for (let lat = -hw + 1; lat <= hw - 0.9; lat += 1.7) {
          const sp = track.pointAt(s + dir * (STREET + 2.4), lat);
          stripeP.push({ x: sp.x, y: 0.045, z: sp.z, rot: h, sx: 0.8, sy: 0.04, sz: 3.4 });
        }
        if (!city) for (let u = hw + 2; u < W + 76; u += 7.5) dashP.push({ x: x + cx * dir * u, y: 0.05, z: z + cz * dir * u, rot: h + Math.PI / 2, sx: 0.3, sy: 0.04, sz: 3.4 });
      }
      // signal heads for approaching racers (mounted both sides, light faces back up the road)
      const lightMat = mats(new THREE.MeshBasicMaterial({ color: signalCol.green }));
      const sig = track.pointAt(s - STREET - 7, 0);
      for (const side of [-1, 1]) {
        const lat = side * (W + 0.9);
        const pp = track.pointAt(s - STREET - 7, lat);
        poleP.push({ x: pp.x, y: 0, z: pp.z, rot: h, sx: 1, sy: 1, sz: 1 });
        const lamp = new THREE.Mesh(geom(new THREE.BoxGeometry(0.55, 0.55, 0.12)), lightMat);
        lamp.position.set(pp.x, 5.15, pp.z);
        lamp.rotation.y = h + Math.PI;
        lamp.translateZ(0.3);
        group.add(lamp);
      }
      void sig;
      // stop lines + lane arrows, mast arm with hanging heads over the approach lanes
      for (const dir of [-1, 1]) {
        const sl = track.pointAt(s + dir * (STREET + 6.2), dir < 0 ? -hw / 2 : hw / 2);
        stopP.push({ x: sl.x, y: 0.046, z: sl.z, rot: h, sx: hw - 0.8, sy: 0.04, sz: 0.5 });
        const ap = track.pointAt(s + dir * (STREET + 14), dir < 0 ? -hw / 2 : hw / 2);
        const arrow = new THREE.Mesh(arrowGeo, white);
        arrow.position.set(ap.x, 0.05, ap.z);
        arrow.rotation.y = h + (dir < 0 ? 0 : Math.PI);
        group.add(arrow);
      }
      {
        const mp = track.pointAt(s - STREET - 7, 0);
        const beam = new THREE.Mesh(geom(new THREE.BoxGeometry(0.22, 0.22, hw + W + 1.8)), poleBodyMat);
        beam.position.set(mp.x, 5.55, mp.z);
        beam.rotation.y = h + Math.PI / 2;
        beam.translateX(0);
        beam.position.x += cx * -(hw + W) * 0 ;
        group.add(beam);
        const hp = track.pointAt(s - STREET - 7, -hw / 2);
        const head = new THREE.Mesh(geom(new THREE.BoxGeometry(0.5, 0.5, 0.12)), lightMat);
        head.position.set(hp.x, 5.1, hp.z);
        head.rotation.y = h + Math.PI;
        head.translateZ(0.3);
        group.add(head);
      }
      intersections.push({
        s, x, z, cx, cz, heading: h, halfStreet: STREET,
        setSignal(state) { lightMat.color.setHex(signalCol[state]); },
      });
    }
    wantInst(stopP, [{ geo: unitBox(), mat: white.clone() }]);
    wantInst(stripeP, [{ geo: unitBox().translate(0, 0, 0), mat: white }]);
    wantInst(dashP, [{ geo: unitBox(), mat: white.clone() }]);
    const poleMat = stdMat(0x232734, { metalness: 0.5, roughness: 0.5 });
    wantInst(poleP, [
      { geo: unitCyl(0.12, 0.14, 6), mat: poleMat, local: new THREE.Matrix4().compose(new THREE.Vector3(0, 0, 0), new THREE.Quaternion(), new THREE.Vector3(1, 5.2, 1)) },
      { geo: unitBox(), mat: poleMat.clone(), local: new THREE.Matrix4().compose(new THREE.Vector3(0, 4.85, 0), new THREE.Quaternion(), new THREE.Vector3(0.8, 0.8, 0.5)) },
    ]);
  }
  // ---- Lv.4 cut-through alleys: open the walls at both mouths, floor, edge lights, gate and signs ----
  const alleyCoins: { x: number; y: number; z: number }[] = [];
  if (track.alleys.length) {
    const alleyRoad = mats(dbl(stdMat(preset.roadColor, { roughness: 0.6, flatShading: false })));
    const edgeCol = preset.id === 'neon_street' ? 0x19e6ff : preset.cityStyle === 'harbor' ? 0xffa23a : 0x2f8cff;
    const edgeMat = mats(dbl(new THREE.MeshBasicMaterial({ color: edgeCol })));
    const dashMat = mats(new THREE.MeshBasicMaterial({ color: preset.laneColor }));
    const bt = bannerTexture('SHORTCUT', '#ffffff', '#08131f', '#' + edgeCol.toString(16).padStart(6, '0')); disposables.push(bt);
    const bannerMat = mats(new THREE.MeshBasicMaterial({ map: bt, side: THREE.DoubleSide }));
    const postMat = mats(stdMat(0x232734, { metalness: 0.4, roughness: 0.5 }));
    const dashP: Placement[] = [];
    for (const a of track.alleys) {
      track.wallGaps.push([a.sA - a.hh - 0.6, a.sA + a.hh + 0.6, a.sideA]);
      track.wallGaps.push([a.sB - a.hh - 0.6, a.sB + a.hh + 0.6, a.sideB]);
      const mx = (a.ax + a.bx) / 2, mz = (a.az + a.bz) / 2, rot = Math.atan2(a.dx, a.dz);
      const flat = (w: number, y: number, mat: THREE.Material, ox = 0) => {
        const g = new THREE.PlaneGeometry(w, a.len); g.rotateX(-Math.PI / 2);
        const m = new THREE.Mesh(geom(g), mat);
        m.position.set(mx + a.px * ox, y, mz + a.pz * ox); m.rotation.y = rot; m.receiveShadow = true;
        group.add(m);
      };
      flat(2 * a.hh, 0.085, alleyRoad);
      flat(0.34, 0.095, edgeMat, a.hh - 0.4);
      flat(0.34, 0.095, edgeMat, -(a.hh - 0.4));
      for (let u = W + 2; u < a.len - W - 2; u += 6) dashP.push({ x: a.ax + a.dx * u, y: 0.1, z: a.az + a.dz * u, rot, sx: 0.28, sy: 0.04, sz: 2.4 });
      for (let u = W + 4; u <= a.len - W - 4; u += (a.len - 2 * W - 8) / 6) alleyCoins.push({ x: a.ax + a.dx * u, y: 0.9, z: a.az + a.dz * u });
      // gate over the mouth (street A side) and a roadside board before it
      const gx = a.ax + a.dx * (W + 0.8), gz = a.az + a.dz * (W + 0.8);
      for (const sg of [-1, 1]) {
        const p = new THREE.Mesh(geom(new THREE.BoxGeometry(0.5, 6, 0.5)), postMat);
        p.position.set(gx + a.px * sg * (a.hh + 0.5), 3, gz + a.pz * sg * (a.hh + 0.5)); group.add(p);
      }
      const beam = new THREE.Mesh(geom(new THREE.BoxGeometry(2 * a.hh + 2, 0.5, 0.5)), postMat);
      beam.position.set(gx, 6.1, gz); beam.rotation.y = rot + Math.PI / 2; group.add(beam);
      const banner = new THREE.Mesh(geom(new THREE.PlaneGeometry(2 * a.hh + 0.4, 1.3)), bannerMat);
      banner.position.set(gx - a.dx * 0.3, 5.2, gz - a.dz * 0.3); banner.lookAt(a.ax, 5.2, a.az); group.add(banner);
      const sp = track.pointAt(a.sA - 24, a.sideA * (W - 0.4));
      const board = new THREE.Mesh(geom(new THREE.PlaneGeometry(6, 1.6)), bannerMat);
      board.position.set(sp.x, 3.6, sp.z);
      const behind = track.pointAt(a.sA - 70, 0); board.lookAt(behind.x, 3.6, behind.z); group.add(board);
      const stand = new THREE.Mesh(geom(new THREE.BoxGeometry(0.3, 3.6, 0.3)), postMat); stand.position.set(sp.x, 1.8, sp.z); group.add(stand);
    }
    wantInst(dashP, [{ geo: unitBox(), mat: dashMat }]);
  }

  // ---- road-closed barricades across the side streets the race does not use ----
  if (city) {
    const signalled = intersections.map((it) => it.s);
    const closed = track.crossings.filter((c) => !signalled.some((q) => Math.abs(q - c) < 5));
    const barP: Placement[] = [];
    const lampP: Placement[] = [];
    for (const c of closed) for (const side of [-1, 1]) {
      for (let k = 0; k < 4; k++) {
        const sp = track.pointAt(c - 4.5 + k * 3, side * (W + 0.9));
        const i = track.indexAt(c);
        barP.push({ x: sp.x, y: 0, z: sp.z, rot: track.heading(i), sx: 0.5, sy: 1.1, sz: 2.9, color: new THREE.Color(k % 2 ? 0xf4f4f4 : 0xd8382e) });
      }
      for (const k of [-4.5, 4.5]) {
        const sp = track.pointAt(c + k, side * (W + 0.9));
        lampP.push({ x: sp.x, y: 1.1, z: sp.z, rot: track.heading(track.indexAt(c)), sx: 0.4, sy: 0.4, sz: 0.4 });
      }
    }
    wantInst(barP, [{ geo: unitBox(), mat: stdMat(0xffffff, { roughness: 0.6 }), colored: true, cast: true }]);
    const blink = new THREE.MeshBasicMaterial({ color: 0xffa21a });
    wantInst(lampP, [{ geo: unitBox(), mat: blink }]);
    animators.push((_dt, time) => { blink.color.setScalar(0); blink.color.setHex(Math.sin(time * 8) > 0 ? 0xffa21a : 0x3a2204); });
  }
  /** Lap ranges that are not open junction gaps (for wall decoration strips). */
  const solidRanges = (side = 0): [number, number][] => {
    const out: [number, number][] = [];
    let cur = 0;
    for (const [a, b] of [...track.wallGaps].filter((g) => g[2] === 0 || side === 0 || g[2] === side).sort((p, q) => p[0] - q[0])) { if (a > cur) out.push([cur, a]); cur = Math.max(cur, b); }
    if (cur < L) out.push([cur, L]);
    return out;
  };

  // ---- walls ----
  const wallMat = mats(dbl(stdMat(preset.wallColor, { roughness: 0.8 })));
  for (const sgn of [1, -1]) {
    addMesh(wallGeometry(track, sgn * W, preset.id === 'red_canyon' ? 0.7 : 1.05, 0.55), wallMat);
    if (preset.wallGlow !== null) {
      const glowMat = mats(dbl(new THREE.MeshBasicMaterial({ color: preset.wallGlow })));
      for (const [a, b] of solidRanges(sgn)) addMesh(ribbonGeometry(track, { latA: sgn * (W + 0.1), latB: sgn * (W + 0.42), y: 1.07, s0: a, s1: b }), glowMat, 0, false);
    }
  }
  if (preset.id === 'alpine_pass') {
    const posts = along(track, 7, W + 0.25, 0, L, [0.28, 1.5, 0.28]);
    const posts2 = along(track, 7, -(W + 0.25), 0, L, [0.28, 1.5, 0.28]);
    wantInst([...posts, ...posts2], [{ geo: unitBox(), mat: stdMat(0x5a3a22) }]);
  }

  // ---- tunnels (coast) ----
  for (const [a, b] of preset.tunnels) {
    const tunnelMat = mats(dbl(stdMat(0x6b7280, { roughness: 0.9 })));
    const H = 9.5, seg = 12;
    for (let k = 0; k < seg; k++) {
      const p0 = (k / seg) * Math.PI, p1 = ((k + 1) / seg) * Math.PI;
      const ds = track.length / track.n;
      const cnt = Math.round(((b - a) * L) / ds);
      const pos: number[] = [], idx: number[] = [];
      for (let j = 0; j <= cnt; j++) {
        const i = track.indexAt(a * L + (((b - a) * L) * j) / cnt);
        for (const ph of [p0, p1]) {
          const lat = Math.cos(ph) * (W + 0.3);
          pos.push(track.px[i] + track.nx(i) * lat, 1.0 + Math.sin(ph) * H, track.pz[i] + track.nz(i) * lat);
        }
        if (j < cnt) { const o = j * 2; idx.push(o, o + 2, o + 1, o + 1, o + 2, o + 3); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      addMesh(g, tunnelMat, 0, false);
    }
    // ceiling light strip + portal frames
    const ds = track.length / track.n;
    const cnt = Math.round(((b - a) * L) / ds);
    const pos: number[] = [], idx: number[] = [];
    for (let j = 0; j <= cnt; j++) {
      const i = track.indexAt(a * L + (((b - a) * L) * j) / cnt);
      for (const lat of [-0.5, 0.5]) pos.push(track.px[i] + track.nx(i) * lat, 1.0 + H - 0.05, track.pz[i] + track.nz(i) * lat);
      if (j < cnt) { const o = j * 2; idx.push(o, o + 2, o + 1, o + 1, o + 2, o + 3); }
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    lg.setIndex(idx);
    addMesh(lg, mats(dbl(new THREE.MeshBasicMaterial({ color: 0xcfbf90 }))), 0, false);
  }

  // ---- biome scenery (all levels) ----
  const tunnelSkip = (s: number) => preset.tunnels.some(([a, b]) => s > a * L - 40 && s < b * L + 40);
  const nearTunnel = (x: number, z: number) => {
    if (!preset.tunnels.length) return false;
    for (const [a, b] of preset.tunnels) for (let s = a * L; s <= b * L; s += 30) { const p = track.pointAt(s, 0); if (Math.hypot(p.x - x, p.z - z) < 40) return true; }
    return false;
  };
  const noTunnel = (arr: Placement[]) => arr.filter((p) => !nearTunnel(p.x, p.z));
  const lookup = (id: string) => preset.props.includes(id);

  if (lookup('cyberBuilding') && !city) {
    const win = windowTexture(preset.trackShape.seed);
    disposables.push(win);
    const place = scatter(track, rng, 150, 7, 85, (r) => [10 + r() * 16, 22 + r() * r() * 110, 10 + r() * 16], { clearance: 7 });
    wantInst(place, [{ geo: unitBox(), mat: new THREE.MeshStandardMaterial({ color: 0x1b1f33, map: win, emissive: 0xffffff, emissiveMap: win, emissiveIntensity: 1.1, roughness: 0.6, flatShading: true }), cast: false }]);
    // rooftop beacons
    wantInst(place.map((p) => ({ ...p, y: p.sy, sx: 1.2, sy: 2.4, sz: 1.2 })), [{ geo: unitBox(), mat: new THREE.MeshBasicMaterial({ color: 0xff3fa6 }) }]);
  }
  if (lookup('neonArch') && !city) {
    const place = along(track, 190, 0, 90, L - 60).filter((p) => !nearTunnel(p.x, p.z));
    const post = new THREE.MeshBasicMaterial({ color: 0x19e6ff });
    const beam = new THREE.MeshBasicMaterial({ color: 0xff3fa6 });
    wantInst(place, [
      { geo: unitBox(), mat: post, local: new THREE.Matrix4().compose(new THREE.Vector3(W + 0.8, 0, 0), new THREE.Quaternion(), new THREE.Vector3(0.7, 9, 0.7)) },
      { geo: unitBox(), mat: post.clone(), local: new THREE.Matrix4().compose(new THREE.Vector3(-(W + 0.8), 0, 0), new THREE.Quaternion(), new THREE.Vector3(0.7, 9, 0.7)) },
      { geo: unitBox(), mat: beam, local: new THREE.Matrix4().compose(new THREE.Vector3(0, 8.6, 0), new THREE.Quaternion(), new THREE.Vector3(2 * (W + 1.15), 0.7, 0.7)) },
    ]);
  }
  if (lookup('mesaRock')) {
    const mesa = new THREE.MeshStandardMaterial({ color: 0xb4532a, roughness: 0.95, flatShading: true });
    const big = scatter(track, rng, 34, 40, 340, (r) => { const w = 40 + r() * 80; return [w, 30 + r() * 80, w * (0.7 + r() * 0.5)]; }, { clearance: 28, radiusMul: 1 });
    wantInst(big, [{ geo: unitCyl(0.72, 1, 7), mat: mesa }, { geo: unitCyl(0.5, 0.74, 7), mat: new THREE.MeshStandardMaterial({ color: 0xd9743c, roughness: 0.95, flatShading: true }), local: new THREE.Matrix4().compose(new THREE.Vector3(0, 0.999, 0), new THREE.Quaternion(), new THREE.Vector3(0.9, 0.25, 0.9)) }]);
    const rocks = scatter(track, rng, 80, 5, 60, (r) => { const s = 1.2 + r() * 3.4; return [s * 1.3, s, s]; }, { radiusMul: 1 });
    const rg = new THREE.DodecahedronGeometry(1, 0); rg.translate(0, 0.5, 0);
    wantInst(rocks, [{ geo: rg, mat: new THREE.MeshStandardMaterial({ color: 0x9a4a28, roughness: 1, flatShading: true }) }]);
  }
  if (lookup('cactus')) {
    const place = scatter(track, rng, 90, 6, 90, (r) => { const s = 0.9 + r() * 1.3; return [s, s, s]; });
    const green = new THREE.MeshStandardMaterial({ color: 0x3f7a3a, roughness: 0.9, flatShading: true });
    wantInst(place, [
      { geo: unitCyl(0.4, 0.5, 6), mat: green, local: new THREE.Matrix4().compose(new THREE.Vector3(0, 0, 0), new THREE.Quaternion(), new THREE.Vector3(1, 4.2, 1)) },
      { geo: unitCyl(0.25, 0.28, 5), mat: green, local: new THREE.Matrix4().compose(new THREE.Vector3(0.75, 1.5, 0), new THREE.Quaternion(), new THREE.Vector3(1, 1.7, 1)) },
      { geo: unitCyl(0.25, 0.28, 5), mat: green, local: new THREE.Matrix4().compose(new THREE.Vector3(-0.7, 2.1, 0), new THREE.Quaternion(), new THREE.Vector3(1, 1.3, 1)) },
    ]);
  }
  if (lookup('woodenSign')) {
    const place = along(track, 160, W + 2.2, 70, L - 50, [1, 1, 1]);
    const wood = new THREE.MeshStandardMaterial({ color: 0x6a4527, flatShading: true });
    wantInst(place, [
      { geo: unitBox(), mat: wood, local: new THREE.Matrix4().compose(new THREE.Vector3(0, 0, 0), new THREE.Quaternion(), new THREE.Vector3(0.25, 2.4, 0.25)) },
      { geo: unitBox(), mat: new THREE.MeshStandardMaterial({ color: 0xe9b872, flatShading: true }), local: new THREE.Matrix4().compose(new THREE.Vector3(0, 1.7, 0), new THREE.Quaternion(), new THREE.Vector3(2.2, 0.9, 0.18)) },
    ]);
  }
  if (lookup('palmTree')) {
    const place = noTunnel(scatter(track, rng, 110, 3, 24, (r) => { const s = 0.8 + r() * 0.7; return [s, s, s]; }, { clearance: 2.5 }));
    const trunk = new THREE.MeshStandardMaterial({ color: 0x8a6a45, flatShading: true });
    const leaf = new THREE.MeshStandardMaterial({ color: 0x2f9e57, flatShading: true, side: THREE.DoubleSide });
    const parts: Parameters<typeof instanceParts>[2] = [{ geo: unitCyl(0.14, 0.24, 5), mat: trunk, local: new THREE.Matrix4().compose(new THREE.Vector3(0, 0, 0), new THREE.Quaternion(), new THREE.Vector3(1, 6.2, 1)), cast: false }];
    const lg = new THREE.BoxGeometry(0.7, 0.06, 3.4); lg.translate(0, 0, 1.7);
    for (let k = 0; k < 6; k++) parts.push({ geo: lg, mat: leaf, local: new THREE.Matrix4().compose(new THREE.Vector3(0, 6.2, 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.45, (k / 6) * Math.PI * 2, 0, 'YXZ')), new THREE.Vector3(1, 1, 1)) });
    wantInst(place, parts);
  }
  if (lookup('beachUmbrella')) {
    const place = noTunnel(scatter(track, rng, 36, 3, 18, (r) => { const s = 0.9 + r() * 0.4; return [s, s, s]; }, { clearance: 2.5 }));
    const cols = [0xff4f6d, 0xffd24a, 0x19c6ff, 0xffffff, 0x7bff9a];
    for (const p of place) p.color = new THREE.Color(cols[Math.floor(rng() * cols.length)]);
    wantInst(place, [
      { geo: unitCyl(0.05, 0.05, 5), mat: stdMat(0xe8e8e8), local: new THREE.Matrix4().compose(new THREE.Vector3(0, 0, 0), new THREE.Quaternion(), new THREE.Vector3(1, 2.4, 1)) },
      { geo: unitCone(1.5, 8), mat: stdMat(0xffffff, { side: THREE.DoubleSide }), colored: true, local: new THREE.Matrix4().compose(new THREE.Vector3(0, 2.1, 0), new THREE.Quaternion(), new THREE.Vector3(1, 0.6, 1)) },
    ]);
  }
  if (lookup('highwayArch')) {
    const place = along(track, 420, 0, 200, L - 80).filter((p) => !nearTunnel(p.x, p.z));
    const white = stdMat(0xf2f4f6);
    const sign = stdMat(0x1f7a4d, { emissive: 0x0a3a24, emissiveIntensity: 0.5 });
    wantInst(place, [
      { geo: unitBox(), mat: white, local: new THREE.Matrix4().compose(new THREE.Vector3(W + 0.9, 0, 0), new THREE.Quaternion(), new THREE.Vector3(0.7, 8.2, 0.7)) },
      { geo: unitBox(), mat: white.clone(), local: new THREE.Matrix4().compose(new THREE.Vector3(-(W + 0.9), 0, 0), new THREE.Quaternion(), new THREE.Vector3(0.7, 8.2, 0.7)) },
      { geo: unitBox(), mat: white.clone(), local: new THREE.Matrix4().compose(new THREE.Vector3(0, 8.2, 0), new THREE.Quaternion(), new THREE.Vector3(2 * (W + 1.25), 0.8, 0.8)) },
      { geo: unitBox(), mat: sign, local: new THREE.Matrix4().compose(new THREE.Vector3(0, 6.2, 0), new THREE.Quaternion(), new THREE.Vector3(9, 1.8, 0.25)) },
    ]);
  }
  if (lookup('overpass')) {
    const spots = track.pickStraights(3, Math.max(380, L / 4), [0, L]).filter((q) => !tunnelSkip(q) && q > 150 && q < L - 150);
    const place = spots.map((q) => { const i = track.indexAt(q); return { x: track.px[i], y: 0, z: track.pz[i], rot: track.heading(i), sx: 1, sy: 1, sz: 1 } as Placement; });
    const conc = stdMat(0xb9bec6, { roughness: 0.9 });
    const span = W + 9;
    const M = (x: number, y: number, z: number, sx: number, sy: number, sz: number) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(sx, sy, sz));
    wantInst(place, [
      { geo: unitBox(), mat: conc, local: M(0, 7.2, 0, 2 * span, 1.5, 17), cast: true },
      { geo: unitBox(), mat: conc.clone(), local: M(span - 0.2, 8.7, 0, 0.5, 1.1, 17) },
      { geo: unitBox(), mat: conc.clone(), local: M(-span + 0.2, 8.7, 0, 0.5, 1.1, 17) },
      { geo: unitBox(), mat: conc.clone(), local: M(W + 3, 0, 0, 2.4, 7.2, 5), cast: true },
      { geo: unitBox(), mat: conc.clone(), local: M(-(W + 3), 0, 0, 2.4, 7.2, 5), cast: true },
      { geo: unitBox(), mat: new THREE.MeshStandardMaterial({ color: 0x3a3f4a, roughness: 0.9 }), local: M(0, 8.2, 0, 2 * span - 2, 0.1, 15.5) },
    ]);
  }
  if (lookup('tireWall')) {
    // stacked tyres behind the run-off area, painted red/white in blocks like a real circuit
    const spots: Placement[] = [];
    let k = 0;
    for (let q = 0; q < L; q += 2.6, k++) {
      const i = track.indexAt(q);
      const corner = Math.abs(track.curv[i]) > 0.0025;
      if (!corner && k % 3 !== 0) continue;
      const col = new THREE.Color(Math.floor(k / 5) % 2 ? 0xe23b3b : 0xf2f2f2);
      for (const sgn of [-1, 1]) {
        const x = track.px[i] + track.nx(i) * sgn * (W + 0.7), z = track.pz[i] + track.nz(i) * sgn * (W + 0.7);
        spots.push({ x, y: 0, z, rot: 0, sx: 1, sy: 1, sz: 1, color: corner ? col : new THREE.Color(0x15171f) });
      }
    }
    const tyre = new THREE.CylinderGeometry(0.62, 0.62, 0.6, 10);
    wantInst(spots, [
      { geo: tyre.clone().translate(0, 0.3, 0), mat: stdMat(0xffffff, { roughness: 0.9 }), colored: true },
      { geo: tyre.clone().translate(0.15, 0.9, 0.1), mat: stdMat(0xffffff, { roughness: 0.9 }), colored: true },
    ]);
  }
  if (lookup('adBoard')) {
    const byAd: Placement[][] = [[], [], [], [], []];
    let n = 0;
    for (let q = 60; q < L - 40; q += 85, n++) {
      const i = track.indexAt(q);
      if (Math.abs(track.curv[i]) > 0.0015) continue;
      for (const sgn of [-1, 1]) byAd[(n + (sgn > 0 ? 2 : 0)) % 5].push({ x: track.px[i] + track.nx(i) * sgn * (W + 3.2), y: 1.1, z: track.pz[i] + track.nz(i) * sgn * (W + 3.2), rot: track.heading(i) + Math.PI / 2, sx: 1, sy: 1, sz: 1 });
    }
    byAd.forEach((pl, k) => {
      const tx = adTexture(k); disposables.push(tx);
      const m = new THREE.MeshBasicMaterial({ map: tx, side: THREE.DoubleSide });
      const g = new THREE.PlaneGeometry(8, 2.2);
      wantInst(pl, [{ geo: g, mat: m, local: new THREE.Matrix4().makeTranslation(0, 1.1, 0) }]);
    });
  }
  if (lookup('grandstand')) {
    // permanent grandstands along the start straight, left side
    const tierMat = new THREE.MeshStandardMaterial({ color: 0x48506a, roughness: 0.7, flatShading: true });
    for (let tier = 0; tier < 3; tier++) {
      const lat = W + 13 + tier * 3.6;
      const pl = along(track, 8, lat, L - 230, L + 230, [1, 1, 1]).map((p) => ({ ...p, sx: 8.2, sy: 1.6 + tier * 1.5, sz: 3.6 }));
      wantInst(pl, [{ geo: unitBox(), mat: tierMat.clone(), cast: true }]);
    }
    const crowd: Placement[] = [];
    for (let tier = 0; tier < 3; tier++) {
      const lat = W + 13 + tier * 3.6;
      for (let q = L - 226; q < L + 226; q += 2.1) {
        const i = track.indexAt(q);
        const jitter = (rng() - 0.5) * 1.4;
        crowd.push({ x: track.px[i] + track.nx(i) * (lat + jitter), z: track.pz[i] + track.nz(i) * (lat + jitter), y: 1.6 + tier * 1.5, rot: track.heading(i), sx: 0.55, sy: 1 + rng() * 0.3, sz: 0.5, color: new THREE.Color().setHSL(rng(), 0.7, 0.55) });
      }
    }
    wantInst(crowd, [{ geo: unitBox(), mat: stdMat(0xffffff, { roughness: 0.9 }), colored: true }]);
    const roof = along(track, 8, W + 16.6, L - 230, L + 230, [1, 1, 1]).map((p) => ({ ...p, y: 7.6, sx: 8.4, sy: 0.35, sz: 8.5 }));
    wantInst(roof, [{ geo: unitBox(), mat: stdMat(0xe23b3b, { roughness: 0.6 }) }]);
  }
  if (lookup('pineTree')) {
    const place = scatter(track, rng, 210, 4, 120, (r) => { const s = 0.9 + r() * 1.1; return [s, s, s]; }, { clearance: 3.5 });
    const trunk = stdMat(0x5a3a22);
    const pine = stdMat(0x2d6a4f);
    const snow = stdMat(0xf4fbff);
    wantInst(place, [
      { geo: unitCyl(0.25, 0.32, 5), mat: trunk, local: new THREE.Matrix4().compose(new THREE.Vector3(0, 0, 0), new THREE.Quaternion(), new THREE.Vector3(1, 2.2, 1)) },
      { geo: unitCone(2.2, 7), mat: pine, local: new THREE.Matrix4().compose(new THREE.Vector3(0, 1.6, 0), new THREE.Quaternion(), new THREE.Vector3(1, 3.2, 1)) },
      { geo: unitCone(1.7, 7), mat: pine.clone(), local: new THREE.Matrix4().compose(new THREE.Vector3(0, 3.6, 0), new THREE.Quaternion(), new THREE.Vector3(1, 2.8, 1)) },
      { geo: unitCone(1.0, 7), mat: snow, local: new THREE.Matrix4().compose(new THREE.Vector3(0, 5.5, 0), new THREE.Quaternion(), new THREE.Vector3(1, 2.2, 1)) },
    ]);
  }
  if (lookup('snowRock')) {
    const place = scatter(track, rng, 70, 5, 110, (r) => { const s = 1.5 + r() * r() * 9; return [s * 1.2, s, s]; }, { clearance: 4, radiusMul: 1 });
    const rg = new THREE.DodecahedronGeometry(1, 0); rg.translate(0, 0.4, 0);
    wantInst(place, [{ geo: rg, mat: stdMat(0xa7b3b8, { roughness: 1 }) }]);
    // distant peaks
    const peaks = scatter(track, rng, 16, 180, 700, (r) => { const s = 90 + r() * 140; return [s, s * (1.1 + r() * 0.8), s]; }, { clearance: 140, radiusMul: 1 });
    wantInst(peaks, [{ geo: unitCone(1, 6), mat: stdMat(0xdbe7ee) }, { geo: unitCone(0.5, 6), mat: stdMat(0xffffff), local: new THREE.Matrix4().compose(new THREE.Vector3(0, 0.62, 0), new THREE.Quaternion(), new THREE.Vector3(1, 0.4, 1)) }]);
  }

  // ---- Location Lv.2: sponsors, gantry, streetlights ----
  const nearJunction = (s: number) => intersections.some((it) => Math.abs(s - it.s) < 16);
  if (feat.sponsors || city) {
    const skipLamp = (s: number) => tunnelSkip(s) || nearJunction(s);
    const lampLat = city ? W - 0.9 : W + 1.4;
    const lampPos = [...along(track, city ? 40 : 52, lampLat, 20, L - 20, [1, 1, 1], skipLamp), ...along(track, city ? 40 : 52, -lampLat, 36, L - 20, [1, 1, 1], skipLamp)];
    const warm = preset.id === 'neon_street' ? 0xff9ad8 : 0xfff0c0;
    wantInst(lampPos, [
      { geo: unitCyl(0.1, 0.14, 5), mat: stdMat(0x2a2f3a), local: new THREE.Matrix4().compose(new THREE.Vector3(0, 0, 0), new THREE.Quaternion(), new THREE.Vector3(1, 7.5, 1)) },
      { geo: unitBox(), mat: new THREE.MeshBasicMaterial({ color: warm }), local: new THREE.Matrix4().compose(new THREE.Vector3(0, 7.4, 0), new THREE.Quaternion(), new THREE.Vector3(0.9, 0.22, 0.45)) },
    ]);
    if (preset.id === 'neon_street') {
      // wet-road light pools under every lamp
      const gt = glowTexture(); disposables.push(gt);
      const pool = new THREE.PlaneGeometry(1, 1); pool.rotateX(-Math.PI / 2);
      const poolMat = new THREE.MeshBasicMaterial({ map: gt, color: 0xff6fc0, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending });
      const pools = lampPos.map((p) => {
        const i = track.query(p.x, p.z, -1);
        const side = i.lat > 0 ? 1 : -1;
        const c = track.pointAt(i.s, side * (hw - 2.2));
        return { x: c.x, y: 0.048, z: c.z, rot: 0, sx: 16, sy: 1, sz: 16 } as Placement;
      });
      wantInst(pools, [{ geo: pool, mat: poolMat }]);
    }
  }
  if (feat.sponsors || preset.layout === 'circuit') {
    // start gantry
    const gantry = new THREE.Group();
    const frame = mats(stdMat(0x1f2430, { metalness: 0.4, roughness: 0.5 }));
    const gi = track.indexAt(0);
    gantry.position.set(track.px[gi], 0, track.pz[gi]);
    gantry.rotation.y = track.heading(gi);
    for (const sgn of [1, -1]) {
      const p = new THREE.Mesh(geom(new THREE.BoxGeometry(0.9, 9, 0.9)), frame); p.position.set(sgn * (W + 0.8), 4.5, 0); p.castShadow = true; gantry.add(p);
    }
    const beam = new THREE.Mesh(geom(new THREE.BoxGeometry(2 * (W + 1.25), 1.6, 1.0)), frame); beam.position.set(0, 9.2, 0); gantry.add(beam);
    const bt = bannerTexture('HORIZON DRIVE'); disposables.push(bt);
    const banner = new THREE.Mesh(geom(new THREE.PlaneGeometry(2 * W * 0.8, 1.4)), mats(new THREE.MeshBasicMaterial({ map: bt })));
    banner.position.set(0, 9.2, -0.52); banner.rotation.y = Math.PI; gantry.add(banner);
    const banner2 = banner.clone(); banner2.position.z = 0.52; banner2.rotation.y = 0; gantry.add(banner2);
    group.add(gantry);
    // billboards
    const bs = [0.1, 0.24, 0.4, 0.55, 0.7, 0.86];
    bs.forEach((f, k) => {
      const s = f * L;
      if (tunnelSkip(s)) return;
      const side = k % 2 ? 1 : -1;
      const i = track.indexAt(s);
      const bx = track.px[i] + track.nx(i) * side * (W + 6), bz = track.pz[i] + track.nz(i) * side * (W + 6);
      const at = adTexture(k); disposables.push(at);
      const board = new THREE.Mesh(geom(new THREE.PlaneGeometry(12, 6)), mats(new THREE.MeshBasicMaterial({ map: at, side: THREE.DoubleSide })));
      board.position.set(bx, 6.8, bz);
      board.lookAt(track.px[i], 6.8, track.pz[i]);
      const stand = new THREE.Mesh(geom(new THREE.BoxGeometry(0.5, 6.8, 0.5)), frame);
      stand.position.set(bx, 3.4, bz);
      group.add(board, stand);
    });
  }

  // ---- Location Lv.3: boost pads ----
  const features: TrackFeatures = { pads: [] };
  const bonusCoins: { x: number; y: number; z: number }[] = [];
  bonusCoins.push(...alleyCoins);
  const padS: number[] = [];
  if (feat.boostPads) {
    const racing = opts.perk === 'racing';
    const pads = track.pickStraights(racing ? 9 : 5, racing ? Math.max(130, L / 11) : Math.max(260, L / 6), [0, L]).filter((s) => !tunnelSkip(s));
    const ct = chevronTexture(preset.id === 'neon_street' ? '#19e6ff' : '#ffe14a'); disposables.push(ct);
    const padMat = mats(dbl(new THREE.MeshStandardMaterial({ map: ct, emissiveMap: ct, emissive: 0xffffff, emissiveIntensity: 0.9, roughness: 0.4 })));
    for (const s of pads) {
      padS.push(s);
      addMesh(ribbonGeometry(track, { latA: -4.2, latB: 4.2, y: 0.05, s0: s - 9, s1: s + 9, vScale: 9 }), padMat, 0, false);
      const i = track.indexAt(s);
      features.pads.push({ x: track.px[i], z: track.pz[i], dx: track.tx[i], dz: track.tz[i], w: 8.4, l: 18 } as Rect);
    }
    animators.push((_dt, time) => { padMat.emissiveIntensity = 0.75 + Math.sin(time * 6) * 0.25; });
  }

  // ---- Location Lv.4 on open roads: nitro gates (the city gets alley shortcuts instead) ----
  if (feat.shortcuts && !city) {
    const gateS = track.pickStraights(4, Math.max(300, L / 5), [0, L, ...padS]).filter((s) => !tunnelSkip(s));
    const gateCol = preset.surface === 'snow' ? 0x7fd8ff : preset.surface === 'dirt' ? 0xffc928 : 0x19e6ff;
    const gateMat = mats(new THREE.MeshBasicMaterial({ color: gateCol }));
    const lineMat = mats(dbl(new THREE.MeshBasicMaterial({ color: gateCol, transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending })));
    const gatePosts: Placement[] = [];
    for (const s of gateS) {
      const i = track.indexAt(s);
      features.pads.push({ x: track.px[i], z: track.pz[i], dx: track.tx[i], dz: track.tz[i], w: 2 * hw, l: 4, gate: true } as Rect);
      addMesh(ribbonGeometry(track, { latA: -hw, latB: hw, y: 0.055, s0: s - 1.2, s1: s + 1.2 }), lineMat, 0, false);
      gatePosts.push({ x: track.px[i], y: 0, z: track.pz[i], rot: track.heading(i), sx: 1, sy: 1, sz: 1 });
    }
    const half = hw + 1.4;
    wantInst(gatePosts, [
      { geo: unitBox(), mat: gateMat, local: new THREE.Matrix4().compose(new THREE.Vector3(half, 0, 0), new THREE.Quaternion(), new THREE.Vector3(0.6, 7.5, 0.6)) },
      { geo: unitBox(), mat: gateMat.clone(), local: new THREE.Matrix4().compose(new THREE.Vector3(-half, 0, 0), new THREE.Quaternion(), new THREE.Vector3(0.6, 7.5, 0.6)) },
      { geo: unitBox(), mat: gateMat.clone(), local: new THREE.Matrix4().compose(new THREE.Vector3(0, 7.2, 0), new THREE.Quaternion(), new THREE.Vector3(2 * half, 0.7, 0.7)) },
    ]);
  }

  // ---- Location Lv.5: grandstands, jumbotron, fireworks ----
  let fireworks: Fireworks | null = null;
  if (feat.festival) {
    const tierMat = mats(stdMat(0x39405a, { roughness: 0.7 }));
    const roofMat = mats(stdMat(preset.id === 'neon_street' ? 0xff3fa6 : 0xe23b6b, { emissive: 0x330814, emissiveIntensity: 0.5 }));
    for (let tier = 0; tier < 3; tier++) {
      const lat = -(W + 9 + tier * 3.6);
      const pl = along(track, 8, lat, L - 70, L + 40, [1, 1, 1]).map((p) => ({ ...p, sx: 8.2, sy: 1.6 + tier * 1.5, sz: 3.6 }));
      wantInst(pl, [{ geo: unitBox(), mat: tierMat.clone(), cast: true }]);
    }
    const crowd: Placement[] = [];
    for (let tier = 0; tier < 3; tier++) {
      const lat = -(W + 9 + tier * 3.6);
      for (let s = L - 68; s < L + 38; s += 2.1) {
        const i = track.indexAt(s);
        const jitter = (rng() - 0.5) * 1.4;
        crowd.push({
          x: track.px[i] + track.nx(i) * (lat + jitter), z: track.pz[i] + track.nz(i) * (lat + jitter),
          y: 1.6 + tier * 1.5, rot: track.heading(i), sx: 0.55, sy: 1 + rng() * 0.3, sz: 0.5,
          color: new THREE.Color().setHSL(rng(), 0.7, 0.55),
        });
      }
    }
    wantInst(crowd, [{ geo: unitBox(), mat: stdMat(0xffffff, { roughness: 0.9 }), colored: true }]);
    const roof = along(track, 8, -(W + 12.6), L - 70, L + 40, [1, 1, 1]).map((p) => ({ ...p, y: 7.6, sx: 8.4, sy: 0.35, sz: 8.5 }));
    wantInst(roof, [{ geo: unitBox(), mat: roofMat }]);
    // jumbotron
    const jt = jumbotronTexture(); disposables.push(jt);
    const ji = track.indexAt(150);
    const jx = track.px[ji] + track.nx(ji) * (W + 14), jz = track.pz[ji] + track.nz(ji) * (W + 14);
    const screen = new THREE.Mesh(geom(new THREE.PlaneGeometry(24, 12)), mats(new THREE.MeshBasicMaterial({ map: jt, side: THREE.DoubleSide })));
    screen.position.set(jx, 12, jz);
    screen.lookAt(track.px[ji], 12, track.pz[ji]);
    const frameMat = mats(stdMat(0x1a1d27));
    const back = new THREE.Mesh(geom(new THREE.BoxGeometry(25, 13, 0.6)), frameMat);
    back.position.copy(screen.position); back.quaternion.copy(screen.quaternion); back.translateZ(-0.4);
    const leg = new THREE.Mesh(geom(new THREE.BoxGeometry(1, 6, 1)), frameMat); leg.position.set(jx, 3, jz);
    group.add(back, screen, leg);
    // fireworks launch from beyond the stands
    const origins: THREE.Vector3[] = [];
    for (const s of [L - 40, 20, 90]) {
      const i = track.indexAt(s);
      origins.push(new THREE.Vector3(track.px[i] + track.nx(i) * -(W + 30), 2, track.pz[i] + track.nz(i) * -(W + 30)));
    }
    fireworks = new Fireworks(origins);
    group.add(fireworks.ps.points);
    disposables.push(fireworks.ps);
  }

  mergeStatic(group, disposables);

  return {
    group, features, bonusCoins, fireworks, intersections,
    update(dt: number, time: number) {
      for (const a of animators) a(dt, time);
      fireworks?.update(dt);
    },
    dispose() {
      group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh || (o as THREE.InstancedMesh).isInstancedMesh) {
          // geometry/material are tracked via disposables where created here; instanced parts too
        }
      });
      for (const d of disposables) d.dispose();
    },
  };
}
