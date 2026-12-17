---
tags: [architecture]
updated: 2026-12-12
---

# Architecture

## Monorepo

npm workspaces with strict TypeScript. See [[0001-npm-workspaces-monorepo]].

```
dungeon-crawler-online/
├─ packages/
│  ├─ shared/    @dungeon/shared  · pure rules and map lint (no DOM, no Node)
│  ├─ server/    @dungeon/server  · Node: WebSocket rooms + HTTP API + PostgreSQL
│  └─ client/    @dungeon/client  · Vite + Three.js + Tailwind: game (index.html) and editor (editor.html)
├─ tools/sprites build_sheets.py + sheets.json (sprite pipeline)
├─ tools/skills  build_icons.py (skill icons)
├─ art/          raw strips and previews (not versioned)
├─ .data/        local PGlite database (not versioned)
└─ docs/         this vault
```

| Package | Responsibility | Note |
|---|---|---|
| `shared` | Types, map validation and lint, movement, triggers, combat, AI, protocol and `DungeonSimulation` | [[simulation]], [[map-format]] |
| `server` | Rooms that advance the simulation at 20 Hz, an HTTP API for accounts and dungeons, and the database | [[server]], [[database]] |
| `client` | Menu, input, 3D rendering, HUD, offline and online connections, and the dungeon editor | [[client]], [[dungeon-editor]] |

**Dependencies:** `client → shared` and `server → shared`. `shared` depends on nothing and must not import anything from the DOM or Node, so it runs the same in the browser and on the server.

## Data flow

```
            ┌────────────── client (browser) ──────────────────┐
 keyboard ─▶ Input ─▶ GameConnection.send(PlayerCommand)
                         │
          ┌──────────────┴───────────────┐
   OfflineConnection               OnlineConnection
   (local DungeonSimulation)       (WebSocket) ──▶ server: RoomManager ─▶ Room ─▶ DungeonSimulation
          └──────────────┬───────────────┘                                        (20 Hz tick)
                         ▼
        snapshot (STATE) + events (EVENTS)
                         ▼
        Game ─▶ DungeonRenderer (3D) + Hud + Minimap
            └──────────────────────────────────────────────────┘

 start screen / editor ──HTTP /api/*──▶ server: api.ts ─▶ Repository ─▶ PostgreSQL
```

- In play, the client **only sends intents** (`MOVE`, `TURN`, `INTERACT`, `SKILL`, `CHAT`). The simulation decides what happens. See [[network-protocol]].
- `JOIN` can carry a session token, a dungeon id and a party. The `RoomManager` picks or creates the instance (see [[server]]).
- Both connections implement the same `GameConnection` interface, so the rest of the client does not know which mode it is in. See [[0002-shared-simulation]].
- **Accounts and dungeon editing go over HTTP** to the same server process. The client never talks to the database ([[0007-persistence-on-vm-core]]).

## Production

```
browser ──HTTPS──▶ Static Web Apps (swa-dungeons) · static client (game + editor)
        ──WSS/HTTPS──▶ Traefik (vm-core) ──▶ dungeon container :2567 · server ──▶ postgres container (planned)
```

See [[deployment]] and [[0006-personal-azure-hosting]].

## Development versus production

In development, both client and server consume `@dungeon/shared` **from source** through the `source` export condition, so `shared` does not need rebuilding. Production builds use `shared/dist`, so **after changing `shared`, run `npm run build -w @dungeon/shared` before type-checking the server**. Without `DATABASE_URL`, the server uses PGlite in `.data/pglite`. See [[local-development]].
