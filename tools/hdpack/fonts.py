#!/usr/bin/env python3
"""HD versions of the game's uncial fonts (dv18pt, dv14pt, dv10pt, dv8pt) and of the small menu
font dv7pts2 for the HD pack.

Method (chosen by the maintainer from a comparison of ten, December 2026, docs/ui/side-panel.md 10):
the glyph strip is upscaled 4x with Real-ESRGAN x4plus anime 6B (clean strokes), the marks that
model erases at small sizes (punctuation and other non-letters) are taken from Real-ESRGAN x4plus,
and the result is traced into vector outlines (potrace) and filled again at 4x with 4x4
supersampling: crisp edges at any scale.

dv7pts2 (lists, briefings, message boxes) is a 1-bit pixel font with a grey 1-px halo added around
every glyph (coverage levels 44 / 89 / 135 are the halo, 181 / 225 / 255 the pixels; the English
file 46 .. 255 likewise). It is rebuilt (method N3, the maintainer's choice after comparing it at
game size with the original): the 1-px pixels above 160 at 4x, plus a soft edge (Gaussian blur
1.6 at 4x) whose strength is chosen per font file so that the glyphs hold exactly the original's
ink; the letters keep the original's pixel shapes and weight, without its blocky grey squares.
(The first rebuild, K3, put the same ink into solid 1.5-px strokes and read as bolder.)

The output atlas has exactly the client's glyph layout (every glyph in file order, duplicate codes
included, glyphs 1 px apart, the font's height; src/formats/dvf.ts atlasLayout), at 4x, white with
the coverage in alpha, so the client links it to its own atlas like any pack image. One atlas per distinct font file across the given installs:
  hd/ui/fonts/<font>.<file length>[.<tag>].webp, manifest key "font|<font>.dvf|0|<file length>[|<tag>]"
(a tag only when another install's different file of the same length already has the plain key).
Afterwards run hashes.ts with the same --game list: it adds each font's checksum.

Usage: fonts.py --game <tag>=<Data folder> [--game ...] [--out hd] [--onnx <model dir>]
Needs the Python packages numpy, pillow, scipy, onnxruntime and potracer.
"""
import argparse, hashlib, json, os, sys
import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import upscale as U   # noqa: E402

FONTS = ['dv18pt', 'dv14pt', 'dv10pt', 'dv8pt']
PIXEL_FONTS = ['dv7pts2']
SCALE, GAP, PADY = 4, 8, 6
MODELS = {
    'RealESRGAN_x4plus_anime_6B': 'https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.2.4/RealESRGAN_x4plus_anime_6B.pth',
    'RealESRGAN_x4plus': 'https://github.com/xinntao/Real-ESRGAN/releases/download/v0.1.0/RealESRGAN_x4plus.pth',
}


def find(folder, name):
    names = {n.lower(): n for n in os.listdir(folder)}
    return os.path.join(folder, names[name.lower()]) if name.lower() in names else None


def read_dvf(data):
    """docs/formats/os-dvf-tdb.md: "tnof", count, height, baseline, count x {code, width, offset, flags}"""
    import struct
    magic, n, h, base = struct.unpack_from('<4sIII', data, 0)
    assert magic == b'tnof'
    glyphs = []
    for i in range(n):
        code, w, off, _ = struct.unpack_from('<4I', data, 16 + i * 16)
        glyphs.append((code, w, np.frombuffer(data[off:off + w * h], np.uint8).reshape(h, w)))
    return h, glyphs


def ensure_models(onnx_dir):
    import urllib.request
    import esrgan_onnx as E
    os.makedirs(onnx_dir, exist_ok=True)
    for name, url in MODELS.items():
        onnx = os.path.join(onnx_dir, name + '.onnx')
        if os.path.exists(onnx):
            continue
        pth = os.path.join(onnx_dir, name + '.pth')
        if not os.path.exists(pth):
            print('downloading', url)
            urllib.request.urlretrieve(url, pth)
        sd = E.load_pth(pth)
        m, _ = E.build_rrdb(sd)
        open(onnx, 'wb').write(m)


