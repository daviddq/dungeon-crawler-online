import { test } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import type { WebSocket } from 'ws';
import { TEST_DUNGEON, type ServerMessage } from '@dungeon/shared';
import { Room } from '../src/Room.ts';

/** WebSocket falso que guarda lo que recibe y si se cerró. */
function fakeWs() {
  const sent: ServerMessage[] = [];
  const ws = {
    readyState: 1,
    OPEN: 1,
    closed: null as number | null,
    send: (data: string) => void sent.push(JSON.parse(data) as ServerMessage),
    close(code: number) {
      this.closed = code;
      this.readyState = 3;
    },
  };
  return { ws, socket: ws as unknown as WebSocket, sent };
}

type Welcome = Extract<ServerMessage, { type: 'WELCOME' }>;
const welcomeOf = (sent: ServerMessage[]) => sent.filter((m): m is Welcome => m.type === 'WELCOME').at(-1) as Welcome;
const info = { dungeonId: null, validationRun: false };

const logs = (sent: ServerMessage[]) =>
  sent.flatMap((m) => (m.type === 'EVENTS' ? m.events.flatMap((e) => (e.type === 'LOG' ? [e.text] : [])) : []));

test('expulsa al jugador inactivo con un ERROR y avisa a los demás', () => {
  const idleMs = 15 * 60_000;
  let now = 1_000;
  const room = new Room('main', TEST_DUNGEON, 4, { dungeonId: null, validationRun: false }, {}, { idleMs, clock: () => now });
  const ghost = fakeWs();
  const active = fakeWs();
  room.join(ghost.socket, 'Perraco', 'WARRIOR', null);
  room.join(active.socket, 'Ana', 'MAGE', null);

  now += idleMs - 1_000;
  room.kickIdle(now);
  assert.equal(room.size, 2, 'aún no ha pasado el tiempo');

  room.handle(active.socket, { type: 'TURN', dir: 'LEFT' }); // Ana juega
  now += 2_000;
  room.kickIdle(now);
  assert.equal(room.size, 1);
  assert.equal(ghost.ws.closed, 4001);
  assert.ok(ghost.sent.some((m) => m.type === 'ERROR'), 'el ERROR evita que el cliente se reconecte');
  assert.match(logs(ghost.sent).join('\n'), /Desconectado por inactividad \(15 min sin jugar\)/);
  assert.match(logs(active.sent).join('\n'), /Perraco se ha desconectado por inactividad/);

  room.disconnect(active.socket, 1000); // vacía la sala y para su temporizador
  assert.equal(room.size, 0);
});

test('con idleMs 0 nunca expulsa', () => {
  const room = new Room('main', TEST_DUNGEON, 4, { dungeonId: null, validationRun: false }, {}, { idleMs: 0 });
  const p = fakeWs();
  room.join(p.socket, 'Bram', 'RANGER', null);
  room.kickIdle(performance.now() + 24 * 3600_000);
  assert.equal(room.size, 1);
  room.disconnect(p.socket, 1000);
});

test('un corte deja al jugador ausente y el token de reanudación lo recupera en su sitio', () => {
  let now = 0;
  const room = new Room('main', TEST_DUNGEON, 4, info, {}, { reconnectGraceMs: 60_000, clock: () => now });
  const ana = fakeWs();
  const other = fakeWs();
  const id = room.join(ana.socket, 'Ana', 'MAGE', null);
  room.join(other.socket, 'Bram', 'WARRIOR', null);
  const first = welcomeOf(ana.sent);
  assert.equal(first.resumed, false);
  assert.match(first.resumeToken, /^[A-Za-z0-9_-]{20,100}$/);
  const facingBefore = first.snapshot.entities.find((e) => e.id === id)?.facing;
  room.handle(ana.socket, { type: 'TURN', dir: 'LEFT' });
  const turned = ana.sent.filter((m) => m.type === 'STATE').at(-1);
  const facing = turned?.type === 'STATE' ? turned.snapshot.entities.find((e) => e.id === id)?.facing : undefined;
  assert.notEqual(facing, facingBefore);

  room.disconnect(ana.socket, 1006);
  assert.equal(room.size, 2, 'su plaza sigue ocupada');
  assert.equal(room.connectedCount, 1);
  assert.match(logs(other.sent).join('\n'), /Ana ha perdido la conexión/);
  const lastState = other.sent.filter((m) => m.type === 'STATE').at(-1);
  assert.equal(lastState?.type === 'STATE' && lastState.snapshot.entities.find((e) => e.id === id)?.away, true);

  now += 30_000;
  room.expireAway(now);
  const back = fakeWs();
  assert.equal(room.resume(back.socket, 'x'.repeat(32), null), null, 'un token desconocido no reanuda');
  assert.equal(room.resume(back.socket, first.resumeToken, null), id);
  const again = welcomeOf(back.sent);
  assert.equal(again.resumed, true);
  assert.equal(again.playerId, id);
  const me = again.snapshot.entities.find((e) => e.id === id);
  assert.equal(me?.facing, facing, 'conserva su estado (se había girado)');
  assert.equal(me?.away, undefined);
  assert.equal(room.connectedCount, 2);
  assert.match(logs(other.sent).join('\n'), /Ana ha vuelto/);

  room.disconnect(back.socket, 1000);
  room.disconnect(other.socket, 1000);
  assert.equal(room.size, 0);
});

