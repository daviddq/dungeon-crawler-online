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
 * Pasillo de 9x5:
 *   #########
 *   #.......#   y=1
 *   #.......#   y=2
 *   #.......#   y=3
 *   #########
 */
function room(extra: Partial<DungeonMapData> = {}): DungeonMapData {
  return {
    version: 1,
    name: 'Sala de pruebas',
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

test('una puerta con "!placa" empieza abierta y se cierra al pisar la placa', () => {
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
  // LATCH: no se vuelve a abrir al salir.
  s.handleCommand('p', { type: 'MOVE', dir: 'BACKWARD' }, 2000);
  assert.equal(s.map.doors.get('d')?.isOpen, false);
});

test('una puerta puede exigir dos placas y varias palancas (y combinaciones con "!")', () => {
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
  assert.equal(s.map.doors.get('d')?.isOpen, false, 'falta una placa');
  stepOn(3, 4000);
  assert.equal(s.map.doors.get('d')?.isOpen, true);
  pull(4, 5000); // l3 debe estar abajo
  assert.equal(s.map.doors.get('d')?.isOpen, false);
});

test('lógica ANY: basta con una condición', () => {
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

test('una palanca temporizada vuelve sola y cierra la puerta', () => {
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

test('una placa HOLD con temporizador sigue activa unos segundos tras soltarla', () => {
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

test('llaves: la cerradura exige la llave de su color y la gasta', () => {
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
  assert.equal(s.map.doors.get('d')?.isOpen, false, 'sin llave no abre');
  place(p, 1, 1, 'E');
  s.handleCommand('p', { type: 'MOVE', dir: 'FORWARD' }, 1000); // recoge la llave azul
  s.handleCommand('p', { type: 'MOVE', dir: 'FORWARD' }, 2000); // y el oro
  assert.equal(s.loot.keys.BLUE, 1);
  assert.equal(s.loot.gold, 40);
  assert.ok(s.snapshot().used.includes('k1'));
  place(p, 4, 2, 'E');
  s.handleCommand('p', { type: 'INTERACT' }, 2500);
  assert.equal(s.map.doors.get('d')?.isOpen, false, 'la azul no abre la roja');
  place(p, 4, 1, 'E');
  s.handleCommand('p', { type: 'INTERACT' }, 3000);
  assert.equal(s.map.doors.get('d2')?.isOpen, true);
  assert.equal(s.loot.keys.BLUE, 0);
  // Ya abierta con su llave, se maneja como una puerta normal.
  s.handleCommand('p', { type: 'INTERACT' }, 3500);
  assert.equal(s.map.doors.get('d2')?.isOpen, false);
});

test('cofres: bloquean el paso y dan su contenido una sola vez', () => {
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
  assert.equal(s.loot.gold, 75, 'no se abre dos veces');
});

test('una poción del suelo no se gasta con la salud al máximo', () => {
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

test('el acólito dispara en línea recta; salir de la línea esquiva el rayo', () => {
  const s = sim(room({ enemies: [{ id: 'c', type: 'CULTIST', x: 6, y: 2, facing: 'W' }] }));
  const p = s.addPlayer('p', 'Ana', 'WARRIOR');
  place(p, 2, 2, 'E'); // a 4 casillas, alineado
  let t = 0;
  let windup = false;
  for (; t < 6000 && !windup; t += 50) {
    s.update(t);
    windup = s.drainEvents().some((e) => e.type === 'WINDUP');
  }
  assert.ok(windup, 'debería preparar el rayo');
  assert.equal(s.getEntity('c')?.x, 6, 'con tiro limpio no se acerca');
  place(p, 2, 1, 'E'); // fuera de la línea
  let projectile = false;
  for (let i = 0; i < 30; i++) {
    s.update((t += 50));
    if (s.drainEvents().some((e) => e.type === 'PROJECTILE')) projectile = true;
  }
  assert.ok(projectile);
  assert.equal(p.hp, p.maxHp);
});

test('el rayo del acólito impacta si sigues en la línea, y los cofres cubren', () => {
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

test('derrotar a un enemigo da oro al grupo', () => {
  const s = sim(room({ enemies: [{ id: 'r', type: 'RAT', x: 4, y: 2, facing: 'W' }] }));
  const p = s.addPlayer('p', 'Ana', 'WARRIOR');
  place(p, 3, 2, 'E');
  const rat = s.getEntity('r') as Entity;
  rat.hp = 1;
  s.handleCommand('p', { type: 'SKILL', skill: 'HEAVY_STRIKE' }, 1000);
  assert.equal(rat.alive, false);
  assert.equal(s.loot.gold, 1);
});

test('validateDungeonData rechaza tipos desconocidos y normalize conserva lo nuevo', () => {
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

test('lint: cerraduras sin llave, puertas mixtas y salida tras una cerradura', () => {
  // Pared en x=5 con la puerta roja como único paso; la llave está al otro lado.
  const walled = room({
    rows: ['#########', '#....#..#', '#.......#', '#....#..#', '#########'],
    doors: [{ id: 'd', x: 5, y: 2, key: 'RED', lockedBy: ['l'] }],
    levers: [{ id: 'l', x: 2, y: 0, face: 'S', targetId: 'd' }],
    items: [{ id: 'k', x: 6, y: 1, type: 'KEY', key: 'RED' }],
  });
  const issues = lintDungeon(walled);
  assert.ok(issues.some((i) => i.level === 'error' && i.message.includes('cerradura y mecanismos')));
  walled.doors = [{ id: 'd', x: 5, y: 2, key: 'RED' }];
  walled.levers = [];
  const msgs = lintDungeon(walled).map((i) => i.message);
  assert.ok(msgs.some((m) => m.includes('llaves suficientes')), 'la llave está detrás de su propia cerradura');
  walled.items = [{ id: 'k', x: 2, y: 1, type: 'KEY', key: 'RED' }];
  assert.ok(!lintDungeon(walled).some((i) => i.message.includes('llaves suficientes')));
  walled.items = [];
  assert.ok(lintDungeon(walled).some((i) => i.message.includes('Cerraduras de rubí')));
});

test('placas: "solo jugadores" ignora a los enemigos y "solo enemigos" a los jugadores', () => {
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
  assert.equal(s.triggers.pj, false, 'la rata no hunde la placa de jugadores');
  place(rat, 3, 3, 'N');
  place(p, 3, 1, 'S');
  s.update(20);
  assert.equal(s.triggers.pj, true);
  assert.equal(s.triggers.pe, true);
  assert.equal(s.map.doors.get('d2')?.isOpen, true);
  place(rat, 4, 3, 'N');
  place(p, 3, 3, 'N');
  s.update(30);
  assert.equal(s.triggers.pe, false, 'el jugador no hunde la placa de enemigos');
  // validación y normalización
  const data = room({ plates: [{ id: 'x', x: 3, y: 2, targetId: 'd', by: 'NOBODY' as never }] });
  assert.throws(() => validateDungeonData(data), MapValidationError);
  const n = normalizeDungeonData(room({ plates: [{ id: 'x', x: 3, y: 2, targetId: 'd', by: 'ENEMIES' }, { id: 'y', x: 4, y: 2, targetId: 'd', by: 'ANY' }] }));
  assert.equal(n.plates?.[0]?.by, 'ENEMIES');
  assert.equal(n.plates?.[1]?.by, undefined);
  assert.ok(lintDungeon(n).some((i) => i.message.includes('solo para enemigos')));
});

test('muro móvil: parece un muro, no se abre a mano y retrocede con su palanca', () => {
  const s = sim(room({
    levers: [{ id: 'l1', x: 2, y: 0, face: 'S', targetId: 'w' }],
    plates: [{ id: 'pl', x: 3, y: 3, targetId: 'w2', mode: 'LATCH' }],
    doors: [
      { id: 'w', x: 5, y: 2, kind: 'WALL', lockedBy: ['l1'] },
      { id: 'w2', x: 6, y: 3, kind: 'WALL', lockedBy: ['!pl'] },
    ],
  }));
  assert.equal(s.map.doors.get('w')?.isOpen, false);
  assert.equal(blocksSight(s.map, 5, 2), true, 'tapa la vista como un muro');
  const p = s.addPlayer('p', 'Ana', 'WARRIOR');
  // F delante del muro: no se abre.
  place(p, 4, 2, 'E');
  s.drainEvents();
  s.handleCommand('p', { type: 'INTERACT' }, 500);
  assert.equal(s.map.doors.get('w')?.isOpen, false);
  assert.ok(s.drainEvents().some((e) => e.type === 'LOG' && e.text.includes('Solo es piedra')));
  assert.equal(canMoveTo(s.map, s.entities, 5, 2).ok, false);
  // La palanca lo mueve.
  place(p, 2, 1, 'N');
  s.handleCommand('p', { type: 'INTERACT' }, 1000);
  assert.equal(s.map.doors.get('w')?.isOpen, true);
  // Mientras retrocede y se hunde sigue ocupando la casilla.
  assert.equal(canMoveTo(s.map, s.entities, 5, 2).ok, false);
  assert.equal(blocksSight(s.map, 5, 2), true);
  s.update(1000 + MOVING_WALL_MS - 1);
  assert.equal(canMoveTo(s.map, s.entities, 5, 2).ok, false);
  s.update(1000 + MOVING_WALL_MS);
  assert.equal(blocksSight(s.map, 5, 2), false);
  assert.equal(canMoveTo(s.map, s.entities, 5, 2).ok, true);
  assert.ok(s.drainEvents().some((e) => e.type === 'LOG' && e.text.includes('Un muro retrocede')));
  // Con "!placa" empieza abierto y emerge al pisarla.
  assert.equal(s.map.doors.get('w2')?.isOpen, true);
  place(p, 3, 2, 'S');
  s.handleCommand('p', { type: 'MOVE', dir: 'FORWARD' }, 5000);
  assert.equal(s.map.doors.get('w2')?.isOpen, false);
});

test('muro móvil: la dirección es la del mapa, o lejos de su primer vecino abierto', () => {
  const s = sim(room({
    levers: [{ id: 'l1', x: 2, y: 0, face: 'S', targetId: 'w' }],
    doors: [
      { id: 'w', x: 5, y: 2, kind: 'WALL', lockedBy: ['l1'], slide: 'W' },
      { id: 'w2', x: 7, y: 1, kind: 'WALL', lockedBy: ['l1'] },
    ],
  }));
  assert.equal(s.map.doors.get('w')?.slide, 'W');
  // (7,1): el norte es muro y el este también; el primer vecino abierto es el sur.
  assert.equal(s.map.doors.get('w2')?.slide, 'N');
  assert.throws(() => validateDungeonData(room({ doors: [{ id: 'w', x: 5, y: 2, kind: 'WALL', slide: 'UP' as never }] })), MapValidationError);
  const n = normalizeDungeonData(room({ doors: [{ id: 'w', x: 5, y: 2, kind: 'WALL', slide: 'E' }, { id: 'd', x: 3, y: 2, slide: 'E' }] }));
  assert.equal(n.doors?.[0]?.slide, 'E');
  assert.equal(n.doors?.[1]?.slide, undefined, 'solo los muros móviles guardan dirección');
});

test('muro móvil: validación, normalización y lint', () => {
  assert.throws(() => validateDungeonData(room({ doors: [{ id: 'w', x: 5, y: 2, kind: 'WALL', key: 'RED' }] })), MapValidationError);
  assert.throws(() => validateDungeonData(room({ doors: [{ id: 'w', x: 5, y: 2, kind: 'ROCK' as never }] })), MapValidationError);
  const n = normalizeDungeonData(room({ doors: [{ id: 'w', x: 5, y: 2, kind: 'WALL', isOpen: true }] }));
  assert.equal(n.doors?.[0]?.kind, 'WALL');
  assert.equal(n.doors?.[0]?.isOpen, undefined, 'un muro sin enlaces no empieza abierto');
  assert.ok(lintDungeon(n).some((i) => i.level === 'warning' && i.message.includes('nunca se moverá')));
  const s = sim(room({ doors: [{ id: 'w', x: 5, y: 2, kind: 'WALL', isOpen: true }] }));
  assert.equal(s.map.doors.get('w')?.isOpen, false);
});
