import * as THREE from 'three';
import type { Track, TrackQuery } from '../world/track';
import type { CarMods } from '../data/equipment';
import { BASE_STATS, type VehicleStats } from '../data/upgrades';
import { NO_MODS } from '../data/equipment';
import type { CarModel } from './CarMeshBuilder';

export interface ControlState {
  /** -1 brake/reverse .. 1 full throttle */
  throttle: number;
  /** -1 left .. 1 right */
  steer: number;
  handbrake: boolean;
  nitro: boolean;
}

export const NEUTRAL: ControlState = { throttle: 0, steer: 0, handbrake: false, nitro: false };

export interface Rect { x: number; z: number; dx: number; dz: number; w: number; l: number; /** nitro gate: refills nitro instead of a pure speed burst */ gate?: boolean }
export interface TrackFeatures { pads: Rect[] }
export const NO_FEATURES: TrackFeatures = { pads: [] };

export interface CarEvents {
  onWall?: (strength: number) => void;
  onGate?: () => void;
  onPad?: () => void;
  onPerfectDrift?: (score: number) => void;
  onDriftScore?: (points: number, multiplier: number) => void;
  onMiniTurbo?: (tier: number) => void;
  /** Damage crossed a warning threshold (0.5 or 0.8). */
  onDamage?: (level: number) => void;
}

export interface CarFx {
  skid: (x: number, z: number, heading: number) => void;
  spark: (x: number, z: number, vx: number, vz: number, n: number) => void;
  flame: (x: number, y: number, z: number, vx: number, vz: number) => void;
  smoke?: (x: number, y: number, z: number) => void;
}

const NITRO_BOOST = 1.5;
const NITRO_SPEED = 1.38;
const REVERSE_MAX = 12;
const WALL_BOUNCE = 0.25;

/**
 * Snappy arcade driving, ported from Smash Town: decoupled forward/lateral velocity with tunable grip,
 * handbrake drift, nitro, ramps. Racing additions: track-relative surface logic, walls, boost pads,
 * drift scoring that feeds nitro.
 */
const speedAbsNow = (x: number, z: number): number => Math.hypot(x, z);

/** Side grip while handbrake-drifting: higher = tighter arc. */
const DRIFT_ARC_GRIP = 4.5;

export class CarController {
  position = new THREE.Vector3();
  heading = 0;
  vx = 0;
  vz = 0;
  vy = 0;
  forwardSpeed = 0;
  lateralSpeed = 0;
  nitro = 0.5;
  nitroActive = false;
  drifting = false;
  airborne = false;
  offroad = false;
  boostTimer = 0;
  /** Seconds in the current drift and the points it has earned. */
  driftTime = 0;
  driftPoints = 0;
  /** Total drift score of this race. */
  driftScore = 0;
  perfectDrifts = 0;
  /** Cumulative distance along the lap direction, unwrapped (negative on the grid). */
  progress = 0;
  tq: TrackQuery = { idx: 0, s: 0, lat: 0, tx: 0, tz: 1 };
  /** Locked controls (countdown / finished). */
  locked = false;
  wallHits = 0;
  features: TrackFeatures = NO_FEATURES;
  /** Drift chain: consecutive drifts raise the score multiplier (x1 .. x5). */
  chain = 0;
  /** Seconds left to continue the chain with another drift. */
  chainT = 0;
  /** Mini-turbo tier the current drift has reached (0..3). */
  driftTier = 0;
  /** Slipstream strength 0..1 (set by the race manager). */
  draft = 0;
  /** Car-trait multipliers (1 = none). */
  draftMul = 1;
  driftMul = 1;
  nearMissMul = 1;
  /** Accumulated damage 0..1: slows the car, pulls it to one side and smokes. */
  damage = 0;
  private pullDir = Math.random() < 0.5 ? -1 : 1;
  private warned = 0;
  /** Weather grip multiplier (1 = dry). */
  roadGripMul = 1;
  /** Free-roaming body (cross traffic): ignores the track surface, walls and lap progress. */
  free = false;
  /** Seconds of reduced steering after a crash. */
  stunT = 0;
  /** Extra body roll (wrecks lean over). */
  extraRoll = 0;
  /** Blink the tail lights (wrecks). */
  hazard = false;
  private clock = 0;
  /** Collision radius used for car-vs-car. */
  readonly radius = 1.55;

