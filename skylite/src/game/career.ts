// Career: a small charter operator. Money, a home base that moves with every job,
// a fleet to buy, ranks by completed jobs, and a fresh job board after every flight.
// Everything is stored on the device (localStorage) and is never deleted by updates.
import { AIRPORTS, type Airport } from '../world/airports';
import { AIRPORT_GEO } from '../world/terrain';
import { AIRCRAFT } from '../aircraft';
import { tx_, rng, land, cond, registerMission, type MissionDef, type MissionResult } from './missions';
import { L, type Txt } from '../core/i18n';

const KEY = 'skylite.career';
const tx = tx_;

export const PRICES: Record<string, number> = { trainer: 0, bush: 45000, aerobatic: 60000, bushSkis: 52000, bushFloats: 58000, twin: 140000, amphibian: 320000, jet: 480000, airliner: 1200000 };
/** charter rate per km and payload kind multipliers */
const RATE: Record<string, number> = { trainer: 9, bush: 14, bushSkis: 16, aerobatic: 8, twin: 26, amphibian: 34, jet: 40, airliner: 90 };
const KINDS: { id: string; name: Txt; mult: number }[] = [
  { id: 'pax', name: tx('Passengers', 'Passagiere'), mult: 1 },
  { id: 'cargo', name: tx('Cargo', 'Fracht'), mult: 0.85 },
  { id: 'mail', name: tx('Mail', 'Post'), mult: 0.75 },
  { id: 'medical', name: tx('Medical supplies', 'Medizinische Güter'), mult: 1.4 },
  { id: 'vip', name: tx('VIP charter', 'VIP-Charter'), mult: 1.8 }
];
export const RANKS: [number, Txt][] = [[0, tx('Cadet', 'Kadett')], [3, tx('First Officer', 'Erster Offizier')], [10, tx('Captain', 'Kapitän')], [25, tx('Senior Captain', 'Flugkapitän')], [50, tx('Chief Pilot', 'Chefpilot')]];

export interface CareerState { money: number; base: string; owned: string[]; jobsDone: number; day: number; earned: number; history: { day: number; from: string; to: string; pay: number; ok: boolean }[] }
export interface Job { id: string; from: string; to: string; aircraft: string; kind: string; pay: number; distKm: number; weather: string; hours: number }

export function loadCareer(): CareerState {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as CareerState | null;
    if (s && typeof s.money === 'number') return s;
  } catch { /* fresh */ }
  return { money: 8000, base: 'SKMF', owned: ['trainer'], jobsDone: 0, day: 1, earned: 0, history: [] };
}
export function saveCareer(s: CareerState): void { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* full */ } }
export function rankOf(s: CareerState): Txt { let r = RANKS[0][1]; for (const [n, name] of RANKS) if (s.jobsDone >= n) r = name; return r; }

/** can this aircraft use this airport? (runway length/surface; carriers and water fields excluded) */
export function suits(acId: string, ap: Airport): boolean {
  if (ap.carrier) return false;
  const len = Math.max(...ap.runways.map((r) => r.length));
  const paved = ap.runways.some((r) => r.surface === 'asphalt' || r.surface === 'concrete');
  switch (acId) {
    case 'airliner': return paved && len >= 2500;
    case 'jet': return paved && len >= 1800;
    case 'twin': return len >= 900;
    case 'amphibian': return paved && len >= 1200;
    case 'trainer': case 'aerobatic': return len >= 500;
    case 'bush': return true;
    case 'bushSkis': return ap.runways.some((r) => r.surface === 'snow') || len >= 400;
    default: return false;
  }
}

const apById = (id: string) => AIRPORTS.find((a) => a.id === id)!;
const dist = (a: Airport, b: Airport) => Math.hypot(a.x - b.x, a.z - b.z) / 1000;

