"""Builds the character sprite sheets from AI-generated strips.

Each character has 4 16:9 strips (front, side, back, actions) with 4
figures on a magenta background (#FF00FF). This script:

1. Removes the magenta background with a soft alpha channel and removes the
   halo (despill).
2. Splits the 4 figures of each strip by connected components (not by fixed
   columns), so it does not matter if they are not perfectly spaced.
3. Normalises the scale of each strip with a reference frame (the idle pose)
   and rests the feet of all figures on the same baseline.
4. Places them in a 4x4 cell atlas and saves it as WebP with transparency.

Usage (from the repo root):
    python tools/sprites/build_sheets.py            # all characters
    python tools/sprites/build_sheets.py skeleton   # just one

The original strips are read from art/raw/ (not versioned) and the output goes
to packages/client/public/sprites/<name>.webp. The row/column layout the client
expects is in packages/client/src/render/spriteSheets.ts.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "art" / "raw"
OUT = ROOT / "packages" / "client" / "public" / "sprites"
PREVIEW = ROOT / "art" / "preview"
CONFIG = Path(__file__).with_name("sheets.json")

FRAMES_PER_ROW = 4


def smoothstep(lo: float, hi: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - lo) / (hi - lo), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def key_out_magenta(rgb: np.ndarray, glow_tint: list[int] | None = None, despill_edges_only: bool = False) -> np.ndarray:
    """Returns float RGBA [0,1] with the magenta turned into transparency.

    glow_tint: colour of the character's warm glows (e.g. gold).
    A semi-transparent warm glow over magenta comes out pink and is
    indistinguishable from a real pink; with this option, edge pixels
    contaminated with magenta and with R clearly above B are recoloured with
    that tint, keeping their brightness. Neutral edges (R≈B: armour, white
    cloth) are left untouched.
    despill_edges_only: only removes the magenta tint on the semi-transparent
    edge pixels. For purple or pink figures, which a full despill would turn
    grey.
    """
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    # How much "magenta" there is: R and B above G. ~255 on the background, <= 0 on the figure.
    magentaness = np.minimum(r, b) - g
    alpha = 1.0 - smoothstep(40.0, 130.0, magentaness)
    # Despill: removes the excess of R/B over G that the background leaves on the edges.
    excess = np.clip(magentaness, 0, None)
    if despill_edges_only:
        excess = excess * (alpha < 0.999)
    out = rgb.copy()
    out[..., 0] -= excess
    out[..., 2] -= excess
    if glow_tint is not None:
        warm_glow = (magentaness > 8) & (r - b > 12) & (alpha > 0.01)
        brightness = out.max(axis=-1, keepdims=True) / 255.0
        tinted = brightness * np.asarray(glow_tint, dtype=np.float32)
        out = np.where(warm_glow[..., None], tinted, out)
    rgba = np.dstack([np.clip(out, 0, 255) / 255.0, alpha])
    return rgba


def split_frames(alpha: np.ndarray) -> list[np.ndarray]:
    """Splits the strip into FRAMES_PER_ROW masks, ordered left to right."""
    solid = alpha > 0.5
    labels, n = ndimage.label(solid, structure=np.ones((3, 3)))
    if n == 0:
        raise ValueError("empty strip")
    idx = np.arange(1, n + 1)
    areas = ndimage.sum(solid, labels, idx)
    centers = np.array([c[1] for c in ndimage.center_of_mass(solid, labels, idx)])
    keep = areas >= 40  # drop JPEG noise specks
    idx, areas, centers = idx[keep], areas[keep], centers[keep]

    # 1D k-means (area-weighted) on the x of each component, starting
    # at the centre of each theoretical column.
    w = alpha.shape[1]
    k = (np.arange(FRAMES_PER_ROW) + 0.5) * w / FRAMES_PER_ROW
    for _ in range(20):
        assign = np.argmin(np.abs(centers[:, None] - k[None, :]), axis=1)
        for j in range(FRAMES_PER_ROW):
            sel = assign == j
            if sel.any():
                k[j] = np.average(centers[sel], weights=areas[sel])
    assign = np.argmin(np.abs(centers[:, None] - k[None, :]), axis=1)

    masks = []
    for j in np.argsort(k):
        comp = np.isin(labels, idx[assign == j])
        if not comp.any():
            raise ValueError(f"figure {j + 1} not found")
        # Includes the soft edge (alpha < 0.5) around the figure.
        masks.append(ndimage.binary_dilation(comp, iterations=4))
    return masks


def measure(mask: np.ndarray) -> dict:
    ys, xs = np.nonzero(mask)
    top, bottom = ys.min(), ys.max()
    h = bottom - top + 1
    # Body centre: median x in the torso band (ignores weapons and strides).
    band = (ys >= top + 0.15 * h) & (ys <= top + 0.6 * h)
    cx = float(np.median(xs[band])) if band.any() else float(np.median(xs))
    return {"top": int(top), "bottom": int(bottom), "left": int(xs.min()), "right": int(xs.max()), "h": int(h), "cx": cx}


def build(name: str, spec: dict, cfg: dict) -> None:
    cw, ch = cfg["cell"]
    feet_y = cfg["feetY"] * ch
    stand_px = cfg["standHeight"] * ch
    atlas = Image.new("RGBA", (cw * FRAMES_PER_ROW, ch * len(spec["rows"])), (0, 0, 0, 0))

    for row, strip in enumerate(spec["rows"]):
        src = RAW / strip["src"]
        rgb = np.asarray(Image.open(src).convert("RGB"), dtype=np.float32)
        rgba = key_out_magenta(rgb, spec.get("glowTint"), spec.get("despillEdgesOnly", False))
        masks = split_frames(rgba[..., 3])
        metrics = [measure(m) for m in masks]
        ref = metrics[strip.get("ref", 0)]
        scale = stand_px * strip.get("refHeight", 1.0) / ref["h"]
        flips = set(strip.get("flip", []))
        print(f"{name} row {row} ({strip['src']}): scale {scale:.3f}, heights {[m['h'] for m in metrics]}")

        for col, (mask, m) in enumerate(zip(masks, metrics)):
            frame = rgba.copy()
            frame[..., 3] *= mask
            crop = frame[m["top"] : m["bottom"] + 1, m["left"] : m["right"] + 1]
            img = Image.fromarray((crop * 255).astype(np.uint8), "RGBA")
            cx = m["cx"] - m["left"]
            if col in flips:
                img = img.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
                cx = img.width - 1 - cx
            nw, nh = max(1, round(img.width * scale)), max(1, round(img.height * scale))
            img = img.resize((nw, nh), Image.Resampling.LANCZOS)
            x = round(cw / 2 - cx * scale)
            y = round(feet_y - nh)
            over = [v for v in (-x, -y, x + nw - cw, y + nh - ch) if v > 0]
            if over:
                print(f"  ! frame {col}: overflows the cell by {max(over)} px")
            cell = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
            cell.alpha_composite(img, (max(0, x), max(0, y)), (max(0, -x), max(0, -y)))
            atlas.alpha_composite(cell, (col * cw, row * ch))

    OUT.mkdir(parents=True, exist_ok=True)
    out = OUT / f"{name}.webp"
    atlas.save(out, "WEBP", quality=88, method=6, exact=False)
    print(f"-> {out.relative_to(ROOT)} ({out.stat().st_size // 1024} KB)")

    # Preview over dark stone to check by eye.
    PREVIEW.mkdir(parents=True, exist_ok=True)
    bg = Image.new("RGBA", atlas.size, (38, 32, 27, 255))
    bg.alpha_composite(atlas)
    for i in range(1, FRAMES_PER_ROW):
        bg.paste((70, 60, 50, 255), (i * cw, 0, i * cw + 2, atlas.height))
    for i in range(1, len(spec["rows"])):
        bg.paste((70, 60, 50, 255), (0, i * ch, atlas.width, i * ch + 2))
    bg.convert("RGB").resize((atlas.width // 2, atlas.height // 2)).save(PREVIEW / f"{name}.png")


def main() -> None:
    cfg = json.loads(CONFIG.read_text(encoding="utf-8"))
    wanted = sys.argv[1:] or list(cfg["characters"])
    for name in wanted:
        build(name, cfg["characters"][name], cfg)


if __name__ == "__main__":
    main()
