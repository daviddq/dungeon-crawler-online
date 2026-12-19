---
tags: [operations, conventions]
---

# Conventions

## Git

- **Work directly on `main`.** The user is the only developer (decided on 2026-12-11).
- **Small, descriptive commits** using conventional commit prefixes: `feat(client):`, `fix(...)`, `build:`, `docs:`, `chore:`.
- **No co-author line for Claude** in commit messages (organization rule).
- **Ask before pushing.** `origin` is `github.com/daviddq/dungeon-crawler-online`, and it is **public**.
- Before committing, `npm run build` and `npm test` must pass.
- **Never commit secrets.** `.env` and `.env.*` are ignored, except `.env.example`. The service role key never goes into the repo or the client.

## Line endings and formatting

- **LF everywhere.** `.gitattributes` (`* text=auto eol=lf`) forces it whatever `core.autocrlf` is set to. The MSYS2 Git on this machine has `core.autocrlf=true` in its system config.
- `.editorconfig`: UTF-8, LF, 2-space indentation, final newline.

## Language

- **Everything in the repository is in English:** docs (this vault and the README), code identifiers, code comments, in-game texts (UI, log messages, editor, notifications), tests and commit messages (see [[0024-english-everywhere]]).
- **Talking to the user:** Spanish. Quotes of the user's words in session notes are translated.

## Code

- `packages/shared` stays pure: no DOM or Node imports. Rules go there, never in the client or the server (see [[0002-shared-simulation]]).
- Every untrusted input is validated (`parseClientMessage`, `validateDungeonData`).
- Strict TypeScript with `noUncheckedIndexedAccess` (see [[0001-npm-workspaces-monorepo]]).
- A rule change comes with a test in `packages/shared/test/` (see [[simulation]]).

## Keeping this vault up to date

The vault and the code are the source of truth. When a change alters what a note says:

- **Update the note in the same commit** as the code.
- **A new architectural or design decision → a new ADR** in `20-Architecture/ADR/`, from the `adr` template, numbered in order. Do not rewrite accepted ADRs: supersede them with a new one and change the old one's `status`.
- **At the end of a work session → add it to [[session-log]]** using the `session` template: what was asked, what was decided, what was left pending.
- **When the state changes**, update [[current-state]] and [[roadmap]].
- Use wikilinks (`[[note]]`) between notes. Note names are unique across the vault.

## Production

- This is a personal project: **no company resources** (see [[0006-personal-azure-hosting]]).
- Infrastructure follows the conventions of the `azure` repo.
