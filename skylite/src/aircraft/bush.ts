// "Wapiti" utility bush plane: high-lift STOL wing, 450 hp radial-class engine, big
// tundra tyres. Three versions: wheels, amphibious floats (retractable wheels in the
// floats), and skis for snow and ice.
import type { AircraftDef, GearDef } from '../physics/types';
import { NACA0012, PROP, STOL } from './airfoils';

const D = Math.PI / 180;

const BASE: AircraftDef = {
  id: 'bush',
  name: 'Wapiti',
  category: 'Bush plane (wheels)',
  description: 'Rugged STOL utility plane. Lands on gravel, grass and short strips. 450 hp, takes off in about 200 m.',
  maxMass: 2310,
  visual: {
    stations: [[-2.9, 0.42, 0.42, 0.1], [-2.6, 0.6, 0.6, 0.12], [-2.1, 0.64, 0.66, 0.16], [-1.4, 0.64, 0.76, 0.3], [-0.5, 0.64, 0.82, 0.42], [0.6, 0.62, 0.8, 0.42],
      [1.6, 0.52, 0.66, 0.42], [3.0, 0.34, 0.45, 0.45], [4.6, 0.18, 0.28, 0.5], [5.7, 0.06, 0.1, 0.56]],
    parts: [{ to: -2.1, part: 'engine' }, { to: 1.6, part: 'cabin' }, { to: 99, part: 'tailcone' }],
    windshield: [-1.4, -0.6, 0.3],
    sideWindows: [-0.6, 1.4, 0.1, 0.8],
    stripe: [-0.2, -0.02],
    spinner: 0.4
  },
  wingArea: 22.7,
  span: 14.6,
  mac: 1.6,
  parts: [
    { id: 'cabin', name: 'Cabin', kind: 'fuselage', parent: null, mass: 560, com: [0, 0.3, -0.2], size: [1.3, 1.6, 3.2], joint: [0, 0, 0], strength: 1e9,
      contacts: [[0, -0.4, -1.4], [0, -0.4, 0.6], [0.6, -0.2, -0.4], [-0.6, -0.2, -0.4], [0, 1.4, 0.3], [0.62, 0.8, -1.0], [-0.62, 0.8, -1.0]], dragArea: [4.6, 6.2, 0.3] },
    { id: 'engine', name: 'Engine', kind: 'engine', parent: 'cabin', mass: 330, com: [0, 0.12, -2.45], size: [1.2, 1.2, 1.0], joint: [0, 0.1, -2.1], strength: 1.8e5,
      contacts: [[0, -0.48, -2.6], [0.6, 0.1, -2.6], [-0.6, 0.1, -2.6], [0, 0.7, -2.7]], dragArea: [0.8, 0.8, 0.14] },
    { id: 'prop', name: 'Propeller', kind: 'prop', parent: 'engine', mass: 35, com: [0, 0.12, -3.15], size: [2.6, 0.25, 0.2], joint: [0, 0.12, -3.0], strength: 4e4,
      contacts: [[0, 0.12, -3.35], [0, -1.15, -3.15]] },
    { id: 'tailcone', name: 'Rear fuselage', kind: 'fuselage', parent: 'cabin', mass: 95, com: [0, 0.45, 3.4], size: [0.9, 1.0, 4.0], joint: [0, 0.3, 1.6], strength: 1.6e5,
      contacts: [[0, 0.1, 3.0], [0, 0.4, 5.6], [0, 0.6, 5.6]], dragArea: [2.0, 1.6, 0.04] },
    { id: 'wingIn', name: 'Inner wing', kind: 'wing', parent: 'cabin', mirror: true, mass: 95, com: [2.3, 1.35, 0.15], size: [3.6, 0.25, 1.6], joint: [0.65, 1.3, 0.1], strength: 1.6e5,
      contacts: [[2.4, 1.3, -0.6], [3.9, 1.3, 0.9]], flutter: 105 },
    { id: 'wingOut', name: 'Outer wing', kind: 'wing', parent: 'wingIn', mirror: true, mass: 55, com: [5.6, 1.4, 0.15], size: [3.3, 0.2, 1.6], joint: [4.0, 1.35, 0.1], strength: 4.2e4,
      contacts: [[7.25, 1.45, -0.55], [7.25, 1.45, 0.9], [5.6, 1.4, -0.6]], flutter: 105 },
    { id: 'aileron', name: 'Aileron', kind: 'control', parent: 'wingOut', mirror: true, mass: 7, com: [5.7, 1.4, 0.85], size: [3, 0.06, 0.45], joint: [5.7, 1.4, 0.6], strength: 7000, flutter: 98 },
    { id: 'flap', name: 'Flap', kind: 'control', parent: 'wingIn', mirror: true, mass: 9, com: [2.4, 1.3, 0.85], size: [3.4, 0.06, 0.5], joint: [2.4, 1.3, 0.6], strength: 9000, flutter: 100 },
    { id: 'stab', name: 'Stabilizer', kind: 'tail', parent: 'tailcone', mirror: true, mass: 16, com: [1.2, 0.55, 5.1], size: [2.3, 0.12, 1.3], joint: [0.2, 0.55, 5.0], strength: 1.2e4,
      contacts: [[2.5, 0.55, 5.0]], flutter: 110 },
    { id: 'elevator', name: 'Elevator', kind: 'control', parent: 'stab', mirror: true, mass: 7, com: [1.2, 0.55, 5.7], size: [2.2, 0.05, 0.55], joint: [1.2, 0.55, 5.5], strength: 5000, flutter: 105 },
    { id: 'fin', name: 'Fin', kind: 'tail', parent: 'tailcone', mass: 14, com: [0, 1.3, 5.3], size: [0.12, 1.7, 1.4], joint: [0, 0.6, 4.8], strength: 1e4, contacts: [[0, 2.2, 5.8]], flutter: 110 },
    { id: 'rudder', name: 'Rudder', kind: 'control', parent: 'fin', mass: 6, com: [0, 1.3, 5.95], size: [0.05, 1.6, 0.5], joint: [0, 1.3, 5.75], strength: 4500, flutter: 105 },
    { id: 'mainGear', name: 'Main gear', kind: 'gear', parent: 'cabin', mirror: true, mass: 30, com: [1.1, -0.8, -1.1], size: [0.4, 0.9, 0.4], joint: [0.5, -0.35, -1.1], strength: 5.5e4, dragArea: [0.08, 0.04, 0.09] },
    { id: 'tailGear', name: 'Tail wheel', kind: 'gear', parent: 'tailcone', mass: 6, com: [0, 0.1, 5.4], size: [0.15, 0.3, 0.3], joint: [0, 0.2, 5.3], strength: 1.2e4 }
  ],
  wings: [
    { id: 'wing', root: [0.65, 1.3, 0], span: 6.65, rootChord: 1.6, tipChord: 1.5, sweep: 0, dihedral: 1.5 * D, incidence: 2 * D, twist: -2 * D,
      airfoil: STOL, sections: 6, mirror: true, oswald: 0.78, color: 'wing',
      controls: [
        { kind: 'flap', from: 0, to: 0.55, chord: 0.32, up: 0, down: 40 * D, part: 'flap' },
        { kind: 'aileron', from: 0.58, to: 0.98, chord: 0.28, up: 22 * D, down: 16 * D, part: 'aileron' }
      ],
      parts: [{ to: 0.5, part: 'wingIn' }, { to: 1, part: 'wingOut' }] },
    { id: 'hstab', root: [0.2, 0.55, 5.05], span: 2.45, rootChord: 1.35, tipChord: 1.0, sweep: 3 * D, dihedral: 0, incidence: -2.5 * D, twist: 0,
      airfoil: NACA0012, sections: 3, mirror: true, isTail: true, oswald: 0.75, color: 'tail',
      controls: [{ kind: 'elevator', from: 0, to: 1, chord: 0.42, up: 28 * D, down: 22 * D, part: 'elevator' }],
      parts: [{ to: 1, part: 'stab' }] },
    { id: 'vstab', root: [0, 0.6, 4.8], span: 1.75, rootChord: 1.6, tipChord: 0.9, sweep: 28 * D, dihedral: 0, incidence: 0, twist: 0,
      airfoil: NACA0012, sections: 3, mirror: false, vertical: true, isTail: true, oswald: 0.7, color: 'tail',
      controls: [{ kind: 'rudder', from: 0, to: 1, chord: 0.38, up: 25 * D, down: 25 * D, part: 'rudder' }],
      parts: [{ to: 1, part: 'fin' }] }
  ],
  engines: [{
    id: 'eng1', part: 'engine', type: 'piston', pos: [0, 0.12, -3.15], axis: [0.03, -0.03, -1], power: 336000, rpmRated: 2300, spool: 0.6, sfc: 8.0e-8,
    prop: { diameter: 2.6, blades: 3, chord: 0.2, pitch: 14 * D, pitchMax: 36 * D, governed: true, rpmMax: 2300, inertia: 7, spin: 1, airfoil: PROP }
  }],
  gear: [
    { id: 'mainL', part: 'mainGear_L', attach: [-1.2, -0.35, -1.1], length: 0.85, travel: 0.25, radius: 0.42, k: 90000, c: 9000, steer: 0, brake: true, side: -1, tyrePsi: 18, loadLimit: 70000 },
    { id: 'mainR', part: 'mainGear_R', attach: [1.2, -0.35, -1.1], length: 0.85, travel: 0.25, radius: 0.42, k: 90000, c: 9000, steer: 0, brake: true, side: 1, tyrePsi: 18, loadLimit: 70000 },
    { id: 'tail', part: 'tailGear', attach: [0, 0.2, 5.45], length: 0.3, travel: 0.1, radius: 0.15, k: 30000, c: 2200, steer: 25 * D, brake: false, side: 0, tyrePsi: 30, loadLimit: 15000 }
  ],
  tanks: [
    { id: 'front', part: 'cabin', pos: [0, -0.2, -0.9], capacity: 130 },
    { id: 'wingL', part: 'wingIn_L', pos: [-2.0, 1.35, 0.15], capacity: 60 },
    { id: 'wingR', part: 'wingIn_R', pos: [2.0, 1.35, 0.15], capacity: 60 }
  ],
  stations: [
    { id: 'pilot', name: 'Pilot', pos: [-0.3, 0.3, -0.75], max: 120, default: 85 },
    { id: 'pax', name: 'Passengers', pos: [0, 0.3, 0.4], max: 400, default: 80 },
    { id: 'cargo', name: 'Cargo', pos: [0, 0.1, 1.4], max: 350, default: 60 }
  ],
  fuelDensity: 0.72,
  limits: { vne: 157, vno: 128, vfe: 90, vle: 999, gPos: 3.8, gNeg: -1.5 },
  speeds: { vs0: 46, vs1: 52, vr: 50, vx: 58, vy: 70, vref: 60, cruise: 115, bestGlide: 70 },
  flapDetents: [0, 0.25, 0.5, 1],
  flapRate: 0.2,
  eye: [-0.32, 1.05, -0.8],
  cockpit: 'analog',
  autopilot: true,
  sound: { engine: 'piston', pitch: 0.8 },
  checklist: [
    { title: 'Before takeoff', items: ['Fuel selector — FRONT', 'Flaps — TAKEOFF (25 %)', 'Trim — nose up 2 units', 'Prop — HIGH rpm', 'Controls — free'] },
    { title: 'Short-field takeoff', items: ['Brakes — hold, full power', 'Stick back to lift the tail early', 'Lift off at 45 kt', 'Climb at Vx 55 kt over obstacles'] },
    { title: 'Short-field landing', items: ['Flaps — FULL', 'Approach 55 kt, power to control descent', 'Touch down at minimum speed', 'Brakes — firm, stick fully back'] }
  ],
  liveryBase: { body: '#f0c419', wing: '#f0c419', tail: '#f0c419', stripe: '#1f2a36', engine: '#1f2a36' }
};

