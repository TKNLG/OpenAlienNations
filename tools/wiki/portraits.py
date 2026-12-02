#!/usr/bin/env python3
"""Nation portraits (wiki/art/portrait-*.webp) and town pictures (town-*.webp) for the wiki.

  portraits.py --towns <folder with t-amazons.png, t-pimmons.png, t-sajiki.png>

Portraits: head and shoulders of the nation's figure in front of its own alcove, both from the race
choice screen (HD pack). Town pictures: screenshots of the remake running with the game's art.
All show the original game's art: like hd/ they are NOT covered by the GPL (NOTICE).
"""
import argparse, os
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
OUT = os.path.join(ROOT, 'wiki', 'art')
SIZE = 456  # the panel's window is 228 px wide: 2x
# figure, crop box (head and shoulders), alcove crop on RASSENWAHL (left, top, size), light behind
NATIONS = {
    'amazons': ('AZ.f0.1048516.webp', (-30, -40, 420), (1200, 500, 860), (120, 150, 60)),
    'pimmons': ('PI.f0.1829444.webp', (110, -60, 640), (275, 520, 840), (80, 110, 190)),
    'sajiki': ('SA_B.f0.2681016.webp', (70, 0, 640), (2085, 500, 840), (150, 130, 40)),
}


def portraits(towns):
    scene = Image.open(os.path.join(ROOT, 'hd/ui/mainmenu.gd/RASSENWAHL.f0.1034612.webp')).convert('RGB')
    for key, (fig, (fx, fy, fs), (bx, by, bs), light) in NATIONS.items():
        town = Image.open(os.path.join(towns, f't-{key}.png')).convert('RGB')
        town.crop((60, 90, 1490, 790)).resize((1144, 560), Image.LANCZOS).save(os.path.join(OUT, f'town-{key}.webp'), quality=86)
        bg = scene.crop((bx, by, bx + bs, by + bs)).resize((SIZE, SIZE), Image.LANCZOS)
        bg = ImageEnhance.Brightness(bg).enhance(1.7)
        # the alcoves are nearly black: a soft light behind the figure
        glow = Image.new('L', (SIZE, SIZE), 0)
        ImageDraw.Draw(glow).ellipse((40, 30, SIZE - 40, SIZE + 60), fill=105)
        bg = Image.composite(Image.new('RGB', bg.size, light), bg, glow.filter(ImageFilter.GaussianBlur(70))).convert('RGBA')
        f = Image.open(os.path.join(ROOT, 'hd/ui/mainmenu.gd', fig)).convert('RGBA')
        c = Image.new('RGBA', (fs, fs))
        c.paste(f, (-fx, -fy))
        bg.alpha_composite(c.convert('RGBa').resize((SIZE, SIZE), Image.LANCZOS).convert('RGBA'))
        bg.convert('RGB').save(os.path.join(OUT, f'portrait-{key}.webp'), quality=92)


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--towns', required=True)
    a = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    portraits(a.towns)
