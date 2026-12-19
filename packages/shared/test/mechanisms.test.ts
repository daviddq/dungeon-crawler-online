import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  blocksSight,
  canMoveTo,
  createRng,
  DungeonSimulation,
  lintDungeon,
  MapValidationError,
  MOVING_WALL_MS,
  normalizeDungeonData,
  validateDungeonData,
  type DungeonMapData,
  type Entity,
} from '../src/index.ts';

/**
 * 9x5 room:
 *   #########
 *   #.......#   y=1
 *   #.......#   y=2
 *   #.......#   y=3
 *   #########
 */
function room(extra: Partial<DungeonMapData> = {}): DungeonMapData {
  return {
    version: 1,
    name: 'Test Room',
    width: 9,
    height: 5,
    rows: ['#########', '#.......#', '#.......#', '#.......#', '#########'],
    spawn: { x: 1, y: 2, facing: 'E' },
    exit: { x: 7, y: 2 },
    ...extra,
  };
}

const sim = (data: DungeonMapData) => new DungeonSimulation(data, { rng: createRng(7), now: 0 });

function place(p: Entity, x: number, y: number, facing: Entity['facing']) {
  p.x = x;
  p.y = y;
  p.facing = facing;
}

test('a door with "!plate" starts open and closes when the plate is stepped on', () => {
  const s = sim(room({
    plates: [{ id: 'trap', x: 3, y: 2, targetId: 'd', mode: 'LATCH' }],
    doors: [{ id: 'd', x: 5, y: 2, kind: 'PORTCULLIS', lockedBy: ['!trap'] }],
  }));
  assert.equal(s.map.doors.get('d')?.isOpen, true);
  assert.equal(s.snapshot().doors.d, true);
  const p = s.addPlayer('p', 'Ana', 'WARRIOR');
  place(p, 2, 2, 'E');
  s.handleCommand('p', { type: 'MOVE', dir: 'FORWARD' }, 1000);
  assert.equal(s.triggers.trap, true);
  assert.equal(s.map.doors.get('d')?.isOpen, false);
  // LATCH: it does not reopen when leaving.
  s.handleCommand('p', { type: 'MOVE', dir: 'BACKWARD' }, 2000);
  assert.equal(s.map.doors.get('d')?.isOpen, false);
});

test('a door can require two plates and several levers (and combinations with "!")', () => {
  const s = sim(room({
    levers: [
      { id: 'l1', x: 2, y: 0, face: 'S', targetId: 'd' },
      { id: 'l2', x: 3, y: 0, face: 'S', targetId: 'd' },
      { id: 'l3', x: 4, y: 0, face: 'S', targetId: 'd' },
    ],
    plates: [
      { id: 'p1', x: 2, y: 3, targetId: 'd', mode: 'LATCH' },
      { id: 'p2', x: 3, y: 3, targetId: 'd', mode: 'LATCH' },
    ],
    doors: [{ id: 'd', x: 6, y: 2, kind: 'DOOR', lockedBy: ['p1', 'p2', 'l1', 'l2', '!l3'] }],
  }));
  const p = s.addPlayer('p', 'Ana', 'WARRIOR');
  const pull = (x: number, t: number) => {
    place(p, x, 1, 'N');
    s.handleCommand('p', { type: 'INTERACT' }, t);
  };
  const stepOn = (x: number, t: number) => {
    place(p, x, 2, 'S');
    s.handleCommand('p', { type: 'MOVE', dir: 'FORWARD' }, t);
  };
  pull(2, 1000);
  pull(3, 2000);
  stepOn(2, 3000);
  assert.equal(s.map.doors.get('d')?.isOpen, false, 'one plate is missing');
  stepOn(3, 4000);
  assert.equal(s.map.doors.get('d')?.isOpen, true);
  pull(4, 5000); // l3 must be down
  assert.equal(s.map.doors.get('d')?.isOpen, false);
});

test('ANY logic: one condition is enough', () => {
  const s = sim(room({
    levers: [
      { id: 'l1', x: 2, y: 0, face: 'S', targetId: 'd' },
      { id: 'l2', x: 3, y: 0, face: 'S', targetId: 'd' },
    ],
    doors: [{ id: 'd', x: 6, y: 2, lockedBy: ['l1', 'l2'], logic: 'ANY' }],
  }));
  const p = s.addPlayer('p', 'Ana', 'WARRIOR');
  place(p, 3, 1, 'N');
  s.handleCommand('p', { type: 'INTERACT' }, 1000);
  assert.equal(s.map.doors.get('d')?.isOpen, true);
});

