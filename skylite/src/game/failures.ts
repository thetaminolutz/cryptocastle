// Failure injection: the failures menu toggles them directly, "random failures" arms a
// hidden timer. Each failure acts on the real system it names (the engine stops, the
// pitot freezes the airspeed, the gear motor jams, …), never on a scripted outcome.
import type { AircraftSim } from '../physics/aircraft';
import type { InstrumentFailures } from '../ui/instruments';
import type { NavSystem } from './nav';
import type { TKey } from '../core/i18n';

export type FailureId = 'engine1' | 'engine2' | 'engineFire' | 'pitot' | 'vacuum' | 'electrics' | 'gearJam' | 'flapJam' | 'trimRunaway' | 'fuelLeak' | 'navRadio' | 'autopilot';

export interface FailureTarget { sim: AircraftSim; fail: InstrumentFailures; nav: NavSystem; apFailed: boolean }

export const FAILURES: { id: FailureId; key: TKey; applies: (s: AircraftSim) => boolean }[] = [
  { id: 'engine1', key: 'fEngine1', applies: (s) => s.engines.length >= 1 },
  { id: 'engine2', key: 'fEngine2', applies: (s) => s.engines.length >= 2 },
  { id: 'engineFire', key: 'fEngineFire', applies: (s) => s.engines.length >= 1 },
  { id: 'pitot', key: 'fPitot', applies: () => true },
  { id: 'vacuum', key: 'fVacuum', applies: (s) => s.def.cockpit !== 'glass' },
  { id: 'electrics', key: 'fElectrics', applies: () => true },
  { id: 'gearJam', key: 'fGearJam', applies: (s) => s.def.gear.some((g) => g.retract) },
  { id: 'flapJam', key: 'fFlapJam', applies: (s) => s.def.flapDetents.length > 1 },
  { id: 'trimRunaway', key: 'fTrimRunaway', applies: () => true },
  { id: 'fuelLeak', key: 'fFuelLeak', applies: (s) => s.def.tanks.length > 0 },
  { id: 'navRadio', key: 'fNavRadio', applies: () => true },
  { id: 'autopilot', key: 'fAutopilot', applies: (s) => !!s.def.autopilot }
];

export class FailureManager {
  active = new Set<FailureId>();
  randomOn = false;
  private randomAt = 0;
  onFail: (id: FailureId) => void = () => {};

  isActive(id: FailureId): boolean { return this.active.has(id); }

  set(id: FailureId, on: boolean, tg: FailureTarget): void {
    if (on) this.active.add(id); else this.active.delete(id);
    const s = tg.sim;
    switch (id) {
      case 'engine1': case 'engine2': {
        const e = s.engines[id === 'engine1' ? 0 : 1];
        if (!e) break;
        e.failed = on;
        if (on) { e.running = false; } else { e.damage = Math.min(e.damage, 0.5); }
        break;
      }
      case 'engineFire': {
        const e = s.engines[0];
        if (!e) break;
        e.fire = on;
        if (!on) { e.extinguished = true; }
        break;
      }
      case 'pitot': tg.fail.pitotFrozen = on; tg.fail.frozenIas = s.tel.ias; break;
      case 'vacuum': tg.fail.vacuum = on; break;
      case 'electrics': tg.fail.electrics = on; break;
      case 'gearJam': s.sysFail.gearJam = on; break;
      case 'flapJam': s.sysFail.flapJam = on; break;
      case 'trimRunaway': s.sysFail.trimRunaway = on; break;
      case 'fuelLeak': s.sysFail.fuelLeak = on; break;
      case 'navRadio': tg.nav.failed = on; break;
      case 'autopilot': tg.apFailed = on; break;
    }
  }

  clearAll(tg: FailureTarget): void { for (const id of [...this.active]) this.set(id, false, tg); }

  /** arm a random failure somewhere in the next 3–15 minutes of flight */
  armRandom(on: boolean, simTime: number): void {
    this.randomOn = on;
    this.randomAt = simTime + 180 + Math.random() * 720;
  }

  update(simTime: number, airborne: boolean, tg: FailureTarget): void {
    if (!this.randomOn || !airborne || simTime < this.randomAt) return;
    const pool = FAILURES.filter((f) => f.applies(tg.sim) && !this.active.has(f.id) && f.id !== 'engineFire');
    if (!pool.length) { this.randomOn = false; return; }
    const f = pool[Math.floor(Math.random() * pool.length)];
    this.set(f.id, true, tg);
    this.randomOn = false;
    this.onFail(f.id);
  }
}
