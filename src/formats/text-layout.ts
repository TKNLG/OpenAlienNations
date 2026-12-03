// The original's text rules without the DOM: glyph lookup, drawn advance, measured width and
// height, word wrap and box / point alignment. Spec: docs/formats/os-dvf-tdb.md ("Glyph lookup",
// "Per-font spacing fields", "Drawing", "Measuring", "Text layout in the widgets").
// Both client font classes (frontend/assets.ts MenuFont, ui-assets.ts BitmapFont) use it.

import type { Font, Glyph } from './dvf.ts';

/** a font's three spacing fields: letter spacing, space width and fixed advance (null = none) */
export interface Spacing {
  spacing: number;
  /** none: the width of the font's `E` */
  space: number | null;
  /** none: each glyph advances by its own width */
  fixed: number | null;
}

/** the startup changes (os-dvf-tdb.md "Per-font spacing fields"); every other font: defaults */
const FONT_SPACING: Record<string, Spacing> = {
  dv7pts2: { spacing: 0, space: 4, fixed: null },
  dv10pta: { spacing: 1, space: null, fixed: 7 },
};
const DEFAULT_SPACING: Spacing = { spacing: 1, space: null, fixed: null };

/** the spacing fields of a font file ("dv7pts2" or "dv7pts2.dvf") */
export function spacingOf(file: string): Spacing {
  return FONT_SPACING[file.toLowerCase().replace(/\.dvf$/, '')] ?? DEFAULT_SPACING;
}

/** Unicode -> cp1252 for the characters above 0xFF that cp1252 has */
const CP1252_HIGH: Record<number, number> = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88,
  0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93,
  0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b,
  0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f,
};

/** the text byte of a character (cp1252), -1 for a character cp1252 does not have */
export function byteOf(ch: string): number {
  const u = ch.codePointAt(0)!;
  return u < 0x100 ? u : CP1252_HIGH[u] ?? -1;
}

/**
 * Our own texts only (the game's texts contain none of these): a look-alike drawn and measured
 * when the font has no glyph for the character itself (os-dvf-tdb.md "Our build").
 */
const LOOK_ALIKE: Record<string, string> = {
  '×': 'x', '–': '-', '—': '-', '•': '-', '·': '-', '„': '"', '“': '"', '”': '"', '’': "'", '‘': "'", '…': '.',
};

/** the original's lookup of one text byte (os-dvf-tdb.md "Glyph lookup") */
export function lookupByte(font: Font, b: number): Glyph | undefined {
  if (b < 0) return undefined;
  const g = font.glyphs.get(b & 0xff);
  if (g) return g;
  // ä ö ü -> Ä Ö Ü, ' and ` -> ´; any other byte stays itself
  const s = b === 0xe4 ? 0xc4 : b === 0xf6 ? 0xd6 : b === 0xfc ? 0xdc : b === 0x27 || b === 0x60 ? 0xb4 : b;
  const g2 = font.glyphs.get(s);
  if (g2) return g2;
  // the "C" locale's islower / toupper: only a..z
  return s >= 0x61 && s <= 0x7a ? font.glyphs.get(s - 0x20) : undefined;
}

/** the glyph a character of our strings shows: the byte's lookup, then a look-alike for our texts */
export function glyphOf(font: Font, ch: string): Glyph | undefined {
  const g = lookupByte(font, byteOf(ch));
  if (g) return g;
  const alt = LOOK_ALIKE[ch];
  return alt === undefined ? undefined : lookupByte(font, byteOf(alt));
}

/** a glyph placed by the drawing rule: its pen x relative to the text's x */
export interface PlacedGlyph { glyph: Glyph; x: number; }

/**
 * The drawing rule (os-dvf-tdb.md "Drawing"): a found glyph is drawn at the pen, which then moves
 * by letter spacing + (fixed advance or glyph width); anything else (the space, a byte without a
 * glyph) draws nothing and moves the pen by the space width or the `E` width.
 */
export function layoutText(font: Font, sp: Spacing, text: string): { glyphs: PlacedGlyph[]; advance: number } {
  const glyphs: PlacedGlyph[] = [];
  const gap = sp.space ?? font.glyphs.get(0x45)?.width ?? 0;
  let pen = 0;
  for (const ch of text) {
    const g = glyphOf(font, ch);   // the space too: no font file has a glyph for it
    if (g) { glyphs.push({ glyph: g, x: pen }); pen += sp.spacing + (sp.fixed ?? g.width); } else pen += gap;
  }
  return { glyphs, advance: pen };
}

/**
 * The measuring rule (os-dvf-tdb.md "Measuring"): every glyph adds letter spacing + (fixed
 * advance or width), the last one included; a space adds spacing + (fixed advance, space width or
 * `E` width) if the font has an `E`; a byte without a glyph adds nothing. The height is the font
 * height once anything was counted, else 0.
 */
export function measureText(font: Font, sp: Spacing, text: string): { w: number; h: number } {
  const e = font.glyphs.get(0x45);
  let w = 0, any = false;
  for (const ch of text) {
    if (ch === ' ') {
      if (e) { w += sp.spacing + (sp.fixed ?? sp.space ?? e.width); any = true; }
      continue;
    }
    const g = glyphOf(font, ch);
    if (g) { w += sp.spacing + (sp.fixed ?? g.width); any = true; }
  }
  return { w, h: any ? font.height : 0 };
}