  private prevS = 0;
  private hint = -1;
  private driftGrace = 0;
  private driftHeld = false;
  private driftRelease = 0;
  /** Which way the current drift leans (+1 / -1 in heading-increase terms); set when the drift button is pressed. */
  private driftDir = 0;
  private lastSteerSign = 1;
  private driftDirty = false;
  private padCooldown = 0;
  private wallContact = 0;
  private skidAccum = 0;
  private steerVis = 0;
  private wheelSpin = 0;
  private roll = 0;
  private pitch = 0;
  private prevFwd = 0;

  constructor(
    readonly track: Track,
    public stats: VehicleStats = BASE_STATS,
    public mods: CarMods = NO_MODS,
    public model: CarModel | null = null,
    private events: CarEvents = {},
  ) {}

  get speed(): number { return Math.hypot(this.vx, this.vz); }
  get lap(): number { return Math.floor(this.progress / this.track.length); }
  /** Take damage (scaled by armour). */
  hurt(amount: number): void {
    if (this.free || amount <= 0) return;
    this.damage = Math.min(1, this.damage + amount * this.stats.armor);
    const lvl = this.damage >= 0.8 ? 2 : this.damage >= 0.5 ? 1 : 0;
    if (lvl > this.warned) { this.warned = lvl; this.events.onDamage?.(lvl); }
  }

  get chainMultiplier(): number { return this.chain > 0 ? Math.min(5, 1 + 0.5 * (this.chain - 1)) : 1; }

  setEvents(e: CarEvents): void { this.events = e; }

  /** Put the car on the track at lap distance `s`, lateral offset `lat`. */
  placeOnTrack(s: number, lat: number): void {
    const p = this.track.pointAt(s, lat);
    const i = this.track.indexAt(s);
    this.position.set(p.x, 0, p.z);
    this.heading = this.track.heading(i);
    this.vx = this.vz = this.vy = 0;
    this.airborne = false;
    this.hint = -1;
    this.track.query(p.x, p.z, -1, this.tq);
    this.hint = this.tq.idx;
    this.prevS = this.tq.s;
    this.progress = s > this.track.length / 2 ? s - this.track.length : s;
    this.nitro = 0.5;
    this.nitroActive = false;
    this.boostTimer = 0;
    this.driftTime = 0; this.driftPoints = 0; this.driftScore = 0; this.perfectDrifts = 0;
    this.wallHits = 0; this.chain = 0; this.chainT = 0; this.draft = 0; this.warned = this.damage >= 0.8 ? 2 : this.damage >= 0.5 ? 1 : 0;
    this.syncModel(0);
  }

  /** Re-place at the current track position (reset after a spin-out). */
  respawn(): void {
    const s = this.tq.s;
    const i = this.track.indexAt(s);
    this.position.set(this.track.px[i], 0, this.track.pz[i]);
    this.heading = this.track.heading(i);
    this.vx = this.vz = this.vy = 0;
    this.airborne = false;
    this.position.y = 0;
    this.hint = i;
    this.driftTime = 0; this.driftPoints = 0;
  }

