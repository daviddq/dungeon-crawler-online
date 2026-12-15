---
tags: [system, rendering]
code: packages/client/src/render/DungeonRenderer.ts, stone.ts, stone.worker.ts, textures.ts
---

# Scene rendering

Three.js with `WebGLRenderer`. See [[0004-procedural-stone]] for why the stone is procedural.

## Geometry and camera

| Constant | Value |
|---|---|
| `TILE` | 2 world units per tile |
| `WALL_H` | 2.4 |
| `EYE_HEIGHT` | 1.12 |
| `CAM_BACK` | 0.55 (camera set back from the tile centre) |
| `PIT_DEPTH` | 5 |
| `MOVE_LERP_MS` | 150 |

- Grid x maps to world +X and grid y to world +Z. Camera yaw is `-dirIndex × π/2`.
- Walls are generated **only for faces that touch a floor tile** and merged into one mesh per material, so draw calls stay low (about 25).
- Pits are shafts with walls going down to a black bottom.
- Doors, portcullises, levers, plates, spikes and the exit rune are separate meshes with their own animation.
- **Moving walls** (`buildMovingWall`): a box the size of the tile with the wall material and the same subdivision as the walls. It slides back 0.4 tiles in the map's `slide` direction and then sinks below the floor at constant speed, in the same `MOVING_WALL_MS` (2.6 s) during which the rules keep the tile blocked, with a slight camera rumble within 4 tiles.
- **Filtered plates** carry a glowing mark on top (`plateMarkTexture`, a Canvas texture): blue footprints for `PLAYERS`, red claw marks for `ENEMIES`. The mark moves with the plate.
- **Key locks** (`buildLock`): a lock plate on both faces of a door, or a padlock hanging from a portcullis, in the key's colour (`KEY_COLOR_DEFS`). It disappears when the door id enters the snapshot's `used` list.
- **Chests** (`buildChest`): a box with a dark interior and a half-cylinder lid on a pivot, with brass bands and a wood material cloned from the door texture and brightened. The lid carries a flat plank underneath: the half-cylinder alone is open below, so once swung back only its back faces faced the camera and the lid seemed to vanish. A bed of coins shows inside only if the chest holds gold, and hides once the chest is in `used`. The lid swings open (`rotation.x = -open × 1.85`) with a warm flash that fades out when it is fully open.
- **Chest loot** (`spawnChestLoot`, on a `LOOT` event whose `sourceId` is a chest): coins (more for more gold, at most 18) arc out of the chest on a Bézier curve and fly to whoever opened it, below and ahead of the camera for your own player. Then one tag per thing found rises from the chest and fades in about 2 s: `+N oro`, `Llave <colour>` in the key's colour, `Poción` (`+N PV` if it healed) or `Solo polvo` for an empty chest. Tags are canvas sprites with a drawn icon (`lootTagTexture`), stacked so the first one ends on top, and drawn over the scene (`depthTest: false`).
- **Items** (`buildItem`): a pile of coins, a floating potion or a floating key with a coloured glow. They bob and spin; when picked up they rise and fade out in 450 ms.
- **Projectiles:** the `PROJECTILE` event from a ranged enemy spawns a green bolt (`spawnBolt` with the `darkBoltTex` texture) from the enemy to its target.

## Chat speech bubbles

Every `CHAT` event shows the text as a speech bubble ([[0013-chat-speech-bubbles]]). `DungeonRenderer.handleEvent` calls `showSpeech(fromId, text, now)`; nothing else in the client changes, so offline and online behave the same.

- **Texture:** `speechBubbleTexture(text)` in `sprites.ts` draws a parchment box with a tail on a Canvas sized to the text. `wrapText` wraps at 420 px of 30 px Georgia, splits words that are too long, and cuts at 6 lines with an ellipsis (the 140-character limit fits in about 5).
- **Other players:** the bubble is a sprite in the entity's group, anchored by its tail at `BUBBLE_BASE_Y` (2.3, above the name label). It grows with the depth from the camera (`depth / 3.2`, between 1 and `BUBBLE_MAX_GROW` = 4), so it stays readable down a corridor. When the speaker is close, it is lowered (down to 1.3) so its top stays inside the view.
- **Own bubble:** the player is never drawn in first person, so their own bubble is a sprite attached to the camera, centred and slightly below the middle of the screen (`SELF_BUBBLE_Y`). This is how the speaker sees their own phrase, also offline, where nobody else is in the scene.
- **Lifetime:** `speechDurationMs(text)` = 2.5 s + 60 ms per character, between 3.5 and 10 s. The bubble pops in over 140 ms and fades out in the last 400 ms. A new message from the same player replaces the bubble; it also goes away with the entity, and on reconnection (`clearEntities`).
- Bubbles ignore depth, fog and tone mapping (`depthTest: false`, `toneMapped: false`), like the name labels, so they also show through walls.

