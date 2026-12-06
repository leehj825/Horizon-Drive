import * as THREE from 'three';
import type { BiomeWorld } from '../world/BiomeLoader';
import type { CarController } from '../vehicle/CarController';

export const TAXI_RIDES = 4;

/** Passenger types: rush = tight time, big tip; calm = hates drifting; vip = long ride, big fare. */
export type Passenger = 'normal' | 'rush' | 'calm' | 'vip';
const ORDER: Passenger[] = ['normal', 'rush', 'calm', 'vip'];

export interface ExtraEvents {
  onCheckpoint?: (bonusSec: number, count: number) => void;
  onRide?: (kind: 'picked' | 'done' | 'late', fare: number, passenger: Passenger) => void;
}

/** Rules, state and world markers for the Checkpoint Rush and Taxi Run modes. */
export class ExtraModes {
  /** Seconds left on the clock (checkpoint rush) or for the current ride (taxi). */
  timeLeft = 0;
  /** Largest value `timeLeft` can show, for the HUD bar. */
  timeMax = 1;
  checkpoints = 0;
  fares = 0;
  ridesDone = 0;
  ridesLate = 0;
  phase: 'pickup' | 'drop' = 'pickup';
  private target = 0;
  private dwell = 0;
  private spacing = 0;
  private bonus = 0;
  private dropDist = 0;
  private avgV: number;
  private rideTime = 1;
  private dmg0 = 0;
  /** Passenger of the current ride. */
  passenger: Passenger = 'normal';
  private driftSecs = 0;
  private marker: THREE.Object3D;
  private parts: THREE.Material[] = [];

  constructor(private world: BiomeWorld, readonly mode: 'checkpoint' | 'taxi', private car: CarController, private scene: THREE.Object3D, private ev: ExtraEvents) {
    const L = world.track.length;
    this.avgV = (3 * L) / world.preset.parTime;
    this.marker = new THREE.Group();
    scene.add(this.marker);
    if (mode === 'checkpoint') {
      this.spacing = Math.max(180, Math.min(320, L / 8));
      this.bonus = (this.spacing / this.avgV) * 1.12;
      this.timeLeft = this.bonus * 2.2 + 4;
      this.timeMax = this.bonus * 3;
      this.target = car.progress + this.spacing;
      this.buildGate();
    } else {
      this.dropDist = Math.max(260, Math.min(420, L / 5));
      this.target = car.progress + 220;
      this.buildBeacon(0x35ff7a);
    }
    this.place();
  }

  private mat(color: number, opacity = 1, additive = false): THREE.MeshBasicMaterial {
    const m = new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: false, side: THREE.DoubleSide, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, fog: false });
    this.parts.push(m);
    return m;
  }

  private buildGate(): void {
    const hw = this.world.track.halfWidth;
    const frame = this.mat(0x19e6ff);
    const g = this.marker as THREE.Group;
    for (const sgn of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.7, 7, 0.7), frame);
      p.position.set(sgn * (hw + 0.8), 3.5, 0);
      g.add(p);
    }
    const bar = new THREE.Mesh(new THREE.BoxGeometry(2 * hw + 2.2, 0.8, 0.7), frame);
    bar.position.set(0, 7, 0);
    g.add(bar);
    const veil = new THREE.Mesh(new THREE.PlaneGeometry(2 * hw + 1.6, 7), this.mat(0x19e6ff, 0.12, true));
    veil.position.set(0, 3.5, 0);
    g.add(veil);
  }

  private buildBeacon(color: number): void {
    const g = this.marker as THREE.Group;
    for (const c of [...g.children]) { g.remove(c); (c as THREE.Mesh).geometry?.dispose(); }
    const col = this.mat(color, 0.28, true);
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.4, 46, 24, 1, true), col);
    cyl.position.y = 23;
    g.add(cyl);
    const ring = new THREE.Mesh(new THREE.RingGeometry(2.4, 3.6, 32), this.mat(color, 0.8));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.08;
    g.add(ring);
  }

  private place(): void {
    const tr = this.world.track;
    const L = tr.length;
    const s = ((this.target % L) + L) % L;
    const p = tr.pointAt(s, 0);
    this.marker.position.set(p.x, 0, p.z);
    this.marker.rotation.y = tr.heading(tr.indexAt(s));
  }

  /** Seconds -> HUD helpers. */
  get done(): boolean { return this.mode === 'taxi' && this.ridesDone + this.ridesLate >= TAXI_RIDES; }

  /** Returns 'fail' when the clock ran out in checkpoint rush. */
  update(dt: number): 'fail' | null {
    const car = this.car;
    if (this.mode === 'checkpoint') {
      this.timeLeft -= dt;
      if (car.progress >= this.target) {
        this.timeLeft += this.bonus;
        this.timeMax = Math.max(this.timeMax, this.timeLeft);
        this.checkpoints++;
        this.target += this.spacing;
        this.place();
        this.ev.onCheckpoint?.(this.bonus, this.checkpoints);
      }
      (this.marker as THREE.Group).children.forEach((c) => { c.scale.y = 1; });
      return this.timeLeft <= 0 ? 'fail' : null;
    }
    // taxi
    const pulse = 1 + 0.06 * Math.sin(performance.now() / 160);
    this.marker.scale.set(pulse, 1, pulse);
    if (this.phase === 'drop') {
      this.timeLeft -= dt;
      if (car.drifting) this.driftSecs += dt;
      if (this.timeLeft <= 0) {
        this.ridesLate++;
        this.ev.onRide?.('late', 0, this.passenger);
        this.nextPickup(Math.max(car.progress, this.target) + 200);
        return null;
      }
    }
    const near = Math.abs(car.progress - this.target) < 11 && car.speed < 7;
    this.dwell = near ? this.dwell + dt : 0;
    if (this.dwell > 0.7) {
      this.dwell = 0;
      if (this.phase === 'pickup') {
        this.phase = 'drop';
        this.dmg0 = car.damage;
        this.passenger = ORDER[(this.ridesDone + this.ridesLate + Math.floor(this.world.preset.trackShape.seed)) % 4];
        this.driftSecs = 0;
        const dist = this.dropDist * (this.passenger === 'vip' ? 1.3 : 1);
        if (this.passenger === 'vip') this.target += this.dropDist * 0.3;
        this.rideTime = (dist / this.avgV * 1.3 + 6) * (this.passenger === 'rush' ? 0.75 : 1);
        this.timeLeft = this.rideTime; this.timeMax = this.rideTime;
        this.target += this.dropDist;
        this.buildBeacon(0xffc928);
        this.place();
        this.ev.onRide?.('picked', 0, this.passenger);
      } else {
        const comfort = Math.max(0.4, 1 - 4 * Math.max(0, car.damage - this.dmg0)) * (this.passenger === 'calm' ? Math.max(0.4, 1 - 0.1 * this.driftSecs) : 1);
        const mul = this.passenger === 'rush' ? 1.5 : this.passenger === 'vip' ? 1.4 : 1;
        const fare = Math.round((120 + 380 * Math.max(0, this.timeLeft / this.rideTime)) * comfort * mul);
        this.fares += fare;
        this.ridesDone++;
        this.ev.onRide?.('done', fare, this.passenger);
        this.nextPickup(this.target + 200);
      }
    }
    return null;
  }

  private nextPickup(at: number): void {
    this.phase = 'pickup';
    this.timeLeft = 0;
    this.target = at;
    this.buildBeacon(0x35ff7a);
    this.place();
  }

  dispose(): void {
    this.scene.remove(this.marker);
    this.marker.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    for (const m of this.parts) m.dispose();
  }
}
