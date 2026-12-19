# Dungeon Crawler Online

A tile-based multiplayer 3D dungeon crawler in the browser, in the tradition of
the classic first-person grid crawlers. **TypeScript · Three.js ·
Node.js (WebSockets) · PostgreSQL.**

Current status: **phase 3**. A playable prototype (offline and online) with the
12×12 test crypt, user accounts and a **2D dungeon editor**: dungeons are
published once their author clears them.

**Documentation:** the Obsidian vault in [`docs/`](docs/README.md) is, together
with the code, the project's source of truth: vision, decisions (ADRs), rules,
systems, operations and session history.

---

## Layout

```
dungeon-crawler-online/
├─ packages/
│  ├─ shared/                 Pure logic (no DOM or Node), shared by client and server
│  │  ├─ src/types.ts         Tile, Door, Entity, DungeonMapData (= dungeons.map_data), events
│  │  ├─ src/direction.ts     N/E/S/W facings, turns, relative movement
│  │  ├─ src/map.ts           validateDungeonData + parseDungeon (JSON -> tiles)
│  │  ├─ src/lint.ts          lintDungeon (ids, links, reachability) + normalizeDungeonData
│  │  ├─ src/movement.ts      canMoveTo (walls, pits, doors, occupancy) + BFS
│  │  ├─ src/triggers.ts      Levers / plates (HOLD | LATCH) -> linked doors
│  │  ├─ src/combat.ts        Skills, GCD, cooldowns, damage formula, classes
│  │  ├─ src/ai.ts            AI: detection, chase and telegraphed attack
│  │  ├─ src/simulation.ts    DungeonSimulation: the authoritative simulation (20 Hz tick)
│  │  ├─ src/protocol.ts      Client/server messages + validation
│  │  ├─ src/maps/test-dungeon.json   12×12 test map
│  │  └─ test/                Tests (node:test)
│  ├─ client/                 Vite + Three.js + TailwindCSS
│  │  ├─ src/render/          Geometry, procedural stone in Web Workers (colour/normal/roughness/displacement), sprites
│  │  ├─ src/hud/             HUD (party, skills, log/chat, puzzles) + minimap with fog
│  │  ├─ src/net/             OfflineConnection / OnlineConnection (WebSocket, reconnection) + HTTP API
│  │  ├─ src/game/            Orchestrator, input, key schemes (controls.ts), mock party
│  │  ├─ src/editor/          2D dungeon editor (editor.html)
│  │  └─ src/ui/              Account widget (start screen and editor)
│  └─ server/                 Node: WebSocket + HTTP API, one room per dungeon, PostgreSQL
│     ├─ src/db/              Connection (pg / PGlite), SQL migrations, repository
│     ├─ src/api.ts           Accounts and dungeons (HTTP)
│     └─ src/RoomManager.ts   Test crypt, published rooms and validation rooms
├─ tsconfig.base.json         Strict TypeScript (noUncheckedIndexedAccess, etc.)
└─ .env.example
```

**Key decision:** the same `DungeonSimulation` class runs on the server
(online mode) and in the browser (offline mode). There are no two
implementations of the rules to keep in sync, and offline mode is an exact test
bench for the server.

---

## Requirements

- Node.js ≥ 22 (tested with 24) and npm ≥ 10
- Nothing else: in development the database is [PGlite](https://pglite.dev) (PostgreSQL in WebAssembly,
  inside the server process), stored in `.data/pglite`.

## Getting started

```powershell
cd dungeon-crawler-online
npm install
copy .env.example .env     # optional; without .env everything runs in memory
```

### Play offline (the quickest)

```powershell
npm run dev:client
```

Open <http://localhost:5173>, pick a class and press **Enter the dungeon**.

### Play online (authoritative server)

```powershell
npm run dev
```

Starts the server (`ws://localhost:2567`) and the client together. Open
<http://localhost:5173/?mode=online> in **two tabs** to see two players in the
same dungeon.

URL shortcuts: `?mode=online|offline`, `?name=Ana`, `?class=mage`,
`?server=ws://host:2567`, `?autostart` (skips the menu).
The default mode can be set with `VITE_GAME_MODE` in `.env`.

Server health: <http://localhost:2567/health>

### Controls

| Key | Action |
| --- | --- |
| `W` / `↑`, `S` / `↓` | Step forward / back 1 tile |
| `A` / `←`, `D` / `→` | Turn 90° *(default)* |
| `Q`, `E` | Strafe *(default)* |
| `F` or click in the scene | Interact (levers, doors) |
| `1` (or `Space`) `2` `3` `4` | Strike · Block · Spell/Shot · Potion |
| `Enter` | Chat |

The turn/strafe scheme is configurable: **"A/D turn"** (default) or **"Q/E
turn"** (classic). Pick it on the start screen or with the ⚙ button under the
D-pad; it is saved in `localStorage`. The ←/→ arrows always turn.

The HUD also has clickable controls (a D-pad showing each button's key, and the
skill bar).

### Graphics

The stone (walls, floor and ceiling) is generated in code when the page loads, without downloading images. `src/render/stone.ts` computes a height map per surface: irregular ashlars with chipped edges, chisel relief, pitting, cracks, recessed joints, dirt, damp and moss. That map yields four textures:

| Map | Purpose |
| --- | --- |
| Colour | Each block's tint, with cavity occlusion already applied |
| Normals | Fine lighting detail |
| Roughness | Wet sheen in the dirty areas |
| Displacement | Moves the vertices: blocks really stick out and cast shadows |

