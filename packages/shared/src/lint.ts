// Comprobaciones de "jugabilidad" de un mapa (más allá de la forma que valida
// validateDungeonData). Las usa el editor en vivo y el servidor al guardar.
import type { DungeonMapData } from './types.js';
import { step } from './direction.js';

export interface DungeonIssue {
  level: 'error' | 'warning';
  message: string;
  x?: number;
  y?: number;
}

export const MAX_TITLE_LENGTH = 48;
/** Límite de objetos por lista (evita mapas abusivos). */
export const MAX_OBJECTS_PER_KIND = 64;

/**
 * Revisa un mapa ya validado en forma. Los `error` impiden guardar/jugar;
 * los `warning` son avisos para el autor.
 */
export function lintDungeon(d: DungeonMapData): DungeonIssue[] {
  const issues: DungeonIssue[] = [];
  const err = (message: string, x?: number, y?: number) => issues.push({ level: 'error', message, ...(x !== undefined && y !== undefined ? { x, y } : {}) });
  const warn = (message: string, x?: number, y?: number) => issues.push({ level: 'warning', message, ...(x !== undefined && y !== undefined ? { x, y } : {}) });

  const tileAt = (x: number, y: number): string => d.rows[y]?.[x] ?? '#';
  const isFloor = (x: number, y: number) => tileAt(x, y) === '.';
  const isWallTile = (x: number, y: number) => tileAt(x, y) === '#';

  if (typeof d.name !== 'string' || d.name.trim().length < 3 || d.name.length > MAX_TITLE_LENGTH) {
    err(`El nombre debe tener entre 3 y ${MAX_TITLE_LENGTH} caracteres.`);
  }

  for (const key of ['torches', 'levers', 'plates', 'doors', 'traps', 'enemies'] as const) {
    if ((d[key]?.length ?? 0) > MAX_OBJECTS_PER_KIND) err(`Demasiados objetos en ${key} (máx. ${MAX_OBJECTS_PER_KIND}).`);
  }

  // --- Ids únicos -----------------------------------------------------------
  const ids = new Map<string, string>();
  const claimId = (id: unknown, what: string, x: number, y: number) => {
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,32}$/.test(id)) {
      err(`${what} con id inválido.`, x, y);
      return;
    }
    const prev = ids.get(id);
    if (prev) err(`Id repetido "${id}" (${prev} y ${what}).`, x, y);
    else ids.set(id, what);
  };
  for (const l of d.levers ?? []) claimId(l.id, 'palanca', l.x, l.y);
  for (const p of d.plates ?? []) claimId(p.id, 'placa', p.x, p.y);
  for (const dd of d.doors ?? []) claimId(dd.id, 'puerta', dd.x, dd.y);
  for (const e of d.enemies ?? []) claimId(e.id, 'enemigo', e.x, e.y);

  // --- Posiciones -------------------------------------------------------------
  const { spawn, exit } = d;
  if (!isFloor(spawn.x, spawn.y)) err('La entrada debe estar sobre suelo.', spawn.x, spawn.y);
  if (!exit) err('Falta la salida.');
  else if (!isFloor(exit.x, exit.y)) err('La salida debe estar sobre suelo.', exit.x, exit.y);

  const onWall = (list: { x: number; y: number; face: string }[] | undefined, what: string) => {
    for (const o of list ?? []) {
      if (!isWallTile(o.x, o.y)) {
        err(`${what} debe ir en un muro.`, o.x, o.y);
        continue;
      }
      const f = step(o.x, o.y, o.face as Parameters<typeof step>[2]);
      if (!isFloor(f.x, f.y)) err(`${what} debe mirar hacia una casilla de suelo.`, o.x, o.y);
    }
  };
  onWall(d.torches, 'Antorcha');
  onWall(d.levers, 'Palanca');

  // Un solo objeto "de suelo" por casilla (la entrada cuenta).
  const floorUse = new Map<string, string>();
  const useFloor = (x: number, y: number, what: string) => {
    if (!isFloor(x, y)) {
      err(`${what} debe ir sobre suelo.`, x, y);
      return;
    }
    const k = `${x},${y}`;
    const prev = floorUse.get(k);
    if (prev) err(`${what} y ${prev} comparten casilla.`, x, y);
    else floorUse.set(k, what);
  };
  useFloor(spawn.x, spawn.y, 'la entrada');
  if (exit) useFloor(exit.x, exit.y, 'la salida');
  for (const p of d.plates ?? []) useFloor(p.x, p.y, 'una placa');
  for (const dd of d.doors ?? []) useFloor(dd.x, dd.y, 'una puerta');
  for (const t of d.traps ?? []) useFloor(t.x, t.y, 'una trampa');
  const enemyTiles = new Set<string>();
  for (const e of d.enemies ?? []) {
    if (!isFloor(e.x, e.y)) err('Un enemigo debe ir sobre suelo.', e.x, e.y);
    const k = `${e.x},${e.y}`;
    if (enemyTiles.has(k)) err('Dos enemigos en la misma casilla.', e.x, e.y);
    enemyTiles.add(k);
    if (e.x === spawn.x && e.y === spawn.y) err('Un enemigo no puede estar en la entrada.', e.x, e.y);
    const doorHere = (d.doors ?? []).some((dd) => dd.x === e.x && dd.y === e.y);
    if (doorHere) err('Un enemigo no puede estar en una puerta.', e.x, e.y);
  }

  // --- Enlaces -----------------------------------------------------------------
  const triggerIds = new Set([...(d.levers ?? []).map((l) => l.id), ...(d.plates ?? []).map((p) => p.id)]);
  const usedTriggers = new Set<string>();
  for (const dd of d.doors ?? []) {
    for (const t of dd.lockedBy ?? []) {
      if (!triggerIds.has(t)) err(`La puerta "${dd.id}" depende de "${t}", que no existe.`, dd.x, dd.y);
      usedTriggers.add(t);
    }
  }
  for (const l of d.levers ?? []) if (!usedTriggers.has(l.id)) warn('Palanca sin puerta enlazada.', l.x, l.y);
  for (const p of d.plates ?? []) if (!usedTriggers.has(p.id)) warn('Placa sin puerta enlazada.', p.x, p.y);

  // --- Alcanzabilidad (puertas consideradas abribles; la validación real es
  // que el autor la supere) ------------------------------------------------
  if (exit && isFloor(spawn.x, spawn.y) && isFloor(exit.x, exit.y)) {
    const seen = new Set<string>([`${spawn.x},${spawn.y}`]);
    const queue = [{ x: spawn.x, y: spawn.y }];
    while (queue.length > 0) {
      const c = queue.shift() as { x: number; y: number };
      for (const dir of ['N', 'E', 'S', 'W'] as const) {
        const n = step(c.x, c.y, dir);
        const k = `${n.x},${n.y}`;
        if (seen.has(k) || !isFloor(n.x, n.y)) continue;
        seen.add(k);
        queue.push(n);
      }
    }
    if (!seen.has(`${exit.x},${exit.y}`)) err('La salida no es alcanzable desde la entrada.', exit.x, exit.y);
    for (const l of d.levers ?? []) {
      const f = step(l.x, l.y, l.face);
      if (isFloor(f.x, f.y) && !seen.has(`${f.x},${f.y}`)) warn('No se puede llegar a esta palanca.', l.x, l.y);
    }
    for (const p of d.plates ?? []) if (!seen.has(`${p.x},${p.y}`)) warn('No se puede llegar a esta placa.', p.x, p.y);
  }
  return issues;
}