/**
 * The original's word wrap (os-dvf-tdb.md "Word wrap"): every word takes the space or line feed
 * after it as one trailing space; a word fits while measure(line with it) + 1 <= width; a line of
 * one word keeps it however long; a line feed ends the line. Lines keep their trailing space.
 */
export function wrapText(font: Font, sp: Spacing, text: string, width: number): string[] {
  const ch = [...text];
  const lines: string[] = [];
  let i = 0;
  while (i < ch.length) {
    const line: string[] = [];
    let words = 0;
    for (;;) {
      const lineStart = line.length, srcStart = i;
      while (i < ch.length && ch[i] !== ' ' && ch[i] !== '\n') line.push(ch[i++]);
      let lf = false;
      if (i < ch.length) { lf = ch[i] === '\n'; line.push(' '); i++; }
      words++;
      const w = measureText(font, sp, line.join('')).w + 1;
      if (width !== 0 && w > width) {
        if (words > 1) { line.length = lineStart; i = srcStart; }
        break;
      }
      if (i >= ch.length || lf) break;
    }
    lines.push(line.join(''));
  }
  return lines;
}

/** alignment codes: horizontal 0 left / 1 centre / 2 right, vertical 3 top / 4 middle / 5 bottom */
export type HAlign = 0 | 1 | 2;
export type VAlign = 3 | 4 | 5;

/**
 * The offset of a text of measured size `size` in a box of `box` pixels (os-dvf-tdb.md "Box
 * alignment"): start 0, centre (box - size) / 2 truncated toward zero, end box - size.
 */
export function alignOffset(box: number, size: number, align: 'start' | 'centre' | 'end'): number {
  return align === 'start' ? 0 : align === 'centre' ? Math.trunc((box - size) / 2) : box - size;
}
export const hAlign = (a: HAlign): 'start' | 'centre' | 'end' => (a === 1 ? 'centre' : a === 2 ? 'end' : 'start');
export const vAlign = (a: VAlign): 'start' | 'centre' | 'end' => (a === 4 ? 'centre' : a === 5 ? 'end' : 'start');

/**
 * A list box's line height (front-end.md 1.4): (font height + 1) x line spacing, truncated. The
 * spacing is 1.2 by default (`dv7pts2` 16 px) and 1.0 where a screen sets it (briefing text, chat
 * log, the side panel's lists: `dv7pts2` 14 px).
 */
export function listLineHeight(fontHeight: number, spacing: number): number {
  return Math.trunc((fontHeight + 1) * spacing);
}

/** the lines a list box (y1..y2 inclusive) shows: (y2 - y1 + 1) / line height, truncated (front-end.md 1.4) */
export function listVisibleLines(y1: number, y2: number, lineHeight: number): number {
  return Math.trunc((y2 - y1 + 1) / lineHeight);
}

/** where a text sits and what is visible of it (inclusive-rectangle widgets) */
export interface TextPlace { x: number; y: number; clip: { x: number; y: number; w: number; h: number }; }

/**
 * A text in the inclusive box (x1,y1)-(x2,y2) (labels, text buttons, list rows): offsets from the
 * box size x2 - x1 + 1 / y2 - y1 + 1, clipped to x1..x2-1, y1..y2-1 (os-dvf-tdb.md "Box
 * alignment", "Clipping").
 */
export function placeInBox(m: { w: number; h: number }, x1: number, y1: number, x2: number, y2: number, ha: HAlign, va: VAlign): TextPlace {
  return {
    x: x1 + alignOffset(x2 - x1 + 1, m.w, hAlign(ha)),
    y: y1 + alignOffset(y2 - y1 + 1, m.h, vAlign(va)),
    clip: { x: x1, y: y1, w: x2 - x1, h: y2 - y1 },
  };
}

/** a label at a point (x, y): the box is the text's own measured extent (os-dvf-tdb.md "Labels at a point") */
export function placeAtPoint(m: { w: number; h: number }, x: number, y: number, ha: HAlign, va: VAlign): TextPlace {
  return placeInBox(m, x, y, x + m.w, y + m.h, ha, va);
}

/**
 * A centred edit field (os-dvf-tdb.md "Edit fields"), `m` measured from the text or "A" when it is
 * empty: a newly created field uses the size minus one (x2 - x1, y2 - y1), a field whose text was
 * changed the full size; clipped to the whole inclusive rectangle.
 */
export function placeInEdit(m: { w: number; h: number }, x1: number, y1: number, x2: number, y2: number, created: boolean): TextPlace {
  const k = created ? 1 : 0;
  return {
    x: x1 + alignOffset(x2 - x1 + 1 - k, m.w, 'centre'),
    y: y1 + alignOffset(y2 - y1 + 1 - k, m.h, 'centre'),
    clip: { x: x1, y: y1, w: x2 - x1 + 1, h: y2 - y1 + 1 },
  };
}
