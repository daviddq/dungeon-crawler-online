---
tags: [game, rules, combat]
code: packages/shared/src/combat.ts, simulation.ts
---

# Combat

Combat is real-time, with a **global cooldown (GCD)** and **per-skill** cooldowns. All formulas are pure and take randomness as a parameter.

## Skills

Every class has the same 4 skills. Only the display name of `BOLT` changes.

| Id | Key | Kind | Cooldown | GCD | Effect |
|---|---|---|---|---|---|
| `STRIKE` | 1 / Space | Melee | 1.2 s | Yes | Power 14 against the tile in front |
| `BLOCK` | 2 | Buff | 6 s | Yes | −70 % damage taken for 2 s |
| `BOLT` | 3 | Spell | 3.5 s | Yes | Power 20, straight projectile up to 5 tiles |
| `POTION` | 4 | Heal | 15 s | No | +40 HP. Refused at full health |

- **GCD:** 800 ms (`GLOBAL_COOLDOWN_MS`).
- **Haste:** divides cooldowns: `cooldown / (1 + haste/100)`.
- `BOLT` crosses pits and stops at walls and closed doors. It stops at the first entity it meets but **only damages enemies**: there is no friendly fire, though a teammate in the way blocks the shot.
- `STRIKE` with nothing in front emits `MISS`.

## Classes

| Class | Label | HP | Attack | Defense | Haste | `BOLT` name |
|---|---|---|---|---|---|---|
| `WARRIOR` | Guerrero | 130 | 12 | 4 | 0 | Hacha arrojadiza |
| `MAGE` | Mago | 85 | 20 | 1 | 15 | Rayo arcano |
| `RANGER` | Explorador | 100 | 16 | 2 | 10 | Disparo |
| `CLERIC` | Clérigo | 110 | 9 | 3 | 5 | Luz sagrada |

## Damage formula

```
damage = max(1, power × (1 + attack/100) × variance − defense)
variance ∈ [0.85, 1.15]
if the target is blocking: damage × (1 − 0.7)
result: rounded, minimum 1
```

## Death

- **Player:** respawns at the entrance after 4 s. On the client, the body stays on the floor.
- **Enemy:** falls apart. The client leaves the corpse for 8 s, then fades it over 1 s (see [[sprites]]). Enemies do not respawn while the room stays active.

See also [[enemies-and-ai]].
