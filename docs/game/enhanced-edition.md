# Enhanced Edition (design spec)

Status: **implemented, December 2026** (spec and "Our build" notes per item). Everything in
sections 1 and 2 is built: R1 peace time, R2 map types, R3 food, R4 selections, and the computer
player's economy, planner, expansion and research (2.5..2.8), military and diplomacy (2.9,
2.10), the add-on items (2.11) and the difficulty setting (2.12), measured with the benchmark of
section 4. Open balance questions are listed at the items.
This is our own design, not a description of the original. Classic (the faithful rebuild) is
specified everywhere else in `docs/` and is never changed by anything here.

Related: `docs/roadmap.md` (the edition switch, comfort options, idea list),
`docs/game/ai-diplomacy-trade.md` (the original computer player, cited as ADT),
`docs/architecture/integration-ai.md` (our AI build and its audits, cited as IA),
`docs/game/addon.md` 8 (the add-on computer navy).

## 0. Principles

1. **Two editions, one engine.** The edition is part of the world (`World.edition`, saved,
   hashed, sent to every multiplayer peer). Every enhanced rule tests it at the place it
   applies; Classic code paths stay as they are and keep their tests.
2. **Deterministic.** Enhanced rules and the enhanced computer player run inside the
   simulation, draw randomness only from the world generator, keep all their state in the
   snapshot, and never read display state.
3. **Same tools as a player.** The enhanced computer player acts through the actions a human
   has (2.3): building, training, orders, moves, deactivating, repairing, demolishing,
   patrols, founding, research, market settings, diplomats. It is smarter in deciding, not
   richer. The computer-player rules of Classic (ADT 1.14: happiness fixed at 100, criminal
   divisor 36, the wood, stone and food gifts, free imports, only gang porters haul) stay at
   first; changing them is a balance decision taken from measurements (section 4). The aim is
   the human rules for the computer player too (2.13: the inventory of every computer/human
   difference and the measuring switches; section 4 "Human rules, step 1: measured"). One is gone:
   the original's **wood-to-iron conversion** (ADT 1.8: 2 wood into 1 iron every 150 ticks in
   every town, no mine needed) is not made in the Enhanced Edition (maintainer decision
   2026-12-03); its computer player gets iron from mines and merchants like a player (2.5
   "Iron").
4. **Keep the game simple.** No new units, buildings or screens beyond the options listed
   here. A player who knows the original should recognise everything.
5. **Measured.** Every change to the computer player is checked with the benchmark (section 4):
   long free-play runs, Classic against Enhanced, with numbers for growth and stalls.

## 1. Rule changes for everybody (Enhanced only)

| id | rule | status |
|---|---|---|
| R1 | peace time | implemented (December 2026) |
| R2 | map types for free play and multiplayer | implemented (December 2026), ships with the Gold Edition data |
| R3 | food rebalance | implemented (December 2026): option A |
| R4 | selections of more than 12 units | implemented (December 2026) |
| D2 | research page fixes: stop quirk, toggle stall, orphaned marks, stale list, library price (keeps "stop first" and one town per invention) | implemented (December 2026) |
| D1 | display fix: the needs page's explanation texts in their meaningful order (the original swaps the two lower growth and condition texts and never shows "Dein Volk hungert"; ui/side-panel.md class 8, game/economy.md 5.7) | implemented (December 2026) |

### R1 Peace time

World parameters of free play and of a multiplayer session (the screen with resources and
research level, `ui/front-end.md` 3.7, 3.13.4) get a setting **Friedenszeit** (peace time):
Aus, 5, 15, 30, 60 minutes, default Aus. At normal speed a minute is 600 ticks (10 ticks per
second, `economy.md` 1.2), so 3,000 / 9,000 / 18,000 / 36,000 ticks; game speed changes ticks
per second, not ticks.

While the peace time lasts:

