# Editions, add-on and patches of Die Völker / Alien Nations (1999)

Notes for deciding which data and which executable the rebuild follows. Not about the sequel
"Die Völker 2" / "The Nations" (2000/2001), whose own "Gold Edition" and "Bonus Pack" are a
different game.

## Releases (web research, sources at the end)

| release | date | content |
|---|---|---|
| Die Völker / Alien Nations | May 1999 | base game: 3 campaigns x 10 missions, 5 tutorials, free play |
| Mission pack ("Missionspack", the add-on) | Sept 1999 | 3 new **add-on campaigns** set in a tropical island world, a new difficulty level, saving in multiplayer, new buildings **harbour** and **shipyard**, ships (transport ships, fishing boats, sea combat units) |
| Gold Edition | Oct 2000 | base game + mission pack on one disc |
| Mission pack, other countries | 1999 / 2000 | MobyGames (game 2278, "Alien Nations: Mission Pack") lists three releases: **Germany** 1999 (JoWooD Productions Software GmbH), **United States** 1999 ("Alien Nations: Mission Pack", JoWooD Productions Software AG; no product code listed, language not stated) and **Russia** 18 Sep 2000 ("Okean Elfov (Zateryannyj Mir 2)", 1C Company / Snowball.ru, localized by Snowball.ru). No French release and no other-language Gold Edition listed. Whether the US release had English texts is not confirmed (no copy, box or review checked) |
| GOG.com | 2009, Galaxy builds "2.05" (2017) and "2.05 Hotfix" (2018) | base game only, `Bin/AN.exe`; no add-on files |

Patches listed on patches-scrolls.com (cumulative): German 1.6 (digital download), German 2.05
(`voelk205.zip`), **mission pack 3.03** (`dvmp3_03.zip`) and **Gold Edition 3.03**
(`dvgld303.zip`), plus a map editor (English, needs 2.02; that one may belong to the sequel and
must be checked). A fan launcher states "v2.05 / Gold Edition v3.03" as the latest versions.

## What the two editions contain (checked file by file)

GOG (default install `C:\GOG Games\Alien Nations`): `Bin/AN.exe` (745,472 bytes; version resource 1.0.0.1;
ReadMe says "V5.0"), base data only.

Gold Edition (an installed copy): `bin/dvge.exe` (798,720 bytes, file date March 2001, same
version resource 1.0.0.1, contains the strings `GOLD`, `VölkerGold.ini`, `addon.odb/.wdb/.od/.gd/.tdb`)
and, in addition to the base data:

- `AmazonsAO.mdb`, `PimmonsAO.mdb`, `SajikisAO.mdb` (10 missions each) with `<Race><n>AO.dvm`
  maps, plus `Amazon9AAO.dvm` and `AmazonAO1.dvm`; `InfiniteAO.mdb` (add-on free play)
- `Addon.gd` (31 MB of sprites), `Addon.od`, `Addon.odb`, `addon.wdb`, `Addon.tdb` (strings such as
  "Addon Kampagnen", fishing and boarding/unloading job texts)
- per race `AO.idb` (more inventions than `DV.idb`)
- `Intro2.avi`, `mainmenu.ic`

Base files that differ between the two installs: `dv.odb`, `mainmenu.gd` (add-on menu art), the
race `interface.gd` files, `Amazons.mdb`, `Infinite.mdb`, `Tutorial1.dvm`. Identical: `dv.gd`,
`dv.OD`, `DV.tdb`, `Mentor.tdb`, `dv.wdb`, `Pimmons.mdb`, `Sajikis.mdb`, `Tutorials.mdb`, the
`DV.idb` files and the terrain sets.

**Patch level.** The Gold Edition service pack 3.03 (`DieVölkerGold_ServicePack_3_03.exe`, a
"PatchIt" self-installer from Jan 2000 that carries whole replacement files: `bin\dvge.exe`
794,624 bytes, `data\pimmonsao.mdb`, `data\sajikisao.mdb`) was compared with the install: both
mission files are byte-identical to the installed ones, and the installed `dvge.exe` (798,720
bytes, March 2001) is a later build than the one in the patch. The install is therefore at 3.03
or newer and is the reference for the add-on. The patch readme lists the fixes: crash when
loading saves of the original campaigns, Sajiki missions "Gefährlicher Botengang" and
"Insel-Beschlagnahmung", Pimmons "Rettungsversuch" ending early, finished missions not unlocking.

## GOG language editions (German, English, French; checked file by file)

GOG ships the base game per language (same GOG build id; no add-on in any of them). Compared with
the German install:

