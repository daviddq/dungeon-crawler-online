import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { WebSocket } from 'ws';
import { buildJoinUrl, createTelegramSender, JoinNotifier, type JoinNotice, type RoomPresence } from '../src/notify.ts';
import { RoomManager } from '../src/RoomManager.ts';
import type { Repository } from '../src/db/repository.ts';
import type { ServerMessage } from '@dungeon/shared';

/** Notificador con reloj y temporizador manuales. */
function setup(presence: Record<string, RoomPresence | null> = {}, ignore: string[] = ['David']) {
  const sent: string[] = [];
  let clock = 0;
  let timers = 0;
  const notifier = new JoinNotifier({
    send: async (text) => void sent.push(text),
    presence: (id) => (id in presence ? (presence[id] ?? null) : { players: 1, maxPlayers: 4, accounts: [] }),
    clientUrl: 'https://dungeons.example/',
    ignoreAccounts: ignore,
    batchMs: 20_000,
    cooldownMs: 30 * 60_000,
    now: () => clock,
    setTimer: () => ++timers,
    clearTimer: () => {},
  });
  return {
    notifier,
    sent,
    timers: () => timers,
    advance: (ms: number) => void (clock += ms),
  };
}

const crypt = (playerName: string, accountName: string | null = null): JoinNotice => ({
  roomId: 'main',
  dungeonId: null,
  dungeonTitle: 'Cripta de Pruebas',
  playerName,
  accountName,
});

test('avisa de una entrada con nombre, mazmorra, ocupación y enlace', async () => {
  const s = setup({ 'd:abc': { players: 2, maxPlayers: 4, accounts: ['Ana'] } });
  s.notifier.playerJoined({ roomId: 'd:abc', dungeonId: 'abc', dungeonTitle: 'Torre <Negra>', playerName: 'Ana', accountName: 'Ana' });
  assert.equal(s.sent.length, 0, 'espera a que cierre la ventana');
  await s.notifier.flush();
  assert.equal(s.sent.length, 1);
  assert.match(s.sent[0]!, /<b>Ana<\/b> ha entrado en <b>Torre &lt;Negra&gt;<\/b> · 2\/4 jugadores/);
  assert.match(s.sent[0]!, /Únete: https:\/\/dungeons\.example\/\?dungeon=abc/);
});

test('agrupa entradas seguidas en un solo mensaje con un solo temporizador', async () => {
  const s = setup();
  s.notifier.playerJoined(crypt('Bram'));
  s.notifier.playerJoined(crypt('Lysa'));
  s.notifier.playerJoined(crypt('Bram')); // reconexión dentro de la ventana
  assert.equal(s.timers(), 1);
  await s.notifier.flush();
  assert.equal(s.sent.length, 1);
  assert.match(s.sent[0]!, /<b>Bram \(invitado\)<\/b> y <b>Lysa \(invitado\)<\/b> han entrado/);
});

test('no repite al mismo jugador en la misma sala hasta pasado el enfriamiento', async () => {
  const s = setup();
  s.notifier.playerJoined(crypt('Bram'));
  await s.notifier.flush();
  s.advance(5 * 60_000);
  s.notifier.playerJoined(crypt('bram')); // recarga la página
  await s.notifier.flush();
  assert.equal(s.sent.length, 1);
  s.advance(30 * 60_000);
  s.notifier.playerJoined(crypt('Bram'));
  await s.notifier.flush();
  assert.equal(s.sent.length, 2);
});

test('no avisa cuando entra una cuenta ignorada ni si ya está dentro', async () => {
  const s = setup({ main: { players: 2, maxPlayers: 4, accounts: ['david'] } });
  s.notifier.playerJoined(crypt('David', 'DAVID'));
  assert.equal(s.timers(), 0);
  s.notifier.playerJoined(crypt('Bram'));
  await s.notifier.flush();
  assert.equal(s.sent.length, 0, 'ya estoy jugando en esa sala');
});

test('un invitado que se llama como la cuenta ignorada sí avisa', async () => {
  const s = setup();
  s.notifier.playerJoined(crypt('David'));
  await s.notifier.flush();
  assert.equal(s.sent.length, 1);
});

test('no avisa si la sala se ha vaciado o ya no existe al cerrar la ventana', async () => {
  const s = setup({ main: { players: 0, maxPlayers: 4, accounts: [] }, 'd:x': null });
  s.notifier.playerJoined(crypt('Bram'));
  s.notifier.playerJoined({ ...crypt('Lysa'), roomId: 'd:x', dungeonId: 'x' });
  await s.notifier.flush();
  assert.equal(s.sent.length, 0);
  // Y como no se avisó, una nueva entrada sí avisa.
  s.notifier.playerJoined({ ...crypt('Lysa'), roomId: 'd:y', dungeonId: 'y' });
  await s.notifier.flush();
  assert.equal(s.sent.length, 1);
});

