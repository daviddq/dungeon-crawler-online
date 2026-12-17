---
tags: [game, rules, ai]
code: packages/shared/src/ai.ts, combat.ts
---

# Enemies and AI

## Enemy types

Defined in `ENEMIES` (`combat.ts`). Every enemy telegraphs its attack (see [[vision]]): the windup is the time the player has to react.

| | Skeleton `SKELETON` | Giant rat `RAT` | Ogre `OGRE` | Acolyte `CULTIST` |
|---|---|---|---|---|
| Role | Balanced melee | Fast, fragile | Slow tank, heavy hit | **Ranged** caster |
| HP | 70 | 28 | 170 | 50 |
| Defense | 2 | 0 | 5 | 1 |
| Attack (stat) | 0 | 0 | 10 | 0 |
| Attack power | 16 | 9 | 30 | 18 |
| Attack interval | 2.5 s | 1.5 s | 3.8 s | 3.2 s |
| Windup | 0.9 s | 0.55 s | 1.4 s | 1.1 s |
| Step interval | 0.8 s | 0.42 s | 1.15 s | 0.9 s |
| Aggro / leash (tiles) | 5 / 10 | 6 / 12 | 4 / 8 | 6 / 11 |
| Range | melee | melee | melee | 5 tiles in a straight line |
| Gold for the party | 5 | 1 | 30 | 12 |

## State machine

`updateEnemy` runs every tick for each living enemy. There are three states: `IDLE`, `CHASE` and `WINDUP`.

1. **`WINDUP`, winding up a blow.** A warrior's charge cancels it (`INTERRUPT`), and the enemy cannot start another for 1.5 s. When the windup ends a melee enemy strikes **the tile in front**. If the player has moved away it emits `MISS`: the attack is **dodgeable**, which is the point of the telegraph design rule. A ranged enemy fires a `PROJECTILE` along its facing instead (see below). Then it goes back to `CHASE`.
2. **Target:** with no target, it picks the living player with the shortest path, as long as that player is within its aggro range (Manhattan) and the path is at most aggro + 2 steps. There is no line of sight: the path counts, not what the enemy "sees". It posts a warning to the log when it picks one.
3. **Leash:** if the target gets farther than its leash range, or there is no path to it, it returns to `IDLE`.
4. **Ranged, with a clear shot:** if the target is in the same row or column, within range, with no wall, closed door, chest or entity in between (`lineOfFire`), it **stays where it is**, turns to face the target and winds up. Without a clear shot it chases like a melee enemy until it gets one.
5. **Adjacent (melee):** it turns to face the player, which delays the attack by 350 ms. When its attack is ready it enters `WINDUP` and emits the `WINDUP` event with the time of the blow.
6. **Chase:** it takes one step along the BFS path (`findPath`, depth 24) every step interval.

**An `IDLE` enemy that gets attacked targets its attacker** and attacks after 600 ms at the earliest.

## The acolyte's bolt

The bolt flies up to 5 tiles along the acolyte's facing and stops at the first wall, closed door, chest or entity. Only players take damage (cause `SPELL`; a shield can stop it from the front). **To dodge, step out of the line** during the windup, or put something between you and the acolyte. Pits do not stop it.

## Telegraph on the client

While the `WINDUP` lasts, the client shows a "!" above the enemy, a red pulse and the windup pose from its sprite sheet. The target panel shows "¡PREPARA UN GOLPE!", the minimap paints the enemy orange, and if the threatened tile is yours the log warns you to move or use your class's key `2` skill, by name. The player has about 0.9 s to step aside, leap, step back, interrupt or bless the group (see [[combat]]). If the blow then misses, the log says "¡Esquivas!".

## Adding an enemy

1. Add the type to `EnemyType` and `ENEMY_TYPES` (`types.ts`) and its `EnemyDef` to `ENEMIES` (`combat.ts`), with its gold, death text and editor description.
2. If it behaves differently, extend `ai.ts`. Melee (tile in front) and straight-line ranged (`range`) already exist.
3. Generate its sprite sheet and register it in `ENEMY_SHEETS` (see [[generating-sprites]] and [[sprites]]).
4. Add it to the editor's enemy brush and its top-down icon (see [[dungeon-editor]]).
5. Place it on a map (`enemies` in [[map-format]]).