def neural(model, a):
    rgb = np.repeat((a.astype(np.float32) / 255)[..., None], 3, axis=2)
    return np.clip(U.model_rgb(model, rgb).mean(axis=2) * 255 + 0.5, 0, 255).astype(np.uint8)


def bez(p0, p1, p2, p3, n=16):
    return [((1 - t) ** 3 * p0[0] + 3 * (1 - t) ** 2 * t * p1[0] + 3 * (1 - t) * t ** 2 * p2[0] + t ** 3 * p3[0],
             (1 - t) ** 3 * p0[1] + 3 * (1 - t) ** 2 * t * p1[1] + 3 * (1 - t) * t ** 2 * p2[1] + t ** 3 * p3[1])
            for t in [i / n for i in range(1, n + 1)]]


def trace_fill(mask):
    """vector outlines of a boolean mask, filled at the same size with 4x4 supersampling"""
    import potrace
    path = potrace.Bitmap(mask).trace(turdsize=2, alphamax=1.0, opticurve=True, opttolerance=0.2)
    SS = 4
    P = lambda q: (q.x * SS, q.y * SS)
    acc = np.zeros((mask.shape[0] * SS, mask.shape[1] * SS), bool)
    for curve in path:
        pts = [P(curve.start_point)]
        cur = pts[0]
        for seg in curve.segments:
            if seg.is_corner:
                pts += [P(seg.c), P(seg.end_point)]
            else:
                pts += bez(cur, P(seg.c1), P(seg.c2), P(seg.end_point))
            cur = P(seg.end_point)
        m = Image.new('1', (acc.shape[1], acc.shape[0]), 0)
        ImageDraw.Draw(m).polygon(pts, fill=1)
        acc ^= np.array(m, bool)
    if acc[0, 0]:
        acc = ~acc
    return np.array(Image.fromarray((acc * 255).astype(np.uint8), 'L').resize((mask.shape[1], mask.shape[0]), Image.LANCZOS))


