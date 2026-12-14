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

  room.leave(active.socket); // vacía la sala y para su temporizador
  assert.equal(room.size, 0);
});

test('con idleMs 0 nunca expulsa', () => {
  const room = new Room('main', TEST_DUNGEON, 4, { dungeonId: null, validationRun: false }, {}, { idleMs: 0 });
  const p = fakeWs();
  room.join(p.socket, 'Bram', 'RANGER', null);
  room.kickIdle(performance.now() + 24 * 3600_000);
  assert.equal(room.size, 1);
  room.leave(p.socket);
});
