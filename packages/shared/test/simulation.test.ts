import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canMoveTo,
  createRng,
  DungeonSimulation,
  lintDungeon,
  normalizePartyCode,
  parseClientMessage,
  parseDungeon,
  TEST_DUNGEON,
  type Entity,
} from '../src/index.ts';

const newSim = () => new DungeonSimulation(TEST_DUNGEON, { rng: createRng(42), now: 0 });

test('the test map is 12x12 and valid', () => {
  const map = parseDungeon(TEST_DUNGEON);
  assert.equal(map.width, 12);
  assert.equal(map.height, 12);
  assert.deepEqual(map.plateIds.sort(), ['plate1', 'plate2']);
  assert.equal(map.doors.get('gate1')?.kind, 'PORTCULLIS');
});

test('canMoveTo blocks walls, pits, closed doors and occupied tiles', () => {
  const map = parseDungeon(TEST_DUNGEON);
  const ents: Entity[] = [];
  assert.deepEqual(canMoveTo(map, ents, 0, 0), { ok: false, reason: 'WALL' });
  assert.deepEqual(canMoveTo(map, ents, 6, 2), { ok: false, reason: 'PIT' });
  assert.deepEqual(canMoveTo(map, ents, 3, 3), { ok: false, reason: 'DOOR_CLOSED' });
  assert.deepEqual(canMoveTo(map, ents, -1, 3), { ok: false, reason: 'OUT_OF_BOUNDS' });
  assert.deepEqual(canMoveTo(map, ents, 1, 1), { ok: true });
  const sim = newSim();
  sim.addPlayer('p1', 'Ana', 'WARRIOR');
  assert.deepEqual(canMoveTo(sim.map, sim.entities, 1, 1), { ok: false, reason: 'OCCUPIED' });
  assert.deepEqual(canMoveTo(sim.map, sim.entities, 1, 1, 'p1'), { ok: true });
});

test('two players do not share a tile', () => {
  const sim = newSim();
  const a = sim.addPlayer('a', 'A', 'WARRIOR');
  const b = sim.addPlayer('b', 'B', 'MAGE');
  assert.notDeepEqual([a.x, a.y], [b.x, b.y]);
});

test('the lever opens the linked door', () => {
  const sim = newSim();
  const p = sim.addPlayer('p1', 'Ana', 'WARRIOR');
  p.x = 1; p.y = 2; p.facing = 'W';
  sim.handleCommand('p1', { type: 'INTERACT' }, 100);
  assert.equal(sim.triggers.lever1, true);
  assert.equal(sim.map.doors.get('door1')?.isOpen, true);
});

test('the two plates (LATCH) open the portcullis', () => {
  const sim = newSim();
  const p = sim.addPlayer('p1', 'Ana', 'WARRIOR');
  // Step on plate 1 (1,10) entering from (1,9) facing south.
  p.x = 1; p.y = 9; p.facing = 'S';
  sim.handleCommand('p1', { type: 'MOVE', dir: 'FORWARD' }, 1000);
  assert.equal(sim.triggers.plate1, true);
  assert.equal(sim.map.doors.get('gate1')?.isOpen, false);
  // Plate 2 (8,7) entering from (9,7) facing west.
  p.x = 9; p.y = 7; p.facing = 'W';
  sim.handleCommand('p1', { type: 'MOVE', dir: 'FORWARD' }, 2000);
  assert.equal(sim.triggers.plate2, true);
  assert.equal(sim.map.doors.get('gate1')?.isOpen, true);
});

test('the enemy telegraphs and hits the front tile; dodging avoids the damage', () => {
  const sim = newSim();
  const p = sim.addPlayer('p1', 'Ana', 'WARRIOR');
  p.x = 6; p.y = 5; p.facing = 'E'; // adjacent to the skeleton (7,5)
  let t = 0;
  let windup = false;
  for (; t < 5000 && !windup; t += 50) {
    sim.update(t);
    windup = sim.drainEvents().some((e) => e.type === 'WINDUP');
  }
  assert.ok(windup, 'it should wind up an attack');
  // Dodge: leave the tile before the strike.
  p.x = 6; p.y = 4;
  for (let i = 0; i < 30; i++) sim.update((t += 50));
  const hpAfterDodge = p.hp;
  assert.equal(hpAfterDodge, p.maxHp);
});

