import type { DungeonMapData } from '../types.js';
import { validateDungeonData } from '../map.js';
import testDungeonJson from './test-dungeon.json' with { type: 'json' };

/** 12x12 test map (same format as `dungeons.map_data`). */
export const TEST_DUNGEON: DungeonMapData = validateDungeonData(testDungeonJson);
