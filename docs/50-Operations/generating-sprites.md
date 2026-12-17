---
tags: [operations, art, sprites]
code: tools/sprites/build_sheets.py, tools/sprites/sheets.json
---

# Generating sprites

How to create or redo a character's sprite sheet. Format and engine behaviour are in [[sprites]], and the reasoning in [[0005-painted-sprite-sheets]].

## 1. Generate the strips in Gemini

- Use the user's Gemini Plus account in **Edge**. The Claude browser extension reports it as "Chrome", but it is Edge: there is no Chrome on that machine.
- **Turn on the "Images" tool** (`+` button → "Imágenes", 16:9 ratio). Without it, Gemini sometimes answers only in text in long conversations, or says it cannot generate the image.
- To keep the style consistent, generate all of a character's strips in the same chat, or start a new chat and **upload an existing strip as a reference**.
- Four **16:9** strips per character, each with **4 full-body figures** on a **flat magenta background (#FF00FF)**, with margin around each figure (weapons must not be cut off):

| File | Content |
|---|---|
| `<name>_front.jpg` | Front: idle · step A · step B · attack |
| `<name>_side.jpg` | Profile facing **right**: same 4 poses |
| `<name>_back.jpg` | Back: same 4 poses |
| `<name>_actions.jpg` | From the front. Classes: block · cast · get hit · fallen. Enemies: wind up · get hit · fall apart · dead |

- **Exaggerate the poses:** the attack must read from the silhouette, and both steps must look clearly different.
- **Glows:** ask for a pure yellow-gold glow. A semi-transparent salmon or orange glow turns pink against the magenta.
- **Daily limit:** about 25 images a day. When Gemini starts answering in text only, the limit is probably reached.

## 2. Download

- Full-size downloads are 2688×1512 JPEG.
- **Edge only allows one download per page load:** reload Gemini before each download. The user has allowed multiple automatic downloads for `gemini.google.com`.
- Save them to `art/raw/` with the names above. That folder is **not versioned**; back it up.

## 3. Build the atlas

1. Add the character to `tools/sprites/sheets.json`, with 4 rows. Per row:
   - `src`: the strip file name;
   - `ref`: which frame sets the scale;
   - optional `refHeight`, a height factor when the reference frame is not a standing pose;
   - optional `flip`, the frames to mirror (for example a back view with the weapon on the wrong side);
   - per character, optional `glowTint` to recolour glow edges tinted pink by the magenta (the cleric uses it);
   - per character, optional `despillEdgesOnly: true` to remove the magenta tint only from the semi-transparent edge pixels. Full despill turns purple or pink figures grey (the cultist's robe uses it).
2. Run:
   ```powershell
   python -I tools/sprites/build_sheets.py <name>
   ```
   With no name it rebuilds every character.
3. Check `art/preview/<name>.png`: no magenta halo, feet on the same line, consistent scale between rows.

The script uses a soft magenta chroma key with despill, separates the figures by connected components (k-means over x, so it does not depend on fixed columns), scales each row to the reference frame, aligns the feet and writes WebP at quality 88.

## 4. Integrate

1. Register it in `packages/client/src/render/spriteSheets.ts`, in `ENEMY_SHEETS` or `CLASS_SHEETS`, with its `standHeight` and its `actions` cells.
2. Check it in game: front, side (mirrored), back, steps and every action.
3. Commit the `.webp`, `sheets.json` and `spriteSheets.ts`.

## Portal views

The exit portal shows a view of its biome (see [[0020-exit-portal-to-the-plot]]). The five views were generated on 2026-12-15 in one Gemini chat ("Paisaje de fantasía"), in the user's **Brave**, with "Crear imagen":

- First prompt: a hand-painted fantasy illustration in a role-playing game style, **square 1:1**, seen small inside a round portal, so the subject sits in the centre with nothing important in the corners (they are cut to a circle), bright colours and large shapes, **no text, no frame, no characters and no portal drawn**. Then the landscape.
- Later prompts: "same style and same rules", plus the landscape: a meadow with a path into a grove, a dwarven mine entrance with rails and a lantern below snowy peaks at sunset, a stone castle with blue conical roofs on a snowy hill, an erupting volcano with lava rivers, a tropical beach with a leaning palm tree.
- Full-size downloads are 2048×2048 JPEG. Brave saved the first ones as `.tmp` files before renaming them, and dropped two of five downloads made in a row: reload the page between downloads, as with Edge.
- Save them as `art/raw/portal_<biome>.jpg` (`forest`, `mountain`, `snow`, `volcanic`, `coast`) and run `python -I tools/portals/build_portals.py`. It writes 512×512 WebP at quality 85 to `packages/client/public/portals/`.

## Skill icons

The 13 icons of the skill bar (see [[combat]] and [[controls-and-hud]]) were generated on 2026-12-17 in one Gemini chat ("RPG skill icons"), in the user's Brave, with "Crear imagen": one square sheet per class with 4 icons in a 2×2 grid.

- First prompt: an exact 2×2 grid, each icon filling its quarter edge to edge, **no gaps, frames or text**; hand-painted dark fantasy RPG ability icons, oil-paint look, torch light, dark stone-brown background, warm amber rim light, one big centred subject with a bold silhouette readable at 64 pixels. Then the four subjects, by position.
- Later prompts: "exactly the same style, lighting, background and 2x2 grid rules", the class's colour (violet and blue, green cloth, golden light) and its four subjects.
- The spare quarter of the mage, ranger and cleric sheets holds a possible alternative skill (shockwave, bear trap, healing circle), not used yet.
- Full-size downloads are 2048×2048 JPEG. Brave no longer asks where to save, and four downloads in the same chat worked **without reloading** the page, one after each image.
- Save them as `art/raw/skills_<class>.jpg` and run `python -I tools/skills/build_icons.py`. It cuts the quarters, mirrors `STEP_BACK` so that it reads as a retreat, and writes 128×128 WebP (2 to 4 KB each) to `packages/client/public/skills/<id>.webp`. Check `art/preview/skills.png`.
- A new skill needs its icon in `SHEETS` in that script. Until it has one, the bar shows the emoji in `SKILLS[id].icon`.
