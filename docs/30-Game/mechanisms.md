---
tags: [game, rules, puzzles]
code: packages/shared/src/triggers.ts, simulation.ts, loot.ts
---

# Mechanisms

Levers and pressure plates are **triggers** with a boolean state. Doors depend on them, or on keys. Treasure (chests, gold, potions and keys) is in the second half of this note. The decisions behind it are in [[0008-door-logic-keys-and-party-loot]].

## Triggers

| Kind | How it activates | State |
|---|---|---|
| **Lever** | `F` while facing the wall face it is mounted on | Toggles up and down on each use |
| **Timed lever** (`timer`) | Same | Goes back down by itself `timer` seconds after being pulled up. The log announces the ticking, and the HUD shows the countdown |
| **`HOLD` plate** (default) | An entity standing on it | Active only while someone stands on it. Meant for co-op puzzles |
| **`HOLD` plate with `timer`** | Same | Stays active `timer` seconds after the last entity steps off |
| **`LATCH` plate** | An entity standing on it | Stays active forever |

- A lever only responds **from the right face** (`leverFace`). From another side the log says the lever is on the other side of the wall.
- **Who presses a plate** is set per plate with `by`:
  - `ANY` (default): any living creature, enemies included;
  - `PLAYERS`: only players. Enemies walk over it without pressing it. Marked in game with glowing blue footprints;
  - `ENEMIES`: only enemies. The players have to lure a monster onto it, or fear it when it shuts a gate. Marked with red claw marks.
- Timers go from 1 to 120 seconds (`MIN_TIMER_S`, `MAX_TIMER_S`). Pulling a timed lever down by hand cancels its countdown.

## Doors

A door is one of three things:

| Door | Field | Opens with |
|---|---|---|
| **Manual** | none | `F` opens and closes it. `isOpen` sets whether it starts open |
| **Linked** | `lockedBy` | Its conditions (below). `F` does nothing |
| **Locked** | `key` | `F` with a key of that colour, which is spent. From then on it is a manual door |

### Conditions of a linked door

- `lockedBy` is a list of trigger ids. An id written as **`!id`** means "this trigger must be **inactive**".
- `logic`: `ALL` (default) needs every condition; `ANY` needs at least one.
- The door is open while its conditions hold, and closes as soon as they stop holding (`recomputeDoors`).
- **The initial state is computed** with every trigger inactive (`parseDungeon`). So a door with `!plate1` **starts open** and closes when someone steps on the plate: with a `LATCH` plate it never opens again (an ambush), with a `HOLD` plate it reopens when the plate is free.
- Combinations: `["lever1", "!lever2", "plate1", "plate2"]` needs lever 1 up, lever 2 down and both plates pressed.
- **A door does not close on an entity:** if someone is standing in it, it retries every tick.
- A door cannot have both a key and conditions (lint error).

There are three kinds:

- `DOOR`: a wooden leaf. Blocks sight while closed.
- `PORTCULLIS`: iron bars. You can see and shoot through it while closed.
- `WALL`: a **moving wall** ([[0010-moving-walls]]). It looks exactly like a wall, in 3D and in the minimap, and blocks sight. Only its triggers move it: `F` on it says "Solo es piedra... ¿o no?", and it cannot have a key. When its conditions hold it slides back in its own direction (`slide`, set in the editor) and sinks into the floor, revealing what was behind it. It keeps blocking movement and sight until it has finished moving (`MOVING_WALL_MS`, 2.6 s); when they stop holding it rises and slides forward again. With `!plate` it starts open and rises when someone steps on the plate. It is left out of the HUD door count, so it stays a secret.

Apart from that, kinds differ only in 3D model and log messages. The `targetId` field on levers and plates is **informational**. The real link is the door's `lockedBy`.

## Traps

- **`SPIKES`:** 8 damage on entering the tile, which cannot be blocked. On the client, the spikes come up through a grate.

## Treasure

The party shares one **loot** pool: gold and keys (`GameSnapshot.loot`). Anyone can spend a key the party picked up.

| Object | Where | How |
|---|---|---|
| **Chest** | Floor tile. **Blocks movement and projectiles** (cover against an acolyte) | `F` while facing it. Contains gold (0–9999), an optional key and an optional potion. Opens once |
| **Gold** (`GOLD`) | Floor, loose | Picked up by stepping on it. `amount`, 25 by default |
| **Potion** (`POTION`) | Floor, loose | Stepping on it heals 40 HP (`POTION_HEAL`). **With full health it stays on the floor** |
| **Key** (`KEY`) | Floor, loose, or inside a chest | Picked up by stepping on it. Colours: `RED` (ruby), `BLUE` (sapphire), `GREEN` (emerald), `GOLD` (amber) |

- Only living players pick things up. Enemies walk over loose items without taking them.
- A chest's potion heals whoever opens it.
- **Defeated enemies give gold** to the party (see [[enemies-and-ai]]).
- `GameSnapshot.used` lists opened chests, picked items and unlocked doors.

## Exit

- The `exit` tile emits `CLEARED` the first time each player steps on it. The client shows "¡MAZMORRA SUPERADA!" with the party's gold.
- If the room loaded a map from the database (`DUNGEON_ID`), the server records the stat. That is the basis of the anti-troll rule in the [[roadmap]].
- **Portal:** when the dungeon has a plot on the [[world-map]] (the crypt always does), the exit is a floating spiral of magic in the biome's colours, with a view of the destination in its centre: a meadow, a mine, a snowy castle, a volcano or a beach. Clearing names the biome, and 3.5 s later the screen fades and the player is back on the start screen, zoomed onto the plot. Drafts, validation runs and editor test maps keep the blue rune and stay in the dungeon. See [[0020-exit-portal-to-the-plot]].

## Rendering notes

The exit ring, the plates and the spike grate are flat and sit on floor **without displacement**, because the relief would hide them (see [[0004-procedural-stone]]). Nearby torch shadows are recomputed while a mechanism moves (see [[scene-rendering]]). Chests, loose items and the coloured locks are procedural 3D models (see [[scene-rendering]]).
