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
| `src/main.ts` | Start screen wiring: welcome or map, character, session. Creates the modules below |
| `src/start/` | The start screen, one concern per file ([[0021-the-map-is-the-menu]]): `prefs.ts` (URL parameters and saved choices), `character.ts` (name and class form), `catalog.ts` (world and dungeons from the API), `mapScreen.ts` (map, dungeon popup, group, list, choosing a plot, moderation), `workshop.ts` ("Crear"), `settings.ts` (⚙), `launch.ts` (textures, connection and `Game`), `dom.ts` (helpers) |
| `src/game/Game.ts` | Orchestrator: connects the `GameConnection`, the input, the renderer and the HUD. Turns events into log lines and effects |
| `src/game/Input.ts` | Keyboard and clicks, a queue of up to 3 commands, repeat while held |
| `src/game/controls.ts` | Key schemes (see [[controls-and-hud]]) |
| `src/game/MockParty.ts` | 3 simulated allies for the party panel in offline mode |
| `src/net/` | `GameConnection` and its `OfflineConnection` and `OnlineConnection` implementations. `api.ts` is the HTTP API client and stored session; `config.ts` holds the server URL and editor keys |
| `src/ui/account.ts` | Sign-in widget, shared with the editor |
| `src/ui/worldMap.ts` | The world map canvas: terrain drawn once at 1 px per tile and scaled, markers, camera (drag, zoom, eased flights), hit testing, plot picking (see [[world-map]]) |
| `src/ui/mapAmbience.ts` | Clouds, waves, embers, snow glints and birds, as functions of time |
| `src/ui/motion.ts` | Whether menus are animated: the choice in ⚙, or the system's. CSS reads it from `data-motion` on `<html>` |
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
- Neither is shown on screen; they only change through the URL or the build.
- **Start screen, online** (what the player sees is in [[controls-and-hud]]):
  - The account widget handles sign-in and sign-up; the session is stored in `localStorage` as `dungeon.session`. Signed in, its **Cuenta** button opens a panel to change the password (current one plus the new one twice) and to delete the account (password plus a `confirm()`). It is mounted in "Crear", in the welcome's "Ya tengo cuenta" and in the editor.
  - `Catalog.refresh()` loads the published dungeons, the player's own, the world and, for admins, the unpublished ones. It runs at startup, when the session changes, when "Crear" opens and after each change. `?dungeon=<id>` selects one.
  - A `401` from the API clears the stored session.
  - **Group:** **Entrar** sends no `party`, "Crear un grupo privado" sends `party: "new"`, and a code is checked by `normalizePartyCode` before connecting. `?party=<code>` is what invite links use; it only applies to the dungeon of the link.
  - In a private instance the HUD shows "👥 Grupo <code> · copiar enlace" under the minimap; a click copies the invite link (the current URL with `mode=online`, `dungeon` and `party`, without `name`, `class` and `autostart`). The welcome log explains it. After a private `WELCOME`, `OnlineConnection` keeps the code as its `party`, so a reconnection that cannot resume returns to the same group instead of opening another.
  - `checkSession()` also stores `isAdmin` from `/api/me` in the session. For an admin, the card has a button to unpublish the selected dungeon (asking the reason with `prompt()`) or restore it, and the list adds "Retiradas por moderación". Owners see their unpublished dungeons with the reason in "Crear" and in the editor's list ("retirada").
- If the **first** connection fails, nothing is retried: the map shows the error in the dungeon's popup, and `Game.dispose()` releases the connection and the keyboard so the menu can be typed in. While connecting, the start screen is `inert`.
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
