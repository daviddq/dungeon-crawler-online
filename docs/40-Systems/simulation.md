---
tags: [system, shared]
code: packages/shared/src/simulation.ts
---

# Simulation (`DungeonSimulation`)

The authoritative implementation of the rules. The server (`Room`) and the browser (`OfflineConnection`) use it unchanged. See [[0002-shared-simulation]].

## API

| Method | Purpose |
|---|---|
| `new DungeonSimulation(mapData, { now, rng? })` | Parses the map, places enemies and sets up triggers |
| `addPlayer(id, name, class)` / `removePlayer(id)` | Players join and leave. Spawns at the nearest free tile to `spawn` |
| `setPlayerAway(id, away)` | A player the server holds after a drop: it keeps its tile, enemies drop it as a target and ignore it (`Entity.away`). See [[0015-resume-after-a-drop]] |
| `handleCommand(playerId, cmd, now)` | Applies a `PlayerCommand` at once: `MOVE`, `TURN`, `INTERACT`, `SKILL` or `CHAT` |
| `update(now)` | One tick: respawns, AI for every enemy, doors waiting for their tile to clear |
| `drainEvents()` | Returns and clears the pending `GameEvent`s |
| `consumeDirty()` | `true` if the state changed since the last call |
| `snapshot()` | A `GameSnapshot` with cloned entities, doors, triggers, trigger `timers`, `used` (opened chests, picked items, unlocked doors), the party `loot` and `clearedBy` |

`TICK_RATE_HZ = 20` and `TICK_MS = 50`.

## Principles

- **Pure:** no DOM or Node. The clock comes in as `now` (ms); randomness comes from `rng` (deterministic mulberry32 via `createRng(seed)`), so tests can be reproduced.
- **Commands are applied when they arrive,** not queued for the tick. The caller drains events and the snapshot right after (`flush`).
- **Private messages:** a `LOG` with `onlyFor` is meant for a single player, for example "The lever is on the other side of the wall". The client filters it.

## Modules it depends on

| Module | Contents | Note |
|---|---|---|
| `types.ts` | `Tile`, `Door`, `Entity`, `DungeonMapData`, `GameSnapshot`, `GameEvent` | [[map-format]] |
| `direction.ts` | Directions, turns, relative moves | [[movement]] |
| `map.ts` | `validateDungeonData`, `parseDungeon`, tile queries | [[map-format]] |
| `movement.ts` | `canMoveTo`, `entityAt`, `findPath` | [[movement]] |
| `triggers.ts` | Levers, plates, doors, timers | [[mechanisms]] |
| `loot.ts` | Key colours, item labels, potion healing | [[mechanisms]] |
| `combat.ts` | Skills, classes, enemies, damage, cooldowns, RNG | [[combat]] |
| `ai.ts` | `updateEnemy` | [[enemies-and-ai]] |
| `protocol.ts` | Messages and validation | [[network-protocol]] |
| `lint.ts` | `lintDungeon`, `normalizeDungeonData` | [[map-format]] |

## Events (`GameEvent`)

`LOG`, `CHAT`, `DAMAGE`, `HEAL`, `SKILL_USED`, `WINDUP`, `INTERRUPT`, `MISS`, `DEATH`, `RESPAWN`, `TRIGGER`, `DOOR`, `BUMP`, `CLEARED`. The client uses them for the log, floating numbers, effects and sprite poses (see [[sprites]]).

## Tests

`packages/shared/test/simulation.test.ts`, run with `npm test` (which also runs the server tests, see [[server]]). 12 tests:

1. The test map is 12×12 and valid.
2. `canMoveTo` blocks walls, pits, closed doors and occupied tiles.
3. Two players never share a tile.
4. The lever opens its linked door.
5. The two `LATCH` plates open the portcullis.
6. The enemy telegraphs and hits the tile in front; dodging avoids the damage.
7. An away player is neither chased nor attacked, and is again once back.
8. A player who drops during a wind-up stops being the target, and the blow is cancelled.
9. `parseClientMessage` rejects invalid messages.
10. `parseClientMessage` accepts `JOIN.party` as `new` or a normalised invite code, and drops invalid codes.
11. `parseClientMessage` keeps a valid `JOIN.resume` and drops a malformed one.
12. `lintDungeon` accepts the test map and catches broken links, a misplaced exit and an unreachable exit.

`skills.test.ts` covers the class skills: cooldowns, key 2 outside the GCD, charge and interruption, step back, leap (over enemies, not over pits), blessing, holy light, ranges, and passive block only from the front and with its cap.

**Any rule change should come with a test here.** The simulation is the only part of the project that is easy to test in isolation.
