---
tags: [game, editor, ugc]
code: packages/client/editor.html, packages/client/src/editor/
---

# Dungeon editor

The phase 3 user-generated content tool. It is a separate page, `editor.html`, linked from **Crear** on the start screen ("Abrir el editor"). It edits the [[map-format]] directly.

## Tools

Keys in brackets.

| Tool | Click on… | Notes |
|---|---|---|
| Elegir [V] | any object | Selects it for the inspector. `Supr`/`Backspace` deletes the selection, `Esc` clears it |
| Muro [M] / Suelo [S] / Foso [F] | any tile | Paint by dragging. The brush bar picks the shape: **A mano** (freehand), **Rectángulo** (filled, from one corner to the opposite one) or **Contorno** (only the border). `Shift` + drag always draws a filled rectangle. Objects that no longer fit are removed or reoriented. The spawn tile cannot be painted over |
| Entrada [E] | floor | Moves the spawn. Clicking it again turns it |
| Salida [X] | floor | Moves the exit |
| Antorcha [A] / Palanca [P] | a wall next to floor | Each click moves it to the next face that looks onto floor, then removes it. A lever is used from the face it is on |
| Placa [L] | floor | Places a plate and selects it. Mode (`HOLD` outlined / `LATCH` filled) and timer are set in the inspector |
| Puerta [D] | floor | Places a door and selects it. Type, how it opens, initial state, key and logic are set in the inspector |
| Pinchos [T] | floor | Toggles the trap |
| Enemigo [K] | floor | Places the enemy chosen in the brush bar (skeleton, giant rat, ogre, acolyte). Clicking it again turns it |
| Cofre [C] | floor | Places a chest (it blocks its tile). Clicking it again turns it. Contents in the inspector |
| Objeto [O] | floor | Places the item chosen in the brush bar (gold, potion, or a key of each colour) |
| Enlazar [N] | door, then triggers | Each click on a lever or plate cycles its link: **must be active** (yellow dashed line) → **must be inactive** (red line, "NO" badge, stored as `!id`) → removed. Doors with a key lock cannot be linked |
| Borrar [B] or right-click | any tile | Removes the object, but never the spawn. Drag to erase several tiles, or use **Rectángulo** (or `Shift` + drag) to clear an area |

There are also undo and redo (Ctrl+Z / Ctrl+Y, 100 steps), map size between 5 and 128 per side (`MAX_SIZE` is the rules' `MAX_MAP_SIZE`; the canvas scrolls when the map does not fit, with cells of 14 to 44 px), a name, and JSON import and export.

## Brush bar and inspector

- The **brush bar** under the tools shows the variants of the current tool: the enemy type for Enemigo and the item for Objeto. The door brush is set from the inspector.
- The **inspector** (right column) edits the selected object. Every change goes through undo.

| Object | Fields |
|---|---|
| Door | Door, portcullis or **muro móvil** (🧱 brush; a moving wall that only triggers move it, so its inspector shows only the direction it slides back in and the conditions; the canvas shows that direction as an arrow). Opens with: **a mano** (manual, with "starts open"), **mecanismos** (linked triggers, `Todas`/`Cualquiera` logic, a list of conditions where each one can be switched between active and inactive or removed) or **llave** (key colour) |
| Lever | Timer: off or 1–120 s (it springs back) |
| Plate | `HOLD` or `LATCH`. A `HOLD` plate can have a timer that keeps it active after it is released. **La hunde**: anyone, only players (👤) or only enemies (💀) |
| Chest | Gold, key (none or a colour), potion |
| Item | Type, gold amount, key colour |
| Enemy | Type |

## How the canvas shows mechanics

- Doors that start open are drawn dashed; key doors carry a lock in the key's colour; `ANY` doors show a "1+" badge.
- Timed levers and plates show a "Ns" badge. Plates only for players show 👤 and plates only for enemies show 💀.
- While dragging a rectangle, the tiles it will cover are previewed. `Esc` cancels it. The whole rectangle is one undo step.
- Links to a trigger that must be inactive are red with a "NO" badge.
- Chests, items and enemies use emoji icons; keys are drawn in their colour.
- The selected object is outlined.
- A chest's front is a yellow dot on that side of its tile. It is drawn last, so the selection outline, the problem outlines and the cursor never cover it.
- The tile under the cursor gets a light tint drawn beneath the objects, plus a thin outline on top.

See [[mechanisms]] for the rules behind these options.

## Live checks

The issues panel runs `lintDungeon` on every change (see [[map-format]]). **Errors** (red) block saving and testing. **Warnings** (orange) are advice. Clicking an issue highlights its tile.

## Publishing flow (anti-troll rule)

1. **Probar offline:** the map is put in `localStorage` (`dungeon.editor.testMap`) and the game opens with `?mode=offline&testmap=1&autostart`. No account or server is needed.
2. **Guardar:** requires an account, and stores the dungeon as a **draft** (`POST`/`PUT /api/dungeons`).
3. **Validar online:** opens the game with `?mode=online&dungeon=<id>`. The server puts the author in a private one-player room. **Reaching the exit publishes the dungeon**, if the map has not changed since the room opened.
   The same can be done from the start screen with **Crear → Jugar y publicar**.
4. Published dungeons appear in the start screen list for everyone, guests included. Their author then places them on a plot of the [[world-map]] from **Crear**.
5. **Saving a changed map unpublishes it.** The editor asks first if the dungeon was published.

## Local state

- The open document autosaves to `localStorage` (`dungeon.editor.draft`), so a reload loses nothing.
- When the window regains focus, the editor reloads the account's dungeons. That is how it notices a validation done in another tab.

## Code

| File | Contents |
|---|---|
| `src/editor/model.ts` | Editing operations on `DungeonMapData` (no DOM): `applyTool`, `cleanup`, `resize`, `newMap`, selection helpers (`objectAt`, `removeObject`) and `cycleLink` |
| `src/editor/draw.ts` | Top-down canvas drawing |
| `src/editor/inspector.ts` | The inspector panel: `renderInspector` builds the fields for the selected object |
| `src/editor/main.ts` | Page wiring: tools, brushes, selection, mouse, keys, undo, server calls |
| `src/ui/account.ts` | Sign-in widget, shared with the start screen |
| `src/net/api.ts` | HTTP API client and the stored session (`dungeon.session`) |

**Adding an object type** means extending the [[map-format]], `validateDungeonData` and `normalizeDungeonData`, `lintDungeon`, `applyTool` and `cleanup`, `drawMap`, the inspector and the tool list, and of course the simulation and renderer.