test('a timed lever returns by itself and closes the door', () => {
  const s = sim(room({
    levers: [{ id: 'l1', x: 2, y: 0, face: 'S', targetId: 'd', timer: 3 }],
    doors: [{ id: 'd', x: 6, y: 2, lockedBy: ['l1'] }],
  }));
  const p = s.addPlayer('p', 'Ana', 'WARRIOR');
  place(p, 2, 1, 'N');
  s.handleCommand('p', { type: 'INTERACT' }, 1000);
  assert.equal(s.map.doors.get('d')?.isOpen, true);
  assert.equal(s.snapshot().timers.l1, 4000);
  s.update(3900);
  assert.equal(s.triggers.l1, true);
  s.update(4000);
  assert.equal(s.triggers.l1, false);
  assert.equal(s.map.doors.get('d')?.isOpen, false);
});

test('a HOLD plate with a timer stays active for a few seconds after being released', () => {
  const s = sim(room({
    plates: [{ id: 'p1', x: 3, y: 2, targetId: 'd', mode: 'HOLD', timer: 2 }],
    doors: [{ id: 'd', x: 6, y: 2, lockedBy: ['p1'] }],
  }));
  const p = s.addPlayer('p', 'Ana', 'WARRIOR');
  place(p, 2, 2, 'E');
  s.handleCommand('p', { type: 'MOVE', dir: 'FORWARD' }, 1000);
  s.handleCommand('p', { type: 'MOVE', dir: 'BACKWARD' }, 1500);
  assert.equal(s.triggers.p1, true);
  s.update(3400);
  assert.equal(s.map.doors.get('d')?.isOpen, true);
  s.update(3600);
  assert.equal(s.triggers.p1, false);
  assert.equal(s.map.doors.get('d')?.isOpen, false);
});

test('keys: the lock requires the key of its color and consumes it', () => {
  const s = sim(room({
    items: [
      { id: 'k1', x: 2, y: 1, type: 'KEY', key: 'BLUE' },
      { id: 'g1', x: 3, y: 1, type: 'GOLD', amount: 40 },
    ],
    doors: [{ id: 'd', x: 5, y: 2, key: 'RED' }, { id: 'd2', x: 5, y: 1, key: 'BLUE' }],
  }));
  const p = s.addPlayer('p', 'Ana', 'WARRIOR');
  place(p, 4, 2, 'E');
  s.handleCommand('p', { type: 'INTERACT' }, 500);
  assert.equal(s.map.doors.get('d')?.isOpen, false, 'does not open without a key');
  place(p, 1, 1, 'E');
  s.handleCommand('p', { type: 'MOVE', dir: 'FORWARD' }, 1000); // picks up the blue key
  s.handleCommand('p', { type: 'MOVE', dir: 'FORWARD' }, 2000); // and the gold
  assert.equal(s.loot.keys.BLUE, 1);
  assert.equal(s.loot.gold, 40);
  assert.ok(s.snapshot().used.includes('k1'));
  place(p, 4, 2, 'E');
  s.handleCommand('p', { type: 'INTERACT' }, 2500);
  assert.equal(s.map.doors.get('d')?.isOpen, false, 'the blue key does not open the red lock');
  place(p, 4, 1, 'E');
  s.handleCommand('p', { type: 'INTERACT' }, 3000);
  assert.equal(s.map.doors.get('d2')?.isOpen, true);
  assert.equal(s.loot.keys.BLUE, 0);
  // Once opened with its key, it behaves like a normal door.
  s.handleCommand('p', { type: 'INTERACT' }, 3500);
  assert.equal(s.map.doors.get('d2')?.isOpen, false);
});

test('chests: they block the way and give their contents only once', () => {
  const s = sim(room({
    chests: [{ id: 'c1', x: 4, y: 2, facing: 'W', gold: 75, key: 'GOLD', potion: true }],
  }));
  const p = s.addPlayer('p', 'Ana', 'WARRIOR');
  assert.deepEqual(canMoveTo(s.map, s.entities, 4, 2), { ok: false, reason: 'OBJECT' });
  p.hp = 50;
  place(p, 3, 2, 'E');
  s.handleCommand('p', { type: 'INTERACT' }, 1000);
  assert.equal(s.loot.gold, 75);
  assert.equal(s.loot.keys.GOLD, 1);
  assert.equal(p.hp, 90);
  s.handleCommand('p', { type: 'INTERACT' }, 2000);
  assert.equal(s.loot.gold, 75, 'it does not open twice');
});

