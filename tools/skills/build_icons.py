"""Iconos de las habilidades.

Lee art/raw/skills_<clase>.jpg (hojas cuadradas de 2x2 generadas con Gemini,
ver docs/50-Operations/generating-sprites.md) y escribe
packages/client/public/skills/<habilidad>.webp a 128x128, el doble del tamaño
del botón para pantallas de alta densidad.

    python -I tools/skills/build_icons.py
"""
from pathlib import Path

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "art" / "raw"
OUT = ROOT / "packages" / "client" / "public" / "skills"
PREVIEW = ROOT / "art" / "preview" / "skills.png"
SIZE = 128
# Se recorta un borde de cada cuarto para no arrastrar la junta con el vecino.
INSET = 0.015

# Orden: arriba izquierda, arriba derecha, abajo izquierda, abajo derecha.
# None: dibujos de las habilidades alternativas, aún sin usar.
SHEETS = {
    "warrior": ["HEAVY_STRIKE", "CHARGE", "THROWN_AXE", "POTION"],
    "mage": ["ARCANE_TOUCH", "BLINK", "ARCANE_BOLT", None],
    "ranger": ["DAGGER", "STEP_BACK", "LONG_SHOT", None],
    "cleric": ["MACE", "BLESSING", "HOLY_LIGHT", None],
}
# El paso atrás se voltea para que se lea como una retirada y no como una carrera.
FLIP = {"STEP_BACK"}


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    icons = []
    for sheet, skills in SHEETS.items():
        img = Image.open(RAW / f"skills_{sheet}.jpg").convert("RGB")
        half = min(img.size) // 2
        inset = round(half * INSET)
        for i, skill in enumerate(skills):
            if skill is None:
                continue
            x, y = (i % 2) * half, (i // 2) * half
            icon = img.crop((x + inset, y + inset, x + half - inset, y + half - inset))
            icon = icon.resize((SIZE, SIZE), Image.LANCZOS)
            if skill in FLIP:
                icon = ImageOps.mirror(icon)
            dst = OUT / f"{skill.lower()}.webp"
            icon.save(dst, "WEBP", quality=85, method=6)
            print(f"{dst.relative_to(ROOT)}: {dst.stat().st_size / 1024:.1f} KB")
            icons.append(icon)
    preview = Image.new("RGB", (SIZE * len(icons), SIZE + 64))
    for i, icon in enumerate(icons):
        preview.paste(icon, (i * SIZE, 0))
        preview.paste(icon.resize((64, 64), Image.LANCZOS), (i * SIZE + 32, SIZE))
    PREVIEW.parent.mkdir(parents=True, exist_ok=True)
    preview.save(PREVIEW)


if __name__ == "__main__":
    main()
