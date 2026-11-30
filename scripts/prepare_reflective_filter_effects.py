"""Prepare the user-authorized reflective-filter RGBA sequence.

Usage: python scripts/prepare_reflective_filter_effects.py
Requires Pillow. Preserve the original bytes and all sixteen 256px frame anchors.
"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "assets-source/item-effects/reflective-filter-source.png"
TARGET = ROOT / "public/assets/effects/reflective-filter-use.png"


def normalize(source):
    image = Image.open(source)
    if image.mode != "RGBA" or image.size != (1024, 1024):
        raise ValueError("Expected the supplied 1024x1024 RGBA sheet")
    image = image.copy()
    # Preserve the deliberately faint final cell (alpha peaks at 11).
    image.putalpha(image.getchannel("A").point(lambda a: 0 if a <= 2 else a))
    clear = image.getchannel("A").point(lambda a: 255 if a == 0 else 0)
    image.paste((0, 0, 0, 0), (0, 0, 1024, 1024), clear)
    return image


if __name__ == "__main__":
    TARGET.parent.mkdir(parents=True, exist_ok=True)
    normalize(SOURCE).save(TARGET, optimize=True)
    print(TARGET.name, TARGET.stat().st_size)