  update(dt: number, ctl: ControlState, fx: CarFx | null): void {
    const st = this.stats;
    const mods = this.mods;
    const locked = this.locked;
    const throttle = locked ? 0 : ctl.throttle;
    this.stunT = Math.max(0, this.stunT - dt);
    const steerIn = locked ? 0 : ctl.steer * (this.stunT > 0 ? 0.35 : 1);
    const hb = locked ? false : ctl.handbrake;
    if (hb) this.driftRelease = 0.7; else this.driftRelease = Math.max(0, this.driftRelease - dt);
    this.driftHeld = hb || this.driftRelease > 0; // the drift carries on a moment after the button is released
    const track = this.track;
    const preset = track.preset;

    // --- surface under the wheels ---
    if (!this.free) {
      const q0 = track.query(this.position.x, this.position.z, this.hint, this.tq);
      this.hint = q0.idx;
    }
    const q = this.tq;
    const inAlley = !this.free && track.alleys.length > 0 && !!track.alleyAt(this.position.x, this.position.z);
    this.offroad = !this.free && !inAlley && Math.abs(q.lat) > track.halfWidth + 0.4;
    let roadGrip = preset.friction;
    if (preset.surface === 'asphalt') roadGrip *= 1 + mods.asphaltGrip;
    else if (mods.ignoreSoft) roadGrip = Math.max(roadGrip, 0.97);
    const softGrip = mods.ignoreSoft ? 0.9 : 0.5;
    const gripMul = (this.offroad ? softGrip : roadGrip) * this.roadGripMul;
    const speedCap = this.offroad ? (mods.ignoreSoft ? 0.92 : 0.6) : 1;

    let fx_ = Math.sin(this.heading), fz_ = Math.cos(this.heading);
    let sx = Math.cos(this.heading), sz = -Math.sin(this.heading);
    let vf = this.vx * fx_ + this.vz * fz_;
    let vl = this.vx * sx + this.vz * sz;

    // --- nitro ---
    const wantsNitro = !locked && ctl.nitro && throttle > 0 && this.nitro > 0.02 && !this.airborne;
    this.nitroActive = wantsNitro;
    this.boostTimer = Math.max(0, this.boostTimer - dt);
    this.padCooldown = Math.max(0, this.padCooldown - dt);
    const boosting = this.boostTimer > 0;
    if (wantsNitro) this.nitro = Math.max(0, this.nitro - (dt * 0.34) / mods.nitroDurationMul);
    else this.nitro = Math.min(1, this.nitro + dt * 0.035 * st.nitroRate);
    let maxSpeed = st.maxSpeed * speedCap * (1 + 0.07 * this.draft) * (1 - 0.28 * this.damage);
    if (wantsNitro) maxSpeed *= NITRO_SPEED;
    if (boosting) maxSpeed = Math.max(maxSpeed, st.maxSpeed * 1.32);

    const grounded = !this.airborne;
    // drift button held at speed: the nose swings into the corner while the car keeps skidding along its old path;
    // steering then bends the path (and the nose follows with a lag) instead of turning the car like normal driving
    const driftMode = grounded && hb && speedAbsNow(this.vx, this.vz) > 9 && !this.offroad && !locked;
    if (driftMode) this.driftStep(dt, steerIn, throttle, st.accel, maxSpeed);
    else this.driftDir = 0;

    // --- steering ---
    const speedAbs = Math.abs(vf);
    const authority = (Math.min(1, speedAbs / 7) / (1 + speedAbs / 48)) * (0.65 + 0.35 * Math.min(1, gripMul));
    const dir = vf >= -0.5 ? 1 : -1;
    // in a drift the steering only opens the slip angle up to its limit (no spinning out), the weathervane below holds it there
    let steerScale = 1;
    if (this.drifting && vf > 6 && !this.offroad && Math.sign(vl) === Math.sign(steerIn)) {
      const lim = hb ? 0.6 : 0.45, a = Math.abs(Math.atan2(vl, vf));
      if (a > 0.22) steerScale = Math.max(0.05, 1 - (a - 0.22) / (lim - 0.22));
    }
    const steerRate = -steerIn * 2.5 * authority * dir * (hb ? 1.6 : 1) * (grounded ? 1 : 0.25) * steerScale;
    if (!driftMode) this.heading += steerRate * dt;
    if (this.damage > 0.15 && throttle > 0 && speedAbs > 10 && grounded) this.heading += this.pullDir * this.damage * 0.1 * dt * Math.min(1, speedAbs / 30);
    fx_ = Math.sin(this.heading); fz_ = Math.cos(this.heading);
    sx = Math.cos(this.heading); sz = -Math.sin(this.heading);
    vf = this.vx * fx_ + this.vz * fz_;
    vl = this.vx * sx + this.vz * sz;

    // --- longitudinal ---
    if (grounded && !driftMode) {
      if (throttle > 0) {
        const boostMul = (wantsNitro ? NITRO_BOOST : 1) * (boosting ? 1.6 : 1) * (1 + 0.35 * this.draft);
        if (vf < maxSpeed) vf += st.accel * boostMul * (1 - Math.max(0, vf) / (maxSpeed + 8)) * dt * (0.55 + 0.45 * Math.min(1, gripMul + 0.2));
        else vf -= (vf - maxSpeed) * Math.min(1, dt * 2);
      } else if (throttle < 0) {
        if (vf > 0.5) vf = Math.max(0, vf - 46 * dt * Math.min(1, gripMul + 0.15));
        else vf = Math.max(-REVERSE_MAX, vf - st.accel * 0.6 * dt);
      } else {
        vf *= Math.exp(-0.45 * dt);
      }
      if (hb) vf *= Math.exp((this.drifting && vf > 6 && !this.offroad ? -0.35 : -0.9) * dt);
      if (this.offroad && vf > maxSpeed) vf -= (vf - maxSpeed) * Math.min(1, dt * 3);

            // a handbrake drift keeps enough side force to carve an arc (the nose leads, the car follows the curve) instead of sliding straight on
      const slideNow = hb && this.drifting && vf > 6 && !this.offroad;
      const grip = (slideNow ? DRIFT_ARC_GRIP : hb ? 1.1 : st.grip) * gripMul;
      const vl0 = vl;
      vl *= Math.exp(-grip * dt);
      // a sliding tyre scrubs speed: the lateral momentum it kills is partly paid for by forward speed
      const scrub = (Math.abs(vl0) - Math.abs(vl)) * (slideNow ? 0.04 : 0.25);
      if (Math.abs(vl0) > 1.5 && vf > 0) vf = Math.max(0, vf - scrub);
      // slip angle control: in a drift the steering sets how far the nose points into the corner relative to the travel
      // direction (steer in = more angle, steer out = less, throttle holds it, lifting lets it straighten);
      // outside a drift the tail simply follows the velocity so a slide self-corrects.
      if (vf > 2) {
        const raw = Math.atan2(vl, vf);
        const inDrift = this.drifting && vf > 6 && !this.offroad;
        if (inDrift) {
          const target = THREE.MathUtils.clamp(steerIn, -1, 1) * (hb ? 0.6 : 0.45);
          const k = hb ? 1.0 : throttle > 0 ? 1.8 : 3.0;
          this.heading += (raw - target) * k * dt * Math.min(1, gripMul);
        } else {
          const slip = Math.sign(raw) * Math.max(0, Math.abs(raw) - 0.22); // only a real slide self-corrects; normal cornering is untouched
          const k = hb ? 0.5 : throttle > 0 ? 2.0 : 3.0;
          const counter = steerIn !== 0 && Math.sign(-steerIn) === Math.sign(slip) ? 0.4 : 1; // counter-steer holds the angle
          this.heading += slip * k * counter * dt * Math.min(1, gripMul);
        }
      }
    }

    this.vx = fx_ * vf + sx * vl;
    this.vz = fz_ * vf + sz * vl;

    this.position.x += this.vx * dt;
    this.position.z += this.vz * dt;

    if (!this.free) this.collideWalls(dt);
    if (!this.free) this.padCheck();

    fx_ = Math.sin(this.heading); fz_ = Math.cos(this.heading);
    sx = Math.cos(this.heading); sz = -Math.sin(this.heading);
    this.forwardSpeed = this.vx * fx_ + this.vz * fz_;
    this.lateralSpeed = this.vx * sx + this.vz * sz;

    if (!this.free) {
      // --- lap progress (unwrapped) ---
      const q2 = track.query(this.position.x, this.position.z, this.hint, this.tq);
      this.hint = q2.idx;
      let ds = q2.s - this.prevS;
      if (ds < -track.length / 2) ds += track.length;
      else if (ds > track.length / 2) ds -= track.length;
      this.progress += ds;
      this.prevS = q2.s;
      this.updateDrift(dt, q2.s);
    }

    // --- FX ---
    if (fx) {
      if (this.drifting) {
        this.skidAccum += this.speed * dt;
        if (this.skidAccum > 0.7) {
          this.skidAccum = 0;
          for (const side of [-0.85, 0.85]) {
            fx.skid(this.position.x - fx_ * 1.35 + sx * side, this.position.z - fz_ * 1.35 + sz * side, Math.atan2(this.vx, this.vz));
          }
        }
        fx.spark(this.position.x - fx_ * 1.5, this.position.z - fz_ * 1.5, this.vx, this.vz, 1);
      } else if (this.wallContact > 0 && this.speed > 8) {
        fx.spark(this.position.x, this.position.z, this.vx, this.vz, 2);
      } else if (this.offroad && this.speed > 10) {
        fx.spark(this.position.x - fx_ * 1.5, this.position.z - fz_ * 1.5, this.vx, this.vz, 1);
      }
      if (this.damage > 0.55 && fx.smoke && Math.random() < (this.damage - 0.5) * 0.45) fx.smoke(this.position.x + fx_ * 1.3, 1.0, this.position.z + fz_ * 1.3);
      if (wantsNitro || boosting) fx.flame(this.position.x - fx_ * 2.3, this.position.y + 0.55, this.position.z - fz_ * 2.3, -fx_ * 6, -fz_ * 6);
    }
    this.syncModel(dt, ctl);
  }

