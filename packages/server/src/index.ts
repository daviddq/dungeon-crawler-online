// Servidor autoritativo: HTTP (salud + API de cuentas y mazmorras) + WebSocket (salas).
import { createServer } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { generateWorld, parseClientMessage, PROTOCOL_VERSION, TICK_RATE_HZ, type ServerMessage } from '@dungeon/shared';
import { createApi } from './api.js';
import { hashToken } from './auth.js';
import { connectPglite, connectPostgres, type Db } from './db/db.js';
import { migrate } from './db/migrations.js';
import { Repository } from './db/repository.js';
import { config } from './env.js';
import { createTelegramSender, JoinNotifier } from './notify.js';
import type { Room } from './Room.js';
import { RoomManager } from './RoomManager.js';

const MAX_MESSAGES_PER_SECOND = 30;
const JOIN_TIMEOUT_MS = 10_000;
const HEARTBEAT_MS = 15_000;

const send = (ws: WebSocket, msg: ServerMessage) => {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
};

async function openDatabase(): Promise<Db> {
  if (config.databaseUrl) return connectPostgres(config.databaseUrl);
  const dir = config.pgliteDir === 'memory' ? undefined : config.pgliteDir;
  return connectPglite(dir);
}

async function main(): Promise<void> {
  const db = await openDatabase();
  const applied = await migrate(db);
  if (applied.length > 0) console.log(`[db] Migraciones aplicadas: ${applied.join(', ')}`);
  const repo = new Repository(db);
  if (await repo.seedWorld(generateWorld())) console.log('[db] Mundo sembrado');
  const notifier = createNotifier(() => rooms);
  const rooms = new RoomManager(repo, config.maxPlayersPerRoom, {
    onPlayerJoined: (n) => notifier?.playerJoined(n),
    idleMs: config.idleTimeoutMinutes * 60_000,
    reconnectGraceMs: config.reconnectGraceSeconds * 1000,
  });
  const handleApi = createApi(repo, {
    corsOrigins: config.corsOrigins,
    adminAccounts: config.adminAccounts,
    onDungeonModerated: (id) => rooms.closeDungeon(id),
  });
  if (config.adminAccounts.length > 0) console.log(`[server] Administradores: ${config.adminAccounts.join(', ')}`);

  const http = createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
      res.end(JSON.stringify({ ok: true, players: rooms.playerCount, rooms: rooms.roomCount, tickRate: TICK_RATE_HZ, database: db.kind }));
      return;
    }
    handleApi(req, res)
      .then((handled) => {
        if (!handled) res.writeHead(404).end();
      })
      .catch((err) => {
        console.error('[http] error:', err);
        if (!res.headersSent) res.writeHead(500).end();
      });
  });

  const wss = new WebSocketServer({ server: http, maxPayload: 4 * 1024 });
  const alive = new WeakMap<WebSocket, boolean>();

  wss.on('connection', (ws) => {
    alive.set(ws, true);
    ws.on('pong', () => alive.set(ws, true));
    let joining = false;
    let room: Room | null = null;
    let closed = false;
    let windowStart = Date.now();
    let count = 0;
    const joinTimer = setTimeout(() => {
      if (!room) ws.close(4000, 'JOIN timeout');
    }, JOIN_TIMEOUT_MS);

    const fail = (message: string) => {
      send(ws, { type: 'ERROR', message });
      ws.close();
    };

    ws.on('message', (raw) => {
      // Límite de mensajes por segundo (anti-spam / anti-speedhack burdo).
      const now = Date.now();
      if (now - windowStart > 1000) {
        windowStart = now;
        count = 0;
      }
      if (++count > MAX_MESSAGES_PER_SECOND) return;

      const msg = parseClientMessage(raw.toString());
      if (!msg) return;
      if (msg.type === 'JOIN') {
        if (joining || room) return;
        if (msg.protocol !== PROTOCOL_VERSION) {
          fail(`Versión de protocolo incompatible (cliente ${msg.protocol}, servidor ${PROTOCOL_VERSION}). Recarga la página.`);
          return;
        }
        joining = true;
        void (async () => {
          const account = msg.token ? await repo.findSessionAccount(hashToken(msg.token)) : null;
          if (closed) return;
          // Tras un corte: recuperar el mismo jugador si la sala aún lo guarda.
          if (msg.resume) {
            const held = rooms.findResumable(msg.resume);
            if (held && held.info.dungeonId === (msg.dungeonId ?? null) && held.resume(ws, msg.resume, account)) {
              clearTimeout(joinTimer);
              room = held;
              return;
            }
          }
          const target = await rooms.open(msg.dungeonId, account, msg.party);
          if (closed) return;
          if ('error' in target) return fail(target.error);
          // Las públicas y los grupos ya vienen con sitio; queda la validación duplicada.
          if (target.isFull()) return fail(target.info.validationRun ? 'Ya estás validando esta mazmorra en otra pestaña.' : 'La instancia está llena.');
          clearTimeout(joinTimer);
          room = target;
          // El nombre del personaje es el que elige el jugador; la cuenta solo lo identifica.
          room.join(ws, msg.name, msg.characterClass, account);
        })()
          .catch((err) => {
            console.error('[ws] error en JOIN:', err);
            fail('Error interno del servidor.');
          })
          .finally(() => {
            joining = false;
          });
        return;
      }
      room?.handle(ws, msg);
    });

    ws.on('close', (code) => {
      closed = true;
      clearTimeout(joinTimer);
      room?.disconnect(ws, code);
    });
    ws.on('error', (err) => console.warn('[ws] error:', err.message));
  });

  // Detecta conexiones muertas.
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (alive.get(ws) === false) {
        ws.terminate();
        continue;
      }
      alive.set(ws, false);
      ws.ping();
    }
  }, HEARTBEAT_MS);
  // Limpieza de sesiones caducadas.
  const sweeper = setInterval(() => void repo.deleteExpiredSessions().catch(() => {}), 3600_000);

  http.listen(config.port, () => {
    console.log(`[server] Dungeon server en ws://localhost:${config.port}  (tick ${TICK_RATE_HZ} Hz)`);
    console.log(`[server] Base de datos: ${db.kind}${db.kind === 'pglite' ? ` (${config.pgliteDir})` : ''}`);
  });

  const shutdown = () => {
    notifier?.dispose();
    clearInterval(heartbeat);
    clearInterval(sweeper);
    wss.close();
    http.close(() => {
      void db.close().finally(() => process.exit(0));
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

/** Avisos de entrada por Telegram si están configurados; si no, null. */
function createNotifier(rooms: () => RoomManager): JoinNotifier | null {
  const n = config.notify;
  if (!n.telegramBotToken || !n.telegramChatId) {
    if (n.telegramBotToken || n.telegramChatId) console.warn('[notify] Faltan TELEGRAM_BOT_TOKEN o TELEGRAM_CHAT_ID: avisos desactivados.');
    return null;
  }
  console.log(`[notify] Avisos de entrada por Telegram activos (ignorando: ${n.ignoreAccounts.join(', ') || 'nadie'}).`);
  return new JoinNotifier({
    send: createTelegramSender({ botToken: n.telegramBotToken, chatId: n.telegramChatId, apiUrl: n.telegramApiUrl }),
    presence: (roomId) => rooms().presence(roomId),
    clientUrl: n.clientUrl,
    ignoreAccounts: n.ignoreAccounts,
    batchMs: n.batchSeconds * 1000,
    cooldownMs: n.cooldownMinutes * 60_000,
  });
}

main().catch((err) => {
  console.error('[server] Error fatal:', err);
  process.exit(1);
});
