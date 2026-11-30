from __future__ import annotations

import json
import random
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter


ROOT = Path(__file__).resolve().parents[1]
SOURCE_DIR = ROOT.parent / "UI素材" / "任务"
OUTPUT_DIR = ROOT / "public" / "assets" / "ui" / "campus-quest"
OUTPUT_DIR.mkdir(parents=True, exist_ok=True)


def find_source(marker: str) -> Path:
    matches = [path for path in SOURCE_DIR.glob("*.png") if marker in path.name]
    if not matches:
        raise FileNotFoundError(f"Cannot find source image containing {marker!r}")
    return matches[0]


active_path = find_source("进行中")
archive_path = find_source("已归档")
active = Image.open(active_path).convert("RGB")
archive = Image.open(archive_path).convert("RGB")
width, height = active.size
if active.size != (1672, 941):
    raise ValueError(f"Unexpected quest reference size: {active.size}")


def paper_texture(size: tuple[int, int], seed: int) -> Image.Image:
    rng = np.random.default_rng(seed)
    w, h = size
    small = np.zeros((max(2, h // 10), max(2, w // 10), 3), dtype=np.uint8)
    base = np.array([239, 220, 184], dtype=np.int16)
    variation = rng.normal(0, 2.2, (small.shape[0], small.shape[1], 1))
    small[:] = np.clip(base + variation, 0, 255).astype(np.uint8)
    texture = Image.fromarray(small, "RGB").resize(size, Image.Resampling.BICUBIC)
    pixels = np.asarray(texture).astype(np.int16)
    grain = rng.normal(0, 1.4, (h, w, 1))
    yy = np.linspace(0, 1, h, dtype=np.float32)[:, None, None]
    warm = np.concatenate((5 - yy * 8, 2 - yy * 5, -3 - yy * 6), axis=2)
    pixels = np.clip(pixels + grain + warm, 0, 255).astype(np.uint8)
    texture = Image.fromarray(pixels, "RGB")
    draw = ImageDraw.Draw(texture, "RGBA")
    for _ in range(max(12, w * h // 15000)):
        x, y = rng.integers(0, w), rng.integers(0, h)
        radius = int(rng.integers(1, 3))
        draw.ellipse((x, y, x + radius, y + radius), fill=(115, 82, 45, 9))
    return texture.filter(ImageFilter.GaussianBlur(0.28))


# Preserve the pixel-art board, spine, cover and corners. Replace baked text and
# cards with reusable parchment so all UI content can be rendered from data.
shell = active.convert("RGBA")
for rect, seed in [
    ((270, 17, 783, 914), 2101),
    ((810, 18, 1537, 914), 2102),
]:
    x0, y0, x1, y1 = rect
    texture = paper_texture((x1 - x0, y1 - y0), seed).convert("RGBA")
    # Softly retain the source's page-edge shading and the center binding shadow.
    mask = Image.new("L", texture.size, 255)
    draw = ImageDraw.Draw(mask)
    draw.rectangle((0, 0, texture.width - 1, texture.height - 1), outline=210, width=12)
    mask = mask.filter(ImageFilter.GaussianBlur(9))
    shell.alpha_composite(Image.composite(texture, shell.crop(rect), mask), (x0, y0))

# Remove the dark room outside the book; the running game supplies its own dimmed
# background. Retain the carved pixel frame and transparent corners.
pixels = np.asarray(shell).copy()
rgb = pixels[:, :, :3].astype(np.int16)
luma = rgb.max(axis=2)
near_black = (luma < 31) & (rgb.max(axis=2) - rgb.min(axis=2) < 18)
alpha = pixels[:, :, 3]
alpha[near_black] = 0
# The source's left and right UI background is not part of the book asset.
alpha[:, :235] = 0
alpha[:, 1572:] = 0
# Retain dark brown frame pixels when they touch the warm book silhouette.
pixels[:, :, 3] = alpha
shell = Image.fromarray(pixels, "RGBA")

# Keep source-canvas coordinates so the shell and separate tabs compose at 16:9
# without stretching the book proportions.
shell.save(OUTPUT_DIR / "book-shell.png", optimize=True)


def polygon_sprite(source: Image.Image, bounds: tuple[int, int, int, int], points: list[tuple[int, int]], name: str) -> None:
    x0, y0, x1, y1 = bounds
    crop = source.crop(bounds).convert("RGBA")
    mask = Image.new("L", crop.size, 0)
    ImageDraw.Draw(mask).polygon([(x - x0, y - y0) for x, y in points], fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(0.55))
    crop.putalpha(mask)
    crop.save(OUTPUT_DIR / name, optimize=True)


polygon_sprite(
    active,
    (27, 69, 279, 163),
    [(48, 77), (242, 77), (267, 89), (267, 143), (247, 156), (45, 156), (31, 145)],
    "tab-mainline.png",
)
polygon_sprite(
    active,
    (25, 158, 281, 252),
    [(43, 166), (248, 166), (270, 180), (270, 231), (249, 246), (43, 246), (30, 235)],
    "tab-campus-selected.png",
)

# Crop NPC portraits from the authored page instead of regenerating them.
portrait_rows = {
    "lin-zhixia": (340, 145, 432, 238),
    "zhou-yuan": (337, 252, 433, 349),
    "shen-wenqing": (337, 355, 433, 452),
    "chen-shifu": (337, 456, 433, 554),
    "gu-yanchuan": (337, 557, 433, 655),
    "tang-kexin": (337, 659, 433, 756),
    "s-0": (337, 757, 433, 855),
}
for npc_id, bounds in portrait_rows.items():
    active.crop(bounds).save(OUTPUT_DIR / f"npc-{npc_id}.png", optimize=True)

# Reusable painted submit button and angled campus postcard; their labels/art are
# fixed product elements, while every task name, count, reward and status stays dynamic.
polygon_sprite(
    active,
    (1207, 796, 1490, 893),
    [(1223, 806), (1468, 806), (1482, 817), (1480, 877), (1464, 886), (1220, 884), (1211, 873)],
    "button-submit.png",
)
polygon_sprite(
    active,
    (1271, 22, 1509, 199),
    [(1308, 32), (1488, 69), (1499, 86), (1474, 178), (1459, 187), (1287, 149), (1279, 136)],
    "postcard-campus.png",
)

# State labels are reusable labels with their baked example counts excluded.
active_status = active.crop((840, 122, 967, 171))
archive_status = active.crop((1035, 122, 1186, 171))
active_status.save(OUTPUT_DIR / "status-active.png", optimize=True)
archive_status.save(OUTPUT_DIR / "status-archive.png", optimize=True)

# Completion stamp from the archived reference.
polygon_sprite(
    archive,
    (1371, 244, 1517, 321),
    [(1390, 263), (1493, 248), (1509, 259), (1507, 295), (1495, 307), (1394, 316), (1380, 304)],
    "stamp-complete.png",
)

# Sprite atlas helps future edits find the extracted pieces and source locations.
tiles = [
    ("Book shell", Image.open(OUTPUT_DIR / "book-shell.png").convert("RGBA")),
    ("Mainline tab", Image.open(OUTPUT_DIR / "tab-mainline.png").convert("RGBA")),
    ("Campus tab", Image.open(OUTPUT_DIR / "tab-campus-selected.png").convert("RGBA")),
    ("Submit", Image.open(OUTPUT_DIR / "button-submit.png").convert("RGBA")),
    ("Lin Zhixia", Image.open(OUTPUT_DIR / "npc-lin-zhixia.png").convert("RGBA")),
    ("Zhou Yuan", Image.open(OUTPUT_DIR / "npc-zhou-yuan.png").convert("RGBA")),
    ("Shen Wenqing", Image.open(OUTPUT_DIR / "npc-shen-wenqing.png").convert("RGBA")),
    ("Chen Shifu", Image.open(OUTPUT_DIR / "npc-chen-shifu.png").convert("RGBA")),
    ("Gu Yanchuan", Image.open(OUTPUT_DIR / "npc-gu-yanchuan.png").convert("RGBA")),
    ("Tang Kexin", Image.open(OUTPUT_DIR / "npc-tang-kexin.png").convert("RGBA")),
    ("S-0", Image.open(OUTPUT_DIR / "npc-s-0.png").convert("RGBA")),
    ("Postcard", Image.open(OUTPUT_DIR / "postcard-campus.png").convert("RGBA")),
]
atlas = Image.new("RGBA", (1120, 800), (50, 35, 24, 255))
draw = ImageDraw.Draw(atlas)
slots = [
    (20, 38, 610, 320),
    (650, 38, 350, 112),
    (650, 174, 350, 112),
    (650, 310, 320, 112),
    (22, 394, 150, 150),
    (184, 394, 150, 150),
    (346, 394, 150, 150),
    (508, 394, 150, 150),
    (670, 394, 150, 150),
    (832, 394, 150, 150),
    (994, 394, 105, 150),
    (20, 582, 270, 190),
]
for (label, sprite), (x, y, box_w, box_h) in zip(tiles, slots):
    draw.text((x, y - 20), label, fill=(247, 226, 194, 255))
    sprite.thumbnail((box_w, box_h), Image.Resampling.NEAREST)
    atlas.alpha_composite(sprite, (x, y))
atlas.save(OUTPUT_DIR / "sprite-atlas.png", optimize=True)

metadata = {
    "source": str(active_path.relative_to(ROOT.parent)),
    "canvas": [width, height],
    "coordinateSystem": "source PNG pixels, origin at top-left",
    "assets": {
        "book-shell.png": {"crop": [0, 0, width, height], "note": "Page content cleared; book binding and pixel frame retained on the original 16:9 canvas."},
        "tab-mainline.png": {"crop": [27, 69, 279, 163], "polygon": "Mainline page tab, label baked in."},
        "tab-campus-selected.png": {"crop": [25, 158, 281, 252], "polygon": "Selected campus tab, label baked in."},
        "npc-lin-zhixia.png": {"crop": list(portrait_rows["lin-zhixia"])},
        "npc-zhou-yuan.png": {"crop": list(portrait_rows["zhou-yuan"])},
        "npc-shen-wenqing.png": {"crop": list(portrait_rows["shen-wenqing"])},
        "npc-chen-shifu.png": {"crop": list(portrait_rows["chen-shifu"])},
        "npc-gu-yanchuan.png": {"crop": list(portrait_rows["gu-yanchuan"])},
        "npc-tang-kexin.png": {"crop": list(portrait_rows["tang-kexin"])},
        "npc-s-0.png": {"crop": list(portrait_rows["s-0"])},
        "button-submit.png": {"crop": [1207, 796, 1490, 893], "polygon": "Submit label baked in."},
        "postcard-campus.png": {"crop": [1271, 22, 1509, 199], "polygon": "Decorative campus postcard."},
        "status-active.png": {"crop": [840, 122, 967, 171], "note": "State label only; runtime count is separate."},
        "status-archive.png": {"crop": [1035, 122, 1186, 171], "note": "State label only; runtime count is separate."},
        "stamp-complete.png": {"crop": [1371, 244, 1517, 321], "polygon": "Archived completion stamp."},
    },
}
(OUTPUT_DIR / "manifest.json").write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(f"Wrote {len(tiles) + 4} sliced assets to {OUTPUT_DIR}")
