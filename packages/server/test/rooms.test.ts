import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { WebSocket } from 'ws';
import { TEST_DUNGEON, type ServerMessage } from '@dungeon/shared';
import type { DungeonRecord, Repository } from '../src/db/repository.ts';
import type { JoinNotice } from '../src/notify.ts';
import { MAX_ROOMS, RoomManager } from '../src/RoomManager.ts';
import type { Room } from '../src/Room.ts';

const PUBLISHED = '00000000-0000-0000-0000-00000000000a';
const OTHER = '00000000-0000-0000-0000-00000000000b';

function dungeon(id: string, title: string): DungeonRecord {
  return {
    id,
    title,
    ownerId: 'owner',
    ownerName: 'Owner',
    revision: 1,
    isValidated: true,
    width: TEST_DUNGEON.width,
    height: TEST_DUNGEON.height,
    clearCount: 0,
    deathCount: 0,
    updatedAt: new Date(0).toISOString(),
    moderatedAt: null,
    moderationReason: null,
    map: { ...TEST_DUNGEON, name: title },
  };
}

function setup() {
  const notices: JoinNotice[] = [];
  const records = new Map([PUBLISHED, OTHER].map((id, i) => [id, dungeon(id, `Dungeon ${i + 1}`)]));
  // Plots: the published one is at (10, 20); the other has none. The biome comes from x.
  const plots = new Map<string, { x: number; y: number }>([[PUBLISHED, { x: 10, y: 20 }]]);
  const repo = {
    getDungeon: async (id: string) => records.get(id) ?? null,
    getDungeonPlot: async (id: string) => plots.get(id) ?? null,
    getWorldBiome: async (x: number) => (x === 10 ? 'FOREST' : x === 11 ? 'SNOW' : 'MOUNTAIN'),
    incrementStat: async () => {},
  } as unknown as Repository;
  const rooms = new RoomManager(repo, 4, { onPlayerJoined: (n) => notices.push(n), reconnectGraceMs: 60_000 });
  return { rooms, notices, plots };
}

function fakeWs() {
  const sent: ServerMessage[] = [];
  const ws = { readyState: 1, OPEN: 1, send: (d: string) => void sent.push(JSON.parse(d) as ServerMessage), close() {} };
  return { socket: ws as unknown as WebSocket, sent };
}

/** Joins whatever `open` returns and returns the room and the socket. */
async function enter(rooms: RoomManager, dungeonId?: string, party?: string) {
  const room = await rooms.open(dungeonId, null, party);
  if ('error' in room) throw new Error(room.error);
  const p = fakeWs();
  room.join(p.socket, 'Player', 'WARRIOR', null);
  return { room, ...p };
}

const leaveAll = (players: { room: Room; socket: WebSocket }[]) => {
  for (const p of players) p.room.disconnect(p.socket, 1000);
};

test('public instances fill up to 4 and then another instance opens', async () => {
  const { rooms } = setup();
  const players = [];
  for (let i = 0; i < 5; i++) players.push(await enter(rooms));
  const [first] = players;
  assert.ok(first);
  assert.equal(players.slice(0, 4).every((p) => p.room === first.room), true, 'the first 4 together');
  assert.notEqual(players[4]?.room, first.room, 'the fifth, in another instance');
  assert.equal(rooms.instancesOf(null).length, 2);
  assert.equal(first.room.info.party, null);

  // A free slot in the first one: the next goes to the fullest one with space.
  first.room.disconnect(first.socket, 1000);
  const next = await enter(rooms);
  assert.equal(next.room, first.room);

  leaveAll([...players.slice(1), next]);
  assert.equal(rooms.roomCount, 0, 'empty instances are closed');
});

test('each published dungeon has its own instances', async () => {
  const { rooms } = setup();
  const a = await enter(rooms, PUBLISHED);
  const b = await enter(rooms, OTHER);
  const crypt = await enter(rooms);
  assert.notEqual(a.room, b.room);
  assert.equal(a.room.info.dungeonId, PUBLISHED);
  assert.equal(crypt.room.info.dungeonId, null);
  assert.equal(rooms.instancesOf(PUBLISHED).length, 1);
  leaveAll([a, b, crypt]);
});

