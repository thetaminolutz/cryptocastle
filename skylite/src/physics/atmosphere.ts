// International Standard Atmosphere (troposphere + lower stratosphere) with a
// temperature offset (ISA deviation) used by the weather system.
export const G0 = 9.80665;
export const R_AIR = 287.053;
export const GAMMA = 1.4;
export const RHO0 = 1.225;
export const P0 = 101325;
export const T0 = 288.15;

export interface AtmoState { T: number; p: number; rho: number; a: number; sigma: number; delta: number; theta: number }

export function atmosphere(alt: number, isaDev = 0, out: AtmoState = { T: 0, p: 0, rho: 0, a: 0, sigma: 0, delta: 0, theta: 0 }): AtmoState {
  const h = Math.max(-1000, Math.min(alt, 30000));
  let Tstd: number, p: number;
  if (h <= 11000) {
    Tstd = T0 - 0.0065 * h;
    p = P0 * Math.pow(Tstd / T0, 5.255877);
  } else {
    Tstd = 216.65;
    p = 22632.06 * Math.exp((-G0 * (h - 11000)) / (R_AIR * 216.65));
  }
  const T = Tstd + isaDev;
  out.T = T;
  out.p = p;
  out.rho = p / (R_AIR * T);
  out.a = Math.sqrt(GAMMA * R_AIR * T);
  out.sigma = out.rho / RHO0;
  out.delta = p / P0;
  out.theta = T / T0;
  return out;
}

/** Calibrated airspeed (≈ indicated) from true airspeed using the compressible pitot relation. */
export function tasToCas(tas: number, atmo: AtmoState): number {
  const M = tas / atmo.a;
  // impact pressure (subsonic formula; above M1 Rayleigh pitot is approximated by continuing the curve)
  const qc = atmo.p * (Math.pow(1 + 0.2 * M * M, 3.5) - 1);
  return 340.294 * Math.sqrt(5 * (Math.pow(qc / P0 + 1, 2 / 7) - 1));
}

export function casToTas(cas: number, atmo: AtmoState): number {
  const qc = P0 * (Math.pow(1 + 0.2 * (cas / 340.294) ** 2, 3.5) - 1);
  const M = Math.sqrt(5 * (Math.pow(qc / atmo.p + 1, 2 / 7) - 1));
  return M * atmo.a;
}

/** Pressure altitude from static pressure (what a barometric altimeter set to 1013.25 shows). */
export function pressureAltitude(p: number): number {
  if (p >= 22632.06) return (T0 / 0.0065) * (1 - Math.pow(p / P0, 1 / 5.255877));
  return 11000 - (R_AIR * 216.65 / G0) * Math.log(p / 22632.06);
}
