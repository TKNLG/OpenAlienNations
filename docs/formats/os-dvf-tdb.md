# Small formats: `.os` terrain, `.dvf` fonts, `.tdb` text

All little-endian. All three are **fully decoded and verified** by rendering every file.

## `.os` terrain tile sets

15 files: `wiese` (meadow), `gelbgras` (yellow grass), `gruenwald` (green forest floor),
`waldboden` (forest floor), `rock`, `schnee` (snow), `weg` (path), `wasser1..4` (open water,
4 animation frames), `transition1..4` (shoreline pieces, 4 animation frames).

```
u32 0
u32 tile_count
tile_count x {
    16 bytes   GUID (same GUID in every tile of every file -- a format/type id)
    u32 width  (64)
    u32 height (64)
    u32 0
    u32 255
    u32 weight      255 for plain tiles, 32..192 for decorated variants
    width*height x u32 pixel, bytes B,G,R,x (no alpha)
}
```

The `weight` is very likely a random-selection weight for scattering tile variants. Still to
be confirmed against the map generator.

The 14 transition tiles are edge and corner pieces between water and land.

## `.dvf` bitmap fonts

10 files. The game opens five of them, at startup (`00486cc0`): `dv7pts2`, `dv10pt`, `dv14pt`,
`dv18pt`, `dv10pta`. `8x8`, `dv7pts`, `dv8pt`, `dv8pta` and `dv8ptc` are never opened (C: the
loader has exactly these five call sites and no pointer to it exists, and no exe, German/English
`AN.exe`, French `AN.exe` or Gold `dvge.exe`, contains the other names).

```
char[4] "tnof"    (the little-endian u32 0x666f6e74, "font"; anything else: the loader throws)
u32 glyph_count
u32 height        (all glyphs share it)
u32 baseline      (not read by the loader)
glyph_count x { u32 char_code (cp1252), u32 width, u32 data_off (absolute), u32 flags }
glyph data: width*height bytes, row-major, 1 byte per pixel = coverage 0..255
```

Some fonts are 1-bit (0/255), others anti-aliased. Most decorative fonts have upper case only.
`flags` is 0x20000 in the German files and 0xCCCCCCCC in the English / French 222-glyph files
(I: uninitialised memory of the tool that wrote them); nothing reads it.

### Loading (C, `00488c60`; French `AN.exe` `00487bf0` and Gold `004959f0` the same)

- The font keeps a **256-entry table** indexed by the low byte of the character code, empty at
  the start. The glyph directory is read in file order; for every record the loader stores the
  code, the width and the header's height, and **sets the table entry of that code to this
  record, unconditionally**. So when a file holds a code more than once, **the last copy in file
  order is the one the game uses**; the earlier copies stay loaded but nothing can reach them.
  (Store at `00488db8..00488dbf`, inside the per-glyph loop, no test of the old entry.)
- The pixel data is read as one block of sum(width x height) bytes from the position right
  after the directory (16 + 16 x glyph_count). Glyph *i*'s pixels start at the sum of width x
  height of glyphs 0 .. *i*-1, in file order, duplicates included. `data_off` and `flags` are
  not read. In every shipped file (all ten fonts of the German, English, French and Gold
  editions) `data_off` equals that position anyway, so a reader may use either.
- Only the low byte of a code counts (no file has a code above 0xFF).

### Glyph lookup (C, `00488ec0`)

The font's lookup method (slot 1 of its virtual table `004a6bfc`) is the only way from a text
byte to a glyph; drawing and measuring both pass each text byte sign-extended (bytes from 0x80
up arrive as negative numbers, which matters only for step 3).

