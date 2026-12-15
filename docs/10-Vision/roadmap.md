---
tags: [roadmap]
updated: 2026-12-15
---

# Roadmap

Phases 1 and 2 are done (see [[current-state]]). This is the planned order. Every phase must leave the game deployable.

## Phase 3: 2D dungeon editor (done)

- [x] Persistence layer: `pg` and PGlite, SQL migrations ported from the Supabase schema, a repository. `supabase/` deleted ([[0007-persistence-on-vm-core]]).
- [x] Accounts: sign up and log in over HTTP (scrypt, session tokens), and the token sent in `JOIN` (protocol v2).
- [x] Shared lint: ids, placement, door links, exit reachability ([[map-format]]).
- [x] Rooms per dungeon, and private validation rooms for drafts.
- [x] The editor: tools, links, live lint, undo, offline test, save, online validation ([[dungeon-editor]]).
- [x] Deployed on 2026-12-12: shared Postgres on vm-core (`dungeon` database, daily local dumps, restore tested), then server and client ([[deployment]]).
- [ ] Nice to have:
  - [x] account management: change password, delete account (2026-12-15);
  - [x] a moderation tool to unpublish a dungeon (2026-12-15, [[0016-dungeon-moderation]]);
  - [x] more enemy types in the editor (2026-12-12: giant rat, ogre, acolyte);
  - [x] door logic (ALL/ANY, negated conditions, doors that start open), timed levers and plates, coloured keys, chests and items (2026-12-12, [[0008-door-logic-keys-and-party-loot]]).
  - [x] plates only for players or enemies, rectangle painting, moving walls (2026-12-13, [[0010-moving-walls]]).

## Phase 4: World map and camps

- [x] 2D world map by biome on top of `world_tiles`: a generated 128×128 world, seeded once, shown on the start screen (2026-12-15, [[0018-world-map-and-plots]], [[world-map]]).
- [x] Placing published dungeons on plots: the author picks a free plot, can move or leave it (2026-12-15).
- [x] Dungeon exits are portals in the plot's biome colours, back to the plot on the map (2026-12-15, [[0020-exit-portal-to-the-plot]]). When the camp exists, the portal should lead there.
- [x] Deployed on 2026-12-15, server and client together: the first start seeded the world and placed the one published dungeon on plot (60, 61).
- Plot rent and upkeep (`expires_at`), with a timer in the server that releases expired plots.
- Camp or pre-dungeon hub: recruiting lobby and `min_players` before the instance is created.
- [x] One instance per party (2026-12-15, [[0017-dungeon-instances-and-party-codes]]): public instances that fill up to 4, private ones by invite code. The camp should later replace the code as the way to form a party.
- Simpler start screen: today one screen (`index.html` and `main.ts`, about 500 lines) holds the character, account, world map, dungeon choice, party, server and quality. Split it into separate concerns: who you play (name, class, look), where you go (map or dungeon list), with whom (party), and settings apart.
- Deep links: a link to a dungeon that opens it ready to play, and a link to an instance already running that joins its party. `?dungeon`, `?party` and `?plot` already exist but only prefill the form: the link should skip the menu when the character is already set, and the game should offer a "copy link" button. An instance that has ended or is full needs a clear message.

## Phase 5: Progression and content

- XP, levels and inventory, persisted by the server.
- More classes, skills and enemies: bosses, more casters (the first ranged enemy, the acolyte, exists). Every new enemy needs its sprite sheet (see [[generating-sprites]]).
- Female art for the player classes: a second sheet per class (`warrior_f`, `mage_f`, `ranger_f`, `cleric_f`) generated with the current one as the style reference. Needs a cosmetic body choice on the join screen, saved like the character name and sent in `JOIN`, carried in the player's snapshot, and a sheet lookup by class and body in `spriteSheets.ts`. Gameplay does not change.
- More variety in dungeons, mostly automatic so the author does not have to place every detail: wall and floor sets per biome (today there is one stone with 3 wall and 2 floor variants, see [[scene-rendering]]), and decoration (rubble, bones, banners, pillars, moss, puddles) scattered by deterministic rules from the map's shape, such as corners, dead ends, room size and distance to torches. The author can override with a theme per dungeon or per area, and decoration stays visual only unless it blocks a tile, in which case it goes through the rules and the lint.
- Client-side movement prediction with reconciliation.
- Better positional audio: occlusion by walls and a volume slider (simple distance and stereo exist, see [[audio]]).
- More mechanisms: darts, pits you can fall into, teleporters. Loot is per run today: spending gold needs progression.

## Loose ends

Small tasks found along the way that belong to no phase:

- [x] Merge the `feat/dungeon-crawler` branch of the `azure` repo (2026-12-12).
- [x] Add `vm-core` to `~/.ssh/config` (2026-12-12).
- [x] `.claude/launch.json` goes into `.gitignore` (2026-12-12).
- [x] Decide what happens to `supabase/`: delete it when the new persistence lands ([[0007-persistence-on-vm-core]]).
- [x] Reconnect automatically when the WebSocket drops (2026-12-12).
- [x] Reconnection without losing your place (2026-12-15, [[0015-resume-after-a-drop]]): a resume token rather than the account, so guests get it too.
- [ ] Add tests for rendering. The server has had tests since phase 3.
- [x] Larger dungeons (2026-12-15, [[0019-chunked-instanced-dungeon-geometry]]): rules and editor accept up to 128×128, the renderer draws instanced 8×8 chunks and hides those beyond the fog, `MAX_OBJECTS_PER_KIND` is 128.
- [ ] Send each player only the entities near them in `STATE` (see [[known-issues]]): with large maps and many enemies the snapshot grows to tens of KB.
