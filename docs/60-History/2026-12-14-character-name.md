---
tags: [history, session]
date: 2026-12-14
commits: [b34de72]
---

# 2026-12-14 · Character name separate from the account

## Request

"Mi nombre de usuario es daviddq, pero quiero que el personaje tenga otro nombre diferente." Signed-in players played with their username as the character name, and the name field was disabled. Done when:

- a signed-in player can type a character name, and it is the one seen in the game (party panel, chat, log);
- the account still identifies the player for draft validation, ignored accounts in join notices and `RoomInfo.account`.

## What was done

- Server: `JOIN` passes `msg.name` to `Room.join` with or without a session. The account still goes in its own argument, so validation rooms, `onCleared`, `accountNames`, `RoomInfo.account` and `JoinNotice.accountName` are unchanged.
- Client: removed `syncAccountName`, so signing in no longer overwrites or disables the name field. The last name used is saved as `dungeon.playerName` in `localStorage`; the order is `?name`, then the saved name, then a random one.
- Test: the `RoomManager` test joins as `Grimbold` with account `Bram`. It checks the notice (`playerName` and `accountName`), the presence, `WELCOME.room.account` and the player's name in the snapshot.
- Checked in the browser: with a stored session the field stays editable and shows the remembered name.
- Vault: [[server]], [[client]], [[controls-and-hud]], [[join-notifications]].

## Decisions

- No ADR: "player name = username" was an implementation detail, not a recorded decision. Signed-in players can now pick any name, like guests already could; anything that needs identity uses the account.
- No protocol change, so `PROTOCOL_VERSION` stays at 3. Server and client can be deployed separately, but the feature needs both.

## Left pending

- Deployed on 2026-12-14 at `cc5216b`, server and client together, with the chat bubbles and the idle kick.
