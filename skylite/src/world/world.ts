// Physics-facing environment: ground height/normal/material, water, runways, weather.
import { Vector3 } from 'three';
import type { Environment, GroundInfo, ObstacleContact, Surface } from '../physics/aircraft';
import { CARRIER, obstacleAt, onCarrierDeck } from './features';
import { apronAt, meshHeight, naturalSurface, runwayAt, waterLevel } from './terrain';
import { Weather } from './weather';

const _n: [number, number, number] = [0, 1, 0];

export class WorldEnvironment implements Environment {
  weather = new Weather();
  /** global wetness of paved surfaces (rain), 0..1; standing water from heavy rain */
  wet = 0;
  standingWater = 0;
  snowCover = 0;
  /** extra dynamic surfaces (carrier deck etc.) */
  dynamicGround: ((x: number, z: number, out: GroundInfo) => boolean)[] = [
    // the aircraft carrier's flight deck
    (x, z, out) => {
      if (!onCarrierDeck(x, z)) return false;
      out.h = CARRIER.deck; out.nx = 0; out.ny = 1; out.nz = 0; out.surface = 'deck'; out.wet = this.wet; out.water = 0;
      return true;
    }
  ];
  /** collide with buildings, towers, wires and hulls */
  obstacles = true;

  obstacle(x: number, y: number, z: number, out: ObstacleContact): ObstacleContact | null {
    return this.obstacles ? obstacleAt(x, y, z, out) : null;
  }

  get isaDev(): number { return this.weather.isaDev; }

  ground(x: number, z: number, out: GroundInfo): GroundInfo {
    for (const f of this.dynamicGround) if (f(x, z, out)) return out;
    const h = meshHeight(x, z, _n);
    const wl = waterLevel(x, z);
    out.wet = this.wet;
    out.water = this.standingWater;
    if (h < wl) {
      out.h = wl; out.nx = 0; out.ny = 1; out.nz = 0; out.surface = 'water'; out.wet = 1;
      return out;
    }
    out.h = h; out.nx = _n[0]; out.ny = _n[1]; out.nz = _n[2];
    const rw = runwayAt(x, z);
    let s: Surface;
    if (rw) s = rw.rw.surface as Surface;
    else if (apronAt(x, z)) s = 'asphalt';
    else s = naturalSurface(x, z, h, Math.sqrt(1 - _n[1] * _n[1]) / Math.max(0.05, _n[1])) as Surface;
    if (this.snowCover > 0.5 && s !== 'water' && !rw) s = 'snow';
    if (rw && this.snowCover > 0.7 && (s === 'asphalt' || s === 'concrete')) { out.wet = 1; }
    if (this.weather.p.tempC < 0 && this.wet > 0.3 && (s === 'asphalt' || s === 'concrete')) s = 'ice';
    out.surface = s;
    return out;
  }

  wind(x: number, y: number, z: number, t: number, out: Vector3): Vector3 { return this.weather.wind(x, y, z, t, out); }

  icing(_x: number, y: number, _z: number): number { return this.weather.icing(y); }

  update(dt: number): void {
    this.weather.update(dt);
    const p = this.weather.p;
    this.wet += ((p.rain > 0.1 || p.snow > 0.3 ? 1 : 0) * Math.max(p.rain, p.snow * 0.6) - this.wet) * Math.min(1, dt / 120);
    this.standingWater += (Math.max(0, p.rain - 0.6) * 2 - this.standingWater) * Math.min(1, dt / 300);
    this.snowCover += ((p.snow > 0.3 ? 1 : 0) - this.snowCover) * Math.min(1, dt / 900);
  }
}
