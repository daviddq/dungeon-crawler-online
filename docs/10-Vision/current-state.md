---
tags: [status]
updated: 2026-12-17
---

# Current state

**Phase 3, the dungeon editor, is live, and phase 4 has started** at https://dungeons.daviddiaz.es (editor at `/editor.html`), with PostgreSQL on vm-core, together with door logic, coloured keys, chests and loot, three new enemies, plates filtered by who steps on them, rectangle painting in the editor, moving walls, brighter surroundings, a pool of torch lights, synthesised sound, Telegram join notifications, character names chosen while signed in, chat speech bubbles and an idle kick. Since 2026-12-15 it also has resuming after a drop, password change and account deletion, dungeon moderation, dungeon instances with party codes, a chest lid that shows when open and loot feedback from chests, the world map with plots (phase 4), dungeons up to 128×128 and the exit portal back to the plot. Last deployed on 2026-12-15.

Last deployed commits: client `c8a99fa` (2026-12-15, animated map and dungeon popup, [[0022-living-map-and-dungeon-popup]]); server `aa0ff41` (2026-12-15, world map, larger dungeons and exit portal), protocol v3, database at migration 2, world seeded.

**Not deployed yet:** class skills and passive block (2026-12-17). They change the protocol to v4, so server and client must be deployed together.

## What works

| Area | What exists | Note |
|---|---|---|
| Rules | Grid movement, collision, combat with GCD and cooldowns, three skills per class plus the potion, passive block from the front, AI with telegraphed attacks (melee and ranged), levers and plates (with timers), doors (manual, linked with ALL/ANY logic and negated conditions, or key-locked), chests, loose items, shared party loot, spike trap, exit | [[simulation]], [[mechanisms]] |
| Start screen | A first visit asks only for name and class and enters the crypt. Afterwards the world map is the menu, animated, with a popup to enter the clicked dungeon; authoring is behind "Crear" and settings behind ⚙ | [[controls-and-hud]], [[0021-the-map-is-the-menu]], [[0022-living-map-and-dungeon-popup]] |
| Modes | Offline (simulation in the browser) and online (authoritative server, up to 4 players per instance) | [[0002-shared-simulation]] |
| Maps | The "Cripta de Pruebas" test map (12×12), plus any published community dungeon, up to 128×128 | [[test-crypt]], [[0019-chunked-instanced-dungeon-geometry]] |
| Accounts | Username and password, session tokens. Optional for playing, required for creating dungeons. Password change and account deletion from the account widget | [[server]] |
| Moderation | Admins (`ADMIN_ACCOUNTS`) unpublish a dungeon with a reason, which closes its rooms, and restore it, from the start screen | [[0016-dungeon-moderation]] |
| Dungeon editor | Paint tiles, place objects (4 enemy types, chests, items), link triggers (active or inactive), inspector for door logic, keys, timers and chest contents, live lint, test offline, save drafts, publish by clearing the dungeon online | [[dungeon-editor]] |
| Rooms | Instances of the test crypt and of each published dungeon: public ones fill up to 4 and then another opens; private ones by invite code. A private validation room per draft | [[server]], [[0017-dungeon-instances-and-party-codes]] |
| Persistence | PostgreSQL: `pg` in production, PGlite in development and tests | [[database]] |
| Scene | Procedural stone with real displacement, shadow-casting torches, high or low quality. Static geometry in instanced 8×8 chunks, hidden beyond the fog | [[scene-rendering]] |
| Characters | Painted sprite sheets for the 4 enemies (skeleton, giant rat, ogre, acolyte) and all 4 classes | [[sprites]] |
| HUD | Minimap with fog, party panel, d-pad with key labels, the 4 skills of the class with painted icons and cooldowns, log and chat, mechanisms panel. Chat messages also show as speech bubbles in the scene | [[controls-and-hud]], [[scene-rendering]] |
| Network | Protocol v4 (production still runs v3), automatic reconnection that gets the same player back after a drop of up to a minute | [[network-protocol]], [[client]] |
| Production | Server container and shared Postgres on vm-core, client on Static Web Apps, daily local database dumps | [[deployment]] |
| Join notifications | Telegram message to the owner when someone joins the crypt or a published dungeon, batched, with a join link. Live in production with `@the_dungeon_crawler_bot` | [[join-notifications]] |
| World map | A generated 128×128 world with five biomes and 255 plots, on the start screen in online mode. Authors place their published dungeons on free plots. A dungeon's exit is a floating portal showing its plot's biome (meadow, mine, snowy castle, volcano, beach) that leads back to the map, zoomed onto the plot | [[world-map]], [[0018-world-map-and-plots]], [[0020-exit-portal-to-the-plot]] |
| Tests | 55 shared tests (simulation, class skills, mechanisms, lint, map size limits and world generation) and 36 server tests (API, account management, moderation, permissions, validation, instances and parties, world and plots, the plot sent for the exit portal, join notifications, idle kick, resuming after a drop) | [[local-development]] |

## Not built yet

- **Plot rent and camps:** the rest of phase 4. The world map and plots are live; plots never expire yet.
- **Progression:** phase 5. Designed in [[0023-progression-levels-and-rewards]] (2026-12-17). Only the class skills and the passive block are built. The `characters` table and `dungeons.recommended_level` exist but nothing uses them.
- **Password reset:** accounts have no e-mail, so a forgotten password still has to be reset by hand in the database. Changing the password and deleting the account work since 2026-12-15.
- **Client-side prediction.** Audio exists since 2026-12-14 ([[audio]]), but without occlusion or a volume slider.

## Known limitations

See [[known-issues]]. The ones that matter most for further development:

- **Database backups are local to the VM.** The NAS and Blob copies are still pending in the `azure` repo, so losing the VM loses accounts and dungeons.
- In offline mode the party panel shows 3 simulated allies (`MockParty`) that do not exist in the simulation.
- With many enemies on a large map, each `STATE` carries all of them (see [[known-issues]]).
