import type { RaceMode } from './progression';
import { todayStr } from './challenges';

/** Daily missions: three small goals per day, tracked over races and paid out when claimed. */
export type MissionKind = 'drift' | 'nearMiss' | 'coins' | 'smash' | 'wins' | 'races' | 'perfect';

export interface MissionDef { kind: MissionKind; target: number; reward: number }
export interface MissionState { kind: MissionKind; target: number; reward: number; progress: number; claimed: boolean }
export interface MissionsSave { date: string; items: MissionState[] }

const POOL: MissionDef[] = [
  { kind: 'drift', target: 1500, reward: 300 },
  { kind: 'drift', target: 4000, reward: 600 },
  { kind: 'nearMiss', target: 8, reward: 300 },
  { kind: 'nearMiss', target: 20, reward: 600 },
  { kind: 'coins', target: 30, reward: 250 },
  { kind: 'smash', target: 15, reward: 250 },
  { kind: 'wins', target: 2, reward: 400 },
  { kind: 'races', target: 4, reward: 300 },
  { kind: 'perfect', target: 3, reward: 350 },
];

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Three distinct-kind missions, the same for everyone on a given date. */
export function missionsFor(date: string): MissionState[] {
  let h = hash(date);
  const pool = [...POOL];
  const out: MissionState[] = [];
  const kinds = new Set<MissionKind>();
  while (out.length < 3 && pool.length) {
    h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
    const m = pool.splice(h % pool.length, 1)[0];
    if (kinds.has(m.kind)) continue;
    kinds.add(m.kind);
    out.push({ ...m, progress: 0, claimed: false });
  }
  return out;
}

export function ensureMissions(save: { missions?: MissionsSave }): MissionsSave {
  const today = todayStr();
  if (!save.missions || save.missions.date !== today) save.missions = { date: today, items: missionsFor(today) };
  return save.missions;
}

export interface MissionRace { mode: RaceMode; position: number; driftScore: number; nearMisses: number; coins: number; smashes: number; perfectDrifts: number; failed?: boolean }

export function updateMissions(save: { missions?: MissionsSave }, r: MissionRace): void {
  const ms = ensureMissions(save);
  for (const m of ms.items) {
    if (m.claimed) continue;
    const add = m.kind === 'drift' ? r.driftScore : m.kind === 'nearMiss' ? r.nearMisses : m.kind === 'coins' ? r.coins : m.kind === 'smash' ? r.smashes
      : m.kind === 'perfect' ? r.perfectDrifts : m.kind === 'wins' ? (r.position === 1 && !r.failed && r.mode !== 'time_attack' ? 1 : 0) : 1;
    m.progress = Math.min(m.target, m.progress + add);
  }
}

/** Pays the reward of mission `i` if it is complete and not yet claimed; returns the credits. */
export function claimMission(save: { missions?: MissionsSave; credits: number }, i: number): number {
  const m = ensureMissions(save).items[i];
  if (!m || m.claimed || m.progress < m.target) return 0;
  m.claimed = true;
  save.credits += m.reward;
  return m.reward;
}

/** Login streak: counts consecutive days; the bonus can be claimed once a day. */
export interface LoginSave { date: string; streak: number; claimed: boolean }
export const loginReward = (streak: number): number => 100 + 50 * (Math.min(7, Math.max(1, streak)) - 1);

export function ensureLogin(save: { login?: LoginSave }): LoginSave {
  const today = todayStr();
  const l = save.login;
  if (!l) save.login = { date: today, streak: 1, claimed: false };
  else if (l.date !== today) {
    const y = new Date(); y.setDate(y.getDate() - 1);
    save.login = { date: today, streak: l.date === todayStr(y) ? l.streak + 1 : 1, claimed: false };
  }
  return save.login!;
}

export function claimLogin(save: { login?: LoginSave; credits: number }): number {
  const l = ensureLogin(save);
  if (l.claimed) return 0;
  l.claimed = true;
  const r = loginReward(l.streak);
  save.credits += r;
  return r;
}
