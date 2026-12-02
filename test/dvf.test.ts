// .dvf fonts: codes stored more than once (docs/formats/os-dvf-tdb.md "Loading", "duplicate
// codes") and the atlas layout the client shares with the HD pack's font atlases
// (docs/ui/side-panel.md 10, tools/hdpack/fonts.py).
// AN_DATA: German Data folder; AN_DATA_EN / AN_DATA_FR: English / French GOG Data folders.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { parseDvf, atlasLayout, fontHash } from '../src/formats/dvf.ts';

/** a font file: glyphs as [code, width, fill byte]; `badOffsets` stores nonsense data offsets */
function makeDvf(height: number, glyphs: [number, number, number][], badOffsets = false): Uint8Array {
  const n = glyphs.length;
  const size = 16 + 16 * n + glyphs.reduce((s, [, w]) => s + w * height, 0);
  const buf = new Uint8Array(size);
  const v = new DataView(buf.buffer);
  buf.set([0x74, 0x6e, 0x6f, 0x66], 0);   // "tnof"
  v.setUint32(4, n, true); v.setUint32(8, height, true); v.setUint32(12, height - 1, true);
  let off = 16 + 16 * n;
  glyphs.forEach(([code, w, fill], i) => {
    const o = 16 + 16 * i;
    v.setUint32(o, code, true); v.setUint32(o + 4, w, true);
    v.setUint32(o + 8, badOffsets ? 0xdead : off, true); v.setUint32(o + 12, 0xcccccccc, true);
    buf.fill(fill, off, off + w * height);
    off += w * height;
  });
  return buf;
}

test('dvf: a code stored twice uses its last copy; the atlas keeps every record in file order', {}, () => {
  // A (2 px), B (3 px), A again (4 px, other pixels), C (1 px)
  const f = parseDvf(makeDvf(3, [[0x41, 2, 10], [0x42, 3, 20], [0x41, 4, 30], [0x43, 1, 40]]));
  assert.equal(f.list.length, 4);
  assert.equal(f.glyphs.size, 3);
  const a = f.glyphs.get(0x41)!;
  assert.equal(a.width, 4);
  assert.equal(a.index, 2);
  assert.deepEqual([...a.data], new Array(12).fill(30));
  const lay = atlasLayout(f);
  assert.deepEqual(lay.x, [0, 3, 7, 12]);   // width + 1 per record, duplicates included
  assert.equal(lay.width, 14);
  assert.equal(lay.pos.get(0x41), 7);       // the last copy's place, not the first one's
  assert.equal(lay.pos.get(0x42), 3);
  assert.equal(lay.pos.get(0x43), 12);
});

test('dvf: pixels follow the directory in file order (stored offsets unread), only the low byte of a code counts', {}, () => {
  const good = parseDvf(makeDvf(2, [[0x41, 2, 7], [0x142, 1, 9]]));
  const bad = parseDvf(makeDvf(2, [[0x41, 2, 7], [0x142, 1, 9]], true));
  assert.deepEqual([...bad.glyphs.get(0x41)!.data], [7, 7, 7, 7]);
  assert.deepEqual([...bad.glyphs.get(0x42)!.data], [9, 9]);
  assert.equal(fontHash(bad), fontHash(good));
});

test('dvf: the checksum covers the unreachable earlier copies too', {}, () => {
  const h1 = fontHash(parseDvf(makeDvf(3, [[0x41, 2, 10], [0x42, 3, 20], [0x41, 4, 30]])));
  const h2 = fontHash(parseDvf(makeDvf(3, [[0x41, 2, 11], [0x42, 3, 20], [0x41, 4, 30]])));
  assert.notEqual(h1, h2);
});

function findIn(dir: string, name: string): string | undefined {
  try {
    const hit = readdirSync(dir).find(n => n.toLowerCase() === name.toLowerCase());
    return hit ? `${dir}/${hit}` : undefined;
  } catch { return undefined; }
}

/** the HD atlas layout of fonts.py, from the raw file: every record in file order, width + 1 each,
 *  pixels at the stored offset; per code the x and the pixels of its last record */
function rawLayout(b: Uint8Array): { pos: Map<number, number>; px: Map<number, Uint8Array>; dup: boolean } {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const n = v.getUint32(4, true), h = v.getUint32(8, true);
  const pos = new Map<number, number>(), px = new Map<number, Uint8Array>();
  let x = 0, dup = false;
  for (let i = 0; i < n; i++) {
    const code = v.getUint32(16 + 16 * i, true) & 0xff, w = v.getUint32(20 + 16 * i, true), off = v.getUint32(24 + 16 * i, true);
    if (pos.has(code)) dup = true;
    pos.set(code, x); px.set(code, b.subarray(off, off + w * h));
    x += w + 1;
  }
  return { pos, px, dup };
}

const GAME_FONTS = ['dv7pts2', 'dv10pt', 'dv10pta', 'dv14pt', 'dv18pt'];

for (const [label, dir] of [['English', process.env.AN_DATA_EN ?? ''], ['French', process.env.AN_DATA_FR ?? '']]) {
  test(`dvf: every ${label} font draws each code from the HD atlas position of the copy the game uses`, { skip: !(dir && existsSync(dir)) && `no ${label} data (AN_DATA_${label === 'English' ? 'EN' : 'FR'})` }, () => {
    let dups = 0;
    for (const name of GAME_FONTS) {
      const p = findIn(dir, `${name}.dvf`);
      assert.ok(p, `${name}.dvf in the install`);
      const b = new Uint8Array(readFileSync(p!));
      const f = parseDvf(b), raw = rawLayout(b), lay = atlasLayout(f);
      if (raw.dup) dups++;
      assert.deepEqual([...lay.pos.entries()].sort((a, c) => a[0] - c[0]), [...raw.pos.entries()].sort((a, c) => a[0] - c[0]), `${name}: atlas positions`);
      for (const [code, g] of f.glyphs) assert.deepEqual([...g.data], [...raw.px.get(code)!], `${name}: pixels of 0x${code.toString(16)}`);
    }
    assert.equal(dups, GAME_FONTS.length, 'the 222-glyph fonts all hold duplicate codes');
  });
}

test('dvf: the German fonts have no duplicate codes, so their layout is the earlier one-entry-per-code layout', { skip: !(process.env.AN_DATA && existsSync(process.env.AN_DATA)) && 'no German data (AN_DATA)' }, () => {
  for (const name of [...GAME_FONTS, 'dv8pt']) {
    const b = new Uint8Array(readFileSync(findIn(process.env.AN_DATA!, `${name}.dvf`)!));
    const f = parseDvf(b);
    assert.equal(f.glyphs.size, f.list.length, `${name}: one record per code`);
    const old = new Map<number, number>();
    let x = 0;
    for (const [code, g] of f.glyphs) { old.set(code, x); x += g.width + 1; }
    assert.deepEqual(atlasLayout(f).pos, old, `${name}: positions`);
    assert.equal(atlasLayout(f).width, x, `${name}: atlas width`);
  }
});
