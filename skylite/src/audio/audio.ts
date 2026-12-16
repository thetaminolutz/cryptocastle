// Procedural flight-sim audio (Web Audio API, no samples). Engine by RPM and load,
// propeller blade-pass buzz, turbine whine and roar, wind by airspeed, rolling rumble,
// tyre screech, stall horn, warnings, airframe creak under G, gear/flap motors, rain,
// thunder and sonic boom. Inside view is muffled; outside view is spatialised with
// Doppler. The context starts on the first tap, as iPadOS requires.
import type { AircraftSim } from '../physics/aircraft';

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

interface Voice { osc?: OscillatorNode; src?: AudioBufferSourceNode; filter?: BiquadFilterNode; gain: GainNode }

export class AudioEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private outFilter!: BiquadFilterNode;
  private panner!: PannerNode;
  private noise!: AudioBuffer;
  private eng: { firing: Voice; sub: Voice; prop: Voice; whine: Voice; roar: Voice; ab: Voice }[] = [];
  private wind!: Voice; private rumble!: Voice; private screech!: Voice; private horn!: Voice; private warn!: Voice; private motor!: Voice; private creak!: Voice; private rain!: Voice;
  volume = 0.8;
  private lastScreech = 0;
  muted = false;

  /** Must be called from a user gesture. */
  start(): void {
    if (this.ctx) { if (this.ctx.state !== 'running') this.ctx.resume(); return; }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC({ latencyHint: 'interactive' });
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
    this.outFilter = ctx.createBiquadFilter();
    this.outFilter.type = 'lowpass';
    this.outFilter.frequency.value = 18000;
    this.panner = ctx.createPanner();
    this.panner.panningModel = 'equalpower';
    this.panner.distanceModel = 'inverse';
    this.panner.refDistance = 15;
    this.panner.rolloffFactor = 1.1;
    this.outFilter.connect(this.panner).connect(this.master);
    // white noise buffer
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.wind = this.noiseVoice('bandpass', 600, 0.7, this.master);
    this.rumble = this.noiseVoice('lowpass', 140, 1, this.outFilter);
    this.screech = this.noiseVoice('bandpass', 1900, 6, this.outFilter);
    this.creak = this.noiseVoice('bandpass', 380, 9, this.master);
    this.rain = this.noiseVoice('highpass', 2500, 0.5, this.master);
    this.horn = this.oscVoice('square', 1500, this.master, 'bandpass', 1500);
    this.warn = this.oscVoice('square', 880, this.master, 'lowpass', 3000);
    this.motor = this.oscVoice('sawtooth', 110, this.outFilter, 'lowpass', 500);
  }

  private noiseVoice(type: BiquadFilterType, f: number, q: number, out: AudioNode): Voice {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise; src.loop = true;
    src.playbackRate.value = 0.7 + Math.random() * 0.6;
    const filter = ctx.createBiquadFilter();
    filter.type = type; filter.frequency.value = f; filter.Q.value = q;
    const gain = ctx.createGain(); gain.gain.value = 0;
    src.connect(filter).connect(gain).connect(out);
    src.start();
    return { src, filter, gain };
  }

  private oscVoice(type: OscillatorType, f: number, out: AudioNode, ft: BiquadFilterType = 'lowpass', ff = 2000): Voice {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = type; osc.frequency.value = f;
    const filter = ctx.createBiquadFilter(); filter.type = ft; filter.frequency.value = ff;
    const gain = ctx.createGain(); gain.gain.value = 0;
    osc.connect(filter).connect(gain).connect(out);
    osc.start();
    return { osc, filter, gain };
  }

  /** Build engine voices for an aircraft. */
  setAircraft(sim: AircraftSim): void {
    if (!this.ctx) return;
    for (const e of this.eng) for (const v of Object.values(e)) { v.gain.disconnect(); v.osc?.stop(); v.src?.stop(); }
    this.eng = sim.engines.map(() => ({
      firing: this.oscVoice('sawtooth', 40, this.outFilter, 'lowpass', 800),
      sub: this.oscVoice('triangle', 20, this.outFilter, 'lowpass', 300),
      prop: this.noiseVoice('bandpass', 90, 2.5, this.outFilter),
      whine: this.oscVoice('sine', 2000, this.outFilter, 'bandpass', 2000),
      roar: this.noiseVoice('bandpass', 500, 0.6, this.outFilter),
      ab: this.noiseVoice('lowpass', 220, 0.8, this.outFilter)
    }));
  }

  private set(p: AudioParam, v: number, tc = 0.05): void { p.setTargetAtTime(v, this.ctx!.currentTime, tc); }

  /**
   * @param inside cockpit view
   * @param rel aircraft position relative to the listener in camera space (for panning)
   * @param closing closing speed toward the listener (m/s) for Doppler
   */
  update(sim: AircraftSim, inside: boolean, rel: { x: number; y: number; z: number }, closing: number, env: { rain: number; paused: boolean; slowmo: number }): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const mute = env.paused || this.muted;
    this.set(this.master.gain, mute ? 0 : this.volume, 0.1);
    if (mute) return;
    const t = sim.tel;
    const time = ctx.currentTime;
    // position & muffling
    if (inside) { this.panner.positionX.value = 0; this.panner.positionY.value = 0; this.panner.positionZ.value = -1; }
    else { this.panner.positionX.value = rel.x; this.panner.positionY.value = rel.y; this.panner.positionZ.value = rel.z; }
    this.set(this.outFilter.frequency, inside ? 1700 : 16000, 0.1);
    const doppler = inside ? 1 : clamp(343 / (343 - clamp(closing, -300, 300)), 0.5, 2) * env.slowmo;
    const sm = env.slowmo;
    // engines
    sim.engines.forEach((e, i) => {
      const v = this.eng[i];
      if (!v) return;
      const d = e.def;
      const load = clamp(e.shaftPower / (d.power ?? 1), 0, 1.2);
      if (d.type === 'piston') {
        const rpm = e.rpm;
        const fire = (rpm / 60) * 2; // 4 cylinders
        this.set(v.firing.osc!.frequency, Math.max(5, fire * doppler));
        this.set(v.sub.osc!.frequency, Math.max(3, fire * 0.5 * doppler));
        this.set(v.firing.filter!.frequency, 300 + load * 1800 + e.throttle * 400);
        const on = e.running ? 1 : 0;
        this.set(v.firing.gain.gain, on * (0.07 + 0.12 * load) + (e.windmilling ? 0.01 : 0));
        this.set(v.sub.gain.gain, on * (0.12 + 0.1 * load));
      } else {
        this.set(v.firing.gain.gain, 0); this.set(v.sub.gain.gain, 0);
      }
      if (d.type !== 'piston') {
        const n1 = e.n1;
        this.set(v.whine.osc!.frequency, (1400 + n1 * 5200) * doppler);
        this.set(v.whine.filter!.frequency, (1400 + n1 * 5200) * doppler);
        this.set(v.whine.gain.gain, clamp(n1, 0, 1) * (d.type === 'jet' ? 0.05 : 0.035));
        this.set(v.roar.filter!.frequency, (180 + n1 * 900) * doppler);
        this.set(v.roar.gain.gain, clamp((n1 - 0.15) * 1.3, 0, 1) * (d.type === 'jet' ? 0.5 : 0.18) * (inside ? 0.5 : 1));
        const ab = d.afterburner && e.throttle > 0.97 && e.running ? 1 : 0;
        this.set(v.ab.gain.gain, ab * 0.6);
      } else { this.set(v.whine.gain.gain, 0); this.set(v.roar.gain.gain, 0); this.set(v.ab.gain.gain, 0); }
      if (d.prop) {
        const bpf = (e.propRpm / 60) * d.prop.blades;
        this.set(v.prop.filter!.frequency, Math.max(20, bpf * doppler));
        v.prop.src!.playbackRate.value = 0.5 + clamp(bpf / 120, 0, 1.5);
        this.set(v.prop.gain.gain, clamp(bpf / 90, 0, 1) * (0.15 + 0.35 * load) * (inside ? 0.6 : 1));
      } else this.set(v.prop.gain.gain, 0);
    });
    // wind by airspeed (louder outside the cockpit in third person, rushing inside)
    const q = clamp(t.tas / 70, 0, 3);
    this.set(this.wind.filter!.frequency, 250 + t.tas * 9);
    this.set(this.wind.gain.gain, clamp(q * q * 0.14, 0, 0.45) * (inside ? 0.7 : 1));
    // ground rumble
    const rolling = sim.gear.some((g) => g.onGround) ? clamp(t.gs / 30, 0, 1.3) : 0;
    this.set(this.rumble.gain.gain, rolling * 0.35);
    // tyre screech: wheel spin-up at touchdown, skids
    let skid = 0;
    for (const g of sim.gear) if (g.onGround) skid = Math.max(skid, g.skid, clamp((Math.abs(t.gs / g.def.radius - g.wheelSpeed) - 20) / 100, 0, 1));
    if (skid > 0.05) this.lastScreech = time;
    this.set(this.screech.gain.gain, time - this.lastScreech < 0.15 ? clamp(skid, 0.25, 1) * 0.35 : 0, 0.03);
    // stall horn: warbling reed
    const stall = !t.onGround && (t.stall > 0.02 || t.alpha > (sim.def.id === 'glider' ? 0.2 : 0.24)) ? 1 : 0;
    this.horn.osc!.frequency.value = 1450 + Math.sin(time * 40) * 60;
    this.set(this.horn.gain.gain, stall * 0.06, 0.02);
    // overspeed clacker / gear horn
    const gearHorn = sim.def.gear.some((g) => g.retract) && sim.gearPos < 0.5 && !t.onGround && t.agl < 150 && sim.controls.throttle < 0.25;
    const clack = t.overspeed && (time * 8) % 1 < 0.5;
    this.warn.osc!.frequency.value = gearHorn ? 600 : 1000;
    this.set(this.warn.gain.gain, (gearHorn || clack) ? 0.05 : 0, 0.01);
    // flap / gear motor
    const moving = Math.abs(sim.flap - (sim.def.flapDetents[Math.round(sim.controls.flapLever)] ?? 0)) > 0.01 || (sim.gearPos > 0.01 && sim.gearPos < 0.99);
    this.set(this.motor.gain.gain, moving ? 0.05 : 0, 0.08);
    // creak under load
    const g = Math.abs(t.nz);
    this.set(this.creak.gain.gain, g > 2.8 ? clamp((g - 2.8) / 4, 0, 1) * (Math.random() < 0.15 ? 0.4 : 0.05) : 0, 0.02);
    // rain on the airframe
    this.set(this.rain.gain.gain, env.rain * (inside ? 0.18 : 0.1));
  }

  /** One-shot effects */
  thunder(distance: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const delay = distance / 343;
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 160;
    const g = ctx.createGain();
    const t0 = ctx.currentTime + delay;
    const amp = clamp(4000 / Math.max(distance, 300), 0.05, 1);
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(amp, t0 + 0.1); g.gain.exponentialRampToValueAtTime(0.001, t0 + 4);
    src.connect(f).connect(g).connect(this.master);
    src.start(t0); src.stop(t0 + 4.5);
  }

  boom(strength = 1): void {
    const ctx = this.ctx;
    if (!ctx) return;
    for (const dt of [0, 0.12]) { // the N-wave's double crack
      const src = ctx.createBufferSource(); src.buffer = this.noise;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 300;
      const g = ctx.createGain();
      const t0 = ctx.currentTime + dt;
      g.gain.setValueAtTime(0.9 * strength, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.6);
      src.connect(f).connect(g).connect(this.master);
      src.start(t0); src.stop(t0 + 0.8);
    }
  }

  impact(strength: number, metal = true): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = metal ? 'bandpass' : 'lowpass'; f.frequency.value = metal ? 700 + Math.random() * 900 : 250; f.Q.value = metal ? 3 : 1;
    const g = ctx.createGain();
    const t0 = ctx.currentTime;
    g.gain.setValueAtTime(clamp(strength, 0.05, 1), t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.4 + strength);
    src.connect(f).connect(g).connect(this.outFilter);
    src.start(t0); src.stop(t0 + 1.6);
  }

  beep(freq = 880, dur = 0.12): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const o = ctx.createOscillator(); o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.08, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    o.connect(g).connect(this.master); o.start(); o.stop(ctx.currentTime + dur + 0.05);
  }

  suspend(): void { this.ctx?.suspend(); }
  resume(): void { this.ctx?.resume(); }
}
