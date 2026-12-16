// Weather state: wind by altitude, gusts, turbulence, thermals, mountain waves, wind
// shear, precipitation, visibility, temperature, icing. Changes slowly over time
// toward a target so conditions evolve during a flight.
import { Vector3 } from 'three';
import { Simplex2 } from './noise';
import { meshHeight } from './terrain';

const NZ = new Simplex2(777);
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

export interface WeatherParams {
  windDir: number;      // deg, direction wind comes FROM (meteorological)
  windSpeed: number;    // kt at 10 m
  gusts: number;        // kt extra
  turbulence: number;   // 0..1
  thermals: number;     // 0..1
  clouds: number;       // 0..1 coverage
  cloudBase: number;    // m
  rain: number;         // 0..1
  snow: number;         // 0..1
  fog: number;          // 0..1
  storm: number;        // 0..1 (lightning, shear)
  tempC: number;        // sea-level temperature
  qnh: number;          // hPa
}

export const WEATHER_PRESETS: Record<string, WeatherParams> = {
  clear: { windDir: 270, windSpeed: 5, gusts: 0, turbulence: 0.05, thermals: 0.3, clouds: 0.1, cloudBase: 1800, rain: 0, snow: 0, fog: 0, storm: 0, tempC: 18, qnh: 1018 },
  scattered: { windDir: 250, windSpeed: 10, gusts: 5, turbulence: 0.2, thermals: 0.6, clouds: 0.4, cloudBase: 1300, rain: 0, snow: 0, fog: 0, storm: 0, tempC: 16, qnh: 1013 },
  overcast: { windDir: 220, windSpeed: 14, gusts: 8, turbulence: 0.3, thermals: 0.1, clouds: 0.85, cloudBase: 700, rain: 0.2, snow: 0, fog: 0.1, storm: 0, tempC: 11, qnh: 1006 },
  rain: { windDir: 200, windSpeed: 18, gusts: 12, turbulence: 0.45, thermals: 0, clouds: 0.95, cloudBase: 450, rain: 0.8, snow: 0, fog: 0.3, storm: 0.1, tempC: 9, qnh: 998 },
  storm: { windDir: 230, windSpeed: 28, gusts: 22, turbulence: 0.85, thermals: 0, clouds: 1, cloudBase: 350, rain: 1, snow: 0, fog: 0.3, storm: 1, tempC: 14, qnh: 990 },
  fog: { windDir: 90, windSpeed: 2, gusts: 0, turbulence: 0, thermals: 0, clouds: 0.6, cloudBase: 150, rain: 0, snow: 0, fog: 0.95, storm: 0, tempC: 6, qnh: 1022 },
  snow: { windDir: 20, windSpeed: 12, gusts: 6, turbulence: 0.25, thermals: 0, clouds: 0.95, cloudBase: 500, rain: 0, snow: 0.8, fog: 0.35, storm: 0, tempC: -6, qnh: 1009 },
  crosswind: { windDir: 0, windSpeed: 22, gusts: 10, turbulence: 0.35, thermals: 0.1, clouds: 0.3, cloudBase: 1500, rain: 0, snow: 0, fog: 0, storm: 0, tempC: 15, qnh: 1012 }
};

export class Weather {
  p: WeatherParams = { ...WEATHER_PRESETS.clear };
  target: WeatherParams = { ...WEATHER_PRESETS.clear };
  evolve = true;
  time = 0;

  set(params: WeatherParams, immediate = true): void {
    this.target = { ...params };
    if (immediate) this.p = { ...params };
  }

  update(dt: number): void {
    this.time += dt;
    if (!this.evolve) return;
    const k = Math.min(1, dt / 240); // ~4 minute blend toward the target
    for (const key of Object.keys(this.p) as (keyof WeatherParams)[]) {
      if (key === 'windDir') {
        const d = ((this.target.windDir - this.p.windDir + 540) % 360) - 180;
        this.p.windDir = (this.p.windDir + d * k + 360) % 360;
      } else (this.p[key] as number) += ((this.target[key] as number) - (this.p[key] as number)) * k;
    }
    // slow natural drift of the wind
    this.p.windDir = (this.p.windDir + NZ.noise(this.time / 900, 3) * dt * 0.02 + 360) % 360;
  }

  get isaDev(): number { return this.p.tempC - 15; }

