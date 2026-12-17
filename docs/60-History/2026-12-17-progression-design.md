---
tags: [history, session]
date: 2026-12-17
commits: db3b5fc, be0705d, 7ca4df9
---

# 2026-12-17 · Progression design and class skills

## Request

"Habría que pensar en los personajes, nivel, experiencia, habilidades, inventario, etc."

## What was done

- Read the rules, the server and the `characters` table, and proposed a design over several rounds.
- Wrote [[0023-progression-levels-and-rewards]] and updated [[vision]], [[roadmap]] and [[current-state]].
- Built its first step: three skills per class, key 2 as the answer to a telegraphed blow, and passive block (see [[combat]]). Protocol v4.
- Client: skill bar by class, new sounds, a thrown axe and an arrow, the blessing's halo and glow, and log messages that name the skill to use.
- At the user's request, painted icons from Gemini for the 13 skills replace the emojis in the skill bar (process and prompts in [[generating-sprites]]).

## Checks

Build and 91 tests pass. Simulated duels against every enemy, before and after, take similar times. In the browser, offline: charge and interruption, leap over a skeleton, step back, long shot, holy light on a teammate and blessing. Online against a local server: joining with protocol v4 and one strike. Not checked: a real game with two people, and how the new sounds sound. Icons: the 13 load in the game with the four classes, and a missing one falls back to its emoji.

## Deployment

Pushed and deployed on 2026-12-17 at the user's request: `7ca4df9`, server and client together because of protocol v4. No one was playing when the server restarted. Checks: `/health` ok with Postgres, the site serves `main-CYpFow09.js` and the 13 icons, a missing icon returns 404, and one player joined the test crypt and used a strike with no console errors.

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
- Play a real game with several people, and listen to the new sounds.
- Build the next step, saved characters with XP and levels.
