// What the player brings from the URL and from previous visits: character,
// graphics quality, mode and links to a dungeon, a party or a plot.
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
    /* no storage: this session only */
  }
}

// --- Mode: ?mode=online|offline > VITE_GAME_MODE > offline. Not chosen on screen. ---
function loadMode(): GameMode {
  const asked = params.get('mode');
  if (asked === 'online' || asked === 'offline') return asked;
  return import.meta.env.VITE_GAME_MODE === 'online' ? 'online' : 'offline';
}
export const mode: GameMode = loadMode();

// --- Character -------------------------------------------------------------------
function asClass(v: string | null): CharacterClass | null {
  const c = v?.toUpperCase();
  return c && Object.hasOwn(CLASSES, c) ? (c as CharacterClass) : null;
}

/** Already chose a character on another visit (or it comes in the URL): skips the welcome screen. */
export const hasCharacter = Boolean(params.get('name') ?? read(NAME_KEY));

export function loadCharacter(): JoinRequest {
  return {
    name: params.get('name') ?? read(NAME_KEY) ?? NAMES[Math.floor(Math.random() * NAMES.length)] ?? 'Adventurer',
    characterClass: asClass(params.get('class')) ?? asClass(read(CLASS_KEY)) ?? 'WARRIOR',
  };
}
export function saveCharacter(c: JoinRequest): void {
  write(NAME_KEY, c.name);
  write(CLASS_KEY, c.characterClass);
}

// --- Graphics: ?quality=low|high forces the quality from the URL. ------------------
export function loadQuality(): Quality {
  const q = params.get('quality');
  return (q === 'low' || q === 'high' ? q : read(QUALITY_KEY)) === 'low' ? 'low' : 'high';
}
export const saveQuality = (q: Quality): void => write(QUALITY_KEY, q);

// --- Links -----------------------------------------------------------------------
export const linkedDungeon = params.get('dungeon') ?? '';
/** Code from an invite link (?party=). */
export const linkedParty = normalizePartyCode(params.get('party') ?? '');
/** Plot the exit portal returns to (?plot=x,y). */
export function linkedPlot(): { x: number; y: number } | null {
  const m = /^(\d+),(\d+)$/.exec(params.get('plot') ?? '');
  return m ? { x: Number(m[1]), y: Number(m[2]) } : null;
}

/** Map the editor leaves for "Test offline" (?testmap). */
function loadEditorTestMap(): DungeonMapData | null {
  try {
    const map = validateDungeonData(JSON.parse(read(EDITOR_TEST_MAP_KEY) ?? 'null'));
    return hasErrors(lintDungeon(map)) ? null : map;
  } catch {
    return null;
  }
}
export const editorTestMap = mode === 'offline' && params.has('testmap') ? loadEditorTestMap() : null;