/** the job board at the current base (deterministic per career day) */
export function jobBoard(s: CareerState): Job[] {
  const r = rng(s.day * 7919 + s.base.charCodeAt(2) * 131 + s.base.charCodeAt(3));
  const from = apById(s.base);
  const jobs: Job[] = [];
  const fleet = s.owned.filter((a) => RATE[a] && suits(a, from));
  for (const ac of fleet) {
    const dests = AIRPORTS.filter((b) => b.id !== from.id && suits(ac, b) && dist(from, b) > 12 && dist(from, b) < (ac === 'airliner' || ac === 'jet' ? 220 : ac === 'twin' ? 140 : 90));
    for (let n = 0; n < 2 && dests.length; n++) {
      const to = dests[Math.floor(r() * dests.length) % dests.length];
      const kind = KINDS[Math.floor(r() * KINDS.length) % KINDS.length];
      const d = dist(from, to);
      const pay = Math.round((600 + d * RATE[ac] * kind.mult) * (0.85 + r() * 0.3) / 10) * 10;
      const weather = ['clear', 'scattered', 'overcast', 'rain', 'crosswind'][Math.floor(r() * 5) % 5];
      const id = `job.${s.day}.${ac}.${to.id}.${kind.id}`;
      if (!jobs.some((j) => j.id === id)) jobs.push({ id, from: from.id, to: to.id, aircraft: ac, kind: kind.id, pay, distKm: d, weather, hours: [8, 11, 14, 17][Math.floor(r() * 4) % 4] });
    }
  }
  return jobs.slice(0, 6);
}

export function kindName(k: string): string { return L(KINDS.find((x) => x.id === k)?.name ?? k); }

/** a playable mission for a job */
export function jobMission(j: Job): MissionDef {
  const from = apById(j.from), to = apById(j.to);
  const g = AIRPORT_GEO.find((x) => x.ap === to)!;
  const m: MissionDef = {
    id: j.id, cat: 'job',
    title: tx(`${kindName(j.kind)}: ${from.name} → ${to.name}`, `${kindName(j.kind)}: ${from.name} → ${to.name}`),
    brief: tx(`${Math.round(j.distKm)} km with the ${AIRCRAFT[j.aircraft].name}. Pay ${j.pay.toLocaleString()} ₴ (up to +30 % for a smooth landing).`,
      `${Math.round(j.distKm)} km mit der ${AIRCRAFT[j.aircraft].name}. Bezahlung ${j.pay.toLocaleString()} ₴ (bis +30 % für eine sanfte Landung).`),
    cfg: { aircraft: j.aircraft, airport: j.from, runway: 0, end: 0, start: 'runway', weather: j.weather, hours: j.hours, fuel: 1, mission: j.id },
    steps: () => [
      cond(tx('Take off', 'Starten'), (c) => !c.sim.tel.onGround && c.sim.tel.agl > 30),
      land(tx(`Fly to ${to.name} (${to.id}) and land`, `Nach ${to.name} (${to.id}) fliegen und landen`), { ap: to.id })
    ],
    timeLimit: Math.max(1200, (j.distKm * 1000) / (AIRCRAFT[j.aircraft].speeds.cruise * 0.514) * 2.5 + 600)
  };
  void g;
  registerMission(m);
  return m;
}

/** settle a job: pay with a landing-quality bonus, or repair costs after a crash */
export function settleJob(s: CareerState, j: Job, r: MissionResult, crashed: boolean): { pay: number; repair: number } {
  let pay = 0, repair = 0;
  if (r.passed) {
    pay = Math.round(j.pay * (0.7 + 0.6 * (r.score / 100)) / 10) * 10;
    s.money += pay; s.earned += pay; s.jobsDone++;
    s.base = j.to;
  } else if (crashed) {
    repair = Math.round(Math.max(1500, (PRICES[j.aircraft] || 30000) * 0.12) / 10) * 10;
    s.money -= repair;
  }
  s.day++;
  s.history.unshift({ day: s.day, from: j.from, to: j.to, pay: pay - repair, ok: r.passed });
  s.history.length = Math.min(s.history.length, 60);
  saveCareer(s);
  return { pay, repair };
}

export function buyAircraft(s: CareerState, id: string): boolean {
  const p = PRICES[id];
  if (p === undefined || s.owned.includes(id) || s.money < p) return false;
  s.money -= p; s.owned.push(id);
  saveCareer(s);
  return true;
}

/** ferry flight: move the base for a fee (when stuck) */
export function ferry(s: CareerState, to: string): number {
  const fee = Math.round(dist(apById(s.base), apById(to)) * 25 + 300);
  s.money -= fee; s.base = to; s.day++;
  saveCareer(s);
  return fee;
}

/** the active job between menu and flight */
let active: Job | null = null;
export function setActiveJob(j: Job | null): void { active = j; }
export function activeJob(id: string): Job | null { return active && active.id === id ? active : null; }
