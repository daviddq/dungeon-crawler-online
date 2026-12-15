---
tags: [adr]
status: accepted
date: 2026-12-15
---

# ADR-0017: Dungeon instances, public matchmaking and party codes

## Context

Until 2026-12-15 every published dungeon, and the test crypt, had exactly one shared room of 4 players. A fifth player got "La mazmorra está llena", and friends could not play a dungeon on their own while strangers were in it. The roadmap's phase 4 says "one instance per party", with a camp or lobby to form parties later. The user asked to start phase 4 with this step.

## Decision

- **Instances.** `RoomManager` keeps any number of rooms per dungeon, keyed `crypt#<n>` and `d:<id>#<n>`. Every room closes when it empties; there is no permanent `main` room any more.
- **Public matchmaking keeps today's feel.** A `JOIN` without `party` goes to the public instance of that dungeon with room and the most players. A new one opens only when all are full. Strangers still meet, and nobody is turned away until `MAX_ROOMS` (50) is reached.
- **Private parties by invite code, for now.** `JOIN.party = "new"` opens a private instance with a 6-character code (no 0/O or 1/I); the code is in `WELCOME.room.party`, and `JOIN.party = <code>` joins it. The client shows the code under the minimap and copies an invite link with `?party=`. This is the simplest way to form a party before the camp exists; the camp can later create the private instance instead.
- **Private instances send no join notices.** The notice invites the owner to join, and its link cannot reach a private party.
- **Validation runs do not change:** one per author, alone, whatever `party` says.
- No protocol bump: `JOIN.party` and `RoomInfo.party` are optional additions.

## Consequences

- "Dungeon full" is gone for public play; the server-wide limit is now the only cap.
- A party code lives only as long as its instance: when the last player (or held player) leaves, the code is freed and stops working.
- Stats (`clear_count`, `death_count`) and moderation (`closeDungeon`) work across all instances of a dungeon.
- The start screen gained a group picker and became too tall for short windows, so it now scrolls.
- The `dungeons.min_players` column and a lobby that waits for the party remain phase 4 work.
