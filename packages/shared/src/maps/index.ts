import type { DungeonMapData } from '../types.js';
import { validateDungeonData } from '../map.js';
import testDungeonJson from './test-dungeon.json' with { type: 'json' };

/** Mapa de prueba 12x12 (mismo formato que `dungeons.map_data`). */
export const TEST_DUNGEON: DungeonMapData = validateDungeonData(testDungeonJson);
