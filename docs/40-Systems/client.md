---
tags: [system, client]
code: packages/client/src/
---

# Client

Vite 8 with TypeScript, Three.js 0.187 and Tailwind 4 (through `@tailwindcss/vite`). It is a static site with **two pages**: the game (`index.html`) and the dungeon editor (`editor.html`, see [[dungeon-editor]]). It builds to `packages/client/dist`.

## Structure

| Path | Contents |
|---|---|
| `index.html` | The HUD and start screen markup (Tailwind). Loads `style.css` with a `<link>` to avoid an unstyled flash |
| `src/main.ts` | Start screen: class, mode, account, world map and dungeon, key scheme and quality pickers. Places the player's published dungeons on plots. Kicks off texture generation and creates `Game`. With `?testmap`, plays the editor's map offline |
| `src/game/Game.ts` | Orchestrator: connects the `GameConnection`, the input, the renderer and the HUD. Turns events into log lines and effects |
| `src/game/Input.ts` | Keyboard and clicks, a queue of up to 3 commands, repeat while held |
| `src/game/controls.ts` | Key schemes (see [[controls-and-hud]]) |
| `src/game/MockParty.ts` | 3 simulated allies for the party panel in offline mode |
| `src/net/` | `GameConnection` and its `OfflineConnection` and `OnlineConnection` implementations. `api.ts` is the HTTP API client and stored session; `config.ts` holds the server URL and editor keys |
| `src/ui/account.ts` | Sign-in widget, shared with the editor |
| `src/ui/worldMap.ts` | The world map canvas: terrain drawn once at 1 px per tile and scaled, markers, drag and wheel zoom, hit testing, plot picking (see [[world-map]]) |
| `src/editor/` | The dungeon editor (see [[dungeon-editor]]) |
| `src/hud/Hud.ts`, `Minimap.ts` | HUD and minimap with fog |
| `src/render/DungeonRenderer.ts` | Three.js scene: map geometry, lights, mechanisms, entities, effects |
| `src/render/stone.ts`, `stone.worker.ts`, `textures.ts` | Procedural stone and materials (see [[scene-rendering]]) |
| `src/render/spriteSheets.ts`, `sprites.ts` | Sprite sheets and procedural fallback sprites (see [[sprites]]); `sprites.ts` also draws text labels and chat speech bubbles (see [[scene-rendering]]) |
| `public/sprites/*.webp` | Character atlases |
| `public/staticwebapp.config.json` | SPA fallback, cache headers and security headers for Static Web Apps |

## Modes and server URL

- **Mode:** `?mode=`, then `VITE_GAME_MODE`, otherwise `offline`.
- **Server:** `?server=`, then `VITE_SERVER_URL`, otherwise `ws://<same host>:2567`. The HTTP API is the same host with `http(s)://`.
- **Online menu:**
  - The account widget handles sign-in and sign-up; the session is stored in `localStorage` as `dungeon.session`.
  - Signed in, its **Cuenta** button opens a panel to change the password (current one plus the new one twice) and to delete the account (password plus a `confirm()`). The same widget is in the editor.
  - The character name does not depend on the session: the field stays editable when signed in. The last name used is saved in `localStorage` as `dungeon.playerName`.
  - The dungeon picker lists the test crypt, the published dungeons and the player's own drafts. `?dungeon=<id>` preselects one.
  - A `401` from the API clears the stored session.
  - **Group** picker: *Público* (no `party`), *Privado* (`party: "new"`) or *Con código* (a text field; `normalizePartyCode` checks it before connecting). `?party=<code>` preselects the code, which is what invite links use.
  - In a private instance the HUD shows "👥 Grupo <code> · copiar enlace" under the minimap; a click copies the invite link (the current URL with `mode=online`, `dungeon` and `party`, without `name`, `class` and `autostart`). The welcome log explains it. After a private `WELCOME`, `OnlineConnection` keeps the code as its `party`, so a reconnection that cannot resume returns to the same group instead of opening another.
  - The start screen scrolls when it does not fit the window (`m-auto` panel in an `overflow-y-auto` container).
  - `checkSession()` also stores `isAdmin` from `/api/me` in the session. An admin's picker adds a "Retiradas por moderación" group, and a button under the dungeon info unpublishes the selected published dungeon (asking the reason with `prompt()`) or restores an unpublished one. Owners see their unpublished dungeons with the reason, in the picker and in the editor's list ("retirada").
- If the **first** connection fails, the start screen shows the error, or "¿Está el servidor arrancado?", and nothing is retried.
- **Reconnection:** if the socket drops after entering, `OnlineConnection` retries after 0.5, 1, 2 and 4 s, then every 8 s, for up to 10 attempts (about a minute). It then sends `JOIN` again, with the `resumeToken` of the last `WELCOME` as `resume` (see [[0015-resume-after-a-drop]]).
  - The status goes `reconnecting` → `connected`. The log shows "Conexión perdida. Reconectando…" once, then "Reconectado: sigues donde estabas." when the server gave the same player back (`resumed`), or "Reconectado al servidor como un personaje nuevo." when it no longer held it.
  - On a second `WELCOME`, `Game` rebuilds the map and clears the entity sprites. A new player also resets the "cleared" flag; a resumed one keeps it.
  - `dispose()` closes the socket with code 1000, so the server frees the slot at once instead of holding the player.
  - The party panel shows "📡 sin conexión" for a player the server is holding (`Entity.away`).
  - An `ERROR` from the server (wrong protocol, room full) is not retried. When the attempts run out, the log asks the player to reload.

## Configuration

- `vite.config.ts` reads `VITE_*` from the repo root `.env` (`envDir: '../..'`) and resolves `@dungeon/shared` from source (`source` condition).
- In development only, `window.__game` exposes the `Game` instance for debugging from the console.

## Development notes

- **A hidden preview tab throttles `requestAnimationFrame`.** Frame rate measurements in a hidden pane are meaningless, and HUD updates can look stale. For GPU timing, use `renderer.render` followed by a synchronous `gl.readPixels`.
- The simulation only sends snapshots when something changes. When forcing states from the console, a turn and back produces one.
