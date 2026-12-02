// Wiki building pictures: every finished building drawn from its world sprite (all layers at
// frame 0, as it stands when no animation plays) at the sprite's own resolution, on a square
// canvas. One rule for all 75; the 45x45 panel pictures are not used (docs/ui/side-panel.md 10).
//
//   node --experimental-strip-types tools/wiki/pictures.ts <Data folder>     -> wiki/art/b-<race>-<type>.webp
//
// Needs ImageMagick ("magick") for WebP. The pictures show the original game's art: like hd/ they
// are NOT covered by the GPL (NOTICE).

import { readFileSync, writeFileSync, readdirSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { deflateSync, crc32 } from 'node:zlib';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gdIndexSize, parseGdIndex, decodeGdFrames } from '../../src/formats/gd.ts';
import { parseOd } from '../../src/formats/od.ts';
import { composeLayers, unpremultiply } from '../../src/client/icon-fit.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const data = process.argv[2];
if (!data) throw new Error('usage: pictures.ts <Data folder>');
const load = (name: string) => new Uint8Array(readFileSync(join(data, readdirSync(data).find(n => n.toLowerCase() === name)!)));
const gd = load('dv.gd');
const idx = parseGdIndex(gd.subarray(0, gdIndexSize(gd.subarray(0, 24))), gd.length);
const od = parseOd(load('dv.od'));

function png(w: number, h: number, rgba: Uint8ClampedArray): Uint8Array {
  const raw = Buffer.alloc(h * (w * 4 + 1));
  for (let y = 0; y < h; y++) Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  const chunk = (type: string, body: Uint8Array) => {
    const b = Buffer.concat([Buffer.from(type, 'latin1'), body]), n = Buffer.alloc(4), c = Buffer.alloc(4);
    n.writeUInt32BE(body.length); c.writeUInt32BE(crc32(b));
    return Buffer.concat([n, b, c]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const out = join(root, 'wiki/art');
mkdirSync(out, { recursive: true });
let n = 0, biggest = 0;
for (let race = 0; race < 3; race++) for (let type = 37; type <= 61; type++) {
  const layers = od.get(((race << 16) | type) >>> 0)!.layers[1]!;
  const pic = composeLayers(layers.map(l => {
    const e = idx.byName.get(l.name)!;
    const rgba = decodeGdFrames(e, gd.subarray(e.dataOffset, e.dataOffset + e.dataLength), 0)[0];
    return { left: e.left, top: e.top, w: e.width, h: e.height, rgba };
  })).img;
  // a shadow the game's own sprite cuts off straight fades out over the last columns (black, see-through)
  for (let y = 0; y < pic.h; y++) for (let x = Math.max(0, pic.w - 24); x < pic.w; x++) {
    const i = (y * pic.w + x) * 4;
    if (pic.px[i + 3]! > 8 && pic.px[i + 3]! < 200 && pic.px[i]! + pic.px[i + 1]! + pic.px[i + 2]! < 24) for (let c = 0; c < 4; c++) pic.px[i + c]! *= (pic.w - x) / 24; // premultiplied
  }
  // crop to everything visible (the building's own shadow included), square, standing at the bottom
  let l = pic.w, t = pic.h, r = 0, b = 0;
  for (let y = 0; y < pic.h; y++) for (let x = 0; x < pic.w; x++) if (pic.px[(y * pic.w + x) * 4 + 3] > 8) { l = Math.min(l, x); r = Math.max(r, x + 1); t = Math.min(t, y); b = Math.max(b, y + 1); }
  const side = Math.max(r - l, b - t), dx = (side - (r - l)) >> 1, dy = (side - (b - t)) >> 1;
  const px = new Float32Array(side * side * 4);
  for (let y = t; y < b; y++) px.set(pic.px.subarray((y * pic.w + l) * 4, (y * pic.w + r) * 4), ((y - t + dy) * side + dx) * 4);
  const tmp = join(out, 'tmp.png');
  writeFileSync(tmp, png(side, side, unpremultiply({ w: side, h: side, px })));
  execFileSync('magick', [tmp, '-quality', '92', '-define', 'webp:alpha-quality=100', join(out, `b-${race}-${type}.webp`)]);
  n++; biggest = Math.max(biggest, side);
}
rmSync(join(out, 'tmp.png'));
console.log(`${n} buildings, largest ${biggest} px`);
