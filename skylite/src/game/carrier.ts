// Carrier arrestor wires: a lowered hook rolling over the wires on the aft deck catches
// one and stops the aircraft in ~95 m (about 3–4 g for a jet at 130 kt).
import type { AircraftSim } from '../physics/aircraft';
import { CARRIER, carrierLocal, onCarrierDeck } from '../world/features';

export interface ArrestorState { hooked: boolean; pulled: number }

/** call after each physics step while the hook is down; returns true on the step the wire is caught */
export function arrestorStep(sim: AircraftSim, st: ArrestorState, dt: number): boolean {
  const tel = sim.tel;
  let caught = false;
  if (!st.hooked) {
    if (!tel.onGround || tel.gs < 15 || !onCarrierDeck(sim.pos.x, sim.pos.z)) return false;
    const [along] = carrierLocal(sim.pos.x, sim.pos.z);
    // wires at 90..126 m aft of the deck centre (the hook trails the CG a little)
    if (along < -CARRIER.length / 2 + 2 || along > -82) return false;
    st.hooked = true; st.pulled = 0; caught = true;
  }
  const v = sim.vel.length();
  if (v < 0.5) return caught;
  st.pulled += v * dt;
  const remaining = Math.max(5, 95 - st.pulled);
  const a = Math.min(45, (v * v) / (2 * remaining) + 4);
  const dv = Math.min(v, a * dt);
  sim.vel.multiplyScalar((v - dv) / v);
  return caught;
}
