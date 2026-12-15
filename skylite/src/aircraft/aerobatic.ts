// "Sparrowhawk S2": unlimited-class aerobatic monoplane. Symmetric wing, huge ailerons,
// 300 hp, ±10 g. Taildragger. Very agile, unforgiving stalls and snap rolls.
import type { AircraftDef } from '../physics/types';
import { NACA0012, NACA0015, PROP } from './airfoils';

const D = Math.PI / 180;

export const AEROBATIC: AircraftDef = {
  id: 'aerobatic',
  name: 'Sparrowhawk S2',
  category: 'Aerobatic',
  description: 'Unlimited aerobatic monoplane. 300 hp, ±10 g, 400°/s roll rate. Taildragger.',
  maxMass: 870,
  visual: {
    stations: [[-2.35, 0.3, 0.3, 0.0], [-2.1, 0.42, 0.42, 0.02], [-1.6, 0.48, 0.5, 0.06], [-0.9, 0.5, 0.56, 0.12], [-0.2, 0.46, 0.58, 0.2], [0.6, 0.4, 0.55, 0.26],
      [1.4, 0.3, 0.42, 0.28], [2.6, 0.17, 0.27, 0.3], [3.6, 0.08, 0.15, 0.33], [4.15, 0.03, 0.06, 0.36]],
    parts: [{ to: -1.6, part: 'engine' }, { to: 1.4, part: 'cabin' }, { to: 99, part: 'tailcone' }],
    windshield: [-0.5, 0.25, 0.35],
    sideWindows: [0.25, 1.3, 0.3, 0.85],
    stripe: [-0.25, -0.05],
    fairings: true,
    spinner: 0.3
  },
  wingArea: 10.5,
  span: 7.5,
  mac: 1.45,
  parts: [
    { id: 'cabin', name: 'Cockpit', kind: 'fuselage', parent: null, mass: 210, com: [0, 0.1, -0.1], size: [1.0, 1.1, 3.0], joint: [0, 0, 0], strength: 1e9,
      contacts: [[0, -0.45, -1.0], [0, -0.45, 0.5], [0.45, -0.3, -0.3], [-0.45, -0.3, -0.3], [0, 0.85, 0.6]], dragArea: [2.6, 3.4, 0.11] },
    { id: 'engine', name: 'Engine', kind: 'engine', parent: 'cabin', mass: 200, com: [0, 0.02, -1.85], size: [0.8, 0.7, 0.9], joint: [0, 0, -1.55], strength: 1.4e5,
      contacts: [[0, -0.4, -1.9], [0.4, 0, -1.9], [-0.4, 0, -1.9], [0, 0.35, -2.0]], dragArea: [0.5, 0.5, 0.05] },
    { id: 'prop', name: 'Propeller', kind: 'prop', parent: 'engine', mass: 18, com: [0, 0, -2.5], size: [2.0, 0.2, 0.15], joint: [0, 0, -2.35], strength: 3e4, contacts: [[0, 0, -2.65], [0, -0.9, -2.5]] },
    { id: 'tailcone', name: 'Rear fuselage', kind: 'fuselage', parent: 'cabin', mass: 45, com: [0, 0.25, 2.5], size: [0.6, 0.7, 2.8], joint: [0, 0.1, 1.4], strength: 1.2e5,
      contacts: [[0, 0.0, 3.0], [0, 0.4, 4.1]], dragArea: [1.2, 1.0, 0.02] },
    { id: 'wingIn', name: 'Inner wing', kind: 'wing', parent: 'cabin', mirror: true, mass: 38, com: [1.2, -0.15, 0.1], size: [1.8, 0.2, 1.7], joint: [0.45, -0.2, 0.05], strength: 1.6e5,
      contacts: [[1.3, -0.15, -0.65]], flutter: 135 },
    { id: 'wingOut', name: 'Outer wing', kind: 'wing', parent: 'wingIn', mirror: true, mass: 22, com: [2.9, -0.1, 0.05], size: [1.7, 0.15, 1.3], joint: [2.1, -0.12, 0.05], strength: 5e4,
      contacts: [[3.75, -0.08, -0.4], [3.75, -0.08, 0.6]], flutter: 135 },
    { id: 'aileron', name: 'Aileron', kind: 'control', parent: 'wingOut', mirror: true, mass: 5, com: [2.2, -0.12, 0.7], size: [3, 0.05, 0.45], joint: [2.2, -0.12, 0.5], strength: 9000, flutter: 125 },
    { id: 'stab', name: 'Stabilizer', kind: 'tail', parent: 'tailcone', mirror: true, mass: 8, com: [0.7, 0.3, 3.75], size: [1.4, 0.1, 0.9], joint: [0.1, 0.3, 3.7], strength: 1.2e4,
      contacts: [[1.5, 0.3, 3.7]], flutter: 140 },
    { id: 'elevator', name: 'Elevator', kind: 'control', parent: 'stab', mirror: true, mass: 4, com: [0.7, 0.3, 4.2], size: [1.3, 0.05, 0.45], joint: [0.7, 0.3, 4.0], strength: 6000, flutter: 130 },
    { id: 'fin', name: 'Fin', kind: 'tail', parent: 'tailcone', mass: 7, com: [0, 0.85, 3.9], size: [0.1, 1.1, 1.0], joint: [0, 0.35, 3.6], strength: 1e4, contacts: [[0, 1.45, 4.3]], flutter: 140 },
    { id: 'rudder', name: 'Rudder', kind: 'control', parent: 'fin', mass: 4, com: [0, 0.85, 4.35], size: [0.05, 1.1, 0.5], joint: [0, 0.85, 4.15], strength: 5000, flutter: 130 },
    { id: 'mainGear', name: 'Main gear', kind: 'gear', parent: 'cabin', mirror: true, mass: 12, com: [0.7, -0.75, -0.9], size: [0.3, 0.7, 0.3], joint: [0.35, -0.4, -0.85], strength: 2.4e4, dragArea: [0.04, 0.02, 0.035] },
    { id: 'tailGear', name: 'Tail wheel', kind: 'gear', parent: 'tailcone', mass: 3, com: [0, -0.1, 3.95], size: [0.1, 0.2, 0.2], joint: [0, 0, 3.9], strength: 6000 }
  ],
  wings: [
    { id: 'wing', root: [0.45, -0.2, 0], span: 3.3, rootChord: 1.8, tipChord: 1.05, sweep: -2 * D, dihedral: 0, incidence: 1.5 * D, twist: 0,
      airfoil: NACA0015, sections: 5, mirror: true, oswald: 0.75, color: 'wing',
      controls: [{ kind: 'aileron', from: 0.05, to: 0.98, chord: 0.27, up: 30 * D, down: 30 * D, part: 'aileron' }],
      parts: [{ to: 0.5, part: 'wingIn' }, { to: 1, part: 'wingOut' }] },
    { id: 'hstab', root: [0.1, 0.3, 3.75], span: 1.45, rootChord: 1.0, tipChord: 0.7, sweep: 6 * D, dihedral: 0, incidence: 0, twist: 0,
      airfoil: NACA0012, sections: 3, mirror: true, isTail: true, oswald: 0.75, color: 'tail',
      controls: [{ kind: 'elevator', from: 0, to: 1, chord: 0.45, up: 28 * D, down: 28 * D, part: 'elevator' }],
      parts: [{ to: 1, part: 'stab' }] },
    { id: 'vstab', root: [0, 0.35, 3.6], span: 1.1, rootChord: 1.2, tipChord: 0.75, sweep: 20 * D, dihedral: 0, incidence: 0, twist: 0,
      airfoil: NACA0012, sections: 3, mirror: false, vertical: true, isTail: true, oswald: 0.7, color: 'tail',
      controls: [{ kind: 'rudder', from: 0, to: 1, chord: 0.45, up: 30 * D, down: 30 * D, part: 'rudder' }],
      parts: [{ to: 1, part: 'fin' }] }
  ],
  engines: [{
    id: 'eng1', part: 'engine', type: 'piston', pos: [0, 0, -2.5], axis: [0.04, -0.01, -1], power: 224000, rpmRated: 2700, spool: 0.35, sfc: 7.8e-8,
    prop: { diameter: 2.0, blades: 3, chord: 0.17, pitch: 16 * D, pitchMax: 38 * D, governed: true, rpmMax: 2700, inertia: 3.2, spin: 1, airfoil: PROP }
  }],
  gear: [
    { id: 'mainL', part: 'mainGear_L', attach: [-0.85, -0.35, -0.9], length: 0.55, travel: 0.13, radius: 0.2, k: 52000, c: 3600, steer: 0, brake: true, side: -1, tyrePsi: 40, loadLimit: 30000 },
    { id: 'mainR', part: 'mainGear_R', attach: [0.85, -0.35, -0.9], length: 0.55, travel: 0.13, radius: 0.2, k: 52000, c: 3600, steer: 0, brake: true, side: 1, tyrePsi: 40, loadLimit: 30000 },
    { id: 'tail', part: 'tailGear', attach: [0, 0.0, 3.95], length: 0.18, travel: 0.06, radius: 0.08, k: 20000, c: 1200, steer: 25 * D, brake: false, side: 0, tyrePsi: 40, loadLimit: 8000 }
  ],
  tanks: [
    { id: 'centre', part: 'cabin', pos: [0, 0.1, -1.15], capacity: 55 },
    { id: 'wingL', part: 'wingIn_L', pos: [-1.0, -0.15, 0.0], capacity: 25 },
    { id: 'wingR', part: 'wingIn_R', pos: [1.0, -0.15, 0.0], capacity: 25 }
  ],
  stations: [
    { id: 'pilot', name: 'Pilot', pos: [0, 0.1, 0.75], max: 110, default: 80 },
    { id: 'front', name: 'Front seat', pos: [0, 0.05, -0.3], max: 110, default: 0 }
  ],
  fuelDensity: 0.72,
  limits: { vne: 220, vno: 170, vfe: 999, vle: 999, gPos: 10, gNeg: -10 },
  speeds: { vs0: 55, vs1: 55, vr: 60, vx: 80, vy: 95, vref: 75, cruise: 165, bestGlide: 85 },
  flapDetents: [0],
  flapRate: 1,
  eye: [0, 0.72, 0.65],
  cockpit: 'analog',
  autopilot: false,
  sound: { engine: 'piston', pitch: 1.15 },
  checklist: [
    { title: 'Before aerobatics', items: ['Loose items — stowed', 'Harness — tight (both)', 'Fuel — acro tank only', 'Canopy — locked', 'Altitude — at least 1500 ft AGL'] },
    { title: 'Figures', items: ['Loop: 160 kt, 4–5 g pull', 'Aileron roll: 120 kt, full aileron', 'Hammerhead: vertical line, rudder at 60 kt', 'Snap roll: 90 kt, full aft stick + full rudder'] },
    { title: 'Spin recovery', items: ['Power — IDLE', 'Ailerons — NEUTRAL', 'Rudder — FULL opposite', 'Stick — forward through neutral', 'Neutralise rudder, pull out gently'] },
    { title: 'Landing', items: ['Approach 75 kt', 'S-turns to see the runway', 'Three-point or wheel landing', 'Stick back after touchdown'] }
  ],
  liveryBase: { body: '#f4f4f4', wing: '#f4f4f4', tail: '#f4f4f4', stripe: '#d6262d', engine: '#d6262d' }
};
