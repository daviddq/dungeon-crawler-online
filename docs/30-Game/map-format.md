---
tags: [game, data, format]
code: packages/shared/src/types.ts (DungeonMapData), map.ts
---

# Map format (`DungeonMapData`)

The same JSON serves the test map (`shared/src/maps/test-dungeon.json`) and the `map_data` column of the `dungeons` table (see [[database]]). The phase 3 editor will produce it.

```jsonc
{
  "version": 1,
  "name": "Cripta de Pruebas",
  "width": 12, "height": 12,          // 3..128 (MIN_MAP_SIZE..MAX_MAP_SIZE)
  "rows": ["############", "#..#....", ...], // '#' wall · '.' floor · 'O' pit
  "spawn": { "x": 1, "y": 1, "facing": "S" },
  "torches": [{ "x": 1, "y": 0, "face": "S" }],            // on a WALL; face = towards the floor
  "levers":  [{ "id": "lever1", "x": 0, "y": 2, "face": "E", "targetId": "door1", "timer": 8 }], // timer optional (s)
  "plates":  [{ "id": "plate1", "x": 1, "y": 10, "targetId": "gate1", "mode": "LATCH", "by": "PLAYERS" }], // HOLD by default; timer only for HOLD; by: ANY (default) | PLAYERS | ENEMIES
  "doors":   [
    { "id": "door1", "x": 3, "y": 3, "kind": "DOOR", "lockedBy": ["lever1", "!plate1"], "logic": "ALL" }, // kind: DOOR | PORTCULLIS | WALL (moving wall, needs lockedBy; "slide": N|E|S|W, where it slides back)
    { "id": "door2", "x": 5, "y": 3, "key": "RED" },          // locked: RED | BLUE | GREEN | GOLD
    { "id": "door3", "x": 7, "y": 3, "isOpen": true }         // manual, starts open
  ],
  "traps":   [{ "x": 4, "y": 7, "type": "SPIKES" }],
  "exit":    { "x": 10, "y": 10 },
  "enemies": [{ "id": "skeleton1", "type": "SKELETON", "x": 7, "y": 5, "facing": "W" }], // SKELETON | RAT | OGRE | CULTIST
  "chests":  [{ "id": "chest1", "x": 2, "y": 5, "facing": "S", "gold": 50, "key": "RED", "potion": true }],
  "items":   [{ "id": "item1", "x": 4, "y": 5, "type": "GOLD", "amount": 25 }, { "id": "item2", "x": 6, "y": 5, "type": "KEY", "key": "BLUE" }] // GOLD | POTION | KEY
}
```

## Rules

- `rows[y][x]`: one string per row, each exactly `width` characters long.
- **Torches and levers go on wall tiles.** `face` is the direction towards the floor tile they are seen or used from.
- **Doors go on floor tiles,** usually in a one-tile gap.
- `lockedBy` links a door to lever or plate ids; `!id` means "inactive". `logic` is `ALL` or `ANY`. `key` makes it a locked door instead (see [[mechanisms]]).
- `isOpen` only matters for manual doors. Linked doors compute their initial state, locked doors start closed.
- **Chests and loose items go on floor tiles** and count as floor objects. Chests block the tile.
- Every new field is optional, so the format is still `version: 1`.
- Coordinates use `N` = −y (see [[movement]]).

## Validation

`validateDungeonData(raw)` is for untrusted input, such as a map read from the database. It checks:

- integer dimensions between 3 and 128 (`MIN_MAP_SIZE`, `MAX_MAP_SIZE`; 64 until 2026-12-15, see [[0019-chunked-instanced-dungeon-geometry]]);
- the number of rows and the length of each row;
- that every character is known;
- a valid `spawn`;
- that every coordinate is inside the map.

It also checks the type of each field: facings, enemy type (`ENEMY_TYPES`), trap type (`SPIKES`), `lockedBy` as a list of strings, door `kind`, `logic` and `key`, plate `mode` and `by`, timers (1–120 s), item types, key colours and gold amounts (0–9999).

`lintDungeon(data)` (`shared/src/lint.ts`) checks whether the map is **playable**. It returns a list of `DungeonIssue` (`error` or `warning`, with an optional tile). The editor runs it live, and the server runs it on every save: errors are rejected with 422.

| Errors | Warnings |
|---|---|
| Name shorter than 3 or longer than 48 characters | Lever or plate not linked to any door |
| More than 128 objects of one kind (`MAX_OBJECTS_PER_KIND`) | Lever, plate, item or chest that cannot be reached |
| Invalid or repeated ids (levers, plates, doors, enemies, chests and items share one namespace; `[A-Za-z0-9_-]{1,32}`) | `timer` on a `LATCH` plate |
| Spawn or exit missing or not on floor | Empty chest |
| Torch or lever not on a wall, or not facing floor | More locks of a colour than keys of that colour, or keys with no lock |
| Two floor objects on one tile (spawn, exit, plate, door, trap, chest, item) | The exit may be behind locks without enough keys (greedy check) |
| Enemy off floor, on the spawn, on a door, on a chest, or sharing a tile | |
| `lockedBy` naming a trigger that does not exist, or repeating one | |
| A door with both `key` and `lockedBy`, or a moving wall with a key | A plate only for enemies in a map with no enemies |
| Timer out of range, unknown enemy or item type, key without colour, gold out of range | A moving wall with no triggers (it never moves) |
| **Exit not reachable from the spawn**, with doors counted as openable and chests as walls | |

The real proof that a dungeon can be solved is the anti-troll rule: its author must clear it (see [[dungeon-editor]]).

`normalizeDungeonData(data)` returns a clean copy with only known fields, and is used before storing anything that came from a client.

`parseDungeon(data)` turns the data into a `DungeonMap` (`tiles[y][x]` with wall and floor properties, `doors`, `chests`, `items`, `plateIds` and `leverIds`). The simulation mutates door state, so each room must parse its own copy.
