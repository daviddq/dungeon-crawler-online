import { test } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import type { WebSocket } from 'ws';
import { TEST_DUNGEON, type ServerMessage } from '@dungeon/shared';
import { Room } from '../src/Room.ts';

/** Fake WebSocket that stores what it receives and whether it was closed. */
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

test('kicks the idle player with an ERROR and notifies the others', () => {
  const idleMs = 15 * 60_000;
  let now = 1_000;
  const room = new Room('main', TEST_DUNGEON, 4, { dungeonId: null, validationRun: false }, {}, { idleMs, clock: () => now });
  const ghost = fakeWs();
  const active = fakeWs();
  room.join(ghost.socket, 'Perraco', 'WARRIOR', null);
  room.join(active.socket, 'Ana', 'MAGE', null);

  now += idleMs - 1_000;
  room.kickIdle(now);
  assert.equal(room.size, 2, 'the time has not passed yet');

  room.handle(active.socket, { type: 'TURN', dir: 'LEFT' }); // Ana juega
  now += 2_000;
  room.kickIdle(now);
  assert.equal(room.size, 1);
  assert.equal(ghost.ws.closed, 4001);
  assert.ok(ghost.sent.some((m) => m.type === 'ERROR'), 'the ERROR prevents the client from reconnecting');
  assert.match(logs(ghost.sent).join('\n'), /Disconnected for inactivity \(15 min without playing\)/);
  assert.match(logs(active.sent).join('\n'), /Perraco was disconnected for inactivity/);

  room.disconnect(active.socket, 1000); // empties the room and stops its timer
  assert.equal(room.size, 0);
});

test('with idleMs 0 it never kicks', () => {
  const room = new Room('main', TEST_DUNGEON, 4, { dungeonId: null, validationRun: false }, {}, { idleMs: 0 });
  const p = fakeWs();
  room.join(p.socket, 'Bram', 'RANGER', null);
  room.kickIdle(performance.now() + 24 * 3600_000);
  assert.equal(room.size, 1);
  room.disconnect(p.socket, 1000);
});

test('a drop leaves the player away and the resume token recovers them in place', () => {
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
  assert.equal(room.size, 2, 'their slot is still taken');
  assert.equal(room.connectedCount, 1);
  assert.match(logs(other.sent).join('\n'), /Ana lost the connection/);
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
  assert.equal(me?.facing, facing, 'keeps their state (had turned)');
  assert.equal(me?.away, undefined);
  assert.equal(room.connectedCount, 2);
  assert.match(logs(other.sent).join('\n'), /Ana is back/);

  room.disconnect(back.socket, 1000);
  room.disconnect(other.socket, 1000);
  assert.equal(room.size, 0);
});

test('an away player who does not return in time leaves the room and frees the slot', () => {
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

test('a clean close (1000/1001) removes the player immediately', () => {
  const room = new Room('main', TEST_DUNGEON, 4, info, {}, { reconnectGraceMs: 60_000 });
  const a = fakeWs();
  const b = fakeWs();
  room.join(a.socket, 'Ana', 'MAGE', null);
  room.join(b.socket, 'Bram', 'WARRIOR', null);
  room.disconnect(a.socket, 1001);
  assert.equal(room.size, 1);
  assert.match(logs(b.sent).join('\n'), /Ana leaves the dungeon/);
  room.disconnect(b.socket, 1000);
});

test('resuming requires the same account and replaces an old connection that is still open', () => {
  const room = new Room('main', TEST_DUNGEON, 4, info, {}, { reconnectGraceMs: 60_000 });
  const account = { id: 'acc-1', username: 'ana' };
  const old = fakeWs();
  const id = room.join(old.socket, 'Ana', 'MAGE', account);
  const token = welcomeOf(old.sent).resumeToken;

  assert.equal(room.resume(fakeWs().socket, token, null), null, 'not without the account');
  assert.equal(room.resume(fakeWs().socket, token, { id: 'acc-2', username: 'bea' }), null, 'not with another account');

  // The server has not seen the drop yet: the old connection is still "open".
  const fresh = fakeWs();
  assert.equal(room.resume(fresh.socket, token, account), id);
  assert.equal(old.ws.closed, 4002);
  assert.equal(room.size, 1);
  assert.equal(room.connectedCount, 1);
  room.disconnect(old.socket, 4002); // its close arrives later: it does not affect the player
  assert.equal(room.connectedCount, 1);
  room.handle(fresh.socket, { type: 'TURN', dir: 'RIGHT' });
  room.disconnect(fresh.socket, 1000);
  assert.equal(room.size, 0);
});

test('without a grace period, a drop removes the player as before', () => {
  const room = new Room('main', TEST_DUNGEON, 4, info, {}, { reconnectGraceMs: 0 });
  const a = fakeWs();
  room.join(a.socket, 'Ana', 'MAGE', null);
  room.disconnect(a.socket, 1006);
  assert.equal(room.size, 0);
});

test('closeAll kicks everyone with an ERROR and empties the room', () => {
  let emptied = 0;
  const room = new Room('d:x', TEST_DUNGEON, 4, info, { onEmpty: () => emptied++ }, { reconnectGraceMs: 60_000 });
  const a = fakeWs();
  const b = fakeWs();
  room.join(a.socket, 'Ana', 'MAGE', null);
  room.join(b.socket, 'Bram', 'WARRIOR', null);
  room.disconnect(b.socket, 1006); // away: also leaves
  room.closeAll('That dungeon has been removed by moderation.');
  assert.equal(room.size, 0);
  assert.equal(emptied, 1);
  assert.equal(a.ws.closed, 4003);
  const err = a.sent.find((m) => m.type === 'ERROR');
  assert.equal(err?.type === 'ERROR' && err.message, 'That dungeon has been removed by moderation.');
});