  /** One step of a button drift (see update): path bends with the steering, the nose leads it by the drift angle. */
  private driftStep(dt: number, steerIn: number, throttle: number, accel: number, maxSpeed: number): void {
    const tau = -steerIn; // + = heading increases
    if (Math.abs(steerIn) > 0.2) this.lastSteerSign = Math.sign(tau);
    if (this.driftDir === 0) this.driftDir = Math.abs(steerIn) > 0.15 ? Math.sign(tau) : this.lastSteerSign;
    // the lean is fixed for the whole drift; it only changes when the button is released and pressed again
    const d = this.driftDir;
    let v = Math.hypot(this.vx, this.vz);
    let phi = Math.atan2(this.vx, this.vz);
    // path: steering bends it (left -> curves left, right -> curves right); a small lean toward the drift side keeps a slide going
    // steering into the drift bends the path harder (and costs speed, below); counter-steering lets it slide out that way
    const intoNow = tau * d;
    phi += (d * 0.12 + tau * (intoNow > 0 ? 0.95 : 0.65)) * dt;
    // nose: leads the travel direction by the drift angle (more when steering into the drift, less against it)
    const into = tau * d;
    const beta = 0.62 + 0.28 * Math.max(0, into) + 0.5 * Math.max(0, -into); // counter-steering swings the path away while the nose stays put
    const target = phi + d * beta;
    let diff = target - this.heading;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    this.heading += diff * Math.min(1, 7 * dt);
    // speed: the sliding tyres bleed some speed; throttle keeps the slide going
    // steering into the drift scrubs speed, counter-steering carries it
    v *= Math.exp(-(0.3 + 1.1 * Math.max(0, intoNow) - 0.22 * Math.max(0, -intoNow)) * dt);
    if (throttle > 0 && v < maxSpeed * 0.92) v += accel * 0.4 * dt;
    else if (throttle < 0) v = Math.max(0, v - 30 * dt);
    this.vx = Math.sin(phi) * v;
    this.vz = Math.cos(phi) * v;
  }