## Procedural stone

`stone.ts` → `generateStone(options)` builds a **height map** of irregular blocks:

- chipped edges, chisel relief, clustered pitting and a few cracks;
- recessed mortar joints;
- grime and damp at the bottom, streaks and moss.

Four maps come out of it: **color** (with cavity occlusion), **normal**, **roughness** (damp areas are glossier) and **displacement**.

- **The mortar is at height 0 along the texture edges:** neighbouring variants fit together and no cracks open in the geometry.
- Generation runs in a **Web Worker pool** (`stone.worker.ts`; up to 4 workers, depending on the CPU's cores) while the menu is showing. It takes about 0.6 s per 1024 px texture, and the menu shows "Tallando la piedra… n/6".
- If workers are not available, it falls back to the main thread.

`textures.ts` → `createDungeonMaterials(quality)`:

| | High | Low |
|---|---|---|
| Resolution | 1024 px | 512 px |
| Wall variants | 3 | 2 |
| Floor variants | 2 | 2 |
| Displacement | Walls 0.055 · floor 0.04 · ceiling 0.05 | None |
| Subdivision | Walls 32×36 · floor 20×20 · ceiling 8×8 | 1×1 |

- Variants are assigned per tile with a deterministic hash. Each floor slab is also rotated a random multiple of 90°.
- **`floorFlat`:** floor without displacement for the tiles holding the exit, plates, spikes, chests or items, because the relief would hide them. **New flat objects on the floor must be added to that condition** in `buildMap`.
- The door is still a Canvas texture with a `bumpMap`.
- Quality is chosen on the start screen, saved under `dungeon.quality`, and can be forced with `?quality=`.

## Lighting

| Light | Settings |
|---|---|
| Torches (7 in the test map) | Pool of at most 8 `PointLight(0xffad6b, 9, 11, 1.7)`, with shadows (1024², bias −0.004) and flicker, assigned to the torches nearest the camera ([[0009-torch-light-pool]]) |
| Player light (follows the camera) | `PointLight(0xffd2a8, 6.5, 8.5, 1.3)` (`PLAYER_LIGHT`), no shadows. Its range of 8.5 units limits what you see without torches to about 4 tiles |
| Ambient fill | `HemisphereLight(0x5a6478, 0x241a12, 0.8)`, cool |
| Exit | `PointLight(0x55ccff, 2.5, 5, 2)` |

- `ACESFilmicToneMapping`, exposure 0.95, fog `Fog(0x030201, 3, 15)`, pixel ratio capped at 1.5, `PCFShadowMap` (`PCFSoftShadowMap` is deprecated in this version of Three).
- **Static shadows:** torches use `shadow.autoUpdate = false`. `markShadowsNear(pos)` only asks for a new shadow map from the torches within range of a door, lever, plate or spike trap **while it moves**.
- **Torch light pool:** each torch is only a visual. `assignTorchLights()` runs when the camera has moved half a unit; a light whose torch drops out of the nearest 8 fades out, moves, recomputes its shadow map once and fades in. The light count is fixed per map, so reassigning never recompiles shaders. Without the pool, more than about 13 torches overflowed the 16 texture units of the stone shader and the walls disappeared.

## Measured performance

Measured on an RTX 4090, high quality, about 613,000 triangles:

- ~3.3 ms per frame with static shadows;
- ~8 ms when all 7 torches recompute their shadows at once.

It has not been measured on modest hardware; low quality is meant for it.

## Known visual artefacts

- Under grazing light, **diagonal shadow bands** below each course of blocks. They are the real shadow of the protrusions; lowering the wall `displacementScale` softens them.
- The scene is very warm overall. The torch colour was desaturated so the stone reads grey-warm rather than orange.