test('un ausente que no vuelve a tiempo sale de la sala y libera la plaza', () => {
  let now = 0;
  let emptied = 0;
  const room = new Room('d:x', TEST_DUNGEON, 4, info, { onEmpty: () => emptied++ }, { reconnectGraceMs: 60_000, clock: () => now });
  const ana = fakeWs();
  room.join(ana.socket, 'Ana', 'MAGE', null);
  const token = welcomeOf(ana.sent).resumeToken;
  room.disconnect(ana.socket, 1006);
  now += 59_000;
  room.expireAway(now);
  assert.equal(room.size, 1);
  now += 1_000;
  room.expireAway(now);
  assert.equal(room.size, 0);
  assert.equal(emptied, 1);
  assert.equal(room.hasResumeToken(token), false);
  assert.equal(room.resume(fakeWs().socket, token, null), null);
});

test('un cierre limpio (1000/1001) saca al jugador en el acto', () => {
  const room = new Room('main', TEST_DUNGEON, 4, info, {}, { reconnectGraceMs: 60_000 });
  const a = fakeWs();
  const b = fakeWs();
  room.join(a.socket, 'Ana', 'MAGE', null);
  room.join(b.socket, 'Bram', 'WARRIOR', null);
  room.disconnect(a.socket, 1001);
  assert.equal(room.size, 1);
  assert.match(logs(b.sent).join('\n'), /Ana abandona la mazmorra/);
  room.disconnect(b.socket, 1000);
});

test('reanudar exige la misma cuenta y sustituye una conexión antigua que siga abierta', () => {
  const room = new Room('main', TEST_DUNGEON, 4, info, {}, { reconnectGraceMs: 60_000 });
  const account = { id: 'acc-1', username: 'ana' };
  const old = fakeWs();
  const id = room.join(old.socket, 'Ana', 'MAGE', account);
  const token = welcomeOf(old.sent).resumeToken;

  assert.equal(room.resume(fakeWs().socket, token, null), null, 'sin la cuenta no');
  assert.equal(room.resume(fakeWs().socket, token, { id: 'acc-2', username: 'bea' }), null, 'con otra cuenta no');

  // El servidor aún no ha visto el corte: la conexión vieja sigue "abierta".
  const fresh = fakeWs();
  assert.equal(room.resume(fresh.socket, token, account), id);
  assert.equal(old.ws.closed, 4002);
  assert.equal(room.size, 1);
  assert.equal(room.connectedCount, 1);
  room.disconnect(old.socket, 4002); // su cierre llega después: no afecta al jugador
  assert.equal(room.connectedCount, 1);
  room.handle(fresh.socket, { type: 'TURN', dir: 'RIGHT' });
  room.disconnect(fresh.socket, 1000);
  assert.equal(room.size, 0);
});

test('sin periodo de gracia, un corte saca al jugador como antes', () => {
  const room = new Room('main', TEST_DUNGEON, 4, info, {}, { reconnectGraceMs: 0 });
  const a = fakeWs();
  room.join(a.socket, 'Ana', 'MAGE', null);
  room.disconnect(a.socket, 1006);
  assert.equal(room.size, 0);
});

test('closeAll echa a todos con un ERROR y vacía la sala', () => {
  let emptied = 0;
  const room = new Room('d:x', TEST_DUNGEON, 4, info, { onEmpty: () => emptied++ }, { reconnectGraceMs: 60_000 });
  const a = fakeWs();
  const b = fakeWs();
  room.join(a.socket, 'Ana', 'MAGE', null);
  room.join(b.socket, 'Bram', 'WARRIOR', null);
  room.disconnect(b.socket, 1006); // ausente: también sale
  room.closeAll('Esa mazmorra ha sido retirada por moderación.');
  assert.equal(room.size, 0);
  assert.equal(emptied, 1);
  assert.equal(a.ws.closed, 4003);
  const err = a.sent.find((m) => m.type === 'ERROR');
  assert.equal(err?.type === 'ERROR' && err.message, 'Esa mazmorra ha sido retirada por moderación.');
});
