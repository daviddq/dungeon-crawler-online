---
tags: [history, index]
---

# Session log

Work sessions with Claude Code, newest first. Each note records what was asked, what was decided and what was left pending. New sessions use the `session` template.

| Date | Session | Result | Commits |
|---|---|---|---|
| 2026-12-19 | [[2026-12-19-english-everywhere]] | Every repository text, the game's included, translated to English (ADR-0024); not deployed | `f9b7193` |
| 2026-12-17 | [[2026-12-17-progression-design]] | Design of characters, levels, inventory and rewards (ADR-0023), and its first step: skills per class with painted icons and passive block; deployed | `db3b5fc`, `be0705d`, `7ca4df9` |
| 2026-12-15 | [[2026-12-15-living-map]] | Animated map and menus, enter popup on the clicked dungeon, eased camera, motion setting; client deployed | `8702770` |
| 2026-12-15 | [[2026-12-15-start-screen-map-menu]] | The world map becomes the start screen; a first visit only chooses the character; client deployed | `0662c80`, `c66905d`, `c67aa4d` |
| 2026-12-15 | [[2026-12-15-exit-portal]] | Dungeon exits are floating portals with a Gemini-painted view of the plot's biome, back to the plot on the world map; deployed with the world map and larger dungeons | `c85e4fd`, `81177e9`, `f164f39`, `7004b6f` |
| 2026-12-15 | [[2026-12-15-larger-dungeons]] | Dungeons up to 128×128: instanced 8×8 chunks hidden beyond the fog, editor and minimap for large maps (not deployed) | `075d78b`, `9e5da2b`, `fe90488` |
| 2026-12-15 | [[2026-12-15-world-map-and-plots]] | Phase 4 starts: generated 128×128 world, map on the start screen, authors place dungeons on plots (not deployed) | `ff9ab78`, `d60b438`, `2e521e6` |
| 2026-12-15 | [[2026-12-15-chest-lid-and-loot-feedback]] | Chest lid visible when open; coins and loot tags rise from an opened chest; client deployed | `ee09b49` |
| 2026-12-15 | [[2026-12-15-resume-accounts-moderation-instances]] | Resume after a drop, password change and account deletion, dungeon moderation, instances with party codes; deployed | `4d97f81`, `c9a603e`, `9b338c3`, `4015743` |
| 2026-12-14 | [[2026-12-14-editor-chest-front]] | Editor: the cursor and the selection no longer hide a chest's front dot | `058ea7e` |
| 2026-12-14 | [[2026-12-14-idle-kick]] | Players idle for 15 minutes are kicked; a forgotten tab no longer holds a slot; deployed | `0e4af7a` |
| 2026-12-14 | [[2026-12-14-chat-speech-bubbles]] | Chat messages as speech bubbles over the speaker in the 3D view, own bubble on screen; deployed | `2c97cef` |
| 2026-12-14 | [[2026-12-14-character-name]] | Signed-in players choose their character name; the account only identifies them; deployed | `b34de72` |
| 2026-12-14 | [[2026-12-14-join-notifications]] | Telegram notice when someone joins a room, batched, owner ignored; deployed | `066240e`, `5acd449`, `f972deb` |
| 2026-12-14 | [[2026-12-14-procedural-audio]] | First sound: synthesised effects and ambience, M to mute; deployed on 2026-12-14 | `a95086b` |
| 2026-12-13 | [[2026-12-13-lighting-and-moving-walls]] | Brighter surroundings up to about 4 tiles; moving walls that slide back and sink; deployed | `03b2412`, `bd65829` |
| 2026-12-13 | [[2026-12-13-torch-light-pool]] | Fix: walls disappeared with many torches; pool of 8 torch lights; deployed | `bcfad36` |
| 2026-12-13 | [[2026-12-13-plate-filters-and-rectangle-tool]] | Plates only for players or enemies; rectangle and outline painting in the editor; deployed | `f354fe8`, `afb513a` |
| 2026-12-12 | [[2026-12-12-mechanics-keys-loot-enemies]] | Door logic, timers, coloured keys, chests and loot, rat/ogre/acolyte, editor inspector; deployed | `cf72223` … `2a7ca2b` |
| 2026-12-12 | [[2026-12-12-phase-3-editor]] | Accounts, PostgreSQL/PGlite, rooms per dungeon, dungeon editor (not deployed) | `c6d17fe` … `3ee966f` |
| 2026-12-12 | [[2026-12-12-loose-ends-and-adr-0007]] | ADR-0007 accepted; reconnection; azure branch merged | `9ed78da`, `a59e8aa`, `84c9071` |
| 2026-12-12 | [[2026-12-12-documentation-vault]] | This vault | `b85417a`, `52ae4d1` |
| 2026-12-12 | [[2026-12-12-cleric-and-production-update]] | Cleric sheet; production updated | `5f8e9f1` |
| 2026-12-12 | [[2026-12-12-azure-deployment]] | Game published on vm-core + SWA | `2b33bc7` (+ `95d1b62` in `azure`) |
| 2026-12-11 | [[2026-12-11-painted-sprites]] | Gemini sprite sheets and pipeline | `b928aa8`, `3612d9d`, `510293a` |
| 2026-12-11 | [[2026-12-11-scaffold-and-prototype]] | Monorepo, playable prototype, procedural stone | `50a3113` … `9457d50` |

Session transcripts are kept by Claude Code in `~/.claude/projects/` (`C--Users-David-workspace-dungeons` for the first session, `C--Users-David-workspace-dungeon-crawler-online` for the rest).
