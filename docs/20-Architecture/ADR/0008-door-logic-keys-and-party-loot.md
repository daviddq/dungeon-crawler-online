---
tags: [adr]
status: accepted
date: 2026-12-12
---

# ADR-0008: Door logic, coloured keys and shared party loot

## Context

The user asked for more mechanics in the editor: "que las puertas puedan estar inicialmente abiertas para que, por ejemplo, al pisar una placa se cierre", "que abrir una puerta requiera de pisar dos placas y activar varias palancas", more monsters, treasure, and "diferentes tipos de llave que abren diferentes puertas". Doors already opened when *all* their triggers were active, but there was no way to express "closed when", initial state was ignored for linked doors, and there was no inventory at all.

## Decision

- **Negated conditions instead of an "inverted door" flag.** A door's `lockedBy` keeps being a list of strings; an entry `!id` means the trigger must be inactive. A door-level `logic` (`ALL` default, `ANY`) combines them. The initial state of a linked door is computed from the conditions with every trigger inactive, so `!plate` starts open. This covers ambush doors, lever combinations and "any of these" in one small extension of the existing format, and old maps keep working unchanged.
- **Timers** live on the trigger (`timer` on levers and `HOLD` plates), not on the door. The simulation keeps a `timers` map of expiry times and sends it in the snapshot so the HUD can count down.
- **Keys are coloured (4 colours) and spent.** A locked door is a third kind of door (`key`), exclusive with `lockedBy`; once unlocked it behaves as a manual door.
- **Loot is shared by the party,** not per player: gold and keys live in one `loot` object in the simulation. Per-player keys would soft-lock a dungeon when the carrier disconnects, and there is no persistent inventory yet (phase 5).
- **Chests block their tile** (movement and projectiles) and open with `F`; loose items are picked up by walking over them. Potions on the floor are not wasted on a player at full health.
- Map format stays `version: 1`: every new field is optional. The snapshot changed, so the protocol went to **v3**.

## Consequences

- Lint got harder: it now checks key accounting per colour and runs a greedy "collect reachable keys, open a reachable lock" pass to warn when the exit may be behind locks without enough keys. It is a warning, because a different order could still work; the anti-troll rule stays the real proof.
- When phase 5 adds persistent inventories, party loot will need splitting or converting at the end of a run.
- Anything that walks the map (AI pathing, lint flood fill, projectiles) must treat a chest tile as blocked; `terrainCheck` returns `OBJECT` for it.