def hd_atlas(height, glyphs):
    """the client's atlas layout at 4x, as a coverage array"""
    # gapped strip for the models (glyphs 8 px apart, 6 px above and below)
    gpos, x = [], GAP
    for _, w, _ in glyphs:
        gpos.append(x); x += w + GAP
    strip = np.zeros((height + 2 * PADY, x), np.uint8)
    for (code, w, px), gx in zip(glyphs, gpos):
        strip[PADY:PADY + height, gx:gx + w] = px
    letters = neural('RealESRGAN_x4plus_anime_6B', strip)
    marks = neural('RealESRGAN_x4plus', strip)
    hyb = letters.copy()
    for (code, w, _), gx in zip(glyphs, gpos):
        ch = bytes([code]).decode('cp1252', 'replace') if code < 256 else '?'
        if not (ch.isalnum() or ch in 'ÄÖÜäöüß'):
            xa, xb = (gx - GAP // 2) * SCALE, (gx + w + GAP // 2) * SCALE
            hyb[:, xa:xb] = marks[:, xa:xb]
    vec = trace_fill(hyb > 110)
    # repack into the client's layout: glyphs 1 px apart, the font's own height
    width = sum(w + 1 for _, w, _ in glyphs)
    out = np.zeros((height * SCALE, max(1, width) * SCALE), np.uint8)
    cx = 0
    kept = []
    for (code, w, _), gx in zip(glyphs, gpos):
        rows, cols = slice(PADY * SCALE, (PADY + height) * SCALE), slice(gx * SCALE, (gx + w) * SCALE)
        v, h = vec[rows, cols], hyb[rows, cols]
        # thin marks (an underscore, a 1-px line) can break up in the outline: a glyph whose outline
        # lost more than a fifth of the ink keeps the raster of the hybrid
        if v.sum() < 0.8 * h.sum():
            v = h; kept.append(code)
        out[:, cx * SCALE:(cx + w) * SCALE] = v
        cx += w + 1
    if kept:
        print('  raster kept for', ''.join(bytes([c]).decode('cp1252', 'replace') for c in kept), flush=True)
    return out


PIXEL_SIGMA = 1.6


def pixel_atlas(height, glyphs):
    """N3: the 1-px pixels under the halo at 4x plus a soft edge holding the original's ink"""
    from PIL import ImageFilter
    cores, rings = [], []
    for _, w, px in glyphs:
        c = np.kron((px > 160).astype(np.uint8), np.ones((SCALE, SCALE), np.uint8)).astype(np.float32)
        r = np.array(Image.fromarray((c * 255).astype(np.uint8), 'L').filter(ImageFilter.GaussianBlur(PIXEL_SIGMA)), np.float32) / 255
        cores.append(c); rings.append(r)
    ink = sum(px.sum() / 255 for _, _, px in glyphs) * SCALE * SCALE
    def total(gain):
        return sum(np.clip(np.maximum(c, r * gain), 0, 1).sum() for c, r in zip(cores, rings))
    lo, hi = 0.5, 4.0
    for _ in range(24):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if total(mid) < ink else (lo, mid)
    print(f'  soft edge gain {lo:.3f} ({100 * total(lo) / ink:.1f} % of the original ink)', flush=True)
    width = sum(w + 1 for _, w, _ in glyphs)
    out = np.zeros((height * SCALE, max(1, width) * SCALE), np.uint8)
    cx = 0
    for (_, w, _), c, r in zip(glyphs, cores, rings):
        out[:, cx * SCALE:(cx + w) * SCALE] = (np.clip(np.maximum(c, r * lo), 0, 1) * 255 + 0.5).astype(np.uint8)
        cx += w + 1
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--game', action='append', required=True, help='<tag>=<Data folder>, in priority order')
    ap.add_argument('--out', default='hd')
    ap.add_argument('--onnx', default=os.path.join(os.path.expanduser('~'), '.cache', 'an-rebuild'))
    a = ap.parse_args()
    U.ONNX_DIR = a.onnx
    ensure_models(a.onnx)
    man_path = os.path.join(a.out, 'manifest.json')
    manifest = json.load(open(man_path))
    items = manifest['items']
    # every run rebuilds all fonts: earlier font entries (and their checksums) go first
    for k in [k for k in items if k.startswith('font|')]:
        del items[k]
        manifest.get('hash', {}).pop(k, None)
    done = set()   # sha1 of the font files already built
    for spec in a.game:
        tag, folder = spec.split('=', 1)
        for name in FONTS + PIXEL_FONTS:
            p = find(folder, name + '.dvf')
            if not p:
                continue
            data = open(p, 'rb').read()
            sha = hashlib.sha1(data).hexdigest()
            if sha in done:
                continue
            key, suffix = f'font|{name}.dvf|0|{len(data)}', ''
            if key in items:
                # the plain key belongs to another install's different file of the same length
                key, suffix = f'{key}|{tag}', f'.{tag}'
            height, glyphs = read_dvf(data)
            cov = pixel_atlas(height, glyphs) if name in PIXEL_FONTS else hd_atlas(height, glyphs)
            rgba = np.zeros((*cov.shape, 4), np.uint8)
            rgba[..., :3] = 255
            rgba[..., 3] = cov
            rel = f'ui/fonts/{name}.{len(data)}{suffix}.webp'
            dst = os.path.join(a.out, rel)
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            Image.fromarray(rgba, 'RGBA').save(dst, 'WEBP', lossless=True, method=6)
            items[key] = rel
            done.add(sha)
            print(f'{tag} {name}: {len(glyphs)} glyphs, {cov.shape[1]}x{cov.shape[0]} -> {rel} ({key})', flush=True)
            json.dump(manifest, open(man_path, 'w'), indent=0, sort_keys=True)


if __name__ == '__main__':
    main()
