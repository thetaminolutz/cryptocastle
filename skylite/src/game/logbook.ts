// Pilot logbook (one entry per flight) and achievements. Device storage only.
import { L, type Txt } from '../core/i18n';

const LOG_KEY = 'skylite.logbook', ACH_KEY = 'skylite.achievements', STAT_KEY = 'skylite.stats';
const tx = (en: string, de: string): Txt => ({ en, de });

export interface LogEntry {
  at: number; aircraft: string; from: string; to: string; airTime: number; blockTime: number; distKm: number;
  maxAltFt: number; landings: number; bestLandingFpm: number | null; result: 'ok' | 'crash' | 'mission' | 'missionFail'; mission?: string; night: boolean; weather: string;
}

export function loadLog(): LogEntry[] { try { return JSON.parse(localStorage.getItem(LOG_KEY) ?? '[]') as LogEntry[]; } catch { return []; } }
export function addLog(e: LogEntry): void {
  const l = loadLog();
  l.unshift(e);
  if (l.length > 500) l.length = 500;
  try { localStorage.setItem(LOG_KEY, JSON.stringify(l)); } catch { /* full */ }
}
export function logTotals(l = loadLog()): { flights: number; hours: number; landings: number; km: number; crashes: number } {
  return {
    flights: l.length,
    hours: l.reduce((a, e) => a + e.airTime, 0) / 3600,
    landings: l.reduce((a, e) => a + e.landings, 0),
    km: l.reduce((a, e) => a + e.distKm, 0),
    crashes: l.filter((e) => e.result === 'crash').length
  };
}

// ---------------------------------------------------------------- persistent counters
export interface Stats { airports: string[]; aircraft: string[]; dailies: string[] }
export function loadStats(): Stats {
  try { const s = JSON.parse(localStorage.getItem(STAT_KEY) ?? 'null') as Stats | null; if (s) return { airports: s.airports ?? [], aircraft: s.aircraft ?? [], dailies: s.dailies ?? [] }; } catch { /* fresh */ }
  return { airports: [], aircraft: [], dailies: [] };
}
export function saveStats(s: Stats): void { try { localStorage.setItem(STAT_KEY, JSON.stringify(s)); } catch { /* full */ } }

