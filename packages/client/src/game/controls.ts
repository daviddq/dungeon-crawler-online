// Movement key schemes (configurable and stored in localStorage).
import type { PlayerCommand } from '@dungeon/shared';

/**
 * - TURN_AD (default): A/D turn 90°, Q/E strafe.
 * - TURN_QE (classic):  Q/E turn 90°, A/D strafe.
 * The ←/→ arrows always turn.
 */
export type KeyScheme = 'TURN_AD' | 'TURN_QE';

export const KEY_SCHEMES: Record<KeyScheme, { label: string; description: string }> = {
  TURN_AD: { label: 'A/D turn', description: 'Q/E strafe' },
  TURN_QE: { label: 'Q/E turn', description: 'A/D strafe (classic)' },
};

const STORAGE_KEY = 'dungeon.keyScheme';
const DEFAULT_SCHEME: KeyScheme = 'TURN_AD';

export function loadKeyScheme(): KeyScheme {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === 'TURN_AD' || v === 'TURN_QE') return v;
  } catch {
    // localStorage unavailable (strict private mode): use the default value.
  }
  return DEFAULT_SCHEME;
}

export function saveKeyScheme(scheme: KeyScheme): void {
  try {
    localStorage.setItem(STORAGE_KEY, scheme);
  } catch {
    // Ignored: the preference only lasts this session.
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

/** Keys (KeyboardEvent.code) assigned to each action according to the scheme. */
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

/** Map code -> command for the keyboard handler. */
export function movementBindings(scheme: KeyScheme): Record<string, PlayerCommand> {
  const out: Record<string, PlayerCommand> = {};
  for (const [action, codes] of Object.entries(keysFor(scheme)) as [MoveAction, string[]][]) {
    for (const code of codes) out[code] = ACTION_COMMANDS[action];
  }
  return out;
}

/** Short label of the main key (e.g. "A"). */
export function keyLabel(scheme: KeyScheme, action: MoveAction): string {
  const code = keysFor(scheme)[action][0] ?? '';
  return code.startsWith('Key') ? code.slice(3) : code;
}

/** Readable summary for on-screen help. */
export function controlsSummary(scheme: KeyScheme): string {
  const k = (a: MoveAction) => keyLabel(scheme, a);
  return `W/S move · ${k('TURN_LEFT')}/${k('TURN_RIGHT')} turn · ${k('STRAFE_LEFT')}/${k('STRAFE_RIGHT')} strafe`;
}
