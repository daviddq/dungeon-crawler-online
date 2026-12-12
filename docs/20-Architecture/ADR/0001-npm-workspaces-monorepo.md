---
tags: [adr, architecture]
status: accepted
date: 2026-12-11
---

# ADR-0001: npm workspaces monorepo with strict TypeScript

## Context

The game has three parts that share types and rules: client, server and common logic. The brief asked for npm or pnpm workspaces. The machine had npm 11 and Node 24; pnpm was not installed.

## Decision

- A monorepo with **npm workspaces**: `packages/shared`, `packages/server` and `packages/client`, named `@dungeon/*`.
- A **strict** `tsconfig.base.json`, with `strict`, `noUncheckedIndexedAccess` and `verbatimModuleSyntax`.
- `shared` exports a `source` condition pointing at `src/`. Vite (`resolve.conditions`), `tsx --conditions=source` and the client's `customConditions` use it in development. Production builds consume `dist/`.
- Tests use `node:test` run through `tsx --test`, with no extra framework.

## Consequences

- No extra tooling: `npm install` is enough.
- `noUncheckedIndexedAccess` forces `as T` or checks on array access. That is intended, since grid maps index a lot.
- **Moving the repo folder breaks the `node_modules/@dungeon/*` links**, and `npm install` has to run again. See [[known-issues]].
- The build has an order: `shared` → `server` → `client`.
