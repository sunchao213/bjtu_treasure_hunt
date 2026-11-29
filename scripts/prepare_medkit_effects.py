"""Prepare the authorized 4x4 portable medkit sheet without changing frame anchors.

Usage: python scripts/prepare_medkit_effects.py
Requires Pillow. The original RGBA source is retained byte-for-byte.
"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "assets-source/item-effects/portable-medkit-source.png"
TARGET = ROOT / "public/assets/effects/healing-portable-medkit.png"


def normalize(source):
    image = Image.open(source)
    if image.mode != "RGBA" or image.size != (1024, 1024):
        raise ValueError("Expected the supplied 1024x1024 RGBA sheet")
    image = image.copy()
    # Remove near-invisible noise, preserving dark outlines and all ending particles.
    curve = [round(a * max(0, min(1, (a - 4) / 20))) for a in range(256)]
    image.putalpha(image.getchannel("A").point(curve))
    clear = image.getchannel("A").point(lambda a: 255 if a == 0 else 0)
    image.paste((0, 0, 0, 0), (0, 0, 1024, 1024), clear)
    return image


if __name__ == "__main__":
    TARGET.parent.mkdir(parents=True, exist_ok=True)
    normalize(SOURCE).save(TARGET, optimize=True)
    print(TARGET.name, TARGET.stat().st_size)
