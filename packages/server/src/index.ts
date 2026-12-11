// Servidor autoritativo: HTTP (salud) + WebSocket (salas de mazmorra).
import { createServer } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { parseClientMessage, PROTOCOL_VERSION, TEST_DUNGEON, TICK_RATE_HZ, type DungeonMapData, type ServerMessage } from '@dungeon/shared';
import { config } from './env.js';
import { loadDungeonMap, persistenceEnabled } from './persistence.js';
import { Room } from './Room.js';

const MAX_MESSAGES_PER_SECOND = 30;
const JOIN_TIMEOUT_MS = 10_000;
const HEARTBEAT_MS = 15_000;

async function resolveMap(): Promise<DungeonMapData> {
  if (config.dungeonId) {
    try {
      const map = await loadDungeonMap(config.dungeonId);
      if (map) {
        console.log(`[server] Mazmorra ${config.dungeonId} cargada desde Supabase.`);
        return map;
      }
      console.warn(`[server] DUNGEON_ID ${config.dungeonId} no encontrada; uso el mapa de prueba.`);
    } catch (err) {
      console.warn(`[server] Error cargando de Supabase (${String(err)}); uso el mapa de prueba.`);
    }
  }
  return TEST_DUNGEON;
}

const send = (ws: WebSocket, msg: ServerMessage) => {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
};

async function main(): Promise<void> {
  const map = await resolveMap();
  // Fase 2: una única sala. Fase 3+: RoomManager por mazmorra/instancia.
  const room = new Room('main', map, config.maxPlayersPerRoom, config.dungeonId);

  const http = createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
      res.end(JSON.stringify({ ok: true, players: room.size, tickRate: TICK_RATE_HZ, persistence: persistenceEnabled() }));
      return;
    }
    res.writeHead(404).end();
  });

  const wss = new WebSocketServer({ server: http, maxPayload: 4 * 1024 });
  const alive = new WeakMap<WebSocket, boolean>();

  wss.on('connection', (ws) => {
    alive.set(ws, true);
    ws.on('pong', () => alive.set(ws, true));
    let joined = false;
    let windowStart = Date.now();
    let count = 0;
    const joinTimer = setTimeout(() => {
      if (!joined) ws.close(4000, 'JOIN timeout');
    }, JOIN_TIMEOUT_MS);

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
        if (joined) return;
        if (msg.protocol !== PROTOCOL_VERSION) {
          send(ws, { type: 'ERROR', message: `Versión de protocolo incompatible (cliente ${msg.protocol}, servidor ${PROTOCOL_VERSION}).` });
          ws.close();
          return;
        }
        if (room.isFull()) {
          send(ws, { type: 'ERROR', message: 'La mazmorra está llena (máx. 4 jugadores).' });
          ws.close();
          return;
        }
        joined = true;
        clearTimeout(joinTimer);
        room.join(ws, msg.name, msg.characterClass);
        return;
      }
      if (joined) room.handle(ws, msg);
    });

    ws.on('close', () => {
      clearTimeout(joinTimer);
      if (joined) room.leave(ws);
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

  http.listen(config.port, () => {
    console.log(`[server] Dungeon server en ws://localhost:${config.port}  (tick ${TICK_RATE_HZ} Hz)`);
    console.log(`[server] Mapa: "${map.name}" · Persistencia Supabase: ${persistenceEnabled() ? 'activa' : 'desactivada (sin credenciales)'}`);
  });

  const shutdown = () => {
    clearInterval(heartbeat);
    wss.close();
    http.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[server] Error fatal:', err);
  process.exit(1);
});