  /** Mean wind (no gust) at altitude above ground, world vector (air velocity). */
  meanWind(agl: number, alt: number, out: Vector3): Vector3 {
    const from = (this.p.windDir * Math.PI) / 180;
    // log profile near ground, veering and strengthening with height
    const z0 = 0.1;
    const prof = agl <= 0.5 ? 0.3 : Math.log(Math.max(agl, 0.5) / z0) / Math.log(10 / z0);
    const aloft = 1 + clamp(alt / 3000, 0, 3) * 0.5;
    const spd = this.p.windSpeed * 0.5144 * clamp(prof, 0.3, 1.6) * aloft;
    const veer = from + clamp(alt / 3000, 0, 1) * 0.35;
    // wind blows FROM windDir: air moves toward windDir + 180
    out.set(-Math.sin(veer) * spd, 0, Math.cos(veer) * spd);
    return out;
  }

  /** Full wind at a point including gusts, turbulence, thermals, ridge/wave lift and shear. */
  wind(x: number, y: number, z: number, t: number, out: Vector3): Vector3 {
    const gh = meshHeight(x, z);
    const agl = Math.max(0, y - Math.max(gh, 0));
    this.meanWind(agl, y, out);
    const p = this.p;
    // gusts: slow, correlated along the wind
    const g = Math.max(0, NZ.noise(t / 6, x / 2000) * 0.5 + NZ.noise(t / 2.3, z / 900) * 0.5);
    const gs = g * p.gusts * 0.5144;
    const len = out.length();
    if (len > 0.1) out.multiplyScalar(1 + gs / len);
    // turbulence (Dryden-like band-limited noise, stronger low and in storms)
    const ti = (p.turbulence + p.storm * 0.6) * (agl < 600 ? 1 : 0.6) * (2 + len * 0.15);
    if (ti > 0) {
      out.x += NZ.noise(x / 180 + t * 0.4, y / 150) * ti;
      out.y += NZ.noise(z / 160 - t * 0.37, y / 120 + 30) * ti * 0.7;
      out.z += NZ.noise(y / 170 + 60, x / 140 + t * 0.33) * ti;
    }
    // thermals: rising columns over sunny ground, drifting with the wind
    if (p.thermals > 0.01 && agl < p.cloudBase + 200) {
      const tx = x - out.x * t * 0.0, tz = z - out.z * t * 0.0;
      const cell = NZ.noise(tx / 1400, tz / 1400);
      if (cell > 0.45) {
        const core = (cell - 0.45) / 0.55;
        const lift = core * core * 5.5 * p.thermals * Math.min(1, agl / 150) * (1 - clamp((agl - p.cloudBase) / 200, 0, 1));
        out.y += lift;
      } else out.y -= 0.35 * p.thermals; // gentle sink between thermals
    }
    // ridge lift and lee waves: wind blowing up/down terrain slopes
    if (len > 2) {
      const ux = out.x / len, uz = out.z / len;
      const upwind = meshHeight(x - ux * 300, z - uz * 300);
      const slope = (gh - upwind) / 300;
      const decay = Math.exp(-agl / 700);
      out.y += clamp(slope, -0.6, 0.6) * len * decay;
      // mountain wave above high terrain downwind of ridges
      if (gh > 800 && agl > 500) out.y += Math.sin((x * ux + z * uz) / 2500 + 1.3) * len * 0.12;
    }
    // storm microbursts near the ground: strong downdraft and outflow shear
    if (p.storm > 0.3 && agl < 900) {
      const mb = NZ.noise(x / 3000 + t / 400, z / 3000);
      if (mb > 0.7) out.y -= (mb - 0.7) * 30 * p.storm;
    }
    return out;
  }

  /** Visible precipitation & cloud state helpers */
  inCloud(y: number): boolean { return this.p.clouds > 0.5 && y > this.p.cloudBase && y < this.p.cloudBase + 900 * this.p.clouds; }

  /** Ice accretion rate (kg/s/m²) */
  icing(y: number): number {
    const T = this.p.tempC - 0.0065 * y;
    const moist = this.inCloud(y) ? 1 : this.p.rain > 0.3 && T < 0 ? 0.7 : 0;
    if (T > 0.5 || T < -20 || moist === 0) return 0;
    return 0.0025 * moist * (1 - Math.abs(T + 6) / 16);
  }

  visibility(): number { // meters
    const p = this.p;
    return clamp(60000 * (1 - p.fog * 0.985) * (1 - p.rain * 0.6) * (1 - p.snow * 0.75), 150, 60000);
  }
}
