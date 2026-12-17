---
tags: [system, rendering, sprites]
code: packages/client/src/render/spriteSheets.ts, DungeonRenderer.ts, sprites.ts
---

# Sprites

Characters and enemies are **billboards** that always face the camera, animated from painted atlases. See [[0005-painted-sprite-sheets]].

## Atlas

Each atlas is 4×4 cells of 512×768 px, stored in WebP at `packages/client/public/sprites/<name>.webp`.

| Row | Columns |
|---|---|
| 0 · front view | idle · step A · step B · attack |
| 1 · side view (facing right) | idle · step A · step B · attack |
| 2 · back view | idle · step A · step B · attack |
| 3 · actions (front) | Enemies: windup · hurt · dying · dead. Classes: block · cast · hurt · dead |

Registered sheets:

| Sheet | Standing height (world units) |
|---|---|
| `skeleton` | 1.68 |
| `rat` | 1.5 (reference frame at `refHeight` 0.5, so about 0.75) |
| `ogre` | 1.94 (`refHeight` 1.08, about 2.1) |
| `cultist` | 1.7 |
| `warrior` | 1.72 |
| `mage` | 1.70 |
| `ranger` | 1.64 |
| `cleric` | 1.74 |

The cell is bigger than the standing figure (`CELL_STAND = 0.74`), which leaves room for raised weapons. The feet sit at 3 % from the bottom of the cell.

## Choosing view and pose

Every frame, `updateEntityVisual`:

1. **View:** the dot product between the entity's facing and the direction to the camera. Above 0.6 it is `front`, below −0.6 `back`, and in between `side`. Side views of entities facing screen-left are **mirrored** with a negative `repeat` on the texture.
2. **Pose,** in order of priority:
   - Death: `dying` for 300 ms, then `dead`. The corpse stays 8 s and fades over 1 s.
   - `hurt` (260 ms after `DAMAGE`), `windup` (while the `WINDUP` lasts), `cast` (420 ms after a `RAY`, `WARD` or `BLINK` skill), `block` (450 ms after blocking a blow). **Actions are only shown when the entity is seen from the front;** otherwise the closest directional pose is used.
   - `attack` (320 ms after a `MELEE` or `CHARGE` skill, or during a windup or cast from behind or the side).
   - `walkA` and `walkB` alternate on each tile step (280 ms).
   - Otherwise `idle`.
3. **Cell:** `showCell(tex, row, col, flip)` sets `offset` and `repeat` on the entity's **clone** of the texture. Clones share the image, so it downloads only once.

Entities with no sheet use the procedural Canvas sprite in `sprites.ts`. Health bars and the "!" alert are separate sprites above the figure.

## Adding a character

See [[generating-sprites]]. In short: generate 4 strips, add them to `tools/sprites/sheets.json`, run `build_sheets.py`, and register the sheet in `ENEMY_SHEETS` or `CLASS_SHEETS` with its `standHeight` and `actions` cells.