test('a private party: code in the WELCOME, only whoever has it joins, and it does not notify', async () => {
  const { rooms, notices } = setup();
  const leader = await enter(rooms, PUBLISHED, 'new');
  const code = leader.room.info.party;
  assert.ok(code && /^[A-HJ-NP-Z2-9]{6}$/.test(code));
  const welcome = leader.sent.find((m) => m.type === 'WELCOME');
  assert.equal(welcome?.type === 'WELCOME' && welcome.room.party, code);
  assert.equal(notices.length, 0, 'private instances do not notify');

  const stranger = await enter(rooms, PUBLISHED);
  assert.notEqual(stranger.room, leader.room, 'without a code you cannot join a private party');
  assert.equal(notices.length, 1);

  const friend = await enter(rooms, PUBLISHED, code);
  assert.equal(friend.room, leader.room);
  assert.deepEqual(await rooms.open(OTHER, null, code), { error: 'That party code belongs to another dungeon.' });
  assert.deepEqual(await rooms.open(PUBLISHED, null, 'ZZZZZZ'), { error: 'That party no longer exists: ask for a new code or join without a party.' });

  const second = await enter(rooms, PUBLISHED, 'new');
  assert.notEqual(second.room, leader.room, '"new" siempre crea otro grupo');
  assert.notEqual(second.room.info.party, code);

  for (let i = 0; i < 2; i++) await enter(rooms, PUBLISHED, code);
  assert.deepEqual(await rooms.open(PUBLISHED, null, code), { error: 'The party is full (max 4 players).' });

  leaveAll([leader, friend, stranger, second]);
  for (const room of rooms.instancesOf(PUBLISHED)) room.closeAll('fin');
  assert.deepEqual(await rooms.open(PUBLISHED, null, code), { error: 'That party no longer exists: ask for a new code or join without a party.' });
});

test('a party player resumes in their instance after a drop', async () => {
  const { rooms } = setup();
  const a = await enter(rooms, PUBLISHED, 'new');
  const token = (a.sent.find((m) => m.type === 'WELCOME') as Extract<ServerMessage, { type: 'WELCOME' }>).resumeToken;
  a.room.disconnect(a.socket, 1006);
  assert.equal(rooms.findResumable(token), a.room, 'the instance stays alive while it holds the away player');
  const back = fakeWs();
  assert.ok(a.room.resume(back.socket, token, null));
  a.room.disconnect(back.socket, 1000);
  assert.equal(rooms.findResumable(token), null);
});

test('closeDungeon closes all instances of that dungeon and nothing else', async () => {
  const { rooms } = setup();
  const pub = await enter(rooms, PUBLISHED);
  const party = await enter(rooms, PUBLISHED, 'new');
  const other = await enter(rooms, OTHER);
  rooms.closeDungeon(PUBLISHED);
  assert.equal(rooms.instancesOf(PUBLISHED).length, 0);
  assert.ok(pub.sent.some((m) => m.type === 'ERROR'));
  assert.ok(party.sent.some((m) => m.type === 'ERROR'));
  assert.equal(rooms.instancesOf(OTHER).length, 1);
  leaveAll([other]);
});

test('the room limit also counts instances', async () => {
  const { rooms } = setup();
  const players = [];
  for (let i = 0; i < MAX_ROOMS; i++) players.push(await enter(rooms, PUBLISHED, 'new'));
  assert.deepEqual(await rooms.open(undefined, null), { error: 'The server is full. Try again later.' });
  leaveAll(players);
});

test('the WELCOME carries the plot and its biome: the exit is a portal there', async () => {
  const { rooms, plots } = setup();
  const welcome = (sent: ServerMessage[]) => sent.filter((m) => m.type === 'WELCOME').at(-1) as Extract<ServerMessage, { type: 'WELCOME' }>;
  const crypt = await enter(rooms);
  assert.deepEqual(welcome(crypt.sent).room.plot, { x: 64, y: 64, biome: 'MOUNTAIN' });
  const a = await enter(rooms, PUBLISHED);
  assert.deepEqual(welcome(a.sent).room.plot, { x: 10, y: 20, biome: 'FOREST' });
  const none = await enter(rooms, OTHER);
  assert.equal(welcome(none.sent).room.plot, null);
  // The author moves the dungeon with the instance open: whoever joins afterwards sees it.
  plots.set(PUBLISHED, { x: 11, y: 20 });
  const b = await enter(rooms, PUBLISHED);
  assert.equal(b.room, a.room);
  assert.deepEqual(welcome(b.sent).room.plot, { x: 11, y: 20, biome: 'SNOW' });
  leaveAll([crypt, a, none, b]);
});
