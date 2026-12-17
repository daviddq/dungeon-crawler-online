---
tags: [history, session]
date: 2026-12-17
commits: docs only
---

# 2026-12-17 · Progression design

## Request

"Habría que pensar en los personajes, nivel, experiencia, habilidades, inventario, etc."

## What was done

- Read the rules, the server and the `characters` table, and proposed a design over several rounds. No code was changed.
- Wrote [[0023-progression-levels-and-rewards]] and updated [[vision]], [[roadmap]] and [[current-state]].

## Decisions

- **Dungeons have a recommended level, and epics need 4 elite players.** The user rejected validating everything at level 1, which was the first proposal.
- **Farming with a second account** was the user's objection to not paying authors for their own dungeon. The answer is to make farming pay no better than playing, instead of trying to detect it.
- **Level cap 30**, chosen by the user over 60. They found 10 too few.
- **Low-level dungeons give high-level players almost nothing or nothing.**
- **Block is passive**, from the equipment and the character. Key 2 stays an active answer, different in each class.
- Rewards may combine enemies and chests.

## Left pending

- **Confirm how authors validate.** The ADR assumes a borrowed character of the dungeon's level. The user was asked twice and has not answered.
- All the numbers are untested starting values.
- Build it, starting with the class skills.