  private updateDrift(dt: number, s: number): void {
    const wasDrifting = this.drifting;
    // a drift is started with the drift (handbrake) button; steering alone never drifts
    const slipping = !this.airborne && Math.abs(this.lateralSpeed) > 3.2 && this.speed > 8 && this.driftHeld;
    if (slipping) {
      this.drifting = true;
      this.driftGrace = 0.28;
    } else if (this.drifting) {
      this.driftGrace -= dt;
      if (this.driftGrace <= 0) this.drifting = false;
    }
    const L = this.track.length;
    const f = s / L;
    const inZone = this.track.driftZones.some(([a, b]) => f >= a && f <= b);
    const zoneMul = inZone ? 2 : 1;
    if (this.drifting && slipping) {
      this.driftTime += dt;
      const pts = this.speed * Math.min(1.6, Math.abs(this.lateralSpeed) / 6) * dt * 0.9 * zoneMul;
      this.driftPoints += pts;
      this.nitro = Math.min(1, this.nitro + dt * 0.16 * this.stats.nitroRate * this.mods.driftNitroMul * this.driftMul * zoneMul);
      if (this.offroad) this.driftDirty = true;
    }
    if (this.drifting) this.driftTier = this.driftTime >= 2.5 ? 3 : this.driftTime >= 1.5 ? 2 : this.driftTime >= 0.8 ? 1 : 0;
    if (!this.drifting) this.chainT = Math.max(0, this.chainT - dt);
    if (!this.drifting && this.chainT <= 0) this.chain = 0;
    if (wasDrifting && !this.drifting) {
      const clean = !this.driftDirty && this.driftTime >= 1.1;
      if (this.driftTime >= 0.5) {
        if (this.driftDirty) this.chain = 0;
        else { this.chain = this.chainT > 0 ? this.chain + 1 : 1; this.chainT = 1.7; }
        const mult = this.chainMultiplier;
        const pts = Math.round(this.driftPoints * (clean ? 1.5 : 1) * mult);
        this.driftScore += pts;
        this.events.onDriftScore?.(pts, mult);
        if (!this.driftDirty && this.driftTier > 0) {
          // mini turbo: longer drifts pay out a stronger burst
          this.boostTimer = Math.max(this.boostTimer, [0, 0.7, 1.2, 1.8][this.driftTier]);
          this.nitro = Math.min(1, this.nitro + 0.05 * this.driftTier);
          this.events.onMiniTurbo?.(this.driftTier);
        }
        if (clean) {
          this.perfectDrifts++;
          this.nitro = Math.min(1, this.nitro + 0.18);
          this.events.onPerfectDrift?.(pts);
        }
      }
      this.driftTime = 0; this.driftPoints = 0; this.driftDirty = false; this.driftTier = 0;
    }
  }

