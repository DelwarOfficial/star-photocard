"""Make print-sized JPEG copies of the captured PNGs for the brochure PDF.

Run from the repo root: python docs/brochure/scripts/prepare_images.py
The PNG originals in assets/cards and assets/screens stay untouched.
"""
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent / "assets"
OUT = ROOT / "pdf"
OUT.mkdir(exist_ok=True)

# Longest side in pixels. Roughly 300 dpi at the size each image is placed on the page.
SIZES = {"cards": 900, "screens": 2000}

for folder, longest in SIZES.items():
    for source in sorted((ROOT / folder).glob("*.png")):
        image = Image.open(source).convert("RGB")
        image.thumbnail((longest, longest), Image.LANCZOS)
        target = OUT / f"{folder}-{source.stem}.jpg"
        image.save(target, "JPEG", quality=88, optimize=True, progressive=True)
        print(target.name, image.size)
