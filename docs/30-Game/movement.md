---
tags: [game, rules]
code: packages/shared/src/movement.ts, direction.ts, simulation.ts
---

# Movement

## Coordinates and facing

- The grid is `tiles[y][x]`. `N` is `-y`, `E` is `+x`, `S` is `+y` and `W` is `-x` (`direction.ts`).
- Each entity has a tile `(x, y)` and a facing.
- Moves are **relative to the facing**: `FORWARD`, `BACKWARD`, `STRAFE_LEFT` and `STRAFE_RIGHT`. `relativeToAbsolute` turns them into an absolute direction. Turns are `LEFT` and `RIGHT`, 90° each.

## What blocks a step

`canMoveTo(map, entities, x, y, ignoreId)` checks, in this order:

| Reason (`MoveBlockReason`) | When |
|---|---|
| `OUT_OF_BOUNDS` | Outside the map |
| `WALL` | The tile is a wall |
| `PIT` | The tile is a pit (you cannot fall in; you just cannot step on it) |
| `DOOR_CLOSED` | A closed door is there |
| `OCCUPIED` | Another **living** entity is there. Two entities never share a tile |

The simulation adds two more reasons: `COOLDOWN`, when a step arrives too early, and `DEAD`. A blocked step emits a `BUMP` event and the client gives the camera a small bounce.

## Timing

| Constant | Value | Where |
|---|---|---|
| `MOVE_COOLDOWN_MS` | 170 ms between steps | `combat.ts` |
| `TURN_COOLDOWN_MS` | 120 ms after a turn | `simulation.ts` |
| `MOVE_TOLERANCE_MS` | 40 ms: steps that arrive slightly early over the network are accepted | `simulation.ts` |
| `MOVE_LERP_MS` | 150 ms visual interpolation of camera and entities | `DungeonRenderer.ts` |

The client queues up to 3 commands and repeats the step while the key is held (see [[controls-and-hud]]). The server does not trust that pace: it checks it again.

## Movement skills

`CHARGE`, `STEP_BACK` and `BLINK` move a player up to 2 tiles at once (see [[combat]]). They follow the same blocking rules, except that `BLINK` passes over creatures. The next step waits the usual 170 ms. The client interpolates them in the same 150 ms and plays no footsteps.

## Effects on entering a tile

On arrival (`onEnterTile`):

- **Spikes:** 8 damage (`TRAP_DAMAGE`), which cannot be blocked.
- **Plate:** triggers are recomputed. They are also recomputed when **leaving** a plate, because a `HOLD` plate pops back up.
- **Exit:** the first time a living player steps on it, `CLEARED` is emitted.

See [[mechanisms]].

## AI paths

`findPath` is a 4-neighbour BFS with a configurable maximum depth. Occupied tiles count as blocked, except the destination. [[enemies-and-ai]] uses it.

## Spawning

Players spawn at `spawn`, or at the nearest free tile if it is taken (BFS). When they die they respawn after 4 s (`PLAYER_RESPAWN_MS`) with full health and cooldowns reset.
