"""Renders icons/source.png (1024 px app icon). Regenerate the set with:
    python icons/make_icon.py && cargo tauri icon icons/source.png -o icons
"""
from PIL import Image, ImageDraw

SIZE, SS = 1024, 4
TILE, ORANGE, INK = (20, 20, 23, 255), (255, 138, 31, 255), (20, 20, 23, 255)

def s(v):
    return int(v * SS)

img = Image.new("RGBA", (s(SIZE), s(SIZE)), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
d.rounded_rectangle([s(64), s(64), s(960), s(960)], radius=s(200), fill=TILE)
# Mouse body: a capsule, with wheel slot and button split cut out in the tile colour.
bw, bh, cx, cy = 300, 470, 512, 512
d.rounded_rectangle([s(cx - bw / 2), s(cy - bh / 2), s(cx + bw / 2), s(cy + bh / 2)], radius=s(bw / 2), fill=ORANGE)
d.rounded_rectangle([s(cx - 22), s(cy - 170), s(cx + 22), s(cy - 70)], radius=s(22), fill=INK)
d.rectangle([s(cx - 9), s(cy - bh / 2 + 6), s(cx + 9), s(cy - 170)], fill=INK)
d.rectangle([s(cx - 9), s(cy - 70), s(cx + 9), s(cy - 10)], fill=INK)
img.resize((SIZE, SIZE), Image.LANCZOS).save("icons/source.png")
