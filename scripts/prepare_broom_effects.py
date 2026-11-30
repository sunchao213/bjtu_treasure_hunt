"""Normalize the supplied broom sweep sheet, preserving alpha and a fixed anchor.

Usage: python scripts/prepare_broom_effects.py [--source-dir <downloads>]
Requires Pillow. Originals are byte-exact; no black colour key is used.
"""
from argparse import ArgumentParser
from pathlib import Path
import shutil
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "assets-source/item-effects/broom-sweep-source.png"
TARGET = ROOT / "public/assets/effects/broom-sweep.png"


def normalize(source):
    image = Image.open(source)
    if image.mode != "RGBA" or image.size != (1536, 1024):
        raise ValueError("Expected the supplied 1536x1024 RGBA sheet")
    atlas = Image.new("RGBA", (1024, 512))
    # Remove nearly invisible halo/noise, retaining existing soft alpha.
    curve = [round(a * max(0, min(1, (a - 4) / 20))) for a in range(256)]
    for frame in range(7):
        x, y = frame % 4 * 384, frame // 4 * 512
        cell = image.crop((x, y, x + 384, y + 512))
        cell.putalpha(cell.getchannel("A").point(curve))
        # Same crop/scale every frame, never individual bbox centering.
        cell = cell.crop((0, 128, 384, 512)).resize((256, 256), Image.Resampling.NEAREST)
        atlas.paste(cell, (frame % 4 * 256, frame // 4 * 256))
    # Eighth source cell has no visible sweep; make the ending truly empty.
    clear = atlas.getchannel("A").point(lambda a: 255 if a == 0 else 0)
    atlas.paste((0, 0, 0, 0), (0, 0, 1024, 512), clear)
    return atlas


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--source-dir", type=Path)
    args = parser.parse_args()
    SOURCE.parent.mkdir(parents=True, exist_ok=True)
    TARGET.parent.mkdir(parents=True, exist_ok=True)
    if args.source_dir:
        shutil.copyfile(args.source_dir / "像素横扫弧光特效序列.png", SOURCE)
    atlas = normalize(SOURCE)
    atlas.save(TARGET, optimize=True)
    print(TARGET.name, atlas.size, atlas.getchannel("A").getextrema())


if __name__ == "__main__":
    main()