1. The table entry of the byte.
2. If it is empty, a substitute: `ä` -> `Ä` (0xE4 -> 0xC4), `ö` -> `Ö` (0xF6 -> 0xD6), `ü` -> `Ü`
   (0xFC -> 0xDC), `'` (0x27) and `` ` `` (0x60) -> `´` (0xB4); any other byte stays itself. The
   table entry of the result.
3. If that is empty too: the C runtime's `islower` / `toupper` on the result. The game never
   changes the C runtime locale (nothing in the exe writes the locale handle, the character-type
   table pointer or the multibyte maximum), so these are the plain "C" locale versions: only
   `a`..`z` become `A`..`Z`. Every other value, including every byte from 0x80 up, comes back
   unchanged and finds the same empty entry. The table entry of the upper-case letter.
4. Otherwise the byte has no glyph.

So a missing `é` or `à` is not drawn as `É` / `À`: above 0x7F only `ä ö ü` have a fallback.

### Per-font spacing fields (C, constructor `00488bc0`, startup `00486cc0`)

A font object carries three numbers besides its glyphs: the **letter spacing** (default 1), the
**space width** (default "none") and the **fixed advance** (default "none"). Right after loading,
the startup code changes two fonts and nothing else ever writes these fields (no setter exists in
the font's virtual table; every write to them in the exe is at `0048719d`, `004871a3` and
`00487212`; the French `AN.exe` and Gold `dvge.exe` set the same values):

| font | letter spacing | space width | fixed advance | so a space is drawn / measured as |
|---|---|---|---|---|
| `dv7pts2` | **0** | **4** | none | 4 / 4 |
| `dv10pt` | 1 | none (`E` width) | none | `E` / `E` + 1 |
| `dv14pt` | 1 | none (`E` width) | none | `E` / `E` + 1 |
| `dv18pt` | 1 | none (`E` width) | none | `E` / `E` + 1 |
| `dv10pta` | 1 | none (`E` width) | **7** | `E` / 8 |

`E` widths (data): German `dv10pt` 8, `dv14pt` 11, `dv18pt` 15, `dv10pta` 6; English / French
`dv10pt` 7, `dv14pt` 10, `dv18pt` 12, `dv10pta` 7 (Gold = German). No font file has a glyph for
the space (0x20), so a space always takes the "no glyph" path below.

### Drawing (C, `0048ffe0`)

The pen starts at the text's x; every glyph is drawn with the top of its box at the text's y.
For each byte up to the terminating zero:

- **glyph found:** drawn at the pen; pen += letter spacing + (the font's fixed advance if it has
  one, else the glyph's width). With the fixed advance the glyph stays at the left of its cell
  (the `dv10pta` digits are 3 to 6 px wide in 8-px cells);
- **no glyph** (the space, or any byte the lookup above does not resolve): nothing drawn;
  pen += the font's space width if it has one, else the width of the font's `E` glyph. No letter
  spacing and no fixed advance is added. (The `E` width comes from a lookup whose result is not
  tested; every font has an `E`, so this never matters.)

### Measuring (C, `00488f90`)

Used for alignment, centring, word wrap and the measured boxes of labels. Width and height
start at 0. For each byte:

- **space (0x20):** if the font has an `E` glyph: width += letter spacing + (the fixed advance if
  the font has one, else the space width if it has one, else the `E` width); height = max(height,
  `E` height). Without an `E` glyph a space adds nothing.
- **any other byte:** the lookup above; found: width += letter spacing + (fixed advance or glyph
  width), height = max(height, glyph height); not found: nothing.

Consequences:

- **The last letter spacing is not taken off**: the loop adds spacing + advance for every glyph,
  the last one included (`00489099` ends the loop with no correction). With spacing 1, "AB"
  measures width(A) + width(B) + 2, one more than the ink spans.
- A measured space is one letter spacing wider than a drawn one (except `dv10pta`, where a drawn
  space is the `E` width but a measured one 8).
- A byte without a glyph is measured as nothing but drawn as a space-wide gap; a text after it is
  drawn further right than its measured box (and clipped, see "Clipping" below).
- The height is the font's height (all glyphs share it) as soon as one glyph or a space was
  counted, else 0 (an empty text, or one made only of bytes without a glyph).

Bytes without a glyph in the game's own texts: German `dv14pt` and `dv18pt` have no `´`, so the
apostrophe of `#151 "Women's End"`, `#154`, `#155`, `#158` (town names) and `#200 "Weiter
geht's!"` has no glyph in those two fonts (a gap when drawn, nothing when measured). Every other
byte of `DV.tdb`, `Mentor.tdb` and `Addon.tdb` has a glyph in all five fonts of its edition
(checked for the German, English, French and Gold files).

### The English / French 222-glyph fonts: duplicate codes

`dv7pts2`, `dv10pt`, `dv10pta`, `dv14pt` and `dv18pt` of the English edition (the French edition
has the same files) hold 222 glyphs in roughly the order of DOS code page 850 from 0x21 up, with
the codes turned into cp1252 (I). Glyphs without a cp1252 character (box-drawing pieces, blocks,
the house and square symbols, the dotless i, the double low line) were given substitute codes,
and `å` is stored twice, so eight codes occur more than once, at the same file indexes (0-based)
in all five fonts. `Ê` (0xCA) has no glyph at all. The game shows the **last** copy:

| code | copies (file index) | shown copy | shown copy differs from the first copy in |
|---|---|---|---|
| `+` 0x2B | 10, 155, 156, 159, 160, 163, 165, 168, 169, 174, 178, 185 | 185 | `dv10pt` (width 4 -> 5), `dv10pta`, `dv14pt` (7 -> 8), `dv18pt` |
| `-` 0x2D | 12, 161, 162, 164, 170, 171, 173, 207 | 207 | `dv10pt`, `dv14pt` (6 -> 7), `dv18pt` |
| `=` 0x3D | 28, 209 | 209 | `dv10pt`, `dv14pt`, `dv18pt` |
| `_` 0x5F | 62, 187 | 187 | `dv10pt`, `dv14pt`, `dv18pt` |
| `i` 0x69 | 72, 181 | 181 | `dv10pt` (4 -> 3), `dv10pta` (1 -> 2) |
| `¦` 0xA6 | 94, 144, 145, 146, 147, 148, 153, 154, 172, 186, 188, 221 | 221 | `dv10pta` (1 -> 2), `dv18pt` |
| `¯` 0xAF | 190, 205 | 205 | `dv10pt`, `dv10pta`, `dv18pt` |
| `å` 0xE5 | 101, 102 | 102 | `dv10pt`, `dv10pta` (5 -> 6), `dv14pt`, `dv18pt` (17 -> 16) |

Widths in brackets where they change; otherwise only the pixels differ (slightly shifted or
re-drawn strokes of the same character). In `dv7pts2` every copy is identical to the first. The
German fonts have no duplicate codes; the unused German / English `8x8.dvf` holds `x` and `2`
twice.

## Text layout in the widgets (C)

How the user interface places a text: in a box (labels, text buttons, list rows, the money
counter, the message-box text), at a point (most side-panel labels), word-wrapped (`DVText`) or
in an edit field. All of them use the measured width and height above.

### Box alignment (C, `DVButton` constructor `004148b0`, `00414a60`)

A text widget is given an inclusive rectangle (x1,y1)-(x2,y2) and alignment codes: horizontal 0
left, 1 centre, 2 right; vertical 3 top, 4 middle, 5 bottom. With the box size W = x2 - x1 + 1,
H = y2 - y1 + 1 and the measured text width w and height h, the text is drawn at (x1 + dx,
y1 + dy):

| code | dx / dy |
|---|---|
| left / top | 0 |
| centre / middle | (W - w) / 2, **truncated toward zero** (signed: a text wider than its box gets a negative offset rounded toward 0) |
| right / bottom | W - w (so the measured box, trailing letter spacing included, ends at x2 + 1) |

