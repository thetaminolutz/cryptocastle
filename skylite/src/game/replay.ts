// Flight recorder for replays: 30 frames/s for the last 3 minutes. Records the aircraft
// pose, control surfaces, propeller speed, which parts are attached, debris transforms
// and every particle emission, so a replay looks like the original at any speed.
import type { AircraftSim } from '../physics/aircraft';
import type { FxKind } from '../render/effects';

export interface ReplayFrame {
  t: number;
  pos: [number, number, number];
  vel: [number, number, number];
  q: [number, number, number, number];
  defl: Float32Array;
  omega: Float32Array;      // engine/prop speeds
  attached: Uint8Array;
  gearComp: Float32Array;
  controls: [number, number, number, number]; // pitch roll yaw throttle (for the cockpit)
  debris: { id: number; p: [number, number, number]; q: [number, number, number, number] }[];
  fx: { k: FxKind; d: number[] }[];
}

export class Recorder {
  frames: ReplayFrame[] = [];
  private acc = 0;
  private pendingFx: { k: FxKind; d: number[] }[] = [];
  readonly rate = 30;
  readonly maxSeconds = 180;

  fx(k: FxKind, x: number, y: number, z: number, vx: number, vy: number, vz: number, n: number): void {
    if (this.pendingFx.length < 400) this.pendingFx.push({ k, d: [x, y, z, vx, vy, vz, n] });
  }

  record(dt: number, sim: AircraftSim, debris: ReplayFrame['debris']): void {
    this.acc += dt;
    if (this.acc < 1 / this.rate) return;
    this.acc %= 1 / this.rate;
    const c = sim.controls;
    this.frames.push({
      t: sim.t,
      pos: [sim.pos.x, sim.pos.y, sim.pos.z],
      vel: [sim.vel.x, sim.vel.y, sim.vel.z],
      q: [sim.q.x, sim.q.y, sim.q.z, sim.q.w],
      defl: Float32Array.from(sim.surfaceDefl),
      omega: Float32Array.from(sim.engines.map((e) => e.omega)),
      attached: Uint8Array.from(sim.parts.map((p) => (p.attached ? 1 : 0))),
      gearComp: Float32Array.from(sim.gear.map((g) => g.compression)),
      controls: [c.pitch, c.roll, c.yaw, c.throttle],
      debris,
      fx: this.pendingFx
    });
    this.pendingFx = [];
    const max = this.rate * this.maxSeconds;
    if (this.frames.length > max) this.frames.splice(0, this.frames.length - max);
  }

  /** Drop frames after time t (after a rewind). */
  truncate(t: number): void {
    let i = this.frames.length;
    while (i > 0 && this.frames[i - 1].t > t) i--;
    this.frames.length = i;
  }

  clear(): void { this.frames = []; this.pendingFx = []; }

  get start(): number { return this.frames[0]?.t ?? 0; }
  get end(): number { return this.frames[this.frames.length - 1]?.t ?? 0; }

  /** Index of the last frame at or before t (binary search). */
  indexAt(t: number): number {
    const f = this.frames;
    let lo = 0, hi = f.length - 1;
    if (hi < 0) return -1;
    if (t <= f[0].t) return 0;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (f[mid].t <= t) lo = mid; else hi = mid - 1; }
    return lo;
  }
}
