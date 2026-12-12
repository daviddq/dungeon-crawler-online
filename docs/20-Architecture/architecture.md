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
│  ├─ shared/    @dungeon/shared  · pure rules (no DOM, no Node)
│  ├─ server/    @dungeon/server  · Node + ws, authoritative room
│  └─ client/    @dungeon/client  · Vite + Three.js + Tailwind
├─ supabase/     SQL schema, migration, seed and config (not used yet)
├─ tools/sprites build_sheets.py + sheets.json (sprite pipeline)
├─ art/          raw strips and previews (not versioned)
└─ docs/         this vault
```

| Package | Responsibility | Note |
|---|---|---|
| `shared` | Types, map, movement, triggers, combat, AI, protocol and `DungeonSimulation` | [[simulation]] |
| `server` | A single room that advances the simulation at 20 Hz and broadcasts state | [[server]] |
| `client` | Menu, input, 3D rendering, HUD, offline and online connections | [[client]] |

**Dependencies:** `client → shared` and `server → shared`. `shared` depends on nothing and must not import anything from the DOM or Node, so it runs the same in the browser and on the server.

## Data flow

```
            ┌────────────── client (browser) ──────────────────┐
 keyboard ─▶ Input ─▶ GameConnection.send(PlayerCommand)
                         │
          ┌──────────────┴───────────────┐
   OfflineConnection               OnlineConnection
   (local DungeonSimulation)       (WebSocket) ──▶ server: Room ─▶ DungeonSimulation
          └──────────────┬───────────────┘                         (20 Hz tick)
                         ▼
        snapshot (STATE) + events (EVENTS)
                         ▼
        Game ─▶ DungeonRenderer (3D) + Hud + Minimap
            └──────────────────────────────────────────────────┘
```

- The client **only sends intents** (`MOVE`, `TURN`, `INTERACT`, `SKILL`, `CHAT`). The simulation decides what happens. See [[network-protocol]].
- Both connections implement the same `GameConnection` interface, so the rest of the client does not know which mode it is in. See [[0002-shared-simulation]].
- The simulation produces **snapshots**, sent only when something changed, and **events**, which feed the log and the effects. The client interpolates positions over 150 ms.

## Production

```
browser ──HTTPS──▶ Static Web Apps (swa-dungeons) · static client
        ──WSS────▶ Traefik (vm-core) ──▶ dungeon container :2567 · server
```

See [[deployment]] and [[0006-personal-azure-hosting]].

## Development versus production

In development, both client and server consume `@dungeon/shared` **from source** through the `source` export condition, so `shared` does not need rebuilding. Production builds use `shared/dist`. See [[local-development]].
