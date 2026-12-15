---
tags: [history, session]
date: 2026-12-15
commits: 0662c80, c66905d, c67aa4d
---

# 2026-12-15 · The map becomes the start screen

## Request

The user felt it was time to simplify the start screen: too many responsibilities mixed together, confusing for a new player. They asked for proposals and chose the first of three: the map as the menu.

## What was done

- **First visit:** a welcome panel with name, class and **Jugar**, straight into the crypt or the linked dungeon.
- **Map as the menu:** full screen, with the character in a corner, a card for the selected dungeon, a list, zoom buttons (there was no way to zoom on a touch screen), "Crear" and ⚙.
- **"Crear":** editor, account, own dungeons with their state, "Jugar y publicar" for drafts, and plots.
- **World map component:** starts filling the screen, centred on the selected dungeon; plots are only drawn while choosing one; names show from 5 px per tile.
- **Code:** `main.ts` went from about 500 lines to wiring; the rest is in `src/start/`.
- **Fixed on the way:**
  - After a failed attempt to enter, the dead `Game` kept its keyboard listeners, so W, A, S, D, Q, E, F, M and the digits could not be typed in the menu. `Game.dispose()` now releases them.
  - The exit portal only kept the dungeon selected if it was already in the URL. It now sets `?dungeon=` from the room.
  - Connection errors no longer show the server URL or `npm run dev:server`.
- [[0021-the-map-is-the-menu]] records the decision.

## Checks

In the browser, against an in-memory server on another port:

- First visit into the crypt; second visit on the map; class remembered.
- Author: sign up, publish a draft by clearing it, choose a plot, and see it on the map and in the list.
- Invite: expired code (message, then entering without the group), a private group created from the card, and a second tab joining it by link.
- Exit portal back to the map, zoomed on the plot with the dungeon selected.
- Admin: unpublish and restore. Server down. Offline, and the editor's offline test.
- 1280×800 and 375×700.

`npm run build` passes; `npm test`: 39 shared, 36 server.

## Deployment

Pushed and deployed on 2026-12-15 at the user's request. Client only (`05f0dd6`): neither `packages/server` nor `packages/shared` changed since `aa0ff41`. The live site serves `main-Bp4t2jzr.js`; the welcome and the map, with the published dungeon on its plot, were checked in Chrome without console errors. No game was played in production.

## Pending

- "Cripta de Pruebas" reads as unfinished to a newcomer. Renaming it was suggested, not decided.
- Deep links that skip the menu when the character is already set (see [[roadmap]]).