- every pair of nations counts as **not hostile** for every rule that tests hostility (the
  relation values 0 and 1 of ADT 3.1: attack orders, the help rule, guards, outposts and
  towers, the computer player's attack and defence decisions). One function decides it, so
  no system can miss it;
- attack orders on objects of another nation are refused in the command handling (also for
  network peers);
- impacts between nations do not set a relation to war (`combat.md` 5.1 step 6);
- diplomacy works as usual (embassies, offers), so relations can already be agreed.

When it ends, the relations in force apply. The world view shows the remaining time (a countdown
at its top edge in one of the game's own fonts, our text through `t()`), the world-view cursor
shows the arrow instead of the sword for selected fighters (no attack is possible), and the
advisor-style message "Die Friedenszeit ist vorbei" is shown once (no speech: the original has no
recording for it).

Missions keep their own rules: the setting exists only for free play and multiplayer.

*Our build (December 2026):*

- **Setting.** A row "Friedenszeit:" (English "Peace time:", French "Trêve :") in the world
  parameters of free play and of a new multiplayer session, Enhanced Edition only, values "Aus"
  (English "Off", French "Aucune") and "5 min" .. "60 min", one click to the next, default Aus
  (`ui/front-end.md` 3.7). `FreePlayParams.peace` (minutes) goes into the free-play record
  (`Mission.peace`, so a restart keeps it) and, in multiplayer, into the setup (`GameSetup.peace`,
  `architecture/multiplayer.md` "Editions").
- **State.** `WorldSetup.peaceEnd` = minutes x 600 (`peaceTicks`, `TICKS_PER_MINUTE`); the world
  keeps it as `World.peaceEnd` only in the Enhanced Edition (a Classic world sets 0 whatever it is
  given). Peace time lasts while `tick < peaceEnd` (`World.peace()`). Saved from snapshot version
  28 (absent in older saves = none), mixed into the hash only when set, so Classic worlds and
  Enhanced worlds without peace time hash as before.
- **One decision.** `Diplomacy.truce(a, b)`: two different nations (races 0..2) while the peace
  time lasts. `Diplomacy.hostile(a, b)` returns false during a truce, else the relation test of
  ADT 3.1 (combat passes its own relation reading, so Classic results stay bit for bit);
  `Ai.hostile` asks it (attack decision, army run, defence response, and the enhanced computer
  player). Combat's attack check `mayAct` (`combat.md` 2.1) refuses an armed unit acting on
  another nation during a truce (priests healing a peace partner excepted); every attack maker
  asks it first: the player's order, the help rule (`combat.md` 7.2), the guard chooser (8.3),
  the retarget (3.6), the AI's defence and army assignments. Guards and outposts use `hostile`
  for their relation test (`combat.md` 2.2, 9.3).
- **Orders.** `World` command `order`: during a truce the units for which the order would be an
  attack (the attack branch of `units-and-jobs.md` 3.2: an armed unit, not a priest, on a unit or
  building of another nation; saboteurs and warships included) are dropped from the order and do
  nothing; the other units of the selection act as usual (a porter walks to the target). Network
  peers run the same command handling.
- **Impacts.** The impact's step 6 (`combat.md` 5.1) sets no war during a truce (also
  `Diplomacy.onHit`). Diplomats, embassies and offers work as usual.
- **Display.** While it lasts the world view shows the countdown "Friedenszeit m:ss" (English
  "Peace time m:ss", French "Trêve m:ss"; game time, whole seconds rounded up, so it ticks once a
  second at normal speed and goes at the end tick) centred at its top edge in `dv14pt`, white over
  a black copy 2 px lower like the tooltip; the message list starts below it meanwhile
  (`ui/side-panel.md` 1.2, `client/peace-timer.ts`). The side panel is as in Classic (an earlier
  build had the line at the panel's bottom; one timer is enough). When the tick passes the end, the
  message list shows "Die Friedenszeit ist vorbei" once (5 s, no voice; English "The peace time is
  over", French "La trêve est terminée"); loading a save made after the end shows nothing.
- **Cursor.** While it lasts the world-view cursor rule gives the arrow instead of the sword for
  selected fighters (original art only; patrol mode keeps the patrol cursor); the rule runs again
  at the end tick, so the sword appears without a mouse event (`ui/cursors.md` 7.2). Hunters
  can still hunt animals meanwhile and show the arrow too.
- Tests: `test/enhanced-rules.test.ts` (refused order, towers and guards silent until the end
  tick, no help rule, no war from an impact, snapshot round trip, a version-27 save, the setup in
  the record and in the multiplayer start message); `test/enhanced-ui.test.ts` (the countdown's
  text in three languages until the end tick, none in Classic; the cursor during and after the
  peace time).

### R2 Map types

A setting **Kartentyp** in the world parameters (with resources, research level, peace time):

| type | what it is |
|---|---|
| Klassisch | the original generator, unchanged (default) |
| Seen | the original terrain, then several large lakes instead of only the small ponds |
| Binnenmeer | the original terrain, then one large sea in the middle of the map, with a few islands, and a ring of land around it |
| Küsten | the original terrain, then sea along two opposite map edges (the map wraps, so it is one sea band), with a few islands |

Rules:

- The original generator runs first, bit-exact; the map type is a deterministic second pass
  from the same seed (its own generator, not the original's), followed by the shore tiles
  (`terrain-gen.md` step 3's `weg` ring, which the 14 transition tiles need). Start positions and
  nature are placed afterwards by the populator, which already avoids water.
- The map type is stored in the mission record of a save (like the resource setting) so that
  the save rebuilds the same terrain (`world/free-play.ts`).
- **Ships on these maps** need the add-on's rules and art (harbour, shipyard, the four ship
  types), which only a Gold Edition install has. With Gold data a separate setting **Seefahrt**
  (Ja / Nein, default Nein) decides it: with "Seefahrt: Ja" an Enhanced game on Seen / Binnenmeer
  / Küsten runs with the merged add-on rules like an island game, with "Nein" the player walks
  along the coast without ships. "Addon: Ja" stays the original island free play, where ships are
  always on (nobody can be reached without them), so it offers no map type. With a base install
  the map types only change the landscape.

*Our build (December 2026):*

- **Setting.** A row "Kartentyp:" (English "Map type:", French "Type de carte :") in the world
  parameters of free play and of a new multiplayer session, Enhanced Edition only: Klassisch,
  Seen, Binnenmeer, Küsten (English Classic, Lakes, Inland sea, Coasts; French Classique, Lacs,
  Mer intérieure, Côtes), one click to the next, default Klassisch, reset with the other defaults
  (`ui/front-end.md` 3.7, 6.1). `FreePlayParams.mapType` goes into the free-play record
  (`Mission.mapType`, only when not Klassisch, so a Classic record stays as it was) and, in
  multiplayer, into the setup (`GameSetup.mapType`, never sent by a Classic host;
  `architecture/multiplayer.md` "Editions"). `loadMission` drops it for a Classic world.
- **Seefahrt (Gold data).** With "Addon: Nein" and a map type other than Klassisch the next row is
  "Seefahrt:" (English "Seafaring:", French "Navigation :"), the game's own Ja / Nein as in the
  Addon row, default Nein, reset with the other defaults. "Addon: Ja" hides the Kartentyp and
  Seefahrt rows (the island free play; size Klein not offered, as in the original); a base install
  never shows Seefahrt. It is a menu value only (`FreePlayParams.seafaring`): `worldChoice`
  (`client/frontend/freeplay.ts`) turns the rows into the record's two fields, so saves, restarts
  and the multiplayer setup are as before: Addon Ja = add-on record, map type Klassisch (the hidden
  row's value is ignored); Addon Nein + map type + Seefahrt Ja = add-on record with that map type;
  Seefahrt Nein = base record with that map type. The multiplayer session's world parameters are
  the same screen, so they have the same rows (`GameSetup.addon` + `mapType`).
- **Where it runs.** `world/free-play.ts` `buildGeneratedWorld`: for a map type the terrain
  generator of the re-roll chain is "original generator, then `applyMapType`" (`world/map-types.ts`),
  so every try of the chain, every save and every multiplayer peer gets the same terrain. No world
  state is added (no snapshot version): record and seed rebuild everything.
- **Own generator.** `MsRand` seeded with `mapSeed(seed, type)` = (seed XOR 0x6d617073) x
  0x9e3779b1 + type x 0x85ebca6b (32 bit); the terrain's own stream (`randState`, which the
  populator continues) is untouched. Only integer arithmetic and the exactly rounded IEEE
  operations (+, -, *, /, sqrt), no trigonometry or pow, so every engine computes the same map.
- **Noise.** Value noise on the torus: per octave a lattice of random values (spacing a power of
  two dividing n), smoothstep interpolation, octave weights 1, 0.6, 0.36, ..., normalised to mean
  0 and standard deviation 1. Per map: two warp fields (spacings n/4, n/8, n/16) and one rough
  field (n/16, n/32, 4, at least 4). A **lobe** (centre, radius r) holds a cell when
  |(dx, dy) + warp x r x (wx, wy)| / r + rough x (rough field) < 1; a shape is a union of lobes.
- **Shapes** (n = map size):

  | type | water | warp, rough | islands |
  |---|---|---|---|
  | Seen | 3..4 / 5..7 / 13..17 lakes (128 / 256 / 512), radius 8..14 / 10..22 / 14..32, centres not above height 200 and at least r1 + r2 + 18 apart; each lake one lobe, with chance 1/2 a second of 0.5..0.8 r at 0.65 r in a random direction | 0.3, 0.08 | a lake of radius >= 16 gets, with chance 1/2, one island of radius r / 5 (at least 3) in its middle |
  | Binnenmeer | a main lobe of radius 0.23 n at the map's middle (moved by up to n/16), two lobes of 0.5..0.75 x that radius at 0.45..0.7 x it in random directions | 0.25, 0.06 | 1..2 / 2..4 / 4..7 islands of radius 4..7 / 6..13 / 9..20 |
  | Küsten | a band across x (or y, by the first draw) around 0: water where |c + 0.3 W0 w| / (W0 max(0.5, 1 + 0.2 b)) + 0.06 rough < 1, with W0 = 0.15 n, w the warp field across the band, b a broad field (n/2, n/4) | (in the formula) | 1..2 / 2..4 / 4..7 islands of radius 4..7 / 5..11 / 8..18 |

  Islands: a random water cell of the shape with no land within r + 6 and at least r1 + r2 + 10
  from the other islands (60 tries each); one lobe, with chance 1/2 a second; warp 0.3, rough 0.1.
- **Clean-up.** New water bodies (8-connected) below 30 cells go back to land; land pieces
  (4-connected) below 16 cells become water.
- **Water.** Every water body (8-connected, the original ponds included) that has new water is
  levelled flat at the lowest level of its shapes: the 15th percentile of the original heights
  under the shape for the seas (clamped 8..100), the 20th per lake (clamped 8..120). Ponds that
  stay apart keep their own level.
- **Coasts.** Chamfer distance (3 straight, 4 diagonal) from the new water carries the nearest
  body's level; land within D = 6 / 8 / 10 cells (128 / 256 / 512) is graded: the shore ring
  (distance <= 4, i.e. every 8-neighbour) at the water's level, then
  h = level + (h - level) x smoothstep((d - 4) / (3D - 4)). Cells next to a pond that stayed apart
  keep their height (the pond's rim). Land whose height changed gets its band again
  (`terrain-gen.md` step 2 rule, path classes kept); every land cell with water among its 8
  neighbours becomes `weg` (class 10); every cell whose class changed gets a new tile from its
  class's table (rows outer, x inner, one draw each). Result: flat beaches with the shoreline
  tiles, slopes that let harbours stand (the slope ring of 64).
- **Populator.** The largest 4-connected land mass is the **mainland**. `PopulateOptions.startOk`:
  a start position (`world-populate.md` 7) only on it, and a player placed elsewhere (9) fails the
  population, so the chain re-rolls the seed. Base rules (no ships): `PopulateOptions.offLimits`
  makes all land off the mainland count as occupied, so no nature stands where nobody can go
  (islands are scenery). Both options are absent for Klassisch, so the original populator runs
  unchanged.
- **Measured** (12 seeds each, resources Viel, 3 players single player / 2 in multiplayer): water
  share Seen 5..11 %, Binnenmeer 11..22 %, Küsten 20..34 %; re-rolls Klein single player 5..8 of
  12 (Klassisch 4 of 12), otherwise 0..3; build time Mittel 80..120 ms; start positions at least
  0.26 n apart; never a start off the mainland; Klassisch builds are bit-identical to before
  (golden hashes in the test). Over many random seeds (all resource settings): Klein 30..65 ms on
  average, at most 0.45 s (300 seeds); Groß Seen 0.34 s on average, Binnenmeer and Küsten 0.7 s on
  average and up to about 3 s when the populator re-rolls several times (Wenig leaves fewer start
  candidates beside a large sea; 40 seeds; Klassisch 0.26 s, at most 0.5 s).
- **Ships (Gold data, "Seefahrt: Ja").** The add-on record (`InfiniteAO.mdb`) with a map type takes
  the map-type branch (not the island generator); the client loads the merged rules for it as for
  island free play. After the population the terrain becomes an add-on terrain
  (`addonMapType`): engine classes, heights and tiles stay; the add-on class of a land cell is the
  one with its tile set (`weg` = beach), water with land among its 8 neighbours and every water
  body below 200 cells (`OPEN_SEA_BODY`, the ponds) is coastal water (class 10, animated, no
  ships), the rest open sea (class 9, static `wasser1`). `AddonTerrain.baseHeights` marks it:
  island ids label every non-water cell (base land starts at height 0, not above 120), and the base
  height limits stay (mountain 250, not 290). Fish: the island populator's rule (one per 50 / 100 /
  200 open-sea cells by resources, at least one, types 41..45) for every open-sea body
  (4-connected) of at least 150 cells (`FISH_BODY`), from our own generator, inserted after the
  populator's nature. **Ours:** harbours and shipyards on these maps need open sea within two cells
  of their grown footprint (`Logistics.canPlaceShore`), so neither the player nor the computer
  builds one at a pond no ship can reach. Everything else is the add-on engine as it is (World in
  add-on mode: ship grid, island tests, naval planner, harbour and shipyard targets, research 30..32
  with the development level, merchants per island). Island free play itself is unchanged
  ("Addon: Ja", which has no map type).
- **Measured with ships** (15 seeds per type and size): start towns with a harbour site in their
  start territory Klein 31..35 of 45, Mittel 16..24, Groß 6..27 (Binnenmeer and Küsten on Groß:
  6..7; the seas are far from most starts); the original computer player's navy (Classic AI, all
  three nations computer, development Mittel, Mittel maps) has harbour, shipyard, a fishing boat
  fishing and a transport in 14 of 16 Binnenmeer / Küsten worlds within 30,000 ticks (mostly by
  16,000..19,000). The Enhanced computer player (in progress) completed all four in 4 of 12 such
  worlds within 30,000 ticks and built no naval building at all in 5; on island free play it
  completed them in 3 of 6 (Classic 6 of 6), so the gap is its own: it needs the coast as a goal
  of its expansion (2.7 (b)) and shore sites in its site finder (2.6). The test asserts the
  original computer player's navy on a map type, not the Enhanced one.
- **Measured without ships** (all three nations computer, 30,000 ticks, Mittel, Classic and
  Enhanced computer players): 0.06..0.29 ms per tick, no unit or building ever off the mainland,
  4..9 towns per world, no more idle founders than on Klassisch maps of the same seed.
- **Open.** Start positions are not drawn toward the coast; on Groß sea maps most nations reach
  the sea only by expanding.
- Tests: `test/map-types.test.ts` (Klassisch golden hashes, determinism and own stream, flat
  water and shore ring, start positions and nature on the mainland for every size in single
  player and multiplayer, running worlds, saves from final and start seed, multiplayer peers; with
  Gold data: the add-on terrain, a harbour, a shipyard's transport carrying units to an island,
  the computer navy, a save, no harbour at a pond); `test/enhanced-ui.test.ts` (the rows' choice
  for every combination of edition, install, Addon, Kartentyp and Seefahrt, and the single-player
  and multiplayer records built from it).

### R3 Food rebalance (proposal, maintainer to decide)

Background (C): a resident eats 0.2 food per round (299 ticks, `economy.md` 5.1); a delivered
crop is converted 1 : 2 into food by the conversion ring (`economy.md` 7); births never read the
food stock, food acts only through happiness (`economy.md` 3.2), and computer towns have no
happiness, so food balance matters for the human player. Options:

| option | change | effect |
|---|---|---|
| A (maintainer's idea) | 1 crop gives 4 food instead of 2 | a farm feeds twice the residents; the crop stock for luxury is unchanged |
| B | a farm keeps 14 crops around it instead of 10 | more crops per farm, also more raw material for luxury |
| C | hunters and bush porters bring 2 food per trip | early food without farms |
| D | consumption 0.15 per resident instead of 0.2 | everything feeds a quarter more people |

Recommendation: A, as one constant; B only if farms still feel too slow after playing with A.

*Our build (December 2026): option A.* `CROP_FOOD_ENHANCED = 4` (`CROP_FOOD_CLASSIC = 2`,
`cropFood(edition)` in `engine/economy.ts`), used by both conversion paths of `economy.md` 7:
deliveries through the ring (`addGood`) and "convert now" (`convertNow`, n = min(trunc(crop x
ring / 100), trunc(food space / 4))). One fix comes with it: for deliveries the original caps the
converted crops by the food space itself (n = trunc(min(accumulator / divisor, space))) and loses
the food that does not fit, which with 4 food per crop would throw away up to three quarters of a
converted crop near a full store; the Enhanced Edition caps n by trunc(space / 4), so only crops
whose food fits are converted, the rest stay crops and are converted later from the backlog
(Classic keeps the original rule). The raw-material page shows "1x [crop] =4x [food]"
(`hud-pages.ts`); no other text of the game computes food from crops (the advisor lines only
report shortages). The computer players never set the ring (no AI routine converts crops), so the
change acts through the human player's towns. Tests: `test/enhanced-rules.test.ts`.

### R4 Selections of more than 12 units

Classic keeps at most 12 own units in a selection (`rendering/objects.md` 8, the 12 frontmost)
and the group page shows 12 portraits (`ui/side-panel.md` 5.2 class 2). Enhanced:

- the selection keeps up to **100** own units (click, box, shift / ctrl);
- the group page shows them in its grid of three columns, scrolled by whole rows, with the
  base game's iron scrollbar (`RING` handle on the track, as the town list, `ui/side-panel.md`
  4.1) at its right edge, and the mouse wheel;
- orders and moves already take any number of units (the move order's spiral, `units-and-jobs.md`
  3.2).

*Our build (December 2026):*

- **Selection** (`client/picking.ts`): `ownUnitsMax(edition)` = 12, Enhanced
  `OWN_UNITS_MAX_ENHANCED` = 100, passed to `chooseSelection` (box: the 100 frontmost),
  `combineSelection` (Shift adds up to 100, Ctrl removes) and `sameTypeNear` (the double click:
  up to 100 within 5 cells); the other categories keep 1. Keyed on the running world's edition.
- **Group page** (`ui/side-panel.md` 5.2 class 2): Classic unchanged (12 portraits). Enhanced:
  every selected unit; while all rows fit (8 rows = 24 units on a 768-pixel panel, 7 while the
  peace-time line is shown) the page looks as in the original; with more rows the grid shows the
  rows that fit, its columns 54 px apart (x = 0, 54, 108) so that the iron scrollbar fits at the
  right edge (page x 167): the vertical iron rod `SLIDERFORSCHUNG` (21 x 168 in every race's
  `interface.gd`, unused by the original; its two ornamented ends kept, the rod stretched to the
  height of the visible rows) with the `RING` handle (hover look as the zoom slider's). Dragging or
  clicking on the track and the mouse wheel over the page scroll by whole rows; a new selection
  starts at the top.
- **Commands.** `move`, `order` and `unit` carry any number of ids; neither the World command
  handling, the lockstep messages nor the server limit them (`architecture/multiplayer.md`
  "Editions"). Measured: the side panel's redraw with 100 selected units takes about 0.15 ms
  (0.13 ms with 12), the group page drawing only the visible portraits.
- Tests: `test/enhanced-rules.test.ts` (limits per edition, a 100-unit move and order, a 100-id
  move through the multiplayer server with both peers in sync).

### D2 Research page fixes (maintainer's choice "B", December 2026)

Classic copies the original's research page exactly (`ui/side-panel.md` class 4, `economy.md`
4.4.1). The Enhanced Edition fixes its clear faults and keeps how it plays.

**Kept as in the original:**
- Changing projects needs a stop first: while a project runs, start is disabled, and choosing
  another row only shows its description.
- An invention a town of the nation has started is not offered in the other towns' lists, so
  two towns never research the same thing at once.

**Fixed (Enhanced only, every rule tests `World.edition`):**
1. **The stop quirk.**
   - The stop order clears only the mark of the stopped town's own project, never the panel's
     selection's.
   - The panel's dialog state (selection, button states, rebuild flag, description) starts
     afresh whenever the shown laboratory's town changes, as if the page had just been opened:
     the selection becomes that town's project (or none). A selection made in town A can
     therefore never act on town B.
   - The stop button is enabled at every update while the town's project runs below 100 %
     (start stays disabled). The original's update only ever disables it, so stop could stay
     disabled on a running project: after laboratory A, B, A in the original, and whenever the
     dialog is built anew between a start press and the order's arrival.
2. **The toggle stall.** A start order for the invention the town is already researching, while
   its research job runs, changes nothing (the original cancels the job and leaves the project
   shown, so nothing progresses). Without a running job the order starts it, as in the
   original.
3. **Orphaned marks.** When a town is destroyed, the started mark of its project is cleared,
   unless another town of the same nation still researches that invention. Without this the
   invention stays hidden from the nation's lists for the rest of the game.
   - This applies to nations played by a person. Computer nations keep their own research
     rules (section 2.8, `ai-diplomacy-trade.md` 1.11).
4. **The stale list.** The list always shows the current state: it is rebuilt whenever the
   nation's started marks, its finished inventions or the town's project change. The original
   rebuilds only after a button press or while no project runs, so an invention that becomes
   available stayed missing, and one finished elsewhere stayed listed and could be bought again.
   The chosen row stays marked across rebuilds while it is listed.
5. **The library price.** The rows show the real price, 4 x cost, with or without a library.
   The original shows 4 x cost x 2/3 with an active library, although a project costs 4 x cost
   either way (the library makes the steps faster, `economy.md` 4.4).

No new persistent state (the marks are the existing `Player.started`), so no snapshot version
change; the simulation-side changes (1, 2, 3) are deterministic and apply only in the Enhanced
Edition.

*Our build (December 2026):*

- **Simulation** (`World` command handling, `research`): the stop order ignores its `selected`
  field in the Enhanced Edition (fix 1); a start order for the town's project while
  `Economy.researchRunning(t)` returns before anything else, so it sets no mark, cancels nothing
  and says no mentor#16 (fix 2; `Economy.selectResearch` itself keeps the toggle case for every
  other caller). `Combat.destroyTown` calls `Economy.releaseLostTownMark(t)` in the Enhanced
  Edition: for a nation with `Player.computer` false and a project, the mark is cleared unless
  another living town of the nation has the same project (fix 3); the computer players' own copy
  `AiPlayer.started` is not touched.
- **Panel** (`client/research-panel.ts`, drawn by `hud-pages.ts` `researchPage`):
  `researchDialogFor` gives a new dialog and S := -1 when the laboratory's town differs from
  `Hud.researchTown`, the town of the last research page (kept across other pages, reset with each
  new world), so also a choice made before another page does not follow into another town (fix 1).
  A `ResearchDialog` built with `enhanced` takes the current rows at every update and, between
  updates, compares them at every redraw and takes them when they differ; the chosen row stays
  marked while listed, and a start order whose invention has left the list is withdrawn (start
  disabled), so nothing started or finished elsewhere can be ordered (fix 4). The scroll position
  goes back to the top only where the original rebuilds (a new dialog, a button press, an update
  without a project); the rebuilds that follow the state keep it. `researchPrice(cost, library,
  edition)` gives 4 x cost in the Enhanced Edition (fix 5).
- Stop at the update (fix 1's last point, maintainer decision): an Enhanced dialog's update
  enables stop while the project runs below 100 %; step 1 still disables start, so a choice then
  only shows its description. This covers the window between a start press and the order's
  arrival (orders wait for the next tick, so the whole time the game is paused): a dialog built
  anew in it (another page, or laboratory A, B, A) first sees no project and disables stop, and the
  update at the order's arrival enables it again. Classic keeps the sticky buttons.
- Tests: `test/research-panel.test.ts` (each fix next to the same scenario in Classic: the stop
  quirk in the panel and the simulation, the toggle stall, an orphaned mark and a computer
  nation's mark, the stale list and the withdrawn start order, the 2/3 price).

**Notes for later (not built, maintainer decision pending):**
- *Direct switching* (option "C"): with a project running, choosing another row and pressing
  start switches to it; the old invention keeps its progress, as with a stop.
- Revisit later whether two towns of a nation may research the same invention together (in the
  original only possible through the stop quirk; both towns then add to one progress value).

## 2. The computer player

### 2.1 Goals

What the maintainer asked for, as testable goals:

1. **No stalls.** A computer town never ends in a state from which it cannot build again
   (2.2). Measured: no town with a non-empty want list and no new building for 20,000 ticks
   while it has money.
2. **Growth.** Computer nations keep growing: more buildings, territory (outposts toward
   resources), more towns over time, until the map is full. Measured against Classic on the
   same seeds (section 4).
3. **Adapting.** Decisions follow the situation: resources (what is short, where it is),
   threats (who is near, who attacked), space (where sites are left).
4. **Defence first.** A town always keeps defenders in proportion to its size and its threat;
   attacks only use units beyond that.
5. **Build up, then attack.** A main attack starts only with a clear superiority at the target
   and moves as a group. Small raids (**Störtrupps**) may go out while the army grows, within a
   loss budget, so that the army still grows overall.
6. **Livelier diplomacy.** Relations change with power, borders, attacks and time, instead of
   settling into peace for good.
7. **Recognisable.** The build order of the original (school first, houses, the targets of
   ADT 1.4) stays the backbone; changes are where the original stalls or wastes.

### 2.2 Why the original computer player stalls (summary)

From the specs and the December 2026 analysis of a play-tester's save (IA 7g):

| # | cause | where | effect |
|---|---|---|---|
| S1 | producers never pause: a mine eats 2 wood per iron even with iron full; the AI's own wood-to-iron conversion eats wood too | ADT 1.8, `units-and-jobs.md` 8.2 | wood stock 0, nothing can be queued (every building needs wood) |
| S2 | fixed gatherer gangs (Sajiki 3 woodcutters), search only 20 cells around the town or 10 around region points up to 59 cells away; all members on one tree | ADT 1.8 | wood income far below demand once the near forest is cut |
| S3 | storage 25 without a warehouse; warehouse anchors on one border point | ADT 1.4, 1.5 | goods capped; warehouse often never placed |
| S4 | territory only from the town hall and outposts; outposts only when the area is below 20 x buildings + 40 (73 buildings for a lone town hall) | ADT 1.4, `economy.md` 11 | sites run out long before outposts are wanted |
| S5 | site search: padded rectangles around one anchor, explicit anchors on the border | ADT 1.5 | wanted buildings never placed although space exists elsewhere |
| S6 | dead ends: no builder and no school; school goods unreachable; open sites without a builder | ADT 1.15 | town frozen for good |
| S7 | research: the cursor passes inventions whose prerequisites are in progress; replaced projects stay marked | ADT 1.11 | research stops with inventions open |
| S8 | founder taken from a house or onto a ship stays in group 54 for good; a mission without a site keeps him; founding only at the map's start candidates | ADT 1.12, `addon.md` 8.4 | no further towns |
| S9 | outpost garrisons never refilled; watchtower scouts taken for exploring | ADT 2.2, 2.3 | empty towers |
| S10 | army: every candidate sent at once, members walk alone, retreat-and-recreate loops; profile 2 never attacks a stronger human; with no human player (three computer players) nobody attacks at all (the gate is the relation to the human) | ADT 2.4, 2.5 | units lost one by one; armies never grow (fixed by 2.9) |
| S11 | add-on: after about 50 transport requests no army request is accepted; fishing boats sent to random sea cells | `addon.md` 8.3, 8.4 | no landings late in a game (fixed by 2.11) |
| S12 | diplomacy: fixed strength thresholds, offers only every 6,001+ ticks with chance 1/15, no reason to break a peace | ADT 3.5 | permanent peace once strengths are even (fixed by 2.10) |

### 2.3 What a player can do (the action list)

Every action below exists as a command or a rule any nation has; the enhanced computer player
uses them, nothing else:

| area | actions |
|---|---|
| building | place any building of the build menu; pause / resume a site; repair; demolish; deactivate (send the operator out) and reactivate (send an operator in); research choice and slider; crop conversion ring |
| units | train at school, barracks, creature yard, mage tower; harvest orders on any object; move; go home; enter a building (operator, garrison, resettling into another town's house) ; patrols; found a town |
| military | attack orders, group moves, retreats, garrisons in outposts, priests healing, scouts exploring |
| trade | market settings, merchants and trade routes |
| diplomacy | embassy, diplomat offers (war, ceasefire, peace), acceptance flags |

### 2.4 Structure

The job skeleton of the original stays (ADT 0): per nation a think job (150 ticks), per town a
planner, an economy and a military job (50 ticks each), one army job per nation. In the
Enhanced Edition each job calls the enhanced routines (module `src/engine/ai-plus/`) instead of
the Classic ones where this spec says so, and the Classic ones where nothing changes. State
lives in the AI snapshot under its own key. Layers:

- **nation** (think): posture, threat picture, target choice, expansion and founding,
  diplomacy, research order;
- **town economy**: goods ledger, producer control, gatherers, storage, porters, market;
- **town planner**: building and training wants with the original targets as a base, the
  anti-stall rules, the site finder;
- **military**: defence floor, garrisons, the field army, raids.

### 2.5 Economy

**Ledger.** Per town and good: stock, capacity, and the income and use of the last 3,000 ticks
(moving sums of what reached and left the town store). Demand: the goods of the wanted
buildings (in queue order), of queued training and of running producers.

**Reserve.** Wood and stone for the next wanted building (at least the school's cost while the
town has no completed school, else at least 6 wood and 6 stone) are reserved: producers only use
goods above the reserve.

**Producers (fixes S1).** Every 150 ticks per producing building:

| building | runs while | otherwise |
|---|---|---|
| mine (iron from wood) | iron below capacity - 5, iron wanted (armoury running, buildings or training that need iron), wood above the reserve | deactivated |
| armoury (weapons from wood and iron) | weapons below what the military wants for queued and planned soldiers, inputs above reserve | deactivated |
| luxury works | luxury below 20 and wood above the reserve (luxury is only for the market) | deactivated |

Deactivating is the player's command (the operator walks out); reactivating sends a free unit
of the operator type in (a worker request).

**Gatherers (fixes S2).**

- Gang sizes follow need: woodcutters = the race's base (ADT 1.8) + 1 for every 10 wood of
  unmet demand (queued buildings blocked by wood), capped at population / 5 (at least the
  base); the same for stonemasons with stone; both shrink when their good stays near capacity.
- **No range limit**: each member without a target takes the nearest usable object of its
  class from the nearest store (search over the whole map, nearest first), and members spread
  over the nearest objects instead of all felling one tree.
- When the nearest objects are farther than 25 cells from every store, the town wants a
  warehouse next to them (territory permitting) or an outpost toward them (2.7).

**Storage (fixes S3).** A warehouse is wanted when a needed good stays within 3 of capacity for
3,000 ticks, or when gatherers walk more than 25 cells (above), in addition to the original's
targets. Its site is searched near the resource side of the territory (2.6 site finder),
not only at one snapped border point.

**Porters.** The haul gang grows with the transport backlog (open requests per gang porter),
keeping enough free porters for training.

*Our build (December 2026, `src/engine/ai-plus/economy.ts`; implemented):* the economy job keeps
the original's three phases (0 producers, gathering, free goods, sliders, research re-scan,
garrisons; 1 ledger and gang sizes; 2 the Classic market routine), each every 150 ticks.

- **Ledger, as built.** Stock and capacity are read from the town; per good the number of
  150-tick checks in a row within 3 of capacity (`EcoTown.full`); the distance of the nearest
  usable wood and stone from the nearest store and its cell (`far`, `farAt`). The demand is kept
  by the planner (`PlanTown.need`: the first four wanted buildings, the key building of 2.6, what
  the open sites still need, 4 wood per running producer). Income and use as moving sums are
  **not** kept: no rule needed them (correction of the design).
- **Reserve, as built.** `PlanTown.reserve` (goods 1..3): the cost of the first wanted building
  in priority order and of the key building (2.6), at least the school's while no school is
  complete, else at least 6 wood and 6 stone.
- **Producers, as built.** As the table, with these numbers: "iron wanted" = iron below
  min(capacity - 5, 10 + the iron of the wanted buildings + 6 while an armoury is active);
  "weapons wanted" = the weapons of the soldiers wanted in B and C beyond those there and queued,
  plus those of the queued ones, and at least three times the dearest weapon cost of a researched
  soldier type whose training building the town has completed (at most capacity - 5); an armoury
  also needs iron above the iron reserve. The floor is needed: a soldier type counts as trainable
  only with its weapons in stock (`Ai.trainable`), so without it the wants never named a weapon
  soldier once the start weapons were used and the armouries rested for good (measured: only
  archers trained from tick 40,000 on). Deactivation is the building's `DEAKTIVIEREN` command (`Logistics.buildingAction`); a
  producer paused by the economy (`EcoTown.paused`) is reactivated when wood reaches the reserve
  + 4 + up to 10 of the wood the building still has requested (a paused producer keeps its open
  requests, `units-and-jobs.md` 8.2, and they are served first once it is active): a free unit
  of the operator type, else a gang member of that type, gets the player's right-click order into
  the building; with none, a worker request is filed (the building counts in the unit demand, so
  the planner trains one).
- **Gatherers, as built.** Sizes as written (base + 1 per 10 of unmet demand = need - stock, at
  most population / 5); "near capacity" = 4 checks (600 ticks) in a row, then half the base, at
  least 1. Woodcutters and stonemasons search the whole map (stonemasons rubble too), hunters and
  bush porters up to 40 cells from a store (they defend the town too); objects nearest to a store
  first, a tree takes one harvester, a stone two, an animal or bush one; objects with nothing left
  unreserved are skipped. A hand-out after which the member stood idle with the object unchanged
  150 ticks later marks the object unreachable (the last 32, `EcoTown.bad`). The gifts of ADT 1.8
  stay: the wood and stone gifts by maintainer decision (2026-12-03, "barely noticeable"), the food
  gift for now, **open for a maintainer decision**. With the whole-map search the wood gift rarely
  fires and the stone gift mostly once the map's stone is used up, but the food gift is large:
  hunters and bush porters look only 40 cells far, so once the animals near a town are hunted out
  it gives 2 food every 150 ticks (measured in section 4: about a third to a half of the computer
  towns' food). The wood-to-iron conversion is not made (below, "Iron").
- **Iron, as built (maintainer decision 2026-12-03).** The original's conversion (ADT 1.8) made
  82..87 % of the computer player's iron (section 4) and fed every town, new ones
  included, without a mine. The Enhanced computer player gets iron only the ways a player has:
  - **Mines.** The original's target (ADT 1.4: one mine from 26 people, two above 60) stays.
    A town without a mine (sites included) whose iron is below 10 and that has at least 26
    people makes its first mine its **key building** (2.6) when no outpost or warehouse is the key
    building: the mine's goods are reserved and its site may be placed before they are in stock
    while no other site is open (the original queues a mine only with its goods in stock, and the
    Amazon mine's 25 wood or the Pimmon mine's 25 stone are a whole store without a warehouse).
    In the add-on the mine's site must be on the town's island (2.6; the search reaches across
    water, and a mine there could never be reached). Producer control as above: a mine runs while
    iron is below the iron wanted.
  - **Merchants.** The original's market routine (ADT 4.6) stays: a town buys iron while it has
    less than 20 and sells above 20; between the nation's own towns this costs nobody money (ADT
    4.4, as for a player), and the free imports from other races (ADT 1.14) stay too. In practice
    they move little iron: a new town got 2..6 iron by merchants over its whole life (section 4),
    since towns with a mine rarely hold more than 20; so a young town in practice waits for its own
    mine.
  - **The large outpost** (3 iron) is wanted only while its iron is in stock or the town has a
    completed mine, else the small one (2.6, 2.7): placed as the key building before its goods,
    it could otherwise wait for iron that never comes (`stuckSites` only clears a site whose
    goods are all in stock). The large house (3 iron) needs its iron in stock anyway (the house
    substitution of ADT 1.5 asks for menu state 1), and so do the bank, creature yard, mage
    tower and temple (queued only with menu state 1).

  Tried and not kept (benchmark, seeds 473942186 and 1..9; within the noise or worse): the first
  mine from 16 people (new towns of 16 people spent their goods on a mine: 30..65 people fewer per
  nation); shipping iron between the own towns through the market settings (a town with a mine
  selling only the iron above its own want and producing up to 20 more for the nation's towns
  without a mine; at the mine towns 99 % of the merchant visits found no iron for sale, and the
  iron moved between the towns did not change); an armoury that leaves 3 iron for buildings, and a
  higher mine target (both only moved iron from weapons into the stores); the mine search up to 64
  rings instead of 40 (no town of 26 people or more lacked a mountain site any more, before in
  about a third of the checks; 10..24 % more mines and 3..10 % more iron, but people 482 / 529 /
  392 / 461 against 491 / 520 / 416 / 455 with 40 rings, the four rows of section 4 on ten seeds:
  no gain; and in the add-on 5 of 21 mines of six island worlds stood on another island, which led
  to the island test above).
- **Storage, as built.** A warehouse is wanted (`EcoTown.wantWh`) when wood, stone or iron stays
  within 3 of capacity for 20 checks while the wanted buildings ask for more than the capacity,
  or when the nearest wood or stone is more than 25 cells from every store and lies inside the
  territory (outside it, expansion wants an outpost, 2.7). Its site is the free cell nearest to
  that resource.
- **Porters, as built.** In the planner's phase 1 (`porterGang`): n = max(the original's size,
  min(30, open transport requests / 3, porters - max(2, porters / 4))); joining and leaving as
  the original (n / 4 + 1 free porters stay outside).

### 2.6 Building planner

- **Targets**: the original's table (ADT 1.4) as the base, plus the wants of 2.5 (warehouse),
  2.7 (outposts) and 2.9 (military buildings). The porter-shortage branch works for every race
  (as in our Classic build).
- **Anti-stall rules (fixes S6)**: at least two builders from population 10 on; the school is
  rebuilt with top priority and its goods are reserved (2.5); a town with sites and no builder
  gets a builder from another town of the nation (a free builder walks over and enters a house
  of that town: resettling, `economy.md` 3.4); a site that has waited 6,000 ticks without
  progress is demolished and requeued elsewhere.
- **Site finder (fixes S5)**: instead of one anchor with padded rectangles, candidates are
  all territory cells that pass the player's own placement test for the building (real
  footprint, `units-and-jobs.md` 6.1) with a free margin of one cell around it (paths stay
  open); among them the one nearest to the town centre wins, ties by cell order, with these
  preferences: warehouses near the resource they serve, outposts at the border facing their
  goal, mines on the nearest usable mountain. A request with no site counts a failure; failures
  drive expansion (2.7).

*Our build (December 2026, `src/engine/ai-plus/planner.ts`, `sites.ts`; implemented):* the
planner job keeps the original's phases (0 targets, 1 porter gang and training needs) and places
at most one building and queues at most one training order per run, with the original's gates
(nothing planned while sites exceed twice the builders, nothing placed while sites exceed the
builders).

- **Targets, as built.** `classicTargets` (the original's table, unchanged and shared with
  Classic, with its urgent-need draw), then: a school whenever none is complete (also in the
  porter-shortage branch); one more warehouse when the economy wants one; one more outpost when
  expansion wants one (the large one once its invention is complete and its iron is in stock or
  the town has a completed mine, 2.5 "Iron", 2.7). The wanted types are
  those below target, without a site, that the build menu offers (menu state 1 or 3); they give
  the demand and the reserve (2.5). A request is queued with the goods in stock (menu state 1,
  as the original), with the original's priorities and house substitution; two exceptions place
  a site before its goods are in stock, as a player does: the school while none is complete, and
  the **key building** (the outpost wanted for want of sites, of room (2.6 "Room for
  outposts") or of a short good, when the build menu offers it; else a wanted warehouse; else the
  first mine of a town short of iron, 2.5 "Iron") while the
  town has no open site.
- **Site finder, as built.** Candidates are the cells of every block the town owns; the test is
  the player's placement test (`Logistics.canPlace`; the mine, harbour and shipyard, which have no
  territory flag, `canPlaceSite`), no unit on the footprint grown by one, and the **original
  computer player's spacing** (ADT 1.5 steps 3 and 6): one free cell on the footprint's maximum
  side (the player's rule keeps it) and 1..3 free cells on its minimum side, one rand() per axis
  per placement (x, then y), so some neighbours stand close and others apart as in the original's
  towns. *(Until December 2026 a fixed ring of two free cells on every side; the towns looked like
  an even, spread-out grid, maintainer's play test. Benchmark afterwards, Normal, 5 seeds: three
  computer players 206 buildings / 3.4 towns per nation (before 216 / 3.8), idle human 258 / 4.5
  (261 / 4.7), stalled nations 1 / 15 and 1 / 10, demolitions for room 2 per run in total.)* The
  room count (`houseRoom`) and the mine and shore searches keep a fixed 2-cell minimum side. The
  candidate nearest to the reference point wins (wrapped max + min/2), ties by
  cell index; a candidate above the mountain height counts only after every level one (not for
  outposts). A territory without such a site is searched once more without the spacing. Mines:
  the nearest cell of the square rings up to 40 around the town centre above the mountain height
  that passes the test (in the add-on on the town's island). Add-on harbour and shipyard (no
  territory flag either): the nearest cell of the square rings up to 64 around the town centre
  whose footprint grown by one holds no
  building or nature object and 1 to size_y + 3 land cells, one of them on the town's island, and
  that passes the add-on's shore test (`Logistics.canPlaceShore`, with the open-sea rule of the
  map types). The original searches the padded rectangles within 24 cells of the town centre;
  on large seas most start towns have no coast that near. A failed search lets that type rest 300 ticks (`PlanTown.back`); a
  failed or resting placement counts a miss, and an evaluation after a miss counts a failure in
  a row (`PlanTown.fails`).
- **Anti-stall, as built.** Builders: 2 from 10 people (3 above 20), plus one per three open sites
  beyond two, at most 5. The school: target 1 whenever none is complete, its cost in the reserve,
  placed without goods. A town with sites and no builder (living or queued) takes a free builder
  of another town of the nation that has at least two (or one and no site) with the player's
  right-click order onto its first site, at most every 300 ticks. Checked in the engine (test
  below): finishing the site does **not** move him (a builder does not enter the site or the
  finished house), and a residence or training building refuses or keeps him; resettling
  (`economy.md` 3.4, `Logistics.entered`) happens when he enters any other completed building of
  that town. So once idle the lent builder (`PlanTown.lent`) is ordered into such a building (a
  warehouse, laboratory, market ...) and moves there; a town with none gets him onto its next site
  instead (he stays lent). A site
  whose hit points, outstanding goods and delivered goods have not changed for 6,000 ticks while
  the town has a builder and every good it still needs in stock is demolished (it cannot be
  reached); the targets queue it again elsewhere.
- **Room for outposts (our addition, December 2026).** A territory can fill up completely (the
  play-tester's town of IA 7g: 34 buildings on the 1,492 cells of a lone town hall, no cell left
  even for an outpost). So the planner measures the room left: every 500 ticks
  (`PlanTown.room`, `houseRoom` in `sites.ts`) it counts how many houses could still be placed,
  each with the site finder's free margin and none on another's ground (greedily over the
  territory cells of even x and y, in territory order), up to 8. With fewer than 8 house sites
  left the town wants an outpost toward the free land (2.7 reason (d)), as its key building (its
  goods reserved, placed before they are in stock while no other site is open), and every outpost
  request is queued with a priority that rises as the room runs out: the table's 12 with 8 or
  more sites, then 12 - ceil((8 - room) x 9 / 8), i.e. 10, 9, 8, 7, 6, 5, 4 and 3 (right after the
  school) with none left (`outpostPrio`); a queued request moves when the room changes. A large
  outpost whose last search found no site gives way to the small one meanwhile (a full territory
  may still hold the smaller footprint).
- **Making room (our addition).** Only when not even an outpost fits: a town without a house site
  left whose wanted outpost has no site at all (its search failed and placements missed three
  evaluations in a row, or after ten such evaluations a search made then finds nothing; and the
  small outpost finds none either) tears down one building with the player's demolish command:
  the one nearest to the **border point** where the outpost is wanted (the territory cell nearest
  to the outpost's goal) whose ground gives a site for the small outpost, tested with the site
  finder's own test and that building's cells counted as free (`siteWithout`, which clears and
  restores the cells within the test). Houses first: any other building counts 10 cells farther;
  a house only while the town keeps more than 8. Never torn down: the town hall, school,
  laboratory, the training buildings (barracks, creature yard, mage tower), embassy, market,
  warehouses, outposts, mines, armouries, the add-on harbour and shipyard, and a building with
  work in progress (a site, or one training). At most one building per 3,000 ticks (a search that
  found nothing is repeated after 1,000); until the outpost stands, only it (and a missing school)
  is queued, so nothing else takes the ground once the rubble is carried off. Only for an outpost:
  a warehouse or any other building never makes room (the first build also tore down houses for a
  warehouse). Measured with the benchmark (section 4, 120,000 ticks, three computer players / idle
  human), before the room rule and after:

  | | demolitions | towns that had no house site left at a check (every 3,000 ticks; checks) | outposts per nation |
  |---|---|---|---|
  | Normal, seeds 473942186 and 1..9 | 4 / 7 -> 1 / 2 | 5 / 6 (35 / 58) -> 4 / 1 (5 / 1) | 22.2 / 21.6 -> 22.0 / 23.0 |
  | Leicht, seeds 473942186 and 1..4 | 2 / 3 -> 0 / 0 | 3 / 3 (4 / 6) -> 0 / 0 | 24.2 / 23.8 -> 22.3 / 27.9 |
  | Schwer, seeds 473942186 and 1..4 | 5 / 4 -> 6 / 2 | 3 / 2 (6 / 29) -> 0 / 1 (0 / 1) | 17.9 / 21.8 -> 19.1 / 23.0 |

  Towns now rarely run out of room; the demolitions left come from towns at war (a nation that
  lost towns and outposts, or a Schwer conqueror: one Schwer town, three computer players, seed
  473942186, tore down four buildings in its last 10,000 ticks). Of 8 demolitions logged in five
  single-seed runs, 7 were followed by an outpost of that town within 100..3,100 ticks; the 8th
  town's nation was destroyed 4,000 ticks later.
- **Training, as built.** The original's rules (ADT 1.6) with the builders above and a **porter
  floor** (our addition, measured): every trainee is a porter and only porters haul, and the
  defence floor of 2.9 asked for up to 8 hunters in towns of 30 people, which left 2 porters
  hauling for 40 people. A and B count only while the porters not promised to queued orders are
  at least 20 % of the population, C (offence, scouts, priests) from 30 %; the buildings'
  operators, builders, the naval planner's ships and the founder always.

### 2.7 Expansion

- **Outposts (fixes S4)**: wanted when (a) wanted buildings found no site in the last three
  evaluations, (b) a needed resource (forest, stone, mountain for a mine, a coast for a
  harbour) lies outside the territory within 40 cells, or (c) the town is large (population
  above 40) and has fewer than population / 20 outposts. Large outposts when researched (and, as
  built, with their iron in stock or a completed mine in the town, 2.5 "Iron"), else small.
  Placed at the border cell facing the goal. Research gives the outpost inventions
  priority once a town has 15 buildings.
- **Garrisons (fixes S9)**: an outpost with free garrison places gets archers (worker
  requests) whenever the town has free ones; watchtower scouts are never taken for exploring.
- **New towns (fixes S8)**: a nation founds a new town when its towns are well developed
  (smallest town above population 25, or sites running out) and it has fewer towns than the
  map allows (one per 2,500 free land cells, at most 8). Sites are scored: buildable land,
  forest and stone within 20 cells, distance 35..70 cells from own towns, at least 40 cells
  from foreign towns, not inside any territory; the map's start candidates are only one source
  of candidates. The founder must be free and outside buildings; a mission that fails releases
  him (group 0); in the add-on the mission goes on after the ship trip.

*Our build (December 2026, `src/engine/ai-plus/expansion.ts`, `economy.ts`; implemented):*

- **Outposts, as built** (`outpostWanted`, asked by the planner's targets; one outpost site at a
  time): (b) a short good (the wanted buildings and sites ask for more than the stock) whose
  nearest wood or stone is more than 25 and at most 70 cells from every store and outside the
  territory: toward it (one outpost reaches 10..20 cells, so a chain of them reaches farther);
  (a) wanted buildings found no site in the last three evaluations, (d) fewer than 8 house sites
  are left (the room of 2.6; the outpost is then queued earlier the less room is left), or (c)
  more than 40 people and fewer outposts (sites included) than population / 20 (Schwer: / 15,
  2.12): toward the free-land direction, the
  one of 16 points 30 cells from the town centre (an integer table) with the most land below the
  mountains outside every territory around it. The outpost's site is the free cell of the
  territory nearest to that goal. Not built: the mountain for a mine (the mine needs no
  territory) and the coast for a harbour (the add-on harbour needs no territory either: its sites
  are searched up to 64 cells from the town centre, 2.6).
- **Research for the add-on, as built.** In add-on worlds the shipyard's, harbour's, fishing
  boat's and transport ship's inventions follow hunting in the research priority (2.8).
- **Garrisons, as built.** Every 150 ticks a completed outpost files one worker request for an
  archer per free garrison place not covered by occupants, open requests or archers on their way,
  while the town has free archers. (The watchtower scouts belong to the military think, 2.9.)
- **New towns, as built** (`expansionThink` replaces the original's founding check in the
  nation's think): founders in group 54 without a running mission are released first (also those
  of older Enhanced saves). A new town is wanted while the nation has fewer living towns than its
  difficulty allows (Leicht 4, Normal 6, Schwer 8; the town list never above 8 or the UI's 10
  entries), the difficulty's gap since the nation's last new town has passed (Leicht 15,000,
  Normal 9,000, Schwer 6,000 ticks, 25 / 15 / 10 minutes), the map has at least 2,500 free land
  cells (land below the mountains in no territory, recounted every 3,000 ticks), the smallest
  town has more than 25 people (Schwer: 20, 2.12) or a town is really full (its wanted buildings
  found no site three times in a row **and** it has room for at most one house), and a site exists
  (searched every 1,500 ticks). Then the largest town wants a founder (C[10] = 1, cleared
  elsewhere), and a free founder outside the buildings of any town starts the mission (one at a
  time). Sites: the map's start candidates and points every 8 cells around each own town, in no
  territory, on land, 35..70 cells from the nearest own town, at least 40 from every foreign
  town; score = free land within 12 cells + 2 x forest (at most 30) + 3 x stone (at most 20)
  within about 20 cells - distance / 4; around the best six the original's site test and ring
  walk (`Ai.siteValid`, radius 20) give the exact site. The mission (`foundingRun`) follows the
  original's steps a..f; a mission that finds no site, cannot reach it (no approach cell, or five
  failed walks) or runs longer than 9,000 ticks releases its founder and marks the site given up
  (the last 16).

### 2.8 Research (fixes S7)

At every choice the whole table is scanned from the start; the first invention that is neither
complete nor being researched by another town of the nation, whose prerequisites are
complete, in a **priority order** per race: the gatherers' inventions, hunting, warehouse,
barracks, outposts, metallurgy (mine, armoury), then the original table order. A laboratory
with no topic re-scans every 500 ticks, so nothing stays open for good. Research spending as
the original (ADT 1.9), with the reserve of 2.5 for money.

*Our build (December 2026, `pickResearch` in `src/engine/ai-plus/expansion.ts`; implemented):*
priority order: the stonemason's and the woodcutter's inventions, hunting, in add-on worlds the
shipyard, the harbour, the fishing boat and the transport ship, the outposts (here when a town of
the nation has 15 completed buildings), the warehouse, the barracks, the outposts,
the mine, the armoury; for a priority invention whose prerequisites are open, its first open
prerequisite that is available; then table order. "Being researched" is the current project of
another living town of the race (not the original's "started" marks, which older saves carry as
orphans). The original's cursor is not used (and not changed). A laboratory that becomes active
keeps a running project (the original replaces it and orphans it); a completion picks anew; the
economy re-scans every 500 ticks a town whose first laboratory is active and that has no open
project. Research spending: the original's sliders unchanged.

### 2.9 Military

**Measures.** Unit power = HP x 100 + max damage x 500 / cooldown (the army power of ADT 2.1);
the strength of a group is the sum. The computer player knows every nation's units (as the
original's strength measure does).

**Defence floor (goal 4).** Per town: defence power wanted = max(the full-health power of the
original's defence budget, P / 10 heads (ADT 2.2) times the personality's defence factor, split
over the trainable types as the original does, 1.2 x the power of the strongest enemy group seen
in or near its territory in the last 6,000 ticks). (The first draft said population x 40, which
is less than one hunter, 5,250, at population 100: the power measure is dominated by HP x 100. A
flat 1,000 per resident was tried first; it doubles the original's early head count where only
hunters can be trained.) Defenders (group 52) are trained and kept up to that; garrisons count. Defenders stay inside the territory, answer intruders as a group
(three defenders per intruder as the original, but only when the defenders' power exceeds the
intruders'), and return after the fight.

**Field army.** Fighters beyond the defence floor gather at a rally point inside the home
territory (the side facing the chosen target). A main attack starts when:

  *Changed December 2026 after a play test (Gold coast map, Normal):* the Pimmons had 6 towns
  after 35 minutes with their youngest at 7 people. One town whose wanted building fitted nowhere
  (84 site failures in a row while it had room for 8 houses) kept the old "found no site three
  times" escape on for good. Now only a really full town counts, and the gap and the cap above
  apply; the same fresh game then gives the Pimmons 2 towns at tick 15,000..25,000 and 3 at
  30,000 (before: 4, 5, 5, 5). On base maps the benchmark hardly moves (three computer players,
  Normal: 3.8 towns per nation instead of 3.9).
- the target is a nation at war (relation 0 or 1) chosen by: weakest town power at the target
  town, distance, grudge (who attacked us), profile;
- the field army's power is at least the personality's superiority (1.2 .. 2.0, default 1.5) x
  the target town's defence power (its fighters within 40 cells of its town hall plus 2 x each
  garrisoned outpost), and at least 8 units;
- the nation's economy is not stalled (it has a completed school or barracks, so losses can be
  replaced).

The army moves to a staging point 15..20 cells before the target, waits until 80 % of its
members arrived (at most 600 ticks), then attacks: the original's assault and skirmish target
rules (ADT 2.5) choose targets. It retreats when its power falls below 0.7 x the enemy power
within 40 cells; retreated units go home, are healed by priests where the nation has them, and
join the next army.

**Raids (Störtrupps, goal 5).** While no main attack runs and the field army has at least 6
units: a party of 2..4 fast units (hunters, archers) goes for the enemy's economy (gatherers
and porters outside, sites far from defenders), never at towers or outposts. Budget: raids go
out only while units lost in raids during the last 18,000 ticks are below a third of the units
trained in that time, at most one raid per 3,000 ticks; a party returns when it meets defenders
stronger than itself.

