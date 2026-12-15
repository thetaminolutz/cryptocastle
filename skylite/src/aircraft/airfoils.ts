import type { Airfoil } from '../physics/airfoil';

/** NACA 2412-like general-aviation section. */
export const NACA2412: Airfoil = { cl0: 0.24, clAlpha: 6.0, clMax: 1.52, clMin: -1.15, cd0: 0.0072, cdk: 0.0055, cm0: -0.05, stallWidth: 0.085, mcrit: 0.68, thickness: 0.12 };
/** Thicker NACA 23015-like section for heavier props/twins. */
export const NACA23015: Airfoil = { cl0: 0.13, clAlpha: 6.0, clMax: 1.6, clMin: -1.2, cd0: 0.0075, cdk: 0.006, cm0: -0.01, stallWidth: 0.07, mcrit: 0.66, thickness: 0.15 };
/** Symmetric tail section. */
export const NACA0012: Airfoil = { cl0: 0, clAlpha: 5.8, clMax: 1.25, clMin: -1.25, cd0: 0.0068, cdk: 0.006, cm0: 0, stallWidth: 0.1, mcrit: 0.72, thickness: 0.12 };
/** Symmetric aerobatic section: fat, gentle, equal inverted performance. */
export const NACA0015: Airfoil = { cl0: 0, clAlpha: 5.9, clMax: 1.35, clMin: -1.35, cd0: 0.0078, cdk: 0.006, cm0: 0, stallWidth: 0.06, mcrit: 0.68, thickness: 0.15 };
/** High-lift STOL section (bush plane). */
export const STOL: Airfoil = { cl0: 0.42, clAlpha: 5.9, clMax: 1.8, clMin: -1.05, cd0: 0.0095, cdk: 0.007, cm0: -0.09, stallWidth: 0.14, mcrit: 0.62, thickness: 0.15 };
/** Laminar glider section (Wortmann FX-like). */
export const GLIDER: Airfoil = { cl0: 0.45, clAlpha: 6.2, clMax: 1.5, clMin: -0.7, cd0: 0.0047, cdk: 0.0035, cm0: -0.1, stallWidth: 0.08, mcrit: 0.6, thickness: 0.15 };
/** Transonic supercritical section (airliner). */
export const SUPERCRIT: Airfoil = { cl0: 0.28, clAlpha: 6.1, clMax: 1.45, clMin: -1.0, cd0: 0.0062, cdk: 0.005, cm0: -0.1, stallWidth: 0.06, mcrit: 0.78, thickness: 0.11 };
/** Thin biconvex-like section (supersonic jet). */
export const THIN: Airfoil = { cl0: 0.0, clAlpha: 5.4, clMax: 1.1, clMin: -1.1, cd0: 0.0065, cdk: 0.008, cm0: 0, stallWidth: 0.2, mcrit: 0.88, thickness: 0.05 };
/** Propeller blade section (Clark-Y like). */
export const PROP: Airfoil = { cl0: 0.38, clAlpha: 5.7, clMax: 1.4, clMin: -0.8, cd0: 0.009, cdk: 0.008, cm0: -0.08, stallWidth: 0.2, mcrit: 0.72, thickness: 0.1 };
