// Aircraft registry.
import type { AircraftDef } from '../physics/types';
import { TRAINER } from './trainer';
import { GLIDER_DEF } from './glider';
import { AEROBATIC } from './aerobatic';
import { BUSH, BUSH_FLOATS, BUSH_SKIS } from './bush';
import { TWIN } from './twin';
import { AMPHIBIAN } from './amphibian';
import { AIRLINER } from './airliner';
import { JET } from './jet';

export const AIRCRAFT_LIST: AircraftDef[] = [TRAINER, GLIDER_DEF, AEROBATIC, BUSH, BUSH_FLOATS, BUSH_SKIS, TWIN, AMPHIBIAN, AIRLINER, JET];
export const AIRCRAFT: Record<string, AircraftDef> = Object.fromEntries(AIRCRAFT_LIST.map((a) => [a.id, a]));
