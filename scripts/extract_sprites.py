#!/usr/bin/env python3
"""Slice generated sheets into game sprites with transparency."""

from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SRC = Path("/opt/cursor/artifacts/assets")
OUT = ROOT / "public" / "sprites"
OUT.mkdir(parents=True, exist_ok=True)


def is_bg(r: int, g: int, b: int) -> bool:
    # Chroma green, including JPEG fringe.
    return g > 90 and g > r + 28 and g > b + 28 and (g - max(r, b)) > 24


def chroma(im: Image.Image) -> Image.Image:
    im = im.convert("RGBA")
    px = im.load()
    w, h = im.size
    for y in range(h):
        for x in range(w):
            r, g, b, _ = px[x, y]
            if is_bg(r, g, b):
                px[x, y] = (0, 0, 0, 0)
            elif g > r + 16 and g > b + 16 and g > 80:
                near_clear = False
                for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
                    if 0 <= nx < w and 0 <= ny < h:
                        rr, gg, bb, _ = px[nx, ny]
                        if is_bg(rr, gg, bb):
                            near_clear = True
                            break
                if near_clear:
                    ng = min(g, max(r, b) + 6)
                    px[x, y] = (r, ng, b, 255)
    return im


def blobs(im: Image.Image, min_area: int) -> list[tuple[int, int, int, int]]:
    w, h = im.size
    px = im.load()
    seen = bytearray(w * h)
    boxes: list[tuple[int, int, int, int, int]] = []

    def idx(x: int, y: int) -> int:
        return y * w + x

    for y in range(h):
        for x in range(w):
            if seen[idx(x, y)] or px[x, y][3] < 40:
                continue
            stack = [(x, y)]
            seen[idx(x, y)] = 1
            minx = maxx = x
            miny = maxy = y
            area = 0
            while stack:
                cx, cy = stack.pop()
                area += 1
                if cx < minx:
                    minx = cx
                if cx > maxx:
                    maxx = cx
                if cy < miny:
                    miny = cy
                if cy > maxy:
                    maxy = cy
                for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
                    if 0 <= nx < w and 0 <= ny < h and not seen[idx(nx, ny)] and px[nx, ny][3] >= 40:
                        seen[idx(nx, ny)] = 1
                        stack.append((nx, ny))
            if area >= min_area:
                boxes.append((minx, miny, maxx + 1, maxy + 1, area))

    boxes.sort(key=lambda b: (b[1] // 280, b[0]))
    return [(b[0], b[1], b[2], b[3]) for b in boxes]


def save_crop(im: Image.Image, box: tuple[int, int, int, int], name: str, max_side: int) -> None:
    pad = 3
    l = max(0, box[0] - pad)
    t = max(0, box[1] - pad)
    r = min(im.width, box[2] + pad)
    b = min(im.height, box[3] + pad)
    crop = im.crop((l, t, r, b))
    scale = max_side / max(crop.size)
    if scale < 1:
        crop = crop.resize(
            (max(1, int(crop.width * scale)), max(1, int(crop.height * scale))),
            Image.Resampling.LANCZOS,
        )
    crop.save(OUT / name, "PNG")
    print(name, crop.size)


def extract(path: Path, names: list[str], max_side: int, min_area: int) -> None:
    sheet = chroma(Image.open(path))
    found = blobs(sheet, min_area)
    print(path.name, "blobs", len(found), "expected", len(names))
    if len(found) < len(names):
        raise SystemExit(f"not enough sprites in {path.name}: {len(found)}")
    # Keep the largest N, then restore reading order.
    ranked = sorted(found, key=lambda b: (b[2] - b[0]) * (b[3] - b[1]), reverse=True)[: len(names)]
    ranked.sort(key=lambda b: (b[1] // 280, b[0]))
    for box, name in zip(ranked, names):
        save_crop(sheet, box, name, max_side)


def slice_terrain() -> None:
    sheet = Image.open(SRC / "terrain-tileset.jpg").convert("RGB")
    names = [
        "grass", "grass_flowers", "grass_pebbles", "forest",
        "dirt", "road", "moss", "cracked",
        "cobble", "stone", "water_shallow", "water",
        "cliff", "snow", "bridge", "mud",
    ]
    cell = sheet.width // 4
    inset = 8
    for i, name in enumerate(names):
        c, r = i % 4, i // 4
        tile = sheet.crop((
            c * cell + inset,
            r * cell + inset,
            (c + 1) * cell - inset,
            (r + 1) * cell - inset,
        )).resize((64, 64), Image.Resampling.LANCZOS)
        tile.save(OUT / f"tile_{name}.png", "PNG")


def main() -> None:
    slice_terrain()
    extract(
        SRC / "doodads-sheet.jpg",
        [
            "tree_oak.png", "tree_pine.png", "tree_autumn.png", "tree_dead.png",
            "bush.png", "rocks.png", "rock_moss.png", "fence.png",
            "torch.png", "mine.png", "crate.png", "barrel.png",
        ],
        110,
        800,
    )
    extract(
        SRC / "buildings-sheet.jpg",
        [
            "hall_human.png", "hall_orc.png", "hall_undead.png",
            "shrine_elf.png", "vault.png", "shop.png",
        ],
        180,
        2000,
    )
    extract(
        SRC / "units-sheet.jpg",
        [
            "unit_footman.png", "unit_rifle.png", "unit_grunt.png", "unit_ghoul.png",
            "unit_archer.png", "unit_knight.png", "unit_tauren.png", "unit_dryad.png",
        ],
        84,
        600,
    )
    extract(
        SRC / "heroes-sheet.jpg",
        ["hero_ember.png", "hero_shade.png", "hero_warden.png", "hero_bulwark.png"],
        100,
        800,
    )


if __name__ == "__main__":
    main()
