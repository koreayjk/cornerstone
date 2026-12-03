"""Section photos and gallery additions from the school's 2026-27 Google Drive photos.
Usage: python3 drive2026.py <converted-jpg-dir> <pick.json> <gallery.json> <repo>
pick.json: {slug: file}; gallery.json: [file, ...] (files in the converted dir: HEIC already
converted to JPEG, auto-rotated, metadata stripped). Uses the same grade and crops as realimg.py."""
import json, os, sys
from PIL import Image, ImageOps
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from grade import grade
src, pick, gal, repo = sys.argv[1:5]
RATIO = {'hero': 1344 / 752, 'pic': 4 / 3, 'wide': 16 / 10, 'tall': 4 / 5}
WIDTHS = {'hero': (800, 1344), 'pic': (800, 1200), 'wide': (800, 1200), 'tall': (800, 1200)}
ZOOM = {'hero': .96, 'pic': .92, 'wide': .94, 'tall': .96}
def kind(slug):
    if slug.startswith('hero-'): return 'hero'
    if slug == 'chapel': return 'tall'
    if slug in ('pack', 'apply', 'character', 'trips', 'accreditation', 'afternoons', 'uniforms'): return 'wide'
    return 'pic'
def crop(im, r, fy):
    w, h = im.size
    if w / h > r:
        nw = round(h * r); x = (w - nw) // 2; return im.crop((x, 0, x + nw, h))
    nh = round(w / r); y = max(0, min(h - nh, round(h * fy - nh / 2))); return im.crop((0, y, w, y + nh))
out = os.path.join(repo, 'img/real')
for slug, f in json.load(open(pick)).items():
    k = kind(slug); r = RATIO[k]
    im = Image.open(os.path.join(src, f)).convert('RGB')
    portrait = im.height > im.width
    im = crop(im, r, .38 if portrait else .5)          # portraits: keep faces, which sit in the upper part
    z = ZOOM[k]; cw, ch = round(im.width * z), round(im.height * z)
    im = im.crop(((im.width - cw) // 2, (im.height - ch) // 2 if not portrait else 0, (im.width - cw) // 2 + cw, ((im.height - ch) // 2 if not portrait else 0) + ch))
    if im.width > 1600: im = im.resize((1600, round(1600 / r)), Image.LANCZOS)
    im = grade(im)
    for tw in WIDTHS[k]:
        v = im.resize((min(tw, im.width), round(min(tw, im.width) / r)), Image.LANCZOS)
        v.save(f'{out}/{slug}-{tw}.avif', quality=55); v.save(f'{out}/{slug}-{tw}.webp', quality=78, method=6)
    print(slug, k, im.size)
gdir = os.path.join(repo, 'img/gallery'); manifest = []
for n, f in enumerate(json.load(open(gal)), start=70):
    im = Image.open(os.path.join(src, f)).convert('RGB'); im.thumbnail((1000, 1000), Image.LANCZOS)
    im = grade(im, vignette=0.25)
    im.save(f'{gdir}/{n:02d}.avif', quality=55); im.save(f'{gdir}/{n:02d}.webp', quality=76, method=6)
    manifest.append({'n': f'{n:02d}', 'w': im.width, 'h': im.height})
json.dump(manifest, open(os.path.join(os.path.dirname(pick), 'gal2026_out.json'), 'w'))
print('gallery', len(manifest))
