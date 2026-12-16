// Section aerodynamics: lift, drag and moment coefficients over the full ±180° range.
// Linear lift up to clMax, a rounded peak, an abrupt lift break, then a blend into
// flat-plate behaviour (cl = sin 2α, cd = 2 sin²α) which gives natural stalls, spins
// and post-stall recovery. Compressibility: Prandtl–Glauert below Mcrit, drag rise
// above it, Ackeret-style supersonic lift slope.
export interface Airfoil {
  cl0: number;        // lift at α = 0 (camber)
  clAlpha: number;    // 2D lift-curve slope per rad (~5.7–6.3)
  clMax: number;
  clMin: number;
  cd0: number;
  cdk: number;        // profile drag growth with cl²
  cm0: number;        // quarter-chord pitching moment
  stallWidth: number; // rad over which lift collapses after the peak (sharp ≈ 0.06, gentle ≈ 0.15)
  mcrit: number;      // critical Mach number
  thickness: number;  // t/c, used for meshes and wave drag
}

export interface AeroCoeffs { cl: number; cd: number; cm: number; stalled: number }

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const smooth = (t: number) => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x); };

/** Flap effectiveness τ for a plain flap of chord fraction cf (thin-airfoil theory). */
export function flapTau(cf: number): number {
  const th = Math.acos(2 * cf - 1);
  return 1 - (th - Math.sin(th)) / Math.PI;
}

/**
 * @param alpha angle of attack (rad, wrapped to ±π)
 * @param dCl   lift increment from control surface / flap deflection at small α
 * @param dClMax change of clMax from flaps (usually ~0.6·dCl) and slats
 * @param dAlphaStall extra stall angle from slats (rad)
 * @param mach  local Mach number
 */
export function airfoilCoeffs(af: Airfoil, alpha: number, dCl: number, dClMax: number, dAlphaStall: number, mach: number, out: AeroCoeffs): AeroCoeffs {
  // wrap α
  if (alpha > Math.PI) alpha -= 2 * Math.PI;
  else if (alpha < -Math.PI) alpha += 2 * Math.PI;
  // reversed flow (|α| > 90°): the section flies backwards, treat as plate with mirrored camber
  const M = clamp(mach, 0, 3);
  let slope = af.clAlpha;
  let cdWave = 0;
  if (M < 0.95) {
    const pg = 1 / Math.sqrt(1 - Math.min(M, 0.9) ** 2);
    slope *= pg;
  } else if (M < 1.15) {
    slope *= 2.29; // plateau through the transonic band
  } else {
    slope = Math.min(slope * 2.29, 4 / Math.sqrt(M * M - 1));
  }
  if (M > af.mcrit) {
    const x = M - af.mcrit;
    cdWave = 20 * x * x * x * x; // Korn/Lock drag rise
    if (M > 1) cdWave = Math.min(cdWave, 0.02 + 4 * af.thickness * af.thickness / Math.sqrt(Math.max(0.05, M * M - 1)));
  }

  const clZero = af.cl0 + dCl;
  const clMaxEff = af.clMax + dClMax;
  const clMinEff = af.clMin + dClMax * 0.4 + dCl * 0.3;
  const aStallP = (clMaxEff - clZero) / slope + dAlphaStall;
  const aStallN = (clMinEff - clZero) / slope - dAlphaStall * 0.5;
  const w = af.stallWidth;

  // flat-plate (post-stall) values
  const s2a = Math.sin(2 * alpha);
  const sa = Math.sin(alpha);
  const clFp = 1.05 * s2a + dCl * 0.25 * Math.cos(alpha);
  const cdFp = 0.05 + 1.95 * sa * sa;

  // attached-flow values with rounded peak
  // attached-flow lift with a rounded peak (soft-min toward clMax / soft-max toward clMin)
  let clLin = clZero + slope * alpha;
  clLin = Math.min(clLin, clMaxEff) - 0.05 * Math.log1p(Math.exp(-Math.abs(clLin - clMaxEff) / 0.05));
  clLin = Math.max(clLin, clMinEff) + 0.05 * Math.log1p(Math.exp(-Math.abs(clLin - clMinEff) / 0.05));

  let k: number; // 0 = attached, 1 = fully separated
  if (alpha >= 0) k = smooth((alpha - aStallP) / w);
  else k = smooth((aStallN - alpha) / w);
  // fully separated well past stall regardless
  const cl = clLin * (1 - k) + clFp * k;

  const cdAtt = af.cd0 + af.cdk * (clLin - af.cl0) * (clLin - af.cl0) + Math.abs(dCl) * 0.06 + cdWave;
  const cd = cdAtt * (1 - k) + (cdFp + cdWave) * k;

  // moment about quarter chord: camber/flap moment when attached; centre of pressure moves
  // toward mid-chord when separated (nose-down moment)
  const cn = cl * Math.cos(alpha) + cd * Math.sin(alpha);
  const cmAtt = af.cm0 - 0.22 * dCl - (M > 1 ? 0.25 * cn : 0);
  const cmSep = -0.25 * cn - 0.1 * Math.sin(alpha) * Math.abs(Math.sin(alpha));
  out.cl = cl;
  out.cd = cd;
  out.cm = cmAtt * (1 - k) + cmSep * k;
  out.stalled = k;
  return out;
}
