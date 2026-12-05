// Checks that the big scenery pieces (peaks, mesas, rocks, towers) no longer overlap the road corridor.
import { BIOME_ORDER, BIOME_PRESETS } from '../src/data/biomes';
import { Track } from '../src/world/track';
import { scatter, mulberry32 } from '../src/world/PropFactory';

let bad = 0;
for (const id of BIOME_ORDER) {
  const preset = BIOME_PRESETS[id];
  if (preset.cityStyle) continue;
  const track = new Track(preset);
  const base = track.halfWidth + track.shoulder;
  const rng = mulberry32(preset.trackShape.seed * 977 + 1);
  const sets: [string, ReturnType<typeof scatter>, number][] = [
    ['mesa', scatter(track, rng, 34, 40, 340, (r) => { const w = 40 + r() * 80; return [w, 30 + r() * 80, w * (0.7 + r() * 0.5)]; }, { clearance: 28, radiusMul: 1 }), 1],
    ['peak', scatter(track, rng, 16, 180, 700, (r) => { const s = 90 + r() * 140; return [s, s * (1.1 + r() * 0.8), s]; }, { clearance: 140, radiusMul: 1 }), 1],
    ['snowRock', scatter(track, rng, 70, 5, 110, (r) => { const s = 1.5 + r() * r() * 9; return [s * 1.2, s, s]; }, { clearance: 4, radiusMul: 1 }), 1],
    ['tower', scatter(track, rng, 150, 7, 85, (r) => [10 + r() * 16, 22 + r() * r() * 110, 10 + r() * 16], { clearance: 7 }), 0.5],
  ];
  for (const [name, list, k] of sets) {
    let worst = Infinity;
    for (const p of list) worst = Math.min(worst, track.distanceToRoadExact(p.x, p.z) - base - Math.max(p.sx, p.sz) * k);
    const ok = !list.length || worst >= 0;
    if (!ok) bad++;
    console.log(`${id.padEnd(14)} ${name.padEnd(9)} n=${String(list.length).padStart(3)} min gap from road edge to footprint ${list.length ? worst.toFixed(1) : '-'} m ${ok ? '' : 'OVERLAP'}`);
  }
}
if (bad) { console.error('scenery overlaps the road'); process.exit(1); }
console.log('scenery clear of the road');