test('a potion on the floor is not used up at full health', () => {
  const s = sim(room({ items: [{ id: 'pot', x: 3, y: 2, type: 'POTION' }] }));
  const p = s.addPlayer('p', 'Ana', 'WARRIOR');
  place(p, 2, 2, 'E');
  s.handleCommand('p', { type: 'MOVE', dir: 'FORWARD' }, 1000);
  assert.ok(!s.used.has('pot'));
  s.handleCommand('p', { type: 'MOVE', dir: 'BACKWARD' }, 2000);
  p.hp = 10;
  s.handleCommand('p', { type: 'MOVE', dir: 'FORWARD' }, 3000);
  assert.ok(s.used.has('pot'));
  assert.equal(p.hp, 50);
});

test('the acolyte fires in a straight line; leaving the line dodges the ray', () => {
  const s = sim(room({ enemies: [{ id: 'c', type: 'CULTIST', x: 6, y: 2, facing: 'W' }] }));
  const p = s.addPlayer('p', 'Ana', 'WARRIOR');
  place(p, 2, 2, 'E'); // 4 tiles away, aligned
  let t = 0;
  let windup = false;
  for (; t < 6000 && !windup; t += 50) {
    s.update(t);
    windup = s.drainEvents().some((e) => e.type === 'WINDUP');
  }
  assert.ok(windup, 'it should wind up the ray');
  assert.equal(s.getEntity('c')?.x, 6, 'with a clear shot it does not approach');
  place(p, 2, 1, 'E'); // out of the line
  let projectile = false;
  for (let i = 0; i < 30; i++) {
    s.update((t += 50));
    if (s.drainEvents().some((e) => e.type === 'PROJECTILE')) projectile = true;
  }
  assert.ok(projectile);
  assert.equal(p.hp, p.maxHp);
});

test('the acolyte ray hits if you stay in the line, and chests give cover', () => {
  const s = sim(room({ enemies: [{ id: 'c', type: 'CULTIST', x: 6, y: 2, facing: 'W' }] }));
  const p = s.addPlayer('p', 'Ana', 'WARRIOR');
  place(p, 2, 2, 'E');
  for (let t = 0; t < 4000; t += 50) s.update(t);
  assert.ok(p.hp < p.maxHp);
  const covered = sim(room({
    enemies: [{ id: 'c', type: 'CULTIST', x: 6, y: 2, facing: 'W' }],
    chests: [{ id: 'cover', x: 4, y: 2, facing: 'E', gold: 1 }],
  }));
  const q = covered.addPlayer('q', 'Bea', 'WARRIOR');
  place(q, 2, 2, 'E');
  for (let t = 0; t < 1500; t += 50) covered.update(t);
  assert.equal(q.hp, q.maxHp);
});

test('defeating an enemy gives gold to the party', () => {
  const s = sim(room({ enemies: [{ id: 'r', type: 'RAT', x: 4, y: 2, facing: 'W' }] }));
  const p = s.addPlayer('p', 'Ana', 'WARRIOR');
  place(p, 3, 2, 'E');
  const rat = s.getEntity('r') as Entity;
  rat.hp = 1;
  s.handleCommand('p', { type: 'SKILL', skill: 'HEAVY_STRIKE' }, 1000);
  assert.equal(rat.alive, false);
  assert.equal(s.loot.gold, 1);
});

test('validateDungeonData rejects unknown types and normalize keeps the new fields', () => {
  assert.throws(() => validateDungeonData(room({ enemies: [{ id: 'x', type: 'DRAGON' as 'RAT', x: 3, y: 2, facing: 'N' }] })), MapValidationError);
  assert.throws(() => validateDungeonData(room({ items: [{ id: 'x', type: 'KEY', x: 3, y: 2 }] })), MapValidationError);
  assert.throws(() => validateDungeonData(room({ levers: [{ id: 'l', x: 2, y: 0, face: 'S', targetId: '', timer: 999 }] })), MapValidationError);
  const data = room({
    levers: [{ id: 'l', x: 2, y: 0, face: 'S', targetId: 'd', timer: 5 }],
    doors: [{ id: 'd', x: 5, y: 2, lockedBy: ['!l'], logic: 'ANY' }, { id: 'k', x: 5, y: 1, key: 'GREEN' }, { id: 'm', x: 5, y: 3, isOpen: true }],
    chests: [{ id: 'c', x: 3, y: 1, facing: 'S', gold: 10, key: 'GREEN', potion: true }],
    items: [{ id: 'g', x: 3, y: 3, type: 'GOLD', amount: 7 }],
    enemies: [{ id: 'o', type: 'OGRE', x: 6, y: 1, facing: 'W' }],
  });
  const n = normalizeDungeonData(validateDungeonData(data));
  assert.deepEqual(n.levers?.[0]?.timer, 5);
  assert.deepEqual(n.doors?.[0], { id: 'd', x: 5, y: 2, kind: 'DOOR', lockedBy: ['!l'], logic: 'ANY' });
  assert.deepEqual(n.doors?.[1], { id: 'k', x: 5, y: 1, kind: 'DOOR', key: 'GREEN' });
  assert.deepEqual(n.doors?.[2], { id: 'm', x: 5, y: 3, kind: 'DOOR', isOpen: true });
  assert.deepEqual(n.chests?.[0], { id: 'c', x: 3, y: 1, facing: 'S', gold: 10, key: 'GREEN', potion: true });
  assert.equal(n.enemies?.[0]?.type, 'OGRE');
  assert.deepEqual(lintDungeon(n).filter((i) => i.level === 'error'), []);
});

