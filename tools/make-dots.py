# Draws the day-indicator dots (assets/common.w480-r/dot-on.png, dot-off.png) used by the
# PAGE_INDICATOR widget in page/index.js. 10x10 px, anti-aliased by drawing 8x larger.
# Usage: python3 tools/make-dots.py
from PIL import Image, ImageDraw

SIZE, SCALE = 10, 8
for name, rgb in (("dot-on", (0x3F, 0xC1, 0xE8)), ("dot-off", (0x33, 0x42, 0x4A))):
    big = Image.new("RGBA", (SIZE * SCALE, SIZE * SCALE), (0, 0, 0, 0))
    ImageDraw.Draw(big).ellipse((SCALE, SCALE, (SIZE - 1) * SCALE, (SIZE - 1) * SCALE), fill=rgb + (255,))
    big.resize((SIZE, SIZE), Image.LANCZOS).save(f"assets/common.w480-r/{name}.png")
    print(f"assets/common.w480-r/{name}.png")
