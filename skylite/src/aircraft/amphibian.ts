// "Pelican 6": twin-turboprop amphibious water bomber. Flying-boat hull with wingtip
// floats and retractable wheels. Skims a lake at about 70 kt to scoop 6 tonnes of water
// in roughly 12 s, then drops it over a fire.
import type { AircraftDef } from '../physics/types';
import { NACA0012, NACA23015, PROP } from './airfoils';

const D = Math.PI / 180;

export const AMPHIBIAN: AircraftDef = {
  id: 'amphibian',
  name: 'Pelican 6',
  category: 'Amphibian water bomber',
  description: 'Twin-turboprop flying boat. Scoops 6 t of water from lakes or the sea while skimming, then drops it. Retractable wheels.',
  maxMass: 21000,
  visual: {
    stations: [[-9.2, 0.15, 0.2, 0.3], [-8.7, 0.8, 0.9, 0.4], [-7.6, 1.2, 1.4, 0.55], [-6.0, 1.35, 1.65, 0.75], [-3.0, 1.4, 1.75, 0.85], [1.0, 1.4, 1.75, 0.9],
      [3.5, 1.2, 1.5, 1.05], [7.0, 0.8, 1.0, 1.4], [10.0, 0.45, 0.55, 1.7], [11.2, 0.15, 0.2, 1.85]],
    parts: [{ to: -6.0, part: 'nose' }, { to: 3.5, part: 'cabin' }, { to: 99, part: 'tailcone' }],
    windshield: [-7.8, -6.3, 0.35],
    sideWindows: [-6.3, -4.5, 0.3, 0.7],
    stripe: [-0.55, -0.4],
    spinner: 0.7,
    nacelles: [
      { part: 'engineL', pos: [-4.8, 2.35, -1.6], length: 5.2, radius: 0.75 },
      { part: 'engineR', pos: [4.8, 2.35, -1.6], length: 5.2, radius: 0.75 }
    ]
  },
  wingArea: 100,
  span: 28.6,
  mac: 3.6,
  parts: [
    { id: 'cabin', name: 'Hull', kind: 'fuselage', parent: null, mass: 4800, com: [0, 0.6, -0.8], size: [2.8, 3.5, 9.5], joint: [0, 0, 0], strength: 1e9,
      contacts: [[0, -0.95, -4.5], [0, -0.95, 1.0], [1.35, 0.2, -2.0], [-1.35, 0.2, -2.0], [0, 2.6, -1.0]], dragArea: [22, 30, 1.3] },
    { id: 'nose', name: 'Bow', kind: 'nose', parent: 'cabin', mass: 600, com: [0, 0.6, -7.5], size: [2.4, 2.6, 3.0], joint: [0, 0.6, -6.0], strength: 9e5,
      contacts: [[0, -0.6, -8.4], [0, 0.4, -9.2], [0, 1.8, -7.8]], dragArea: [2, 2, 0.1] },
    { id: 'tailcone', name: 'Rear hull', kind: 'fuselage', parent: 'cabin', mass: 1100, com: [0, 1.4, 7.0], size: [1.8, 2.2, 7.5], joint: [0, 1.0, 3.5], strength: 1.2e6,
      contacts: [[0, 0.3, 6.0], [0, 1.3, 11.0], [0, 2.0, 11.0]], dragArea: [9, 7, 0.2] },
    { id: 'engineL', name: 'Left engine', kind: 'engine', parent: 'wingIn_L', mass: 750, com: [-4.8, 2.35, -2.0], size: [1.4, 1.4, 4.5], joint: [-4.8, 2.9, 0.0], strength: 6e5,
      contacts: [[-4.8, 1.6, -2.6], [-4.8, 1.7, 0.6]], dragArea: [2, 2, 0.4] },
    { id: 'engineR', name: 'Right engine', kind: 'engine', parent: 'wingIn_R', mass: 750, com: [4.8, 2.35, -2.0], size: [1.4, 1.4, 4.5], joint: [4.8, 2.9, 0.0], strength: 6e5,
      contacts: [[4.8, 1.6, -2.6], [4.8, 1.7, 0.6]], dragArea: [2, 2, 0.4] },
    { id: 'propL', name: 'Left propeller', kind: 'prop', parent: 'engineL', mass: 190, com: [-4.8, 2.35, -4.45], size: [4.0, 0.3, 0.3], joint: [-4.8, 2.35, -4.2], strength: 1.2e5,
      contacts: [[-4.8, 0.4, -4.45]] },
    { id: 'propR', name: 'Right propeller', kind: 'prop', parent: 'engineR', mass: 190, com: [4.8, 2.35, -4.45], size: [4.0, 0.3, 0.3], joint: [4.8, 2.35, -4.2], strength: 1.2e5,
      contacts: [[4.8, 0.4, -4.45]] },
    { id: 'wingIn', name: 'Inner wing', kind: 'wing', parent: 'cabin', mirror: true, mass: 1100, com: [4.0, 2.95, 0.3], size: [6.8, 0.5, 3.8], joint: [1.2, 2.9, 0.2], strength: 4.4e6,
      contacts: [[4.5, 2.9, -1.6], [6.5, 2.9, 1.6]], flutter: 145 },
    { id: 'wingOut', name: 'Outer wing', kind: 'wing', parent: 'wingIn', mirror: true, mass: 520, com: [10.5, 3.1, 0.3], size: [6.4, 0.4, 3.0], joint: [7.8, 3.0, 0.2], strength: 1.0e6,
      contacts: [[14.2, 3.25, -1.0], [14.2, 3.25, 1.4], [11, 3.1, -1.4]], flutter: 145 },
    { id: 'wingFloat', name: 'Wingtip float', kind: 'float', parent: 'wingOut', mirror: true, mass: 80, com: [11.6, 1.7, 0.2], size: [0.7, 1.0, 2.8], joint: [11.6, 2.9, 0.2], strength: 6e4,
      contacts: [[11.6, 1.05, -1.2], [11.6, 1.05, 1.2]], dragArea: [0.5, 0.6, 0.15] },
    { id: 'aileron', name: 'Aileron', kind: 'control', parent: 'wingOut', mirror: true, mass: 40, com: [11, 3.1, 1.6], size: [5.0, 0.1, 0.8], joint: [11, 3.1, 1.2], strength: 3e4, flutter: 140 },
    { id: 'flap', name: 'Flap', kind: 'control', parent: 'wingIn', mirror: true, mass: 70, com: [4.4, 2.95, 1.8], size: [6.5, 0.1, 1.0], joint: [4.4, 2.95, 1.4], strength: 4e4, flutter: 140 },
    { id: 'stab', name: 'Stabilizer', kind: 'tail', parent: 'fin', mirror: true, mass: 120, com: [2.5, 5.2, 10.4], size: [5.0, 0.25, 2.2], joint: [0.3, 5.2, 10.2], strength: 1.4e5,
      contacts: [[5.2, 5.2, 10.3]], flutter: 150 },
    { id: 'elevator', name: 'Elevator', kind: 'control', parent: 'stab', mirror: true, mass: 40, com: [2.5, 5.2, 11.5], size: [4.8, 0.1, 0.9], joint: [2.5, 5.2, 11.1], strength: 3e4, flutter: 145 },
    { id: 'fin', name: 'Fin', kind: 'tail', parent: 'tailcone', mass: 160, com: [0, 3.6, 10.0], size: [0.3, 3.8, 3.2], joint: [0, 1.8, 9.0], strength: 1.5e5, contacts: [[0, 5.4, 11.0]], flutter: 150 },
    { id: 'rudder', name: 'Rudder', kind: 'control', parent: 'fin', mass: 45, com: [0, 3.6, 11.5], size: [0.1, 3.4, 1.0], joint: [0, 3.6, 11.0], strength: 2.5e4, flutter: 145 },
    { id: 'noseGear', name: 'Nose gear', kind: 'gear', parent: 'nose', mass: 90, com: [0, -0.9, -6.6], size: [0.4, 1.4, 0.5], joint: [0, -0.4, -6.6], strength: 1.6e5, dragArea: [0.2, 0.1, 0.3] },
    { id: 'mainGear', name: 'Main gear', kind: 'gear', parent: 'cabin', mirror: true, mass: 210, com: [2.1, -1.0, 0.6], size: [0.6, 1.6, 0.8], joint: [1.3, -0.2, 0.6], strength: 5e5, dragArea: [0.3, 0.2, 0.5] }
  ],
  wings: [
    { id: 'wing', root: [1.2, 2.9, 0], span: 13.1, rootChord: 3.9, tipChord: 3.0, sweep: 0, dihedral: 1 * D, incidence: 2.5 * D, twist: -2 * D,
      airfoil: NACA23015, sections: 7, mirror: true, oswald: 0.8, color: 'wing',
      controls: [
        { kind: 'flap', from: 0.0, to: 0.55, chord: 0.3, up: 0, down: 40 * D, part: 'flap' },
        { kind: 'aileron', from: 0.6, to: 0.97, chord: 0.26, up: 22 * D, down: 16 * D, part: 'aileron' }
      ],
      parts: [{ to: 0.5, part: 'wingIn' }, { to: 1, part: 'wingOut' }] },
    { id: 'hstab', root: [0.3, 5.2, 10.3], span: 5.2, rootChord: 2.5, tipChord: 1.6, sweep: 4 * D, dihedral: 0, incidence: -2 * D, twist: 0,
      airfoil: NACA0012, sections: 3, mirror: true, isTail: true, oswald: 0.75, color: 'tail',
      controls: [{ kind: 'elevator', from: 0, to: 1, chord: 0.38, up: 25 * D, down: 18 * D, part: 'elevator' }],
      parts: [{ to: 1, part: 'stab' }] },
    { id: 'vstab', root: [0, 1.8, 9.0], span: 3.6, rootChord: 3.6, tipChord: 2.4, sweep: 20 * D, dihedral: 0, incidence: 0, twist: 0,
      airfoil: NACA0012, sections: 3, mirror: false, vertical: true, isTail: true, oswald: 0.7, color: 'tail',
      controls: [{ kind: 'rudder', from: 0, to: 1, chord: 0.35, up: 25 * D, down: 25 * D, part: 'rudder' }],
      parts: [{ to: 1, part: 'fin' }] }
  ],
  engines: [
    { id: 'eng1', part: 'engineL', type: 'turboprop', pos: [-4.8, 2.35, -4.45], axis: [0, -0.02, -1], power: 1775000, spool: 2.5, sfc: 8.6e-8,
      prop: { diameter: 3.97, blades: 4, chord: 0.32, pitch: 12 * D, pitchMax: 55 * D, feather: 86 * D, governed: true, rpmMax: 1200, inertia: 120, spin: 1, gear: 1, airfoil: PROP } },
    { id: 'eng2', part: 'engineR', type: 'turboprop', pos: [4.8, 2.35, -4.45], axis: [0, -0.02, -1], power: 1775000, spool: 2.5, sfc: 8.6e-8,
      prop: { diameter: 3.97, blades: 4, chord: 0.32, pitch: 12 * D, pitchMax: 55 * D, feather: 86 * D, governed: true, rpmMax: 1200, inertia: 120, spin: 1, gear: 1, airfoil: PROP } }
  ],
  gear: [
    { id: 'nose', part: 'noseGear', attach: [0, -0.4, -6.6], length: 1.25, travel: 0.3, radius: 0.38, k: 4.2e5, c: 4.5e4, steer: 30 * D, brake: false, side: 0, tyrePsi: 80, loadLimit: 2.0e5, retract: true },
    { id: 'mainL', part: 'mainGear_L', attach: [-2.3, -0.2, 0.6], length: 1.55, travel: 0.35, radius: 0.5, k: 1.1e6, c: 1.1e5, steer: 0, brake: true, side: -1, tyrePsi: 90, loadLimit: 6e5, retract: true },
    { id: 'mainR', part: 'mainGear_R', attach: [2.3, -0.2, 0.6], length: 1.55, travel: 0.35, radius: 0.5, k: 1.1e6, c: 1.1e5, steer: 0, brake: true, side: 1, tyrePsi: 90, loadLimit: 6e5, retract: true }
  ],
  gearRetractTime: 10,
  floats: [
    { part: 'cabin', from: [0, -1.25, -6.0], to: [0, -1.25, 3.0], width: 2.2, volume: 32 },
    { part: 'nose', from: [0, -0.9, -8.6], to: [0, -1.2, -6.0], width: 1.6, volume: 4 },
    { part: 'tailcone', from: [0, -0.6, 3.0], to: [0, 0.4, 7.0], width: 1.4, volume: 6 },
    { part: 'wingFloat_L', from: [-11.6, 1.1, -1.2], to: [-11.6, 1.1, 1.4], width: 0.65, volume: 1.4 },
    { part: 'wingFloat_R', from: [11.6, 1.1, -1.2], to: [11.6, 1.1, 1.4], width: 0.65, volume: 1.4 }
  ],
  scooper: { capacity: 6100 },
  tanks: [
    { id: 'left', part: 'wingIn_L', pos: [-4.0, 2.95, 0.3], capacity: 2300 },
    { id: 'right', part: 'wingIn_R', pos: [4.0, 2.95, 0.3], capacity: 2300 }
  ],
  stations: [
    { id: 'crew', name: 'Crew', pos: [0, 0.8, -6.6], max: 300, default: 170 },
    { id: 'water', name: 'Water tanks', pos: [0, -0.2, -0.3], max: 6100, default: 0 },
    { id: 'foam', name: 'Foam concentrate', pos: [0, 0.2, 1.0], max: 600, default: 300 }
  ],
  fuelDensity: 0.8,
  limits: { vne: 250, vno: 220, vfe: 140, vle: 160, gPos: 3.25, gNeg: -1 },
  speeds: { vs0: 66, vs1: 76, vr: 80, vx: 95, vy: 110, vref: 85, cruise: 180, bestGlide: 120 },
  flapDetents: [0, 0.25, 0.5, 1],
  flapRate: 0.08,
  eye: [-0.55, 1.95, -7.0],
  cockpit: 'glass',
  autopilot: true,
  sound: { engine: 'turboprop', pitch: 0.85 },
  checklist: [
    { title: 'Before water landing', items: ['Gear — UP (check twice!)', 'Flaps — 25 %', 'Approach 85 kt', 'Touch down on the step, nose slightly up'] },
    { title: 'Scooping', items: ['Flaps — 25 %, wheels UP', 'Touch down, keep 65–75 kt on the step', 'SCOOP — open (press WATER), power as needed', 'Tanks full (~12 s) — close, full power, lift off'] },
    { title: 'Water drop', items: ['Run in at 100–120 kt, 30–60 m above the fire', 'Into wind if possible', 'DROP (press WATER)', 'Expect a pitch-up as the weight leaves'] },
    { title: 'Runway landing', items: ['Gear — DOWN, three green', 'Flaps — FULL', 'Approach 90 kt'] }
  ],
  liveryBase: { body: '#f2d21a', wing: '#f2d21a', tail: '#c8231e', stripe: '#c8231e', engine: '#f2d21a' }
};
