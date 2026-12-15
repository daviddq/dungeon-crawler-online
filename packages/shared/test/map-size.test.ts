import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createRng,
  DungeonSimulation,
  hasErrors,
  lintDungeon,
  MapValidationError,
  MAX_MAP_SIZE,
  MAX_OBJECTS_PER_KIND,
  validateDungeonData,
  type DungeonMapData,
} from '../src/index.ts';

/** Mapa cuadrado de lado `size`: muro alrededor y una fila de suelo de punta a punta. */
function corridor(size: number, extra: Partial<DungeonMapData> = {}): DungeonMapData {
  const wall = '#'.repeat(size);
  const rows = Array.from({ length: size }, (_, y) => (y === 1 ? `#${'.'.repeat(size - 2)}#` : wall));
  return {
    version: 1,
    name: 'Pasillo largo',
    width: size,
    height: size,
    rows,
    spawn: { x: 1, y: 1, facing: 'E' },
    exit: { x: size - 2, y: 1 },
    ...extra,
  };
}

test('el tamaño máximo de mazmorra es 128×128', () => {
  assert.equal(MAX_MAP_SIZE, 128);
  const big = validateDungeonData(corridor(MAX_MAP_SIZE));
  assert.equal(hasErrors(lintDungeon(big)), false);
  assert.throws(() => validateDungeonData(corridor(MAX_MAP_SIZE + 1)), MapValidationError);
  // Rectangular: uno de los lados por encima del límite también se rechaza.
  const wide = corridor(MAX_MAP_SIZE);
  assert.throws(() => validateDungeonData({ ...wide, width: MAX_MAP_SIZE + 1, rows: wide.rows.map((r) => `${r}#`) }), MapValidationError);
  assert.throws(() => validateDungeonData(corridor(2)), MapValidationError);
});

test('una mazmorra de 128×128 se juega de punta a punta', () => {
  const s = new DungeonSimulation(corridor(MAX_MAP_SIZE), { rng: createRng(3), now: 0 });
  s.addPlayer('p', 'Prueba', 'WARRIOR');
  let now = 0;
  for (let i = 0; i < MAX_MAP_SIZE * 2 && s.snapshot().clearedBy.length === 0; i++) {
    s.handleCommand('p', { type: 'MOVE', dir: 'FORWARD' }, now);
    now += 1000;
    s.update(now);
  }
  const me = s.snapshot().entities.find((e) => e.id === 'p');
  assert.equal(me?.x, MAX_MAP_SIZE - 2);
  assert.deepEqual(s.snapshot().clearedBy, ['p']);
});

test(`como mucho ${MAX_OBJECTS_PER_KIND} objetos de cada tipo`, () => {
  // Antorchas en los muros del pasillo: arriba miran al sur y abajo, al norte.
  const torches = (n: number) =>
    Array.from({ length: n }, (_, i) =>
      i < MAX_MAP_SIZE - 2 ? { x: i + 1, y: 0, face: 'S' as const } : { x: i - (MAX_MAP_SIZE - 2) + 1, y: 2, face: 'N' as const },
    );
  const ok = validateDungeonData(corridor(MAX_MAP_SIZE, { torches: torches(MAX_OBJECTS_PER_KIND) }));
  assert.equal(hasErrors(lintDungeon(ok)), false);
  const tooMany = validateDungeonData(corridor(MAX_MAP_SIZE, { torches: torches(MAX_OBJECTS_PER_KIND + 1) }));
  assert.ok(lintDungeon(tooMany).some((i) => i.level === 'error' && i.message.includes('Demasiados objetos en torches')));
});