test('lint: locks without a key, mixed doors and an exit behind a lock', () => {
  // Wall at x=5 with the red door as the only way through; the key is on the other side.
  const walled = room({
    rows: ['#########', '#....#..#', '#.......#', '#....#..#', '#########'],
    doors: [{ id: 'd', x: 5, y: 2, key: 'RED', lockedBy: ['l'] }],
    levers: [{ id: 'l', x: 2, y: 0, face: 'S', targetId: 'd' }],
    items: [{ id: 'k', x: 6, y: 1, type: 'KEY', key: 'RED' }],
  });
  const issues = lintDungeon(walled);
  assert.ok(issues.some((i) => i.level === 'error' && i.message.includes('both a lock and mechanisms')));
  walled.doors = [{ id: 'd', x: 5, y: 2, key: 'RED' }];
  walled.levers = [];
  const msgs = lintDungeon(walled).map((i) => i.message);
  assert.ok(msgs.some((m) => m.includes('enough keys')), 'the key is behind its own lock');
  walled.items = [{ id: 'k', x: 2, y: 1, type: 'KEY', key: 'RED' }];
  assert.ok(!lintDungeon(walled).some((i) => i.message.includes('enough keys')));
  walled.items = [];
  assert.ok(lintDungeon(walled).some((i) => i.message.includes('Ruby locks')));
});

test('plates: "players only" ignores enemies and "enemies only" ignores players', () => {
  const s = sim(room({
    plates: [
      { id: 'pj', x: 3, y: 1, targetId: 'd1', by: 'PLAYERS' },
      { id: 'pe', x: 3, y: 3, targetId: 'd2', by: 'ENEMIES' },
    ],
    doors: [
      { id: 'd1', x: 6, y: 1, lockedBy: ['pj'] },
      { id: 'd2', x: 6, y: 3, lockedBy: ['pe'] },
    ],
    enemies: [{ id: 'e', type: 'RAT', x: 3, y: 1, facing: 'S' }],
  }));
  const p = s.addPlayer('p', 'Ana', 'WARRIOR');
  const rat = s.entities.find((e) => e.id === 'e')!;
  s.update(10);
  assert.equal(s.triggers.pj, false, 'the rat does not press the players plate');
  place(rat, 3, 3, 'N');
  place(p, 3, 1, 'S');
  s.update(20);
  assert.equal(s.triggers.pj, true);
  assert.equal(s.triggers.pe, true);
  assert.equal(s.map.doors.get('d2')?.isOpen, true);
  place(rat, 4, 3, 'N');
  place(p, 3, 3, 'N');
  s.update(30);
  assert.equal(s.triggers.pe, false, 'the player does not press the enemies plate');
  // validation and normalization
  const data = room({ plates: [{ id: 'x', x: 3, y: 2, targetId: 'd', by: 'NOBODY' as never }] });
  assert.throws(() => validateDungeonData(data), MapValidationError);
  const n = normalizeDungeonData(room({ plates: [{ id: 'x', x: 3, y: 2, targetId: 'd', by: 'ENEMIES' }, { id: 'y', x: 4, y: 2, targetId: 'd', by: 'ANY' }] }));
  assert.equal(n.plates?.[0]?.by, 'ENEMIES');
  assert.equal(n.plates?.[1]?.by, undefined);
  assert.ok(lintDungeon(n).some((i) => i.message.includes('for enemies only')));
});

