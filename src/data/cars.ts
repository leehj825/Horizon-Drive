import type { CarShape } from '../vehicle/CarMeshBuilder';
import type { VehicleStats } from './upgrades';

export type CarId = 'coupe' | 'hatch' | 'muscle' | 'hyper' | 'super1' | 'super2' | 'super3' | 'super4' | 'super5' | 'super6';
export const CAR_IDS: CarId[] = ['coupe', 'hatch', 'muscle', 'hyper', 'super1', 'super2', 'super3', 'super4', 'super5', 'super6'];

export interface CarDef {
  id: CarId;
  cost: number;
  shape: CarShape;
  /** Multipliers on the tuned base stats. */
  mult: { maxSpeed: number; accel: number; grip: number; nitroRate: number };
  /** Added to the fraction of speed kept after a wall hit. */
  tough: number;
}

export const CARS: Record<CarId, CarDef> = {
  coupe: { id: 'coupe', cost: 0, shape: 'coupe', mult: { maxSpeed: 1, accel: 1, grip: 1, nitroRate: 1 }, tough: 0 },
  hatch: { id: 'hatch', cost: 1400, shape: 'hatch', mult: { maxSpeed: 0.94, accel: 1.1, grip: 1.2, nitroRate: 1.05 }, tough: 0.02 },
  muscle: { id: 'muscle', cost: 2200, shape: 'muscle', mult: { maxSpeed: 1.05, accel: 1.18, grip: 0.88, nitroRate: 1 }, tough: 0.1 },
  hyper: { id: 'hyper', cost: 4200, shape: 'hyper', mult: { maxSpeed: 1.12, accel: 1.1, grip: 1.06, nitroRate: 1.15 }, tough: 0 },
  // one-piece .glb supercars: a step above the hyper, each leaning a different way
  super1: { id: 'super1', cost: 5500, shape: 'super1', mult: { maxSpeed: 1.14, accel: 1.12, grip: 1.04, nitroRate: 1.15 }, tough: 0.02 },
  super2: { id: 'super2', cost: 6500, shape: 'super2', mult: { maxSpeed: 1.12, accel: 1.2, grip: 1.1, nitroRate: 1.1 }, tough: 0 },
  super3: { id: 'super3', cost: 7500, shape: 'super3', mult: { maxSpeed: 1.18, accel: 1.1, grip: 0.98, nitroRate: 1.2 }, tough: 0.04 },
  super4: { id: 'super4', cost: 8500, shape: 'super4', mult: { maxSpeed: 1.16, accel: 1.16, grip: 1.12, nitroRate: 1.15 }, tough: 0.06 },
  super5: { id: 'super5', cost: 9500, shape: 'super5', mult: { maxSpeed: 1.2, accel: 1.22, grip: 1.1, nitroRate: 1.2 }, tough: 0.05 },
  super6: { id: 'super6', cost: 11500, shape: 'super6', mult: { maxSpeed: 1.22, accel: 1.18, grip: 1.08, nitroRate: 1.25 }, tough: 0.08 },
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
