---
tags: [adr, conventions]
status: accepted
date: 2026-12-19
---

# ADR-0024: English everywhere in the repository

## Context

The vault, code identifiers and commit messages were already in English, but the [[conventions]] kept code comments and in-game texts (UI, log messages, editor, notifications) in Spanish, and the root `README.md` had been written in Spanish too. The user found the mix and asked for everything that is generated to be in English, keeping Spanish only for the chat with the assistant.

## Decision

- **Everything written to the repository is in English:** README, vault notes, code comments, in-game texts (UI, log and chat messages, editor, Telegram notifications), test names, package descriptions, tool scripts and commit messages.
- **The game itself is in English.** The `<html>` elements say `lang="en"`.
- **Only the conversation with the assistant is in Spanish.** When a session note quotes the user's words, it quotes them translated.
- Everything that was in Spanish was translated in one pass. Identifiers, protocol values, JSON keys and stored data were not touched.

## Consequences

- One language for players, code and docs; the game reads naturally to a wider audience.
- No localisation layer: texts stay inline. If another language is ever wanted, that is a new decision.
- Rows already stored in production (for example the names of dungeons players have published) keep whatever language their authors wrote them in.
