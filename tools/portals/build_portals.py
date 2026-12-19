"""Destination views of the exit portals.

Reads art/raw/portal_<biome>.jpg (square illustrations generated with Gemini,
see docs/50-Operations/generating-sprites.md) and writes
packages/client/public/portals/<biome>.webp at 512x512. The circular crop is
done in the client (render/portal.ts).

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