**Profiles.** The six profiles of the original become personalities: they set the weights
above (defence factor, attack superiority, raid frequency, expansion pace, diplomacy tendency):
0 aggressive (superiority 1.2, raids often), 1 opportunist (attacks the weakest), 2 cautious
(superiority 2.0, few raids), 3 raider (raids often, small main attacks), 4 builder (never
attacks first, strong defence, fast expansion), 5 escalating (army size grows with time).

*Our build (December 2026), `src/engine/ai-plus/military.ts`:*

- **Jobs.** The town's military job (0x34, every 50 ticks) prunes the intruder records, measures
  the threat, and every second run writes the defence wants (B) and the defence group; every run
  it answers intruders. One army job per nation (0x35, every 50 ticks, never the Classic routine
  in an Enhanced world) runs the army, the raids and the field pool. The think's military part
  (every 150 ticks) writes the offensive wants (C), the scouts, stops fights with nations that are
  no longer hostile, chooses the target, launches armies and raids. State: `MilNation`,
  `MilTown` in the AI snapshot's `plus` (missing fields get their defaults, so older states load).
- **Groups.** 52 the town's defence group, 53 the nation's field army (the pool at the rally, the
  army, the raid parties). Units of groups 50, 51, 54 and 61 are never touched; free group-0
  hunters the economy gang still lacks (A[17] minus its members), free group-0 archers for open
  garrison places (the garrison requests of `logistics.complete`) and free group-0 priests for
  temples without their operator are left alone; every other hunter, soldier and priest of the
  town outside buildings is in 52 or 53.