// ---------------------------------------------------------------- achievements
export const ACHIEVEMENTS: { id: string; icon: string; name: Txt; desc: Txt }[] = [
  { id: 'firstFlight', icon: '🛫', name: tx('Wheels up', 'Räder hoch'), desc: tx('Take off for the first time', 'Zum ersten Mal abheben') },
  { id: 'firstLanding', icon: '🛬', name: tx('Back on earth', 'Wieder am Boden'), desc: tx('Land safely', 'Sicher landen') },
  { id: 'butter', icon: '🧈', name: tx('Butter', 'Butterweich'), desc: tx('Touch down at less than 60 ft/min', 'Mit weniger als 60 ft/min aufsetzen') },
  { id: 'winch', icon: '🪁', name: tx('On the wire', 'Am Seil'), desc: tx('Winch-launch a glider above 300 m', 'Mit der Winde ein Segelflugzeug über 300 m bringen') },
  { id: 'carrier', icon: '⚓', name: tx('Trap', 'Gefangen'), desc: tx('Catch a wire on the carrier', 'Auf dem Träger ein Fangseil erwischen') },
  { id: 'water', icon: '🌊', name: tx('Splashdown', 'Wasserung'), desc: tx('Land on water (on purpose)', 'Auf dem Wasser landen (mit Absicht)') },
  { id: 'stol', icon: '📮', name: tx('Postage stamp', 'Briefmarke'), desc: tx('Land on the 120 m strip', 'Auf der 120-m-Piste landen') },
  { id: 'airports10', icon: '🗺️', name: tx('Explorer', 'Entdecker'), desc: tx('Land at 10 different airfields', 'Auf 10 verschiedenen Plätzen landen') },
  { id: 'airportsAll', icon: '🌍', name: tx('Been everywhere', 'Überall gewesen'), desc: tx('Land at every airfield', 'Auf jedem Flugplatz landen') },
  { id: 'landmarks5', icon: '🔭', name: tx('Sightseer', 'Sightseeing'), desc: tx('Find 5 hidden landmarks', '5 versteckte Wahrzeichen finden') },
  { id: 'landmarksAll', icon: '🏆', name: tx('Treasure hunter', 'Schatzsucher'), desc: tx('Find every hidden landmark', 'Alle versteckten Wahrzeichen finden') },
  { id: 'crashLab', icon: '💥', name: tx('For science', 'Für die Wissenschaft'), desc: tx('Crash something in the Crash Lab', 'Im Crash Lab etwas zerlegen') },
  { id: 'supersonic', icon: '⚡', name: tx('Boom', 'Überschall'), desc: tx('Fly faster than Mach 1', 'Schneller als Mach 1 fliegen') },
  { id: 'highFlyer', icon: '🚀', name: tx('High flyer', 'Höhenflug'), desc: tx('Climb above 35,000 ft', 'Über 35.000 ft steigen') },
  { id: 'longHaul', icon: '🧭', name: tx('Long haul', 'Langstrecke'), desc: tx('Fly 150 km in one flight', '150 km in einem Flug zurücklegen') },
  { id: 'hours10', icon: '⏱️', name: tx('Logbook', 'Flugbuch'), desc: tx('Log 10 hours of flight time', '10 Flugstunden sammeln') },
  { id: 'allAircraft', icon: '🛩️', name: tx('Type rating', 'Musterberechtigung'), desc: tx('Fly every aircraft', 'Jedes Flugzeug fliegen') },
  { id: 'school', icon: '🎓', name: tx('Licensed', 'Lizenz'), desc: tx('Pass every flight school lesson', 'Alle Lektionen der Flugschule bestehen') },
  { id: 'schoolGold', icon: '🌟', name: tx('Top of the class', 'Jahrgangsbester'), desc: tx('Three stars in every lesson', 'Drei Sterne in jeder Lektion') },
  { id: 'challenge3', icon: '🥇', name: tx('Gold', 'Gold'), desc: tx('Three stars in a challenge', 'Drei Sterne in einer Herausforderung') },
  { id: 'daily', icon: '📅', name: tx('Daily pilot', 'Täglicher Pilot'), desc: tx('Finish a daily challenge', 'Eine Tagesaufgabe abschließen') },
  { id: 'career10', icon: '💼', name: tx('Charter pilot', 'Charterpilot'), desc: tx('Complete 10 career jobs', '10 Karriere-Aufträge erledigen') },
  { id: 'millionaire', icon: '💰', name: tx('Millionaire', 'Millionär'), desc: tx('Have 1,000,000 ₴ in your career', '1.000.000 ₴ in der Karriere besitzen') },
  { id: 'night', icon: '🌙', name: tx('Night owl', 'Nachteule'), desc: tx('Land at night', 'Nachts landen') },
  { id: 'storm', icon: '⛈️', name: tx('Storm rider', 'Sturmreiter'), desc: tx('Land in a thunderstorm', 'Bei Gewitter landen') },
  { id: 'scooper', icon: '🚒', name: tx('Fire fighter', 'Feuerwehr'), desc: tx('Scoop a full load of water', 'Eine volle Ladung Wasser aufnehmen') },
  { id: 'autoland', icon: '🤖', name: tx('Hands off', 'Freihändig'), desc: tx('Complete an autoland', 'Eine automatische Landung durchführen') },
  { id: 'photo', icon: '📸', name: tx('Spotter', 'Spotter'), desc: tx('Take a photo in photo mode', 'Im Fotomodus ein Foto machen') }
];

export function unlocked(): Record<string, number> { try { return JSON.parse(localStorage.getItem(ACH_KEY) ?? '{}') as Record<string, number>; } catch { return {}; } }

/** unlock; returns the achievement when it is new */
export function unlock(id: string): { icon: string; name: string } | null {
  const u = unlocked();
  if (u[id]) return null;
  const a = ACHIEVEMENTS.find((x) => x.id === id);
  if (!a) return null;
  u[id] = Date.now();
  try { localStorage.setItem(ACH_KEY, JSON.stringify(u)); } catch { /* full */ }
  return { icon: a.icon, name: L(a.name) };
}