test('moving wall: looks like a wall, cannot be opened by hand and recedes with its lever', () => {
  const s = sim(room({
    levers: [{ id: 'l1', x: 2, y: 0, face: 'S', targetId: 'w' }],
    plates: [{ id: 'pl', x: 3, y: 3, targetId: 'w2', mode: 'LATCH' }],
    doors: [
      { id: 'w', x: 5, y: 2, kind: 'WALL', lockedBy: ['l1'] },
      { id: 'w2', x: 6, y: 3, kind: 'WALL', lockedBy: ['!pl'] },
    ],
  }));
  assert.equal(s.map.doors.get('w')?.isOpen, false);
  assert.equal(blocksSight(s.map, 5, 2), true, 'blocks the view like a wall');
  const p = s.addPlayer('p', 'Ana', 'WARRIOR');
  // F in front of the wall: it does not open.
  place(p, 4, 2, 'E');
  s.drainEvents();
  s.handleCommand('p', { type: 'INTERACT' }, 500);
  assert.equal(s.map.doors.get('w')?.isOpen, false);
  assert.ok(s.drainEvents().some((e) => e.type === 'LOG' && e.text.includes('Just stone')));
  assert.equal(canMoveTo(s.map, s.entities, 5, 2).ok, false);
  // The lever moves it.
  place(p, 2, 1, 'N');
  s.handleCommand('p', { type: 'INTERACT' }, 1000);
  assert.equal(s.map.doors.get('w')?.isOpen, true);
  // While it recedes and sinks it still occupies the tile.
  assert.equal(canMoveTo(s.map, s.entities, 5, 2).ok, false);
  assert.equal(blocksSight(s.map, 5, 2), true);
  s.update(1000 + MOVING_WALL_MS - 1);
  assert.equal(canMoveTo(s.map, s.entities, 5, 2).ok, false);
  s.update(1000 + MOVING_WALL_MS);
  assert.equal(blocksSight(s.map, 5, 2), false);
  assert.equal(canMoveTo(s.map, s.entities, 5, 2).ok, true);
  assert.ok(s.drainEvents().some((e) => e.type === 'LOG' && e.text.includes('A wall recedes')));
  // With "!plate" it starts open and emerges when the plate is stepped on.
  assert.equal(s.map.doors.get('w2')?.isOpen, true);
  place(p, 3, 2, 'S');
  s.handleCommand('p', { type: 'MOVE', dir: 'FORWARD' }, 5000);
  assert.equal(s.map.doors.get('w2')?.isOpen, false);
});

test('moving wall: the direction is the map\'s, or away from its first open neighbor', () => {
  const s = sim(room({
    levers: [{ id: 'l1', x: 2, y: 0, face: 'S', targetId: 'w' }],
    doors: [
      { id: 'w', x: 5, y: 2, kind: 'WALL', lockedBy: ['l1'], slide: 'W' },
      { id: 'w2', x: 7, y: 1, kind: 'WALL', lockedBy: ['l1'] },
    ],
  }));
  assert.equal(s.map.doors.get('w')?.slide, 'W');
  // (7,1): north is wall and so is east; the first open neighbor is south.
  assert.equal(s.map.doors.get('w2')?.slide, 'N');
  assert.throws(() => validateDungeonData(room({ doors: [{ id: 'w', x: 5, y: 2, kind: 'WALL', slide: 'UP' as never }] })), MapValidationError);
  const n = normalizeDungeonData(room({ doors: [{ id: 'w', x: 5, y: 2, kind: 'WALL', slide: 'E' }, { id: 'd', x: 3, y: 2, slide: 'E' }] }));
  assert.equal(n.doors?.[0]?.slide, 'E');
  assert.equal(n.doors?.[1]?.slide, undefined, 'only moving walls store a direction');
});

test('moving wall: validation, normalization and lint', () => {
  assert.throws(() => validateDungeonData(room({ doors: [{ id: 'w', x: 5, y: 2, kind: 'WALL', key: 'RED' }] })), MapValidationError);
  assert.throws(() => validateDungeonData(room({ doors: [{ id: 'w', x: 5, y: 2, kind: 'ROCK' as never }] })), MapValidationError);
  const n = normalizeDungeonData(room({ doors: [{ id: 'w', x: 5, y: 2, kind: 'WALL', isOpen: true }] }));
  assert.equal(n.doors?.[0]?.kind, 'WALL');
  assert.equal(n.doors?.[0]?.isOpen, undefined, 'a wall with no links does not start open');
  assert.ok(lintDungeon(n).some((i) => i.level === 'warning' && i.message.includes('will never move')));
  const s = sim(room({ doors: [{ id: 'w', x: 5, y: 2, kind: 'WALL', isOpen: true }] }));
  assert.equal(s.map.doors.get('w')?.isOpen, false);
});
