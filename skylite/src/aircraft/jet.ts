// "Falchion F2": single-engine supersonic jet. Cropped-delta wing, all-moving tail,
// afterburning turbofan, Mach 2. +9/-3 g. Fly-by-wire-like stability augmentation is
// provided by the assist level, not by the airframe.
import type { AircraftDef } from '../physics/types';
import { THIN } from './airfoils';

const D = Math.PI / 180;

export const JET: AircraftDef = {
  id: 'jet',
  name: 'Falchion F2',
  category: 'Supersonic jet',
  description: 'Single-engine fighter-class jet. Afterburner (full throttle), Mach 2, 9 g. Fast, short-legged, demanding to land.',
  maxMass: 19000,
  visual: {
    nozzleRadius: 0.5,
    stations: [[-8.2, 0.03, 0.03, 0.0], [-7.4, 0.3, 0.32, 0.02], [-6.0, 0.55, 0.6, 0.08], [-4.6, 0.68, 0.78, 0.18], [-3.0, 0.9, 0.85, 0.1], [0.0, 1.1, 0.9, 0.0],
      [3.0, 1.05, 0.85, 0.0], [5.5, 0.8, 0.75, 0.05], [7.3, 0.6, 0.6, 0.05]],
    parts: [{ to: -4.6, part: 'nose' }, { to: 3.0, part: 'cabin' }, { to: 99, part: 'tailcone' }],
    windshield: [-5.6, -3.0, 0.45],
    stripe: [-0.1, 0.05]
  },
  wingArea: 29.2,
  span: 10.6,
  mac: 3.4,
  parts: [
    { id: 'cabin', name: 'Centre fuselage', kind: 'fuselage', parent: null, mass: 3400, com: [0, 0, -0.5], size: [2.2, 1.8, 7.6], joint: [0, 0, 0], strength: 1e10,
      contacts: [[0, -0.9, -3.0], [0, -0.9, 2.5], [1.05, -0.2, 0], [-1.05, -0.2, 0], [0, 1.0, -3.6]], dragArea: [9, 14, 0.55] },
    { id: 'nose', name: 'Nose', kind: 'nose', parent: 'cabin', mass: 500, com: [0, 0.05, -6.2], size: [1.2, 1.3, 3.6], joint: [0, 0, -4.6], strength: 4e5,
      contacts: [[0, -0.55, -6.0], [0, 0, -8.2]], dragArea: [1.5, 1.5, 0.02] },
    { id: 'tailcone', name: 'Engine bay', kind: 'fuselage', parent: 'cabin', mass: 1300, com: [0, 0, 5.2], size: [1.8, 1.6, 4.4], joint: [0, 0, 3.0], strength: 1.5e6,
      contacts: [[0, -0.75, 5.8], [0, 0, 7.4], [0, 0.6, 6.5]], dragArea: [4, 4, 0.1] },
    { id: 'engine', name: 'Engine', kind: 'engine', parent: 'tailcone', mass: 1800, com: [0, 0, 4.4], size: [1.2, 1.2, 4.6], joint: [0, 0, 3.0], strength: 1.2e6 },
    { id: 'wingIn', name: 'Inner wing', kind: 'wing', parent: 'cabin', mirror: true, mass: 450, com: [2.0, -0.2, 1.6], size: [2.2, 0.25, 4.7], joint: [1.0, -0.2, 0.4], strength: 2.6e6,
      contacts: [[2.0, -0.2, -0.8], [2.6, -0.2, 3.4]], flutter: 520 },
    { id: 'wingOut', name: 'Outer wing', kind: 'wing', parent: 'wingIn', mirror: true, mass: 220, com: [4.2, -0.15, 3.0], size: [2.0, 0.15, 2.4], joint: [3.1, -0.2, 2.0], strength: 6e5,
      contacts: [[5.25, -0.1, 3.0], [5.25, -0.1, 4.2]], flutter: 520 },
    { id: 'aileron', name: 'Flaperon', kind: 'control', parent: 'wingIn', mirror: true, mass: 40, com: [2.6, -0.2, 3.6], size: [2.4, 0.08, 0.6], joint: [2.6, -0.2, 3.3], strength: 4e4, flutter: 480 },
    { id: 'stab', name: 'Stabilator', kind: 'tail', parent: 'tailcone', mirror: true, mass: 160, com: [2.0, 0, 6.3], size: [2.4, 0.15, 2.0], joint: [0.9, 0, 6.0], strength: 4e5,
      contacts: [[3.4, 0, 7.0]], flutter: 520 },
    { id: 'fin', name: 'Fin', kind: 'tail', parent: 'tailcone', mass: 180, com: [0, 2.1, 6.0], size: [0.15, 2.8, 2.4], joint: [0, 0.9, 5.2], strength: 2e5, contacts: [[0, 3.8, 7.2]], flutter: 520 },
    { id: 'rudder', name: 'Rudder', kind: 'control', parent: 'fin', mass: 25, com: [0, 2.0, 7.2], size: [0.08, 2.4, 0.7], joint: [0, 2.0, 7.0], strength: 2e4, flutter: 480 },
    { id: 'noseGear', name: 'Nose gear', kind: 'gear', parent: 'cabin', mass: 90, com: [0, -1.4, -3.6], size: [0.3, 1.2, 0.5], joint: [0, -0.7, -3.6], strength: 1e5, dragArea: [0.1, 0.05, 0.12] },
    { id: 'mainGear', name: 'Main gear', kind: 'gear', parent: 'cabin', mirror: true, mass: 200, com: [1.3, -1.4, 1.5], size: [0.4, 1.2, 0.6], joint: [1.0, -0.6, 1.5], strength: 3e5, dragArea: [0.15, 0.08, 0.2] }
  ],
  wings: [
    { id: 'wing', root: [1.0, -0.2, 0.5], span: 4.3, rootChord: 5.4, tipChord: 1.3, sweep: 38 * D, dihedral: 0, incidence: 0.5 * D, twist: -1 * D,
      airfoil: THIN, sections: 6, mirror: true, oswald: 0.72, color: 'wing',
      controls: [
        { kind: 'flap', from: 0.0, to: 0.55, chord: 0.22, up: 0, down: 20 * D, part: 'aileron' },
        { kind: 'aileron', from: 0.0, to: 0.55, chord: 0.22, up: 21 * D, down: 21 * D, part: 'aileron' }
      ],
      parts: [{ to: 0.5, part: 'wingIn' }, { to: 1, part: 'wingOut' }] },
    { id: 'hstab', root: [0.9, 0, 6.2], span: 2.6, rootChord: 2.4, tipChord: 0.9, sweep: 40 * D, dihedral: -5 * D, incidence: 0, twist: 0,
      airfoil: THIN, sections: 3, mirror: true, isTail: true, oswald: 0.7, color: 'tail',
      controls: [{ kind: 'elevator', from: 0, to: 1, chord: 0.95, up: 25 * D, down: 20 * D, part: 'stab' }],
      parts: [{ to: 1, part: 'stab' }] },
    { id: 'vstab', root: [0, 0.9, 5.2], span: 2.9, rootChord: 3.6, tipChord: 1.2, sweep: 45 * D, dihedral: 0, incidence: 0, twist: 0,
      airfoil: THIN, sections: 3, mirror: false, vertical: true, isTail: true, oswald: 0.7, color: 'tail',
      controls: [{ kind: 'rudder', from: 0, to: 1, chord: 0.3, up: 30 * D, down: 30 * D, part: 'rudder' }],
      parts: [{ to: 1, part: 'fin' }] }
  ],
  engines: [
    { id: 'eng1', part: 'engine', type: 'jet', pos: [0, 0, 7.3], axis: [0, 0, -1], thrust: 76000, afterburner: 52000, spool: 3, sfc: 2.0e-5 }
  ],
  gear: [
    { id: 'nose', part: 'noseGear', attach: [0, -0.7, -3.6], length: 1.05, travel: 0.25, radius: 0.28, k: 2.2e5, c: 2.0e4, steer: 32 * D, brake: false, side: 0, tyrePsi: 300, loadLimit: 1.2e5, retract: true },
    { id: 'mainL', part: 'mainGear_L', attach: [-1.2, -0.6, 1.5], length: 1.1, travel: 0.3, radius: 0.35, k: 5.5e5, c: 5.0e4, steer: 0, brake: true, side: -1, tyrePsi: 300, loadLimit: 3.6e5, retract: true },
    { id: 'mainR', part: 'mainGear_R', attach: [1.2, -0.6, 1.5], length: 1.1, travel: 0.3, radius: 0.35, k: 5.5e5, c: 5.0e4, steer: 0, brake: true, side: 1, tyrePsi: 300, loadLimit: 3.6e5, retract: true }
  ],
  gearRetractTime: 4,
  tanks: [
    { id: 'fuselage', part: 'cabin', pos: [0, 0.1, 0.6], capacity: 2600 },
    { id: 'wingL', part: 'wingIn_L', pos: [-2.0, -0.2, 1.6], capacity: 300 },
    { id: 'wingR', part: 'wingIn_R', pos: [2.0, -0.2, 1.6], capacity: 300 }
  ],
  stations: [
    { id: 'pilot', name: 'Pilot', pos: [0, 0.4, -4.2], max: 130, default: 95 },
    { id: 'pods', name: 'Wing pods', pos: [0, -0.3, 1.2], max: 2000, default: 0 }
  ],
  fuelDensity: 0.8,
  limits: { vne: 800, vno: 700, vfe: 300, vle: 300, gPos: 9, gNeg: -3, mmo: 2.0 },
  speeds: { vs0: 120, vs1: 130, vr: 155, vx: 250, vy: 350, vref: 160, cruise: 480, bestGlide: 250 },
  flapDetents: [0, 1],
  flapRate: 0.4,
  eye: [0, 0.85, -4.3],
  cockpit: 'glass',
  autopilot: true,
  tailhook: true,
  sound: { engine: 'jet', pitch: 1.35 },
  checklist: [
    { title: 'Takeoff', items: ['Flaps — DOWN (TO)', 'Afterburner — full throttle', 'Rotate 155 kt, 10–12° pitch', 'Gear — UP before 300 kt'] },
    { title: 'Supersonic run', items: ['Altitude above 30,000 ft', 'Full afterburner', 'Watch fuel: about 10 min at full burner', 'Over land at Mach > 1: expect a sonic boom'] },
    { title: 'Landing', items: ['Gear — DOWN below 300 kt', 'Flaps — DOWN', 'On-speed AoA ≈ 11–13°, about 155 kt', 'Aerobrake, then wheel brakes below 100 kt'] }
  ],
  liveryBase: { body: '#7d858d', wing: '#7d858d', tail: '#6b737b', stripe: '#3a3f45', engine: '#5c6167' }
};
