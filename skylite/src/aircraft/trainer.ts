// "Kestrel 180": a forgiving high-wing single-engine trainer.
// Datum = wing root quarter chord at the fuselage centreline, body frame +Z aft.
import type { AircraftDef } from '../physics/types';
import { NACA0012, NACA2412, PROP } from './airfoils';

const D = Math.PI / 180;

export const TRAINER: AircraftDef = {
  id: 'trainer',
  name: 'Kestrel 180',
  category: 'Single-prop trainer',
  description: 'Forgiving high-wing trainer. Docile stall, stable, about 120 kt cruise.',
  maxMass: 1110,
  visual: {
    stations: [[-2.36, 0.3, 0.28, 0.05], [-2.15, 0.43, 0.4, 0.08], [-1.8, 0.5, 0.52, 0.12], [-1.45, 0.54, 0.6, 0.18], [-1.05, 0.58, 0.7, 0.3], [-0.4, 0.6, 0.74, 0.34],
      [0.5, 0.58, 0.72, 0.34], [1.15, 0.47, 0.6, 0.33], [2.4, 0.32, 0.44, 0.32], [3.7, 0.19, 0.3, 0.33], [4.8, 0.1, 0.17, 0.36], [5.45, 0.03, 0.07, 0.4]],
    parts: [{ to: -1.45, part: 'engine' }, { to: 1.15, part: 'cabin' }, { to: 99, part: 'tailcone' }],
    windshield: [-1.2, -0.5, 0.3],
    sideWindows: [-0.5, 1.0, 0.12, 0.78],
    stripe: [-0.12, 0.04],
    fairings: true,
    spinner: 0.32
  },
  wingArea: 16,
  span: 11,
  mac: 1.6,
  parts: [
    { id: 'cabin', name: 'Cabin', kind: 'fuselage', parent: null, mass: 245, com: [0, 0.15, -0.2], size: [1.1, 1.4, 2.6], joint: [0, 0, 0], strength: 1e9,
      contacts: [[0, -0.62, -0.9], [0, -0.62, 0.4], [0.5, -0.5, -0.3], [-0.5, -0.5, -0.3], [0, 1.25, 0.2], [0.55, 0.4, -0.6], [-0.55, 0.4, -0.6]], dragArea: [3.2, 4.5, 0.14] },
    { id: 'engine', name: 'Engine', kind: 'engine', parent: 'cabin', mass: 190, com: [0, 0.05, -1.75], size: [0.8, 0.7, 0.9], joint: [0, 0, -1.4], strength: 9e4,
      contacts: [[0, -0.42, -1.8], [0.4, 0.0, -1.8], [-0.4, 0.0, -1.8], [0, 0.4, -1.9]], dragArea: [0.6, 0.6, 0.06] },
    { id: 'prop', name: 'Propeller', kind: 'prop', parent: 'engine', mass: 15, com: [0, 0, -2.45], size: [1.9, 0.2, 0.15], joint: [0, 0, -2.3], strength: 2.5e4,
      contacts: [[0, 0, -2.6], [0, -0.85, -2.45]] },
    { id: 'tailcone', name: 'Rear fuselage', kind: 'fuselage', parent: 'cabin', mass: 60, com: [0, 0.2, 2.7], size: [0.8, 0.9, 3.4], joint: [0, 0.1, 1.15], strength: 6.5e4,
      contacts: [[0, -0.25, 2.2], [0, -0.05, 4.6], [0, 0.35, 4.6]], dragArea: [1.6, 1.4, 0.03] },
    { id: 'wingIn', name: 'Inner wing', kind: 'wing', parent: 'cabin', mirror: true, mass: 45, com: [1.8, 1.05, 0.15], size: [2.6, 0.2, 1.6], joint: [0.5, 1.0, 0.1], strength: 6.4e4,
      contacts: [[1.6, 0.98, -0.55], [2.9, 1.0, 0.8]], flutter: 100 },
    { id: 'wingOut', name: 'Outer wing', kind: 'wing', parent: 'wingIn', mirror: true, mass: 25, com: [4.2, 1.12, 0.12], size: [2.4, 0.15, 1.5], joint: [3.0, 1.05, 0.1], strength: 1.6e4,
      contacts: [[5.5, 1.18, -0.45], [5.5, 1.18, 0.85], [4.0, 1.12, -0.5]], flutter: 100 },
    { id: 'aileron', name: 'Aileron', kind: 'control', parent: 'wingOut', mirror: true, mass: 4, com: [4.3, 1.12, 0.75], size: [2, 0.05, 0.4], joint: [4.3, 1.12, 0.6], strength: 4000, flutter: 92 },
    { id: 'flap', name: 'Flap', kind: 'control', parent: 'wingIn', mirror: true, mass: 5, com: [1.8, 1.0, 0.8], size: [2.2, 0.05, 0.45], joint: [1.8, 1.0, 0.6], strength: 5000, flutter: 98 },
    { id: 'stab', name: 'Stabilizer', kind: 'tail', parent: 'tailcone', mirror: true, mass: 10, com: [0.9, 0.25, 4.55], size: [1.7, 0.1, 1.1], joint: [0.15, 0.25, 4.5], strength: 5000,
      contacts: [[1.85, 0.25, 4.5]], flutter: 105 },
    { id: 'elevator', name: 'Elevator', kind: 'control', parent: 'stab', mirror: true, mass: 4, com: [0.9, 0.25, 5.05], size: [1.6, 0.05, 0.45], joint: [0.9, 0.25, 4.9], strength: 2500, flutter: 95 },
    { id: 'fin', name: 'Fin', kind: 'tail', parent: 'tailcone', mass: 9, com: [0, 1.0, 4.85], size: [0.1, 1.5, 1.1], joint: [0, 0.4, 4.5], strength: 4200,
      contacts: [[0, 1.95, 5.3]], flutter: 105 },
    { id: 'rudder', name: 'Rudder', kind: 'control', parent: 'fin', mass: 4, com: [0, 1.0, 5.35], size: [0.05, 1.4, 0.4], joint: [0, 1.0, 5.15], strength: 2500, flutter: 95 },
    { id: 'noseGear', name: 'Nose gear', kind: 'gear', parent: 'cabin', mass: 15, com: [0, -0.55, -1.55], size: [0.2, 0.6, 0.3], joint: [0, -0.25, -1.55], strength: 1.4e4, dragArea: [0.05, 0.02, 0.035] },
    { id: 'mainGear', name: 'Main gear', kind: 'gear', parent: 'cabin', mirror: true, mass: 18, com: [1.0, -0.6, 0.55], size: [0.3, 0.6, 0.3], joint: [0.5, -0.4, 0.55], strength: 2.2e4, dragArea: [0.05, 0.02, 0.04] }
  ],
  wings: [
    { id: 'wing', root: [0.5, 1.0, 0], span: 5.0, rootChord: 1.65, tipChord: 1.55, sweep: 0, dihedral: 1.7 * D, incidence: 1.5 * D, twist: -3 * D,
      airfoil: NACA2412, sections: 6, mirror: true, oswald: 0.8, color: 'wing',
      controls: [
        { kind: 'flap', from: 0, to: 0.5, chord: 0.3, up: 0, down: 30 * D, part: 'flap' },
        { kind: 'aileron', from: 0.55, to: 0.97, chord: 0.26, up: 20 * D, down: 15 * D, part: 'aileron' }
      ],
      parts: [{ to: 0.5, part: 'wingIn' }, { to: 1, part: 'wingOut' }] },
    { id: 'hstab', root: [0.15, 0.25, 4.6], span: 1.7, rootChord: 1.2, tipChord: 0.85, sweep: 4 * D, dihedral: 0, incidence: -2.2 * D, twist: 0,
      airfoil: NACA0012, sections: 3, mirror: true, isTail: true, oswald: 0.75, color: 'tail',
      controls: [{ kind: 'elevator', from: 0, to: 1, chord: 0.4, up: 26 * D, down: 22 * D, part: 'elevator' }],
      parts: [{ to: 1, part: 'stab' }] },
    { id: 'vstab', root: [0, 0.4, 4.45], span: 1.5, rootChord: 1.35, tipChord: 0.75, sweep: 32 * D, dihedral: 0, incidence: 0, twist: 0,
      airfoil: NACA0012, sections: 3, mirror: false, vertical: true, isTail: true, oswald: 0.7, color: 'tail',
      controls: [{ kind: 'rudder', from: 0, to: 1, chord: 0.38, up: 18 * D, down: 18 * D, part: 'rudder' }],
      parts: [{ to: 1, part: 'fin' }] }
  ],
  engines: [{
    id: 'eng1', part: 'engine', type: 'piston', pos: [0, 0.05, -2.45], axis: [0.035, -0.03, -1], power: 134000, rpmRated: 2700, spool: 0.5, sfc: 7.6e-8,
    prop: { diameter: 1.93, blades: 2, chord: 0.16, pitch: 21 * D, rpmMax: 2700, inertia: 2.0, spin: 1, airfoil: PROP }
  }],
  gear: [
    { id: 'nose', part: 'noseGear', attach: [0, -0.25, -1.55], length: 0.6, travel: 0.2, radius: 0.2, k: 30000, c: 2200, steer: 12 * D, brake: false, side: 0, tyrePsi: 31, loadLimit: 16000 },
    { id: 'mainL', part: 'mainGear_L', attach: [-1.15, -0.3, 0.55], length: 0.45, travel: 0.15, radius: 0.25, k: 60000, c: 4200, steer: 0, brake: true, side: -1, tyrePsi: 38, loadLimit: 26000 },
    { id: 'mainR', part: 'mainGear_R', attach: [1.15, -0.3, 0.55], length: 0.45, travel: 0.15, radius: 0.25, k: 60000, c: 4200, steer: 0, brake: true, side: 1, tyrePsi: 38, loadLimit: 26000 }
  ],
  tanks: [
    { id: 'left', part: 'wingIn_L', pos: [-1.6, 1.05, 0.15], capacity: 72 },
    { id: 'right', part: 'wingIn_R', pos: [1.6, 1.05, 0.15], capacity: 72 }
  ],
  stations: [
    { id: 'pilot', name: 'Pilot', pos: [-0.3, 0.2, 0.0], max: 120, default: 80 },
    { id: 'copilot', name: 'Front passenger', pos: [0.3, 0.2, 0.0], max: 120, default: 80 },
    { id: 'rear', name: 'Rear seats', pos: [0, 0.2, 0.95], max: 200, default: 0 },
    { id: 'baggage', name: 'Baggage', pos: [0, 0.1, 1.75], max: 54, default: 15 }
  ],
  fuelDensity: 0.72,
  limits: { vne: 163, vno: 129, vfe: 85, vle: 999, gPos: 3.8, gNeg: -1.52 },
  speeds: { vs0: 41, vs1: 49, vr: 55, vx: 62, vy: 74, vref: 63, cruise: 118, bestGlide: 68 },
  flapDetents: [0, 0.33, 0.67, 1],
  flapRate: 0.25,
  eye: [-0.3, 0.97, -0.1],
  cockpit: 'analog',
  autopilot: true,
  sound: { engine: 'piston', pitch: 1 },
  checklist: [
    { title: 'Before start', items: ['Seats & belts — secure', 'Fuel selector — BOTH', 'Mixture — RICH', 'Carb heat — COLD', 'Parking brake — SET'] },
    { title: 'Start', items: ['Throttle — open ¼ inch', 'Master — ON', 'Beacon — ON', 'Prop area — CLEAR', 'Ignition — START', 'Oil pressure — CHECK'] },
    { title: 'Before takeoff', items: ['Flight controls — free & correct', 'Trim — TAKEOFF', 'Flaps — 0–10°', 'Run-up 1800 rpm — mags check', 'Lights — ON', 'Parking brake — RELEASE'] },
    { title: 'Takeoff', items: ['Full throttle', 'Engine gauges — green', 'Rotate at 55 kt', 'Climb at 74 kt (Vy)', 'Flaps — UP above 300 ft'] },
    { title: 'Cruise', items: ['Power 2400–2500 rpm', 'Mixture — lean for altitude', 'Trim'] },
    { title: 'Landing', items: ['Mixture — RICH', 'Carb heat — ON', 'Flaps — as required (max 85 kt)', 'Approach 65 kt, short final 63 kt', 'Touchdown on mains, nose high'] },
    { title: 'Engine failure', items: ['Airspeed — 68 kt (best glide)', 'Field — select', 'Fuel selector — BOTH, mixture RICH', 'Ignition — BOTH / restart', 'If no restart: mixture cut-off, master off before touchdown'] }
  ],
  liveryBase: { body: '#f2f4f7', wing: '#f2f4f7', tail: '#f2f4f7', stripe: '#1d5fbf', engine: '#f2f4f7' }
};
