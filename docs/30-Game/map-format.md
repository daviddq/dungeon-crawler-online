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
  "width": 12, "height": 12,          // 3..64
  "rows": ["############", "#..#....", ...], // '#' wall · '.' floor · 'O' pit
  "spawn": { "x": 1, "y": 1, "facing": "S" },
  "torches": [{ "x": 1, "y": 0, "face": "S" }],            // on a WALL; face = towards the floor
  "levers":  [{ "id": "lever1", "x": 0, "y": 2, "face": "E", "targetId": "door1" }],
  "plates":  [{ "id": "plate1", "x": 1, "y": 10, "targetId": "gate1", "mode": "LATCH" }], // HOLD by default
  "doors":   [{ "id": "door1", "x": 3, "y": 3, "kind": "DOOR", "lockedBy": ["lever1"] }], // kind: DOOR | PORTCULLIS
  "traps":   [{ "x": 4, "y": 7, "type": "SPIKES" }],
  "exit":    { "x": 10, "y": 10 },
  "enemies": [{ "id": "skeleton1", "type": "SKELETON", "x": 7, "y": 5, "facing": "W" }]
}
```

## Rules

- `rows[y][x]`: one string per row, each exactly `width` characters long.
- **Torches and levers go on wall tiles.** `face` is the direction towards the floor tile they are seen or used from.
- **Doors go on floor tiles,** usually in a one-tile gap.
- `lockedBy` links a door to lever or plate ids (see [[mechanisms]]).
- Coordinates use `N` = −y (see [[movement]]).

## Validation

`validateDungeonData(raw)` is for untrusted input, such as a map read from the database. It checks:

- integer dimensions between 3 and 64;
- the number of rows and the length of each row;
- that every character is known;
- a valid `spawn`;
- that every coordinate is inside the map.

It also checks the type of each field: facings, enemy type (`SKELETON`), trap type (`SPIKES`) and `lockedBy` as a list of strings.

`lintDungeon(data)` (`shared/src/lint.ts`) checks whether the map is **playable**. It returns a list of `DungeonIssue` (`error` or `warning`, with an optional tile). The editor runs it live, and the server runs it on every save: errors are rejected with 422.

| Errors | Warnings |
|---|---|
| Name shorter than 3 or longer than 48 characters | Lever or plate not linked to any door |
| More than 64 objects of one kind | Lever or plate that cannot be reached |
| Invalid or repeated ids (levers, plates, doors and enemies share one namespace; `[A-Za-z0-9_-]{1,32}`) | |
| Spawn or exit missing or not on floor | |
| Torch or lever not on a wall, or not facing floor | |
| Two floor objects on one tile (spawn, exit, plate, door, trap) | |
| Enemy off floor, on the spawn, on a door, or sharing a tile | |
| `lockedBy` naming a trigger that does not exist | |
| **Exit not reachable from the spawn**, with doors counted as openable | |

The real proof that a dungeon can be solved is the anti-troll rule: its author must clear it (see [[dungeon-editor]]).

`normalizeDungeonData(data)` returns a clean copy with only known fields, and is used before storing anything that came from a client.

`parseDungeon(data)` turns the data into a `DungeonMap` (`tiles[y][x]` with wall and floor properties, `doors`, `plateIds` and `leverIds`). The simulation mutates door state, so each room must parse its own copy.
