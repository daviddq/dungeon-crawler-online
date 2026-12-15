// Lo que el jugador trae de la URL y de visitas anteriores: personaje, calidad
// gráfica, modo y enlaces a una mazmorra, un grupo o una parcela.
import { CLASSES, hasErrors, lintDungeon, normalizePartyCode, validateDungeonData, type CharacterClass, type DungeonMapData } from '@dungeon/shared';
import { EDITOR_TEST_MAP_KEY } from '../net/config';
import type { GameMode, JoinRequest } from '../net/connection';
import type { Quality } from '../render/textures';

export const params = new URLSearchParams(window.location.search);

const NAME_KEY = 'dungeon.playerName';
const CLASS_KEY = 'dungeon.playerClass';
const QUALITY_KEY = 'dungeon.quality';
const NAMES = ['Aldric', 'Mirena', 'Thorgar', 'Ysolde', 'Corvin', 'Lysa', 'Bram', 'Nimue'];

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* sin almacenamiento: solo esta sesión */
  }
}

// --- Modo: ?mode=online|offline > VITE_GAME_MODE > offline. No se elige en pantalla. ---
function loadMode(): GameMode {
  const asked = params.get('mode');
  if (asked === 'online' || asked === 'offline') return asked;
  return import.meta.env.VITE_GAME_MODE === 'online' ? 'online' : 'offline';
}
export const mode: GameMode = loadMode();

// --- Personaje -------------------------------------------------------------------
function asClass(v: string | null): CharacterClass | null {
  const c = v?.toUpperCase();
  return c && Object.hasOwn(CLASSES, c) ? (c as CharacterClass) : null;
}

/** Ya eligió personaje en otra visita (o viene en la URL): no ve la bienvenida. */
export const hasCharacter = Boolean(params.get('name') ?? read(NAME_KEY));

export function loadCharacter(): JoinRequest {
  return {
    name: params.get('name') ?? read(NAME_KEY) ?? NAMES[Math.floor(Math.random() * NAMES.length)] ?? 'Aventurero',
    characterClass: asClass(params.get('class')) ?? asClass(read(CLASS_KEY)) ?? 'WARRIOR',
  };
}
export function saveCharacter(c: JoinRequest): void {
  write(NAME_KEY, c.name);
  write(CLASS_KEY, c.characterClass);
}

// --- Gráficos: ?quality=low|high fuerza la calidad desde la URL. ------------------
export function loadQuality(): Quality {
  const q = params.get('quality');
  return (q === 'low' || q === 'high' ? q : read(QUALITY_KEY)) === 'low' ? 'low' : 'high';
}
export const saveQuality = (q: Quality): void => write(QUALITY_KEY, q);

// --- Enlaces -----------------------------------------------------------------------
export const linkedDungeon = params.get('dungeon') ?? '';
/** Código de un enlace de invitación (?party=). */
export const linkedParty = normalizePartyCode(params.get('party') ?? '');
/** Parcela a la que vuelve el portal de salida (?plot=x,y). */
export function linkedPlot(): { x: number; y: number } | null {
  const m = /^(\d+),(\d+)$/.exec(params.get('plot') ?? '');
  return m ? { x: Number(m[1]), y: Number(m[2]) } : null;
}

/** Mapa que deja el editor para "Probar offline" (?testmap). */
function loadEditorTestMap(): DungeonMapData | null {
  try {
    const map = validateDungeonData(JSON.parse(read(EDITOR_TEST_MAP_KEY) ?? 'null'));
    return hasErrors(lintDungeon(map)) ? null : map;
  } catch {
    return null;
  }
}
export const editorTestMap = mode === 'offline' && params.has('testmap') ? loadEditorTestMap() : null;
