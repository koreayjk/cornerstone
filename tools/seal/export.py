"""Export the rendered seal (tools/seal/seal-full.png, 720px) for the portal: img/seal-cert.png (360px,
embedded in the PDF letters) and img/seal-cert.webp (360px, the on-screen letter)."""
import os
from PIL import Image
here = os.path.dirname(os.path.abspath(__file__)); root = os.path.join(here, '..', '..')
im = Image.open(os.path.join(here, 'seal-full.png')).convert('RGBA').resize((360, 360), Image.LANCZOS)
im.save(os.path.join(root, 'img/seal-cert.png'), optimize=True)
im.save(os.path.join(root, 'img/seal-cert.webp'), quality=86, method=6)
for f in ('seal-cert.png', 'seal-cert.webp'): print(f, os.path.getsize(os.path.join(root, 'img', f)))
