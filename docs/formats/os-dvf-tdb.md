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

### Drawing (C, `0048ffe0`)

The pen starts at the text's x. For each byte up to the terminating zero:

- **glyph found:** drawn at the pen; pen += letter spacing + (the font's fixed advance if it has
  one, else the glyph's width);
- **no glyph** (the space, which no font has a glyph for, or any byte the lookup above does not
  resolve): nothing drawn; pen += the font's space width if it has one, else the width of the
  font's `E` glyph. No letter spacing and no fixed advance is added.

### Measuring (C, `00488f90`)

Used for alignment, centring and the widgets' measured boxes. Width and height start at 0. For
each byte:

- **space (0x20):** if the font has an `E` glyph: width += letter spacing + (the fixed advance if
  the font has one, else the space width if it has one, else the `E` width); height = max(height,
  `E` height). Without an `E` glyph a space adds nothing.
- **any other byte:** the lookup above; found: width += letter spacing + (fixed advance or glyph
  width), height = max(height, glyph height); not found: nothing.

So a measured space is one letter spacing wider than a drawn one, and a byte without a glyph is
measured as nothing but drawn as a space-wide gap. Letter spacing 1, no space width and no fixed
advance are the defaults (font constructor `00488bc0`); `dv7pts2` has letter spacing 0 and space
width 4, `dv10pta` the fixed advance 7 (`00486cc0`; table in [side-panel.md](../ui/side-panel.md)
3.3).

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
