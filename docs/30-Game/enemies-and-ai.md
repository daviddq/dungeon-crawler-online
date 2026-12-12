---
tags: [game, rules, ai]
code: packages/shared/src/ai.ts, combat.ts
---

# Enemies and AI

## Skeleton (`SKELETON`)

The only enemy so far.

| Attribute | Value |
|---|---|
| HP | 70 |
| Defense | 2 |
| Attack power | 16 |
| Attack interval | 2.5 s (start to start) |
| Windup | 0.9 s |
| Step interval | 0.8 s |
| Aggro range | 5 tiles (Manhattan) |
| Leash range | 10 tiles |

## State machine

`updateEnemy` runs every tick for each living enemy. There are three states: `IDLE`, `CHASE` and `WINDUP`.

1. **`WINDUP`, winding up a blow.** When the windup ends it strikes **the tile in front**. If the player has moved away it emits `MISS`: the attack is **dodgeable**, which is the point of the telegraph design rule. Then it goes back to `CHASE`.
2. **Target:** with no target, it picks the living player with the shortest path, as long as that player is within 5 tiles Manhattan and the path is at most 7 steps. There is no line of sight: the path counts, not what the enemy "sees". It posts a warning to the log when it picks one.
3. **Leash:** if the target gets more than 10 tiles away, or there is no path to it, it returns to `IDLE`.
4. **Adjacent:** it turns to face the player, which delays the attack by 350 ms. When its attack is ready it enters `WINDUP` and emits the `WINDUP` event with the time of the blow.
5. **Chase:** it takes one step along the BFS path (`findPath`, depth 24) every 0.8 s.

**An `IDLE` enemy that gets attacked targets its attacker** and attacks after 600 ms at the earliest.

## Telegraph on the client

While the `WINDUP` lasts, the client shows a "!" above the enemy, a red pulse and the windup pose from its sprite sheet. The target panel shows "¡PREPARA UN GOLPE!", the minimap paints the enemy orange, and if the threatened tile is yours the log warns you to move or block. The player has about 0.9 s to step aside or block (`2`).

## Adding an enemy

1. Add the type to `EnemyType` (`types.ts`) and its `EnemyDef` to `ENEMIES` (`combat.ts`).
2. If it behaves differently (ranged, caster), extend `ai.ts`. Today the AI assumes a melee attack on the tile in front.
3. Generate its sprite sheet and register it in `ENEMY_SHEETS` (see [[generating-sprites]] and [[sprites]]).
4. Place it on a map (`enemies` in [[map-format]]).
