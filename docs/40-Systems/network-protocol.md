---
tags: [system, network]
code: packages/shared/src/protocol.ts
---

# Network protocol

JSON over WebSocket. Defined in `shared`, so client and server share the types. See [[0003-authoritative-ws-server]]. Accounts and dungeon editing use the HTTP API, not this protocol (see [[server]]).

`PROTOCOL_VERSION = 3` (since 2026-12-12: v3 added `timers`, `used` and `loot` to the snapshot, the `PROJECTILE`, `LOOT` and `UNLOCK` events and three enemy types; v2 added the token, dungeon and room info). **Bump it whenever the messages or snapshots change incompatibly, and deploy client and server together** (see [[deployment]]). On a mismatch the server answers `ERROR` asking the player to reload.

## Client → server

| Message | Fields |
|---|---|
| `JOIN` | `name` (≤ 20 characters), `characterClass`, `protocol`. Optional: `token` (session, see [[server]]) and `dungeonId` (UUID; without it, the test crypt) |
| `MOVE` | `dir`: `FORWARD`, `BACKWARD`, `STRAFE_LEFT` or `STRAFE_RIGHT` |
| `TURN` | `dir`: `LEFT` or `RIGHT` |
| `INTERACT` | none |
| `SKILL` | `skill`: `STRIKE`, `BLOCK`, `BOLT` or `POTION` |
| `CHAT` | `text` (≤ 140 characters) |

## Server → client

| Message | When |
|---|---|
| `WELCOME` | After `JOIN`: `playerId`, `roomId`, `room` (`RoomInfo`: `dungeonId`, `validationRun`, `account`), the full `map` (`DungeonMapData`) and the first `snapshot` |
| `STATE` | `snapshot`, only when something changed |
| `EVENTS` | List of `GameEvent` |
| `ERROR` | `message`: incompatible protocol, room full, dungeon missing or not published, server full. The server then closes and the client does not retry |

## Validation

`parseClientMessage(raw)` treats every message as untrusted:

- rejects strings over 2048 characters and invalid JSON;
- checks each enum against its list;
- `sanitizeText` strips control characters and trims;
- an empty name becomes "Aventurero".

It returns `null` for anything invalid, and the server ignores it silently.

## Server-side limits

They live in `packages/server/src/index.ts` (see [[server]]):

- `maxPayload` of 4 KB per message;
- 30 messages per second per connection; the rest are dropped;
- 10 s to send `JOIN`, or the server closes with code 4000;
- a ping every 15 s, and connections that do not answer are closed;
- 4 players per room.
