"""Monta las hojas de sprites de personajes a partir de tiras generadas con IA.

Cada personaje tiene 4 tiras 16:9 (frente, perfil, espaldas, acciones) con 4
figuras sobre fondo magenta (#FF00FF). Este script:

1. Quita el fondo magenta con un canal alfa suave y elimina el halo (despill).
2. Separa las 4 figuras de cada tira por componentes conexas (no por columnas
   fijas), así que da igual que no estén perfectamente espaciadas.
3. Normaliza la escala de cada tira con un fotograma de referencia (el reposo)
   y apoya los pies de todas las figuras en la misma línea base.
4. Las coloca en un atlas de 4x4 celdas y lo guarda en WebP con transparencia.

Uso (desde la raíz del repo):
    python tools/sprites/build_sheets.py            # todos los personajes
    python tools/sprites/build_sheets.py skeleton   # solo uno

Las tiras originales se leen de art/raw/ (no se versionan) y el resultado va a
packages/client/public/sprites/<nombre>.webp. La disposición de filas/columnas
que espera el cliente está en packages/client/src/render/spriteSheets.ts.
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
    """Devuelve RGBA float [0,1] con el magenta convertido en transparencia.

    glow_tint: color de los resplandores cálidos del personaje (p. ej. dorado).
    Un brillo cálido semitransparente sobre magenta sale rosa y no se distingue
    de un rosa real; con esta opción, los píxeles de borde contaminados de
    magenta y con R claramente por encima de B se recolorean con ese tono,
    conservando su brillo. Los bordes neutros (R≈B: armadura, tela blanca) no
    se tocan.
    despill_edges_only: solo quita el tinte magenta en los píxeles
    semitransparentes del borde. Para figuras moradas o rosas, que el despill
    completo volvería grises.
    """
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    # Cuánto "magenta" hay: R y B por encima de G. En el fondo ~255, en la figura <= 0.
    magentaness = np.minimum(r, b) - g
    alpha = 1.0 - smoothstep(40.0, 130.0, magentaness)
    # Despill: retira el exceso de R/B sobre G que deja el fondo en los bordes.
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
    """Separa la tira en FRAMES_PER_ROW máscaras, ordenadas de izquierda a derecha."""
    solid = alpha > 0.5
    labels, n = ndimage.label(solid, structure=np.ones((3, 3)))
    if n == 0:
        raise ValueError("tira vacía")
    idx = np.arange(1, n + 1)
    areas = ndimage.sum(solid, labels, idx)
    centers = np.array([c[1] for c in ndimage.center_of_mass(solid, labels, idx)])
    keep = areas >= 40  # motas de ruido JPEG fuera
    idx, areas, centers = idx[keep], areas[keep], centers[keep]

    # k-means 1D (ponderado por área) sobre la x de cada componente, empezando
    # en el centro de cada columna teórica.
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
            raise ValueError(f"no se encontró la figura {j + 1}")
        # Incluye el borde suave (alfa < 0.5) que rodea a la figura.
        masks.append(ndimage.binary_dilation(comp, iterations=4))
    return masks


def measure(mask: np.ndarray) -> dict:
    ys, xs = np.nonzero(mask)
    top, bottom = ys.min(), ys.max()
    h = bottom - top + 1
    # Centro del cuerpo: mediana de x en la banda del torso (ignora armas y zancadas).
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
        print(f"{name} fila {row} ({strip['src']}): escala {scale:.3f}, alturas {[m['h'] for m in metrics]}")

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
                print(f"  ! fotograma {col}: se sale de la celda {max(over)} px")
            cell = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
            cell.alpha_composite(img, (max(0, x), max(0, y)), (max(0, -x), max(0, -y)))
            atlas.alpha_composite(cell, (col * cw, row * ch))

    OUT.mkdir(parents=True, exist_ok=True)
    out = OUT / f"{name}.webp"
    atlas.save(out, "WEBP", quality=88, method=6, exact=False)
    print(f"-> {out.relative_to(ROOT)} ({out.stat().st_size // 1024} KB)")

    # Vista previa sobre piedra oscura para revisar a ojo.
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
