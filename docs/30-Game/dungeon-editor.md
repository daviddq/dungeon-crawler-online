---
tags: [game, editor, ugc]
code: packages/client/editor.html, packages/client/src/editor/
---

# Dungeon editor

The phase 3 user-generated content tool. It is a separate page, `editor.html`, linked from the online menu ("Editor de mazmorras →"). It edits the [[map-format]] directly.

## Tools

Keys in brackets.

| Tool | Click on… | Notes |
|---|---|---|
| Muro [M] / Suelo [S] / Foso [F] | any tile | Paint by dragging. Objects that no longer fit are removed or reoriented. The spawn tile cannot be painted over |
| Entrada [E] | floor | Moves the spawn. Clicking it again turns it |
| Salida [X] | floor | Moves the exit |
| Antorcha [A] / Palanca [P] | a wall next to floor | Each click moves it to the next face that looks onto floor, then removes it. A lever is used from the face it is on |
| Placa [L] | floor | Toggles `HOLD` (outlined) / `LATCH` (filled) |
| Puerta [D] | floor | Toggles `DOOR` / `PORTCULLIS` and selects the door for linking |
| Pinchos [T] | floor | Toggles the trap |
| Esqueleto [K] | floor | Adds a skeleton. Clicking again turns it |
| Enlazar [N] | door, then triggers | Toggles each lever or plate in the selected door's `lockedBy`. Dashed lines show the links |
| Borrar [B] or right-click | any tile | Removes the object, but never the spawn |

There are also undo and redo (Ctrl+Z / Ctrl+Y, 100 steps), map size between 5 and 40 per side, a name, and JSON import and export.

## Live checks

The issues panel runs `lintDungeon` on every change (see [[map-format]]). **Errors** (red) block saving and testing. **Warnings** (orange) are advice. Clicking an issue highlights its tile.

## Publishing flow (anti-troll rule)

1. **Probar offline:** the map is put in `localStorage` (`dungeon.editor.testMap`) and the game opens with `?mode=offline&testmap=1&autostart`. No account or server is needed.
2. **Guardar:** requires an account, and stores the dungeon as a **draft** (`POST`/`PUT /api/dungeons`).
3. **Validar online:** opens the game with `?mode=online&dungeon=<id>`. The server puts the author in a private one-player room. **Reaching the exit publishes the dungeon**, if the map has not changed since the room opened.
4. Published dungeons appear in the start screen menu for everyone, guests included.
5. **Saving a changed map unpublishes it.** The editor asks first if the dungeon was published.

## Local state

- The open document autosaves to `localStorage` (`dungeon.editor.draft`), so a reload loses nothing.
- When the window regains focus, the editor reloads the account's dungeons. That is how it notices a validation done in another tab.

## Code

| File | Contents |
|---|---|
| `src/editor/model.ts` | Editing operations on `DungeonMapData` (no DOM): `applyTool`, `cleanup`, `resize`, `newMap` |
| `src/editor/draw.ts` | Top-down canvas drawing |
| `src/editor/main.ts` | Page wiring: tools, mouse, keys, undo, server calls |
| `src/ui/account.ts` | Sign-in widget, shared with the start screen |
| `src/net/api.ts` | HTTP API client and the stored session (`dungeon.session`) |

**Adding an object type** means extending the [[map-format]], `validateDungeonData` and `normalizeDungeonData`, `lintDungeon`, `applyTool` and `cleanup`, `drawMap` and the tool list, and of course the simulation and renderer.