  /** Keeps the car between the walls; scraping them costs speed (less with chassis upgrades). */
  private collideWalls(dt: number): void {
    const track = this.track;
    const q = track.query(this.position.x, this.position.z, this.hint, this.tq);
    this.hint = q.idx;
    const wallLat = track.halfWidth + track.shoulder;
    const over = Math.abs(q.lat) - wallLat;
    this.wallContact = Math.max(0, this.wallContact - dt);
    if (over <= 0) return;
    if (track.alleys.length) {
      const al = track.alleyAt(this.position.x, this.position.z, 0.6);
      if (al) {
        // cut-through alley: no main wall, but the alley's own side walls
        const a = al.alley, ov = Math.abs(al.v) - a.hh;
        if (ov > 0) {
          const sg = al.v > 0 ? 1 : -1;
          this.position.x -= a.px * sg * ov; this.position.z -= a.pz * sg * ov;
          const vn = this.vx * a.px * sg + this.vz * a.pz * sg;
          if (vn > 0) {
            this.vx -= (1 + WALL_BOUNCE) * vn * a.px * sg; this.vz -= (1 + WALL_BOUNCE) * vn * a.pz * sg;
            if (vn > 3) {
              const pen = (1 - this.stats.wallKeep) * Math.min(1, vn / 14);
              this.hurt(vn * 0.0065);
              this.vx *= 1 - pen; this.vz *= 1 - pen;
              if (this.wallContact <= 0) { this.wallHits++; this.events.onWall?.(vn); }
              this.driftDirty = true;
            }
            this.wallContact = 0.25;
          }
          const drag = Math.exp(-1.3 * dt);
          this.vx *= drag; this.vz *= drag;
        }
        return;
      }
    }
    const sign = q.lat > 0 ? 1 : -1;
    const nx = track.nx(q.idx) * sign, nz = track.nz(q.idx) * sign; // points outward
    this.position.x -= nx * over;
    this.position.z -= nz * over;
    const vn = this.vx * nx + this.vz * nz; // outward speed
    if (vn > 0) {
      const impact = vn;
      this.vx -= (1 + WALL_BOUNCE) * vn * nx;
      this.vz -= (1 + WALL_BOUNCE) * vn * nz;
      if (impact > 3) {
        const pen = (1 - this.stats.wallKeep) * Math.min(1, impact / 14);
        this.hurt(impact * 0.0065);
        this.vx *= 1 - pen; this.vz *= 1 - pen;
        if (this.wallContact <= 0) {
          this.wallHits++;
          this.events.onWall?.(impact);
        }
        this.driftDirty = true;
      }
      this.wallContact = 0.25;
    }
    // scraping drag
    const drag = Math.exp(-1.3 * dt);
    this.vx *= drag; this.vz *= drag;
  }

