# Roadmap and later ideas

## Now (faithful rebuild)

- Gold Edition add-on: island campaigns, harbour, shipyard, ships, fishing, sea combat,
  add-on research, add-on menus (analysis of `dvge.exe` in progress, see `game/editions.md`)
- HD UI pack: menus and side panels upscaled (Real-ESRGAN animevideov3 x4), icons with xBR x4 +
  unsharp; built with `tools/hdpack`, setting "HD-Grafik" (Alle / Teilweise / Aus) in the graphics settings
- Docker image for NAS / Unraid hosting (mount the game folder, and the GOG `Bin/music` folder as
  `--music` for a Gold Edition install, whose music was on the CD)

## Enhanced Edition (player's choice; Classic stays the faithful rebuild)

The game has two editions, chosen on the first screen the client shows (edition screen, our
addition, `ui/front-end.md` 3.14):

- **Classic** (German "Klassisch", French "Classique"): the faithful rebuild. Its rules reproduce
  the original 1999 game exactly, quirks included; nothing in this section changes it.
- **Enhanced Edition** (the same name in every language, maintainer's choice): a fixed and rebalanced
  edition. Its rule changes and its smarter computer player are designed in
  `game/enhanced-edition.md`; until they are built it plays like Classic apart from the comfort
  options below. Built so far (December 2026): peace time (R1, snapshot version 28), 4 food per
  crop (R3), selections of up to 100 units with a scrolled group page (R4), map types Seen /
  Binnenmeer / Küsten for free play and multiplayer, with ships on a Gold install (R2), the
  smarter computer player (section 2) with a difficulty setting Leicht / Mittel / Schwer for free
  play and multiplayer (2.12, snapshot version 29).

The names live in one place (`editionName` in `src/client/edition.ts`, texts in `i18n.ts`). The
HD UI pack is available in both editions (graphics settings, unchanged).

**The switch.**
- Edition screen at every page load, before the main menu; the main menu's "Spiel verlassen"
  returns to it and the old quit is its third, smaller button. The last choice is remembered
  (localStorage `an.edition`) only to mark it. Developer mode (`?c=`, `?dev`) has no edition
  screen: Classic, or the Enhanced Edition with `?edition=enhanced`.
- Engine: `WorldSetup.edition` (default `'classic'`), readonly `World.edition`, written in the
  snapshot (version 27; older snapshots restore as Classic) and mixed into `hash()` only when
  enhanced, so Classic hashes are unchanged. Enhanced rules test `w.edition === 'enhanced'`
  where they apply.
- Saves: `SaveGame.edition` (absent = Classic), kept by export and import. The load, save, delete
  and export lists show only the saves of the edition in use; a save always loads with its own
  edition. Autosave and quicksave have one slot per edition (Classic `autosave` / `quicksave` as
  before, Enhanced `autosave.enhanced` / `quicksave.enhanced`). Importing a save of the other
  edition stores it and says where it is listed.
- Campaign progress per edition: Classic keeps `an.progress.<campaign>` (existing progress stays
  there), the Enhanced Edition uses `an.enhanced.progress.<campaign>`.
- Multiplayer: the host's edition is part of the setup (`GameSetup.edition`, stated by the server
  for every session, carried by the start message), so every peer builds a world of that
  edition; clients list and join only sessions of their own edition
  (`architecture/multiplayer.md` "Editions"). The protocol has no version number to bump.

**What moved into the Enhanced Edition: the comfort options.** They are stored settings, all off
by default in the Enhanced Edition too (maintainer decision: they need more work first)
(`src/client/frontend/settings.ts`: `selectionRings`, `smoothMovement`, `cursorHints`,
`advisorQueue`, `smoothTerrain`, `silhouettes`); they change only the client's presentation, never the
simulation. Players switch them in Einstellungen -> "Erweitert" (main menu and in-game options;
`FrontEndApp.enhanced` in `src/client/frontend/app.ts`), which exists only in the Enhanced
Edition: Auswahlringe, Flüssige Bewegung, Cursor-Hinweise, Berater-Warteschlange, Glattes
Gelände, Silhouetten, each Ein/Aus, with a note that they differ from the original and Aus = the original.
They are stored in localStorage `an.settings`. Every reader asks `comfortOn(key)` (settings.ts),
which applies the edition: in Classic every comfort option counts as off whatever is stored. The
running game re-reads them within a second (`main.ts`, `overlay.ts`), so a change applies on
resuming the game (the advisor player switches at the next line it gets while idle).

