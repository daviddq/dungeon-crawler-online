---
tags: [adr]
status: accepted
date: 2026-12-15
---

# ADR-0016: Dungeon moderation by admins listed in configuration

## Context

Anyone with an account can publish a dungeon by clearing it once. The roadmap listed "a moderation tool to unpublish a dungeon" as a phase 3 nice-to-have. The project has one owner and no roles in the database.

## Decision

- **Admins come from configuration:** `ADMIN_ACCOUNTS`, a list of usernames matched without case, like `NOTIFY_IGNORE_ACCOUNTS`. No role column: there is one moderator today, and changing the list only needs a restart.
- **Unpublishing is a separate flag**, not `is_validated = false`. Migration 2 adds `moderated_at` and `moderation_reason` (required, up to 200 characters). Otherwise the owner could just clear the dungeon again and republish it unchanged.
- **An unpublished dungeon cannot be played by anyone**, its owner included, and is hidden from the public list and from `GET /api/dungeons/:id` except for its owner and admins. The owner still sees it in the editor with the reason and can edit it; editing resets `is_validated` as usual.
- **Rooms close at once:** the API calls `RoomManager.closeDungeon`, which sends each player an `ERROR` and closes the socket with 4003.
- **Restoring** clears both columns. If the dungeon is still validated it is listed again at once.
- The tool lives in the start screen: an admin sees the unpublished dungeons in the picker and a button to unpublish or restore the selected one.

## Consequences

- One more environment variable to pass to the container in the `azure` repo's compose file (see [[deployment]]).
- There is no audit table: unpublish and restore are logged by the server (`[admin] …`) and only the latest reason is kept.
- Deleting an admin's account or renaming the list needs no migration.
