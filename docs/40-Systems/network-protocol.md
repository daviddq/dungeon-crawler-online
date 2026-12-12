---
tags: [system, network]
code: packages/shared/src/protocol.ts
---

# Network protocol

JSON over WebSocket. Defined in `shared`, so client and server share the types. See [[0003-authoritative-ws-server]].

`PROTOCOL_VERSION = 1`. **Bump it whenever the messages or snapshots change incompatibly, and deploy client and server together** (see [[deployment]]).

## Client → server

| Message | Fields |
|---|---|
| `JOIN` | `name` (≤ 20 characters), `characterClass`, `protocol` |
| `MOVE` | `dir`: `FORWARD`, `BACKWARD`, `STRAFE_LEFT` or `STRAFE_RIGHT` |
| `TURN` | `dir`: `LEFT` or `RIGHT` |
| `INTERACT` | none |
| `SKILL` | `skill`: `STRIKE`, `BLOCK`, `BOLT` or `POTION` |
| `CHAT` | `text` (≤ 140 characters) |

## Server → client

| Message | When |
|---|---|
| `WELCOME` | After `JOIN`: `playerId`, `roomId`, the full `map` (`DungeonMapData`) and the first `snapshot` |
| `STATE` | `snapshot`, only when something changed |
| `EVENTS` | List of `GameEvent` |
| `ERROR` | `message`: incompatible protocol, room full. The server then closes |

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
