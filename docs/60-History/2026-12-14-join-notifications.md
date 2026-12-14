---
tags: [history, session]
date: 2026-12-14
commits: [066240e]
---

# 2026-12-14 · Join notifications

## Request

"Quiero que me avises de alguna forma cuando alguien entre a una mazmorra, para poder conectarme y jugar con esa persona." The requirements:

- ask for the channel first;
- the server sends the notice;
- no notice when the user joins;
- group reconnections and quick joins;
- include the player, the dungeon and a join link;
- secrets only in the container's environment.

## What was done

- Offered ntfy (recommended), Telegram, Discord webhook, and email or Web Push, with pros and cons. The user chose **Telegram**.
- `packages/server/src/notify.ts`:
  - `JoinNotifier` batches joins in a 20 s window and gives each player in a room a 30 min cooldown;
  - it ignores the accounts in `NOTIFY_IGNORE_ACCOUNTS`, and skips rooms where such an account is already playing or that emptied;
  - `createTelegramSender` calls `sendMessage` with HTML.
- `Room` has an `onJoin` hook and `accountNames`. `RoomManager` wires the hook on the crypt and on published rooms (never on validation runs) and exposes `presence(roomId)`.
- New variables in `env.ts` and `.env.example`. Notifications are off without a token and a chat id.
- 11 tests in `packages/server/test/notify.test.ts`, including the Telegram request against a fake HTTP server.
- Checked locally end to end: the real server with in-memory PGlite, a fake Telegram API and WebSocket clients.
  - A guest who joins, reconnects, and is joined by another guest gives **one** message with both names and the link.
  - A later reconnection gives nothing.
  - The ignored account gives nothing, and neither does a guest who joins while that account is inside.
- Vault: [[join-notifications]], [[server]], [[deployment]] (VM `.env` and the compose lines), [[current-state]], README.
- The user created the bot `@the_dungeon_crawler_bot`. Its token and the user's private chat id went into the local `.env` only. A local server with the real Bot API sent a guest join, and the user received it.

## Decisions

- [[0012-join-notifications-telegram]]: Telegram bot, the owner recognised by account, grouped and filtered on the server.

## Left pending

- Nothing. Deployed on 2026-12-14 at `f972deb`, server and client together, with the sound and moving-wall commits:
  - the `azure` compose passes the variables through (`58bb25e`);
  - the values are in `/opt/services/dungeon/.env`;
  - the log shows `[notify] … activos (ignorando: daviddq)`;
  - the first real join after the restart sent its notice without errors.
