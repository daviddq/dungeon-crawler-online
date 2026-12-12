---
tags: [system, client]
code: packages/client/src/
---

# Client

Vite 8 with TypeScript, Three.js 0.187 and Tailwind 4 (through `@tailwindcss/vite`). It is a static site: it builds to `packages/client/dist`.

## Structure

| Path | Contents |
|---|---|
| `index.html` | The HUD and start screen markup (Tailwind). Loads `style.css` with a `<link>` to avoid an unstyled flash |
| `src/main.ts` | Start screen: class, mode, key scheme and quality pickers. Kicks off texture generation and creates `Game` |
| `src/game/Game.ts` | Orchestrator: connects the `GameConnection`, the input, the renderer and the HUD. Turns events into log lines and effects |
| `src/game/Input.ts` | Keyboard and clicks, a queue of up to 3 commands, repeat while held |
| `src/game/controls.ts` | Key schemes (see [[controls-and-hud]]) |
| `src/game/MockParty.ts` | 3 simulated allies for the party panel in offline mode |
| `src/net/` | `GameConnection` and its `OfflineConnection` and `OnlineConnection` implementations |
| `src/hud/Hud.ts`, `Minimap.ts` | HUD and minimap with fog |
| `src/render/DungeonRenderer.ts` | Three.js scene: map geometry, lights, mechanisms, entities, effects |
| `src/render/stone.ts`, `stone.worker.ts`, `textures.ts` | Procedural stone and materials (see [[scene-rendering]]) |
| `src/render/spriteSheets.ts`, `sprites.ts` | Sprite sheets and procedural fallback sprites (see [[sprites]]) |
| `public/sprites/*.webp` | Character atlases |
| `public/staticwebapp.config.json` | SPA fallback, cache headers and security headers for Static Web Apps |

## Modes and server URL

- **Mode:** `?mode=`, then `VITE_GAME_MODE`, otherwise `offline`.
- **Server:** `?server=`, then `VITE_SERVER_URL`, otherwise `ws://<same host>:2567`.
- If the **first** connection fails, the start screen shows the error, or "¿Está el servidor arrancado?", and nothing is retried.
- **Reconnection:** if the socket drops after entering, `OnlineConnection` retries after 0.5, 1, 2 and 4 s, then every 8 s, for up to 10 attempts (about a minute). It then sends `JOIN` again.
  - The status goes `reconnecting` → `connected`. The log shows "Conexión perdida. Reconectando…" once, then "Reconectado al servidor.".
  - The server keeps no sessions: the player gets a new id and appears at the spawn point. If the room had emptied, the dungeon has reset too. On a second `WELCOME`, `Game` rebuilds the map and clears the entity sprites.
  - An `ERROR` from the server (wrong protocol, room full) is not retried. When the attempts run out, the log asks the player to reload.

## Configuration

- `vite.config.ts` reads `VITE_*` from the repo root `.env` (`envDir: '../..'`) and resolves `@dungeon/shared` from source (`source` condition).
- In development only, `window.__game` exposes the `Game` instance for debugging from the console.

## Development notes

- **A hidden preview tab throttles `requestAnimationFrame`.** Frame rate measurements in a hidden pane are meaningless, and HUD updates can look stale. For GPU timing, use `renderer.render` followed by a synchronous `gl.readPixels`.
- The simulation only sends snapshots when something changes. When forcing states from the console, a turn and back produces one.
