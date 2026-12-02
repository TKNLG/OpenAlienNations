// .dvf bitmap fonts. Spec: docs/formats/os-dvf-tdb.md

import { Bin } from './bin.ts';
import { pixelHash } from './gd.ts';

export interface Glyph {
  /** the character code (cp1252; only its low byte counts) */
  code: number;
  width: number;
  /** width*height coverage bytes */
  data: Uint8Array;
  /** position of the record in the file's glyph directory (0-based) */
  index: number;
}

export interface Font {
  height: number;
  baseline: number;
  /** every glyph record in file order, codes that occur more than once included */
  list: Glyph[];
  /**
   * The game's code table: low byte of the code -> the glyph the game uses for it, the LAST record
   * with that code in file order (os-dvf-tdb.md "Loading"; the English / French fonts hold some
   * codes several times, the earlier copies are unreachable).
   */
  glyphs: Map<number, Glyph>;
}

export function parseDvf(buf: Uint8Array): Font {
  const b = new Bin(buf);
  if (b.u32(0) !== 0x666f6e74) throw new Error('not a .dvf font (missing "tnof" magic)');
  const count = b.u32(4), height = b.u32(8), baseline = b.u32(12);
  const list: Glyph[] = [];
  const glyphs = new Map<number, Glyph>();
  // the pixels follow the directory in file order; the stored data offsets are not read
  let off = 16 + count * 16;
  for (let i = 0; i < count; i++) {
    const o = 16 + i * 16;
    const code = b.u32(o) & 0xff, width = b.u32(o + 4);
    const g: Glyph = { code, width, data: buf.subarray(off, off + width * height), index: i };
    off += width * height;
    list.push(g);
    glyphs.set(code, g);   // a later copy replaces an earlier one
  }
  return { height, baseline, list, glyphs };
}

/** where the glyphs sit in a font's coverage atlas */
export interface AtlasLayout {
  /** atlas width in pixels */
  width: number;
  /** x of every record, by file index */
  x: number[];
  /** code -> x of the glyph the game uses for it (the code's last record) */
  pos: Map<number, number>;
}

/**
 * The font atlas layout the client and the HD pack's font atlases share (docs/ui/side-panel.md 10,
 * tools/hdpack/fonts.py): every glyph record in file order, duplicates included, each followed by
 * a 1-px gap. Each code is drawn from the position of its last record.
 */
export function atlasLayout(font: Font): AtlasLayout {
  const x: number[] = [];
  let w = 0;
  for (const g of font.list) { x.push(w); w += g.width + 1; }
  const pos = new Map<number, number>();
  for (const [code, g] of font.glyphs) pos.set(code, x[g.index]);
  return { width: w, x, pos };
}

/**
 * Checksum of a font's glyphs (the HD pack's match test, docs/ui/side-panel.md 10): `pixelHash`
 * over the height and, per glyph record in file order (duplicates included), its code, width and
 * coverage bytes.
 */
export function fontHash(font: Font): string {
  let n = 1;
  for (const g of font.list) n += 2 + g.data.length;
  const a = new Uint8Array(n);
  let i = 0;
  a[i++] = font.height & 0xff;
  for (const g of font.list) {
    a[i++] = g.code & 0xff; a[i++] = g.width & 0xff;
    a.set(g.data, i); i += g.data.length;
  }
  return pixelHash(a);
}
