"""Prepare the clean lobby backdrop and front-facing lobby sprites for each skin."""

from pathlib import Path

from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "public/assets/ui/lobby-v19-background.png"
OUTPUT = ROOT / "public/assets/ui/lobby-v19-background-no-player.png"
SKIN_DIRECTORY = ROOT / "public/assets/characters/skins"
SKIN_IDS = (
    "red-trailblazer",
    "lavender-mage",
    "navy-adventurer",
    "silver-researcher",
    "lab-scientist",
    "orange-rescuer",
)
LOBBY_IDLE_FRAME = {"red-trailblazer": 2}

# The current lobby artwork bakes the default avatar into the doorway. Replace that
# figure-sized region with the doorway's near-black interior before layering a skin.
# Keep the mask just outside the old avatar contour so no blue outfit pixels remain.
PLAYER_MASK = (
    (624, 166), (658, 166), (681, 178), (697, 203), (705, 239),
    (704, 263), (714, 282), (710, 303), (698, 321), (692, 332),
    (697, 356), (707, 381), (706, 402), (693, 416), (682, 423),
    (677, 444), (671, 458), (682, 479), (678, 500), (601, 500),
    (596, 481), (605, 457), (599, 439), (585, 423), (572, 416),
    (567, 402), (575, 382), (582, 355), (579, 335), (563, 314),
    (557, 293), (565, 273), (566, 247), (564, 226), (572, 203),
    (589, 182), (607, 170),
)
DOORWAY_COLOR = (18, 13, 15, 255)


def main() -> None:
    background = Image.open(SOURCE).convert("RGBA")
    mask = Image.new("L", background.size, 0)
    ImageDraw.Draw(mask).polygon(PLAYER_MASK, fill=255)
    doorway = Image.new("RGBA", background.size, DOORWAY_COLOR)
    background.alpha_composite(Image.composite(doorway, background, mask))
    background.save(OUTPUT, optimize=True)

    for skin_id in SKIN_IDS:
        idle = Image.open(SKIN_DIRECTORY / f"{skin_id}-idle.png").convert("RGBA")
        frame_index = LOBBY_IDLE_FRAME.get(skin_id, 0)
        front = idle.crop((frame_index * 128, 0, (frame_index + 1) * 128, 160))
        bounds = front.getchannel("A").getbbox()
        if bounds is None:
            raise ValueError(f"{skin_id}: front idle frame is empty")
        character = front.crop(bounds)
        height = 148
        width = round(character.width * height / character.height)
        if width > 124:
            height = round(height * 124 / width)
            width = 124
        character = character.resize((width, height), Image.Resampling.NEAREST)
        frame = Image.new("RGBA", (128, 160))
        frame.alpha_composite(character, ((128 - width) // 2, 156 - height))
        frame.save(SKIN_DIRECTORY / f"{skin_id}-lobby.png", optimize=True)


if __name__ == "__main__":
    main()
