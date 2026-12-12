// Datos de presentación del botín compartidos por juego y editor (puros).
import type { ItemType, KeyColor } from './types.js';

export interface KeyColorDef {
  /** Adjetivo en femenino: "llave roja". */
  name: string;
  /** Gema del engaste. */
  gem: string;
  /** Color principal (CSS hex). */
  color: string;
}

export const KEY_COLOR_DEFS: Record<KeyColor, KeyColorDef> = {
  RED: { name: 'roja', gem: 'rubí', color: '#e0413a' },
  BLUE: { name: 'azul', gem: 'zafiro', color: '#3f7cf0' },
  GREEN: { name: 'verde', gem: 'esmeralda', color: '#3fbf5a' },
  GOLD: { name: 'dorada', gem: 'ámbar', color: '#f0c040' },
};

export const ITEM_LABELS: Record<ItemType, string> = {
  GOLD: 'Oro',
  POTION: 'Poción',
  KEY: 'Llave',
};

/** PV que cura una poción recogida del suelo o de un cofre. */
export const POTION_HEAL = 40;

export function keyName(color: KeyColor): string {
  return `llave ${KEY_COLOR_DEFS[color].name}`;
}
