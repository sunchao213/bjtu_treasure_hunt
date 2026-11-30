"""Prepare the authorized 4x4 silent-cloak sheet without changing frame anchors.

Usage: python scripts/prepare_silent_cloak_effects.py
Requires Pillow. The original RGBA source is retained byte-for-byte.
"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "assets-source/item-effects/silent-cloak-source.png"
TARGET = ROOT / "public/assets/effects/silent-cloak.png"


def normalize(source):
    image = Image.open(source)
    if image.mode != "RGBA" or image.size != (1024, 1024):
        raise ValueError("Expected the supplied 1024x1024 RGBA sheet")
    image = image.copy()
    # Suppress near-invisible noise without colour-keying the dark purple artwork.
    curve = [round(a * max(0, min(1, (a - 4) / 20))) for a in range(256)]
    image.putalpha(image.getchannel("A").point(curve))
    # The final cell contains no visible artwork; ensure a truly empty ending.
    image.paste((0, 0, 0, 0), (768, 768, 1024, 1024))
    clear = image.getchannel("A").point(lambda a: 255 if a == 0 else 0)
    image.paste((0, 0, 0, 0), (0, 0, 1024, 1024), clear)
    return image


if __name__ == "__main__":
    TARGET.parent.mkdir(parents=True, exist_ok=True)
    atlas = normalize(SOURCE)
    atlas.save(TARGET, optimize=True)
    print(TARGET.name, atlas.size, TARGET.stat().st_size)
