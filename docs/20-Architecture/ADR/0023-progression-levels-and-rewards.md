---
tags: [adr, progression]
status: accepted
date: 2026-12-17
---

# ADR-0023: Character progression, dungeon levels and rewards

## Context

Phase 5 of the [[roadmap]] only said "XP, levels and inventory". The user asked to think through "los personajes, nivel, experiencia, habilidades, inventario". Three facts constrain the design:

- Difficulty is fixed and never adapts to the party ([[vision]], rule 4).
- Dungeons are made by players, who could build them to farm. Today a map may hold 128 chests with 9999 gold each.
- All four classes have the same 4 skills, and only the name of `BOLT` changes (see [[combat]]).

A first proposal, a flat progression of 10 levels with every dungeon validated at level 1, was rejected. The user wants each dungeon to have a recommended level, epic dungeons that only a group of 4 elite players can beat, and more levels than 10.

## Decision

### Characters and levels

- **Up to 4 characters per account**, each with a name and a fixed class. Guests keep playing, at level 1 and without saving anything.
- **Level cap 30**, to be raised later. Raising a cap is easy and lowering it is not, and with few published dungeons a higher cap would leave most levels without a suitable one. `characters.level` already accepts up to 100.
- **Each level gives 7 % more HP and damage, compounded, on one curve shared by players and enemies.** A fight at your own level always feels the same, and 5 levels of advantage make you about twice as strong. Today's numbers are level 1.
- Every 5 levels bring something bigger: an alternative skill or better equipment.
- **Defense becomes a percentage.** Today it is subtracted from each hit, which would make strong characters immune.

### Dungeon level

- **The author chooses the level, 1 to 30, and it sets the strength of the enemies.** It is not just a label. Existing dungeons are level 1.
- **Epic is a separate mark**, for 4 players and at any level, with elite enemies and bosses. Tied to the top level, epics would go stale whenever the cap rises.
- Entering below the recommended level is allowed, with a warning.

### Rewards

- **The server computes the reward** from the enemies defeated while the player was inside and their level. A share of it, about 30 %, goes to the chests the author placed, split between them. Adding chests does not add reward, and the gold written in the map is not paid as it is.
- **It is paid on reaching the exit**, in full to each member of the party. Dying takes nothing away.
- **Dungeons far below your level pay less**, in XP, gold and equipment: 100 % up to 3 levels above the dungeon, then 80, 60, 40 and 20 % at 4, 5, 6 and 7, and nothing from 8.
- **A dungeon pays at most as if you were 3 levels above yourself**, so a strong friend cannot carry a low-level character to the top.
- **Second accounts cannot be detected, so farming must not pay better than playing.** The user pointed out that one account can create and another farm. Hence a daily cap per character, much lower pay for repeating a dungeon the same day, no trading between players, and the best equipment only in dungeons an admin has given a seal. Playing your own dungeon pays like any other.

### Skills and block

- **Skills belong to the class.** The 4 keys stay and the potion is common. Alternatives replace a skill and are chosen before entering.
- **Block becomes passive:** a chance from the equipped shield plus the character's own block, up to 40 %, only against hits from the front, avoiding 70 % of the damage. Only warriors and clerics carry shields.
- **Key 2 stays an active answer to a telegraphed attack**, because in a corridor there may be no room to dodge: a charge that interrupts (warrior), a leap (mage), a step back (ranger) and a protective blessing (cleric).

| Class | 1 | 2 | 3 | Alternatives |
|---|---|---|---|---|
| Warrior | Heavy strike | Charge | Throwing axe | Taunt |
| Mage | Arcane touch | Leap of 2 tiles | Bolt | Blast around the caster |
| Ranger | Quick dagger | Step back | Long shot | Trap, slowing arrow |
| Cleric | Mace | Blessing | Light that harms or heals | Group heal, stun |

### Inventory

- **4 equipment slots:** weapon, off hand (shield, orb or quiver), armour and amulet. A bag of 12.
- **A fixed catalogue** of about 20 items to start, without random attributes.
- Keys and the gold of the run stay shared by the party ([[0008-door-logic-keys-and-party-loot]]).

### Validation (assumed)

**The author validates with a borrowed character** of the dungeon's level and with standard equipment. For an epic, the author brings 3 other players, also with borrowed characters. This proves the dungeon can be beaten at its level, and lets a low-level author build a high-level dungeon. With their own character, a level 30 author could validate a level 3 dungeon that no level 3 player can beat.

> The user was asked twice and has not answered this point. Confirm it before building validation by level.

## Consequences

- Rule 3 of the [[vision]] changes: players answer a telegraph by dodging or with their class skill, and block is passive.
- The percentages, the daily cap and the 7 % curve are starting values that have not been played. They belong in `packages/shared` as constants, with tests.
- `JOIN` must carry the character, and the server loads its level and equipment from the database. The client is never trusted with them. This likely needs a protocol bump.
- The database needs a migration for the gold, the equipment worn, the chosen skills and the dungeons each character has cleared. `characters` and `dungeons.recommended_level` already exist.
- Changing the level of a dungeon changes its difficulty, so it must void its validation, as editing the map does.
- Validation rooms, which hold one player today, must accept 4 for epics.
- Elite enemies and bosses need rules and sprite sheets (see [[generating-sprites]]).
- The seal makes the best equipment depend on an admin reviewing dungeons by hand.
