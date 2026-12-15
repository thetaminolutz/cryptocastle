// "Skylite SL-320": 150-seat narrow-body twinjet with a swept supercritical wing,
// slats, double-slotted flaps, spoilers, glass cockpit, autopilot and autoland.
import type { AircraftDef } from '../physics/types';
import { NACA0012, SUPERCRIT } from './airfoils';

const D = Math.PI / 180;

export const AIRLINER: AircraftDef = {
  id: 'airliner',
  name: 'Skylite SL-320',
  category: 'Narrow-body airliner',
  description: '150-seat twinjet. Glass cockpit, autothrottle, autopilot with ILS approach and autoland. Mach 0.78 cruise.',
  maxMass: 78000,
  visual: {
    stations: [[-17.4, 0.12, 0.12, -0.6], [-17.0, 0.9, 0.95, -0.45], [-16.0, 1.55, 1.65, -0.2], [-14.5, 1.9, 1.98, -0.05], [-12.5, 2.0, 2.05, 0], [8.0, 2.0, 2.05, 0],
      [11.5, 1.75, 1.85, 0.3], [15.0, 1.15, 1.25, 0.85], [18.5, 0.55, 0.6, 1.3], [20.2, 0.15, 0.18, 1.5]],
    parts: [{ to: -12.5, part: 'nose' }, { to: 11.5, part: 'cabin' }, { to: 99, part: 'tailcone' }],
    windshield: [-16.4, -15.2, 0.15],
    cabinWindows: { z0: -12.5, z1: 10.5, pitch: 0.53, size: 0.22, s: 0.32 },
    stripe: [-0.32, -0.12],
    nacelles: [
      { part: 'engineL', pos: [-5.75, -2.2, -4.8], length: 4.4, radius: 1.0 },
      { part: 'engineR', pos: [5.75, -2.2, -4.8], length: 4.4, radius: 1.0 }
    ]
  },
  wingArea: 122.6,
  span: 34.1,
  mac: 4.3,
  parts: [
    { id: 'cabin', name: 'Fuselage', kind: 'fuselage', parent: null, mass: 16000, com: [0, 0, -1.5], size: [4, 4.1, 24], joint: [0, 0, 0], strength: 1e10,
      contacts: [[0, -2.0, -10], [0, -2.0, -2], [0, -2.0, 6], [1.9, -0.5, -4], [-1.9, -0.5, -4], [0, 2.0, -2]], dragArea: [80, 95, 0.9] },
    { id: 'nose', name: 'Nose', kind: 'nose', parent: 'cabin', mass: 3000, com: [0, -0.1, -14.8], size: [3.6, 3.8, 4.8], joint: [0, 0, -12.5], strength: 3e6,
      contacts: [[0, -1.7, -15.0], [0, -0.4, -17.3], [0, 1.4, -15.5]], dragArea: [6, 6, 0.25] },
    { id: 'tailcone', name: 'Tail cone', kind: 'fuselage', parent: 'cabin', mass: 4500, com: [0, 0.7, 14.5], size: [2.8, 2.6, 9], joint: [0, 0.2, 11.5], strength: 4e6,
      contacts: [[0, -1.3, 12.5], [0, 0.0, 17.0], [0, 1.4, 20.0]], dragArea: [16, 12, 0.15] },
    { id: 'engineL', name: 'Left engine', kind: 'engine', parent: 'wingIn_L', mass: 2400, com: [-5.75, -2.2, -4.6], size: [2.0, 2.0, 4.4], joint: [-5.75, -1.2, -2.8], strength: 1.2e6,
      contacts: [[-5.75, -3.2, -4.8], [-5.75, -3.15, -1.6], [-6.75, -2.2, -4.8]], dragArea: [3, 3, 0.2] },
    { id: 'engineR', name: 'Right engine', kind: 'engine', parent: 'wingIn_R', mass: 2400, com: [5.75, -2.2, -4.6], size: [2.0, 2.0, 4.4], joint: [5.75, -1.2, -2.8], strength: 1.2e6,
      contacts: [[5.75, -3.2, -4.8], [5.75, -3.15, -1.6], [6.75, -2.2, -4.8]], dragArea: [3, 3, 0.2] },
    { id: 'wingIn', name: 'Inner wing', kind: 'wing', parent: 'cabin', mirror: true, mass: 4200, com: [6.0, -0.9, 0.6], size: [8, 0.8, 5.5], joint: [2.0, -1.2, -1.1], strength: 1.45e7,
      contacts: [[6.5, -0.85, -0.8], [9.0, -0.65, 3.6]], flutter: 230 },
    { id: 'wingOut', name: 'Outer wing', kind: 'wing', parent: 'wingIn', mirror: true, mass: 1500, com: [13.0, -0.25, 4.6], size: [7, 0.4, 3.0], joint: [9.5, -0.55, 2.6], strength: 2.5e6,
      contacts: [[17.0, 0.1, 7.2], [17.0, 0.1, 8.6], [13, -0.3, 5.2]], flutter: 230 },
    { id: 'aileron', name: 'Aileron', kind: 'control', parent: 'wingOut', mirror: true, mass: 90, com: [14.3, -0.15, 7.0], size: [3.6, 0.15, 0.8], joint: [14.3, -0.15, 6.6], strength: 6e4, flutter: 220 },
    { id: 'flap', name: 'Flaps', kind: 'control', parent: 'wingIn', mirror: true, mass: 320, com: [6.5, -0.9, 3.0], size: [8, 0.2, 1.6], joint: [6.5, -0.9, 2.4], strength: 1.2e5, flutter: 210 },
    { id: 'stab', name: 'Stabilizer', kind: 'tail', parent: 'tailcone', mirror: true, mass: 500, com: [3.6, 0.9, 18.2], size: [6.2, 0.3, 3.0], joint: [1.0, 0.8, 16.6], strength: 9e5,
      contacts: [[7.0, 1.0, 20.2]], flutter: 240 },
    { id: 'elevator', name: 'Elevator', kind: 'control', parent: 'stab', mirror: true, mass: 90, com: [3.5, 0.9, 19.6], size: [5.8, 0.15, 0.9], joint: [3.5, 0.9, 19.2], strength: 6e4, flutter: 230 },
    { id: 'fin', name: 'Fin', kind: 'tail', parent: 'tailcone', mass: 600, com: [0, 4.5, 18.0], size: [0.4, 6, 4.2], joint: [0, 1.8, 15.8], strength: 1.5e6, contacts: [[0, 7.9, 21.0]], flutter: 240 },
    { id: 'rudder', name: 'Rudder', kind: 'control', parent: 'fin', mass: 120, com: [0, 4.5, 20.0], size: [0.15, 5.6, 1.2], joint: [0, 4.5, 19.4], strength: 6e4, flutter: 230 },
    { id: 'noseGear', name: 'Nose gear', kind: 'gear', parent: 'nose', mass: 600, com: [0, -2.8, -13.0], size: [0.6, 1.8, 0.8], joint: [0, -1.6, -13.0], strength: 3.2e5, dragArea: [0.4, 0.2, 0.6] },
    { id: 'mainGear', name: 'Main gear', kind: 'gear', parent: 'wingIn', mirror: true, mass: 1800, com: [3.8, -2.9, 1.8], size: [1.2, 2.4, 1.2], joint: [3.8, -1.4, 1.8], strength: 1.6e6, dragArea: [0.9, 0.5, 1.3] }
  ],
  wings: [
    { id: 'wing', root: [2.0, -1.2, -1.6], span: 15.0, rootChord: 6.5, tipChord: 1.6, sweep: 25 * D, dihedral: 5 * D, incidence: 3.5 * D, twist: -4 * D,
      airfoil: SUPERCRIT, sections: 8, mirror: true, oswald: 0.82, color: 'wing',
      controls: [
        { kind: 'slat', from: 0.05, to: 0.97, chord: 0.15, up: 0, down: 25 * D },
        { kind: 'flap', from: 0.0, to: 0.62, chord: 0.3, up: 0, down: 40 * D, part: 'flap' },
        { kind: 'spoiler', from: 0.25, to: 0.68, chord: 0.15, up: 0, down: 0 },
        { kind: 'aileron', from: 0.72, to: 0.96, chord: 0.24, up: 25 * D, down: 20 * D, part: 'aileron' }
      ],
      parts: [{ to: 0.5, part: 'wingIn' }, { to: 1, part: 'wingOut' }] },
    { id: 'hstab', root: [1.0, 0.8, 16.8], span: 6.2, rootChord: 4.0, tipChord: 1.4, sweep: 30 * D, dihedral: 6 * D, incidence: -1.5 * D, twist: 0,
      airfoil: NACA0012, sections: 3, mirror: true, isTail: true, oswald: 0.75, color: 'tail',
      controls: [{ kind: 'elevator', from: 0, to: 1, chord: 0.42, up: 30 * D, down: 20 * D, part: 'elevator' }],
      parts: [{ to: 1, part: 'stab' }] },
    { id: 'vstab', root: [0, 1.8, 15.8], span: 6.0, rootChord: 5.5, tipChord: 1.8, sweep: 35 * D, dihedral: 0, incidence: 0, twist: 0,
      airfoil: NACA0012, sections: 3, mirror: false, vertical: true, isTail: true, oswald: 0.7, color: 'tail',
      controls: [{ kind: 'rudder', from: 0, to: 1, chord: 0.32, up: 25 * D, down: 25 * D, part: 'rudder' }],
      parts: [{ to: 1, part: 'fin' }] }
  ],
  engines: [
    { id: 'eng1', part: 'engineL', type: 'jet', pos: [-5.75, -2.2, -2.6], axis: [0, 0.03, -1], thrust: 120000, spool: 4, sfc: 1.25e-5 },
    { id: 'eng2', part: 'engineR', type: 'jet', pos: [5.75, -2.2, -2.6], axis: [0, 0.03, -1], thrust: 120000, spool: 4, sfc: 1.25e-5 }
  ],
  gear: [
    { id: 'nose', part: 'noseGear', attach: [0, -1.6, -12.8], length: 1.75, travel: 0.35, radius: 0.38, k: 5.5e5, c: 6.5e4, steer: 70 * D, brake: false, side: 0, tyrePsi: 180, loadLimit: 4e5, retract: true },
    { id: 'mainL', part: 'mainGear_L', attach: [-3.8, -1.4, 1.35], length: 2.25, travel: 0.45, radius: 0.58, k: 1.7e6, c: 2.4e5, steer: 0, brake: true, side: -1, tyrePsi: 200, loadLimit: 1.9e6, retract: true },
    { id: 'mainR', part: 'mainGear_R', attach: [3.8, -1.4, 1.35], length: 2.25, travel: 0.45, radius: 0.58, k: 1.7e6, c: 2.4e5, steer: 0, brake: true, side: 1, tyrePsi: 200, loadLimit: 1.9e6, retract: true }
  ],
  gearRetractTime: 9,
  tanks: [
    { id: 'left', part: 'wingIn_L', pos: [-6.5, -0.9, 2.4], capacity: 6200 },
    { id: 'centre', part: 'cabin', pos: [0, -1.5, 0.8], capacity: 6600 },
    { id: 'right', part: 'wingIn_R', pos: [6.5, -0.9, 2.4], capacity: 6200 }
  ],
  stations: [
    { id: 'crew', name: 'Crew', pos: [0, 0.2, -15], max: 600, default: 400 },
    { id: 'fwdCabin', name: 'Forward cabin', pos: [0, 0, -7], max: 7000, default: 5200 },
    { id: 'aftCabin', name: 'Aft cabin', pos: [0, 0, 4], max: 7000, default: 5200 },
    { id: 'fwdHold', name: 'Forward hold', pos: [0, -1.4, -6], max: 3400, default: 1400 },
    { id: 'aftHold', name: 'Aft hold', pos: [0, -1.4, 5], max: 4400, default: 1600 }
  ],
  fuelDensity: 0.8,
  limits: { vne: 350, vno: 350, vfe: 230, vle: 280, gPos: 2.5, gNeg: -1, mmo: 0.82 },
  speeds: { vs0: 112, vs1: 148, vr: 150, vx: 180, vy: 250, vref: 138, cruise: 450, bestGlide: 220 },
  flapDetents: [0, 0.25, 0.4, 0.6, 1],
  flapRate: 0.06,
  eye: [-0.55, 0.85, -15.4],
  cockpit: 'glass',
  autopilot: true,
  autoland: true,
  sound: { engine: 'jet', pitch: 1 },
  checklist: [
    { title: 'Before takeoff', items: ['Flaps — 1 (25 %)', 'Trim — set for CG', 'Autobrake — RTO', 'Transponder — TA/RA', 'Takeoff speeds — V1 140, Vr 145, V2 150 kt'] },
    { title: 'After takeoff', items: ['Positive climb — gear UP', 'Flaps — retract on schedule (above F and S speeds)', 'Autopilot — ON above 1000 ft'] },
    { title: 'Approach', items: ['ILS — tuned and identified', 'APP mode — armed', 'Flaps — 2, 3, FULL as speed reduces', 'Gear — DOWN by 1800 ft', 'Vapp — Vref + 5 kt'] },
    { title: 'Autoland', items: ['Both autopilots — ON (AP)', 'APP — LOC and G/S captured', 'LAND armed below 1500 ft', 'Flare at 40 ft, retard at 20 ft', 'Reverse / brakes after touchdown, disconnect below 60 kt'] }
  ],
  liveryBase: { body: '#f7f8fa', wing: '#c9ccd1', tail: '#1b3e8a', stripe: '#1b3e8a', engine: '#d9dde3' }
};
