// The original's text rules (docs/formats/os-dvf-tdb.md "Glyph lookup", "Per-font spacing fields",
// "Drawing", "Measuring", "Text layout in the widgets"): synthetic fonts for every rule, then the
// real fonts of each edition. AN_DATA: German Data folder; AN_GOLD: Gold Edition data folder;
// AN_DATA_EN / AN_DATA_FR: English / French GOG Data folders.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parseDvf, type Font } from '../src/formats/dvf.ts';
import { parseTdb } from '../src/formats/tdb.ts';
import {
  alignOffset, glyphOf, layoutText, listLineHeight, listVisibleLines, lookupByte, measureText, placeAtPoint, placeInBox, placeInEdit, spacingOf,
  wrapText, type Spacing,
} from '../src/formats/text-layout.ts';
import { DICT } from '../src/client/i18n.ts';

/** a synthetic font: [code, width] per glyph, all `height` high (pixels irrelevant here) */
function font(height: number, glyphs: [number, number][]): Font {
  const list = glyphs.map(([code, width], index) => ({ code, width, data: new Uint8Array(width * height), index }));
  return { height, baseline: height - 2, list, glyphs: new Map(list.map(g => [g.code, g])) };
}
const ch = (s: string) => s.charCodeAt(0);
const SP1: Spacing = { spacing: 1, space: null, fixed: null };
const SP0: Spacing = { spacing: 0, space: 4, fixed: null };
const FIXED: Spacing = { spacing: 1, space: null, fixed: 7 };
// A 5, B 6, E 7, Ä 8, ´ 2, x 3 (lower case), a dash 4, quote 2
const F = font(13, [[ch('A'), 5], [ch('B'), 6], [ch('E'), 7], [0xc4, 8], [0xb4, 2], [ch('x'), 3], [ch('-'), 4], [ch('"'), 2]]);

test('text layout: the per-font fields (dv7pts2 spacing 0 and space 4, dv10pta fixed advance 7, the rest the defaults)', {}, () => {
  assert.deepEqual(spacingOf('dv7pts2'), SP0);
  assert.deepEqual(spacingOf('DV7PTS2.dvf'), SP0);
  assert.deepEqual(spacingOf('dv10pta'), FIXED);
  for (const n of ['dv10pt', 'dv14pt', 'dv18pt', '8x8', 'dv8pt']) assert.deepEqual(spacingOf(n), SP1, n);
});

test('text layout: lookup = table, then ä ö ü / \' ` substitutes, then a..z only (the "C" locale)', {}, () => {
  assert.equal(lookupByte(F, ch('A'))?.width, 5);
  assert.equal(lookupByte(F, 0xe4)?.width, 8, 'ä -> Ä');
  assert.equal(lookupByte(F, 0x27)?.width, 2, "' -> ´");
  assert.equal(lookupByte(F, 0x60)?.width, 2, '` -> ´');
  assert.equal(lookupByte(F, ch('a'))?.width, 5, 'a -> A');
  assert.equal(lookupByte(F, ch('x'))?.width, 3, 'a lower-case glyph is used as it is');
  assert.equal(lookupByte(F, ch('b'))?.width, 6);
  assert.equal(lookupByte(F, 0xe9), undefined, 'é has no fallback to É');
  assert.equal(lookupByte(F, 0xe0), undefined);
  assert.equal(lookupByte(F, 0xf6), undefined, 'ö -> Ö only if the font has Ö');
  assert.equal(lookupByte(F, 0x20), undefined, 'no font has a space glyph');
  // a font with ' itself uses it; ä without Ä: no glyph (no further step for bytes above 0x7F)
  const G = font(10, [[0x27, 1], [0xb4, 3]]);
  assert.equal(lookupByte(G, 0x27)?.width, 1);
  assert.equal(lookupByte(G, 0xe4), undefined);
});