export function hasErrors(issues: DungeonIssue[]): boolean {
  return issues.some((i) => i.level === 'error');
}

/**
 * Copia limpia de un mapa ya validado en forma: solo los campos conocidos
 * (descarta cualquier dato extra que venga de un cliente).
 */
export function normalizeDungeonData(d: DungeonMapData): DungeonMapData {
  const xy = (o: { x: number; y: number }) => ({ x: o.x, y: o.y });
  return {
    version: 1,
    name: String(d.name ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MAX_TITLE_LENGTH),
    width: d.width,
    height: d.height,
    rows: [...d.rows],
    spawn: { ...xy(d.spawn), facing: d.spawn.facing },
    torches: (d.torches ?? []).map((t) => ({ ...xy(t), face: t.face })),
    levers: (d.levers ?? []).map((l) => ({ id: l.id, ...xy(l), face: l.face, targetId: String(l.targetId ?? '') })),
    plates: (d.plates ?? []).map((p) => ({ id: p.id, ...xy(p), targetId: String(p.targetId ?? ''), mode: p.mode === 'LATCH' ? 'LATCH' : 'HOLD' })),
    doors: (d.doors ?? []).map((dd) => ({
      id: dd.id,
      ...xy(dd),
      kind: dd.kind === 'PORTCULLIS' ? 'PORTCULLIS' : 'DOOR',
      ...(dd.lockedBy && dd.lockedBy.length > 0 ? { lockedBy: dd.lockedBy.map(String) } : {}),
    })),
    traps: (d.traps ?? []).map((t) => ({ ...xy(t), type: 'SPIKES' as const })),
    ...(d.exit ? { exit: xy(d.exit) } : {}),
    enemies: (d.enemies ?? []).map((e) => ({ id: e.id, type: 'SKELETON' as const, ...xy(e), facing: e.facing })),
  };
}
