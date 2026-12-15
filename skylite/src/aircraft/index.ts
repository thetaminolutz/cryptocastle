// Aircraft registry. Further types are added in phase 5.
import type { AircraftDef } from '../physics/types';
import { TRAINER } from './trainer';
import { GLIDER_DEF } from './glider';

export const AIRCRAFT: Record<string, AircraftDef> = {
  [TRAINER.id]: TRAINER,
  [GLIDER_DEF.id]: GLIDER_DEF
};
export const AIRCRAFT_LIST: AircraftDef[] = Object.values(AIRCRAFT);
