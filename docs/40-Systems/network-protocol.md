---
tags: [system, network]
code: packages/shared/src/protocol.ts
---

# Network protocol

JSON over WebSocket. Defined in `shared`, so client and server share the types. See [[0003-authoritative-ws-server]]. Accounts and dungeon editing use the HTTP API, not this protocol (see [[server]]).

`PROTOCOL_VERSION = 4` (since 2026-12-17: v4 replaced the skill ids with those of each class, `blockUntil` with `wardUntil` in the entities, and added `stats.block`, `DAMAGE.warded`, `HEAL.sourceId` and the `INTERRUPT` event; v3 added `timers`, `used` and `loot` to the snapshot, the `PROJECTILE`, `LOOT` and `UNLOCK` events and three enemy types; v2 added the token, dungeon and room info). **Bump it whenever the messages or snapshots change incompatibly, and deploy client and server together** (see [[deployment]]). On a mismatch the server answers `ERROR` asking the player to reload.

## Client → server

| Message | Fields |
|---|---|
| `JOIN` | `name` (≤ 20 characters), `characterClass`, `protocol`. Optional: `token` (session, see [[server]]), `dungeonId` (UUID; without it, the test crypt), `party` (`new` for a new private instance, or an invite code; without it, a public instance; codes are normalised with `normalizePartyCode`, so case, spaces and dashes do not matter) and `resume` (the `resumeToken` of an earlier `WELCOME`, to get the same player back after a drop) |
| `MOVE` | `dir`: `FORWARD`, `BACKWARD`, `STRAFE_LEFT` or `STRAFE_RIGHT` |
| `TURN` | `dir`: `LEFT` or `RIGHT` |
| `INTERACT` | none |
| `SKILL` | `skill`: one of `SKILL_IDS`. The simulation ignores it if it does not belong to the player's class (see [[combat]]) |
| `CHAT` | `text` (≤ 140 characters) |

## Server → client

| Message | When |
|---|---|
| `WELCOME` | After `JOIN`: `playerId`, `roomId`, `room` (`RoomInfo`: `dungeonId`, `validationRun`, `account`, `party`: the invite code of a private instance, or `null`; `plot`: `{ x, y, biome }` of the dungeon's world-map plot, or `null`, see [[0020-exit-portal-to-the-plot]]), the full `map` (`DungeonMapData`), the first `snapshot`, `resumeToken` (secret; send it as `JOIN.resume` to reconnect) and `resumed` (true when it is the same player as before a drop) |
| `STATE` | `snapshot`, only when something changed |
| `EVENTS` | List of `GameEvent` |
| `ERROR` | `message`: incompatible protocol, room full, dungeon missing or not published, server full. The server then closes and the client does not retry |

`resume`, `resumeToken`, `resumed`, `JOIN.party`, `RoomInfo.party` and `RoomInfo.plot` were added on 2026-12-15 without a version bump: they are optional, and old clients ignore them (see [[0015-resume-after-a-drop]] and [[0017-dungeon-instances-and-party-codes]]).

## Close codes

| Code | Who | Meaning |
|---|---|---|
| 1000, 1001 | client | Leaving on purpose (`dispose()`, closing or reloading the page): the server frees the slot at once |
| 4000 | server | No `JOIN` within 10 s |
| 4001 | server | Kicked for being idle ([[0014-idle-kick]]) |
| 4002 | server | Replaced by a newer connection that resumed the same player |
| 4003 | server | The room was closed: its dungeon was unpublished by moderation |

Any other close (a network drop, a heartbeat timeout) makes the server hold the player for a while.

## Validation

`parseClientMessage(raw)` treats every message as untrusted:

- rejects strings over 2048 characters and invalid JSON;
- checks each enum against its list;
- `sanitizeText` strips control characters and trims;
- an empty name becomes "Adventurer".

It returns `null` for anything invalid, and the server ignores it silently.

## Server-side limits

They live in `packages/server/src/index.ts` (see [[server]]):

- `maxPayload` of 4 KB per message;
- 30 messages per second per connection; the rest are dropped;
- 10 s to send `JOIN`, or the server closes with code 4000;
- a ping every 15 s, and connections that do not answer are closed;
- 4 players per instance; a full public instance makes the next player open another one.
