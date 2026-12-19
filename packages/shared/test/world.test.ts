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

test('the world is deterministic for a seed and changes with another', () => {
  assert.deepEqual(generateWorld(WORLD_SEED), world);
  assert.notDeepEqual(generateWorld(WORLD_SEED + 1).biomes, world.biomes);
});

test('the world is WORLD_SIZE wide and every biome has real weight', () => {
  assert.equal(world.width, WORLD_SIZE);
  assert.equal(world.biomes.length, WORLD_SIZE * WORLD_SIZE);
  for (const b of BIOMES) {
    const share = world.biomes.filter((x) => x === b).length / world.biomes.length;
    assert.ok(share > 0.04, `${b} covers only ${(share * 100).toFixed(1)}%`);
  }
});

test('the edge of the world is coast', () => {
  for (let i = 0; i < WORLD_SIZE; i++) {
    assert.equal(worldTile(world, i, 0)?.biome, 'COAST');
    assert.equal(worldTile(world, 0, i)?.biome, 'COAST');
    assert.equal(worldTile(world, WORLD_SIZE - 1, i)?.biome, 'COAST');
  }
});

test('one plot per cell, kept apart, and the official crypt at the center', () => {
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
      if (a !== b) assert.ok(Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) >= 3, `plots too close at ${a.x},${a.y}`);
    }
  }
});

test('encodeWorld and decodeWorld are inverses and decodeWorld rejects broken data', () => {
  const data = encodeWorld(world);
  assert.equal(data.biomes.length, WORLD_SIZE * WORLD_SIZE);
  assert.deepEqual(decodeWorld(data), world);
  assert.throws(() => decodeWorld({ ...data, biomes: data.biomes.slice(1) }));
  assert.throws(() => decodeWorld({ ...data, types: `X${data.types.slice(1)}` }));
});

test('worldTile returns null outside the world', () => {
  assert.equal(worldTile(world, -1, 0), null);
  assert.equal(worldTile(world, WORLD_SIZE, 0), null);
  assert.equal(worldTile(world, 1.5, 0), null);
});
