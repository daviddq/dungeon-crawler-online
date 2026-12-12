---
tags: [adr, data, infrastructure]
status: proposed
date: 2026-12-12
---

# ADR-0007: Persistence on vm-core, not Supabase cloud

## Context

The initial brief planned for **Supabase**: PostgreSQL with RLS, `auth.users` for accounts and `supabase-js` on the server. The schema is written (see [[database]]) but unused: the server runs in memory. While deploying to Azure ([[0006-personal-azure-hosting]]), the user said that for persistence, since vm-core is already in use, they would put everything in the same place.

## Decision (proposed)

Persistence will live **on vm-core**, next to the game server, rather than in a Supabase cloud project. It should follow **ADR-0006 of the `azure` repo**, which prefers SQLite over PostgreSQL by default and sets a memory budget.

## Open questions

These need answers before phase 3 of the [[roadmap]] starts:

1. **Engine:** SQLite, as the infrastructure recommends, or PostgreSQL on the VM? SQLite loses RLS and the GiST indexes of the current schema. With a single authoritative server doing the writes, RLS is no longer needed as long as the client never talks to the database directly.
2. **Accounts:** the current schema hangs off Supabase's `auth.users`. Without Supabase, another authentication system is needed: our own, OAuth, or keeping only Supabase Auth.
3. **Client access:** does everything go through the game server (simpler and safer), or is there a separate API for the editor and the world map?
4. **What to do with `supabase/`:** adapt it, keep it as a reference for the data model, or delete it.

## Consequences

- Until this is settled, `packages/server/src/persistence.ts` (which uses `supabase-js`) and `supabase/` stay in the repo, unused in production.
- The data model (profiles, characters, `world_tiles`, `dungeons` with anti-troll validation and expiry) remains valid whatever the engine.
