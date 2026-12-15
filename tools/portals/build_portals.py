"""Vistas de destino de los portales de salida.

Lee art/raw/portal_<bioma>.jpg (ilustraciones cuadradas generadas con Gemini,
ver docs/50-Operations/generating-sprites.md) y escribe
packages/client/public/portals/<bioma>.webp a 512x512. El recorte circular se
hace en el cliente (render/portal.ts).

    python -I tools/portals/build_portals.py
"""
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "art" / "raw"
OUT = ROOT / "packages" / "client" / "public" / "portals"
BIOMES = ["forest", "mountain", "snow", "volcanic", "coast"]
SIZE = 512


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for biome in BIOMES:
        src = RAW / f"portal_{biome}.jpg"
        img = Image.open(src).convert("RGB")
        side = min(img.size)
        left = (img.width - side) // 2
        top = (img.height - side) // 2
        img = img.crop((left, top, left + side, top + side)).resize((SIZE, SIZE), Image.LANCZOS)
        dst = OUT / f"{biome}.webp"
        img.save(dst, "WEBP", quality=85, method=6)
        print(f"{dst.relative_to(ROOT)}: {dst.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