The offsets are computed once, when the widget is created (the box at that moment is the one
above; the widget's own rectangle is set to (x1,y1)-(x2,y2) only afterwards). Text buttons, list
rows, the money counter and all labels given a rectangle work this way.

### Clipping (C, `0048b6b0` context, `0048b440` visible rectangle, glyph blit `00490210`)

Every glyph is clipped to the widget's visible rectangle: the widget's rectangle intersected with
its parents', **right and bottom edges exclusive**. For a widget made from (x1,y1)-(x2,y2) that is
x1 <= x < x2, y1 <= y < y2: the box's last column and last row are **not drawn**. So a text wider
than its box is cut at x2; a bottom-aligned text loses its last pixel row. List rows are one row taller than the font
(front-end.md 1.4: 14-px rows at spacing 1.0, 16-px at 1.2 for `dv7pts2`), so a top-aligned
row keeps the whole glyph. `DVText` and edit fields
keep their full inclusive rectangle (their rectangle is never reset, so they clip at x2 + 1,
y2 + 1). The French `AN.exe` builds its screens with the same rectangles (checked for the graphics
screen's value buttons, French `0042abe0`, the same code as German `0042afc0`), so its longer texts
are cut the same way: "Activer" in the 46-px "Alpha-Schatten" value box shows only its last 46 px.

### Labels at a point (C, `00416be0`)

The side panel creates most labels at a point (x, y) instead of a rectangle: the box is then the
text's own measured extent, (x, y)-(x + w, y + h), handed to the box rule above. So W = w + 1 and
H = h + 1, and the alignment codes nearly do nothing:

| code | text drawn at |
|---|---|
| left, centre | x |
| right | **x + 1** |
| top, middle | y |
| bottom | **y + 1** |

The visible rectangle is x .. x + w - 1, y .. y + h - 1, so a right- or bottom-aligned point label
loses its last column or row. A point label never ends at x: columns of numbers are lined up by
the format (`%5d` pads with spaces, 4 px each in `dv7pts2`; side-panel.md 5.4).

### Word wrap (C, `DVText` `00425fc0`, line breaker `004261b0`, drawing `004262d0`)

A wrapped text is given a rectangle; its width W = x2 - x1 + 1 is the wrap width. Lines are built
from the text in order:

1. Copy bytes into the line up to a space, a line feed (0x0A) or the end. A space or line feed
   that ends the word is consumed and put into the line **as a space**, so every word carries one
   trailing space (also before a line feed). Another space right after it starts an empty word
   (each extra space is a word of its own). A carriage return is an ordinary byte (no glyph).
2. Measure the whole line so far, trailing space included. If measured width + 1 > W and the line
   has more than one word, the last word (with its separator) goes back to the text and the line
   ends before it; a line with only one word keeps it however long it is.
3. Otherwise the line also ends after a line feed or at the end of the text; else continue at 1.

So a word fits while measure(line with the word and its trailing space) + 1 <= W. Lines keep their
trailing space (drawn as a gap). Two line feeds in a row give a line holding a single space. The
line pitch is the largest measured line height + 1 (the font height + 1: 14 px for `dv7pts2`,
24 for German `dv18pt`, 20 for English `dv18pt`). Every line is drawn left-aligned at x1, the
first with its top at y1. The default colour is white.

Uses: the side-panel descriptions and explanations (all `dv7pts2`), the "are you sure" questions
(front-end.md 1.8, `dv18pt`) and the briefing text (front-end.md 3.6, wrapped like this, then put
into a list box).

### Edit fields (C, `DVEdit` `004211b0`, `004213b0`, key handler `00421550`, `00421740`)

Aligned like a box, with two differences: an empty field is measured as the text "A", and the
offsets computed when the field is **created** use x2 - x1 and y2 - y1 (one less than the box
rule); every later change of the text (typing, deleting, setting it) recomputes them with
x2 - x1 + 1 and y2 - y1 + 1. A centred field's text therefore moves by at most one pixel after the
first key. The **caret** is a character appended to the drawn text while the field has the
focus: `_` (0x5F) or a space, alternating on the wall clock (the space for about 200 ms, then `_`
until 400 ms, then over); it is not part of the alignment, so the text does not move.

### Fonts in use (C)

| font | used for |
|---|---|
| `dv7pts2` | list boxes (load / save, missions, sessions, chat log, side-panel lists, town list), briefing text, edit fields, message-box text, version label, almost every side-panel text, in-game message lines (at (20, 12 + 20 n), no shadow, `00443ee0`) |
| `dv10pt` | message-box buttons, side-panel page titles and headings, tooltips (white over a black copy at (+2, +2), `004143f0`), the town-name dialog |
| `dv14pt` | most menu buttons, labels and values, briefing title |
| `dv18pt` | screen titles, main-menu buttons, the "are you sure" questions, big percentages in the side panel |
| `dv10pta` | only the money counter (side-panel.md 3.6) |

### Our build

`src/formats/text-layout.ts` holds these rules without the DOM (lookup, drawn advance, measured
width and height, word wrap, box and point alignment, the per-font fields); the menu font
(`frontend/assets.ts` `MenuFont`) and the panel font (`ui-assets.ts` `BitmapFont`) both use it,
drawing and measuring separately. The five files the original never opens (`8x8`, `dv7pts`,
`dv8pt`, `dv8pta`, `dv8ptc`; our client loads them but draws nothing with them) get the defaults
(spacing 1, space = `E` width). Our own texts (i18n, Unicode) are turned into bytes before the lookup: cp1252
characters keep their code (other characters have no glyph), and a few characters are drawn and
measured as a look-alike when the font has no glyph for them (`×` x, `–` `—` `•` `·` -,
`„` `“` `”` ", `’` `‘` ', `…` .); the game's own texts contain none of them, so this changes
nothing the original shows.

## `.tdb` string tables

`DV.tdb` (325 UI strings), `Mentor.tdb` (82 advisor lines, matching the WAVs in
`SOUND/mentor/NNN.wav`).

```
repeat to EOF: u32 id, u32 byte_len (including the NUL), byte_len bytes cp1252 text
```

The GOG build is the German text set.

**Gold Edition:** `dvge.exe` sizes the table for 331 strings and loads `Addon.tdb` (ids 325..330:
"Addon:", "Addon Kampagnen", fishing and boarding texts) into the same table right after
`DV.tdb`, in every game. See [addon.md](addon.md) 5.
