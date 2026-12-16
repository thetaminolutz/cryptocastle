// Airfields of the Skylite world. All names and identifiers are fictional.
// Runway heading: true degrees (0 = north = -Z, 90 = east = +X). The runway number at
// each end is derived from the heading (e.g. 92° → runway 09 / 27).
import type { GroundType } from './terrain';

export interface Runway {
  heading: number;
  length: number;
  width: number;
  surface: GroundType;
  offset?: [number, number]; // centre offset from airport reference point (x, z)
  lights?: boolean;          // edge / centreline lights
  approach?: boolean;        // approach light system
  papi?: boolean;
  ils?: boolean;
}

export type AirportType = 'international' | 'regional' | 'grass' | 'gravel' | 'snow' | 'mountain' | 'island' | 'carrier' | 'stol' | 'dirt';

export interface Airport {
  id: string;
  name: string;
  type: AirportType;
  x: number;
  z: number;
  runways: Runway[];
  /** paved aprons/taxiways in runway-0 frame: [along, across, length, width] */
  paved?: [number, number, number, number][];
  elevation?: number;
  minElevation?: number;
  apron?: number;   // flattened margin either side of the runway
  blend?: number;   // distance over which terrain blends back to natural
  hangars?: number;
  tower?: boolean;
  terminal?: boolean;
  carrier?: boolean;
}

export const AIRPORTS: Airport[] = [
  { id: 'SKLI', name: 'Skylite International', type: 'international', x: -18000, z: 34000,
    runways: [
      { heading: 92, length: 3200, width: 45, surface: 'asphalt', lights: true, approach: true, papi: true, ils: true },
      { heading: 92, length: 2800, width: 45, surface: 'concrete', offset: [-75, 1350], lights: true, approach: true, papi: true, ils: true }
    ],
    paved: [[0, 330, 2600, 70], [0, 600, 1400, 360], [0, 1050, 2400, 60]], apron: 800, blend: 900, hangars: 6, tower: true, terminal: true },
  { id: 'SKNE', name: 'Northgate International', type: 'international', x: 16000, z: -14000,
    runways: [
      { heading: 138, length: 3000, width: 45, surface: 'asphalt', lights: true, approach: true, papi: true, ils: true },
      { heading: 48, length: 2200, width: 45, surface: 'asphalt', offset: [900, 800], lights: true, papi: true }
    ],
    paved: [[200, 300, 2400, 60], [100, 560, 1100, 320]], apron: 700, blend: 900, hangars: 5, tower: true, terminal: true },
  { id: 'SKPM', name: 'Port Merrow', type: 'regional', x: -55000, z: 9000,
    runways: [{ heading: 160, length: 1900, width: 30, surface: 'asphalt', lights: true, papi: true, ils: true }],
    paved: [[0, 160, 1500, 40], [300, 280, 500, 160]], apron: 340, hangars: 3, tower: true, terminal: true },
  { id: 'SKRM', name: 'Red Mesa', type: 'regional', x: 56000, z: 44000,
    runways: [{ heading: 30, length: 2100, width: 30, surface: 'asphalt', lights: true, papi: true }],
    paved: [[-200, 150, 500, 150]], apron: 300, hangars: 2, tower: true },
  { id: 'SKFV', name: 'Frostvik', type: 'snow', x: -24000, z: -78000,
    runways: [{ heading: 70, length: 1500, width: 30, surface: 'snow', lights: true, papi: true }],
    paved: [[0, 110, 400, 120]], apron: 220, hangars: 2 },
  { id: 'SKLS', name: 'Lakeside', type: 'regional', x: -52000, z: -14000,
    runways: [{ heading: 0, length: 1400, width: 25, surface: 'asphalt', lights: true, papi: true }],
    paved: [[0, 120, 400, 120]], apron: 220, hangars: 2 },
  { id: 'SKMF', name: 'Meadowfield', type: 'grass', x: 22000, z: 47000,
    runways: [{ heading: 110, length: 800, width: 30, surface: 'grass' }], apron: 120, hangars: 2 },
  { id: 'SKHG', name: 'Hilltop Glider Field', type: 'grass', x: -2000, z: -2000,
    runways: [{ heading: 60, length: 950, width: 40, surface: 'grass' }], apron: 140, hangars: 2 },
  { id: 'SKPC', name: 'Pinecreek', type: 'gravel', x: -36000, z: -54000,
    runways: [{ heading: 150, length: 700, width: 20, surface: 'gravel' }], apron: 110, hangars: 1 },
  { id: 'SKEN', name: "Eagle's Nest", type: 'mountain', x: 40000, z: -46000,
    runways: [{ heading: 20, length: 520, width: 18, surface: 'asphalt', papi: true }], apron: 90, blend: 450, hangars: 1 },
  { id: 'SKGC', name: 'Glacier Camp', type: 'snow', x: 56000, z: -62000,
    runways: [{ heading: 100, length: 600, width: 25, surface: 'snow' }], apron: 90, blend: 450 },
  { id: 'SKGI', name: 'Gull Island', type: 'island', x: -84000, z: 52000,
    runways: [{ heading: 45, length: 900, width: 20, surface: 'asphalt', lights: true }], apron: 90, blend: 380, minElevation: 6, hangars: 1 },
  { id: 'SKCR', name: 'Canyon Ranch', type: 'dirt', x: 80000, z: 34000,
    runways: [{ heading: 175, length: 650, width: 20, surface: 'dirt' }], apron: 100, hangars: 1 },
  { id: 'SKPS', name: 'The Postage Stamp', type: 'stol', x: 74000, z: 72000,
    runways: [{ heading: 80, length: 120, width: 15, surface: 'dirt' }], apron: 25, blend: 220 },
  { id: 'SKDP', name: 'Dune Point', type: 'regional', x: -64000, z: 70000,
    runways: [{ heading: 125, length: 1300, width: 25, surface: 'asphalt', lights: true, papi: true }],
    paved: [[0, 110, 300, 100]], apron: 200, minElevation: 6, hangars: 2 },
  { id: 'SKVT', name: 'Valley Town', type: 'regional', x: 70000, z: -20000,
    runways: [{ heading: 160, length: 1200, width: 25, surface: 'asphalt', papi: true }],
    paved: [[0, 100, 300, 100]], apron: 180, hangars: 2 },
  { id: 'SKCV', name: 'SLS Resolute (carrier)', type: 'carrier', x: -92000, z: 22000, carrier: true,
    runways: [{ heading: 350, length: 250, width: 25, surface: 'deck' }], elevation: 18 }
];

export function runwayNumber(heading: number): string {
  let n = Math.round(((heading % 360) + 360) % 360 / 10);
  if (n === 0) n = 36;
  return String(n).padStart(2, '0');
}

/** Both runway designators, with L/R suffixes for parallels. */
export function runwayNames(ap: Airport, idx: number): [string, string] {
  const rw = ap.runways[idx];
  const a = runwayNumber(rw.heading), b = runwayNumber(rw.heading + 180);
  const parallels = ap.runways.filter((r) => Math.abs(((r.heading - rw.heading + 540) % 360) - 180) < 3);
  if (parallels.length < 2) return [a, b];
  // left/right as seen from each threshold
  const h = (rw.heading * Math.PI) / 180;
  const across = (r: Runway) => (r.offset?.[0] ?? 0) * Math.cos(h) + (r.offset?.[1] ?? 0) * Math.sin(h);
  const mine = across(rw);
  const isRight = parallels.every((r) => r === rw || across(r) < mine);
  return [a + (isRight ? 'R' : 'L'), b + (isRight ? 'L' : 'R')];
}
