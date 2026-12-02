#!/usr/bin/env python3
"""Web font for the wiki's headings from the HD atlases of the game's uncial font dv18pt.

Traces the 4x glyphs of hd/ui/fonts/dv18pt.46090.webp (the English / French file, 222 glyphs) into
outlines and writes wiki/theme/nations.woff2. The codes are cp1252; the file
lists them in code page 850 order. The font shows the original game's lettering: like hd/ it is
NOT covered by the GPL (NOTICE).

The glyph widths come from the player's dv18pt.dvf (the atlas has none).
Usage: font.py <Data folder of an English or French install>
Needs numpy, pillow, potracer, fonttools, brotli.
"""
import os, struct, sys
import numpy as np
import potrace
from PIL import Image
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.ttGlyphPen import TTGlyphPen

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
WANT = ('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
        '!"#$%&\'()*+,-./:;<=>?@' 'ÄÖÜäöüßéèêëàâçîïôùûÉÈÊÀÂÇÎÔÙÛ')
EM, SCALE = 1000, 4


def main():
    folder = sys.argv[1]
    name = next(n for n in os.listdir(folder) if n.lower() == 'dv18pt.dvf')
    d = open(os.path.join(folder, name), 'rb').read()
    assert len(d) == 46090, 'not the English / French dv18pt.dvf'
    _, n, h, base = struct.unpack_from('<4sIII', d, 0)
    atlas = np.array(Image.open(os.path.join(ROOT, 'hd/ui/fonts/dv18pt.46090.webp')).convert('RGBA'))[..., 3]
    unit = EM / (h * SCALE)
    glyphs, adv, cmap, x = {}, {}, {}, 0
    order = ['.notdef', 'space']
    for k in range(n):
        code, w, _, _ = struct.unpack_from('<4I', d, 16 + 16 * k)
        cell = atlas[:, x * SCALE:(x + w) * SCALE]
        x += w + 1
        ch = bytes([code & 255]).decode('cp1252', 'replace')
        if ch not in WANT or ord(ch) in cmap:
            continue
        gn = f'uni{ord(ch):04X}'
        tt = TTGlyphPen(None)
        pen = Cu2QuPen(tt, max_err=1.0, reverse_direction=True)
        big = np.kron(cell, np.ones((2, 2), np.uint8)) > 127
        for curve in potrace.Bitmap(~big).trace(turdsize=40, alphamax=1.0, opticurve=True, opttolerance=0.2):
            Q = lambda q: (q.x / 2 * unit, (base * SCALE - q.y / 2) * unit)
            pen.moveTo(Q(curve.start_point))
            for s in curve.segments:
                if s.is_corner:
                    pen.lineTo(Q(s.c)); pen.lineTo(Q(s.end_point))
                else:
                    pen.curveTo(Q(s.c1), Q(s.c2), Q(s.end_point))
            pen.closePath()
        order.append(gn); glyphs[gn] = tt.glyph(); adv[gn] = (round(w * SCALE * unit), 0); cmap[ord(ch)] = gn
    for gn in ('.notdef', 'space'):
        glyphs[gn] = TTGlyphPen(None).glyph(); adv[gn] = (round(5 * SCALE * unit), 0)
    cmap[32] = cmap[0xA0] = 'space'
    missing = [c for c in WANT if ord(c) not in cmap]
    for alias, to in ((0x2019, "'"), (0x2013, '-'), (0x2014, '-')):
        cmap[alias] = cmap[ord(to)]
    fb = FontBuilder(EM, isTTF=True)
    fb.setupGlyphOrder(order); fb.setupCharacterMap(cmap); fb.setupGlyf(glyphs); fb.setupHorizontalMetrics(adv)
    asc = round(base * SCALE * unit)
    fb.setupHorizontalHeader(ascent=asc, descent=asc - EM)
    fb.setupNameTable({'familyName': 'Nations Uncial', 'styleName': 'Regular'})
    fb.setupOS2(sTypoAscender=asc, sTypoDescender=asc - EM, usWinAscent=asc, usWinDescent=EM - asc)
    fb.setupPost()
    fb.font.flavor = 'woff2'
    out = os.path.join(ROOT, 'wiki/theme/nations.woff2')
    fb.save(out)
    print(len(order), 'glyphs,', os.path.getsize(out), 'bytes; missing:', ''.join(missing) or 'none')


main()