test('text layout: our look-alikes only where the font lacks the character', {}, () => {
  assert.equal(glyphOf(F, '–')?.code, ch('-'));
  assert.equal(glyphOf(F, '„')?.code, ch('"'));
  assert.equal(glyphOf(F, '×')?.code, ch('x'));
  const G = font(10, [[0xd7, 9], [ch('x'), 3]]);
  assert.equal(glyphOf(G, '×')?.width, 9, 'the font has ×: no look-alike');
  assert.equal(glyphOf(F, '€'), undefined);
  assert.equal(glyphOf(F, '中'), undefined);
});

test('text layout: the measure keeps the last letter spacing; spaces and bytes without a glyph', {}, () => {
  assert.deepEqual(measureText(F, SP1, 'AB'), { w: 5 + 1 + 6 + 1, h: 13 });
  assert.deepEqual(measureText(F, SP0, 'AB'), { w: 11, h: 13 });
  // a space: spacing + E width (spacing 1), the space width (dv7pts2), the fixed advance (dv10pta)
  assert.equal(measureText(F, SP1, 'A B').w, 6 + 8 + 7);
  assert.equal(measureText(F, SP0, 'A B').w, 5 + 4 + 6);
  assert.equal(measureText(F, FIXED, 'A B').w, 24);
  // a byte without a glyph adds nothing; the height is 0 when nothing was counted
  assert.deepEqual(measureText(F, SP1, 'AéB'), { w: 13, h: 13 });
  assert.deepEqual(measureText(F, SP1, ''), { w: 0, h: 0 });
  assert.deepEqual(measureText(F, SP1, 'éé'), { w: 0, h: 0 });
  assert.deepEqual(measureText(F, SP1, ' '), { w: 8, h: 13 });
  // without an E a space adds nothing
  const NoE = font(9, [[ch('A'), 5]]);
  assert.deepEqual(measureText(NoE, SP1, ' '), { w: 0, h: 0 });
  assert.deepEqual(measureText(NoE, SP0, 'A A'), { w: 10, h: 9 });
});

test('text layout: drawing advances by spacing + width, a space or missing byte by the space / E width alone', {}, () => {
  const d = layoutText(F, SP1, 'A BéA');
  assert.deepEqual(d.glyphs.map(g => [g.glyph.code, g.x]), [[ch('A'), 0], [ch('B'), 6 + 7], [ch('A'), 13 + 7 + 7]]);
  assert.equal(d.advance, 27 + 6);
  // so a drawn space is one spacing narrower than a measured one
  assert.equal(layoutText(F, SP1, ' ').advance, 7);
  assert.equal(layoutText(F, SP0, 'A B').advance, 15);
  // the fixed advance: every glyph in a cell of spacing + 7, drawn at its left
  const m = layoutText(F, FIXED, 'ABA');
  assert.deepEqual(m.glyphs.map(g => g.x), [0, 8, 16]);
  assert.equal(m.advance, 24);
  assert.equal(measureText(F, FIXED, 'ABA').w, 24);
  assert.equal(layoutText(F, FIXED, ' ').advance, 7, 'a drawn space stays the E width');
});

test('text layout: box alignment truncates toward zero; point labels align in their own extent', {}, () => {
  assert.equal(alignOffset(10, 3, 'centre'), 3);
  assert.equal(alignOffset(10, 13, 'centre'), -1, '-1.5 truncated toward zero');
  assert.equal(alignOffset(10, 3, 'end'), 7);
  assert.equal(alignOffset(10, 3, 'start'), 0);
  // box (100,20)-(149,39): 50 x 20; text 21 x 13
  const p = placeInBox({ w: 21, h: 13 }, 100, 20, 149, 39, 1, 4);
  assert.deepEqual(p, { x: 114, y: 23, clip: { x: 100, y: 20, w: 49, h: 19 } });
  assert.deepEqual(placeInBox({ w: 21, h: 13 }, 100, 20, 149, 39, 2, 5), { x: 129, y: 27, clip: { x: 100, y: 20, w: 49, h: 19 } });
  // a point label: left / centre at x, right at x + 1; top / middle at y, bottom at y + 1
  assert.deepEqual(placeAtPoint({ w: 30, h: 13 }, 150, 50, 2, 3), { x: 151, y: 50, clip: { x: 150, y: 50, w: 30, h: 13 } });
  assert.equal(placeAtPoint({ w: 30, h: 13 }, 150, 50, 1, 4).x, 150);
  assert.equal(placeAtPoint({ w: 30, h: 13 }, 150, 50, 0, 5).y, 51);
});

