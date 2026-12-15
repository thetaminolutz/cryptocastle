// Data-driven aircraft description. Body frame: +X right, +Y up, +Z aft (nose points -Z).
// Units are SI (m, kg, N, W, rad, s) throughout the simulation.
import type { Airfoil } from './airfoil';

export type V3 = [number, number, number];

export type ControlKind = 'aileron' | 'elevator' | 'rudder' | 'flap' | 'spoiler' | 'slat' | 'elevon' | 'ruddervator';

export interface ControlDef {
  kind: ControlKind;
  from: number; // span fraction where the surface starts (0 = root)
  to: number;
  chord: number; // fraction of the local chord
  up: number;    // max trailing-edge-up deflection (rad, positive number)
  down: number;  // max trailing-edge-down deflection (rad)
  part?: string; // optional detachable part carrying the surface (mirrored gets _L/_R)
}

export interface WingDef {
  id: string;
  root: V3;           // quarter-chord point at the root (body frame)
  span: number;       // half span (mirrored) or height (vertical)
  rootChord: number;
  tipChord: number;
  sweep: number;      // quarter-chord sweep (rad)
  dihedral: number;   // rad
  incidence: number;  // rad
  twist: number;      // tip washout (negative = washout), rad
  airfoil: Airfoil;
  sections: number;   // blade elements per half
  mirror: boolean;
  vertical?: boolean;
  isTail?: boolean;   // sees wing downwash
  oswald?: number;
  controls: ControlDef[];
  parts: { to: number; part: string }[]; // span fraction → owning part (mirrored names get _L/_R)
  color?: 'wing' | 'tail';
}

export type PartKind = 'nose' | 'fuselage' | 'wing' | 'tail' | 'engine' | 'prop' | 'gear' | 'control' | 'cockpit' | 'float';

export interface PartDef {
  id: string;
  name: string;
  kind: PartKind;
  parent: string | null;
  mass: number;
  com: V3;
  size: V3;            // box dimensions for inertia and coarse collision
  joint: V3;           // where it attaches to its parent
  strength: number;    // joint strength, expressed as max bending moment (N·m) for wings/tails, force (N) for others
  mirror?: boolean;    // define once, creates _L and _R copies (x negated)
  contacts?: V3[];     // crash contact probes
  dragArea?: V3;       // CdA along body X (side), Y (top), Z (front), m²
  flutter?: number;    // TAS (m/s) above which the part flutters and fails
}

export interface PropDef {
  diameter: number;
  blades: number;
  chord: number;       // mean blade chord (m)
  pitch: number;       // blade angle at 0.75 R (rad) for fixed pitch / fine pitch stop
  pitchMax?: number;   // coarse stop for constant-speed props
  feather?: number;    // feather angle (rad)
  governed?: boolean;  // constant speed
  rpmMax: number;
  inertia: number;     // kg·m² of prop + engine rotating parts
  spin: 1 | -1;        // 1 = clockwise seen from behind
  gear?: number;       // engine rpm / prop rpm
  airfoil: Airfoil;
}

export interface EngineDef {
  id: string;
  part: string;
  type: 'piston' | 'turboprop' | 'jet';
  pos: V3;             // propeller hub / nozzle position
  axis: V3;            // thrust direction (body), normally [0,0,-1]
  power?: number;      // rated shaft power (W) piston/turboprop
  rpmRated?: number;   // engine rpm at rated power (piston)
  thrust?: number;     // dry static thrust (N) for jets
  afterburner?: number; // extra thrust with reheat (N)
  spool: number;       // time constant at mid power (s)
  sfc: number;         // piston/turboprop: kg/J ; jet: kg/(N·s)
  prop?: PropDef;
}

export interface GearDef {
  id: string;
  part: string;
  attach: V3;          // top of the shock strut (body)
  length: number;      // attach → axle at full extension
  travel: number;      // usable shock travel (m)
  radius: number;      // tyre radius
  k: number;           // spring rate (N/m)
  c: number;           // damping (N·s/m)
  steer: number;       // max steering angle (rad), 0 = fixed
  brake: boolean;
  retract?: boolean;
  side: -1 | 0 | 1;
  tyrePsi: number;
  loadLimit: number;   // N before the strut fails
  ski?: boolean;
}

export interface FloatDef { part: string; from: V3; to: V3; width: number; volume: number }

export interface TankDef { id: string; part: string; pos: V3; capacity: number }

export interface StationDef { id: string; name: string; pos: V3; max: number; default: number }

export interface VisualDef {
  /** fuselage loft stations: [z, half width, half height, centre y] */
  stations: [number, number, number, number][];
  /** which part owns the fuselage up to a given z */
  parts: { to: number; part: string }[];
  windshield?: [number, number, number];          // z0, z1, min sin(θ)
  sideWindows?: [number, number, number, number];  // z0, z1, min sinθ, max sinθ
  nozzleRadius?: number;
  cabinWindows?: { z0: number; z1: number; pitch: number; size: number; s: number }; // airliner rows
  stripe?: [number, number];                       // sinθ band for the cheat line
  fairings?: boolean;                              // wheel pants
  spinner?: number;                                // spinner length
  nacelles?: { part: string; pos: V3; length: number; radius: number }[];
}

export interface AircraftDef {
  visual: VisualDef;
  id: string;
  name: string;
  category: string;
  description: string;
  maxMass: number;
  wingArea: number;
  span: number;
  mac: number;
  parts: PartDef[];
  wings: WingDef[];
  engines: EngineDef[];
  gear: GearDef[];
  floats?: FloatDef[];
  tanks: TankDef[];
  stations: StationDef[];
  fuelDensity: number;   // kg/L
  limits: { vne: number; vno: number; vfe: number; vle: number; gPos: number; gNeg: number; mmo?: number };
  speeds: { vs0: number; vs1: number; vr: number; vx: number; vy: number; vref: number; cruise: number; bestGlide: number }; // knots
  flapDetents: number[];  // lever positions → flap fraction (0..1)
  flapRate: number;       // fraction per second
  gearRetractTime?: number;
  eye: V3;                // pilot eye point
  cockpit: 'analog' | 'glass';
  autopilot: boolean;
  autoland?: boolean;
  scooper?: { capacity: number };
  /** carrier tailhook */
  tailhook?: boolean;
  sound: { engine: 'piston' | 'turboprop' | 'jet' | 'none'; pitch: number };
  checklist: { title: string; items: string[] }[];
  liveryBase: { body: string; wing: string; tail: string; stripe: string; engine: string };
}
