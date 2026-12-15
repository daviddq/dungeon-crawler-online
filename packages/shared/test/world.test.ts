import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BIOMES,
  decodeWorld,
  encodeWorld,
  generateWorld,
  OFFICIAL_CRYPT_TILE,
  PLOT_CELL,
  WORLD_SEED,
  WORLD_SIZE,
  worldTile,
} from '../src/index.ts';

const world = generateWorld();

test('el mundo es determinista para una semilla y cambia con otra', () => {
  assert.deepEqual(generateWorld(WORLD_SEED), world);
  assert.notDeepEqual(generateWorld(WORLD_SEED + 1).biomes, world.biomes);
});

test('el mundo mide WORLD_SIZE y tiene todos los biomas con peso real', () => {
  assert.equal(world.width, WORLD_SIZE);
  assert.equal(world.biomes.length, WORLD_SIZE * WORLD_SIZE);
  for (const b of BIOMES) {
    const share = world.biomes.filter((x) => x === b).length / world.biomes.length;
    assert.ok(share > 0.04, `${b} cubre solo ${(share * 100).toFixed(1)} %`);
  }
});

test('el borde del mundo es costa', () => {
  for (let i = 0; i < WORLD_SIZE; i++) {
    assert.equal(worldTile(world, i, 0)?.biome, 'COAST');
    assert.equal(worldTile(world, 0, i)?.biome, 'COAST');
    assert.equal(worldTile(world, WORLD_SIZE - 1, i)?.biome, 'COAST');
  }
});

test('una parcela por celda, separadas, y la cripta oficial en el centro', () => {
  const cells = WORLD_SIZE / PLOT_CELL;
  const plots: { x: number; y: number }[] = [];
  world.types.forEach((t, i) => {
    if (t === 'PLAYER_PLOT') plots.push({ x: i % WORLD_SIZE, y: Math.floor(i / WORLD_SIZE) });
  });
  assert.equal(plots.length, cells * cells - 1);
  assert.equal(world.types.filter((t) => t === 'OFFICIAL_DUNGEON').length, 1);
  assert.equal(worldTile(world, OFFICIAL_CRYPT_TILE.x, OFFICIAL_CRYPT_TILE.y)?.type, 'OFFICIAL_DUNGEON');
  for (const a of plots) {
    for (const b of plots) {
      if (a !== b) assert.ok(Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) >= 3, `parcelas pegadas en ${a.x},${a.y}`);
    }
  }
});

test('encodeWorld y decodeWorld son inversas y decodeWorld rechaza datos rotos', () => {
  const data = encodeWorld(world);
  assert.equal(data.biomes.length, WORLD_SIZE * WORLD_SIZE);
  assert.deepEqual(decodeWorld(data), world);
  assert.throws(() => decodeWorld({ ...data, biomes: data.biomes.slice(1) }));
  assert.throws(() => decodeWorld({ ...data, types: `X${data.types.slice(1)}` }));
});

test('worldTile devuelve null fuera del mundo', () => {
  assert.equal(worldTile(world, -1, 0), null);
  assert.equal(worldTile(world, WORLD_SIZE, 0), null);
  assert.equal(worldTile(world, 1.5, 0), null);
});
