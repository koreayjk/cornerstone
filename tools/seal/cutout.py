"""Cut the AI-generated blank gold foil seal (Higgsfield, GPT Image) out of its white background.
Usage: python3 tools/seal/cutout.py <generated.png> tools/seal/seal-base.png
The background is the white area connected to the image border; its edge is feathered by 1px."""
import sys
from PIL import Image, ImageDraw, ImageFilter

src, out = sys.argv[1], sys.argv[2]
im = Image.open(src).convert('RGB')
w, h = im.size
# mark background: flood-fill near-white pixels from the four corners
probe = im.copy()
for xy in [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]:
    ImageDraw.floodfill(probe, xy, (255, 0, 255), thresh=60)
mask = Image.new('L', (w, h), 255)
px, mp = probe.load(), mask.load()
for y in range(h):
    for x in range(w):
        if px[x, y] == (255, 0, 255):
            mp[x, y] = 0
mask = mask.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(1))
bbox = mask.point(lambda v: 255 if v > 8 else 0).getbbox()
rgba = im.copy(); rgba.putalpha(mask)
rgba = rgba.crop(bbox)
side = max(rgba.size)
sq = Image.new('RGBA', (side, side), (0, 0, 0, 0)); sq.paste(rgba, ((side - rgba.size[0]) // 2, (side - rgba.size[1]) // 2))
sq.resize((720, 720), Image.LANCZOS).save(out, optimize=True)
print('saved', out, sq.size, '->', (720, 720))