- **Personalities** (`PERSONA`): defence factor 100 / 110 / 140 / 110 / 160 / 110 %,
  superiority 1.2 / 1.5 / 2.0 / 1.5 / 1.5 / 1.5, raid interval 3,000 / 6,000 / 12,000 / 3,000 /
  none / 6,000 ticks, minimum army 8 / 8 / 10 / 6 / 10 / 8 (the escalating one's grows by one per
  20,000 ticks, at most 30). The builder trains no offence and attacks nobody until a nation
  attacked it in the last 18,000 ticks, and then only that nation. The difficulty (2.12) is
  applied on top of these numbers (`persona(ai, ps)`, `withLevel`); Normal leaves them as they are.
- **Wants.** B (defence): archers for every garrison place of the town's outposts (as the
  original); the defence heads trunc(P x factor / 1,000) over the trainable soldier types, the
  strongest half, the next half of the rest, ..., hunters min(6, rest) (the original's split);
  when 1.2 x the threat exceeds their power, heads of the strongest trainable type (else hunters)
  for the gap, at most 20. C (offence): the original's K = (P - base) / div (ADT 2.3) with the base raised so a town
  builds up first (12 or 14 instead of 6 or 8), the same split; a priest per town once the
  nation has 8 fighters, two from 20; scouts: one explorer per nation for profiles 0 and 1 from
  population 16 (the original's quirk of sending every idle scout, watchtower scouts included,
  is gone).
- **Defence group.** The town's units outside buildings, the strongest first (members kept
  first), until the floor minus the garrisons' power is reached. The threat, per hostile nation,
  is the power of its armed units within 35 cells of the town hall that do not stand in their own
  nation's territory (an enemy's rally next door is no threat), the strongest, kept 6,000 ticks.
  (Counting half of a hostile field army within 90 cells as well was measured, 10 seeds, and
  dropped: more units at home, more retreats, no fewer towns lost.)
- **Response.** Defenders = the defence group and the field army's units standing in the
  territory. Hostile intruders (the original's records and test, each unit once): when the
  defenders are at least as strong, three per intruder, the nearest defenders first, the lowest
  tier first, leftovers on the nearest intruder; when weaker, only intruders within 15 cells of
  the town hall or attacking the town's buildings, three each, the rest gather at the town hall.
  Defenders chasing an enemy more than 40 cells from the town hall out of the territory are
  called back; idle defenders farther than 15 cells from the town hall walk back. A unit already
  fighting an enemy fighter keeps it. A town whose defenders are weaker calls the field army: for
  300 ticks after the call the idle pool walks to that town's hall instead of the rally and
  fights there as its defenders. Attacks on the town raise the nation's grudge against the
  attacker's race (used by targets and diplomacy).
- **Rally.** 12 cells from the town hall of the nation's town nearest to the intended target,
  toward it, inside the home territory (else next to the town hall); the intended target only
  changes when another one scores a quarter better. Idle pool units farther than 12 cells walk
  there (each its own cell of the move order's spiral, not a player order, so they answer
  strikes); idle priests there heal the wounded around them.
- **Targets.** Every living town of a nation the computer player is hostile to (`ai.hostile`,
  which also knows the peace time), at war only when the opinion asks for war (2.10: a nation it
  wants a truce with is left alone, raids too; without contact every hostile nation), scored by its defence power (twice for the opportunist), 500
  per cell of distance, minus 2,000 per grudge point, plus 50 per tenth of the opinion (2.10);
  a town the army retreated from is skipped for 6,000 ticks.
- **Launch and march.** The pool units within 15 cells of the rally that stand still are the
  army (priests of the pool go along). Staging point: 40 cells from the target's town hall
  toward the rally, further out (up to 70) until outside the target race's territory. The army
  marches in legs of at most 30 cells from its centre, each member to its own cell of the
  spiral, and starts the next leg when 80 % of the fighters are within 8 cells of the waypoint
  (at most 600 ticks per leg; 3,000 at the staging point while members wait for ships); idle
  stragglers walk on. On the march it retreats when the target race's power within 20 cells of
  its centre (outposts in range counted twice) exceeds its own by more than 1 / 0.7; a march that
  takes more than 9,000 ticks ends. Add-on: the staging point is moved closer in until it is on
  the target's island; members on another island make one transport request per island (as the
  original's join) to the staging point and wait. Open: pool units of a town on another island
  than the rally cannot walk there and never join an army; island armies were only checked in
  smoke runs (Gold island free play, 60,000 ticks, two seeds: armies launch and fight, at most 2
  requests held, deterministic).
- **Attack.** Every 50 ticks: the target town fell = success; not hostile any more = home;
  fighters fewer than max(3, 2/5 of those launched) = back home to join the next, larger army
  (counted as a retreat); its power below 0.7 x the target race's power within 40 cells of the
  target point (garrisons twice) = retreat; more than 9,000 ticks = home. Targets: the target
  race's armed units within 40 cells of the target point or 12 of the army first, three per
  target (the skirmish); else the first building of the original's important list (barracks,
  school, laboratory, large and small outposts, town hall) and the town's outposts, six per
  target (the assault); the nearest free members first. A member keeps a running attack on a
  target of that tier or lower only while the target is at the battle (within 45 cells of the
  target point or 12 of the army), so the retarget after a kill (`combat.md` 3.6) no longer
  leads members away after civilians. Priests follow the army and heal.
- **End.** Members leave their ship requests (add-on), have their jobs cancelled and walk to the
  rally as one group; they are the pool again.
- **Raids.** Conditions as above plus at most two parties at once and the personality's
  interval; the party is the last 2..4 hunters and archers of the pool standing near the rally;
  the target the nearest raid target of a hostile nation within 100 cells of the rally: a porter,
  builder, farmer, woodcutter or stonemason outside buildings, or a construction site that is not
  a school or town hall (so a raid cannot cause the dead end of ADT 1.15), where no outpost of
  that race reaches (its range + 4) and the race's armed units within 12 cells are weaker than
  the party. The party walks there, attacks when its centre is within 10 cells, takes the next
  safe target within 15 cells after a kill (its attacks have no retarget, `combat.md` 3.6, so a
  kill never leads it to a school site or a tower), never attacks finished buildings, towers or
  outposts, and returns after 2,400 ticks, when nothing is left near it, or when the place is
  no longer safe. Add-on: only targets on the rally's island (raids walk). Budget: fighters trained (new fighter ids at each think) and raiders lost, in
  six buckets of 3,000 ticks.
- **Peace.** Every 50 ticks (the army job) and at every think, every unit of the nation that
  attacks an object of a race the nation is not hostile to, or shoots at one from a tower (the
  garrison fire job, `combat.md` 9.6), has that job cancelled, and the army and raids against that
  race end (a relation change cancels nothing by itself, ADT 3.8, and the next impact would turn
  the pair back to war).
- **Measured** (December 2026, `tools/ai-bench.ts`, 120,000 ticks, free play, means per computer
  nation, 10 seeds 473942186 and 1..9; "without" = the same tree with the Enhanced economy and
  the Classic military and diplomacy): three computer players: towns 4.1 (without 5.0), buildings
  219 (243), population 428 (474), fighters 136 (163), defenders 62 (120); armies 6.5 per nation,
  of which 1.0 took their town, 3.9 came back (retreat or too few left), the rest ended by a truce
  or a time cap; raids 4.7 (0.5 raiders lost per nation); towns lost 0.9 (0.1); one nation of 30
  dead (at tick 112,750); per living town 54 buildings (49). The Classic military launches no
  army at all here: its attack gate is the relation to the human player (ADT 2.4), and there is
  none. Idle human: towns 5.1 (5.7), buildings 270 (284), population 546 (594), armies 6.2
  (Classic 8.0), towns lost 1.1 (0.1), no nation dead (one at 21,150 without). The armies grow
  (living nations, three computer players: 32 / 92 / 126 / 141 fighters at 30,000 / 60,000 /
  90,000 / 120,000 ticks; idle human 31 / 95 / 141 / 172). Relations: changes per 30,000-tick
  window 5.5 / 5.7 / 4.2 / 4.3 (without 7.9 / 2.3 / 3.1 / 1.1), 16.6 accepted offers per run, 0.5
  truces per run broken by an impact (9.7 before the truce preparation). The economy's cost is the
  war (towns lost, fewer towns founded); per living town it is not smaller. The military and
  diplomacy take about 0.03 ms per tick (of 0.24..0.35 for the whole simulation).
- **Open**: pool units of a town on another island than the rally never join an army; a tower
  whose range covers the other nation's units keeps a fight under way, so that pair cannot agree
  a truce while it shoots; the raider personality's small armies come back often (14 of 16 in a
  100,000-tick run with profiles 3, 4, 5 forced); a free idle scout can still be taken as the
  explorer (a scout already sent to a watchtower has a job and is left alone).
- Tests: `test/ai-plus-military.test.ts`.

### 2.10 Diplomacy (goal 6)

Each computer nation keeps an opinion (-100..100) of every other nation, moved every think by:

| factor | effect |
|---|---|
| power ratio | much stronger than the other: down (greed); much weaker: up (seeks peace) |
| borders | territories within 20 cells: down; intruders and attacks in the last 6,000 ticks: down a lot, decaying |
| space and resources | the nation needs land or resources near the other's border: down |
| trade and time | peace and trade partners for a long time: up |
| a common enemy | both at war with the same nation: up |
| profile | a fixed tendency |

Offers follow the opinion with hysteresis: war below -40, ceasefire between -40 and 20, peace
above 20; at least 6,000 ticks between two changes of the same pair; a peace is kept at least
12,000 ticks. Offers use the diplomat as in the original (ADT 3.4); the acceptance flags are the
opinion's thresholds. The embassy is wanted from population 15 (as the original) also in later
towns when the first town has none.

*Our build (December 2026), `src/engine/ai-plus/diplomacy.ts`:* opinions in tenths
(-1000..1000), every think moved an eighth of the way (at least one tenth) toward a target value:

| factor | tenths |
|---|---|
| personality | aggressive -350, opportunist -150, cautious +50, raider -300, builder +300, escalating -250; plus the difficulty's tendency (2.12: Leicht +150, Schwer -150) |
| power (every armed unit's ADT 2.1 army power, inside buildings too) | the other below 1/2 of ours -250 (opportunist -400), below 2/3 -150, below 4/5 -100; above 2 x ours +300, above 5/4 +150 |
| borders (nearest town halls) | below 60 cells -150, below 80 -80 |
| attacks (the military's grudge, raised per hostile attacker recorded at a town, decaying by 1/16 per think) | -40 per point, at most -600; half when the attacker is stronger than 5/4 of us |
| a town lost to a stronger nation in the last 12,000 ticks | +200 (the weaker seeks peace) |
| a town taken from them in the last 12,000 ticks | +300 (the war reached its goal) |
| crowding (residents per territory cell above the other's, borders below 80) | -80 |
| war lasting beyond 12,000 ticks (weariness) | +10 per 600 ticks, at most +400 |
| peace lasting | cautious and builder +10 per 600 ticks (at most +250); aggressive, raider, escalating +10 per 600 (at most +150) and from 24,000 ticks -10 per 600 (restless, at most -300); opportunist at most +100 |
| ceasefire lasting beyond 6,000 ticks (a truce does not last) | 15 per 600 ticks, at most 500: toward peace for the calm, toward war for the restless; the opportunist toward war when it is the stronger, toward peace when the weaker |
| a common enemy (both at war, relation 1, with the third nation) | +150 |

- **Desired relation** with a hysteresis of 10 points: from war (and no contact) ceasefire above
  -30, peace above 30; from ceasefire war below -50, peace above 30; from peace ceasefire below
  10, war below -50.
- **Offers** when the desired relation differs, the pair has contact (not 0), its last change
  (by anybody) is 6,000 ticks old, a peace 12,000 ticks old, and no offer to that nation in the
  last 3,000 ticks; from the first embassy of any town that is active with its diplomat inside,
  at most one offer per embassy and think (a second would recall the diplomat and replace the
  first errand, ADT 3.4 step 1).
  Changes are taken from the observed relation, so offers of the other side, contact, closure and
  impacts reset the timers too.
- **Acceptance flags**: peace above 10, ceasefire above -50 (the thresholds with the hysteresis in
  the offer's favour), and from war only while no fight is under way between the two (no unit of
  either attacking the other or shooting at it from a tower), because the next impact would end
  the truce at once.
- **A truce is prepared**: when the opinion asks for ceasefire or peace with a nation it is at war
  with, the nation first stands down: its army and raids against that nation end and its units
  outside its own territory stop attacking it (defenders at home still answer); it offers once no
  fight is under way. At war the military attacks only nations the opinion asks war with; without
  contact (relation 0, no embassies, so no offer is possible) it acts on hostility alone, as the
  original.
- **Embassy**: when the first town is not above 15 and the nation has no embassy (sites
  included), the largest town above 15 wants one (C[42], added to the planner's targets as the
  original adds C to its building targets, ADT 1.4).
- The military's target score includes the opinion; ceasefire and peace stop its fights (2.9
  "Peace"). Tests: `test/ai-plus-military.test.ts`.

### 2.11 Add-on

- The founder carried by ship keeps his mission (fix of S8 in `addon.md` 8.4).
  *Our build (December 2026, `expansion.ts foundingRun`):* the founding mission waits while its
  founder is aboard a ship (he keeps group 54) and goes on after the landing (2.7); a waiting
  founder whose ship request has ended asks again.
- Transport requests are removed when served, so the 50-request cap never blocks armies (S11).
  *Our build (December 2026, `naval.ts`, Enhanced only):* the cap counts only open requests; the
  planner run drops served requests no ship works for any more (ships in states 2..4 keep theirs)
  and open requests whose waiting units all left without goods; an ending Enhanced army takes its
  members off the waiting lists (`Naval.dropWaiting`), so no ship fetches them later. Classic keeps
  the cap and every served request.
- Fishing boats fish at the nearest fish to the harbour instead of random sea cells.
  *Our build (December 2026, `economy.ts fishing`):* every 150 ticks while food has room, a
  fishing boat of the gang without a fishing job gets the nearest catchable fish to the town's
  first harbour (else the town centre) that no other boat of the town is taking
  (`Naval.startFishing` with that fish); a boat that is fishing keeps its job (the original
  replaces it with a random sea cell every 150 ticks).
- Warships patrol the town's coast instead of random sea cells. *Our build (December 2026):* the
  warship's explore job (0x28, `addon.md` 8.2) draws its point within 20 cells of the coast
  nearest its town (the first ship cell of a spiral around the town hall) and sails to the
  nearest ship cell there (`military.ts shipPatrol`, called from `Ai.exploreShip` in Enhanced
  worlds); Classic keeps the random map cell.

### 2.12 Difficulty

The maintainer asked for difficulty levels (Easy, Normal, Hard), the levers being how aggressive
and how strong the computer players are. A setting **Schwierigkeit** in the world parameters of
free play and of a multiplayer session, Enhanced Edition only: Leicht, Mittel (Normal), Schwer,
default Mittel. Normal is the tuning of 2.5..2.11 exactly; Leicht is clearly gentler, Schwer
clearly stronger. Missions (also Enhanced campaigns) play on Normal.

*Our build (December 2026, `DIFFICULTY` in `src/engine/ai-plus/military.ts`):*

- **One table, on top of the personalities.** Each level is a row of numbers applied to the
  personality's (2.9 "Personalities", 2.10 tendency) where the personality is read
  (`persona(ai, ps)` = `withLevel(PERSONA[profile], level)`, `levelOf(ai)`); Normal is the
  identity (every percentage 100, every addition 0), so it plays exactly as before the setting
  existed (checked: the benchmark's whole output for Normal was byte-identical before and after).

  | lever | Leicht | Normal | Schwer |
  |---|---|---|---|
  | attack superiority (`sup`, `supMin`) | 150 % of the personality's (1.8 .. 3.0) | the personality's (1.2 .. 2.0) | 85 %, at least 1.1 (1.1 .. 1.7) |
  | minimum army (`min`) | + 4 | the personality's (6 .. 10) | - 2 (not below 6, nor below the personality's own) |
  | first main attack (`firstArmy`) | not before tick 48,000 (80 minutes) | - | - |
  | raid interval (`raid`) | 200 % | the personality's (3,000 .. 12,000, the builder none) | 50 % |
  | raid parties out at once (`parties`) | 1 | 2 | 3 |
  | first raid (`firstRaid`) | not before tick 30,000 (50 minutes) | - | - |
  | raid loss budget (`budget`: raiders lost below the fighters trained / n) | 5 | 3 | 3 |
  | offence troops K = (P - base) / div (`base`, `div`) | base + 4, div x 1.5 | the personality's (base 12 / 14, div 5 .. 8, 4 .. 5 while an army is out) | base - 2, div x 0.75 (at least 2) |
  | offence from piled-up gold (`gold`, `goldMax`) | - | - | + 1 head per 20,000 gold of the nation, at most 10 per town |
  | defence factor (`def`) | 100 % (the defence is kept) | the personality's | 110 % |
  | diplomacy tendency (`bias`, tenths) | + 150 (more peaceful) | the personality's | - 150 (more warlike) |
  | founding: the smallest town above (`found`) | 25 | 25 | 20 |
  | founding: ticks between two new towns (`foundGap`), living towns at most (`maxTowns`) | 15,000, 4 | 9,000, 6 | 6,000, 8 |
  | outposts for size: one per (`perOutpost`) people | 20 | 20 | 15 |

  The economy is the same on every level (only Schwer founds and expands for size a little earlier).
- **State.** `WorldSetup.difficulty` (0 Leicht, 1 Normal, 2 Schwer; `difficultyOf`: anything
  else is Normal), `World.difficulty`, always Normal in Classic; saved from snapshot version 29
  only when not Normal (absent = Normal, so older saves are Normal) and mixed into the hash only
  then, so Classic worlds and Enhanced Normal worlds hash as before.
- **Setting.** A row "Schwierigkeit:" (English "Difficulty:", French "Difficulté :") after
  "Friedenszeit:", values "Leicht" (English "Easy", French "Facile"), "Normal" (all three
  languages; the maintainer chose it over the game's own #295 "Mittel", December 2026) and
  "Schwer" (English "Hard", French "Difficile"); one click to the next, default Normal
  (`ui/front-end.md` 3.7, 6.1). `FreePlayParams.difficulty` goes into the free-play record
  (`Mission.difficulty`, only when not Normal; a restart keeps it) and, in multiplayer, into the
  setup and start message (`GameSetup.difficulty`, never sent by a Classic host;
  `architecture/multiplayer.md` "Editions").
- **Measured** (`tools/ai-bench.ts --difficulty`, seeds 473942186 and 1..4, 120,000 ticks, free-play
  menu defaults, with the room rule of 2.6; means per computer nation; first army / raid: the
  median tick of each nation's first):

  | | Leicht, 3 computer | Normal, 3 computer | Schwer, 3 computer | Leicht, idle human | Normal, idle human | Schwer, idle human |
  |---|---|---|---|---|---|---|
  | towns | 4.1 | 3.9 | 3.8 | 5.1 | 4.7 | 4.9 |
  | buildings | 233 | 222 | 211 | 275 | 261 | 253 |
  | population | 470 | 424 | 416 | 555 | 541 | 515 |
  | outposts | 22.3 | 21.7 | 19.1 | 27.9 | 20.6 | 23.0 |
  | fighters | 138 | 131 | 154 | 177 | 174 | 207 |
  | defenders | 63 | 60 | 65 | 85 | 76 | 88 |
  | armies (won / came back) | 4.2 (0.7 / 1.7) | 6.3 (1.5 / 3.4) | 6.6 (2.1 / 2.7) | 3.2 (0.5 / 1.6) | 6.2 (1.1 / 4.0) | 7.1 (1.2 / 4.5) |
  | first army (tick) | 50,750 | 26,300 | 22,400 | 69,650 | 30,950 | 19,550 |
  | raids (raiders lost) | 2.7 (0.3) | 4.5 (0.5) | 5.5 (1.2) | 1.6 (0.1) | 3.1 (0.1) | 4.6 (0.3) |
  | first raid (tick) | 41,300 | 19,400 | 19,550 | 42,500 | 32,750 | 19,700 |
  | fighters lost | 272 | 295 | 268 | 304 | 327 | 278 |
  | towns lost | 0.5 | 1.2 | 1.8 | 0.7 | 1.1 | 1.2 |
  | dead nations | 0 of 15 | 2 of 15 | 3 of 15 | 0 of 10 | 0 of 10 | 1 of 10 |
  | nations with a stalled town | 1 | 3 | 0 | 0 | 1 | 1 |
  | gold at the end | 507,000 | 423,000 | 421,000 | 602,000 | 597,000 | 566,000 |

  Leicht launches a third to half fewer armies, about twice as late, raids rarely, loses fewer towns and builds more
  (the economy is not hurt: more buildings and people than Normal). Schwer starts its armies
  earlier, takes more towns (won 2.1 against 1.5 with three computer players) with fewer
  retreats, raids more within the same loss budget and keeps 17..19 % more fighters; with three
  Schwer players the wars cost more towns and nations. **Gold** hardly goes down on Schwer (0..5 %).
  The gold lever does recruit (one Schwer run with and without it, three computer players, seed
  1: 440 against 375 fighters at the end), but a soldier costs 100..600 gold, so the extra ones
  cost a few ten thousand against a pile of hundreds of thousands and the pile stays. What limits
  recruiting is most likely the population (every trainee is a porter first, and the offence is
  trained only while three tenths of the people are free porters, 2.6 "Training") and the weapons
  in stock (not measured separately); the late-game gold stays a roadmap item. What the benchmark
  cannot show: whether a beginner can win on Leicht (the idle human never acts, and three computer
  players are symmetric); that is for the play tests.
- **Open.** Retune after the play tests; further levers if needed: the porter floor for the
  offence, the army's retreat ratio (0.7), Leicht's defence.
- Tests: `test/ai-plus-difficulty.test.ts` (levels and Classic, the snapshot round trip with a
  version-28 save, the hash, the free-play record and the multiplayer start message, Normal as
  the identity of every personality, the attack threshold, minimum army, raid budget and opinion
  per level, an army that launches on Schwer only, Leicht's first attack tick, offence recruiting
  and gold).

### 2.13 Human rules for the computer player (step 1: measuring switches, not a rule yet)

The maintainer's aim (December 2026): the Enhanced computer player plays by exactly the rules of
a human player, with no computer-player rule of ADT 1.14 and no information a player would not
have, so it has to look after its towns' needs, need buildings and food like a player. The worry
is that under these rules it bricks itself, as the original computer player often did even with
its rules. Three steps: (1) measure what today's computer player does under the human rules,
**without changing how it decides anything** (this section and section 4 "Human rules, step 1:
measured"); (2) teach it to look after the needs; (3) switch the rules on for real. Until step 3
nothing changes in a game: the switches below exist for the benchmark only.

**Inventory.** Every place where a rule depends on a nation being a computer player, from the
specs (ADT 1.14, 1.15, `economy.md` 3.2, 5.5, 5.8, `units-and-jobs.md` 5.7, 11, `fog-of-war.md` 6,
9, `addon.md` 5.1, `combat.md` 9.2) and from our engine (every reader of `Player.computer` and
`Ai.isComputer`, the AI groups, the AI's own scans of the world). "Advantage" and "handicap" are
for the computer player:

| # | difference | where | kind | weight | switch |
|---|---|---|---|---|---|
| 1 | happiness not computed: always 100 (crime% 0, food% and needs% 100) | `economy.md` 5.5; `Economy.updateHappiness` | advantage: births never fail (3.2), no decay from unhappiness (5.8) | the largest (section 4) | **happiness** |
| 2 | criminal divisor 36 instead of 9 (happiness below 90) or 18 | `economy.md` 3.2; `Economy.birth` | advantage: a half to a quarter of the criminals | medium (section 4) | **happiness** (with 1) |
| 3 | building decay below happiness 50 never applies (decay at money 0 does, for every nation) | `economy.md` 5.8; `Economy.decay` | advantage | follows from 1 | **happiness** (follows) |
| 4 | food gift: +2 food every 150 ticks when the hunters and bush porters found nothing | ADT 1.8; `ai-plus/economy.ts` `gather` | advantage | large: a third to a half of the computer towns' food (section 4) | **food** |
| 5 | wood and stone gifts: the stock set to 2 at 0 when nothing was found | ADT 1.8 | advantage | negligible / small (section 4) | none: kept (maintainer decision 2026-12-03) |
| 6 | imports from other races are free for a computer buyer, and its money does not limit them | ADT 4.4; `Trade.exchange` | advantage | negligible (section 4) | **imports** |
| 7 | only the porter gang (group 50) hauls; the other porters are the trainees | ADT 1.10; `Logistics.haulGroup` | structural: it caps hauling and keeps trainees free; the AI's own mechanism, a player has no such group | today's planner is built on it | **hauling** |
| 8 | no leisure job: idle porters never walk off to full houses, taverns and circuses | `units-and-jobs.md` 5.7, 11.2; `Economy.foundTown` | advantage (small: porters stay at hand) | small | **hauling** (with 7) |
| 9 | the free-play start: an active town hall with the builder, two porters and the start goods at once; a player starts with a lone founder | ADT 1.14; `world/populate.ts` | advantage (the founder's walk and the hall's completion, a few hundred ticks); the player chooses his site | small | listed: map setup, and the benchmark has no acting player to compare |
| 10 | no fog of war: every AI scan reads the simulation. The Enhanced gatherers search the whole map for wood and stone (2.5), the site finder and the mine search take unexplored cells, founding sites are searched anywhere (2.7), and the military knows every enemy town and the power of its defenders (`rankTargets`, `powerNear`, 2.9) | `fog-of-war.md` 6 ("AI: no vision"), 9; `ai-plus/*` | information advantage | not measured; likely large for the whole-map gatherers and the target choice | listed: fog is display state of each machine, the simulation keeps no vision per nation; a switch needs a vision model in the simulation (a step 3 question) |
| 11 | placement: a player's click needs the footprint plus one cell currently visible; the simulation does not test it, so the computer player places in unseen cells | `fog-of-war.md` 6; `units-and-jobs.md` 6.1.1 | information advantage | part of 10 | listed (with 10) |
| 12 | intruders: every step of a foreign unit in a computer town's territory and every strike on its units are recorded for its defence; a player hears "town attacked" only for buildings | ADT 2.2; `Ai.stepped`, `Ai.alert` | information advantage | small | listed |
| 13 | the outpost garrison: a completed outpost of a computer town files one archer worker request per garrison place; a player orders archers in by hand | `combat.md` 9.2; `Logistics.complete` | neutral (an automation of a player's order) | - | listed |
| 14 | AI groups 50..54 (porter gang, gatherer gangs, defence, founder): units in them are not free, so worker requests and the dispatcher leave them alone; a player's selection groups do nothing of that kind | ADT 0, 1.8, 1.10; `Logistics.free` | neutral (structural, as 7) | - | listed |
| 15 | founding: the AI calls the founding without the command's placement test at that moment (its own test checked the site when it was chosen) | ADT 1.12; `units-and-jobs.md` 11.7; `Logistics.found(..., false)` | neutral apart from 10 | - | listed |
| 16 | add-on: the head of a computer ship's door queue is admitted from any distance, a human ship's only from closer than 4 | `addon.md` 5.1; `Naval` boarding | advantage (faster boarding) | small, add-on only | listed: the benchmark builds no island worlds |
| 17 | no advisor, no goal job (computer nations have no mission goals), no cheats, no human-only player jobs | ADT 1.14; `Economy.setupPlayers`, `World` cheat command | neutral (display, missions) | - | - |
| 18 | a new computer town's research slider starts at 40 (the AI writes it every 150 ticks anyway) | `units-and-jobs.md` 11.2 | neutral | - | - |
| 19 | the Enhanced fix D2-3 (a destroyed town's orphaned research mark) applies only to nations played by a person | D2; `Economy.releaseLostTownMark` | neutral (a panel fix) | - | - |
| 20 | the motivation slider is always 0 | ADT 1.9; `ai-town.ts` `sliders` | a decision of the computer player, not a rule (it forgoes the bonus) | section 4 | none: the AI's decisions stay in step 1 |
| 21 | Classic only: the computer planner's site is placed without the simulation's placement test, with the mask + 0x100 (no mountains); the Enhanced planner uses the player's test | ADT 1.5; `Logistics.placeSite` | Classic | - | - |
| 22 | network games have no computer players | ADT 1.1 | - | - | - |
| 23 | the computer's army and defence walks are plain follow-path walks, not player orders, so the walkers answer strikes and the help rule on the way; a player's move order suppresses retaliation and fleeing while it lasts (his way around it is the patrol button); the Classic army's shared-cell group move exists only for computer armies | `combat.md` 7.2 ("What is a player order"); `units-and-jobs.md` 4.7 "Moves of a computer army"; `ai-plus/military.ts` `moveGroup` | small advantage (or just different) | not measured | listed |
| 24 | attack assignment: the army and the defence give each fighter an attack on a target chosen anywhere (with the retarget flag, like a player's attack); a player's attack order is a click on a drawn target | `fog-of-war.md` 6; `ai-plus/military.ts` `assignTargets`, `respond` | information advantage | part of 10 | listed (with 10) |
| 25 | add-on navy: units of a computer nation file transport requests and wait at the shore, the naval planner sends ships and ferries them; a player loads and steers his ships himself | `addon.md` 8; `Naval` requests | neutral (an automation of ship orders) | add-on only | listed |
| 26 | the computer's scouts use the explore job (0x28), which no player command creates; it keeps no exploration memory | `fog-of-war.md` 6; ADT 2.3 | neutral (cosmetic) | - | - |

Searched and not found (as ADT 1.15 for the original): no extra money, goods (beyond 4 and 5),
units, training price or speed, research speed, combat values or vision for computer players.
Open questions that the specs do not settle: none for the computer/human rules above (row 10
reads the harvest order as a click on a drawn object, `fog-of-war.md` 6, so a player cannot harvest
what he cannot see). One question about the computer player itself came up in the measurement:
the order of the open-need set, which decides the planner's "most urgent need" (section 4, "Human
rules, step 1", at its end).

**The switches.** `WorldSetup.humanRules` / `World.humanRules`: bits of `HumanRule`
(`src/engine/economy.ts`), Enhanced worlds only (a Classic world keeps 0 whatever it is given),
each off by default, each giving every Enhanced computer town one rule of a human town:

| switch | bit | what changes for an Enhanced computer town | code |
|---|---|---|---|
| happiness | 1 | the human formula of `economy.md` 5.5 (crime%, food%, needs%, the motivation bonus; the computer player's motivation slider stays 0) instead of 100, and the criminal divisor 9 / 18 instead of 36 (3.2); births by happiness (3.2) and decay below 50 (5.8) follow, since both read the town's happiness; no advisor lines | `Economy.updateHappiness`, `Economy.birth`, `happinessFormula` |
| food | 2 | no +2 food gift (ADT 1.8; the wood and stone gifts stay) | `ai-plus/economy.ts` `gather` |
| imports | 4 | a computer buyer pays the seller's price for an import from another race, and its money limits the amount, as for a human (ADT 4.4) | `Trade.exchange` |
| hauling | 8 | the human porter rules: every free porter of group 0 hauls (haul group 0 instead of the gang's 50, ADT 1.10), and the town gets the human leisure job (`units-and-jobs.md` 5.7) | `Logistics.haulGroup`, `Economy.foundTown` |

Stored in the snapshot from version 31 only when set (older saves load with none), mixed into the
hash only when set, so every other world hashes as before; no menu, no multiplayer setup, no
text: only `tools/ai-bench.ts --rules happiness,food,imports,hauling` (or `all`) sets them. **Off
is unchanged**: the off paths draw no new rand() and reorder nothing. Checked: the world hashes at
10,000 / 20,000 / 30,000 ticks of free-play worlds (Classic and Enhanced, idle human and three
computer players, seeds 473942186, 1, 2, the Enhanced three-computer worlds also with
`--peace 120000`) are identical to the tree before the switches, with the switches absent and
with 0 given; Classic worlds given all four switches too. Rows 9..16 and 23..26 are listed, not switched:
rows 10, 11 and 24 need vision in the simulation, rows 9, 16 and 25 cannot be measured with the
benchmark (no acting player, no island worlds), rows 12..15, 23 and 26 are neutral or minor.

Tests: `test/human-rules.test.ts` (the setting and Classic ignoring it, the snapshot round trip
with a version-30 save, the hash only when set, the formula as a function; on a free-play world:
the human formula for a computer town with one open need (83, without the switch 100), the
criminal divisor, a birth rolled below 80 and decay below 50, the paid import limited by money,
haul group and leisure job, no food gift for towns that find nothing edible).

**Step 2: the maintainer's requirements (2026-12-03, after the step 1 measurements).**

- **Growth.** A computer nation that grows somewhat slower in the late game under the human rules
  is acceptable: not an aim, not a fault.
- **Early game.** The room the Enhanced computer player leaves at the start (no early raids with
  hunters as in Classic) is wanted and must stay: a step-2 change must not bring the first army or
  the first raid earlier.
- **Motivation slider.** Costly; players rarely use it because the gold is wanted for training
  units. The computer player may use it, last of the step-2 items, capped, and with a gold floor
  kept for training.
- **Foreign luxuries.** Hard to get for every player, and impossible for one who fights the other
  nations (no trade at war). The maintainer suggests weakening their weight on happiness in the
  Enhanced Edition for everyone (a rule, not only for the computer player); the form is to be
  decided (e.g. both foreign luxuries counted as one need: ceiling 83 for a town with everything
  else in order; or not counted at all: ceiling 100).
- **Food.** More gatherers, sized dynamically toward the food goal: hunters and farms. The
  Enhanced Edition's 4 food per crop (R3) made farms work well for players; the computer player
  should use farms and the crop conversion too. To be tuned by trying.
- **Own luxury.** Hard for players as well. The maintainer sees the main cause in the porters:
  they pile up in front of the stores when carrying crops and wood to the luxury works. To be
  looked into; an Enhanced Edition change to the original's behaviour is acceptable here (if the
  pile-up is a deviation of our build from the original, it is a Classic fidelity fix instead).
- **Police.** Building as many as the town's people need was always fine for a player; the
  computer player should do the same.
- **Hauling.** The computer player's porter handling and the pile-ups at the stores may be
  optimised (with the gang rework that the hauling switch needs, step 1).
- **Repairs.** With care: when decay strikes every building at once, the computer player must not
  spend itself repairing 50 buildings instead of expanding. A cap per town, and towers (defence)
  first, especially while fighting.
- **Fog of war.** Wanted: the computer player has to find the player and the other nations
  first, with its scouts (useless in Classic), and gets what a player gets from foreign embassies
  and markets (`fog-of-war.md`: a foreign embassy adds its vision once diplomatic contact exists,
  a foreign market at peace). Needs a deterministic vision state per nation in the simulation
  (saved in the snapshot); a later round.

Order of work: round 1 food and need buildings (step 1: together they lift happiness to about
82), with a diagnosis of the own luxury and of the porter pile-up; then the own luxury and
hauling, police, motivation, foreign trade (after the rule decision), repairs, fog.

## 3. Phases

| phase | content | depends on |
|---|---|---|
| 0 | edition switch (roadmap) | - |
| 1 | benchmark tool (section 4); enhanced AI skeleton (module, state, snapshot, dispatch) | 0 |
| 2 | economy and planner (2.5, 2.6, 2.8), the stall fixes S1..S7 (implemented December 2026) | 1 |
| 3 | expansion (2.7), founding fixes S8, garrisons S9 (implemented December 2026; the watchtower scouts with 2.9) | 2 |
| 4 | military (2.9), add-on fixes (2.11) (implemented December 2026) | 1 |
| 5 | diplomacy (2.10) (implemented December 2026) | 4 |
| 6 | rules R1 peace time, R3 food, R4 selection | 0 |
| 7 | map types R2 | 0 (ships: Gold data) |
| 8 | difficulty (2.12) and room for outposts (2.6) (implemented December 2026) | 4, 5 |

## 4. Benchmark

A tool (`tools/ai-bench.ts`, runs headless with the game data) plays free-play worlds with an
idle human or with three computer players, for a list of seeds and both editions, and prints per
nation every 10,000 ticks: towns, buildings, sites, population, territory cells, outposts,
units by role, army power, research count, money, and stall flags (wood at 0 for 5,000 ticks, a
want without a site for 10 evaluations, no new building for 20,000 ticks). It is the measure
for every change of section 2 and for the balance decisions of principle 3.

*Our build (December 2026), the economy columns:* `area` counts the cells of the blocks the
nation's towns own (the AI's own block count is inflated by the count quirk of `economy.md`
11.5: a Classic nation without outposts showed 8,952 cells for four towns); `wh` the completed
warehouses; `iron` the iron in the stores of the nation's towns; `mines` the completed mines; the
stall flags by cause: **W** wood at 0 for 5,000 ticks, **B** no new building
for 20,000 ticks although the town wanted one in the last 2,000 ticks (its build queue, or the
Enhanced planner's wanted types, not empty), counted as **X** instead of B once the map has no
stone left (stones never come back, `units-and-jobs.md` 7.5); each report prints the trees and
stones left. `--peace <ticks>` gives Enhanced worlds a peace time (R1), so the economy can be
measured without wars; `--difficulty 0|1|2` the computer players' level (2.12). Also counted per
nation: buildings torn down to make room (2.6, from the planner's `razed` tick), towns that had no
house site left at a check every 3,000 ticks (the site finder, read-only), and the ticks of the
first army and the first raid. For the human rules (2.13): `--rules happiness,food,imports,hauling`
(or `all`) sets the measuring switches, and the needs columns (read-only, also with every switch
off) give per nation and report the happiness as the world keeps it (h) and what the human
formula of `economy.md` 5.5 gives on the same towns (hf, the same function, `happinessFormula`),
their means and the towns below 80 and 50, the open needs per kind, food% and the towns below one
round's food, birth attempts and those failed by happiness, births, criminals born and alive,
decay (hit points lost, building hits), need buildings completed and staffed per kind, merchant
imports from other races (goods, luxuries, gold paid and not paid), the motivation that would lift
every town to 80, and the porters in the gang and outside it; birth rolls, births, decay and the
merchant's exchange are counted by wrapping the world's methods (no state of their own).
`--json` prints the same as one line per nation and report, plus one line per computer town (its
first tick below 80 and 50 with its population and open needs then) and one per run (the share of
the time each pair of nations was at peace). Found while checking the tool (December 2026, not
changed): the room check above calls the Enhanced site finder, which draws two rand() per call
(its padding, 2.6), so every 3,000 ticks the benchmark draws two numbers per computer town from
the world's generator. Its worlds are therefore not bit-identical to unobserved ones and its
hashes cannot be compared with a plain world's; every row is perturbed the same way, so the
comparisons hold (saving and restoring the generator's state around the check would make it a
pure observer, at the price of every table above changing a little).

*Measured (December 2026; seeds 473942186, 1, 2, 3, 4; 120,000 ticks; free-play menu defaults;
means per computer nation; the Enhanced military and diplomacy of 2.9, 2.10 included, peace =
`--peace 120000`; the two Enhanced rows without peace re-measured with the room rule of 2.6 on
Normal, 2.12; the tree before it gave 4.0 towns, 217 buildings, 421 people, 21.2 outposts, 1 dead
nation with three computer players and 4.7 towns, 261 buildings, 533 people, 17.7 outposts with
an idle human):*

| run | towns | buildings | population | area (cells) | outposts | warehouses | nations with a stalled town | dead nations | gold |
|---|---|---|---|---|---|---|---|---|---|
| Classic, idle human | 3.3 | 136 | 331 | 4,924 | 0 | 4.1 | 3 of 10 (W 1, B 2) | 1 | 362,000 |
| Enhanced, idle human | 4.7 | 261 | 541 | 18,438 | 20.6 | 15.3 | 1 of 10 (B 1) | 0 | 597,000 |
| Enhanced, idle human, peace | 6.2 | 288 | 605 | 20,936 | 23.2 | 17.2 | 0 of 10 | 0 | 712,000 |
| Classic, three computer players | 2.5 | 117 | 278 | 3,680 | 0 | 3.5 | 6 of 15 (B 6) | 0 | 320,000 |
| Enhanced, three computer players | 3.9 | 222 | 424 | 15,360 | 21.7 | 12.5 | 3 of 15 (B 3) | 2 | 423,000 |
| Enhanced, three computer players, peace | 4.8 | 249 | 481 | 16,427 | 27.7 | 12.7 | 0 of 15 | 0 | 503,000 |

Over time (idle human; buildings at 40,000 / 80,000 / 120,000 ticks): Classic 55 / 122 / 136,
Enhanced 117 / 245 / 259, Enhanced with peace 125 / 282 / 288. The Enhanced nations build until
the map's stone is used up, on these 256 x 256 maps between about 80,000 and 100,000 ticks; after
that their wants wait for stone that no longer exists (X: 3 of 10 and 5 of 15 nations at 120,000,
all of them with peace). The three B flags of the runs with wars are of the same kind: the map's
stone had reached 0 and the rubble of towns destroyed in the wars brought back a few stones
(7..127), which ends the X count without feeding the towns. Gold piles up in both editions: buildings cost no gold, research is
complete by about 40,000 ticks, and training is the only other use; it is not a stall (no
want waits for gold). The dead nations and the towns lost come from the wars of 2.9 (Classic
loses a nation on one seed too). Per tick the Enhanced runs take about 3 times as long as
Classic (44 s against 15 s for seed 3 with three computer players), mostly for the larger world
(twice the units walking and fighting); the economy and planner jobs are about 14 % of the run
time.

**Iron without the conversion (maintainer decision 2026-12-03, 2.5 "Iron").** Measured with a
scratch copy of the tool that counted every iron gain of the computer towns (the instrumentation
is not in the tree). Enhanced only, seeds 473942186, 1, 2, 3, 4, 120,000 ticks, means per computer
nation; "before" is the tree of 2026-12-03 with the conversion (its rows differ from the table
above, which was measured on an older tree).

Where the iron came from before (per nation over the run; idle human / idle human with peace /
three computer players / three computer players with peace): the conversion 352 / 374 / 227 /
266, the mines 40 / 41 / 35 / 44, the first town's start goods 15 (free play, resources setting
of the menu); nothing else (the iron porters brought to the stores was the mines' output). So
the conversion made 82..87 % of all iron. Merchants moved 30..115 iron per nation between the own
towns and imported 0.3..9.5 from other races. Iron-cost buildings (`dv.odb`, every race): large
house 3, large outpost 3, bank 5, temple 1, creature yard (and its counterparts) 8, mage tower
(and its counterparts) 25; the watchtower costs none.

New towns (ten seeds, 473942186 and 1..9, for the tails; the town counts from its active town
hall; 10 ticks are one second at normal speed; "3 iron" is read from the store, which an open site
may empty as the iron arrives, so those times can be late): before, a new town had 3 iron (a large
house or outpost) after a median 11,750..15,050 ticks (the fastest 4,250..4,750) and placed its
first iron-cost site after a median 12,300..16,250 ticks; 77 of 385 new towns placed one within
their first 10,000 ticks, the fastest after 1,850 ticks, every one of them a **large outpost**
placed as the key building before its iron was there (2.6; the conversion then delivered it).
These are sites placed, not buildings completed. After: 3 iron after a median 29,900..38,050 ticks
(the fastest 14,600), the first iron-cost site after 27,950..29,150 ticks, and 1 of 398 new towns
placed one within its first 10,000 ticks (a large outpost after 7,700 ticks); their first mine site
after a median 12,200..15,400 ticks, complete after 16,400..20,300. Merchants brought a new town
2..6 iron over its whole life.

| run | towns | buildings | population | area (cells) | outposts (large) | large houses | fighters | iron in stock | mines | nations with a stalled town | dead nations | gold |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| idle human, before | 4.2 | 245 | 509 | 18,779 | 19.9 (18.7) | 21.1 | 188 | 68 | 4.5 | 0 of 10 | 1 | 544,000 |
| idle human, after | 4.4 | 273 | 472 | 17,001 | 25.5 (14.1) | 8.2 | 146 | 64 | 6.2 | 1 of 10 (B 1) | 0 | 277,000 |
| idle human, peace, before | 5.3 | 275 | 569 | 20,182 | 21.6 (18.9) | 19.5 | 226 | 118 | 4.0 | 0 of 10 | 0 | 600,000 |
| idle human, peace, after | 5.4 | 285 | 515 | 18,068 | 23.9 (11.8) | 8.2 | 203 | 111 | 5.9 | 0 of 10 | 0 | 362,000 |
| three computer players, before | 3.8 | 216 | 421 | 15,146 | 18.6 (17.5) | 11.4 | 128 | 53 | 3.7 | 4 of 15 (B 4) | 1 | 412,000 |
| three computer players, after | 3.9 | 229 | 413 | 14,003 | 23.3 (12.2) | 6.6 | 137 | 55 | 4.3 | 1 of 15 (B 1) | 2 | 283,000 |
| three computer players, peace, before | 4.6 | 247 | 489 | 16,880 | 27.1 (25.4) | 11.9 | 188 | 94 | 3.3 | 0 of 15 | 0 | 466,000 |
| three computer players, peace, after | 4.4 | 249 | 450 | 14,389 | 26.6 (13.1) | 7.7 | 176 | 88 | 5.1 | 0 of 15 | 0 | 327,000 |

After the change the mines make all the iron: 274 / 330 / 228 / 246 per nation (they run more:
before they mostly rested with the iron wanted in stock). Towns, buildings and stalls hold, but
**the aim of no real loss is not met: people are 2..10 % fewer, area 8..15 % smaller and fighters
up to 22 % fewer** (one row 7 % more; on ten seeds, 473942186 and 1..9: people 528 -> 482,
580 -> 508, 429 -> 419, 493 -> 455; area 19,319 -> 17,488, 20,323 -> 18,441, 15,405 -> 14,497,
16,940 -> 14,619; the two halves of those ten seeds differ by up to 4 % in people and 1,000
cells). The loss sits in the iron-cost buildings: a third to three fifths fewer large houses
(houses take their place: more buildings for the same people) and a quarter to a half fewer large
outposts, mostly in young towns, which now wait for their own mine (new towns that never get a
mine place almost no iron-cost building: 0.0..0.5 per town, before 4.9..6.5). The gap opens early
(people at 40,000 / 80,000 / 120,000 ticks: idle human 234 / 487 / 509 before, 207 / 438 / 472
after; three computer players 236 / 405 / 421 before, 202 / 384 / 413 after). None of the further
supply measures tried (2.5 "Iron") recovered it. The other difficulties (2.12; three computer
players, seeds 473942186 and 1..4, before -> after): Leicht people 438 -> 427, area 15,181 ->
13,177, fighters 135 -> 131, stalled nations 1 -> 0 of 15, dead 0 -> 0; Schwer people 395 -> 387,
area 14,440 -> 13,300, fighters 163 -> 125 (likely its extra recruits waiting for weapons, which
want iron; not measured), stalled nations 0 -> 4 of 15 (no building; Normal went 4 -> 1 on the
same seeds, so five seeds are noise here), dead 3 -> 2. Not measured at all: the add-on's island
maps, where a town on an island without a mountain now gets iron only by merchants. Gold is 30..49 % lower; most of it is likely the
bank (5 iron; about 1.8 instead of 3.4 per nation with an idle human, and only an active bank
raises a town's tax by half, `economy.md` 4.2) and the fewer taxpayers (not measured in detail);
gold is not used beyond training, as above.

The computer-player rules of ADT 1.14 that stay, measured on the "before" runs (per nation over
120,000 ticks, the same four rows):

| rule | measured | weight |
|---|---|---|
| free imports (4.4) | gold the computer buyers did not pay: 55 / 253 / 128 / 617 (the most for one nation 6,695; after the change 100 / 64 / 302 / 202); 7..35 goods imported from other races, of them 0.3..9.5 iron (after: 0..1.9) | negligible: below 0.2 % of the gold the nations hold; trade with other races needs peace, and the idle human has no market |
| wood gift | 20 / 0 / 24 / 1 wood | negligible |
| stone gift | 69 / 87 / 102 / 271 stone | small; mostly after the map's stone is used up |
| food gift | 2,473 / 3,291 / 2,550 / 3,769 food | large: 32 / 37 / 42 / 52 % of the food the towns received (hunters and bush porters search only 40 cells, 2.5) |
| criminal divisor 36 | 36 / 14 / 32 / 13 criminals born | a happy human town (divisor 18) would have had 66 / 29 / 58 / 26, an unhappy one (9) 147 / 63 / 133 / 59 |
| happiness fixed at 100 | the human formula (`economy.md` 5.5, without motivation) on these towns, sampled every 3,000 ticks: mean 52..54, below 80 in 82..86 % of the samples, below 50 in 65..71 % | the largest: below 80 a human town's births start to fail, below 50 its buildings decay; a computer player under the human rules would of course tend its needs and food differently (measured with the switch below, "Human rules, step 1") |
| only gang porters haul, motivation slider 0 | hauling: with the human rule today's computer player freezes at its start (below, "Human rules, step 1"); motivation: below | |

The play-tester's save of IA 7g, loaded as an Enhanced world (the Sajiki town of 34 buildings on
a full lone-town-hall territory, wood at 0 from two mines, no warehouse, capacity 25): Classic
places 1 building in 40,000 ticks; Enhanced pauses both mines, places the outpost toward the
stone as its key building and then the warehouses, and stands at 71 buildings (and 2 sites), 151
people, 4 warehouses (capacity 125) and 6 outposts after 40,000 ticks. (An earlier build, which
placed the outpost only with its goods in stock, had let the territory fill up until no site was
left even for the outpost; that town recovered by tearing down a house, 2.6 "Making room".)

The navy with the add-on rules (Gold data, all three races computer players, development Mittel,
seeds 1..6, 30,000 ticks; nations with a completed harbour, a completed shipyard, a fishing boat
and a transport ship / nations without any naval building): island free play (`InfiniteAO.mdb`
record 0) Classic 16 of 18 / 1, Enhanced 16 of 18 / 0; Binnenmeer Classic 7 of 18 / 9,
Enhanced 15 of 18 / 0; Küsten Classic 8 of 18 / 7, Enhanced 18 of 18 / 0. (Before the shore
search of 2.6 the Enhanced site finder looked for harbours only inside the territory, where most
start towns on a large sea have no coast.)

**Human rules, step 1: measured (December 2026, 2.13).** Today's Enhanced computer player (this
tree, the iron change of 2.5 included, its decisions unchanged) with the measuring switches of
2.13, rung by rung: `tools/ai-bench.ts --edition enhanced --rules ... --json`, Normal, ten seeds
(473942186 and 1..9), 120,000 ticks, free-play menu defaults, a report every 10,000 ticks; means
per computer nation (20 with an idle human, 30 with three computer players). "Halves": the people
on the seeds 473942186, 1..4 and on 5..9; with a switch on, the random stream parts within the
first few thousand ticks, so the seeds are not paired, and a difference smaller than the gap
between the two halves (2..4 % with every switch off, up to 12 % with a switch on) is noise. h is the towns' happiness as the world
keeps it (100 for computer towns without the happiness switch), hf what the human formula of
`economy.md` 5.5 gives on the same towns (with the happiness switch off a passive column: no
birth, criminal or decay follows from it); towns below 80 / 50 are counted per nation. The "off"
rows reproduce the ten-seed figures of the iron paragraph above to the unit (482 / 508 / 419 / 455
people, 17,488 / 18,441 / 14,497 / 14,619 cells), so the new columns and their wrapped methods
change nothing in the worlds.

| run | people (halves) | area (cells) | fighters | towns | buildings | dead / stalled nations | h (hf) | towns below 80 / 50 | births failed of tried | decay (hit points) | criminals born / alive | gold |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **idle human**, off | 482 (472 / 492) | 17,488 | 156 | 4.7 | 276 | 0 / 1 of 20 | 100 (48) | 0 / 0 (hf 4.2 / 3.6) | 0 of 969 | 0 | 26 / 0.8 | 273,000 |
| + happiness | 427 (421 / 432) | 16,270 | 139 | 4.5 | 255 | 1 / 4 of 20 | 51 | 4.2 / 3.0 | 3,024 of 3,852 | 43,704 | 84 / 5.4 | 148,000 |
| + no food gift | 383 (398 / 368) | 14,351 | 131 | 4.0 | 226 | 3 / 2 of 20 | 44 | 3.9 / 3.2 | 2,888 of 3,618 | 43,127 | 76 / 6.3 | 159,000 |
| + paid imports | 390 (411 / 368) | 14,142 | 133 | 4.0 | 227 | 3 / 2 of 20 | 44 | 3.9 / 3.2 | 2,914 of 3,648 | 43,386 | 77 / 5.6 | 161,000 |
| **idle human, peace**, off | 508 (515 / 500) | 18,441 | 199 | 5.5 | 286 | 0 / 0 of 20 | 100 (50) | 0 / 0 (hf 4.9 / 4.0) | 0 of 493 | 0 | 12 / 0.1 | 329,000 |
| + happiness | 497 (485 / 509) | 18,005 | 183 | 5.5 | 280 | 0 / 0 of 20 | 50 | 5.0 / 3.8 | 1,686 of 2,211 | 47,061 | 54 / 3.8 | 232,000 |
| + no food gift | 489 (493 / 485) | 16,885 | 185 | 5.3 | 274 | 0 / 0 of 20 | 45 | 5.1 / 4.3 | 1,988 of 2,514 | 53,051 | 55 / 4.5 | 243,000 |
| + paid imports | 496 (506 / 486) | 16,831 | 188 | 5.3 | 276 | 0 / 0 of 20 | 45 | 5.2 / 4.2 | 2,008 of 2,537 | 53,250 | 55 / 3.4 | 240,000 |
| **three computer players**, off | 419 (413 / 425) | 14,497 | 133 | 4.0 | 240 | 3 / 3 of 30 | 100 (48) | 0 / 0 (hf 3.5 / 3.1) | 0 of 920 | 0 | 25 / 0.4 | 264,000 |
| + happiness | 345 (332 / 358) | 13,424 | 119 | 3.6 | 212 | 4 / 1 of 30 | 50 | 3.2 / 2.5 | 2,558 of 3,261 | 41,371 | 71 / 3.0 | 169,000 |
| + no food gift | 334 (334 / 334) | 11,936 | 106 | 3.8 | 205 | 2 / 3 of 30 | 46 | 3.7 / 3.0 | 3,027 of 3,737 | 40,961 | 74 / 3.8 | 146,000 |
| + paid imports | 343 (338 / 349) | 12,173 | 112 | 3.9 | 207 | 3 / 5 of 30 | 47 | 3.7 / 2.9 | 3,055 of 3,776 | 41,129 | 75 / 3.3 | 151,000 |
| **three computer players, peace**, off | 455 (450 / 461) | 14,619 | 178 | 4.5 | 257 | 0 / 0 of 30 | 100 (47) | 0 / 0 (hf 4.1 / 3.6) | 0 of 444 | 1,349 | 11 / 0.4 | 322,000 |
| + happiness | 411 (405 / 416) | 14,089 | 156 | 4.4 | 230 | 0 / 0 of 30 | 50 | 4.1 / 2.8 | 1,485 of 1,924 | 43,378 | 45 / 4.7 | 218,000 |
| + no food gift | 397 (392 / 403) | 13,606 | 154 | 4.3 | 224 | 0 / 0 of 30 | 44 | 4.2 / 3.6 | 1,880 of 2,348 | 45,514 | 49 / 5.8 | 218,000 |
| + paid imports | 416 (409 / 422) | 13,864 | 157 | 4.4 | 231 | 0 / 0 of 30 | 43 | 4.3 / 3.7 | 1,915 of 2,389 | 46,372 | 50 / 4.9 | 226,000 |

The happiness rule is the one that bites; the food gift counts once happiness counts; paid
imports cost each nation 120..410 gold over the run and change nothing else (with imports alone
every other column equals "off", since the payment draws no random number). At the ladder's end
against "off": people -19 % with an idle human, -2 % with peace, -18 % with three computer players,
-9 % with peace; area -19 / -9 / -16 / -5 %; fighters -15 / -6 / -16 / -12 %; gold -41 / -27 /
-43 / -30 %. Four fifths of the birth attempts fail, buildings lose 41,000..53,000 hit points per
nation, three to five times as many criminals are born. **No nation dies or stalls in peace**;
with wars 3 of 20 nations died in the idle-human runs instead of none (the two computer nations
fight each other) and 3 of 30 with three computer players as before, too few to tell from noise;
the stall flags (B) stay within the noise (1..5).

The food-gift rung on top of the happiness rule moves the people by -2..-10 %, within the
halves' gap in three of the four modes; what it does move is h (by 4..7 points), the share of
town samples below one round's food (61..65 % -> 80..84 %) and the first break of the start towns
(about 9,000 -> 5,500 ticks, below).

The other rungs alone (people (halves), area, fighters, dead / stalled nations, gold):

| run | idle human | idle human, peace | three computer players | three computer players, peace |
|---|---|---|---|---|
| food alone | 479 (505 / 454) people, 18,083 cells, 169 fighters, dead / stalled 0 / 2, gold 287,156 | 497 (509 / 484) people, 17,997 cells, 191 fighters, dead / stalled 0 / 0, gold 335,435 | 381 (367 / 394) people, 13,545 cells, 115 fighters, dead / stalled 3 / 7, gold 255,834 | 446 (435 / 456) people, 14,772 cells, 173 fighters, dead / stalled 0 / 0, gold 296,872 |
| imports alone | 482 (472 / 492) people, 17,488 cells, 156 fighters, dead / stalled 0 / 1, gold 273,180 | 508 (515 / 500) people, 18,441 cells, 199 fighters, dead / stalled 0 / 0, gold 328,450 | 419 (413 / 425) people, 14,497 cells, 133 fighters, dead / stalled 3 / 3, gold 263,614 | 455 (450 / 461) people, 14,619 cells, 178 fighters, dead / stalled 0 / 0, gold 321,804 |
| hauling alone | 4 (4 / 4) people, 1,492 cells, 0 fighters, dead / stalled 0 / 0, gold 6,722 | 4 (4 / 4) people, 1,492 cells, 0 fighters, dead / stalled 0 / 0, gold 6,722 | 4 (4 / 4) people, 1,492 cells, 0 fighters, dead / stalled 0 / 0, gold 7,388 | 4 (4 / 4) people, 1,492 cells, 0 fighters, dead / stalled 0 / 0, gold 7,388 |

Food alone (without the happiness rule) changes no rule the computer player feels: food is only
eaten (nothing costs food, there is no starvation, `economy.md` 3.5), so an empty store does
nothing without the formula; what moves is the market settings and how often the gatherers go out
(they work while the store has room), within or near the noise (people -1..-9 %, the -9 % with
three computer players and wars, where the halves differ by 7 %). Hauling alone: below.

**Human hauling cannot be measured with today's computer player: every town freezes at its
start.** A free-play computer town starts with two porters; the porter gang (ADT 1.10, 2.5
"Porters") wants 2 below six porters and leaves nobody outside at that size, so both porters
join group 50 as soon as each is free. Under the human porter rule only group 0 hauls: the two
porters carry goods until the gang has taken them (within the first 200..800 ticks; in some towns
that was enough for the school), then nothing is hauled any more, and the training gate (a free
group-0 porter, ADT 1.7) never opens: in all 80 runs (four modes, ten
seeds, hauling alone and all four switches) every computer town stood at 4 people, its
town hall, the school (complete or still a site) and a house site waiting for goods, for 120,000
ticks. This is not a measure of transport capacity; the rule can only be measured once step 2
drops the gang (a player has no such group: his free porters both haul and become trainees,
which is what the gang was made to separate, IA 7a item B). The "all on" rung is therefore the
same freeze, and the ladder above ends at paid imports.

Over time (the ladder's three main rows; h, food% and failed births per nation's towns):

| run | people at 20,000 / 40,000 / 60,000 / 80,000 / 100,000 / 120,000 ticks | h (hf when off), same ticks | food% (towns), same ticks | births failed in the interval before (%), same ticks |
|---|---|---|---|---|
| **idle human**, off | 78 / 210 / 330 / 440 / 468 / 482 | 72 / 58 / 54 / 50 / 51 / 48 | 84 / 51 / 37 / 28 / 28 / 22 | 0 / 0 / 0 / 0 / 0 / 0 |
| happiness on | 61 / 139 / 237 / 326 / 404 / 427 | 76 / 63 / 59 / 53 / 53 / 51 | 96 / 60 / 51 / 36 / 34 / 27 | 56 / 71 / 79 / 81 / 82 / 82 |
| happiness, food, imports on | 52 / 128 / 216 / 293 / 370 / 390 | 70 / 59 / 52 / 48 / 48 / 44 | 66 / 43 / 28 / 22 / 22 / 13 | 66 / 76 / 80 / 81 / 82 / 83 |
| **idle human, peace**, off | 79 / 206 / 368 / 495 / 508 / 508 | 70 / 64 / 55 / 52 / 52 / 50 | 79 / 60 / 42 / 33 / 30 / 24 | 0 / 0 / 0 / 0 / 0 / 0 |
| happiness on | 61 / 147 / 269 / 404 / 483 / 497 | 75 / 68 / 57 / 55 / 52 / 50 | 94 / 68 / 47 / 44 / 32 / 31 | 56 / 71 / 78 / 81 / 82 / 82 |
| happiness, food, imports on | 54 / 142 / 264 / 394 / 480 / 496 | 69 / 55 / 53 / 48 / 45 / 45 | 63 / 35 / 31 / 23 / 14 / 14 | 65 / 76 / 80 / 82 / 82 / 84 |
| **three computer players**, off | 78 / 196 / 307 / 381 / 408 / 419 | 71 / 57 / 52 / 51 / 50 / 48 | 82 / 45 / 33 / 30 / 26 / 19 | 0 / 0 / 0 / 0 / 0 / 0 |
| happiness on | 59 / 135 / 226 / 310 / 338 / 345 | 75 / 62 / 56 / 56 / 53 / 50 | 90 / 55 / 36 / 36 / 30 / 25 | 58 / 73 / 79 / 80 / 82 / 81 |
| happiness, food, imports on | 55 / 122 / 209 / 274 / 319 / 343 | 65 / 56 / 47 / 46 / 47 / 47 | 61 / 34 / 16 / 11 / 17 / 11 | 64 / 78 / 81 / 84 / 83 / 83 |
| **three computer players, peace**, off | 78 / 207 / 339 / 420 / 442 / 455 | 72 / 57 / 53 / 52 / 49 / 47 | 82 / 44 / 35 / 31 / 24 / 17 | 0 / 0 / 0 / 0 / 0 / 0 |
| happiness on | 59 / 144 / 252 / 348 / 393 / 411 | 75 / 64 / 57 / 53 / 50 / 50 | 91 / 61 / 44 / 37 / 28 / 27 | 57 / 74 / 80 / 82 / 82 / 84 |
| happiness, food, imports on | 54 / 131 / 228 / 326 / 386 / 416 | 67 / 55 / 47 / 46 / 44 / 43 | 61 / 38 / 19 / 14 / 10 / 8 | 64 / 79 / 82 / 83 / 83 / 84 |

The loss opens early: at 20,000 ticks the nations have 22..24 % fewer people with the happiness
rule and 29..33 % fewer at the ladder's end, at 40,000 ticks 29..34 % and 31..39 %; it closes again
where the map fills up: with peace the nations reach the plateau of the "off" runs about
20,000..40,000 ticks later. Longer runs (300,000 ticks, seeds 473942186, 1,
2; happiness, food and imports on; the 20,000-tick report):

| run (300,000 ticks, seeds 473942186, 1, 2) | people at 60,000 / 120,000 / 180,000 / 240,000 / 300,000 ticks | fighters, same ticks | h (hf when off), same ticks | decay in the 20,000 ticks before, same ticks | dead nations at the end |
|---|---|---|---|---|---|
| **idle human**, off | 321 / 467 / 497 / 495 / 495 | 76 / 138 / 190 / 214 / 237 | 56 / 44 / 42 / 40 / 42 | 0 / 0 / 0 / 0 / 0 | 2 of 6 |
| happiness, food, imports on | 213 / 386 / 410 / 396 / 392 | 54 / 128 / 162 / 160 / 157 | 58 / 43 / 45 / 41 / 48 | 6,570 / 14,233 / 9,363 / 4,085 / 2,413 | 2 of 6 |
| **idle human, peace**, off | 398 / 516 / 516 / 516 / 516 | 121 / 202 / 202 / 202 / 202 | 57 / 50 / 48 / 52 / 47 | 0 / 0 / 0 / 0 / 0 | 0 of 6 |
| happiness, food, imports on | 272 / 511 / 514 / 513 / 513 | 78 / 192 / 194 / 194 / 194 | 54 / 44 / 44 / 43 / 47 | 7,448 / 16,818 / 9,869 / 2,367 / 946 | 0 of 6 |
| **three computer players**, off | 318 / 426 / 431 / 430 / 453 | 72 / 125 / 133 / 139 / 161 | 54 / 47 / 45 / 48 / 45 | 0 / 0 / 0 / 0 / 0 | 3 of 9 |
| happiness, food, imports on | 214 / 342 / 293 / 328 / 359 | 50 / 107 / 90 / 117 / 134 | 47 / 47 / 46 / 43 / 40 | 6,653 / 12,021 / 7,751 / 5,309 / 5,347 | 3 of 9 |
| **three computer players, peace**, off | 355 / 451 / 454 / 454 / 454 | 111 / 179 / 183 / 183 / 183 | 51 / 48 / 49 / 48 / 49 | 0 / 0 / 0 / 0 / 2,529 | 0 of 9 |
| happiness, food, imports on | 239 / 426 / 462 / 463 / 463 | 70 / 162 / 183 / 185 / 185 | 48 / 41 / 43 / 41 / 42 | 6,940 / 14,710 / 9,112 / 3,568 / 2,446 | 0 of 9 |

With peace the populations end at the same plateau (513 against 516, 463 against 454); without
peace the gap stays (392 against 495, 359 against 453, three seeds only) and the same number of
nations dies. No late spiral: happiness settles at 40..48 and births fail at 84 % throughout. The
decay ebbs after 120,000 ticks because it never takes a building below a tenth of its hit points
(`economy.md` 5.8) and more and more buildings reach that floor: on one seed (three computer
players, 120,000 ticks) the towns' condition stood at 32..89 % and 37 of 667 buildings at the
floor, and no computer routine repairs. That decayed towns fall more easily in a war is likely
but was not measured. (Gold runs out without any switch too: one nation of the baseline, seed 8, Sajiki, three
computer players with peace, reached 0 gold at about 85,000 ticks with 464 people and 311 buildings,
its upkeep above its tax, and decays from then on like every nation without money, `economy.md`
4.8; in the 300,000-tick runs another one, seed 1, at about 250,000.)

Difficulty (three computer players, seeds 473942186, 1..4, off / happiness, food, imports on):
Leicht people 427 / 353 (-17 %), area 13,177 / 12,262, fighters 131 / 111, dead 0 / 0, stalled 0 / 1
of 15; Normal on the same seeds 413 / 338 (-18 %), dead 2 / 2; Schwer 387 / 305 (-21 %), area
13,299 / 11,166, fighters 125 / 112, dead 2 / 3, stalled 4 / 1. The rule costs every level about the
same share.

*What breaks first.* With the happiness rule alone, every start town falls below 80 at a median of 9,050..9,300
ticks, at 25 people, when the tavern (from 15) and the news stand (from 25) are both open; below 50
at a median of 21,600..24,000 ticks at 43..50 people (the tavern and the temple, culture or first
foreign luxury). New towns fall below 80 at a median age of 10,200..10,400 ticks at 25 people (the
tavern open in 80..93 % of them, the news stand in 54..67 %), below 50 at 15,700..16,750 ticks of age
and 28..30 people. Without the food gift it starts with food instead: the start towns fall below 80
at a median of 5,450..5,750 ticks at 12 people (a need open in only 20..30 % of them: the store is
empty), below 50 at 12,650..14,725 ticks and 28..30 people; a new town falls below 80 about 3,000
ticks after its founding at 7 people (the 10 food of its founding eaten), below 50 after
10,200..10,800 ticks at 19..21. So the small and the new towns break first, and then nearly all
stay down: 80..85 % of the town samples are below 80 with the happiness rule, 91..92 % at the
ladder's end. (With every switch off the passive formula draws the same picture: the start towns
below 80 at 8,875..8,925 ticks and 25 people, new towns at an age of 9,800..10,100 and 25.)

*Is there a spiral?* Food -> happiness -> births, yes, but slow and bounded. As a town grows it
opens another need every 5..15 people and its food share falls (food% of the towns from 91..97 at
10,000 ticks to 8..31 at 120,000), happiness falls from 74..77 to 43..51, births fail 56..66 % of the
time at 20,000 ticks and 82..84 % from 80,000 on, and the population grows a third more slowly.
Decay takes the buildings down to a tenth of their hit points but destroys none; criminals (3..6
alive per nation) attack porters now and then. Fewer workers show as fewer fighters (-6..-16 %)
and less gold (-27..-43 %, fewer taxpayers). It does not run away: towns do not shrink in peace,
and no nation dies in peace.

*Which needs are open* (share of the town samples with that need open, by town size; the
thresholds in brackets):

Every switch off (the planner as it is today; all four modes; the town samples of every report from 20,000 ticks on, 4,318 of them):

| people | share of the town samples | tavern (15) | news (25) | police (31) | temple (35) | culture (45) | own luxury (30) | first foreign luxury (45) | second foreign luxury (75) | mean h (hf when off) |
|---|---|---|---|---|---|---|---|---|---|---|
| 0..14 | 10 % | 0 % | 0 % | 0 % | 0 % | 0 % | 0 % | 0 % | 0 % | 96 |
| 15..24 | 6 % | 96 % | 0 % | 0 % | 0 % | 0 % | 0 % | 0 % | 0 % | 81 |
| 25..30 | 3 % | 92 % | 99 % | 0 % | 0 % | 0 % | 12 % | 0 % | 0 % | 69 |
| 31..34 | 6 % | 95 % | 87 % | 21 % | 0 % | 0 % | 100 % | 0 % | 0 % | 65 |
| 35..44 | 7 % | 98 % | 53 % | 14 % | 100 % | 0 % | 89 % | 0 % | 0 % | 58 |
| 45..74 | 16 % | 93 % | 68 % | 20 % | 100 % | 97 % | 73 % | 100 % | 0 % | 50 |
| 75 and more | 52 % | 99 % | 36 % | 54 % | 100 % | 95 % | 74 % | 100 % | 100 % | 41 |

Happiness, food and imports on (likewise, 4,090 samples):

| people | share of the town samples | tavern (15) | news (25) | police (31) | temple (35) | culture (45) | own luxury (30) | first foreign luxury (45) | second foreign luxury (75) | mean h (hf when off) |
|---|---|---|---|---|---|---|---|---|---|---|
| 0..14 | 12 % | 0 % | 0 % | 0 % | 0 % | 0 % | 0 % | 0 % | 0 % | 77 |
| 15..24 | 8 % | 96 % | 0 % | 0 % | 0 % | 0 % | 0 % | 0 % | 0 % | 57 |
| 25..30 | 10 % | 89 % | 96 % | 0 % | 0 % | 0 % | 21 % | 0 % | 0 % | 56 |
| 31..34 | 6 % | 87 % | 87 % | 26 % | 0 % | 0 % | 98 % | 0 % | 0 % | 54 |
| 35..44 | 10 % | 94 % | 48 % | 4 % | 100 % | 0 % | 83 % | 0 % | 0 % | 52 |
| 45..74 | 14 % | 79 % | 57 % | 25 % | 100 % | 95 % | 69 % | 100 % | 0 % | 45 |
| 75 and more | 39 % | 95 % | 33 % | 51 % | 100 % | 92 % | 71 % | 100 % | 100 % | 40 |

*Need buildings* per nation at the end, completed / staffed / needed to close every building
need of its towns at their populations (`economy.md` 5.3: the threshold grows by 2.2 per staffed
building, so a town of 100 needs 3 taverns, 2 news stands, 2 police stations, 2 temples and 2
cultural buildings):

| run | tavern | news stand | police | temple | culture |
|---|---|---|---|---|---|
| idle human, off | 2.1 / 2.0 / 11.6 | 8.8 / 8.8 / 10.1 | 7.8 / 7.4 / 8.9 | 0.0 / 0.0 / 7.2 | 1.4 / 1.3 / 6.8 |
| idle human, peace, off | 2.5 / 2.5 / 13.1 | 8.8 / 8.8 / 10.6 | 7.8 / 7.8 / 9.7 | 0.1 / 0.0 / 7.7 | 0.8 / 0.8 / 6.7 |
| three computer players, off | 1.1 / 1.1 / 9.6 | 6.8 / 6.8 / 8.5 | 5.9 / 5.6 / 7.7 | 0.0 / 0.0 / 6.0 | 0.7 / 0.7 / 5.8 |
| three computer players, peace, off | 1.4 / 1.4 / 10.9 | 6.9 / 6.9 / 9.5 | 6.1 / 6.1 / 8.7 | 0.0 / 0.0 / 6.7 | 0.6 / 0.6 / 5.9 |
| idle human, happiness, food, imports on | 3.3 / 3.2 / 9.6 | 6.8 / 6.8 / 8.2 | 5.9 / 5.8 / 7.0 | 0.1 / 0.1 / 5.7 | 1.1 / 1.1 / 5.1 |
| idle human, peace, happiness, food, imports on | 4.2 / 4.2 / 12.7 | 8.1 / 8.1 / 10.3 | 7.4 / 7.4 / 9.4 | 0.4 / 0.2 / 7.5 | 1.4 / 1.4 / 6.3 |
| three computer players, happiness, food, imports on | 2.9 / 2.8 / 8.6 | 6.0 / 6.0 / 7.0 | 5.2 / 4.8 / 6.0 | 0.2 / 0.2 / 5.1 | 1.0 / 1.0 / 4.5 |
| three computer players, peace, happiness, food, imports on | 2.7 / 2.6 / 10.2 | 6.1 / 6.1 / 8.5 | 5.5 / 5.4 / 7.7 | 0.1 / 0.0 / 6.0 | 0.8 / 0.7 / 5.2 |

The planner builds need buildings and staffs them (staffed = completed within a few tenths), but
only the ones its rules reach: the first police station from 18 people (the table of ADT 1.4), and
every other one only as the "most urgent need", with chance 1/30 per evaluation, for the first
entry of the open set; our open set is sorted by type id (see the open question below), so that
is the news stand whenever it is open. Taverns come only where nothing of a lower id is open (in
towns of 15..24, or once news, police and culture are closed), temples almost never (1 iron,
queued only with the iron in stock, ADT 1.5), cultural buildings rarely.
So the tavern need, open from 15 people, stays open in 90..99 % of the towns of every size, the
temple's in all towns from 35, the culture's in 95 % from 45.

*The formula's parts* (all town samples from 20,000 ticks on, the four modes together; the last
three columns recompute h with one part perfect):

| run | needs% (open needs) | food% | crime% | h | h with food% 100 | h with every building need closed | h with no open need at all | h with food% 100 and every building need closed |
|---|---|---|---|---|---|---|---|---|
| off (the formula as a passive column) | 26 (4.9) | 36 | 0.1 | 54 | 75 | 60 | 78 | 82 |
| + happiness | 30 (4.1) | 44 | 2.8 | 57 | 75 | 65 | 80 | 83 |
| + no food gift, + paid imports | 31 (4.0) | 24 | 3.4 | 50 | 76 | 58 | 73 | 83 |

Food is short most of the time: below one round's food (the store under population / 5) in 70..73 % of
the 50-tick town samples with every switch off (where nothing follows from it), 61..65 % with the
happiness rule and 80..84 % without the food gift. The computer player's food comes from three hunters
and two bush porters at most, within 40 cells of a store (ADT 1.8, 2.5), and the gift; its farms
feed only the luxury works, since no computer routine sets the crop conversion ring (ADT 7 item 8).
A town of 100 eats 20 food a round. Food at 100 % alone lifts the mean h from 50..57 to 75..76;
every building need closed alone (the luxuries still open, food as it is) only to 58..65; both
together to 82..83.

*What building can fix and what it cannot (the luxury ceiling).* With all three races in play
(both modes: the idle human's nation exists) a town's own luxury is wanted from 30 people, the
first foreign one from 45 and the second from 75 (`economy.md` 5.2). For a town with every building
need closed, food at 100 %, no criminal and no motivation, needs% = 100 / (open + 1): below 45 people
with its own luxury in stock h = 100 (without it 83); from 45 one foreign luxury is open and h =
(50 + 100 + 100) / 3 = **83** (births certain, but below 90, so every 9th birth is a criminal); from
75 both are open and h = (33 + 200) / 3 = **77**, below 80: two of three births fail, whatever the
town builds. Foreign luxuries come only from other races' markets, and trade with another race
needs peace (ADT 4.3; the peace time of R1 makes nations not hostile but does not make peace).
Towns above the thresholds, at 120,000 ticks (towns of 45 or more / of 75 or more / all towns, ten
seeds together) and as a share of the town samples from 20,000 ticks on:

| mode | every switch off | happiness, food, imports on |
|---|---|---|
| idle human | 78 / 62 / 93 (69 % / 52 %) | 57 / 49 / 80 (53 % / 37 %) |
| idle human, peace | 82 / 65 / 110 (66 % / 48 %) | 75 / 62 / 107 (56 % / 40 %) |
| three computer players | 96 / 83 / 119 (69 % / 53 %) | 76 / 67 / 116 (52 % / 38 %) |
| three computer players, peace | 104 / 91 / 134 (68 % / 53 %) | 86 / 77 / 131 (52 % / 39 %) |

Trade with another race is possible, but rare: two computer nations were at peace 8..10 % of the
time with an idle human (in 2..3 of 10 runs) and 7..18 % per pair with three computer players, also
without peace time (in 7..8 of 10 runs; peace time itself makes nobody's relation peace); the
foreign luxuries imported over a whole run were 0.0..1.8 per nation. With an idle human it is worse
by construction: he never builds a market, and his race's luxury is the first foreign one
(threshold 45) of both computer races, so their towns of 45 or more can never close it. So no amount of building reaches 80 in a town of 75 or more; only trade or motivation does.

*Motivation* (`economy.md` 4.3, 5.5): the bonus is about the slider's percent in points (and is
granted even when the money could not be paid, though money at 0 makes every building decay).
The motivation that would have lifted every town to 80 at each report costs 37..40 % of the
towns' tax income per round, with every switch off (from the passive formula) as at the ladder's
end; over a run that is 270,000..370,000 gold per nation at the ladder's end against
150,000..240,000 in hand at the end (56..70 %), and 350,000..410,000 against 264,000..329,000 with
every switch off (71..83 %). So the piled-up gold would pay for most of it, but not all, at today's
state of the towns (happier towns would also grow faster and pay more tax, not modelled). Once
food and the building needs are tended, what is left is the luxuries: 77 -> 80 in a town of 75 or
more is about 3 % of its income, 83 -> 90 (the gentler criminal divisor) about 7 %: cheap. Gold is
not endless, though: upkeep can exceed tax (the baseline nation above), and money at 0 decays every
building.

*What step 2 must teach the computer player* (ranked by the measured effect):

1. **Food** (the largest part): keep every town's store at one round's food (population / 5).
   The tools exist: the farms' crop through the conversion ring (a player's setting, 4 food per
   crop in the Enhanced Edition, R3), more food gatherers while the store is short (today at most
   3 hunters and 2 bush porters within 40 cells), fishing in the add-on. Measured: food short in
   80..84 % of the samples without the gift; food at 100 % alone lifts h by 21..26 points (to
   75..76); the gift itself was a third to a half of the computer towns' food (above).
2. **Need buildings when the need opens**, every kind and as many as the thresholds ask (11 for a
   town of 100), instead of one chance in 30 for the lowest type id: above all taverns (1.1..4.2
   built per nation against 8.6..13.1 needed), temples (0.0..0.4 against 5.1..7.7; keep its iron)
   and cultural buildings (0.6..1.4 against 4.5..6.8); news stands and police stations are nearly
   covered today; staffing works. With food at 100 %, closing them lifts h from 75..76 to 82..83.
3. **The own luxury in stock** from 30 people: it is open in 69..100 % of the towns of 31 or more.
   The luxury works are run for the market (2.5 "Producers") and need the farms' crop; why the
   store is so often empty (production, sales above 5, or both) was not measured. A few in the
   store close the need at the next population change (`economy.md` 5.4).
4. **The motivation slider** for the rest: towns of 75 or more cannot pass 77 without foreign
   luxuries; 3 % of their income lifts them to 80, 7..13 % to 90. Today every town at 80 would cost
   37..40 % of the income; after 1..3 a few percent. Watch the gold (upkeep).
5. **Trade for foreign luxuries**: peace with a partner (2.10) and merchant routes that buy
   luxuries; two computer nations were at peace 7..18 % of the time here and almost no foreign
   luxury arrived.
6. **Criminals**: the divisor 9 below 90 gives three to five times as many (45..84 born per nation
   instead of 11..26);
   the first police station exists today; h >= 90 (no open need at all) gives the gentler 18.
7. **Before the hauling rule**: drop the porter gang (with the human porter rule it freezes every
   town at its start) and let the planner keep porters free for training itself, since then
   hauling and training compete for the same free porters (IA 7a item B).
8. **Repairs**: decay brings the towns' condition down to a third in places (above), and no
   computer routine repairs (repair is a player action, 2.3).
9. Then the rest of 2.13 for step 3: the information advantages (rows 10..12 and 24, no switch
   yet) and the start (row 9).

*Not measured:* the add-on's island maps (the benchmark builds only base free-play worlds; a Gold
island world would need the island generator in the tool, as the tests have it, which step 1 did
not add); human hauling (above); the information advantages of 2.13 rows 10..12 (no switch); the
leisure job alone (bundled with hauling); whether a player could keep a town of 75 above 80 by
trade in practice (peace was too rare in these runs to see foreign luxuries arrive). *Open
question for the specs:* which need is the "most urgent" (ADT 1.4, `0045a290`: the first entry of
the open-need set) depends on the set's order, which the specs do not give; our build sorts it by
type id (news 51, police 54, culture 57, tavern 58, temple 59, then the luxuries). If the original
keeps the order in which needs open (by threshold: tavern first), Classic and today's Enhanced
planner would build taverns first. Settling it needs the exe (not done here, clean-room rule).

Tests: `test/ai-plus-economy.test.ts` (producer pause and resume with the backlog, the reserve,
no wood-to-iron conversion (Classic keeps it), the large outpost only with its iron or a mine and
the first mine as key building, gatherers beyond the original's search, the site finder on a
plateau the original refuses, the outpost wish, the room count and the outpost priority, making
room only for an outpost without any site, the lent builder who moves, stuck sites, the research
scan and re-scan, the founder fixes, the snapshot round trip with older Enhanced saves);
`test/ai-plus-military.test.ts` (in the add-on, a mine site only on the town's island);
`test/ai-plus-difficulty.test.ts` (2.12).
