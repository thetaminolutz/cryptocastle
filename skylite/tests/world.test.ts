import { describe, expect, it } from 'vitest';
import { AircraftSim } from '../src/physics/aircraft';
import { DamageModel } from '../src/physics/damage';
import { TRAINER } from '../src/aircraft/trainer';
import { WorldEnvironment } from '../src/world/world';
import { WEATHER_PRESETS } from '../src/world/weather';
import { buildingsFor, CARRIER, LANDMARKS, obstacleAt, onCarrierDeck, PYLONS, RAIL, ROADS, TOWNS, TURBINES, WIRES } from '../src/world/features';
import { cloudDensity, cloudValue } from '../src/world/cloudField';
import { DT } from './helpers';

const calm = () => { const e = new WorldEnvironment(); e.weather.set({ ...WEATHER_PRESETS.clear, windSpeed: 0, gusts: 0, turbulence: 0, thermals: 0 }); e.weather.evolve = false; return e; };

describe('world features', () => {
  it('generates a connected world', () => {
    expect(ROADS.length).toBeGreaterThan(20);
    expect(RAIL.length).toBe(1);
    expect(TURBINES.length).toBeGreaterThan(30);
    expect(PYLONS.length).toBeGreaterThan(100);
    expect(WIRES.length).toBeGreaterThan(200);
    expect(LANDMARKS.length).toBe(6);
    expect(buildingsFor(TOWNS[0]).length).toBeGreaterThan(2000);
  });

  it('cloud field matches its coverage and wraps seamlessly', () => {
    let covered = 0;
    for (let i = 0; i < 2000; i++) if (cloudDensity((i * 7919) % 32000, (i * 104729) % 32000, 0.5) > 0) covered++;
    expect(covered / 2000).toBeGreaterThan(0.25);
    expect(covered / 2000).toBeLessThan(0.75);
    expect(Math.abs(cloudValue(100, 200) - cloudValue(100 + 32000, 200 - 64000))).toBeLessThan(1e-6);
  });

  it('the carrier deck carries an aircraft at deck height', () => {
    const env = calm();
    const sim = new AircraftSim(TRAINER, env);
    const h = (CARRIER.heading * Math.PI) / 180;
    const x = CARRIER.x - Math.sin(h) * 100, z = CARRIER.z + Math.cos(h) * 100; // toward the stern
    expect(onCarrierDeck(x, z)).toBe(true);
    sim.placeOnGround(x, z, h);
    sim.controls.parkingBrake = true;
    for (let i = 0; i < 5 / DT; i++) sim.step(DT);
    expect(sim.tel.onGround).toBe(true);
    expect(sim.pos.y).toBeGreaterThan(CARRIER.deck);
    expect(sim.pos.y).toBeLessThan(CARRIER.deck + 3);
  });

  it('flying into a building wrecks the aircraft', () => {
    const env = calm();
    const tall = buildingsFor(TOWNS[0]).reduce((a, b) => (b.h > a.h ? b : a));
    const sim = new AircraftSim(TRAINER, env);
    const dm = new DamageModel(sim);
    // approach from 300 m south of the tower, level at half its height
    sim.placeInAir(tall.x, tall.y + tall.h * 0.5, tall.z + 300, 0, 55);
    sim.controls.throttle = 0.7;
    let hit = false;
    for (let i = 0; i < 10 / DT; i++) { sim.step(DT); dm.update(DT); if (sim.probes.some((p) => p.active)) hit = true; expect(sim.isFinite()).toBe(true); }
    expect(hit).toBe(true);
    expect(dm.summary().crashed).toBe(true);
    // the aircraft did not pass through the tower
    expect(sim.pos.z).toBeGreaterThan(tall.z - tall.d);
  });

  it('obstacles report outward normals', () => {
    const o = { pen: 0, nx: 0, ny: 0, nz: 0, kind: '' };
    const p = PYLONS[10];
    expect(obstacleAt(p.x, p.y + 20, p.z, o)).not.toBeNull();
    expect(obstacleAt(p.x + 3.9, p.y + 20, p.z, o)!.nx).toBeGreaterThan(0.9);
    const w = WIRES[5];
    const mx = (w.x + w.x2!) / 2, mz = (w.z + w.z2!) / 2, my = (w.y0 + w.y2!) / 2 - w.sag!;
    const hit = obstacleAt(mx, my + 0.5, mz, o);
    expect(hit?.kind).toBe('wire');
    expect(hit!.ny).toBeGreaterThan(0.9);
    expect(obstacleAt(mx, my + 5, mz, o)).toBeNull();
  });
});
