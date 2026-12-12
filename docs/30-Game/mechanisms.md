---
tags: [game, rules, puzzles]
code: packages/shared/src/triggers.ts, simulation.ts
---

# Mechanisms

Levers and pressure plates are **triggers** with a boolean state. Doors depend on them.

## Triggers

| Kind | How it activates | State |
|---|---|---|
| **Lever** | `F` while facing the wall face it is mounted on | Toggles up and down on each use |
| **`HOLD` plate** (default) | An entity standing on it | Active only while someone stands on it. Meant for co-op puzzles |
| **`LATCH` plate** | An entity standing on it | Stays active forever |

- A lever only responds **from the right face** (`leverFace`). From another side the log says the lever is on the other side of the wall.
- **Any living entity presses a plate,** enemies included.

## Doors

- `lockedBy` is the list of triggers. The door opens when **all** of them are active, and closes if any of them stops being active (`recomputeDoors`).
- **A door does not close on an entity:** if someone is standing in it, it retries every tick.
- Without `lockedBy` it is a **manual door:** `F` opens and closes it.
- There are two kinds, `DOOR` and `PORTCULLIS`. They differ in 3D model and log messages, not in rules.
- The `targetId` field on levers and plates is **informational**. The real link is the door's `lockedBy`.

## Traps

- **`SPIKES`:** 8 damage on entering the tile, which cannot be blocked. On the client, the spikes come up through a grate.

## Exit

- The `exit` tile emits `CLEARED` the first time each player steps on it. The client shows "¡MAZMORRA SUPERADA!".
- If the room loaded a map from the database (`DUNGEON_ID`), the server records the stat. That is the basis of the anti-troll rule in the [[roadmap]].

## Rendering notes

The exit rune, the plates and the spike grate are flat and sit on floor **without displacement**, because the relief would hide them (see [[0004-procedural-stone]]). Nearby torch shadows are recomputed while a mechanism moves (see [[scene-rendering]]).