test('an absent (disconnected) player neither attracts nor receives attacks, and does again on return', () => {
  const sim = newSim();
  const p = sim.addPlayer('p1', 'Ana', 'WARRIOR');
  p.x = 6; p.y = 5; p.facing = 'E'; // adjacent to the skeleton (7,5)
  sim.setPlayerAway('p1', true);
  assert.equal(p.away, true);
  assert.ok(sim.drainEvents().some((e) => e.type === 'LOG' && e.text === 'Ana lost the connection.'));
  let t = 0;
  for (; t < 5000; t += 50) sim.update(t);
  const events = sim.drainEvents();
  assert.ok(!events.some((e) => e.type === 'WINDUP'), 'it should not attack an absent player');
  assert.equal(p.hp, p.maxHp);
  const skeleton = sim.entities.find((e) => e.kind === 'ENEMY' && e.x === 7 && e.y === 5);
  assert.equal(skeleton?.ai?.targetId, null);

  sim.setPlayerAway('p1', false);
  assert.equal(p.away, undefined);
  let windup = false;
  for (const end = t + 5000; t < end && !windup; t += 50) {
    sim.update(t);
    windup = sim.drainEvents().some((e) => e.type === 'WINDUP');
  }
  assert.ok(windup, 'on return, the skeleton attacks them');
});

test('a player who disconnects mid-attack stops being the target', () => {
  const sim = newSim();
  const p = sim.addPlayer('p1', 'Ana', 'WARRIOR');
  p.x = 6; p.y = 5; p.facing = 'E';
  let t = 0;
  for (; t < 5000 && !sim.drainEvents().some((e) => e.type === 'WINDUP'); t += 50) sim.update(t);
  sim.setPlayerAway('p1', true);
  for (let i = 0; i < 40; i++) sim.update((t += 50));
  assert.equal(p.hp, p.maxHp, 'the wound-up strike is cancelled');
});

test('parseClientMessage rejects invalid messages', () => {
  assert.equal(parseClientMessage('{"type":"MOVE","dir":"UP"}'), null);
  assert.equal(parseClientMessage('nope'), null);
  assert.deepEqual(parseClientMessage({ type: 'TURN', dir: 'LEFT' }), { type: 'TURN', dir: 'LEFT' });
});

test('parseClientMessage: JOIN with a new party, a normalized code or an invalid one', () => {
  const join = (party: unknown) => {
    const m = parseClientMessage({ type: 'JOIN', name: 'Ana', characterClass: 'MAGE', protocol: 3, party });
    return m?.type === 'JOIN' ? m.party : 'not a JOIN';
  };
  assert.equal(join('new'), 'new');
  assert.equal(join(' abc-234 '), 'ABC234');
  assert.equal(join('ABC1O4'), undefined, 'no 0/O or 1/I');
  assert.equal(join('ABCDEFG'), undefined);
  assert.equal(join(42), undefined);
  assert.equal(normalizePartyCode('k7m2qx'), 'K7M2QX');
});

test('parseClientMessage: JOIN with a resume token', () => {
  const resume = 'a'.repeat(43);
  const ok = parseClientMessage({ type: 'JOIN', name: 'Ana', characterClass: 'MAGE', protocol: 3, resume });
  assert.equal(ok?.type === 'JOIN' && ok.resume, resume);
  const bad = parseClientMessage({ type: 'JOIN', name: 'Ana', characterClass: 'MAGE', protocol: 3, resume: 'short' });
  assert.equal(bad?.type === 'JOIN' && bad.resume, undefined);
});

test('lintDungeon accepts the test map and detects errors', () => {
  assert.deepEqual(lintDungeon(TEST_DUNGEON).filter((i) => i.level === 'error'), []);
  const broken = structuredClone(TEST_DUNGEON);
  broken.doors = [{ id: 'door1', x: 3, y: 3, lockedBy: ['nope'] }];
  broken.exit = { x: 0, y: 0 };
  const errors = lintDungeon(broken).filter((i) => i.level === 'error').map((i) => i.message);
  assert.ok(errors.some((m) => m.includes('"nope"')));
  assert.ok(errors.some((m) => m.includes('exit must be on a floor tile')));
  const walled = structuredClone(TEST_DUNGEON);
  walled.rows = walled.rows.map((r, y) => (y === 9 ? r.slice(0, 7) + '#' + r.slice(8) : r)); // walls up the portcullis
  walled.doors = (walled.doors ?? []).filter((dd) => dd.id !== 'gate1');
  assert.ok(lintDungeon(walled).some((i) => i.message.includes('is not reachable')));
});