test('un fallo al enviar no rompe nada', async () => {
  const notifier = new JoinNotifier({
    send: () => Promise.reject(new Error('sin red')),
    presence: () => ({ players: 1, maxPlayers: 4, accounts: [] }),
    clientUrl: 'https://dungeons.example',
    ignoreAccounts: [],
    batchMs: 1,
    cooldownMs: 1,
    setTimer: () => 1,
  });
  notifier.playerJoined(crypt('Bram'));
  await notifier.flush();
});

test('buildJoinUrl conserva los parámetros de la URL base', () => {
  assert.equal(buildJoinUrl('http://localhost:5173/?mode=online', 'abc'), 'http://localhost:5173/?mode=online&dungeon=abc');
  assert.equal(buildJoinUrl('https://dungeons.example', null), 'https://dungeons.example/');
});

test('RoomManager avisa al entrar en la cripta y nunca en validaciones', async () => {
  const notices: JoinNotice[] = [];
  const repo = {
    getDungeon: async (id: string) => ({
      id,
      title: 'Borrador',
      ownerId: 'u1',
      isValidated: false,
      revision: 1,
      map: (await import('@dungeon/shared')).TEST_DUNGEON,
    }),
  } as unknown as Repository;
  const rooms = new RoomManager(repo, 4, { onPlayerJoined: (n) => notices.push(n) });
  const sent: string[] = [];
  const ws = { readyState: 1, OPEN: 1, send: (data: string) => void sent.push(data) } as unknown as WebSocket;

  const main = await rooms.open(undefined, null);
  assert.ok(!('error' in main));
  // El personaje se llama distinto de la cuenta: el aviso lleva los dos y la presencia, la cuenta.
  main.join(ws, 'Grimbold', 'WARRIOR', { id: 'u2', username: 'Bram' });
  assert.deepEqual(notices, [{ roomId: main.id, dungeonId: null, dungeonTitle: 'Cripta de Pruebas', playerName: 'Grimbold', accountName: 'Bram' }]);
  assert.deepEqual(rooms.presence(main.id), { players: 1, maxPlayers: 4, accounts: ['Bram'] });
  const welcome = JSON.parse(sent[0] ?? '{}') as ServerMessage;
  assert.ok(welcome.type === 'WELCOME');
  assert.equal(welcome.room.account, 'Bram');
  assert.equal(welcome.snapshot.entities.find((e) => e.id === welcome.playerId)?.name, 'Grimbold');
  main.leave(ws);

  const draft = await rooms.open('00000000-0000-0000-0000-000000000001', { id: 'u1', username: 'Ana' });
  assert.ok(!('error' in draft));
  draft.join(ws, 'Ana', 'MAGE', { id: 'u1', username: 'Ana' });
  assert.equal(notices.length, 1, 'las validaciones son privadas: no avisan');
  draft.leave(ws);
});

// --- Envío a Telegram contra un servidor falso ---------------------------------
let fake: Server;
let fakeUrl = '';
const received: { url: string; body: Record<string, unknown> }[] = [];
let reply = { status: 200, body: { ok: true } as Record<string, unknown> };

before(async () => {
  fake = createServer((req, res) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => {
      received.push({ url: req.url ?? '', body: JSON.parse(data) as Record<string, unknown> });
      res.writeHead(reply.status, { 'content-type': 'application/json' }).end(JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r));
  fakeUrl = `http://127.0.0.1:${(fake.address() as AddressInfo).port}/`;
});

after(() => fake.close());

test('createTelegramSender llama a sendMessage con HTML y sin vista previa', async () => {
  const send = createTelegramSender({ botToken: '123:abc', chatId: '42', apiUrl: fakeUrl });
  await send('<b>hola</b>');
  assert.equal(received.at(-1)?.url, '/bot123:abc/sendMessage');
  assert.deepEqual(received.at(-1)?.body, {
    chat_id: '42',
    text: '<b>hola</b>',
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
  });
});

test('createTelegramSender lanza un error sin el token si Telegram rechaza', async () => {
  reply = { status: 401, body: { ok: false, description: 'Unauthorized' } };
  const send = createTelegramSender({ botToken: '123:secreto', chatId: '42', apiUrl: fakeUrl });
  await assert.rejects(send('x'), (err: Error) => err.message === 'Telegram 401: Unauthorized' && !err.message.includes('secreto'));
  reply = { status: 200, body: { ok: true } };
});