  private padCheck(): void {
    if (this.airborne || this.padCooldown > 0) return;
    for (const p of this.features.pads) {
      const rx = this.position.x - p.x, rz = this.position.z - p.z;
      const along = rx * p.dx + rz * p.dz;
      const lat = -rx * p.dz + rz * p.dx;
      if (Math.abs(lat) < p.w / 2 && Math.abs(along) < p.l / 2) {
        if (p.gate) {
          // nitro gate: a burst of nitro and a short boost
          this.boostTimer = Math.max(this.boostTimer, 0.9);
          this.padCooldown = 1.5;
          this.nitro = Math.min(1, this.nitro + 0.35);
          this.events.onGate?.();
          return;
        }
        this.boostTimer = 1.6;
        this.padCooldown = 1.0;
        const fx_ = Math.sin(this.heading), fz_ = Math.cos(this.heading);
        const vf = this.vx * fx_ + this.vz * fz_;
        const add = Math.max(0, this.stats.maxSpeed * 1.1 - vf) * 0.35 + 3;
        this.vx += fx_ * add; this.vz += fz_ * add;
        this.events.onPad?.();
        return;
      }
    }
  }

  private syncModel(dt: number, ctl?: ControlState): void {
    const m = this.model;
    if (!m) return;
    m.root.position.set(this.position.x, this.position.y + 0.08, this.position.z);
    m.root.rotation.y = this.heading;

    const accel = dt > 0 ? (this.forwardSpeed - this.prevFwd) / dt : 0;
    this.prevFwd = this.forwardSpeed;
    const targetRoll = THREE.MathUtils.clamp(-this.lateralSpeed * 0.012, -0.12, 0.12);
    const targetPitch = THREE.MathUtils.clamp(-accel * 0.002, -0.06, 0.06);
    const k = 1 - Math.exp(-dt * 8);
    this.roll += (targetRoll - this.roll) * k;
    this.pitch += (targetPitch - this.pitch) * k;
    m.body.rotation.set(this.pitch, 0, this.roll + this.extraRoll);

    // in a slide the front wheels point along the travel direction (counter-steer); otherwise they follow the input
    const slipAng = this.forwardSpeed > 4 ? Math.atan2(this.lateralSpeed, this.forwardSpeed) : 0;
    const steer = this.drifting && Math.abs(slipAng) > 0.1 ? THREE.MathUtils.clamp(slipAng, -0.6, 0.6) : ctl ? -ctl.steer * 0.5 : 0;
    this.steerVis += (steer - this.steerVis) * (1 - Math.exp(-dt * 14));
    this.wheelSpin += (this.forwardSpeed * dt) / m.wheelRadius;
    for (const p of m.frontPivots) p.rotation.y = this.steerVis;
    for (const w of m.wheelMeshes) w.rotation.x = this.wheelSpin;
    const braking = ctl ? ctl.throttle < 0 && this.forwardSpeed > 0.5 : false;
    this.clock += dt;
    m.setDamage?.(this.damage);
    m.tailMat.emissiveIntensity = this.hazard ? (Math.sin(this.clock * 9) > 0 ? 3.6 : 0.15) : braking ? 3.2 : 1.1;
  }
}