- **Variants:** 3 wall variants and 2 floor variants, assigned per tile. The floor is also rotated by a random 90° step so the repetition doesn't show.
- **Loading:** generation runs in a pool of Web Workers while the menu is shown (about 2-3 s).
- **Shadows:** torch shadows are static and only recomputed when a nearby door, lever, plate or trap moves.
- **Quality:** chosen on the start screen ("Graphics") and saved in the browser. It can also be forced with `?quality=low` or `?quality=high`.
  - **High:** 1024 px, subdivided geometry and displacement.
  - **Low:** 512 px, normal map only. For modest GPUs.

#### Characters and enemies

Characters are animated billboards built from painted sprite sheets (`packages/client/public/sprites/*.webp`). Each sheet is a 4×4 atlas of 512×768 cells:

| Row | Content |
| --- | --- |
| 0 · 1 · 2 | Front, side (facing right; left is mirrored) and back views: idle · step A · step B · attack |
| 3 | Front-facing actions. Skeleton: wind up · take a hit · crumble · dead. Classes: block · cast skill · take a hit · downed |

There are sheets for the skeleton and the four classes (warrior, mage, ranger and cleric).

The client picks the view by comparing where the entity faces with the direction to the camera, and the pose from the events (`WINDUP`, `SKILL_USED`, `DAMAGE`, death) and the tile movement. Each sheet's layout is in `src/render/spriteSheets.ts`; entities without a sheet use the procedural sprite.

The sheets are assembled with `python tools/sprites/build_sheets.py` (Pillow + NumPy + SciPy) from 4 16:9 strips per character on a magenta background, stored in `art/raw/` (not versioned). The script removes the background, separates the figures, matches scale and foot line, and produces the atlas and a preview in `art/preview/`. `glowTint` in `sheets.json` recolours the edges of warm glows that the magenta background tints pink (the cleric uses it).

When generating the strips in Gemini, turn on the **Create image** tool (`+` button → "Images", 16:9 ratio); without it, long conversations sometimes get a text-only reply.

### How to clear the Test Crypt

1. Turn west in the starting room and pull the **lever** (it opens the east door).
2. A **skeleton** patrols the central room. When it raises its weapon (`!` sign, orange bar) you have ~0.9 s to step off the tile or block (`2`).
3. Step on the **two pressure plates** (SW corner and the dead end to the E). In this map they stay on (`LATCH`); in co-op dungeons they can be `HOLD` (someone has to stay on them).
4. Go through the **portcullis** and reach the **exit rune**.

---

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Server (tsx watch) + client (Vite) |
| `npm run dev:client` / `npm run dev:server` | Each one on its own |
| `npm run build` | Builds `shared` → `server` → `client` (strict tsc + vite build) |
| `npm run typecheck` | Type check of every package |
| `npm test` | Tests |
| `npm start` | Built server (`packages/server/dist`) |
| `npm run preview` | Serves the client build |

In development, client and server consume `@dungeon/shared` **from source**
(the `source` export condition), so there is no need to rebuild `shared` to see
changes. The production build uses `shared/dist`.

---

## Database and accounts

PostgreSQL (see ADR-0007 in `docs/`). The server applies the migrations on
start-up (`packages/server/src/db/migrations.ts`).

- **Production:** `DATABASE_URL=postgres://…` (shared Postgres container on vm-core).
- **Development and tests:** without `DATABASE_URL`, PGlite is used in `.data/pglite`
  (`PGLITE_DIR=memory` for a throwaway database). Delete it to start from scratch.

Own accounts with username and password (scrypt hash, session tokens whose hash
is stored in the database). The client never touches the database: everything
goes through the server's own HTTP API (`/api/auth/*`, `/api/dungeons*`).

### Dungeon editor

`editor.html` (the "Dungeon editor →" link in the online menu). Paint the map,
place the entrance, exit, torches, levers, plates, doors, spikes and skeletons,
and link triggers to doors. Problems are shown live.

1. **Test offline:** play the map in the browser, with no server or account.
2. **Save** (needs an account): it is kept as a **draft**.
3. **Validate online:** you go in alone; reaching the exit **publishes** it and
   it shows up in the menu for everyone. Any later change to the map turns it back into a draft.

---

## Network architecture

```
Client ──{JOIN, MOVE, TURN, INTERACT, SKILL, CHAT}──▶ Server (Room → DungeonSimulation, 20 Hz)
Client ◀──{WELCOME, STATE(snapshot), EVENTS, ERROR}── Server
Client ──HTTP /api/*──▶ Server (accounts, editor dungeons) ──▶ PostgreSQL
```

`JOIN` optionally carries the session token and the chosen dungeon
(`PROTOCOL_VERSION` 2).

- **Authoritative:** the client only sends intents. The server checks
  collisions, cooldowns (GCD and per skill), movement pace (with 40 ms of
  network tolerance) and caps each connection at 30 messages/s.
- Snapshots are only sent when something changed. Events (damage, levers,
  telegraphs…) feed the log and the visual effects.
- No client-side prediction: 150 ms of interpolation hides the latency on a
  LAN. With high latency, prediction and reconciliation will be needed (see the roadmap).

---

## Roadmap

The living roadmap is in [`docs/10-Vision/roadmap.md`](docs/10-Vision/roadmap.md).
In short: phase 4 (biome world map, plots, camps) and phase 5
(progression, more enemies, client-side prediction, audio).
