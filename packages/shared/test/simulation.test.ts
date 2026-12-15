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

test('el mapa de prueba es 12x12 y válido', () => {
  const map = parseDungeon(TEST_DUNGEON);
  assert.equal(map.width, 12);
  assert.equal(map.height, 12);
  assert.deepEqual(map.plateIds.sort(), ['plate1', 'plate2']);
  assert.equal(map.doors.get('gate1')?.kind, 'PORTCULLIS');
});

test('canMoveTo bloquea muros, fosos, puertas cerradas y casillas ocupadas', () => {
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

test('dos jugadores no comparten casilla', () => {
  const sim = newSim();
  const a = sim.addPlayer('a', 'A', 'WARRIOR');
  const b = sim.addPlayer('b', 'B', 'MAGE');
  assert.notDeepEqual([a.x, a.y], [b.x, b.y]);
});

test('la palanca abre la puerta vinculada', () => {
  const sim = newSim();
  const p = sim.addPlayer('p1', 'Ana', 'WARRIOR');
  p.x = 1; p.y = 2; p.facing = 'W';
  sim.handleCommand('p1', { type: 'INTERACT' }, 100);
  assert.equal(sim.triggers.lever1, true);
  assert.equal(sim.map.doors.get('door1')?.isOpen, true);
});

test('las dos placas (LATCH) abren la reja', () => {
  const sim = newSim();
  const p = sim.addPlayer('p1', 'Ana', 'WARRIOR');
  // Pisar placa 1 (1,10) entrando desde (1,9) mirando al sur.
  p.x = 1; p.y = 9; p.facing = 'S';
  sim.handleCommand('p1', { type: 'MOVE', dir: 'FORWARD' }, 1000);
  assert.equal(sim.triggers.plate1, true);
  assert.equal(sim.map.doors.get('gate1')?.isOpen, false);
  // Placa 2 (8,7) entrando desde (9,7) mirando al oeste.
  p.x = 9; p.y = 7; p.facing = 'W';
  sim.handleCommand('p1', { type: 'MOVE', dir: 'FORWARD' }, 2000);
  assert.equal(sim.triggers.plate2, true);
  assert.equal(sim.map.doors.get('gate1')?.isOpen, true);
});

test('el enemigo telegrafía y golpea la casilla frontal; esquivar evita el daño', () => {
  const sim = newSim();
  const p = sim.addPlayer('p1', 'Ana', 'WARRIOR');
  p.x = 6; p.y = 5; p.facing = 'E'; // adyacente al esqueleto (7,5)
  let t = 0;
  let windup = false;
  for (; t < 5000 && !windup; t += 50) {
    sim.update(t);
    windup = sim.drainEvents().some((e) => e.type === 'WINDUP');
  }
  assert.ok(windup, 'debería preparar un ataque');
  // Esquivar: salir de la casilla antes del golpe.
  p.x = 6; p.y = 4;
  for (let i = 0; i < 30; i++) sim.update((t += 50));
  const hpAfterDodge = p.hp;
  assert.equal(hpAfterDodge, p.maxHp);
});

test('un jugador ausente (sin conexión) no atrae ni recibe ataques, y al volver sí', () => {
  const sim = newSim();
  const p = sim.addPlayer('p1', 'Ana', 'WARRIOR');
  p.x = 6; p.y = 5; p.facing = 'E'; // adyacente al esqueleto (7,5)
  sim.setPlayerAway('p1', true);
  assert.equal(p.away, true);
  assert.ok(sim.drainEvents().some((e) => e.type === 'LOG' && e.text === 'Ana ha perdido la conexión.'));
  let t = 0;
  for (; t < 5000; t += 50) sim.update(t);
  const events = sim.drainEvents();
  assert.ok(!events.some((e) => e.type === 'WINDUP'), 'no debería atacar a un ausente');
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
  assert.ok(windup, 'al volver, el esqueleto lo ataca');
});

test('un jugador que se desconecta en pleno ataque deja de ser el objetivo', () => {
  const sim = newSim();
  const p = sim.addPlayer('p1', 'Ana', 'WARRIOR');
  p.x = 6; p.y = 5; p.facing = 'E';
  let t = 0;
  for (; t < 5000 && !sim.drainEvents().some((e) => e.type === 'WINDUP'); t += 50) sim.update(t);
  sim.setPlayerAway('p1', true);
  for (let i = 0; i < 40; i++) sim.update((t += 50));
  assert.equal(p.hp, p.maxHp, 'el golpe preparado se cancela');
});

test('los enfriamientos (GCD y por habilidad) se respetan', () => {
  const sim = newSim();
  const p = sim.addPlayer('p1', 'Ana', 'WARRIOR');
  sim.handleCommand('p1', { type: 'SKILL', skill: 'BLOCK' }, 1000);
  const firstBlock = p.blockUntil;
  assert.ok(firstBlock > 1000);
  sim.handleCommand('p1', { type: 'SKILL', skill: 'BLOCK' }, 1500);
  assert.equal(p.blockUntil, firstBlock, 'no debería reactivarse en enfriamiento');
  assert.ok(p.cooldownUntil > 1000);
});

test('parseClientMessage rechaza mensajes inválidos', () => {
  assert.equal(parseClientMessage('{"type":"MOVE","dir":"UP"}'), null);
  assert.equal(parseClientMessage('nope'), null);
  assert.deepEqual(parseClientMessage({ type: 'TURN', dir: 'LEFT' }), { type: 'TURN', dir: 'LEFT' });
});

test('parseClientMessage: JOIN con grupo nuevo, código normalizado o inválido', () => {
  const join = (party: unknown) => {
    const m = parseClientMessage({ type: 'JOIN', name: 'Ana', characterClass: 'MAGE', protocol: 3, party });
    return m?.type === 'JOIN' ? m.party : 'no es JOIN';
  };
  assert.equal(join('new'), 'new');
  assert.equal(join(' abc-234 '), 'ABC234');
  assert.equal(join('ABC1O4'), undefined, 'sin 0/O ni 1/I');
  assert.equal(join('ABCDEFG'), undefined);
  assert.equal(join(42), undefined);
  assert.equal(normalizePartyCode('k7m2qx'), 'K7M2QX');
});

test('parseClientMessage: JOIN con token de reanudación', () => {
  const resume = 'a'.repeat(43);
  const ok = parseClientMessage({ type: 'JOIN', name: 'Ana', characterClass: 'MAGE', protocol: 3, resume });
  assert.equal(ok?.type === 'JOIN' && ok.resume, resume);
  const bad = parseClientMessage({ type: 'JOIN', name: 'Ana', characterClass: 'MAGE', protocol: 3, resume: 'corto' });
  assert.equal(bad?.type === 'JOIN' && bad.resume, undefined);
});

test('lintDungeon acepta el mapa de prueba y detecta errores', () => {
  assert.deepEqual(lintDungeon(TEST_DUNGEON).filter((i) => i.level === 'error'), []);
  const broken = structuredClone(TEST_DUNGEON);
  broken.doors = [{ id: 'door1', x: 3, y: 3, lockedBy: ['nope'] }];
  broken.exit = { x: 0, y: 0 };
  const errors = lintDungeon(broken).filter((i) => i.level === 'error').map((i) => i.message);
  assert.ok(errors.some((m) => m.includes('"nope"')));
  assert.ok(errors.some((m) => m.includes('salida debe estar sobre suelo')));
  const walled = structuredClone(TEST_DUNGEON);
  walled.rows = walled.rows.map((r, y) => (y === 9 ? r.slice(0, 7) + '#' + r.slice(8) : r)); // tapia la reja
  walled.doors = (walled.doors ?? []).filter((dd) => dd.id !== 'gate1');
  assert.ok(lintDungeon(walled).some((i) => i.message.includes('no es alcanzable')));
});
