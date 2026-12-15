---
tags: [history, session]
date: 2026-12-15
commits: 8702770
---

# 2026-12-15 · A living map

## Request

The user liked the new start screen but found the map static. They asked for clouds and similar, some UI animation, the enter card as a popup with a beak on the clicked dungeon, and the camera centring that dungeon with easing.

## What was done

- **Map:** clouds with shadows, waves along the coast, embers in the volcano, glints in the snow and flocks of birds. Markers pulse, grow under the pointer and have a turning ring when selected.
- **Camera:** eased flights to the chosen dungeon and eased zoom buttons.
- **Popup** anchored to the dungeon, instead of the card in the corner. Server errors moved to a notice at the bottom, since the popup may be closed.
- **UI:** panels slide in, dialogs fade, the main button has a sheen, the gear and the hammer move on hover, and the welcome is lit by a candle.
- **"Animaciones del menú" in ⚙**, because the user's Windows asks for reduced motion. See [[0022-living-map-and-dungeon-popup]].

## Checks

Build and tests pass. In the browser, with a mock API with seven dungeons: centring near the edges, the popup above and below, a dungeon without a plot, Escape, clicking empty map, 375×700 with the group options open, server down, failed entry, choosing a plot, and a real game in the crypt against a local server. In Chrome at 2560×1311 the frame rate was the same with and without the map (32 fps, the limit of that display).

## Deployment

Pushed and deployed on 2026-12-15 at the user's request. Client only (`c8a99fa`): server and shared have not changed since `aa0ff41`. The live site serves `main-CvXwyOy8.js`; the animated map and the popup on the published dungeon were checked in Chrome without console errors. No game was played in production.
