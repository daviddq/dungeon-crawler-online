---
tags: [game, rules, combat]
code: packages/shared/src/combat.ts, simulation.ts
---

# Combat

Combat is real-time, with a **global cooldown (GCD)** and **per-skill** cooldowns. All formulas are pure and take randomness as a parameter.

## Skills

Each class has 3 skills of its own and the common potion, on keys `1` to `4` (`CLASSES[cls].skills`). The simulation rejects a skill of another class. Design in [[0023-progression-levels-and-rewards]].

| Class | `1` / Space | `2` (answer) | `3` | `4` |
|---|---|---|---|---|
| Guerrero | `HEAVY_STRIKE` Golpe fuerte | `CHARGE` Embestida | `THROWN_AXE` Hacha | `POTION` |
| Mago | `ARCANE_TOUCH` Toque arcano | `BLINK` Salto | `ARCANE_BOLT` Rayo arcano | `POTION` |
| Explorador | `DAGGER` Daga | `STEP_BACK` Paso atrás | `LONG_SHOT` Disparo largo | `POTION` |
| Clérigo | `MACE` Maza | `BLESSING` Bendición | `HOLY_LIGHT` Luz sagrada | `POTION` |

| Id | Kind | Cooldown | GCD | Effect |
|---|---|---|---|---|
| `HEAVY_STRIKE` | `MELEE` | 1.5 s | Yes | Power 18 |
| `ARCANE_TOUCH` | `MELEE` | 1.3 s | Yes | Power 11 |
| `DAGGER` | `MELEE` | 0.9 s | Yes | Power 9. Weak against high defense |
| `MACE` | `MELEE` | 1.3 s | Yes | Power 13 |
| `CHARGE` | `CHARGE` | 6 s | No | Advances up to 2 tiles and hits the enemy it runs into (power 10), also one already adjacent. **Interrupts** its windup |
| `BLINK` | `BLINK` | 6 s | No | Jumps 2 tiles forward, over creatures; 1 if the second is not free |
| `STEP_BACK` | `RETREAT` | 5 s | No | Moves back up to 2 tiles, still facing forward |
| `BLESSING` | `WARD` | 8 s | No | −60 % damage for 2.5 s for the cleric and living teammates within 2 tiles (Manhattan) |
| `THROWN_AXE` | `RAY` | 4 s | Yes | Power 16, 4 tiles |
| `ARCANE_BOLT` | `RAY` | 3.5 s | Yes | Power 26, 5 tiles |
| `LONG_SHOT` | `RAY` | 3 s | Yes | Power 20, 7 tiles |
| `HOLY_LIGHT` | `RAY` | 3.5 s | Yes | Power 17 to an enemy or +25 HP to a hurt teammate, 5 tiles. Passes through teammates at full health |
| `POTION` | `HEAL` | 15 s | No | +40 HP. Refused at full health |

- **GCD:** 800 ms (`GLOBAL_COOLDOWN_MS`). **Key 2 never waits for it:** it is the answer to a telegraphed blow and must be there when needed.
- **Haste:** divides cooldowns: `cooldown / (1 + haste/100)`.
- **`MELEE`** hits the tile in front. With nothing there it emits `MISS`.
- **`RAY`** crosses pits and stops at walls and closed doors. It stops at the first entity it meets but **only damages enemies**: there is no friendly fire, though a teammate in the way blocks the shot.
- **Movement skills do not cross pits, walls, closed doors or chests**, so they cannot skip a puzzle. `CHARGE` and `STEP_BACK` enter every tile on the way (plates, spikes and items count); `BLINK` only the landing one. With no room they do nothing and keep their cooldown.
- **Interrupting** (`interrupt` in `simulation.ts`) cancels the windup, emits `INTERRUPT`, and the enemy cannot wind up again for 1.5 s (`INTERRUPT_MS`).

## Classes

| Class | Label | HP | Attack | Defense | Haste | Block |
|---|---|---|---|---|---|---|
| `WARRIOR` | Guerrero | 130 | 12 | 4 | 0 | 25 % |
| `MAGE` | Mago | 85 | 20 | 1 | 15 | — |
| `RANGER` | Explorador | 100 | 16 | 2 | 10 | — |
| `CLERIC` | Clérigo | 110 | 9 | 3 | 5 | 15 % |

## Passive block

A blow that comes **from the front** has a chance to be stopped by the shield (`stats.block`, at most 40 %, `MAX_BLOCK_CHANCE`) and then does 70 % less damage (`BLOCK_MITIGATION`). It also stops an acolyte's bolt. Blows from the side or the back are never blocked, nor are spikes. Only warriors and clerics have it: the values stand for a basic shield until there is equipment.

Block and blessing do not add up: the stronger one counts.

## Damage formula

```
damage = max(1, power × (1 + attack/100) × variance − defense) × (1 − mitigation)
variance ∈ [0.85, 1.15]
mitigation: 0.7 blocked, 0.6 blessed, 0 otherwise
result: rounded, minimum 1
```

## Balance check

Simulated duels in a corridor (300 per pair, 2026-12-17), with the player standing still and using everything except the mage's leap. Average time to win and health left:

| | Rat | Skeleton | Ogre | Acolyte |
|---|---|---|---|---|
| Warrior | 0.8 s, 100 % | 3.8 s, 92 % | 12.1 s, 83 % | 2.3 s, 100 % |
| Mage | 0.1 s, 100 % | 3.7 s, 82 % | 11.2 s, 34 % | 2.0 s, 80 % |
| Ranger | 0.8 s, 100 % | 4.8 s, 86 % | 15.3 s, 78 % | 3.0 s, 83 % |
| Cleric | 0.8 s, 100 % | 4.6 s, 85 % | 16.3 s, 67 % | 3.3 s, 95 % |

With the old shared skills the times were similar (3.2 to 4.8 s for a skeleton, 11.3 to 14.0 s for an ogre).

## Death

- **Player:** respawns at the entrance after 4 s. On the client, the body stays on the floor.
- **Enemy:** falls apart. The client leaves the corpse for 8 s, then fades it over 1 s (see [[sprites]]). Enemies do not respawn while the room stays active.

See also [[enemies-and-ai]].
