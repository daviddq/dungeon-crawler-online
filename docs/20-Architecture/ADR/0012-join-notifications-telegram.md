---
tags: [adr]
status: accepted
date: 2026-12-14
---

# ADR-0012: Join notifications through a Telegram bot

## Context

The user asked: "Quiero que me avises de alguna forma cuando alguien entre a una mazmorra, para poder conectarme y jugar con esa persona." The requirements were:

- the server sends it;
- no notice when the user joins;
- reconnections and quick joins are grouped;
- the notice includes the player, the dungeon and a join link;
- tokens live in the container's environment on vm-core, never in git.

The options offered were ntfy, a Telegram bot, a Discord webhook, email and Web Push. The recommendation was ntfy. The user chose **Telegram**.

## Decision

- The server sends a Telegram Bot API `sendMessage` to one chat, with `fetch` and no library. It is configured by `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`, and is off without them.
- Notices come from `Room.join` through a `RoomManager` hook. Only the test crypt and published dungeons notify; validation runs never do.
- `JoinNotifier` groups notices in a 20 s window into one message, and does not repeat a player in the same room for 30 min.
- It skips:
  - the accounts in `NOTIFY_IGNORE_ACCOUNTS`;
  - rooms where one of those accounts is already playing;
  - rooms that emptied before the window closed.
- The owner is recognised by **account**, not by name, because guests choose their own names.
- The link is `CLIENT_URL?dungeon=<id>`, which the client already supports.

## Consequences

- New optional variables in the server's environment (see [[join-notifications]]). On vm-core the compose file lists its variables one by one, so the `azure` repo's `services/dungeon/docker-compose.yml` must pass them through before they take effect (see [[deployment]]).
- The server now makes outgoing HTTPS requests to `api.telegram.org`. A failure is logged and ignored, and the game never waits for it.
- The owner must play signed in to avoid notifying themself.
- A different channel later means a new sender function. The batching and filtering logic does not change, but the message text is Telegram HTML.