export const BUSH: AircraftDef = BASE;

const floatGear = (side: -1 | 1, z: number, part: string, nose: boolean): GearDef => ({
  id: `${nose ? 'nose' : 'main'}${side < 0 ? 'L' : 'R'}`, part, attach: [side * 1.35, -1.55, z], length: 0.55, travel: 0.15, radius: 0.2, k: 70000, c: 6000,
  steer: nose ? 20 * D : 0, brake: !nose, side: nose ? 0 : side, tyrePsi: 45, loadLimit: 50000, retract: true
});

/** Amphibious floats: two pontoons with retractable wheels; drag and weight increase. */
export const BUSH_FLOATS: AircraftDef = {
  ...BASE,
  id: 'bushFloats',
  name: 'Wapiti Amphibian',
  category: 'Bush plane (floats)',
  description: 'The Wapiti on amphibious floats. Land on lakes and the sea, or lower the wheels for runways.',
  maxMass: 2500,
  parts: [
    ...BASE.parts.filter((p) => p.id !== 'mainGear' && p.id !== 'tailGear'),
    { id: 'float', name: 'Float', kind: 'float', parent: 'cabin', mirror: true, mass: 130, com: [1.35, -1.6, 0.0], size: [0.75, 0.75, 7.4], joint: [0.5, -0.4, -0.5], strength: 9e4,
      contacts: [[1.35, -1.95, -3.2], [1.35, -1.95, 2.8], [1.35, -1.3, -3.6]], dragArea: [0.9, 1.2, 0.16] }
  ],
  floats: [
    { part: 'float_L', from: [-1.35, -1.95, -3.4], to: [-1.35, -1.95, 3.3], width: 0.72, volume: 2.5 },
    { part: 'float_R', from: [1.35, -1.95, -3.4], to: [1.35, -1.95, 3.3], width: 0.72, volume: 2.5 }
  ],
  gear: [floatGear(-1, -2.9, 'float_L', true), floatGear(1, -2.9, 'float_R', true), floatGear(-1, 0.25, 'float_L', false), floatGear(1, 0.25, 'float_R', false)]
    .map((g) => ({ ...g, attach: [g.attach[0], -1.6, g.attach[2]] as [number, number, number], length: 0.75 })),
  gearRetractTime: 8,
  speeds: { ...BASE.speeds, vs0: 48, vs1: 54, vr: 52, cruise: 100 },
  checklist: [
    ...BASE.checklist,
    { title: 'Water operations', items: ['Wheels — UP for water, DOWN for runways (check!)', 'Takeoff: stick back until on the step, then relax', 'Glassy water: set attitude, 150 fpm descent, wait'] }
  ],
  liveryBase: { body: '#ffffff', wing: '#ffffff', tail: '#d23a2a', stripe: '#d23a2a', engine: '#2b2b2b' }
};

/** Skis: low friction on snow and ice, poor braking on hard surfaces. */
export const BUSH_SKIS: AircraftDef = {
  ...BASE,
  id: 'bushSkis',
  name: 'Wapiti Ski',
  category: 'Bush plane (skis)',
  description: 'The Wapiti on wheel-skis for glaciers, frozen lakes and snow strips. No brakes on snow — plan the stop.',
  gear: BASE.gear.map((g) => ({ ...g, ski: true, radius: g.side === 0 ? 0.12 : 0.22, length: g.length + (g.side === 0 ? 0.05 : 0.18), brake: false })),
  liveryBase: { body: '#c8202a', wing: '#c8202a', tail: '#c8202a', stripe: '#ffffff', engine: '#222222' }
};
