// "Tern 58": six-seat piston twin with retractable gear, constant-speed feathering
// propellers and an autopilot. Engine-out handling (Vmc, feathering) is modelled by
// the physics: asymmetric thrust, windmilling drag and the dead-engine yaw.
import type { AircraftDef } from '../physics/types';
import { NACA0012, NACA23015, PROP } from './airfoils';

const D = Math.PI / 180;

export const TWIN: AircraftDef = {
  id: 'twin',
  name: 'Tern 58',
  category: 'Piston twin',
  description: 'Fast six-seat twin. Retractable gear, feathering props, autopilot. 195 kt cruise. Practise engine failures.',
  maxMass: 2450,
  visual: {
    stations: [[-3.3, 0.06, 0.07, 0.05], [-3.0, 0.3, 0.3, 0.08], [-2.4, 0.5, 0.5, 0.12], [-1.6, 0.6, 0.66, 0.22], [-0.8, 0.64, 0.72, 0.3], [0.4, 0.64, 0.72, 0.3],
      [1.6, 0.56, 0.62, 0.3], [3.0, 0.36, 0.42, 0.34], [4.4, 0.18, 0.24, 0.42], [5.2, 0.06, 0.08, 0.48]],
    parts: [{ to: -2.4, part: 'nose' }, { to: 1.6, part: 'cabin' }, { to: 99, part: 'tailcone' }],
    windshield: [-1.9, -1.1, 0.25],
    sideWindows: [-1.1, 1.6, 0.15, 0.7],
    stripe: [-0.15, 0.02],
    spinner: 0.4,
    nacelles: [
      { part: 'engineL', pos: [-2.1, -0.08, -0.6], length: 2.4, radius: 0.36 },
      { part: 'engineR', pos: [2.1, -0.08, -0.6], length: 2.4, radius: 0.36 }
    ]
  },
  wingArea: 18.5,
  span: 11.5,
  mac: 1.65,
  parts: [
    { id: 'cabin', name: 'Cabin', kind: 'fuselage', parent: null, mass: 520, com: [0, 0.2, -0.1], size: [1.3, 1.4, 3.4], joint: [0, 0, 0], strength: 1e9,
      contacts: [[0, -0.42, -1.4], [0, -0.42, 0.8], [0.62, -0.1, -0.4], [-0.62, -0.1, -0.4], [0, 1.0, 0.0]], dragArea: [4.0, 5.2, 0.16] },
    { id: 'nose', name: 'Nose', kind: 'nose', parent: 'cabin', mass: 60, com: [0, 0.1, -2.8], size: [0.8, 0.7, 1.0], joint: [0, 0.1, -2.4], strength: 9e4,
      contacts: [[0, -0.2, -3.2], [0, 0.1, -3.4]], dragArea: [0.4, 0.4, 0.02] },
    { id: 'engineL', name: 'Left engine', kind: 'engine', parent: 'wingIn_L', mass: 205, com: [-2.1, -0.05, -0.9], size: [0.7, 0.7, 1.6], joint: [-2.1, 0.05, -0.2], strength: 1.3e5,
      contacts: [[-2.1, -0.45, -1.2], [-2.1, -0.4, 0.2]], dragArea: [0.4, 0.5, 0.06] },
    { id: 'engineR', name: 'Right engine', kind: 'engine', parent: 'wingIn_R', mass: 205, com: [2.1, -0.05, -0.9], size: [0.7, 0.7, 1.6], joint: [2.1, 0.05, -0.2], strength: 1.3e5,
      contacts: [[2.1, -0.45, -1.2], [2.1, -0.4, 0.2]], dragArea: [0.4, 0.5, 0.06] },
    { id: 'propL', name: 'Left propeller', kind: 'prop', parent: 'engineL', mass: 28, com: [-2.1, -0.08, -1.95], size: [2.0, 0.2, 0.2], joint: [-2.1, -0.08, -1.8], strength: 3e4,
      contacts: [[-2.1, -1.0, -1.95]] },
    { id: 'propR', name: 'Right propeller', kind: 'prop', parent: 'engineR', mass: 28, com: [2.1, -0.08, -1.95], size: [2.0, 0.2, 0.2], joint: [2.1, -0.08, -1.8], strength: 3e4,
      contacts: [[2.1, -1.0, -1.95]] },
    { id: 'tailcone', name: 'Rear fuselage', kind: 'fuselage', parent: 'cabin', mass: 90, com: [0, 0.35, 3.0], size: [0.9, 0.9, 3.6], joint: [0, 0.2, 1.6], strength: 1.5e5,
      contacts: [[0, -0.05, 2.6], [0, 0.4, 5.2], [0, 0.55, 5.2]], dragArea: [1.8, 1.5, 0.03] },
    { id: 'wingIn', name: 'Inner wing', kind: 'wing', parent: 'cabin', mirror: true, mass: 120, com: [1.8, 0.0, 0.15], size: [2.8, 0.25, 1.9], joint: [0.6, -0.05, 0.1], strength: 1.7e5,
      contacts: [[1.5, -0.08, -0.7]], flutter: 135 },
    { id: 'wingOut', name: 'Outer wing', kind: 'wing', parent: 'wingIn', mirror: true, mass: 60, com: [4.4, 0.12, 0.15], size: [2.6, 0.2, 1.4], joint: [3.2, 0.07, 0.1], strength: 4.6e4,
      contacts: [[5.75, 0.2, -0.45], [5.75, 0.2, 0.7]], flutter: 135 },
    { id: 'aileron', name: 'Aileron', kind: 'control', parent: 'wingOut', mirror: true, mass: 6, com: [4.6, 0.13, 0.75], size: [2.2, 0.05, 0.35], joint: [4.6, 0.13, 0.55], strength: 6000, flutter: 125 },
    { id: 'flap', name: 'Flap', kind: 'control', parent: 'wingIn', mirror: true, mass: 8, com: [1.8, 0.0, 0.9], size: [2.4, 0.05, 0.45], joint: [1.8, 0.0, 0.7], strength: 7000, flutter: 120 },
    { id: 'stab', name: 'Stabilizer', kind: 'tail', parent: 'tailcone', mirror: true, mass: 16, com: [1.0, 0.45, 4.8], size: [2.0, 0.12, 1.1], joint: [0.2, 0.45, 4.7], strength: 1.3e4,
      contacts: [[2.1, 0.45, 4.7]], flutter: 140 },
    { id: 'elevator', name: 'Elevator', kind: 'control', parent: 'stab', mirror: true, mass: 7, com: [1.0, 0.45, 5.35], size: [1.9, 0.05, 0.45], joint: [1.0, 0.45, 5.15], strength: 6000, flutter: 135 },
    { id: 'fin', name: 'Fin', kind: 'tail', parent: 'tailcone', mass: 14, com: [0, 1.15, 5.0], size: [0.12, 1.6, 1.4], joint: [0, 0.5, 4.5], strength: 3.5e4, contacts: [[0, 2.0, 5.5]], flutter: 140 },
    { id: 'rudder', name: 'Rudder', kind: 'control', parent: 'fin', mass: 6, com: [0, 1.15, 5.65], size: [0.05, 1.5, 0.45], joint: [0, 1.15, 5.45], strength: 5000, flutter: 135 },
    { id: 'noseGear', name: 'Nose gear', kind: 'gear', parent: 'nose', mass: 20, com: [0, -0.6, -2.7], size: [0.2, 0.7, 0.3], joint: [0, -0.2, -2.7], strength: 2.4e4, dragArea: [0.05, 0.02, 0.05] },
    { id: 'mainGear', name: 'Main gear', kind: 'gear', parent: 'wingIn', mirror: true, mass: 30, com: [2.1, -0.75, 0.3], size: [0.3, 0.8, 0.4], joint: [2.1, -0.3, 0.3], strength: 4.5e4, dragArea: [0.06, 0.03, 0.07] }
  ],
  wings: [
    { id: 'wing', root: [0.6, -0.05, 0], span: 5.15, rootChord: 2.0, tipChord: 1.15, sweep: 0, dihedral: 6 * D, incidence: 2 * D, twist: -2.5 * D,
      airfoil: NACA23015, sections: 6, mirror: true, oswald: 0.8, color: 'wing',
      controls: [
        { kind: 'flap', from: 0.0, to: 0.55, chord: 0.28, up: 0, down: 30 * D, part: 'flap' },
        { kind: 'aileron', from: 0.58, to: 0.97, chord: 0.25, up: 20 * D, down: 15 * D, part: 'aileron' }
      ],
      parts: [{ to: 0.5, part: 'wingIn' }, { to: 1, part: 'wingOut' }] },
    { id: 'hstab', root: [0.2, 0.45, 4.75], span: 2.1, rootChord: 1.2, tipChord: 0.85, sweep: 6 * D, dihedral: 0, incidence: -2 * D, twist: 0,
      airfoil: NACA0012, sections: 3, mirror: true, isTail: true, oswald: 0.75, color: 'tail',
      controls: [{ kind: 'elevator', from: 0, to: 1, chord: 0.4, up: 25 * D, down: 20 * D, part: 'elevator' }],
      parts: [{ to: 1, part: 'stab' }] },
    { id: 'vstab', root: [0, 0.5, 4.5], span: 1.65, rootChord: 1.6, tipChord: 0.85, sweep: 35 * D, dihedral: 0, incidence: 0, twist: 0,
      airfoil: NACA0012, sections: 3, mirror: false, vertical: true, isTail: true, oswald: 0.7, color: 'tail',
      controls: [{ kind: 'rudder', from: 0, to: 1, chord: 0.38, up: 28 * D, down: 28 * D, part: 'rudder' }],
      parts: [{ to: 1, part: 'fin' }] }
  ],
  engines: [
    { id: 'eng1', part: 'engineL', type: 'piston', pos: [-2.1, -0.08, -1.95], axis: [0, -0.02, -1], power: 224000, rpmRated: 2700, spool: 0.5, sfc: 7.8e-8,
      prop: { diameter: 1.98, blades: 3, chord: 0.16, pitch: 15 * D, pitchMax: 40 * D, feather: 84 * D, governed: true, rpmMax: 2700, inertia: 3.5, spin: 1, airfoil: PROP } },
    { id: 'eng2', part: 'engineR', type: 'piston', pos: [2.1, -0.08, -1.95], axis: [0, -0.02, -1], power: 224000, rpmRated: 2700, spool: 0.5, sfc: 7.8e-8,
      prop: { diameter: 1.98, blades: 3, chord: 0.16, pitch: 15 * D, pitchMax: 40 * D, feather: 84 * D, governed: true, rpmMax: 2700, inertia: 3.5, spin: -1, airfoil: PROP } }
  ],
  gear: [
    { id: 'nose', part: 'noseGear', attach: [0, -0.25, -2.7], length: 0.75, travel: 0.2, radius: 0.2, k: 45000, c: 4000, steer: 20 * D, brake: false, side: 0, tyrePsi: 50, loadLimit: 28000, retract: true },
    { id: 'mainL', part: 'mainGear_L', attach: [-2.1, -0.3, 0.3], length: 0.85, travel: 0.2, radius: 0.28, k: 110000, c: 9500, steer: 0, brake: true, side: -1, tyrePsi: 56, loadLimit: 55000, retract: true },
    { id: 'mainR', part: 'mainGear_R', attach: [2.1, -0.3, 0.3], length: 0.85, travel: 0.2, radius: 0.28, k: 110000, c: 9500, steer: 0, brake: true, side: 1, tyrePsi: 56, loadLimit: 55000, retract: true }
  ],
  gearRetractTime: 6,
  tanks: [
    { id: 'left', part: 'wingIn_L', pos: [-1.6, 0.0, 0.2], capacity: 200 },
    { id: 'right', part: 'wingIn_R', pos: [1.6, 0.0, 0.2], capacity: 200 }
  ],
  stations: [
    { id: 'pilot', name: 'Pilot', pos: [-0.3, 0.2, -1.4], max: 120, default: 85 },
    { id: 'copilot', name: 'Front passenger', pos: [0.3, 0.2, -1.4], max: 120, default: 0 },
    { id: 'middle', name: 'Middle seats', pos: [0, 0.2, -0.2], max: 220, default: 80 },
    { id: 'rear', name: 'Rear seats', pos: [0, 0.2, 0.8], max: 220, default: 0 },
    { id: 'baggage', name: 'Baggage', pos: [0, 0.1, 1.7], max: 180, default: 40 }
  ],
  fuelDensity: 0.72,
  limits: { vne: 223, vno: 195, vfe: 122, vle: 152, gPos: 3.8, gNeg: -1.52 },
  speeds: { vs0: 57, vs1: 64, vr: 80, vx: 88, vy: 100, vref: 88, cruise: 175, bestGlide: 100 },
  flapDetents: [0, 0.5, 1],
  flapRate: 0.15,
  eye: [-0.3, 0.92, -1.45],
  cockpit: 'analog',
  autopilot: true,
  sound: { engine: 'piston', pitch: 1.05 },
  checklist: [
    { title: 'Before takeoff', items: ['Props — HIGH rpm, exercised', 'Fuel — ON, crossfeed OFF', 'Flaps — UP', 'Trim — set', 'Autopilot — OFF'] },
    { title: 'Takeoff', items: ['Full power both', 'Rotate 88 kt (above Vmc 81 kt)', 'Positive climb — gear UP', 'Climb at Vy 105 kt (blue line)'] },
    { title: 'Engine failure in flight', items: ['Control — rudder to the live engine', 'Power — ALL forward', 'Identify — dead foot, dead engine', 'Verify — throttle closed on the dead engine', 'Feather — dead engine prop', 'Bank 5° toward live engine, fly blue line 105 kt'] },
    { title: 'Landing', items: ['Gear — DOWN below 152 kt, three green', 'Flaps — FULL below 122 kt', 'Approach 96 kt', 'Props — HIGH rpm'] }
  ],
  liveryBase: { body: '#ffffff', wing: '#ffffff', tail: '#ffffff', stripe: '#0f4c81', engine: '#ffffff' }
};
