// "Albatros 20": high-performance two-seat sailplane, ~45:1.
import type { AircraftDef } from '../physics/types';
import { GLIDER, NACA0012 } from './airfoils';

const D = Math.PI / 180;

export const GLIDER_DEF: AircraftDef = {
  id: 'glider',
  name: 'Albatros 20',
  category: 'Glider',
  description: 'Long-span sailplane. No engine; find thermals and ridge lift. Glide ratio about 45:1.',
  maxMass: 750,
  visual: {
    stations: [[-3.25, 0.03, 0.04, -0.1], [-3.0, 0.2, 0.22, -0.06], [-2.4, 0.31, 0.37, 0.0], [-1.5, 0.33, 0.43, 0.05], [-0.6, 0.32, 0.42, 0.08], [0.3, 0.27, 0.36, 0.1],
      [0.9, 0.2, 0.28, 0.12], [2.5, 0.12, 0.18, 0.18], [4.5, 0.09, 0.13, 0.25], [5.6, 0.07, 0.11, 0.3], [6.0, 0.03, 0.05, 0.32]],
    parts: [{ to: 0.9, part: 'cabin' }, { to: 99, part: 'tailcone' }],
    windshield: [-2.85, -0.9, 0.25],
    stripe: [-0.05, 0.05]
  },
  wingArea: 17,
  span: 20,
  mac: 0.88,
  parts: [
    { id: 'cabin', name: 'Cockpit', kind: 'fuselage', parent: null, mass: 150, com: [0, 0.0, -0.6], size: [0.65, 0.8, 3.2], joint: [0, 0, 0], strength: 1e9,
      contacts: [[0, -0.42, -2.2], [0, -0.42, -0.6], [0, 0.6, -1.0], [0, -0.2, -3.2]], dragArea: [1.6, 2.4, 0.042] },
    { id: 'tailcone', name: 'Tail boom', kind: 'fuselage', parent: 'cabin', mass: 40, com: [0, 0.2, 3.0], size: [0.3, 0.4, 5.0], joint: [0, 0.1, 0.9], strength: 2.5e4,
      contacts: [[0, -0.05, 5.4], [0, 0.05, 2.0]], dragArea: [1.0, 0.6, 0.0] },
    { id: 'wingIn', name: 'Inner wing', kind: 'wing', parent: 'cabin', mirror: true, mass: 95, com: [3.0, 0.45, 0.1], size: [5.6, 0.15, 1.1], joint: [0.35, 0.4, 0.1], strength: 6.2e4, flutter: 85,
      contacts: [[3, 0.45, -0.3]] },
    { id: 'wingOut', name: 'Outer wing', kind: 'wing', parent: 'wingIn', mirror: true, mass: 45, com: [7.6, 0.75, 0.15], size: [4.4, 0.1, 0.7], joint: [5.8, 0.6, 0.1], strength: 1.9e4, flutter: 85,
      contacts: [[9.9, 0.9, 0], [8, 0.8, -0.2]] },
    { id: 'aileron', name: 'Aileron', kind: 'control', parent: 'wingOut', mirror: true, mass: 4, com: [7.6, 0.75, 0.4], size: [4, 0.04, 0.15], joint: [7.6, 0.75, 0.35], strength: 3000, flutter: 80 },
    { id: 'stab', name: 'Stabilizer', kind: 'tail', parent: 'fin', mirror: true, mass: 5, com: [0.8, 1.55, 5.6], size: [1.5, 0.06, 0.6], joint: [0, 1.55, 5.55], strength: 2500, flutter: 90 },
    { id: 'elevator', name: 'Elevator', kind: 'control', parent: 'stab', mirror: true, mass: 2, com: [0.8, 1.55, 5.85], size: [1.4, 0.04, 0.2], joint: [0.8, 1.55, 5.8], strength: 1500, flutter: 85 },
    { id: 'fin', name: 'Fin', kind: 'tail', parent: 'tailcone', mass: 9, com: [0, 0.9, 5.5], size: [0.08, 1.3, 1.0], joint: [0, 0.3, 5.2], strength: 4000, flutter: 90, contacts: [[0, 1.6, 5.8]] },
    { id: 'rudder', name: 'Rudder', kind: 'control', parent: 'fin', mass: 3, com: [0, 0.9, 5.95], size: [0.04, 1.2, 0.3], joint: [0, 0.9, 5.8], strength: 1500, flutter: 85 },
    { id: 'mainGear', name: 'Main wheel', kind: 'gear', parent: 'cabin', mass: 8, com: [0, -0.45, -0.1], size: [0.2, 0.3, 0.4], joint: [0, -0.3, -0.1], strength: 1.2e4, dragArea: [0.02, 0.01, 0.006] }
  ],
  wings: [
    { id: 'wing', root: [0.35, 0.4, 0], span: 9.65, rootChord: 1.05, tipChord: 0.7, sweep: 0, dihedral: 3 * D, incidence: 1 * D, twist: -1.5 * D,
      airfoil: GLIDER, sections: 7, mirror: true, oswald: 0.92, color: 'wing',
      controls: [
        { kind: 'flap', from: 0, to: 0.55, chord: 0.18, up: 0, down: 15 * D },
        { kind: 'spoiler', from: 0.2, to: 0.4, chord: 0.1, up: 0, down: 0 },
        { kind: 'aileron', from: 0.58, to: 0.98, chord: 0.22, up: 22 * D, down: 14 * D, part: 'aileron' }
      ],
      parts: [{ to: 0.55, part: 'wingIn' }, { to: 1, part: 'wingOut' }] },
    { id: 'hstab', root: [0.05, 1.55, 5.55], span: 1.45, rootChord: 0.75, tipChord: 0.5, sweep: 2 * D, dihedral: 0, incidence: -1.5 * D, twist: 0,
      airfoil: NACA0012, sections: 2, mirror: true, isTail: true, oswald: 0.8, color: 'tail',
      controls: [{ kind: 'elevator', from: 0, to: 1, chord: 0.35, up: 25 * D, down: 20 * D, part: 'elevator' }],
      parts: [{ to: 1, part: 'stab' }] },
    { id: 'vstab', root: [0, 0.3, 5.2], span: 1.25, rootChord: 1.1, tipChord: 0.65, sweep: 18 * D, dihedral: 0, incidence: 0, twist: 0,
      airfoil: NACA0012, sections: 2, mirror: false, vertical: true, isTail: true, color: 'tail',
      controls: [{ kind: 'rudder', from: 0, to: 1, chord: 0.38, up: 28 * D, down: 28 * D, part: 'rudder' }],
      parts: [{ to: 1, part: 'fin' }] }
  ],
  engines: [],
  gear: [
    { id: 'main', part: 'mainGear', attach: [0, -0.3, -0.05], length: 0.2, travel: 0.08, radius: 0.19, k: 50000, c: 3000, steer: 0, brake: true, side: 0, tyrePsi: 45, loadLimit: 22000 },
    { id: 'skidL', part: 'wingOut_L', attach: [-9.4, 0.85, 0.05], length: 0.05, travel: 0.04, radius: 0.04, k: 8000, c: 300, steer: 0, brake: false, side: -1, tyrePsi: 30, loadLimit: 5000 },
    { id: 'skidR', part: 'wingOut_R', attach: [9.4, 0.85, 0.05], length: 0.05, travel: 0.04, radius: 0.04, k: 8000, c: 300, steer: 0, brake: false, side: 1, tyrePsi: 30, loadLimit: 5000 },
    { id: 'tail', part: 'tailcone', attach: [0, 0.05, 5.3], length: 0.1, travel: 0.05, radius: 0.07, k: 15000, c: 900, steer: 0, brake: false, side: 0, tyrePsi: 30, loadLimit: 8000 }
  ],
  tanks: [
    { id: 'ballastL', part: 'wingIn_L', pos: [-2.5, 0.45, 0.1], capacity: 0 },
    { id: 'ballastR', part: 'wingIn_R', pos: [2.5, 0.45, 0.1], capacity: 0 }
  ],
  stations: [
    { id: 'front', name: 'Front seat', pos: [0, -0.05, -1.65], max: 110, default: 85 },
    { id: 'rear', name: 'Rear seat', pos: [0, 0.05, -0.65], max: 110, default: 0 },
    { id: 'ballast', name: 'Water ballast', pos: [0, 0.42, 0.05], max: 180, default: 0 }
  ],
  fuelDensity: 1,
  limits: { vne: 151, vno: 108, vfe: 97, vle: 999, gPos: 5.3, gNeg: -2.65 },
  speeds: { vs0: 37, vs1: 40, vr: 45, vx: 50, vy: 50, vref: 55, cruise: 60, bestGlide: 55 },
  flapDetents: [0, 0.5, 1],
  flapRate: 0.3,
  eye: [0, 0.38, -1.7],
  cockpit: 'analog',
  autopilot: false,
  sound: { engine: 'none', pitch: 1 },
  checklist: [
    { title: 'Before launch', items: ['Ballast — as required', 'Controls — free', 'Airbrakes — CLOSED & LOCKED', 'Canopy — LOCKED', 'Trim — set'] },
    { title: 'Thermalling', items: ['Bank 30–45°', 'Speed 48–52 kt', 'Centre on strongest lift'] },
    { title: 'Landing', items: ['Ballast — dump', 'Approach 55 kt + half wind', 'Airbrakes — control glide path', 'Hold off, land on main + tail wheel'] }
  ],
  liveryBase: { body: '#fbfbfb', wing: '#fbfbfb', tail: '#fbfbfb', stripe: '#d4292f', engine: '#fbfbfb' }
};
