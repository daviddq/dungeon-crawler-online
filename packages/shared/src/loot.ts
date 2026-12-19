// Loot presentation data shared by the game and the editor (pure).
import type { ItemType, KeyColor } from './types.js';

export interface KeyColorDef {
  /** Adjective: "red key". */
  name: string;
  /** Gem of the setting. */
  gem: string;
  /** Main color (CSS hex). */
  color: string;
}

export const KEY_COLOR_DEFS: Record<KeyColor, KeyColorDef> = {
  RED: { name: 'red', gem: 'ruby', color: '#e0413a' },
  BLUE: { name: 'blue', gem: 'sapphire', color: '#3f7cf0' },
  GREEN: { name: 'green', gem: 'emerald', color: '#3fbf5a' },
  GOLD: { name: 'golden', gem: 'amber', color: '#f0c040' },
};

export const ITEM_LABELS: Record<ItemType, string> = {
  GOLD: 'Gold',
  POTION: 'Potion',
  KEY: 'Key',
};

/** HP restored by a potion picked up from the floor or a chest. */
export const POTION_HEAL = 40;

export function keyName(color: KeyColor): string {
  return `${KEY_COLOR_DEFS[color].name} key`;
}
