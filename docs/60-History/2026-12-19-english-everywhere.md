---
tags: [history, session]
date: 2026-12-19
commits: f9b7193
---

# 2026-12-19 · English everywhere

## Request

"Part of the documentation (README.md, maybe more) is in Spanish. Everything generated must be in English. Spanish only for the chat." Asked about the scope, the user chose to translate everything, the game's texts included.

## What was done

- Translated the root `README.md`.
- Translated every code comment and in-game text in `shared`, `server` and `client`: UI, HUD, log and chat messages, editor, start screen, world map, API errors and the Telegram join notifications. Both pages now say `lang="en"`.
- The test map is now "Test Crypt"; the client's check for it (`Game.ts`) and the tests changed with it.
- Translated the comments in `tools/`, `.env.example`, `.gitignore`, `.gitattributes` and the package descriptions, and the test names and fixtures.
- In the vault, quoted in-game texts now match the English ones in the code, and quotes of the user's words are translated.
- Wrote [[0024-english-everywhere]] and updated [[conventions]], [[controls-and-hud]] and [[server]].

## Checks

Build and 91 tests pass. A scan of the repository finds no Spanish left except proper nouns (the `daviddiaz.es` domain, usernames and a player's dungeon name in an older session note). In the browser, offline: the start screen, the HUD in the test crypt and the editor show English texts with nothing overflowing and no console errors. Not checked: online mode against a server, and every editor inspector panel.

## Decisions

- [[0024-english-everywhere]]: everything in the repository is in English, the game included; Spanish only in the chat.

## Left pending

- Not deployed. Production still shows the Spanish texts until the next deployment of the server and client.