test('text layout: list line height (font height + 1) x spacing, visible lines from the inclusive box (front-end.md 1.4)', {}, () => {
  // spacing 1.2: dv7pts2 (13) 16 px; dv14pt 24 px German / Gold (19), 21 px English / French (17);
  // dv10pt 16 px German (13), 15 px English / French (12)
  assert.equal(listLineHeight(13, 1.2), 16);
  assert.equal(listLineHeight(19, 1.2), 24, '20 x 1.2 stays 24');
  assert.equal(listLineHeight(17, 1.2), 21);
  assert.equal(listLineHeight(12, 1.2), 15);
  // spacing 1.0 (briefing text, chat log, side-panel lists): dv7pts2 14 px
  assert.equal(listLineHeight(13, 1.0), 14);
  // mission list (220,330)-(580,450): 7; load / save list (265,320)-(550,465): 9;
  // briefing (220,260)-(597,450): 13; town list (20,200)-(140,270): 4
  assert.equal(listVisibleLines(330, 450, 16), 7);
  assert.equal(listVisibleLines(320, 465, 16), 9);
  assert.equal(listVisibleLines(260, 450, 14), 13);
  assert.equal(listVisibleLines(200, 270, 16), 4);
  // side panel: research list (8,14)-(154,64), history / trade lists (8,11)-(154,59): 3 each
  assert.equal(listVisibleLines(14, 64, 14), 3);
  assert.equal(listVisibleLines(11, 59, 14), 3);
});

test('text layout: list rows sit at y1 + n x line height; centred rows are offset by (line height - 13) / 2', {}, () => {
  // the save list's rows (265,320)-(550,465), centre / middle: 16-px rows at 320, 336, 352, 368,
  // a 13-px text one line down in each (the original's ink rows start at 324, 340, 356, 372)
  const lh = listLineHeight(13, 1.2);
  assert.deepEqual([0, 1, 2, 3].map(n => placeInBox({ w: 50, h: 13 }, 265, 320 + n * lh, 532, 320 + (n + 1) * lh - 1, 1, 4).y), [321, 337, 353, 369]);
  // the briefing's rows (220,y)-(579,y+13), left / top: text tops 260, 274, 288 (ink from 263)
  const lb = listLineHeight(13, 1.0);
  assert.deepEqual([0, 1, 2].map(n => placeInBox({ w: 50, h: 13 }, 220, 260 + n * lb, 579, 260 + (n + 1) * lb - 1, 0, 3)), [260, 274, 288].map(y => ({ x: 220, y, clip: { x: 220, y, w: 359, h: 13 } })));
});

test('text layout: edit fields centre with the size minus one until the text changes', {}, () => {
  // the INPUT1 field (x+33, y+21)-(x+299, y+40): 267 x 20; a 40 x 13 text
  assert.deepEqual(placeInEdit({ w: 40, h: 13 }, 260, 371, 526, 390, true), { x: 260 + 113, y: 371 + 3, clip: { x: 260, y: 371, w: 267, h: 20 } });
  assert.deepEqual(placeInEdit({ w: 40, h: 13 }, 260, 371, 526, 390, false), { x: 260 + 113, y: 371 + 3, clip: { x: 260, y: 371, w: 267, h: 20 } });
  // one pixel apart when the box minus the text is odd: (266 - 41) / 2 = 112 vs (267 - 41) / 2 = 113
  assert.equal(placeInEdit({ w: 41, h: 13 }, 260, 371, 526, 390, true).x, 260 + 112);
  assert.equal(placeInEdit({ w: 41, h: 13 }, 260, 371, 526, 390, false).x, 260 + 113);
  assert.equal(placeInEdit({ w: 41, h: 12 }, 260, 371, 526, 390, true).y, 371 + 3);
  assert.equal(placeInEdit({ w: 41, h: 12 }, 260, 371, 526, 390, false).y, 371 + 4);
});

