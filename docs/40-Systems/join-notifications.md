---
tags: [system, server]
code: packages/server/src/notify.ts, packages/server/src/RoomManager.ts
---

# Join notifications

When someone enters a public room, the server sends the owner a Telegram message with the player's name, the dungeon and a link to join, so the owner can connect and play with them. It lives in `packages/server/src/notify.ts` and is off unless a bot token and a chat id are configured. See [[0012-join-notifications-telegram]].

## Structure

| File | Contents |
|---|---|
| `notify.ts` | `JoinNotifier` (batching, cooldown, ignored accounts, message text), `createTelegramSender` (Bot API `sendMessage`), `buildJoinUrl` |
| `Room.ts` | `onJoin` hook, called after `WELCOME`; `accountNames` lists the signed-in players inside |
| `RoomManager.ts` | Wires `onJoin` on public instances of the test crypt and published dungeons (never on private instances or validation runs) and exposes `presence(roomId)` |
| `index.ts` | Builds the notifier from `config.notify` and disposes of it on shutdown |
| `env.ts` | The variables below |

## How it works

1. `Room.join` calls `onJoin`, and `RoomManager` turns it into a `JoinNotice`: room, dungeon id and title, player name, account username or `null` for guests.
2. `JoinNotifier.playerJoined` drops the notice if:
   - the account is in `NOTIFY_IGNORE_ACCOUNTS`, matched without case;
   - the same player was already announced in the same room less than `NOTIFY_COOLDOWN_MINUTES` ago.
   Players are keyed by account username, or by guest name for guests.
3. The first notice that passes opens a window of `NOTIFY_BATCH_SECONDS`. Every notice inside the window joins the batch, and a player who reconnects inside it counts once.
4. When the window closes, the notifier asks `RoomManager.presence` about each room. It skips rooms that no longer exist, rooms that are empty again, and rooms where an ignored account is already playing. Everything left goes out as **one message**, with one block per room. Only rooms that were announced start the cooldown for their players.
5. A send failure is logged as `[notify] No se pudo enviar el aviso: …` and never affects the game. The token is in the request URL, so the URL is never logged.

The message is HTML (`parse_mode: HTML`, link previews off). Player names and dungeon titles are escaped, because both come from players:

```
🗝️ <b>Bram (invitado)</b> y <b>Lysa (invitado)</b> han entrado en <b>Cripta de Pruebas</b> · 2/4 jugadores
Únete: https://dungeons.daviddiaz.es/
```

For a published dungeon the link is `CLIENT_URL` plus `?dungeon=<id>`, which the client preselects in the dungeon list (see [[client]]). Any query already in `CLIENT_URL` is kept, so `http://localhost:5173/?mode=online` works locally.

## Configuration

| Variable | Default | Use |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` | empty | Bot token from BotFather. **Secret**: only in `/opt/services/dungeon/.env` on vm-core or in the local `.env`, never in git |
| `TELEGRAM_CHAT_ID` | empty | Chat that receives the messages: the owner's user id, or a group id |
| `NOTIFY_IGNORE_ACCOUNTS` | empty | Accounts that never notify, separated by commas. Put the owner's username here |
| `CLIENT_URL` | `https://dungeons.daviddiaz.es` | Base of the "Únete" link |
| `NOTIFY_BATCH_SECONDS` | 20 | Length of the batching window |
| `NOTIFY_COOLDOWN_MINUTES` | 30 | How long before the same player in the same room notifies again |
| `TELEGRAM_API_URL` | `https://api.telegram.org` | Bot API base. Only changed to point at a fake server in local tests |

With only one of the token and the chat id set, the server warns at startup and leaves notifications off. With both set, it logs `[notify] Avisos de entrada por Telegram activos (ignorando: …)`.

### Setting up the bot

1. In Telegram, talk to `@BotFather`, send `/newbot`, and keep the token it returns.
2. Send any message to the new bot, so it is allowed to write to you.
3. Open `https://api.telegram.org/bot<TOKEN>/getUpdates` and copy `message.chat.id`: that is `TELEGRAM_CHAT_ID`.
4. Set the variables in the `.env` (see [[deployment]] for vm-core).

## Known limitations

- **Ignoring works by account only.** A guest can type any name, so a guest called like the owner still notifies. The owner must play signed in to stay silent.
- The message shows the character name, which signed-in players also choose freely. Ignoring and cooldowns use the account, so the owner can rename the character without breaking them.
- The occupancy in the message is read when the window closes, not live.
- Validation runs never notify: they are private to the author.
- Batches and cooldowns live in memory, so a server restart forgets them.
- Only Telegram. `JoinNotifier` takes any `send(text)` function, so another channel would need a new sender, and the text is Telegram HTML.

## Tests

`packages/server/test/notify.test.ts`: message content and escaping, batching, cooldown, ignored accounts, owner already inside, rooms that emptied, send failures, link building, the `RoomManager` wiring (the crypt notifies, validation runs do not), and the Telegram request against a fake HTTP server, including that errors do not carry the token.