| file(s) | English | French |
|---|---|---|
| `Bin/AN.exe` | **identical** to the German exe (Aug 2000 build): every spec here applies | **a different, later build** (Dec 2001; `.text` 8 KB smaller). Matched against the German exe: about 1,840 functions identical, about 220 changed, about 400 per side unpaired (among them AI tactics such as `HuntsmenRush`, `SmallAttacks`, `TacticSix` and `FloodMap`). Analysed: a **recompile of the same source**, with **no gameplay, AI, UI or save-format difference** found and no quirk fixed; every spec here applies (details below) |
| `dv.odb` | object **names** only; every rule field identical | the same |
| mission files (`*.mdb`) | **title and briefing** only; maps, goals, setup identical | the same |
| `DV.tdb`, `Mentor.tdb`, race `DV.idb` | translated texts | translated texts |
| fonts (`dv*.dvf`) | larger files (more glyphs) | the same as English |
| `dv.gd` (world sprites, portraits) | 297 entries differ, all visible ones on the **Amazons**: every unit animation (282 entries, 18 unit types) and 14 unit portraits wear tops (the German Amazons are topless). Missing: the policewoman's strike frames `POLIZIST\ST0..7` and the scout's idle frames `SPAEHERIN\ID0..6`; added: `POLIZIST\WO0..7` | **identical to the English `dv.gd`** |
| `dv.OD` | matches its `dv.gd`: frame offsets of 8 dressed Amazon units, no strike animation for the policewoman (slots 8..15 empty), no idle animation for the scout | **the German `dv.OD`**: it names the 15 frames its own `dv.gd` lacks (`POLIZIST\ST*`, `SPAEHERIN\ID*`); those animations have no picture in the French original |
| race `interface.gd` | good 8 icon `RS\MI\MADEN` (and its bubble): a **lollipop** ("Lollipop maggots") instead of the cigar ("Zigarillos"); other entries re-stored with identical pixels | identical to German (cigar, "Cigares") |
| `mainmenu.gd` | menu pictures with text (race names, race selection, loading screen, Sajiki briefing) | the same pictures, French text |
| videos, advisor speech (`Sound/mentor`) | English | French |
| other | race folders `Amazons` / `Pimons` / `Sajiki` (German: upper case) | the same; no `8x8.dvf`, `dv7pts.dvf`, `db.gdb`, `Sajiki.mdb` (unused by the rebuild) |

Consequence for the HD UI pack (`hd/`, keyed by archive, name, frame and stored length, each image
checked against the pixels it was made from, `ui/side-panel.md` 10): the 14 dressed Amazon
portraits and the English lollipop icon have the same stored length as their German counterparts,
so a key alone would have given them the German images (topless portraits, cigar); the checksum
prevents that. Since December 2026 the pack also holds images made from the English pictures
(menu texts, the lollipop as a tagged variant), which the French edition shares: its menu text
pictures are pixel-identical to the English ones. The dressed portraits have none, because the
client never takes portraits from the pack.

### French executable (Dec 2001 build)

Compared function by function with the German/English exe (instruction level, with the
unpaired functions paired up by hand through vtables and call graphs; the AI tactics all have a
French twin). Result:

- **Gameplay and simulation: no difference found.** Economy, jobs, combat target choice, AI
  strategies and officers, territory, pathfinding helpers and goals use the same conditions,
  constants and `rand()` draws in the same order. `rand()` itself is identical.
- **Quirks: none fixed.** Every function cited next to a documented quirk or original bug in
  these specs is identical or behaves identically in the French build.
- **UI and input: no difference found** (cursor rule, side-panel buttons, map clicks).
- **Saves:** the save code writes the same byte stream.
- **What does differ:** the settings file is `AlienNations_fra.ini` instead of
  `AlienNations_usa.ini` (same keys, in the Windows folder); a different compiler/runtime setup
  (identical template code merged, different inlining and code layout, an older C-runtime heap
  set-up). None of this is visible in play.

The rebuild therefore needs no French-exe mode; the French install differs only in its data
files (table above).

## Consequences for the rebuild

The Gold executable's file handling, add-on maps, island generator, add-on menus and the full
GOG/Gold difference list are specified in [../formats/addon.md](../formats/addon.md); the add-on
gameplay in [addon.md](addon.md).

- The specs in `docs/` were read from the GOG `AN.exe`. The Gold executable must be analysed
  as well (behaviour of ships, harbour, shipyard, fishing, transport, the add-on research tree,
  the add-on menus), ideally at patch level 3.03.
- The server should accept either install. File names differ in case between them (`Data` /
  `data`, `AMAZONS` / `Amazons`, `PIMONS` / `Pimons`), so lookups must be case-insensitive.
- Base-game rules where `dv.odb` differs: decide per field which version to follow (the patched
  Gold data is the latest).

## Sources

- https://de.wikipedia.org/wiki/Die_Völker (mission pack and Gold Edition contents and dates)
- https://www.pcgamingwiki.com/wiki/Alien_Nations
- https://www.mobygames.com/game/2278/alien-nations-mission-pack/releases/ (release list, read December 2026)
- https://www.gog.com/en/game/alien_nations , https://www.gogdb.org/product/1207658717
- https://www.patches-scrolls.com/alien_nations.php (patch list)
- https://www.gamepressure.com/download/alien-nations-ready2play-launcher-v5112023-mod/z514e6e