test('text layout: word wrap (trailing spaces, measure + 1 <= width, lone long words, line feeds)', {}, () => {
  // spacing 0, space 4: "AB" = 11, "AB " = 15, "AB AB " = 30
  assert.deepEqual(wrapText(F, SP0, 'AB AB AB', 31), ['AB AB ', 'AB']);
  // the last word has no trailing space, so the second line takes the rest
  assert.deepEqual(wrapText(F, SP0, 'AB AB AB', 30), ['AB ', 'AB AB'], 'measure + 1 must not exceed the width');
  assert.deepEqual(wrapText(F, SP0, 'AB AB AB AB', 30), ['AB ', 'AB ', 'AB AB']);
  assert.deepEqual(wrapText(F, SP0, 'AB AB', 16), ['AB ', 'AB']);
  assert.deepEqual(wrapText(F, SP0, 'ABABAB AB', 10), ['ABABAB ', 'AB'], 'a lone word stays however long');
  assert.deepEqual(wrapText(F, SP0, 'AB\nAB', 1000), ['AB ', 'AB']);
  assert.deepEqual(wrapText(F, SP0, 'AB\n\nAB', 1000), ['AB ', ' ', 'AB'], 'two line feeds: a line with one space');
  assert.deepEqual(wrapText(F, SP0, 'AB  AB', 1000), ['AB  AB'], 'each extra space is a word of its own');
  assert.deepEqual(wrapText(F, SP0, 'AB ', 1000), ['AB ']);
  assert.deepEqual(wrapText(F, SP0, '', 1000), []);
  assert.deepEqual(wrapText(F, SP0, 'AB\r\nAB', 1000), ['AB\r ', 'AB'], 'a carriage return is an ordinary byte');
  assert.deepEqual(wrapText(F, SP0, 'AB AB AB', 0), ['AB AB AB'], 'width 0: no wrapping');
  // spacing 1 fonts measure the trailing space as spacing + E: "A " = 6 + 8 = 14
  assert.deepEqual(wrapText(F, SP1, 'A A', 15), ['A ', 'A']);
  assert.deepEqual(wrapText(F, SP1, 'A A', 21), ['A A']);
});

// ------------------------------------------------------------------ the real fonts

function findIn(dir: string, name: string): string | undefined {
  try {
    const hit = readdirSync(dir).find(n => n.toLowerCase() === name.toLowerCase());
    return hit ? `${dir}/${hit}` : undefined;
  } catch { return undefined; }
}
const GAME_FONTS = ['dv7pts2', 'dv10pt', 'dv10pta', 'dv14pt', 'dv18pt'];
const EDITIONS: [string, string, 'de' | 'en' | 'fr'][] = [
  ['German', process.env.AN_DATA ?? '', 'de'], ['Gold', process.env.AN_GOLD ?? '', 'de'],
  ['English', process.env.AN_DATA_EN ?? '', 'en'], ['French', process.env.AN_DATA_FR ?? '', 'fr'],
];
/** the game's own texts without a glyph in a font (os-dvf-tdb.md "Measuring"): German dv14pt and
 *  dv18pt lack ´, so the apostrophe of four town names and of #200 has none */
const KNOWN_GAPS: Record<string, string[]> = {
  'de/dv14pt': ['dv#151', 'dv#154', 'dv#155', 'dv#158', 'dv#200'],
  'de/dv18pt': ['dv#151', 'dv#154', 'dv#155', 'dv#158', 'dv#200'],
};

/** our texts shown in HTML elements (main.ts: music button, controls help line; briefing.ts: its
 *  start button), not in a game font */
const HTML_ONLY = new Set(['♪ an', '♪ aus', 'Los geht’s', 'Links: auswählen (ziehen = Rahmen) · Rechts: bewegen · Mitteltaste ziehen / Pfeiltasten / WASD: scrollen · Mausrad / + / −: zoomen · 1 / 2 / 3: Spieltempo']);

