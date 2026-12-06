import type { CarShape } from '../vehicle/CarMeshBuilder';
import type { VehicleStats } from './upgrades';

export type CarId = 'coupe' | 'hatch' | 'muscle' | 'hyper' | 'super1' | 'super2' | 'super3' | 'super4' | 'super5' | 'super6' | 'car1' | 'car2' | 'car3' | 'car4' | 'car5' | 'car6' | 'car7' | 'car8' | 'car9' | 'car10' | 'car11';
export const CAR_IDS: CarId[] = ['coupe', 'hatch', 'muscle', 'hyper', 'super1', 'super2', 'super3', 'super4', 'super5', 'super6', 'car1', 'car2', 'car3', 'car4', 'car5', 'car6', 'car7', 'car8', 'car9', 'car10', 'car11'];

export interface CarDef {
  id: CarId;
  cost: number;
  shape: CarShape;
  /** Multipliers on the tuned base stats. */
  mult: { maxSpeed: number; accel: number; grip: number; nitroRate: number };
  /** Added to the fraction of speed kept after a wall hit. */
  tough: number;
  /** Signature knack: drifter = bigger drift nitro, slipper = stronger slipstream, daredevil = bigger near-miss reward. */
  trait?: CarTrait;
}
export type CarTrait = 'drifter' | 'slipper' | 'daredevil';

export const CARS: Record<CarId, CarDef> = {
  coupe: { id: 'coupe', cost: 0, shape: 'coupe', mult: { maxSpeed: 1, accel: 1, grip: 1, nitroRate: 1 }, tough: 0 },
  hatch: { id: 'hatch', cost: 1400, shape: 'hatch', mult: { maxSpeed: 0.94, accel: 1.1, grip: 1.2, nitroRate: 1.05 }, tough: 0.02, trait: 'daredevil' },
  muscle: { id: 'muscle', cost: 2200, shape: 'muscle', mult: { maxSpeed: 1.05, accel: 1.18, grip: 0.88, nitroRate: 1 }, tough: 0.1, trait: 'drifter' },
  hyper: { id: 'hyper', cost: 4200, shape: 'hyper', mult: { maxSpeed: 1.12, accel: 1.1, grip: 1.06, nitroRate: 1.15 }, tough: 0, trait: 'slipper' },
  // one-piece .glb supercars: a step above the hyper, each leaning a different way
  super1: { id: 'super1', cost: 5500, shape: 'super1', mult: { maxSpeed: 1.14, accel: 1.12, grip: 1.04, nitroRate: 1.15 }, tough: 0.02, trait: 'slipper' },
  super2: { id: 'super2', cost: 6500, shape: 'super2', mult: { maxSpeed: 1.12, accel: 1.2, grip: 1.1, nitroRate: 1.1 }, tough: 0, trait: 'drifter' },
  super3: { id: 'super3', cost: 7500, shape: 'super3', mult: { maxSpeed: 1.18, accel: 1.1, grip: 0.98, nitroRate: 1.2 }, tough: 0.04, trait: 'slipper' },
  super4: { id: 'super4', cost: 8500, shape: 'super4', mult: { maxSpeed: 1.16, accel: 1.16, grip: 1.12, nitroRate: 1.15 }, tough: 0.06, trait: 'daredevil' },
  super5: { id: 'super5', cost: 9500, shape: 'super5', mult: { maxSpeed: 1.2, accel: 1.22, grip: 1.1, nitroRate: 1.2 }, tough: 0.05, trait: 'drifter' },
  super6: { id: 'super6', cost: 11500, shape: 'super6', mult: { maxSpeed: 1.22, accel: 1.18, grip: 1.08, nitroRate: 1.25 }, tough: 0.08, trait: 'slipper' },
  // real-world-class cars: stats and prices follow the real models (roughly 1 CR per $35 of today's market value; top speed, 0-100 and handling follow the real cars)
  car1: { id: 'car1', cost: 3200, shape: 'car1', mult: { maxSpeed: 1.0, accel: 1.03, grip: 1.08, nitroRate: 1.1 }, tough: 0.03, trait: 'drifter' },
  car2: { id: 'car2', cost: 3400, shape: 'car2', mult: { maxSpeed: 1.12, accel: 1.1, grip: 1.08, nitroRate: 1.0 }, tough: 0.02, trait: 'daredevil' },
  car3: { id: 'car3', cost: 850, shape: 'car3', mult: { maxSpeed: 0.93, accel: 0.81, grip: 1.12, nitroRate: 1.0 }, tough: 0.0, trait: 'drifter' },
  car4: { id: 'car4', cost: 1000, shape: 'car4', mult: { maxSpeed: 0.88, accel: 0.77, grip: 1.1, nitroRate: 1.05 }, tough: 0.0, trait: 'drifter' },
  car5: { id: 'car5', cost: 900, shape: 'car5', mult: { maxSpeed: 0.95, accel: 0.91, grip: 1.12, nitroRate: 1.0 }, tough: 0.01, trait: 'daredevil' },
  car6: { id: 'car6', cost: 4300, shape: 'car6', mult: { maxSpeed: 1.1, accel: 1.04, grip: 1.04, nitroRate: 1.0 }, tough: 0.04, trait: 'slipper' },
  car7: { id: 'car7', cost: 5700, shape: 'car7', mult: { maxSpeed: 0.9, accel: 0.94, grip: 0.9, nitroRate: 1.0 }, tough: 0.08, trait: 'slipper' },
  car8: { id: 'car8', cost: 3400, shape: 'car8', mult: { maxSpeed: 1.0, accel: 1.07, grip: 0.86, nitroRate: 1.05 }, tough: 0.12, trait: 'drifter' },
  car9: { id: 'car9', cost: 1150, shape: 'car9', mult: { maxSpeed: 0.88, accel: 0.81, grip: 0.84, nitroRate: 1.0 }, tough: 0.1, trait: 'drifter' },
  car10: { id: 'car10', cost: 4300, shape: 'car10', mult: { maxSpeed: 0.9, accel: 0.97, grip: 0.9, nitroRate: 1.0 }, tough: 0.1, trait: 'daredevil' },
  car11: { id: 'car11', cost: 2400, shape: 'car11', mult: { maxSpeed: 1.15, accel: 1.16, grip: 0.96, nitroRate: 1.05 }, tough: 0.1, trait: 'slipper' },
};

/** [body, accent] */
export const PAINTS: [number, number][] = [
  [0xff5a36, 0x19e6ff], [0x19e6ff, 0xff3fa6], [0xffd24a, 0x1b1f2a], [0x7bff9a, 0x1b1f2a],
  [0xb45cff, 0xffe14a], [0xf2f4ff, 0xff3b6b], [0x1b1f2a, 0xffd24a], [0xff3fa6, 0x19e6ff],
];

export function applyCar(stats: VehicleStats, car: CarDef): VehicleStats {
  return {
    maxSpeed: stats.maxSpeed * car.mult.maxSpeed,
    accel: stats.accel * car.mult.accel,
    grip: stats.grip * car.mult.grip,
    nitroRate: stats.nitroRate * car.mult.nitroRate,
    wallKeep: Math.min(0.92, stats.wallKeep + car.tough),
    landSoak: stats.landSoak,
    armor: stats.armor * (1 - car.tough),
  };
}

/** Underglow colour choices (garage). */
export const GLOW_COLORS = [0x19e6ff, 0xff3fa6, 0x7bff9a, 0xb45cff, 0xffd24a, 0xffffff];
