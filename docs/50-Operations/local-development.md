---
tags: [operations, development]
---

# Local development

## Requirements

- Node.js 22 or later (tested with 24) and npm 10 or later.
- Python 3 with Pillow, NumPy and SciPy, only to rebuild sprite sheets (see [[generating-sprites]]).
- No database to install: without `DATABASE_URL` the server uses PGlite (Postgres in WebAssembly) in `.data/pglite` (see [[database]]).

## Setup

```powershell
npm install
copy .env.example .env   # optional; without it the server uses PGlite in .data/pglite
```

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Server (`tsx watch`) and client (Vite) together |
| `npm run dev:client` / `npm run dev:server` | Each on its own |
| `npm run build` | Builds `shared` → `server` → `client` (strict `tsc` + `vite build`) |
| `npm run typecheck` | Type checking in every package |
| `npm test` | Shared tests, then server tests (`node:test` through `tsx`, the server's against in-memory PGlite) |
| `npm start` | Runs the built server (`packages/server/dist`) |
| `npm run preview` | Serves the client build |

**Before every commit:** `npm run build` and `npm test` must pass.

## Playing

- **Offline:** `npm run dev:client` and open http://localhost:5173.
- **Online:** `npm run dev`, then open http://localhost:5173/?mode=online in **two tabs** to see two players.
- **Server health:** http://localhost:2567/health.
- **Accounts and the editor:** with `?mode=online`, open "Create" on the map, create an account there, then "Open the editor" (http://localhost:5173/editor.html). See [[dungeon-editor]].
- **Fresh database:** stop the server and delete `.data/pglite`.
- **Another person on the LAN:**
  1. Run `npm run dev:server`.
  2. Run `npm run dev -w @dungeon/client -- --host`.
  3. The other person opens `http://<your-ip>:5173/?mode=online`. Windows Firewall may ask to allow Node on ports 5173 and 2567.

URL shortcuts are listed in [[controls-and-hud]]. Example: `?mode=online&name=Ana&class=mage&autostart`.

## Previews from Claude Code

The Claude desktop app's preview uses `.claude/launch.json`, with two configurations: `client` (port 5173) and `server` (port 2567). It is local to each machine and ignored by git (`.gitignore`), and so is `.claude/settings.local.json`. When a Claude session runs from a different folder, it needs its own `launch.json` pointing at this repo, with `npm --prefix <repo> run dev:client`.

## Debugging

- In development, `window.__game` exposes the `Game` instance in the console: its renderer, materials, connection and so on.
- In offline mode the whole simulation runs in the browser, which makes it the easiest place to reproduce a rule bug.
- If the client fails to resolve `@dungeon/shared` after moving the repo folder, run `npm install` again (see [[known-issues]]).
- The server type-checks against `shared/dist`. After changing `shared`, run `npm run build -w @dungeon/shared` before `npm run typecheck`, or the server reports missing exports.
