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
  const records = new Map([PUBLISHED, OTHER].map((id, i) => [id, dungeon(id, `Mazmorra ${i + 1}`)]));
  // Parcelas: la publicada está en (10, 20); la otra no tiene. El bioma sale de la x.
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

/** Entra en lo que devuelva `open` y devuelve la sala y el socket. */
async function enter(rooms: RoomManager, dungeonId?: string, party?: string) {
  const room = await rooms.open(dungeonId, null, party);
  if ('error' in room) throw new Error(room.error);
  const p = fakeWs();
  room.join(p.socket, 'Jugador', 'WARRIOR', null);
  return { room, ...p };
}

const leaveAll = (players: { room: Room; socket: WebSocket }[]) => {
  for (const p of players) p.room.disconnect(p.socket, 1000);
};

test('las públicas se llenan hasta 4 y luego se abre otra instancia', async () => {
  const { rooms } = setup();
  const players = [];
  for (let i = 0; i < 5; i++) players.push(await enter(rooms));
  const [first] = players;
  assert.ok(first);
  assert.equal(players.slice(0, 4).every((p) => p.room === first.room), true, 'los 4 primeros juntos');
  assert.notEqual(players[4]?.room, first.room, 'el quinto, en otra instancia');
  assert.equal(rooms.instancesOf(null).length, 2);
  assert.equal(first.room.info.party, null);

  // Una plaza libre en la primera: el siguiente va a la más llena con sitio.
  first.room.disconnect(first.socket, 1000);
  const next = await enter(rooms);
  assert.equal(next.room, first.room);

  leaveAll([...players.slice(1), next]);
  assert.equal(rooms.roomCount, 0, 'las instancias vacías se cierran');
});

test('cada mazmorra publicada tiene sus propias instancias', async () => {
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

test('un grupo privado: código en el WELCOME, solo entra quien lo tenga y no avisa', async () => {
  const { rooms, notices } = setup();
  const leader = await enter(rooms, PUBLISHED, 'new');
  const code = leader.room.info.party;
  assert.ok(code && /^[A-HJ-NP-Z2-9]{6}$/.test(code));
  const welcome = leader.sent.find((m) => m.type === 'WELCOME');
  assert.equal(welcome?.type === 'WELCOME' && welcome.room.party, code);
  assert.equal(notices.length, 0, 'las instancias privadas no avisan');

  const stranger = await enter(rooms, PUBLISHED);
  assert.notEqual(stranger.room, leader.room, 'sin código no se entra en un grupo privado');
  assert.equal(notices.length, 1);

  const friend = await enter(rooms, PUBLISHED, code);
  assert.equal(friend.room, leader.room);
  assert.deepEqual(await rooms.open(OTHER, null, code), { error: 'Ese código de grupo es de otra mazmorra.' });
  assert.deepEqual(await rooms.open(PUBLISHED, null, 'ZZZZZZ'), { error: 'Ese grupo ya no existe: pide un código nuevo o entra sin grupo.' });

  const second = await enter(rooms, PUBLISHED, 'new');
  assert.notEqual(second.room, leader.room, '"new" siempre crea otro grupo');
  assert.notEqual(second.room.info.party, code);

  for (let i = 0; i < 2; i++) await enter(rooms, PUBLISHED, code);
  assert.deepEqual(await rooms.open(PUBLISHED, null, code), { error: 'El grupo está lleno (máx. 4 jugadores).' });

  leaveAll([leader, friend, stranger, second]);
  for (const room of rooms.instancesOf(PUBLISHED)) room.closeAll('fin');
  assert.deepEqual(await rooms.open(PUBLISHED, null, code), { error: 'Ese grupo ya no existe: pide un código nuevo o entra sin grupo.' });
});

test('un jugador de un grupo reanuda en su instancia tras un corte', async () => {
  const { rooms } = setup();
  const a = await enter(rooms, PUBLISHED, 'new');
  const token = (a.sent.find((m) => m.type === 'WELCOME') as Extract<ServerMessage, { type: 'WELCOME' }>).resumeToken;
  a.room.disconnect(a.socket, 1006);
  assert.equal(rooms.findResumable(token), a.room, 'la instancia sigue viva mientras guarda al ausente');
  const back = fakeWs();
  assert.ok(a.room.resume(back.socket, token, null));
  a.room.disconnect(back.socket, 1000);
  assert.equal(rooms.findResumable(token), null);
});

test('closeDungeon cierra todas las instancias de esa mazmorra y nada más', async () => {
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

test('el límite de salas también cuenta las instancias', async () => {
  const { rooms } = setup();
  const players = [];
  for (let i = 0; i < MAX_ROOMS; i++) players.push(await enter(rooms, PUBLISHED, 'new'));
  assert.deepEqual(await rooms.open(undefined, null), { error: 'El servidor está lleno. Prueba más tarde.' });
  leaveAll(players);
});

test('el WELCOME lleva la parcela y su bioma: la salida es un portal hacia allí', async () => {
  const { rooms, plots } = setup();
  const welcome = (sent: ServerMessage[]) => sent.filter((m) => m.type === 'WELCOME').at(-1) as Extract<ServerMessage, { type: 'WELCOME' }>;
  const crypt = await enter(rooms);
  assert.deepEqual(welcome(crypt.sent).room.plot, { x: 64, y: 64, biome: 'MOUNTAIN' });
  const a = await enter(rooms, PUBLISHED);
  assert.deepEqual(welcome(a.sent).room.plot, { x: 10, y: 20, biome: 'FOREST' });
  const none = await enter(rooms, OTHER);
  assert.equal(welcome(none.sent).room.plot, null);
  // El autor mueve la mazmorra con la instancia abierta: quien entra después lo ve.
  plots.set(PUBLISHED, { x: 11, y: 20 });
  const b = await enter(rooms, PUBLISHED);
  assert.equal(b.room, a.room);
  assert.deepEqual(welcome(b.sent).room.plot, { x: 11, y: 20, biome: 'SNOW' });
  leaveAll([crypt, a, none, b]);
});