**Edition art.** In the Enhanced Edition a menu picture can be replaced by edition art, whatever
the HD setting; Classic never uses it. An optional `"enhanced"` map in `hd/manifest.json`, key
`"<archive>|<name>|<frame>"`, value `{ "de": file, "en": file, "fr": file, "*": file }` (the
language of the player's game data, "*" = any), files under `hd/enhanced/`; format and rules in
`ui/side-panel.md` 10 "Edition art". Ships (December 2026): the main-menu picture with a plank
"Enhanced Edition" (in every language, maintainer's choice) mounted on the board's lower edge
under the title. The nailed-on paper scrap "Open" at the board's top left (so the board reads
"Open Alien Nations") is an overlay shown in both editions (`ui/side-panel.md` 10 "Overlays").
*Put aside:* a sharper title (kept original for its nostalgia).

Ideas (Enhanced Edition only):

- Stronger computer opponents: AI tuning (wood shortage of big AI towns, porter gangs, outpost
  garrisons, smarter armies) and difficulty levels; built, `game/enhanced-edition.md` 2 (the
  levels in 2.12, to be retuned after play tests)
- Bigger multiplayer: up to 8 players and computer opponents in total (needs more races or
  several towns per race in one game, larger start-position lists, lobby and HUD changes)
- **To do: a use for late-game gold.** Every nation piles up gold once research is done
  (buildings cost no gold; units are the only big expense), the computer players hundreds of
  thousands, already in the original. Idea: a way to buy limited goods such as stone in the late
  game, beyond the original's market (a trading function or building). Needs ideas, to be asked
  around in the community first. Until then the gold stays as it is. The difficulty "Schwer"
  recruits more (one more offence head per 20,000 gold, enhanced-edition.md 2.12), but measured it
  spends only 0..5 % of the pile: the soldiers it adds cost little against it.
- Research page: the clear faults are fixed in the Enhanced Edition (`game/enhanced-edition.md`
  D2: stop quirk, toggle stall, orphaned marks, stale list, library price). *Still ideas:*
  direct switching between projects without a stop (the old one keeps its progress), and maybe
  letting two towns research one invention together
- Loading (both editions, our addition; not built, maintainer decision December 2026): measurements
  and a design in `architecture/preload.md`. Preloading all data (150-200 MB) on a startup screen
  with a progress bar was judged too much over the internet; today's lazy loading is fast on a LAN.
  Kept for later: the startup screen's bar design "A" (the menu's volume slider on the loading
  picture), and the smaller fix for the short pop-ins over the internet: fetching the race's
  building and unit sprites in the background after the mission start
- Quality-of-life options that the original lacks
- Smooth unit movement: constant-speed interpolation between cells instead of the original's
  stepwise "hiccup" walk (Classic reproduces the original cadence). *Exists:* setting
  `smoothMovement`
- Selection rings under selected objects instead of the original's blue tint. *Exists:*
  setting `selectionRings` (`rendering/objects.md` 7.3). *Done December 2026* (maintainer's
  request before the comfort options are recommended): each ring lies on the ground under its
  object, centred on the footprint as drawn (a unit's feet, a building's footprint, scaled to
  it) at every zoom, mid-step and with smooth movement, drawn under every object, in the colour
  of the object's nation (Amazons red, Pimmons blue, Sajiki gold; off-white for animals and
  nature); the blue tint is off while rings are on. Before, the ring sat half a cell below
  every unit and on a building's front corner, in one pale yellow, with the tint on top
- Smoother terrain: full 8-bit tile colour with bilinear/mipmap filtering instead of the original
  software renderer's 4-bit texels, nearest texel and 5-6-5 truncation; same brightness (tile x
  g / 256), so smoother but not brighter. *Exists:* setting `smoothTerrain` ("Glattes Gelände")
- Unit silhouettes (maintainer's request, December 2026: attack enemies behind buildings, find
  "lost" workers in forests): the part of a unit hidden behind a building or a nature object shows
  over it as a see-through shape in its nation colour, only on the covered pixels; not behind other
  units, animals or effects, and shadows count for nothing. Drawn on the GPU each frame from the
  existing sprites (depth and stencil passes), no extra pictures. Clicks needed no change: units
  already outrank buildings and trees whatever stands in front (`rendering/objects.md` 8).
  *Exists:* setting `silhouettes` ("Silhouetten", `rendering/objects.md` 15)
- HD game sprites: the ~18,000 frames of dv.gd (units, buildings, nature, effects) upscaled too;
  needs a per-category look test (which method suits units vs. buildings vs. effects), ~40 min per
  pass with animevideov3 at 2x, ~60-80 MB as WebP
- Smarter advisor. *Exists:* the setting "Advisor: queue lines" (`advisorQueue`) swaps the
  original's voice player (a queued line gets one frame, a burst is heard as its first line only,
  docs/ui/side-panel.md 1.1.2) for a real pending queue: each queued line plays when the previous
  voice ends, unqueued lines are still dropped while a voice plays, and a client-side guard keeps
  a line from repeating within 60 s (except lines 1, 10, 13, 79, 80); `AdvisorQueue` in
  `src/client/advisor-voice.ts`. Only playback differs: the simulation's filter (120 s per-line
  cooldowns, arming, line 28 unreachable, line 80 only at the end of a collapse) is the same
  either way. Classic keeps the original's behaviour exactly. *Still ideas:* a length limit
  (2-3 lines), stale lines expiring after a few seconds, the most important line winning a burst,
  and optionally enabling the lines the original made unreachable (e.g. #28 "unzufrieden")

## Decided

- Computer opponents also run in multiplayer games (the original had none there); deterministic,
  lockstep-safe.