for (const [label, dir, lang] of EDITIONS) {
  const skip = !(dir && findIn(dir, 'DV.tdb')) && `no ${label} data`;
  test(`text layout: every ${label} game text has a glyph for every byte in all five fonts (known gaps listed)`, { skip }, () => {
    const texts: [string, string][] = [];
    for (const [file, tag] of [['DV.tdb', 'dv'], ['Mentor.tdb', 'mentor'], ['Addon.tdb', 'addon']]) {
      const p = findIn(dir, file);
      if (p) for (const [id, s] of parseTdb(new Uint8Array(readFileSync(p)))) texts.push([`${tag}#${id}`, s]);
    }
    assert.ok(texts.length > 300);
    for (const name of GAME_FONTS) {
      const f = parseDvf(new Uint8Array(readFileSync(findIn(dir, `${name}.dvf`)!)));
      const gaps = texts.filter(([, s]) => [...s].some(c => c !== ' ' && c !== '\n' && !glyphOf(f, c))).map(([id]) => id);
      assert.deepEqual(gaps, KNOWN_GAPS[`${lang}/${name}`] ?? [], `${label} ${name}`);
    }
  });

  test(`text layout: our own ${label} texts have a glyph for every character in the fonts we draw them with`, { skip }, () => {
    for (const name of ['dv7pts2', 'dv10pt', 'dv14pt', 'dv18pt']) {
      const f = parseDvf(new Uint8Array(readFileSync(findIn(dir, `${name}.dvf`)!)));
      const bad: string[] = [];
      for (const key of Object.keys(DICT.en).filter(k => !HTML_ONLY.has(k))) {
        const s = (lang === 'de' ? key : DICT[lang][key] ?? key).replace(/\{\d+\}/g, '');
        const miss = [...new Set([...s].filter(c => c !== ' ' && c !== '\n' && !glyphOf(f, c)))];
        if (miss.length) bad.push(`${miss.join('')} in "${s}"`);
      }
      assert.deepEqual(bad, [], `${label} ${name}`);
    }
  });

  test(`text layout: ${label} measured widths follow the font fields (dv7pts2 glyph widths + 4 per space, dv10pta 8 per character)`, { skip }, () => {
    const p7 = parseDvf(new Uint8Array(readFileSync(findIn(dir, 'dv7pts2.dvf')!)));
    const pa = parseDvf(new Uint8Array(readFileSync(findIn(dir, 'dv10pta.dvf')!)));
    const p10 = parseDvf(new Uint8Array(readFileSync(findIn(dir, 'dv10pt.dvf')!)));
    const dv = parseTdb(new Uint8Array(readFileSync(findIn(dir, 'DV.tdb')!)));
    let n = 0;
    for (const s of dv.values()) {
      if (!s) continue;
      const sum = [...s].reduce((a, c) => a + (c === ' ' ? 4 : glyphOf(p7, c)?.width ?? 0), 0);
      assert.equal(measureText(p7, spacingOf('dv7pts2'), s).w, sum, s);
      n++;
    }
    assert.ok(n > 300);
    // the money counter: every digit 8 px wide, measured and drawn
    for (const amount of ['0', '7', '1000', '1234567']) {
      assert.equal(measureText(pa, spacingOf('dv10pta'), amount).w, 8 * amount.length);
      assert.deepEqual(layoutText(pa, spacingOf('dv10pta'), amount).glyphs.map(g => g.x), [...amount].map((_, i) => 8 * i));
    }
    // dv10pt: glyph widths + 1 each, a space E + 1 measured but E drawn
    const e = p10.glyphs.get(0x45)!.width;
    assert.equal(measureText(p10, spacingOf('dv10pt'), 'E E').w, 3 * (e + 1));
    assert.equal(layoutText(p10, spacingOf('dv10pt'), 'E E').advance, 3 * e + 2);
  });
}
