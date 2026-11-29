"""Prepare the user-authorized 4x4 electric-bike helmet shield sheet.

Usage: python scripts/prepare_helmet_effects.py
Requires Pillow. The original is retained byte-for-byte with all 16 frame anchors.
"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "assets-source/item-effects/electric-bike-helmet-source.png"
TARGET = ROOT / "public/assets/effects/shield-electric-bike-helmet.png"


def normalize(source):
    image = Image.open(source)
    if image.mode != "RGBA" or image.size != (1024, 1024):
        raise ValueError("Expected the supplied 1024x1024 RGBA sheet")
    image = image.copy()
    # Preserve the deliberately faint ending (last frame alpha peaks at 30).
    image.putalpha(image.getchannel("A").point(lambda a: 0 if a <= 2 else a))
    clear = image.getchannel("A").point(lambda a: 255 if a == 0 else 0)
    image.paste((0, 0, 0, 0), (0, 0, 1024, 1024), clear)
    return image


if __name__ == "__main__":
    TARGET.parent.mkdir(parents=True, exist_ok=True)
    normalize(SOURCE).save(TARGET, optimize=True)
    print(TARGET.name, TARGET.stat().st_size)
