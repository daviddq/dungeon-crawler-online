// Esquemas de teclas de movimiento (configurables y guardados en localStorage).
import type { PlayerCommand } from '@dungeon/shared';

/**
 * - TURN_AD (por defecto): A/D giran 90°, Q/E paso lateral.
 * - TURN_QE (clásico):     Q/E giran 90°, A/D paso lateral.
 * Las flechas ←/→ siempre giran.
 */
export type KeyScheme = 'TURN_AD' | 'TURN_QE';

export const KEY_SCHEMES: Record<KeyScheme, { label: string; description: string }> = {
  TURN_AD: { label: 'A/D giran', description: 'Q/E paso lateral' },
  TURN_QE: { label: 'Q/E giran', description: 'A/D paso lateral (clásico)' },
};

const STORAGE_KEY = 'dungeon.keyScheme';
const DEFAULT_SCHEME: KeyScheme = 'TURN_AD';

export function loadKeyScheme(): KeyScheme {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === 'TURN_AD' || v === 'TURN_QE') return v;
  } catch {
    // localStorage no disponible (modo privado estricto): usamos el valor por defecto.
  }
  return DEFAULT_SCHEME;
}

export function saveKeyScheme(scheme: KeyScheme): void {
  try {
    localStorage.setItem(STORAGE_KEY, scheme);
  } catch {
    // Ignorado: la preferencia solo dura esta sesión.
  }
}

export type MoveAction = 'FORWARD' | 'BACKWARD' | 'STRAFE_LEFT' | 'STRAFE_RIGHT' | 'TURN_LEFT' | 'TURN_RIGHT';

export const ACTION_COMMANDS: Record<MoveAction, PlayerCommand> = {
  FORWARD: { type: 'MOVE', dir: 'FORWARD' },
  BACKWARD: { type: 'MOVE', dir: 'BACKWARD' },
  STRAFE_LEFT: { type: 'MOVE', dir: 'STRAFE_LEFT' },
  STRAFE_RIGHT: { type: 'MOVE', dir: 'STRAFE_RIGHT' },
  TURN_LEFT: { type: 'TURN', dir: 'LEFT' },
  TURN_RIGHT: { type: 'TURN', dir: 'RIGHT' },
};

/** Teclas (KeyboardEvent.code) asignadas a cada acción según el esquema. */
export function keysFor(scheme: KeyScheme): Record<MoveAction, string[]> {
  const turnAD = scheme === 'TURN_AD';
  return {
    FORWARD: ['KeyW', 'ArrowUp'],
    BACKWARD: ['KeyS', 'ArrowDown'],
    TURN_LEFT: [turnAD ? 'KeyA' : 'KeyQ', 'ArrowLeft'],
    TURN_RIGHT: [turnAD ? 'KeyD' : 'KeyE', 'ArrowRight'],
    STRAFE_LEFT: [turnAD ? 'KeyQ' : 'KeyA'],
    STRAFE_RIGHT: [turnAD ? 'KeyE' : 'KeyD'],
  };
}

/** Mapa code -> comando para el manejador de teclado. */
export function movementBindings(scheme: KeyScheme): Record<string, PlayerCommand> {
  const out: Record<string, PlayerCommand> = {};
  for (const [action, codes] of Object.entries(keysFor(scheme)) as [MoveAction, string[]][]) {
    for (const code of codes) out[code] = ACTION_COMMANDS[action];
  }
  return out;
}

/** Etiqueta corta de la tecla principal (p.ej. "A"). */
export function keyLabel(scheme: KeyScheme, action: MoveAction): string {
  const code = keysFor(scheme)[action][0] ?? '';
  return code.startsWith('Key') ? code.slice(3) : code;
}

/** Resumen legible para ayudas en pantalla. */
export function controlsSummary(scheme: KeyScheme): string {
  const k = (a: MoveAction) => keyLabel(scheme, a);
  return `W/S avanzar · ${k('TURN_LEFT')}/${k('TURN_RIGHT')} girar · ${k('STRAFE_LEFT')}/${k('STRAFE_RIGHT')} lateral`;
}
