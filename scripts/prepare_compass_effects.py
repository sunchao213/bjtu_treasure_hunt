"""Prepare the two user-authorized starlight compass RGBA sheets.

Usage: python scripts/prepare_compass_effects.py
Requires Pillow. Source files remain byte-for-byte copies of the supplied images.
"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "assets-source/item-effects"
TARGET = ROOT / "public/assets/effects"


def normalize(path, size):
    image = Image.open(path)
    if image.mode != "RGBA" or image.size != size:
        raise ValueError(f"Expected {size} RGBA: {path.name}")
    image = image.copy()
    # Remove near-invisible alpha noise without keying out dark blue artwork.
    curve = [round(a * max(0, min(1, (a - 4) / 20))) for a in range(256)]
    image.putalpha(image.getchannel("A").point(curve))
    clear = image.getchannel("A").point(lambda a: 255 if a == 0 else 0)
    image.paste((0, 0, 0, 0), (0, 0, *size), clear)
    return image


if __name__ == "__main__":
    TARGET.mkdir(parents=True, exist_ok=True)
    normalize(SOURCE / "starlight-compass-source.png", (1024, 1024)).save(
        TARGET / "starlight-compass.png", optimize=True)
    markers = normalize(SOURCE / "starlight-compass-markers-source.png", (512, 256))
    # Keep equal square cells and their original anchors: purple left, gold right.
    markers.crop((0, 0, 256, 256)).save(TARGET / "compass-extraction-direction.png", optimize=True)
    markers.crop((256, 0, 512, 256)).save(TARGET / "compass-quest-direction.png", optimize=True)
