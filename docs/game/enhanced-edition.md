# Enhanced Edition (design spec)

Status: **implemented, December 2026** (spec and "Our build" notes per item). Everything in
sections 1 and 2 is built: R1 peace time, R2 map types, R3 food, R4 selections, R5 founding, R6
porters, and the computer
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
| R5 | founding only where the founder can walk (the original founds across water within 14 cells) | implemented (December 2026) |
| R6 | porters for a good in short supply: the dispatcher counts the units already promised to porters, a producer's input orders count what is already open (the original sends a porter for every open request while one unit lies in the store) | implemented (December 2026) |
| R7 | foreign luxuries count as one need: the open luxuries of the other races count together as one open need in happiness (the original counts each) | implemented (December 2026): the maintainer's choice "A" |
| R8 | auto-scout: a button on a scout's info page sends it exploring the land its nation has not explored yet, as the computer players' scouts explore; any other order ends it (the original has only move orders for scouts) | implemented (December 2026) |
| D3 | display fix: with fog of war, a static object whose footprint centre lies on the screen under unexplored (black) ground in front of it is not drawn (the original draws every object over the whole ground, so a bush behind an unexplored hill shows on top of the black hill; game/fog-of-war.md 5.2, rendering/terrain-drawing.md "Draw order") | implemented (December 2026) |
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
change acts through the human player's towns (under the measuring switch for happiness the
computer player sets the ring too, 2.13 "Step 2, round 1"). Tests: `test/enhanced-rules.test.ts`.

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

### R5 Founding only where the founder can walk

Classic (the original): neither the found-town command nor the computer player's site test asks
whether the founder can walk to the site, and the walk's arrival tolerance lets a founder who
cannot reach the site's entrance but stands within 14 cells of it (max + min/2) complete the hall
and enter it from his own shore (`units-and-jobs.md` 11.6 "A site the founder cannot walk to").
The original's maps offer no such site (one landmass each, 11.6); the map types of R2 without
ships do. Play-test
report (December 2026): a town on an island no unit could walk to, its founder "teleported"
there. Classic keeps the quirk.

Rule (Enhanced only, for every nation):

- A founding is carried out only when the site lies on the founder's **landmass**: the land
  cells connected to the founder's cell through their eight neighbours (the path planner steps
  diagonally between two water cells, `units-and-jobs.md` 4.1, so two pieces of land touching
  at a corner are one landmass); in add-on worlds the island of the add-on's island grid, the
  same test the add-on walk makes (`addon.md` 2.5).
- Otherwise the order does nothing (as an invalid click): no town, no site, the founder goes on
  with what he was doing. In add-on worlds the original creates the town and destroys it at once
  when the walk fails; the Enhanced Edition creates none.
- The `GRUENDEN` ghost is red over a site on another landmass than the founder's.
- A founder's right-click on an own town-hall site on another landmass is no founding order (he
  answers it like any unit that cannot found there).
- The walk itself is unchanged: a site on the founder's landmass that the planner cannot reach
  in time (a long detour) still fails after 15 plans, as in Classic.
- Computer players choose founding sites on a landmass of one of their towns and send a founder
  of that landmass (2.7); in add-on worlds the founder's ship trip stays as it is (2.11).

*Our build (December 2026):*

- **Landmass.** `World.landMass(x, y)`: in add-on worlds the island id (0 = water), otherwise the
  label of the cell's 8-connected group of land cells (0 = water), computed from the terrain's
  current water at first use and again after a foundation paved a water cell (possible at a
  computer town hall: its site test, `00467e10`, leaves the outer row of the pad unchecked, and
  the foundation paves the whole pad, `units-and-jobs.md` 6.6), so the labels depend on the
  terrain alone, not on when they are made (a client's ghost may ask first). Derived data: not
  saved, not hashed, the same on every machine.
  `World.sameLand(a, b)`: both labels equal, or one of them 0 (as the add-on walk test).
- **Order.** `Logistics.foundReachable(u, x, y)`: Classic always true; Enhanced the founder's cell
  and the site's anchor cell (a footprint cell, land by the site test) on one landmass.
  `Logistics.found` tests it before anything is created, so the player's command (also from a
  network peer, World command handling) and the computer player's founding (`found(..., false)`)
  both obey it; the right-click retarget onto an own town-hall site tests it too.
- **Ghost.** `foundingAllowed` (`client/placement.ts`) takes the founder and adds the same test
  (checked in headless Chromium on the Seen map of seed 1: red over the lake island, green on the
  founder's shore).
- **Computer player.** `expansion.ts`: `townSite` keeps only candidates and exact sites on a
  landmass of one of the nation's towns (worlds without ships); the mission's founder is taken
  from that landmass; `foundingRun` gives the site up when its founder stands on another
  landmass (no ship), founds only from the site's landmass and walks only to an approach cell on
  it (2.7 "Reachable sites").
- Measured (R2 maps, base rules, the human's founder): before, a founder on the mainland 9..14
  cells from an island site's entrance founded there without a step (Classic and Enhanced
  alike; at 15 or more the town was destroyed and the lone founder died); after, the Enhanced
  order is refused and the founder stays; Classic is unchanged. The computer player could do the
  same through its approach cell (2.7 "Reachable sites", observed in a set-up mission), though in
  nine ordinary R2 worlds it founded no town off the mainland; which founder made the report's
  town is not known.
- Tests: `test/enhanced-reach.test.ts` (the landmass; Classic founds across the water; Enhanced
  refuses the order, the ghost and the direct founding on an island and allows a founding on the
  mainland; the computer player's mission gives an island site up; the army of 2.9 "Reach").

### R6 Porters for a good in short supply

Classic (the original, `units-and-jobs.md` 5.9): while a good is short, the porters pile up in
front of the stores. Four rules of the original add up to it: a producer's input orders count
nothing already filed or under way, so its open requests grow without bound (8.2); while one unit
lies in the store, every open request of that good the dispatcher reaches gets a porter, because
the stock test is "not 0" and nothing is reserved (5.3); every porter but the first comes back
empty-handed, re-files the need and stands at the store's door, where he is again the nearest free
porter at the next pass (5.5); and the door admits one unit at a time (4.4, 4.10). Play-test report
(December 2026): porters "piling up in front of the stores" while supplying the luxury works.
Classic keeps it.

Rule (Enhanced only, in every town, human and computer):

- **A. The dispatcher counts the units already promised.**
  - At every transport pass (5.3, when the free-porter list is rebuilt) count per good the
    transports of any unit, current or queued behind another job (such as a leave job), that meet
    all of these: the source is a completed store of the town; a good to fetch is set; the good has
    not been picked up yet (the porter is on his way to the store or in its door queue).
  - A needed good of a building entry counts as in stock only while the town stock minus that
    count is above 0. The first such good is moved to the front of the needed list, as in Classic.
  - Every porter sent to a store for a good adds 1 to that good's count for the rest of the pass.
  - Nothing is promised by a porter who already carries the good and goes straight to the
    building (5.3), by an output trip, or by the player's delivery order (3.2).
  - The direct path stays as narrow as in Classic: it is tried only after a needed good counted as
    in stock. While every unit in the store is promised, a porter who carries the good is not sent
    with it; his load goes back to the stores with his next transport or harvest (5.5).
  - Scope: the building entries of lists 0..2, i.e. training goods (list 0), construction goods
    (list 1, with everything re-filed there) and production inputs (list 2). The nature entries
    of list 3 are unchanged; they have their own reservation of the object's amount.
  - "You lack X" keeps reading the real stock: it is said as in Classic when no needed good has
    town stock above 0 (and no output waits), never for a unit that lies in the store promised to a
    porter under way.
  - A porter can still come back empty when stock leaves the store between his hand-out and his
    pickup by another way (a merchant's sale, "convert now", a computer buyer). The need is then
    re-filed as in 5.5.
- **B. A producer's input orders count what is already open.** At the three ordering moments of
  8.2 (activation, the start of a run, the delivery), the units filed per input good are
  need − local stock − the building's open needed entries of that good − the units of that good
  under way to it (transports of any unit with the building as requester and that good to fetch,
  until the drop), not below 0.
  - This bounds a producer's open requests to one run's need.
  - With inputs that arrive on time it files exactly what Classic files: both subtractions are 0
    at those moments.
  - It is the rule our build had until November 2026 (`units-and-jobs.md` 8.2 "Our build").
  - Training orders (section 9 there, which already count earlier orders) and a site's goods (filed
    once, 6.7) are unchanged.

Why both. A alone removes the herd but keeps the unbounded backlog: when supply comes back, the
producer takes every unit first. B alone limits the herd to one run's need (two porters for one
crop) and leaves some empty trips. Measured on this build with one rule switched off in a scratch
copy, on the short-crop set-up (crops 1 per 200 ticks, below; the same figures as the diagnosis
prototype): A alone 1.33 trips per input and no empty trip, but 99 open entries at the end and a
mean of 6,757 ticks from request to delivery of a crop; B alone 1.65 trips per input and 100
empty trips (both together: 1.33, none, 1 open entry, 290 ticks). The one-at-a-time door and its
10-tick retry are unchanged; with A the queue stays short, and the handbook's jam at a busy store
remains possible.

*Our build (December 2026):*

- **A**: `Logistics.runDispatcher` (`src/engine/logistics.ts`) counts the promises with
  `promisedFetches(t)` in Enhanced worlds (the transport jobs of every unit, current and suspended:
  not cancelled, phase 0 or 1, source a completed store of the town, good to fetch set) and hands
  the count to `dispatchBuilding`, which tests stock − promised > 0, adds 1 for every porter sent
  to a store (not for a direct delivery or an output trip) and keeps "you lack X" silent while a
  needed good lies in the store promised. Classic hands nothing over and runs the old test.
- **B**: `Logistics.orderInputs` subtracts, in Enhanced worlds, the building's needed entries of
  the good and `underWayTo(b, g)` (the transport jobs of every unit, current and suspended, with
  the building as requester and the good to fetch).
- No new state: both counts are derived from the live jobs where they are used (no snapshot
  version, nothing added to the hash) and draw no random number. An Enhanced save made before R6
  keeps the open entries it already has (nothing is migrated): B stops a backlog from growing, and
  it drains as supply comes back. Classic is unchanged: the world hashes
  at 10,000 / 20,000 / 30,000 ticks of the free-play worlds built as `tools/ai-bench.ts` does (an
  idle human and three computer players, seeds 473942186, 1, 2) are identical before and after.
- **Measured** with the headless harness of `units-and-jobs.md` 5.9 (40,000 ticks; the Pimmon
  mission-0 town without computer players, the town hall the only store, 12 porters, an active
  luxury works with its operator, wood added 1 per 100 ticks and food held with room unless said
  otherwise). The Classic rows are the ones of 5.9, reproduced exactly; "R6" is this build in an
  Enhanced world.

  | set-up | rules | made | trips per input | empty trips | hall queue mean / max / % of ticks ≥ 3 | door wait mean / p90 (ticks) | at the door idle + queued | free porters (mean) | short input: request to delivery (mean ticks) | open entries at the end |
  |---|---|---|---|---|---|---|---|---|---|---|
  | crops 1 per 100 ticks (enough) | Classic | 120 | 1.34 | 1 | 0.12 / 2 / 0 | 4 / 6 | 0.65 + 0.12 | 9.6 | 178 | 0 |
  | same | R6 | 120 | 1.34 | 0 | 0.14 / 3 / 0.4 | 8 / 24 | 0.64 + 0.14 | 9.7 | 169 | 0 |
  | crops 1 per 200 ticks (short) | Classic | 98 | 5.53 | 1,256 | 2.63 / 10 / 49 | 55 / 118 | 3.8 + 2.6 | 5.1 | 6,663 | 95 |
  | same | R6 | 98 | 1.33 | 0 | 0.05 / 2 / 0 | 2 / 3 | 0.2 + 0.05 | 10.3 | 290 | 1 |
  | crops 1 per 400 ticks | Classic | 49 | 7.97 | 990 | 2.19 / 10 / 40 | 64 / 144 | 5.2 + 2.1 | 7.0 | 10,143 | 99 |
  | same | R6 | 49 | 1.33 | 0 | 0.02 / 1 / 0 | 0 / 0 | 0.3 + 0.02 | 11.2 | 605 | 1 |
  | crops 1 per 200, 22 porters | Classic | 98 | 5.69 | 1,311 | 11.8 / 21 / 90 | 261 / 381 | 2.9 + 9.3 | 5.8 | 6,144 | 46 |
  | same | R6 | 98 | 1.33 | 0 | 0.05 / 2 / 0 | 3 / 5 | 0.2 + 0.05 | 20.3 | 288 | 1 |
  | two farms + two woodcutters, ring 50 % | Classic | 72 | 5.70 | 970 | 2.2 / 11 / 40 | 45 / 99 | 3.5 + 1.9 | 4.6 | 7,402 | 83 |
  | same | R6 | 73 | 1.27 | 0 | 0.17 / 3 / 0.2 | 5 / 13 | 1.7 + 0.1 | 8.7 | 386 | 0 |
  | same, ring 30 % | Classic | 98 | 4.54 | 967 | 2.2 / 11 / 43 | 42 / 93 | 2.9 + 2.0 | 4.2 | 4,925 | 70 |
  | same | R6 | 104 | 1.30 | 0 | 0.22 / 4 / 0.4 | 7 / 17 | 1.2 + 0.2 | 8.1 | 255 | 0 |
  | Amazon mission 0, ring 50 %, no added crops | Classic | 38 | 9.19 | 940 | 6.3 / 21 / 76 | 163 / 325 | 4.7 + 4.3 | 8.8 | 10,040 | 68 |
  | same | R6 | 40 | 1.28 | 0 | 0.11 / 3 / 0 | 5 / 9 | 0.7 + 0.06 | 16.5 | 702 | 2 |
  | Amazon mission 0, crops 1 per 200 (its farm makes it enough) | Classic | 119 | 1.36 | 8 | 0.23 / 3 / 0.3 | 6 / 16 | 1.0 + 0.2 | 15.0 | 153 | 0 |
  | same | R6 | 119 | 1.34 | 0 | 0.23 / 5 / 0.3 | 6 / 16 | 1.1 + 0.2 | 15.0 | 149 | 0 |
  | Sajiki mission 0, crops 1 per 200 | Classic | 99 | 5.23 | 1,177 | 3.0 / 11 / 53 | 68 / 148 | 3.9 + 2.8 | 5.4 | 6,645 | 95 |
  | same | R6 | 99 | 1.13 | 0 | 0.07 / 2 / 0 | 2 / 2 | 0.1 + 0.07 | 11.0 | 288 | 1 |
  | armoury instead, wood 1 per 200, iron enough | Classic | 103 | 4.39 | 962 | 2.0 / 11 / 38 | 52 / 116 | 3.2 + 2.0 | 6.2 | 4,083 (wood) | 71 |
  | same | R6 | 103 | 1.33 | 0 | 0.07 / 2 / 0 | 4 / 5 | 0.3 + 0.07 | 10.3 | 251 | 1 |
  | one warehouse, crops 1 per 200 (queue at the warehouse) | Classic | 98 | 6.44 | 1,531 | 2.46 / 9 / 45 | 48 / 112 | 3.5 + 2.5 | 4.7 | 6,754 | 99 |
  | same | R6 | 98 | 1.33 | 0 | 0.05 / 2 / 0 | 4 / 5 | 0.2 + 0.05 | 10.6 | 282 | 1 |
  | luxury works and armoury, crops 1 per 200, wood 1 per 80, iron 1 per 300 | Classic | 216 | 3.16 | 1,256 | 2.58 / 9 / 48 | 40 / 90 | 2.0 + 2.5 | 3.2 | 6,717 | 97 + 0 |
  | same | R6 | 217 | 1.32 | 0 | 0.24 / 4 / 0.7 | 9 / 22 | 0.5 + 0.2 | 8.1 | 290 | 1 + 0 |

  - **Construction sites** (four house sites, no producer, no wood at the start, wood 1 per 150
    ticks, 20,000 ticks; the stone in the store allows two houses): Classic sends 31 wood
    transports for the 8 units delivered (23 come back empty) and 14 stone transports (2 empty);
    the two houses are finished at ticks 1,334 and 1,847. R6: 8 wood and 12 stone transports, none
    empty; finished at 814 and 1,328.
  - The plentiful input of the short-supply runs (wood for the luxury works, iron for the armoury)
    comes faster too: request to delivery 90..197 ticks on average with R6 against 160..463 in
    Classic.
  - **Idle porters while a servable request waits** (free porters at ticks when an open entry had
    its good in stock or an output waited): Classic 0.3..0.8 in the short-supply runs, R6 1.0..3.6.
    Rule A holds porters back while the unit in the store is promised; the cause of the herd was
    sending too many, not idle porters.
  - Output stays the same or rises: the scarce good sets it, not the porters. (A synthetic set-up
    of the diagnosis, which removed a crop from the store at fixed intervals, made fewer units with
    the rules, because in Classic the herd camping at the door beat that consumer to the crops; the
    original has no such consumer, the ring converts at the delivery, `economy.md` 7.)
- **Computer players.** Their haulers are the porter gang (group 50, `units-and-jobs.md` 5.3), so
  a herd there is bounded by the gang's size, and rule B bounds each producer's open requests to
  one run's need. Benchmark (`tools/ai-bench.ts`, Enhanced, seeds 473942186 and 1..4, 120,000
  ticks; mean per computer nation, before / after):

  | run | towns | people | area | fighters | nations with a stalled town | dead nations | own luxury open (towns) | h / hf | porters in the gang / outside |
  |---|---|---|---|---|---|---|---|---|---|
  | idle human | 4.4 / 4.4 | 481 / 472 | 16,681 / 17,752 | 153 / 152 | 0 of 10 / 1 of 10 (no building) | 0 / 0 | 3.0 / 3.0 | 100 / 46 both | 54 / 110 → 40 / 127 |
  | idle human, peace | 5.4 / 5.5 | 515 / 503 | 18,068 / 18,470 | 203 / 188 | 0 / 0 | 0 / 0 | 3.1 / 2.3 | 100 / 49 → 100 / 48 | 69 / 56 → 39 / 83 |
  | three computer players | 3.9 / 3.5 | 400 / 402 | 13,982 / 13,935 | 119 / 144 | 0 of 15 / 0 | 2 / 2 | 2.9 / 3.1 | 100 / 46 both | 45 / 108 → 30 / 98 |
  | three computer players, peace | 4.4 / 4.7 | 450 / 465 | 14,389 / 14,943 | 176 / 177 | 0 / 0 | 0 / 0 | 2.6 / 2.5 | 100 / 47 → 100 / 49 | 60 / 58 → 35 / 89 |
  | three, happiness + food | 3.4 / 3.1 | 320 / 256 | 11,502 / 10,511 | 84 / 69 | 0 of 15 / 1 of 15 | 3 / 4 | 2.3 / 2.6 | 64 / 64 → 68 / 67 | 40 / 64 → 36 / 34 |
  | idle human, happiness + food | 4.5 / 4.3 | 413 / 364 | 14,338 / 14,306 | 99 / 97 | 1 of 10 / 1 of 10 | 0 / 0 | 2.5 / 2.0 | 64 / 65 → 65 / 64 | 57 / 83 → 41 / 53 |
  | three, peace, happiness + food | 4.6 / 4.5 | 374 / 374 | 13,287 / 12,440 | 115 / 118 | 0 / 0 | 0 / 0 | 3.0 / 2.8 | 63 / 63 → 64 / 64 | 43 / 43 → 36 / 48 |

  Read with care: five seeds, and the runs with wars swing with single war outcomes (in the
  happiness + food run with three computer players 4 nations died after against 3 before, and
  single nations went from 764 to 360 people or from dead to 602).
  - **Peace runs** measure the economy best: people within 3 % (515 → 503 and 450 → 465; with
    happiness + food 374 → 374), towns 5.4 → 5.5 and 4.4 → 4.7, area up without the switches.
  - **Porter gang.** The gang shrinks everywhere (by 4..30 porters per nation), and more porters
    stay outside it. The gang's size follows the open transport requests (2.5 "Porters, as built":
    up to open requests / 3 per town), and rule B removes the producers' unbounded backlog that
    used to inflate that count. Under the computer rules only the gang hauls (2.13 row 7).
  - **Happiness + food with wars** lost on these seeds: people 413 → 364 with an idle human (8 of
    10 nations lower, none dead) and 320 → 256 with three computer players (one more nation dead).
    The idle-human run repeated on seeds 5..9 goes the other way: 366 → 385 people, towns 3.7 →
    4.6, dead nations 2 → 0. Split by rule (one rule switched off in a scratch copy), idle human,
    happiness + food, mean of the ten seeds: before 389, A alone 390, B alone 352, both 374
    people; three computer players without the switches (seeds 473942186, 1..4): before 400, A
    alone 369, B alone 398, both 402. B alone was the lowest in both idle-human seed sets; whether
    the remaining difference is more than war noise is open. A possible path (not measured
    directly) is the computer player's own rules that read the open requests: the gang size
    above, and the producer control (2.5 "Producers": a paused producer is reactivated once wood
    covers the reserve + 4 + up to 10 of its open wood requests, which B keeps at one run's need,
    so producers may run more often). Not tuned here: the gang formula (`ai-plus/planner.ts`, the
    sum of the town's request lists) and the reactivation threshold (`ai-plus/economy.ts`, the
    building's open wood entries) belong to the computer-player work (2.13); the open requests
    they read are now the real ones.
  - Own luxury open: unchanged within noise (2.0..3.1 towns per nation before and after).
  - Speed: run times within run-to-run noise (the counts are one pass over the units per
    transport pass).

- Tests: `test/enhanced-porters.test.ts` (a starved armoury keeps one run's wood open, Classic's
  backlog grows by one run's need per run; inputs on time are ordered at the same ticks as in
  Classic; one unit of wood for three house sites sends one porter, none comes back empty and no
  request is re-filed, no "you lack wood" while the unit is promised and the line again once the
  store is empty, two units send two porters, a porter called away before the pickup frees the
  unit for the next one, Classic sends several; a porter carrying the good delivers directly while
  the unit in the store goes to another porter in the same pass). Classic's behaviour stays covered
  by `test/supply.test.ts`.

### R7 Foreign luxuries count as one need

Classic (the original, `economy.md` 5.2, 5.4, 5.5): a town opens the luxury need of another race's
luxury good at 45 people and the second at 75 (5.2 thresholds), and needs% counts every open need
alike: needs% = 100 / (open + 1). So a town with every building need closed, its own luxury in
stock, food for a round and no criminal tops out at happiness 83 from 45 people and 77 from 75.
Foreign luxuries come only by trade. A player at war with the other nations cannot trade with them,
so a large town can never reach 80, where every birth succeeds (3.2). Maintainer's report (December
2026): the foreign luxuries are "really a tough one to get, and basically impossible to get if a
player really wants to win and fight the other nations"; suggestion: weaken their weight on
happiness.

Rule (Enhanced only, every town, human and computer): **the open luxury needs of the other races
count together as one open need in needs%.** The own race's luxury and the building needs count
as before. Ceilings with everything else in order: 83 from 45 people and from 75 (Classic: 83 and
77). The maintainer chose this variant ("A") over "B" (not counted at all: ceiling 100) and the
original ("C") after the measurement of 2.13 "Step 2, round 3" (section 4), "for now and see how
that works out".

- Only the count passed to the happiness formula changes. The open-needs set stays as in Classic:
  its re-evaluation with its advisor lines and rand() draws (5.4), the needs page (both foreign
  luxuries still shown as wishes), the mission goals that count open needs, and the luxury
  consumption (5.2: a town that has a foreign luxury still eats it).
- With both foreign luxuries open, delivering one of them does not raise happiness until the other
  is there too (one need, closed when both are). With one open, the rule changes nothing.
- The computer player's town happiness is 100 by its own rule (ai-diplomacy-trade.md 1.14), so R7
  affects it only under the benchmark's happiness switch (2.13).

*Our build (December 2026):* `Economy.openNeedsCounted` (`src/engine/economy.ts`) returns the size
of the open set in Classic; in the Enhanced Edition it counts the open luxuries of other races (the
open set's numbers 1006..1008 other than 1006 + race) as one. `updateHappiness` passes it to
`happinessFormula`. The benchmark bit `foreignluxnone` (2.13) still measures variant B; the bit
`foreignluxone` now changes nothing. Benchmark numbers of 2.13 and section 4 measured before R7
counted each foreign luxury (C). Tests: `test/human-rules.test.ts` (the counts per edition and
bit, a human town's 83 against Classic's 77).

### R8 Auto-scout (maintainer's request, December 2026)

The original gives the player's scouts no standing order: each trip is a move order. The computer
players send their idle scouts exploring with the scout job (0x28, `combat.md` 15: a random map
cell, then the next). The Enhanced Edition gives the player the same job as a button, and lets it
go to the land the nation has not explored yet.

- **Button.** On the info page of an own scout (type 24), right of `MOVEHOME` (page (40,135),
  30 x 30): the nation's scout portrait (the 45 x 45 picture of its info page and of the school's
  training list), shrunk to button size. Tooltip "Automatisch erkunden" (EN "Explore
  automatically", FR "Exploration automatique"). It only starts the exploring: the button looks the
  same while the scout explores, and a click then changes nothing (a frame marking the active
  state was tried and dropped at the maintainer's request in December 2026: it did not suit the
  game's other buttons, and any other order ends the exploring anyway). Disabled while the scout
  is inside a building (a watchtower's scout). The status text reads
  "Erkundet die Gegend" ("Exploring the land", "Explore la région"); the computer players' scout
  job keeps the original's empty line (`rendering/unit-motion.md` 6). Not on the group page.
- **Command.** `unit` with the actions `explore` and `stopExplore` for every own scout of the
  selection that is alive and on the map. Ignored in Classic. `explore` stops the scout's walk
  (at the end of its current step) and gives it the scout job, first run 1 tick later, with a
  marker in the job's data (entry 4 = 1); a scout that already explores is left alone.
  `stopExplore` ends the job and stops the walk (no button sends it at present; kept for a stop
  control).
- **What ends it.** It is an ordinary job, so any order that gives the scout another one ends it:
  a move, an order on an object, go home, entering a building, the stop button. An attack on the
  scout makes it flee as before (`combat.md` 7.3): the scout job waits behind the flight and goes
  on afterwards (7.4).
- **The knowledge.** Every Enhanced world with a human nation keeps, in the simulation, what each
  human nation has explored and the foreign buildings it has seen, from the first tick (`World.
  scouting`: the same `Sight` as the vision switch's computer-nation knowledge, 2.13 round 4, with
  the same discs and the same update every 50 ticks, but a separate object: normal games still have
  no computer-nation knowledge). It is what a player of that nation has seen, not the client's fog
  display, which the simulation never reads (`fog-of-war.md` 9).
- **A leg.** When the scout's walk has ended: if the last goal is still unexplored and the scout
  stands more than 12 cells from it, the goal is given up (the nation keeps its last 32 given-up
  goals). The new goal, among the cells every 8 cells (offset 4): not explored by the nation, not
  water, on the scout's landmass (add-on: its island), not given up, farther from the scout than
  its own sight radius (it sees those anyway), and not within the radius + 4 of a completed outpost
  the nation has seen of a nation it is hostile to. Of those the one with the smallest cost:
  distance from the scout + half the distance from the nation's nearest town (the land near home
  first, then outward), + 40 within 24 cells of another of the nation's auto-scouts' goals (two
  scouts spread out). The walk goes to the first free cell of the spiral around the goal, first
  plan 1 + rand() % 5 ticks later, also the job's delay. A walk that cannot be planned gives the
  goal up at once.
- **Nothing left** to explore on its landmass: the scout goes on as the computer players' scouts
  do (a random map cell, then the next), so it keeps looking around.
- **Saves.** The knowledge is saved (snapshot version 33, `scouting`) and hashed in Enhanced worlds
  with a human nation. An Enhanced save of an older version starts it from what the nations see at
  the load. Classic saves and hashes are unchanged.

*Our build (December 2026):* `src/engine/auto-scout.ts` (knowledge, command checks, the leg and the
goal), `Ai.runExplore` (`src/engine/ai.ts`: a job with the marker takes the leg first),
`World` (command, update, snapshot, hash), `src/client/hud-pages.ts` (button, frame, status text).
Measured on three generated maps (256 x 256, 6000 ticks = 10 minutes, a scout from the start):
the nation explores about 17,900 cells with an auto-scout against 1,941 with an idle scout, and
the scout survived each time. One update of the knowledge takes about 0.02 ms, the whole world hash
about 0.6 ms. Tests: `test/auto-scout.test.ts` (the knowledge only in Enhanced and apart from the
vision switch, the command's checks and Classic, goals, what ends it, a start while walking, a
flight and the exploring going on after it, the snapshot round trip and a
version 32 save, two worlds given the same commands staying equal, with and without computer
players).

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

### D3 Objects behind unexplored ground (display, December 2026)

Classic (`rendering/terrain-drawing.md` "Draw order", `rendering/objects.md` 12.4): the ground is
drawn first, then every object over it in painter's order. Nothing tests whether a nearer, raised
terrain quad covers an object. With fog of war a static object is drawn when its anchor cell is in
sight, or explored and the object was seen (`fog-of-war.md` 5.2), whatever the ground in front of
it shows. So an object on low ground behind a hill whose near side is unexplored is drawn on top
of the black hill: a bush seems to float on the black, under the hill's hard outline. A player
reported it in December 2026. Classic keeps it (the behaviour follows from the documented draw
order; not checked in the running original).

Rule (Enhanced only, only while fog is drawn; display only): **an object is not drawn when the
centre of its footprint lies on the screen under black ground of a nearer row.**

- **Which objects:** buildings, construction sites and the nature objects other than animals
  (class 7) and the add-on's fish shoals (class 15): trees, bushes, stones, crops, rubble. Units,
  animals, fish and ships are never hidden by it: hiding the player's own units, or a ship on a
  cell in sight, would take away what the original shows.
- **Test point:** where the object stands on the ground: the centre of the footprint diamond its
  picture stands on (`rendering/objects.md` 7.3), at the height the object is drawn at. The diamond's
  front (bottom) corner is the anchor point, the cell centre (x + 0.5, y + 0.5); a building covers
  sizeX x sizeY cells back from it, so its centre is (x + 0.5 - sizeX / 2, y + 0.5 - sizeY / 2); every
  other object counts as 1 x 1, whose centre is the grid vertex (x, y) of its cell, 22 px above the
  anchor point on the screen.
- **Covering ground:** a terrain quad of a nearer row (a larger x + y than the test point's cell) that
  covers the point on the screen, with the terrain renderer's projection, heights and triangle
  split (`rendering/terrain-drawing.md`). Only the quad drawn last over the point counts, so lit
  ground in front of the black hill shows the object. The object's own row and farther rows never
  count: black ground behind an object changes nothing. Rows that even the map's highest vertex
  cannot lift up to the point are not tested.
- **Black:** the quad's fog factor at the point, interpolated across its triangle like the
  terrain's brightness (per vertex 1 in sight, 1/2 explored, 0 unexplored, `fog-of-war.md` 5.1),
  is below 1/8. Inside an unexplored area it is 0. On the one-quad ramp at a fog edge only the part
  next to the unexplored side counts, where the ground keeps less than 1/8 of its light (below 30
  of 256 grey levels, the light being at most 239).
- **Decided once**, where the frame's list of drawn objects is built: a hidden object is treated
  like one in the fog. It is not drawn, cannot be clicked or boxed (`fog-of-war.md` 6), and gets no
  selection ring and no garrison units. A building keeps its display state (doors, layers).
- **Unchanged:** fog off (the MAGICEYE cheat), objects on flat ground, the minimap, effects
  (projectiles and impacts keep their own in-sight test), and the simulation: no persistent state,
  no snapshot change, worlds hash-identical.

Limits (measured with screenshots of two natural hills in free play, seeds 13 and 35, and a bush set
up under a steeper hill, seed 39; px at zoom 1):

- Whole objects only. An object whose footprint centre is under the black is hidden whole, also
  where its top would show above the hill.
- **The test point was chosen by its result.** The anchor point (the footprint's front corner) was
  tried first: it hid 5 and 8 objects in the two natural scenes, most of them trees and bushes
  standing at the edge of the black with no pixel on it (trees start 17..20 px and bushes 4..8 px
  above their anchor point), which left gaps in the trees along the hill's outline. The footprint
  centre hides only the objects that stand behind the hill: 2 trees and 1 bush there, 22 px or more
  under the outline, and the bush 71 px under it. An object whose centre is just in front of the
  outline can still show its lower part on the black (by the sprite heights, a bush up to about
  22 px under the outline; none in the scenes).
- The rule checks no ground between the test point and the object's other parts, so a large
  building half behind a black ridge is either drawn whole or hidden whole.

*Our build (December 2026):* `src/client/fog-occlusion.ts`: `underBlackGround` (the test above:
it walks the nearer quads on the point's screen column from the nearest down, the first triangle
over the point decides), `occludable` (which objects), `hiddenBehindFog` (edition and fog gate),
`groundTop` (the highest vertex at load; foundations level the ground to an average,
`units-and-jobs.md` 6.6, so it stays an upper bound). `src/client/main.ts` `sprites()` treats a
hidden object like one off screen. Tests: `test/fog-occlusion.test.ts` (a raised black ridge in
front, flat ground, black ground behind, a lit wall in front of the ridge, the fog ramp threshold,
the map wrap, the object kinds, Classic and fog off).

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
| luxury works | luxury below 20 and wood above the reserve (luxury is only for the market; under the happiness switch of 2.13 the town's own luxury is a need: while it is wanted, while any wood is in stock) | deactivated |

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
  the original (n / 4 + 1 free porters stay outside). Since rule R6 the open requests are honest
  and the original's size decides in most towns; a larger gang was tried and not kept (2.13 "Step
  2, round 2"). Under the hauling switch of 2.13 there is no gang (same place).
- **Under the happiness switch** (2.13 "Step 2", rounds 1 and 2, Enhanced computer towns only, the
  benchmark's switch): the crop ring and "convert now" for food (crops kept for the luxury works),
  no food sold below the food goal, more hunters and bush porters while food is short, crop
  pickers in the porter gang, luxury works that run below the wood reserve, police stations staffed.
  Under the hauling switch: no porter gang.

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
  Classic, with its urgent-need draw; since December 2026 with the original's urgent need, the
  first entry of the need list, and the police row written after it, ADT 1.4 fixes (a) and (b),
  not gated on the edition; section 4 "The urgent-need fix"), then: a school whenever none is
  complete (also in the porter-shortage branch); one more warehouse when the economy wants one; one more outpost when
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
  room count (`houseRoom`) and the mine and shore searches keep a fixed 2-cell minimum side.
  Watchtowers have their own search ("Watchtowers" below). The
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
- **Watchtowers (our addition, December 2026).** Play-testers reported towers "next to each
  other and not near the border, sometimes right next to the town hall, usually in pairs". The
  cause: a tower took the site finder's default, the free cell nearest the town centre, so each
  new tower went to the next free cell near the hall and the earlier towers. Requests were not
  the cause: the targets are the original's (P / 20 per town) and a type is requested only while
  none of it is a site, so two towers are never wanted at once. The original puts its towers
  just inside the border on four diagonal anchors (ADT 1.5 "Watchtowers"). The Enhanced towers
  now stand at the border, spread out, and face what the nation does not see yet:
  - *Radii.* R = the tower record's radius (+0xB0; 30 in all three races). The nation's **sight
    sources** are its town halls, outposts and watchtowers, construction sites included, each
    with its record's radius (25, 15 small / 25 large, 30).
  - *Border points.* For each of the 16 directions of 2.7 (the integer table at radius 30, east
    first, then turning toward +y), the border point is the first cell not owned by the town,
    stepping from the town centre to centre + direction x k / 30 (truncated toward zero) for
    k = 1..90. A direction is left out when there is no such cell, when that cell belongs to
    another town of the same nation (an inner border, seen by that town), or when it lies closer
    than R to an own watchtower.
  - *Value.* The points of a 4-cell grid around the border point closer than R to it (offsets
    -28..28 in steps of 4; distance wrapped max + min/2 throughout), each not water and outside
    the radius of every sight source (at least that far from it): 1 point, 2 when a town of
    another nation owns it. A direction
    of value 0 is left out (the tower would see nothing new). The simulation keeps no vision per
    nation (fog of war is display state, 2.13 item 10), so "not seen yet" means outside the radii
    of the nation's own buildings; reading other nations' territory is part of item 10's
    information.
  - *Site.* The directions by value, highest first (ties in table order). In each, the square
    rings h = 0..10 around the border point (the order of the mine search) are walked twice, with
    the site finder's padding and then with the player's rule alone; the first cell that the town
    owns, that passes the site finder's test, and that lies at least R from every own watchtower,
    at least R / 2 from every own outpost and town hall, and at least its radius + 2 from every
    outpost of another nation (sites included throughout; a garrison shoots at enemy buildings
    and construction sites within its outpost's radius, `combat.md` 9.3, 9.5; any relation, since
    a peace can turn back to war) is the site. So a tower stands
    within about 10 cells of the border, at least 15 from a town hall, never within 30 of another
    tower of the nation, and out of reach of foreign outposts. No such cell in any direction: no
    site. *(The last rule came from the measurement below: without it, a Sajiki town facing a
    Pimmons border lost five tower sites in 800 ticks, each placed 6 cells from two Pimmons small
    outposts and shot down within 35 ticks.)*
  - *Targets.* The original's P / 20, but a tower is wanted only while such a site exists: when
    the town is below its target, has no tower site, and the build menu offers the tower (state 1
    or 3), the planner checks for a site with the player's rule alone and **no random draw**; with
    none, the target is the current count and a queued tower request is dropped. So a tower that
    does not fit is never a failed search (no miss, no failure in a row, no outpost or new town
    for want of sites, no stall). The site search itself draws the site finder's two padding
    numbers, as for every other building.
  - *State.* None: the border points, values and sites are worked out from the world at each
    check and placement, so saves and the snapshot version do not change. In an older save,
    towers already standing near a town hall stay and count for the spacing: such a town gets a
    new tower only 30 cells away from them, usually once outposts have widened its territory.
  - *Measured* (free play, Normal, seeds 473942186 and 1..4, 120,000 ticks; a scratch harness
    that logs every computer tower when its site appears; distances wrapped max + min/2, "inside"
    = square rings to the first cell the town does not own), before and after:

    | | idle human: before | after | three computer players: before | after |
    |---|---|---|---|---|
    | towers placed | 233 | 162 | 286 | 201 |
    | distance to the town hall, median (within 8 cells) | 10 (87) | 23 (0) | 10 (120) | 23 (0) |
    | cells inside the territory edge, median | 11 | 2 | 11 | 2 |
    | another tower of the nation within 6 / 15 cells | 74 / 158 | 0 / 0 | 98 / 200 | 0 / 0 |
    | nearest other tower of the nation, median | 11 | 36 | 9 | 37 |
    | placed within 500 / 2,000 ticks of the town's previous tower | 0 / 11 | 0 / 4 | 0 / 10 | 0 / 4 |
    | towers per living computer town at the end, mean | 4.4 | 3.4 | 4.7 | 3.2 |
    | tower sites / completed towers destroyed | 1 / 6 | 1 / 10 | 2 / 23 | 2 / 22 |
    | within 60 degrees of the direction to the nearest foreign town (of the towers with one within 120 cells) | 77 of 198 | 58 of 137 | 92 of 278 | 82 of 187 |

    Water counts nothing in a direction's value, so the map types with large water (R2) were
    checked too (three computer players, seeds 1..3): inland sea 170 -> 115 towers, first towers
    of a town 36 -> 37 (every town still gets one), median 8 -> 23 cells from the hall and
    12 -> 2 inside the edge; coasts (after only) 109 towers, 32 first towers, median 2 inside the
    edge, none within 15 cells of another tower.

    Facing other nations is a weak preference: most of a direction's value is land nobody of the
    nation sees, foreign territory doubles only the points within R of the border point, and the
    distance to foreign outposts keeps towers off the closest borders.

    Our Classic build for comparison (three computer players, seeds 1 and 2): 72 towers, median
    21 cells from the hall, 2 inside the edge, 28 within 6 cells of another tower (ADT 1.5). The
    original's target table asks for P / 20 towers per town; the spacing now lets two to four
    stand around a lone town hall (the three towns of Pimmons mission 4, filled one tower after
    another: 2, 4 and 3) and more as outposts widen the territory, so the computer players place
    about 30 % fewer towers, and the rest are not wanted.

    `tools/ai-bench.ts` (Enhanced, Normal, 120,000 ticks, mean per computer nation, before ->
    after):

    | | towns | buildings | people | area | outposts | fighters | stalled nations | dead nations |
    |---|---|---|---|---|---|---|---|---|
    | idle human, seeds 473942186, 1..4 | 4.4 -> 4.8 | 273 -> 274 | 472 -> 507 | 17,001 -> 17,846 | 25.5 -> 27.8 | 146 -> 170 | 1 / 10 -> 0 / 10 | 0 -> 0 |
    | three computer players, seeds 473942186, 1..4 | 3.9 -> 3.1 | 229 -> 209 | 413 -> 380 | 14,004 -> 12,611 | 23.3 -> 22.6 | 137 -> 130 | 1 / 15 -> 1 / 15 | 2 -> 2 |
    | three computer players, seeds 5..9 | 4.1 -> 3.5 | 251 -> 222 | 425 -> 396 | 14,990 -> 13,708 | 30.0 -> 25.5 | 129 -> 145 | 2 / 15 -> 1 / 15 | 1 -> 2 |
    | three computer players, seeds 10..14 | 3.3 -> 3.8 | 212 -> 228 | 367 -> 413 | 11,798 -> 12,734 | 19.8 -> 20.2 | 112 -> 117 | 4 / 15 -> 1 / 15 | 2 -> 3 |
    | three computer players, peace for the whole run (`--peace 120000`), seeds 473942186, 1..4 | 4.4 -> 4.6 | 249 -> 255 | 450 -> 447 | 14,389 -> 14,924 | 26.6 -> 33.3 | 176 -> 181 | 0 / 15 -> 0 / 15 | 0 -> 0 |

    With three computer players at war, two seed sets came out lower and one higher; over the 15
    seeds 3.8 -> 3.5 towns, 231 -> 220 buildings, 402 -> 396 people, 13,597 -> 13,018 area, stalled
    nations 7 -> 3 and destroyed nations 5 -> 7 of 45. Those games are decided by wars: per
    nation, the same seed went from 234 to 409 people (seed 5, Sajiki) or from 529 to 21 (seed 9,
    Pimmons). The spread of a five-seed mean is about as large as the differences: the first build
    of this rule, without the distance to foreign outposts (which changes few placements), gave
    3.6 towns and 405 people on the first five seeds where the final one gives 3.1 and 380. With
    peace for the whole run the three computer players grow alike. (The benchmark's room check
    calls the site finder, whose padding draws random numbers, so its games differ from the
    scratch harness's on the same seed; the harness ends the first five seeds with 56 and 55
    living computer towns.)
- **Training, as built.** The original's rules (ADT 1.6) with the builders above and a **porter
  floor** (our addition, measured): every trainee is a porter and only porters haul, and the
  defence floor of 2.9 asked for up to 8 hunters in towns of 30 people, which left 2 porters
  hauling for 40 people. A and B count only while the porters not promised to queued orders are
  at least 20 % of the population, C (offence, scouts, priests) from 30 %; the buildings'
  operators, builders, the naval planner's ships and the founder always.
- **Under the happiness switch** (2.13 "Step 2, round 1"): need buildings ahead of their
  thresholds and farms for food, both within a budget, with priorities of their own; farm sites by
  planting land; operators only for completed buildings; a wanted temple's iron kept.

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
- **Reachable sites** (R5, December 2026). In worlds without ships the candidates and the exact
  site of the ring walk lie on the landmass of one of the nation's towns, and the mission's
  founder is one standing on the site's landmass; a running mission whose founder stands on
  another landmass gives the site up. In every world the founder founds only from the site's
  landmass, and his goal is the original's approach cell if it lies there, else the first cell of
  the same 30-ring search that does (`approachOn`; in the add-on he sails there, 2.11). Before,
  an approach cell across the water from an island site made the founder found from the other
  shore (`units-and-jobs.md` 11.6): a mission with an island site of the Binnenmeer map of seed 2
  and its founder on the mainland shore 12 cells away founded the island town at once, the
  founder was inside 298 ticks later without a step; now the mission gives the site up. In
  ordinary games this was rare: nine R2 worlds (three computer players, Mittel, 60,000 ticks)
  founded 75 towns, none off the mainland and no founding site off it, the same before and after;
  on maps with one landmass nothing changes (benchmark hashes identical).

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
project. Research spending: the original's sliders unchanged. Under the happiness switch (2.13
"Step 2, round 1") the farm's and the need buildings' inventions follow hunting once they are due.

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
- **Reach** (December 2026, after a play-test report from an R2 map without ships: Sajiki armies
  gathering at the coast opposite an island town). An army walks, so a target town counts only
  when one of the nation's towns stands on its landmass (`World.landMass`, R5); the distance in
  the score is measured from those towns only. In add-on worlds a town on another island counts
  as before (the army sails) while the nation has a transport ship; without one it does not (a
  shipyard alone does not do: the naval planner orders transports only while more than 3 requests
  wait, `addon.md` 8.4, and an army makes one request per island). The rally's
  home town is the nation's town nearest to the aim on the aim's landmass. When hostile towns
  exist but none is in reach, the towns get no offence wants (C for hunters, soldiers and
  priests): no army forms for a war it cannot fight; the defence floor stays. Raids: only targets
  on the rally's landmass (add-on: its island, as before), also the next target after a kill;
  the army's skirmish targets: only enemy units on a landmass its members stand on. Diplomacy and war are
  not changed: a nation out of reach can still be at war.
  *Measured* (the island harness: an idle human whose only town stands on an island of the
  Binnenmeer map of seed 1, 37 cells off the nearest computer town, two Enhanced computer players,
  60,000 ticks): before, all 10 armies of both nations went for the island town, the armies spent
  39,800 and 40,100 of the 60,000 ticks in the field against it without ever taking it, their
  members stood idle by the water for 845,000 unit-ticks, 3 raids went for its people; the two
  computer nations never fought each other. After, no army, raid or rally aim against it; from
  tick 44,750 the two nations fought each other (11 armies, 5 raids, all on the mainland). On
  maps with one landmass nothing changes: the benchmark (three computer players, 5 seeds,
  120,000 ticks) gives bit-identical world hashes at every report. Add-on worlds (Gold data,
  three computer players, development Mittel, 60,000 ticks): R2 maps with "Seefahrt: Ja"
  (Binnenmeer and Küsten, two seeds each) bit-identical (no nation started off the mainland, so
  no army had to cross there); island free play (six seeds) differs through the transport
  condition only (with it switched off the hashes match): before, 15 armies crossed the water (one
  never reached its attack), 2 took a town, 34 towns stood at the end; after, 21 crossed (every one
  launched with a transport at home, every one reached its attack), 4 took a town, 33 towns. Every
  crossing army before the change had a transport too. For comparison only (Classic has no R2
  maps): the Classic computer player on the same island map also sends its armies at the island
  town (594,000 fighter-ticks of attack orders across the water in 40,000 ticks).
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
- Armies across the water do not stand at their own coast. *Our build (December 2026, `naval.ts`
  `boardingStep`, `military.ts`; Enhanced only; diagnosis in 2.13 "Step 2, round 6"):* the naval
  planner's boarding step sends only as many waiting units as the ship has free places, and an entry that
  cannot board (dead, aboard, inside) leaves the list without using a place, so the others wait on the open
  request for the next ship or trip (the original sends every waiting unit and drops those that do not get
  in, `addon.md` 8.4); members of an army standing idle on another island than its staging point ask for a
  ship again; the army's attack orders and its priests' healing go only to the members on the target's
  island (an attack order on a target across the water only walks a unit to its own coast). Classic keeps
  the original's planner.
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
| 10 | no fog of war: every AI scan reads the simulation. The Enhanced gatherers search the whole map for wood and stone (2.5), the site finder and the mine search take unexplored cells, founding sites are searched anywhere (2.7), and the military knows every enemy town and the power of its defenders (`rankTargets`, `powerNear`, 2.9) | `fog-of-war.md` 6 ("AI: no vision"), 9; `ai-plus/*` | information advantage | not measured; likely large for the whole-map gatherers and the target choice | **vision** (step 2 round 4, below) for the targets, the army, the raids, the threat, founding, the opinion's borders and the watchtowers; the gatherers' whole-map search, the mine search and the military's knowledge of power in diplomacy stay (listed) |
| 11 | placement: a player's click needs the footprint plus one cell currently visible; the simulation does not test it, so the computer player places in unseen cells | `fog-of-war.md` 6; `units-and-jobs.md` 6.1.1 | information advantage | part of 10 | listed (vision: founding sites on explored land only) |
| 12 | intruders: every step of a foreign unit in a computer town's territory and every strike on its units are recorded for its defence; a player hears "town attacked" only for buildings | ADT 2.2; `Ai.stepped`, `Ai.alert` | information advantage | small | listed |
| 13 | the outpost garrison: a completed outpost of a computer town files one archer worker request per garrison place; a player orders archers in by hand | `combat.md` 9.2; `Logistics.complete` | neutral (an automation of a player's order) | - | listed |
| 14 | AI groups 50..54 (porter gang, gatherer gangs, defence, founder): units in them are not free, so worker requests and the dispatcher leave them alone; a player's selection groups do nothing of that kind | ADT 0, 1.8, 1.10; `Logistics.free` | neutral (structural, as 7) | - | listed |
| 15 | founding: the AI calls the founding without the command's placement test at that moment (its own test checked the site when it was chosen) | ADT 1.12; `units-and-jobs.md` 11.7; `Logistics.found(..., false)` | neutral apart from 10 | - | listed |
| 16 | add-on: the head of a computer ship's door queue is admitted from any distance, a human ship's only from closer than 4 | `addon.md` 5.1; `Naval` boarding | advantage (faster boarding) | small, add-on only | listed: the benchmark of step 1 built no island worlds (it does since round 4's follow-up, `--addon`, `--seafaring`; not measured) |
| 17 | no advisor, no goal job (computer nations have no mission goals), no cheats, no human-only player jobs | ADT 1.14; `Economy.setupPlayers`, `World` cheat command | neutral (display, missions) | - | - |
| 18 | a new computer town's research slider starts at 40 (the AI writes it every 150 ticks anyway) | `units-and-jobs.md` 11.2 | neutral | - | - |
| 19 | the Enhanced fix D2-3 (a destroyed town's orphaned research mark) applies only to nations played by a person | D2; `Economy.releaseLostTownMark` | neutral (a panel fix) | - | - |
| 20 | the motivation slider is always 0 | ADT 1.9; `ai-town.ts` `sliders` | a decision of the computer player, not a rule (it forgoes the bonus) | section 4 | none: the AI's decisions stay in step 1; under the happiness switch the computer player sets it from step 2 round 5 (below) |
| 21 | Classic only: the computer planner's site is placed without the simulation's placement test, with the mask + 0x100 (no mountains); the Enhanced planner uses the player's test | ADT 1.5; `Logistics.placeSite` | Classic | - | - |
| 22 | network games have no computer players | ADT 1.1 | - | - | - |
| 23 | the computer's army and defence walks are plain follow-path walks, not player orders, so the walkers answer strikes and the help rule on the way; a player's move order suppresses retaliation and fleeing while it lasts (his way around it is the patrol button); the Classic army's shared-cell group move exists only for computer armies | `combat.md` 7.2 ("What is a player order"); `units-and-jobs.md` 4.7 "Moves of a computer army"; `ai-plus/military.ts` `moveGroup` | small advantage (or just different) | not measured | listed |
| 24 | attack assignment: the army and the defence give each fighter an attack on a target chosen anywhere (with the retarget flag, like a player's attack); a player's attack order is a click on a drawn target | `fog-of-war.md` 6; `ai-plus/military.ts` `assignTargets`, `respond` | information advantage | part of 10 | **vision** for the army and the raids (targets in sight or seen); the defence answers its intruder records (row 12) |
| 25 | add-on navy: units of a computer nation file transport requests and wait at the shore, the naval planner sends ships and ferries them; a player loads and steers his ships himself | `addon.md` 8; `Naval` requests | neutral (an automation of ship orders) | add-on only | listed |
| 26 | the computer's scouts use the explore job (0x28), which no player command creates; it keeps no exploration memory | `fog-of-war.md` 6; ADT 2.3 | neutral (cosmetic) | - | under **vision** the explorers go to unexplored land and look at known towns (a player's move orders); from round 6 in the add-on also a ship's look trip across the water (a warship or an idle transport sails to where its sight covers a town hall) and an explorer carried across by transport (row 25's requests) |

Searched and not found (as ADT 1.15 for the original): no extra money, goods (beyond 4 and 5),
units, training price or speed, research speed, combat values or vision for computer players.
Open questions that the specs do not settle: none for the computer/human rules above (row 10
reads the harvest order as a click on a drawn object, `fog-of-war.md` 6, so a player cannot harvest
what he cannot see). The question about the computer player itself that came up in the
measurement, the order behind the planner's "most urgent need", is settled (section 4, "Human
rules, step 1", at its end).

**The switches.** `WorldSetup.humanRules` / `World.humanRules`: bits of `HumanRule`
(`src/engine/economy.ts`), Enhanced worlds only (a Classic world keeps 0 whatever it is given),
each off by default, each giving every Enhanced computer town one rule of a human town:

| switch | bit | what changes for an Enhanced computer town | code |
|---|---|---|---|
| happiness | 1 | the human formula of `economy.md` 5.5 (crime%, food%, needs%, the motivation bonus; the computer player's motivation slider stays 0 until round 5) instead of 100, and the criminal divisor 9 / 18 instead of 36 (3.2); births by happiness (3.2) and decay below 50 (5.8) follow, since both read the town's happiness; no advisor lines; and (step 2 rounds 1..3 and 5, below) the computer player looks after food, need buildings, its own luxury, crop pickers, police, repairs, its money (the budget with a training floor) and the motivation slider | `Economy.updateHappiness`, `Economy.birth`, `happinessFormula`; `ai-plus/needs.ts`, `ai-plus/economy.ts` |
| food | 2 | no +2 food gift (ADT 1.8; the wood and stone gifts stay) | `ai-plus/economy.ts` `gather` |
| imports | 4 | a computer buyer pays the seller's price for an import from another race, and its money limits the amount, as for a human (ADT 4.4) | `Trade.exchange` |
| hauling | 8 | the human porter rules: every free porter of group 0 hauls (haul group 0 instead of the gang's 50, ADT 1.10), and the town gets the human leisure job (`units-and-jobs.md` 5.7); and (step 2 round 2, below) the computer player keeps no porter gang and two haulers back from the training | `Logistics.haulGroup`, `Economy.foundTown`; `ai-plus/planner.ts` `porterGang`, `ai-town.ts` `trainOne`, `haulers` |
| foreignluxone | 16 | not a human rule: variant A of the foreign-luxury rule (step 2 round 3, below), for every town (human and computer): the open luxuries of the other races count as one open need in needs%. Since December 2026 the Enhanced rule R7, so the bit changes nothing | `Economy.openNeedsCounted` |
| foreignluxnone | 32 | variant B: they do not count in needs% at all (wins over R7) | `Economy.openNeedsCounted` |
| vision | 64 | the computer nations keep a knowledge of the map (in sight, explored, known towns, seen buildings, first contact), and the Enhanced computer player acts only on it: targets, army, raids, threat, founding sites, opinions, watchtowers, explorers (step 2 round 4, below); in the add-on (round 6) a ship sails to look at a target across the water and a transport carries an explorer over to look at a town hall no ship can see | `ai-plus/sight.ts`; `ai-plus/military.ts` (round 6: `shipLook`, `lookTrip`, `ferryScout`), `expansion.ts` `townSite`, `diplomacy.ts`, `sites.ts` `towerSite` |

Stored in the snapshot from version 31 only when set (older saves load with none; the two variant
bits of round 3 are new values of the same field, so no new version: an older build drops them; the
vision bit's knowledge is stored from version 32, below), mixed into the hash only when set, so every
other world hashes as before; no menu, no multiplayer setup, no text: only `tools/ai-bench.ts --rules
happiness,food,imports,hauling` (or `all`, the four human rules; the variant bits and `vision` only by
name) sets them. **Off
is unchanged**: the off paths draw no new rand() and reorder nothing. Checked: the world hashes at
10,000 / 20,000 / 30,000 ticks of free-play worlds (Classic and Enhanced, idle human and three
computer players, seeds 473942186, 1, 2, the Enhanced three-computer worlds also with
`--peace 120000`) are identical to the tree before the switches, with the switches absent and
with 0 given; Classic worlds given all four switches too. Rows 9..16 and 23..26 are listed, not switched:
rows 10, 11 and 24 need vision in the simulation, rows 9, 16 and 25 could not be measured with the
benchmark of step 1 (no acting player, no island worlds; island worlds since round 4's follow-up), rows
12..15, 23 and 26 are neutral or minor.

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
  else in order; or not counted at all: ceiling 100). Both measured in round 3 (below; section 4).
  **Decided (December 2026): A, counted as one need, for now** (rule R7).
- **Food.** More gatherers, sized dynamically toward the food goal: hunters and farms. The
  Enhanced Edition's 4 food per crop (R3) made farms work well for players; the computer player
  should use farms and the crop conversion too. To be tuned by trying.
- **Own luxury.** Hard for players as well. The maintainer sees the main cause in the porters:
  they pile up in front of the stores when carrying crops and wood to the luxury works. To be
  looked into; an Enhanced Edition change to the original's behaviour is acceptable here (if the
  pile-up is a deviation of our build from the original, it is a Classic fidelity fix instead).
  Diagnosed in December 2026 (`units-and-jobs.md` 5.9): the pile-up is the original's behaviour;
  the Enhanced Edition removes it for every town with rule R6.
- **Police.** Building as many as the town's people need was always fine for a player; the
  computer player should do the same.
- **Hauling.** The computer player's porter handling and the pile-ups at the stores may be
  optimised (with the gang rework that the hauling switch needs, step 1). The pile-ups: rule R6
  (December 2026).
- **Repairs.** With care: when decay strikes every building at once, the computer player must not
  spend itself repairing 50 buildings instead of expanding. A cap per town, and towers (defence)
  first, especially while fighting. Built in round 3 (below).
- **Fog of war.** Wanted: the computer player has to find the player and the other nations
  first, with its scouts (useless in Classic), and gets what a player gets from foreign embassies
  and markets (`fog-of-war.md`: a foreign embassy adds its vision once diplomatic contact exists,
  a foreign market at peace). Needs a deterministic vision state per nation in the simulation
  (saved in the snapshot); a later round.

Order of work: round 1 food and need buildings (step 1: together they lift happiness to about
82), with a diagnosis of the own luxury and of the porter pile-up; then the own luxury and
hauling, police, motivation, foreign trade (after the rule decision), repairs, fog.

**Step 2, round 1: food and need buildings (December 2026, our build, `src/engine/ai-plus/needs.ts`).**
Everything below acts only while the happiness switch is on (`humanNeeds`, split into `humanFood`
and `humanNeedBuildings` so that each part can be measured alone); with it off none of these
routines is called and no rand() is drawn, so every other world plays exactly as before (checked,
section 4 "Human rules, step 2, round 1"). The computer player uses only a player's actions (2.3)
and keeps no state of its own: every decision is made from the town as it stands, so the snapshot
is unchanged. The food part is the ring, the market, the food gatherers, farms, farm sites and the
farm's invention; the need-building part the need buildings, their inventions and the priests; the
rule for operators and the guard of the large house below act with either part. Measured results,
variants and the own-luxury diagnosis: section 4.

*Measured before the Classic urgent-need fix.* The step-1 and step-2 round-1 tables of section 4
were measured with our old reading of the original's most urgent need (the first entry of the open
set, i.e. the lowest type id, with the police row before it). The Classic fix of December 2026
(ADT 1.4 fixes (a) and (b): the first entry of the need list, the police row after it) is not
gated on the edition, so it changed the urgent-need path of `classicTargets`, which this planner
starts from, with every switch off as well as on. Its effect with every switch off is in section 4,
"The urgent-need fix"; the step-1 and step-2 tables were not re-measured.

*Food.* The goal (`foodGoal`) is the stock of `economy.md` 5.5 with a margin: food% is 100 while
the store holds one round's consumption (population / 5), and a round's consumption leaves in one
step, so the town aims at two rounds plus 2 (at most the capacity less 6, where the gatherers
stop). "Short": below that, and the last two rounds brought less than 110 % of what the town eats.

- **The crop ring and "convert now"** (`economy.md` 7; 4 food per crop in the Enhanced Edition,
  R3), every 150 ticks (`cropRing`): ring 100 while food is below the goal; at the goal the crops
  are kept for the luxury works (ring 0; 4 crops per active works, two runs) unless more than 6
  beyond that pile up (ring 100); between one round and the goal with too few crops for the luxury
  works, 50. Below one round's food, and with the crop store at its capacity, the crop stock is
  converted at once. The ring is set only when its value changes (setting it restarts its
  accumulator). Before, no computer routine set the ring: the farms' crops only fed the luxury
  works and piled up (74..114 crops in the stores of the three start towns at 60,000 ticks of one
  seed, while their food stood at 0..4).
- **The market** (after the original's routine, `foodMarket`): no food is sold below the goal plus
  5 (the original sells above 20 down to a quarter of the capacity), and below the goal food is
  bought up to the goal plus 10.
- **Hunters and bush porters** (the gang sizes, `foodGangs`): the original's hunters (min(3,
  population / 10)), and while short one more per 1.5 food a round the town lacks against 120 % of
  what it eats, at most population / 8 (at least 3) and at most the animals within reach (40 cells
  of a store, 2.5); while short also two bush porters (one per 10 people, at most the bushes within
  reach) alongside the hunters (the original: only without hunters). A gang that is no longer short
  keeps its size until the food store is full (a member who leaves goes back to school). The gang's
  hunters stay in group 51 (not raiders).
- **Farms** (the planner's targets, `farmTarget`): one more farm while the town is short, has at
  least 12 people and few crops in stock (piled-up crops are the ring's business), and fewer than
  three farms are on the way (placed but not staffed, or staffed with fewer than 2 crops on the
  planting disc: still starting up); at most one farm per 8 people, never fewer than the original's
  target; queue priority 6 while short (houses 5). The luxury works stay at the original's count
  for its own farm target (it builds one works per farm; the farms for food would bring works
  competing for the same crops). A farm brings about 0.7..0.9 crops a round (2.8..3.4 food), so a
  town of 100 (20 food a round) needs five or six of them beside its hunters.
- **Farm sites** (`farmSite`): the territory cell with the most cells the farmer can plant on
  (`units-and-jobs.md` 7.6: a cell 0..2 after or 2..4 before the farm on each axis, or a neighbour
  of it; free of units, buildings, nature objects, water, paths, slopes and mountains), nearest to
  the centre among equals. On the site finder's nearest site half of the farmers' planting attempts
  found no cell (48..51 %, one seed), on the new sites 23 %, and a farm brought 0.86 crops a round
  instead of 0.68..0.76; what limits it then is the pickup (4.8 ripe crops waiting per farm, the
  disc full in 27 % of the samples: hauling, a later round).

*Need buildings* (`needTargets`, the planner's targets, in the order of the town's need list, i.e.
by threshold; not the original's "most urgent need", whose draw stays as it is in
`classicTargets`; that urgent need reads the need list too since the Classic fix of December 2026,
ADT 1.4 (a), and the measurements of this round were made before it): one more building
of a type once the population is within max(3, threshold / 6) people of the threshold its staffed
buildings have reached (base x 2.2 per staffed one, `economy.md` 5.3), while every building of the
type the town has is staffed (one at a time: an unstaffed or unfinished one does not raise the
threshold), within the budget below; queue priority 8 once the need is open, 12 before it.

- **The budget** (`affordable`; farms first, then the need buildings): a building's upkeep
  (`economy.md` 4.5: tavern 20, news stand and police station 30, temple 40, cultural building 50,
  farm 15 per round, while it is active) is taken on only while the nation's income less its
  upkeep, less the upkeep of its need buildings and farms placed but not yet staffed and of what
  this planner run already took on, stays at 40 % of the income or more, or while the nation holds
  2,000 gold. Money is the nation's (4.1): a new town whose outposts cost more than its own tax
  still gets its tavern. Without a budget the upkeep ate the early surplus: in one seed all three
  nations stood at 0..18 gold at 40,000 ticks (income 2,464 against upkeep 2,410 per round),
  research stopped (a research step needs money above the round's research spending, 4.4), and
  money at 0 makes every building decay (4.8).
- **Operators only for completed buildings** (the training needs; the census counts sites too): an
  operator trained for a site waits outside it, a porter lost to hauling and training. With need
  buildings and farms placed ahead, the start towns trained their haulers away (one seed at 19,500
  ticks: 3 porters among 36 people, four sites waiting with their goods in the store).
- **The temple's iron** (1, `dv.odb`) is reserved while a temple is wanted and counted in the
  demand (the mine runs for it, an armoury only above the reserve, 2.5), and no large house is
  queued with it (the substitution of ADT 1.5 would take it).
- **Priests**: a priest of the field army on no mission is sent back to a temple without its
  operator. Found in the first runs: every temple stood without its priest, since the military had
  put the only priest into the field army (group 53), where the temple's worker request never finds
  him, and the training counts him as the temple's operator, so no other one is trained.
- **Research** (2.8, `dueResearch`): after the gatherers' inventions and hunting, the farm's, then
  each need building's in the order of its base threshold, once a town of the nation is within 8
  people of it. Before, the tavern's invention came at 19,300..20,300 ticks and the farm's at
  18,950..20,000, while the start towns reached 15 people at about 6,400 (one seed).

**Step 2, round 2: porters, own luxury, farms, police (December 2026, our build).** Four
increments, each measured on its own (section 4, "Human rules, step 2, round 2: measured"). As in
round 1 the computer player uses only a player's actions (2.3) and keeps no state of its own, so
the snapshot is unchanged; each part has a gate of its own (`humanHauling`, `humanLuxury`,
`humanFarms`, `humanPickers`, `humanPolice`), so that a scratch copy can switch one off for the
measurement. Every part acts only while its measuring switch is on (hauling for the porters,
happiness for the rest); with the switches off none of these routines is called and no rand() is
drawn (checked, section 4).

*1. Porters after R6, and the hauling switch.*

- **Gang size and producer threshold: not changed.** Rule R6 made the open requests honest, so
  the gang's term "open requests / 3" (2.5 "Porters, as built") now asks for about 5 porters in a
  town with 15 open entries and the original's floor (up to 10) decides; and a paused producer's
  open wood entries, which made its restart threshold up to reserve + 14, are one run's need, so it
  restarts from reserve + 4..6. Tried with every switch off (section 4): one gang porter per open
  request, one per two, and the old effective threshold (reserve + 14). One per open request made
  the nations grow 3..9 % faster between 40,000 and 60,000 ticks with the same plateau, but in the
  three-computer games 17 of 30 nations raided before 30,000 ticks instead of 9 (with an idle human
  3 of 20 instead of 6: mixed evidence), and the early-game requirement rules earlier wars out; the
  others were within the noise. So the switches-off game is unchanged; the honest counts do what both rules were meant to
  do (the threshold covers the paused producer's own open requests, which it serves first).
- **Under the hauling switch** (2.13 row 7: only group 0 hauls, as in a player's town) the computer
  player keeps **no porter gang**: `porterGang` sends every member back to group 0 and wants
  none, so its free porters haul and become the trainees like a player's. Two things the gang did
  are kept by other means:
  - **Haulers for the training.** The training execution (`trainOne` with its human flag) gives
    an order only while a free group-0 porter exists and at least two haulers stay
    (`haulers`: group-0 porters less those promised to queued orders), the gang's minimum. Without
    it a start town of two porters trained both away (a woodcutter and a scholar) and froze with
    its house site waiting for goods, the freeze of step 1 by another road. The original's gate
    (a non-empty gang) and its school flush when the gang is below 2 do not apply; the schools
    are flushed only when no porter of the town is outside a building.
  - **Bush porters** (group 51) are taken only from the haulers beyond those two.
  The porter floor of the training wants (20 % / 30 % of the people as porters before A and B, then
  C, 2.6 "Training") stays as it is: it counts every porter (under this rule the haulers, and the
  bush porters and crop pickers of group 51).
  The leisure job comes with the switch (2.13 row 8) and is not split off in the measurement.

*2. The own luxury* (`humanLuxury`; the diagnosis of round 1 in section 4):

- **Wanted** (`luxWanted`) from the race's own luxury threshold less its lead (30 - 5 = 25
  people): the works must run and have its crops before the need opens, because the need closes
  only at a population change with the luxury in stock (`economy.md` 5.4), not while it is open.
- **Crops kept for every completed works** (`luxCrops`, `cropRing`): 4 crops (two runs) per
  completed works while the luxury is wanted and below 20 (before: per active works, and only at
  the food goal). Food comes first: below one round's food every crop is converted (ring 100 and
  "convert now"; food% is a third of the happiness, the own luxury one need among several). From
  one round on the ring is 0 while the crops are below those kept, 100 beyond them up to the food
  goal, and at the goal 0 unless more than 6 beyond them pile up; a crop store at its capacity
  converts the crops beyond those kept now. Tried first: keeping the crops also below one round
  (ring 50 there): the own luxury was open less often, but food was short in 39..54 % of the
  samples instead of 32..43 % and the mean happiness of the town samples fell by 1..5 points
  (section 4).
- **The works run regardless of the wood reserve** while the luxury is wanted (while any wood is
  in stock; a run takes 1 wood): in round 1 they rested paused by the producer rule 14..37 % of
  the time.
- **Works by consumption** (`luxTarget`, the planner's target while the luxury is wanted, instead
  of the original's one works per farm): one works, and one more per 40 people once every works of
  the town is completed and running and the luxury in stock is below 4; one at a time; priority 8
  while the need is open and no works is completed, else 12 (the original's 14); within the budget,
  which now also counts an unstaffed works. A works makes at most about 0.9 units a round (72
  people's consumption at population / 80), but it waits for its 2 crops and 1 wood, which come
  from the store by porter, so about half of that in practice (section 4). Measured also with one
  works per 72 people and only while its crops were in stock: the difference is within the noise
  (section 4), so the constant (`LUX_PEOPLE`) is the maintainer's choice.
- **Research**: the luxury works' invention is due by the own luxury threshold (30), between the
  news stand's and the police station's.

*3. Food without eating the stone and the porters* (`humanFarms`, `humanPickers`):

- **Crop pickers.** The porter gang (group 51, with the bush porters) also picks the ripe crops
  waiting on the farms: a player's harvest order (a porter may take its race's crops,
  `Logistics.canHarvest`; with auto-continue he takes the next ripe crop nearby and carries it to
  the nearest store, where the ring converts it). A ripe crop otherwise waits on the pickup list,
  which the dispatcher reaches last in most of its passes (`units-and-jobs.md` 5.3, 8:4:2:1 for the
  starting list); under round 1, 34..36 ripe crops waited per town of 75 or more people (a probe
  of two seeds).
  One picker per 4 ripe crops waiting, at most one per active farm, while at least 2 crops wait
  per farm; below that the pickers stay while any crop waits. A member beyond the gang's size
  leaves once idle and goes back to group 0 as a porter (the original's release walks him into the
  school, ADT 1.8, where under the hauling switch he would neither haul nor train). Under the
  hauling switch only from the haulers beyond two.
- **A farm's stone is not a house's** (`farmStone`, on top of round 1's farm rule): while the map
  has stone for the town's stonemasons (`stoneLeft`: a stone or rubble with something unreserved,
  on the town's island in the add-on) a farm is placed as in round 1; once it has none, only with
  the farm's stone and two houses' stone beyond the reserve in stock (stones never come back; in
  the benchmark the map's stones are used up between 40,000 and 80,000 ticks).
- **Tried and dropped: a farm only while it brings food.** Two tests of what a farm really brings:
  the food in stock plus 4 food per ripe crop on the farms' discs and per crop in stock beyond
  those kept for the works below the food goal, and fewer than 2 ripe crops waiting per active farm.
  Without the crop pickers they gave 7..10 % more people (the stone went into houses) but food
  short in 48..57 % of the samples instead of 35..48 % and the mean happiness of the town samples
  1..3 points lower; with the pickers 0..2 % more people and 2 points less happiness (section 4,
  five seeds, the peace modes). The pickers cut the farms by themselves: 4.0..4.6 farms per town
  instead of 4.9..6.0, since a town whose crops come in is short less often.

*4. Police where the criminals are* (`humanPolice`): a town with a criminal alive and no police
station (sites included) wants one whatever its population, and a town with more than 3
criminals per staffed station one more (all its stations staffed; one at a time); priority 8;
within the budget, or regardless of it from 2 criminals on. (Round 2 also sent a completed
station's officer back in when the station stood without him, `staffPolice`: a station loses its
officer when his arrest job is destroyed under way, and only his death files a worker request,
`combat.md` 12.2. Round 2 found it changed no world next to the station rule in 20 runs, since such
a station had its worker request open and waited for an officer from the school; round 3 removed it
as a no-op. The removal changed 15 of the 80 runs with h+f and h+f+hauling, all in the two modes
with wars, none before 30,000 ticks, within the noise, section 4.) Tried and dropped: the police station's invention first while a criminal lives
in a town of the nation (fewer criminals, but the first raids of the three-computer games came
earlier, section 4). Measured in round 1: 54..80 % of the
criminals lived in towns without a station, 59..67 % in towns under 31 people (the police need's
threshold; the original's row asks for a station from 18 people, the round-1 planner from 26). More
stations per town buy little: an officer arrests a criminal in a few blows (at 80 % of its hit
points) and takes the next free one of the town's list, which rotates so that several officers
spread out (`combat.md` 12.3); the jail holds each for 599 ticks.

**Step 2, round 3: cleanup, the own luxury, repairs, foreign-luxury variants (December 2026, our
build).** As in rounds 1 and 2 the computer player uses only a player's actions (2.3) and keeps no
state of its own (the snapshot is unchanged); every part acts only while the happiness switch is on
and has a gate of its own (`humanLuxDeliver`, `humanRepairs`), so that a scratch copy can switch one
off for the measurement. With the switches off none of these routines is called and no rand() is
drawn (checked, section 4 "Human rules, step 2, round 3: measured").

*0. Cleanup of round 2.*

- The food gift's test (the +2 food when the hunters and bush porters find nothing, ADT 1.8; only
  with the food switch off) read the crop-picker branch of the gathering as "a bush within reach";
  it now reads what the bush porters' own run (`send`) returns: a gang list that is not empty (dead
  entries still counted) and a bush within 40 cells while the store has room. Under the food switch
  the gift is off, so nothing measured changes.
- `staffPolice` is removed (round 2, increment 4; above).
- Tests for dead members leaving the porter gang in the picker branch, for idle members beyond the
  gang's size going back to group 0 (not into the school), and for the food gift's reading.

*1. The own luxury.*

- **Research order: not changed.** Round 2 suspected the works' prerequisites arrived late. They do
  not: under the human rules the works' invention is complete at a median 12,500 ticks (switches off
  about 20,500), when the largest town of a nation has about 30 people, and the barracks' at about
  18,500 (switches off about 11,800): round 1's order (the works due from 22 people) already puts the
  works' chain (embassy, writing, market; the farm) ahead of the military's. What held the works back
  is the planner: the nations' first completed works came 23,000..45,000 ticks after the invention,
  and in 40..92 % of the samples of a town of 25 or more with the invention and no works the budget
  (`affordable`) refused its upkeep (25 a round; in nearly all of them it had no room for a farm's 15
  either: the nation's upkeep stood at its limit, section 4).
- **Crops and wood straight to the works** (`toWorks`, the economy job, every 50 ticks): a crop
  picker of the porter gang (group 51) carrying a crop from the fields, or a woodcutter of his gang
  carrying wood, is ordered to the nearest completed, active luxury works of his town that asks for
  that good, when it is at most 6 cells farther from him than the nearest store: the player's
  delivery order (`units-and-jobs.md` 3.2: a unit carrying goods right-clicked on an own building
  whose needed list holds the good takes one entry off it and delivers there). The works' inputs
  otherwise come from the store by a porter of the production list, which the dispatcher reaches
  after the construction list in 13 of 15 passes (5.3); in a growing town those porters are busy
  there: in a probe of round 2 (three seeds, three modes) the completed works of the towns of 45..74
  ran in 18..31 % of the samples and waited for an input that was in stock and asked for in
  25..51 % (no free porter at all in 26..53 %). Crops
  only while the town has a round's food (food first, as the crop ring). After the delivery the
  gatherer is idle until the next gathering run sends him back to work. Measured (section 4): the
  units reaching the stores of the towns of 45..74 cover 47 % of what they eat instead of 40 % (the
  A/A spread: 5 points; confirmed on the unseen seeds 10..19: 49 / 54 % against 38 / 43 %), the own
  luxury of those towns is open less often, by an amount inside the noise of the benchmark's open
  share, happiness and food unchanged.
- **Tried and dropped:** a town's first works regardless of the budget (from 25 people, or only
  from 40), and a reservation (the town's cheaper budget wants wait while its first works does not
  fit). The first one took the towns without a works in the band 45..74 from about a third of the
  samples to 6 % and closed the own luxury in 42 % of them instead of 27 %, but cost food (the works
  takes 2 crops, 8 food, per unit: a town of 60 eats about 6 food a round in luxury beside its 12 of
  food) and research (the upkeep comes out of the research slider, which takes the surplus): 6..10 %
  fewer people in three of the four modes, happiness 1..2 points lower, food short 4..6 points more
  often. The other two were
  within the noise (section 4).

*2. Repairs* (`repairs`, `repairTarget` in `ai-plus/economy.ts`; the economy job, every 150 ticks).
From the docs (no reverse engineering needed): a player repairs with the building page's
`Restaurieren` (command 0x54), which files a builder request for a damaged completed building, or by
right-clicking a builder on it (`units-and-jobs.md` 3.2); the builder walks round the building and
adds 20 hit points for 1 coin per repair tick (about every 20..40 ticks with the relocation walk)
until the building is whole or the money is gone (6.4); nothing else restores a building's hit points
(`combat.md` 13). The original's computer player never repairs (`ai-diplomacy-trade.md` 1.15,
`combat.md` 13, `integration-ai.md` 7c); the Enhanced one did not either. Decay (`economy.md` 5.8):
below happiness 50 every building loses 2 hit points per 600 ticks (4 below 30), never below a tenth
of its maximum; a house has 350, most buildings 400..500, the outposts 1,000 / 1,500, the town hall
10,000. In round 2 the towns' condition stood at 86..93 % at 120,000 ticks, with 2.5..10 completed
buildings per nation below half their hit points.

- **A cap per town, expansion first.** A repair is the player's order (the nearest free builder
  right-clicked on the building), not the request, so it never waits in the dispatcher's queue ahead
  of a site. At most one builder of a town repairs at once (a builder on the walk to the door after
  finishing a site, 6.4.1, does not count); none starts while a site of the town waits for a builder
  (its builder request is open), and a builder repairing anything but the defence of a town under
  attack is ordered onto such a site (the order withdraws the site's request). A repair starts only
  from a free builder and while the nation holds 50 gold.
- **The defence first while the town is under attack** (its military job saw hostile intruders at
  its last run, `MilTown.uat`): a tower, outpost or town hall below 95 % of its hit points, the most
  damaged first; a second builder may then repair, for the defence only.
- **Then the decayed buildings** below 75 % of their hit points, the most valuable first: the town
  hall, then by cost (wood + stone + 3 x iron, iron being scarce, 2.5 "Iron"), the most damaged among
  equals.
- **Not with the switches off.** Repairing the towers, outposts and town halls of the switches-off
  game was measured as an option (section 4) and is not built: it showed no clear gain.

*3. Foreign-luxury variants (measurement only; the rule is the maintainer's decision, "Step 2: the
maintainer's requirements" above).* Two benchmark-only bits of `HumanRule` for every town (human and
computer), Enhanced only: `ForeignLuxOne` (variant A, `--rules ...,foreignluxone`): the open luxuries
of the other races count as one open need in needs% (`economy.md` 5.5); `ForeignLuxNone` (variant B,
`foreignluxnone`): they do not count at all (it wins when both are set). Only the count passed to the
formula changes (`Economy.openNeedsCounted`); the open-needs set itself, its re-evaluation with its
advisor lines and rand() draws (5.4), the mission goals and the needs page are untouched. The
ceilings for a town with every building need closed, its own luxury in stock, food for a round and
no criminal (needs% = trunc(100 / (open + 1)), h = trunc((needs% + 200) / 3)): variant C (the
original) 83 from 45 people (one foreign luxury open) and 77 from 75 (both); variant A 83 from 45 and
from 75; variant B 100 at every size. So with everything else in order the own luxury decides 83 against 100 under B (births
certain either way, `economy.md` 3.2: every birth succeeds from 80), 77 against 83 under A and, for
45..74 people, under C (a third of the births against all of them), and 75 against 77 under C from 75.
Measured in section 4. The maintainer chose A, now the Enhanced rule R7 (section 1), so the
Enhanced Edition counts this way without the bit.

**Step 2, round 4: the computer player's fog of war (December 2026, our build).** The maintainer's
point 9 ("Fog of war" above): the computer player has to find the other nations first, with its
scouts, and gets what a player gets when foreign embassies and markets lift the fog. Inventory rows
10, 11 and 24 in part (row 10's gatherers and mine search, row 11's placement and row 12's intruder
records are not part of this round, see "Not in this round" below).

*What the docs say (no reverse engineering was needed).*

- **The original's computer player has no vision** (`fog-of-war.md` 0, 6 "AI", 9): fog is a display
  of the local player's race on each machine; every AI scan reads the simulation. Its only memory of
  other nations is profile 2's known-town set (ADT 2.2 "Intruders", 2.4): a town is known once any
  unit of the nation steps onto a cell of its area, and forgotten when the town is destroyed
  (`00459400`). Its diplomacy reads every nation's strength (ADT 2.1, 3.5). Its scouts walk to one
  random map cell after another (job 0x28, `combat.md` 15) and remember nothing.
- **Contact** (ADT 3.1..3.4, 4.3): relation 0 is "no contact". It leaves 0 only when both nations own an
  active embassy (first contact gives war, 3.3), and every other nation hears "Die X haben eine
  Botschaft errichtet". An offer needs contact and an active embassy of the target; trade with another
  race needs peace (4.3), so contact too. Seeing a nation gives no contact.
- **Vision** (`fog-of-war.md` 2, 3, 3.1): a disc of the cells with dx² + dy² < r² around the source's cell,
  wrapped on the torus; units on the map with their record radius (scout 15; founder, hunter, soldiers
  10; other civilians 5; criminals 0; add-on ships 8..12), units inside buildings or ships none; active
  buildings with their radius (town hall 25, outposts 15 / 25, watchtower 30 with its scout inside, mine
  8 with its miner inside, embassy 6 with its diplomat, market 6, add-on harbour 6; everything else 0);
  a building's completion explores its radius once; a **foreign embassy** adds its disc while the
  relation is not 0, a **foreign market** (Gold: every building with flag 0x20) while at peace.
  Buildings and nature once covered by a disc stay drawn in the explored fog (the live object, so a
  destroyed building disappears from the fog too, 5.2); units only where a disc covers them now.
- **Scouts** (`odb.md` A.1, `units-and-jobs.md` 3.1, `combat.md` 15): type 24, 50 hit points, sight 15,
  trained at the school for 50 gold (invention 0); also the watchtower's operator.

*The switch.* `HumanRule.Vision` (bit 64, `--rules ...,vision`), Enhanced worlds only, benchmark
only like the others; not part of `all` (which stays the four human rules, 15). With it the
computer nations keep a knowledge of the map in the simulation, and the Enhanced computer player
acts only on what it knows.

*The knowledge* (`ai-plus/sight.ts`), one per computer nation, updated at the end of every tick that
is a multiple of 50 and once when the computer players start:

- **In sight**: the cells covered at that update by the nation's discs, by the rules above (the same
  sources and discs as the client's display of a player of that race, `client/vision.ts`). Kept until
  the next update. A unit counts as in sight when its cell is; a building when one of its footprint
  cells is.
- **Explored**: every cell ever in sight, and the radius of every completed own building with a radius
  (the completion's explore).
- **Known towns**: a foreign town is known once one of its buildings (construction sites included) is
  in sight at an update. The record keeps the town's race, its position (the town hall's cell, which
  never moves), the last tick it was in sight, the last tick its town hall's cell was in sight (the
  last **look**, "never" at first) and the **defence seen** at that look: the fight power (ADT 2.1 army
  power) of its race's armed units outside buildings in sight within 40 cells of the town hall, plus
  twice the power of the garrisons of its race's outposts seen within 40 cells (a garrison is drawn on
  its tower). A record stays when the town drops out of sight (the last known position). It is dropped
  when the town hall's cell is in sight and the town no longer exists (the nation sees the ruins), and
  only then. (The original's profile-2 set forgets a destroyed town at once.)
- **Seen buildings**: the foreign buildings in sight at some update, kept while they exist (a player
  sees a building in the fog once he has seen it).
- **First contact** with each other nation ("met"): the first update at which the nation had a unit or
  a building of that nation in sight, or a relation other than 0 with it.
- **The last sighting** of a unit of each other nation (cell and tick): a hint for the scouts.
- **Scouting**: the explorers' given-up goals (the last 32).

Stored in the snapshot from version 32, only while the switch is set (bit sets run-length encoded, the
records as integer lists); mixed into the hash only while the switch is set, so every other world hashes
and saves as before. A save of version 31 has none (the switch did not exist).

*What the computer player does with it* (each part only under the switch; with it off every routine
below runs as before and draws nothing new):

1. **Targets** (2.9 "Field army", "Reach"): only known towns are targets, at their recorded position,
   scored with the last defence seen (0 before the first look). A **main attack** starts only against a
   town looked at in the last 6,000 ticks, measured by the defence seen then (a player checks before he
   attacks; a first draft that took an unseen defence as 0 launched the first armies a few thousand
   ticks earlier than without the switch in a probe of two seeds). A town the nation does not know counts
   neither as a target nor as out of reach, so the offence wants are zeroed only when known enemy towns
   exist and none is in reach. The rally faces the chosen known town, looked at or not.
2. **The army** on its march and in its attack counts the enemy's power only from units in sight and
   outposts seen, attacks only foes in sight and buildings seen (the original's assault list, the
   outposts, any building of the town in the circle); with nothing in sight at the target its idle
   members walk to the town hall's cell. An army whose target town fell out of sight goes on until the
   nation sees the empty site (the record is dropped), and then ends as after a fall.
3. **Raids**: a target is chosen only in sight (a civilian or construction site on a cell in sight), the
   next target after a kill too; the safety test (towers, defenders) counts only armed units in sight
   and outposts seen.
4. **The defence's threat** counts only hostile armed units in sight (the intruder records stay, row
   12).
5. **Founding** (2.7): candidates and the site only on explored cells; the distance to foreign towns
   (at least 40) only from known towns. The site test itself (territory, ground) and the free-land gate
   stay.
6. **Diplomacy** (2.10): a nation not met moves the opinion only by the personality, the time and the
   grudge: no border (none known), no crowding, and the power factor neutral (as if equal). For a met
   nation the border is the nearest **known** town and the crowding reads the known towns; the power is
   still every armed unit's (open, see below). Offers need contact as before.
7. **Watchtowers** (2.6): a grid point counts 2 when it is unexplored or in the territory of a known
   foreign town, else 1 (before: 2 for any foreign territory); another nation's outpost keeps a tower
   away only when it has been seen.
8. **Scouts.** Explorers wanted per nation: none until its largest town has 16 people; then one, and
   two while its largest town has more than 40 people and another living nation has no known town;
   every personality (the builder too); none any more once no unexplored goal (below) is left on the
   landmass of any of its towns and the town the rally faces needs no look (the living explorers go
   on, the dead are not replaced: scouts cost 50 gold and a porter each). The largest town trains them (its scout want C[24] = the
   explorers wanted less those of other towns); free scouts of any town of the nation are sent first,
   watchtower scouts are inside and never taken. Each leg of an explorer (the explore job, 0x28) goes,
   instead of to a random cell: first to **look** at the town the rally faces (1.), when the nation is
   hostile to it, it stands on the explorer's landmass (add-on: its island) and its town hall was not in
   sight in the last 6,000 ticks: to the cell 12 cells short of its town hall toward the scout (a scout
   sees 15); else to
   unexplored land: of a grid of cells every 8 cells, the unexplored ones on its landmass that are not
   given up and lie outside the range + 4 of every outpost of another nation it has seen (garrisons
   shoot scouts), the one with the smallest cost = distance from the scout + half the distance from the
   nation's nearest town, less 60 near (30 cells) the last sighting of a unit of a nation with no known
   town, plus 40 within 24 cells of another explorer's goal; then the walk as in the original (to the
   first free cell of the spiral within 8 cells, the first plan 1 + rand() % 5 ticks later). A goal still
   unexplored when the next leg starts, with the scout more than 12 cells from it (the walk did not get
   there), is given up. With no unexplored cell
   left on its landmass the explorer looks at the known foreign town looked at longest ago (when that
   point lies out of the outposts' range), else a random map cell as the original.

*Measured with the benchmark's new read-only columns* (an observer with the same rules for every
nation, also without the switch): first contact per pair of nations (the earlier of the two nations'
first contact with the other; with an idle human, the computer nation's), the explored share of the
map, the explorers and scouts alive, the known foreign towns, and the nations that **never found a
reachable foreign town**: a computer nation that at no update of the run knew a living town of another
nation standing on the landmass of one of its own living towns (the reach of 2.9 for an army that walks;
in add-on worlds the tool counts any town, without 2.9's transport-ship test). The definition leaves hostility out on purpose: with `--peace 120000`
no nation is hostile to any other, and the new stall class is about finding, not fighting. Results in
section 4, "Human rules, step 2, round 4: measured".

*Not in this round* (the maintainer's decisions, section 4): the gatherers' whole-map search for wood
and stone and the mine search (row 10: a player harvests and places only what he has seen); the
placement in sight (row 11: a player's click needs the footprint plus one cell in sight, also for
founding); the intruder records (row 12); the opinion's power factor for met nations (a player sees only
the units in sight). Smaller leaks left in the parts above: a raid party walks on to its target's live
position after the target has left the sight (it was in sight when chosen); the army's staging point is
moved out of the target race's territory by reading the territory map; the explorers' want and the
targets read whether another nation is still alive or defeated, also for a nation not met.

The knowledge is made for the computer nations present when the computer players start (the World
starts them once, after the map); a computer nation added later would get none.

*Follow-up: the dead nations, and maps with water (December 2026, our build).* Round 4's two grids of
three computer players ended with 4 dead nations of 30 each, against 1 and 2 without the switch. The
follow-up looked for the cause with a read-only probe of every army (it plays the benchmark's worlds:
the defence the launch used and the real one, the army and the enemy at the staging point, the end,
and the victim town's threat), with ablations (scratch copies that put one part of the computer player
back on the shared view), on 30 seeds instead of 10 and on an A/A variant of the benchmark (section 4,
"Human rules, step 2, round 4, follow-up: measured"). Findings:

- **Not the defence estimate.** At a launch the defence seen at the last look was a median 40 %
  (vision) and 50 % (h+f+hauling+vision) of the real one within the 40 cells. 55 of 167 and 28 of 105
  armies (ten seeds) went out that the real defence would have held back; they took 1 and 3 towns, the
  rest came back. The towns taken came from armies the real count would have sent too (43 of 44, 40 of
  43). The estimate sends attacks that fail, not ones that take towns, so it is left as it is (its change
  is a maintainer decision, section 4). Whether those failed launches weakened attackers that died later
  was not checked.
- **The victim's threat: seen in time, its defence not smaller as far as measured.** An enemy army
  that came within 35 cells of a town hall was in the town's sight at the same 50-tick sample in nearly
  every case, at most 100 ticks later (247 armies). When the army stood at its staging point the town
  saw only part of it (the threat in sight a median 5,250 and 0 of 10,285 and 15,535 within 35 cells),
  and its remembered threat was a median 20,785 and 15,750 against 30,855 and 28,833 without the switch,
  but its defence floor was higher (67,390 and 53,340 against 46,605 and 39,083) and its defence group
  not weaker. The size of the threat stays a suspect among the military readers.
- **Not the assault's building filter.** At the staging point the army sees none of the defenders (a
  median 0 in sight of 5 within the 40 cells; without the switch it sees all of them), so it goes for the
  buildings it knows at once; its first assault target differed from the one without the switch in 19
  of 153 and 13 of 97 attacks. Making every building of the target known to the assault (an ablation)
  left the dead nations as they were (15 and 13 of 90). The foes in sight at the staging point were not
  tested on their own; the retreat tests on the shared view (ten seeds only) gave 4 and 5 dead of 30.
- **The 4 against 1 is noise-sized; over 30 seeds a small excess remains, spread over the seeds.** Dead
  nations of 90: 14 and 13 (the A/A variant) with vision against 8 and 10 without; 13 and 10 with
  h+f+hauling+vision against 5 and 8. The deaths fall in 24 and 18 of the 30 seeds, not in a few.
  Putting every military reader of the knowledge back on the shared view (targets, army, assault, raids,
  threat; explorers, founding and watchtowers kept on the knowledge) gave 9 and 6, together with the
  diplomacy 7 and 10, the diplomacy alone 11 and 9. So the excess, about 4 of 90, sits in the military
  readers as a group. It cannot be split further on this sample: the same rules give counts up to 3
  apart in the benchmark's worlds and the A/A variant, and a fix of that size could not be told from the
  noise by its before and after.
- **So no change was made in this follow-up**: the part that is not noise could not be located, and a
  fix of its size could not be judged by the measurement. The dead are the nations that were already the smallest
  at 30,000 and 60,000 ticks; with h+f+hauling+vision 10 of 13 never launched an army: half of them
  cautious nations, whose opinion mostly asks for a truce (a cautious nation's rally faced no target in
  95 % of the samples, without the switch 88 %), the others too small for an army.
- **Round 4's earlier first army with h+f+hauling+vision does not hold up with three computer players**
  (round 4, decision 2): over 30 seeds the median first army comes 6,000 ticks earlier in the benchmark's
  worlds and 900 ticks earlier in the A/A variant (vision alone: 2,250 and 2,400 ticks later). The idle
  human's mode (10,650 ticks earlier in round 4) was not re-measured.
- **The benchmark draws random numbers.** Its full-town check (`findSite` for every computer town every
  3,000 ticks) draws the site padding from the AI's rand(), so the benchmark's worlds are variants of the
  plain games, the same for both sides of a comparison. The A/A variant of this follow-up is the
  benchmark without that check.

*Maps with water and large maps* (the stall class of round 4: a computer nation that never knows a
living foreign town it can reach; new benchmark options `--maptype`, `--seafaring`, `--addon`):

- **R2 map types without ships** (Seen, Binnenmeer, Küsten): every start and every town stands on the
  mainland (R2, R5), and every nation found a reachable town, with and without the switch (0 of 15
  each), at about the same first contact as on land maps. **512 x 512**: likewise (0 of 15).
- **Binnenmeer with ships** ("Seefahrt: Ja"): transports in 11..15 of 15 nations, but the rally never
  faced a town across the water and no army crossed.
- **Island free play** (the add-on): one nation of 15 never knew a foreign town with h+f+hauling+vision
  (a town of 28 people on its island at the end); in the h+f+hauling world the same nation died at
  95,150 ticks and would not have known one either: a small nation on a remote island, not the switch.
- **No attack across the water under the switch.** The explorers look only at towns on their own
  island (`scoutGoal`), and nothing else brings a look across the water but chance (a ship passing the
  coast, a foreign embassy near the town hall). The rally faced a town across the water for about 36,000
  ticks per nation, with a look in the last 6,000 ticks during 1,300 of them (vision) and never
  (h+f+hauling+vision); armies across the water: 0.1 and 0.0 per nation, against 4.3 and 3.1 without the
  switch. The explorer want never ends there (0.9 explorers per nation to the end, against 0.2..0.5 on
  land maps). A maintainer decision (section 4).
- **Without the switch** 2.7 of the 4.3 armies per nation on the island maps (2.2 of 3.1 with
  h+f+hauling) end neither with a town taken nor in a retreat, by one of the army's time limits (9,000
  ticks for the march, 9,000 for the attack); most of them got across (3.7 and 2.7 put a member on the
  target's island). That is the computer player without the switch, not a vision effect; whether it is
  the armies "stuck at the coast" of the play-testers' reports was not looked into.

**Step 2, round 5: money and the motivation slider (December 2026, our build).** The maintainer's
item "Motivation slider" above: the slider costs a lot, a player rarely uses it because the gold is
wanted for training; the computer player may use it, last of the step-2 items, capped, and with a gold
floor kept for training. Before the slider, the budget of round 1 (`affordable`) was looked at:
round 3 found it refusing the upkeep of the luxury works (and of a farm) in most samples of the towns
that wanted one, while the nations ended the game with tens of thousands of gold. As in rounds 1..4
the computer player uses only a player's actions (here the sliders, 2.3) and keeps no state of its own
(the snapshot is unchanged); each part has a gate of its own (`humanBudget`, `humanMotivation`), and
with the happiness switch off none of it runs and no rand() is drawn (checked, section 4 "Human rules,
step 2, round 5: measured", which also re-measures every baseline with the benchmark fixed so that it
no longer draws random numbers, section 4 at its start).

*What the docs give (no reverse engineering was needed):* the settlement every 299 ticks per nation
(`economy.md` 4.1..4.6: 7 gold per taxpayer, the upkeep of the active buildings, research charged
after the fact, the money clamped at 0, and while it is 0 every building decays, 4.8); the motivation
slider (4.3, 4.6, 5.5): M = percent x income / 100 is paid only while the income is positive, the town
is not fully happy and M is below the money the settlement starts with, and the following happiness
updates add trunc(M x 100 / income) points, also when M was not paid; births are certain from
happiness 80 (3.2); a training order pays its price when it is placed and waits while the money is
short (4.7; fighters 40..600 gold, `odb.md` A); the computer player's own sliders (ADT 1.9, `ai-town.ts`
`sliders`): motivation 0, research the whole surplus after the upkeep, keeping back a third, a fifth
or a tenth of the income only below 150, 250 and 600 gold.

*Why the budget refused (measured, section 4).* Not while the treasury was large. While research runs
(until about 40,000..55,000 ticks) the original's research slider spends the whole surplus, so the
money stays at a few hundred gold, and the budget has only its share rule: the surplus after the
upkeep at 40 % of the income. The upkeep passes 60 % of the income by 20,000..30,000 ticks, and from
then on every want is refused until research is complete. Then the surplus piles up, the money passes
2,000 (BUDGET_RICH) and every want is affordable, with no brake: the upkeep rose to 82..91 % of the
income at 120,000 ticks (60..66 % with every switch off; the need buildings 25..30 % of the income, farms
and works 12..15 %, and 45..48 % the outposts, houses and other buildings, which the budget does not
gate), and 4..11 of the 20..30 nations of a mode ran out of money at some time, up to 6 at the end.

*1. The budget* (`affordable`, the gate `humanBudget`):

- **The share rule stays** (research keeps its 40 % while it runs; a lower share, 25 %, was tried:
  slower growth to 40,000 ticks and earlier raids, section 4).
- **The 2,000-gold cliff is replaced by the treasury rule.** Beyond the share rule an upkeep is taken
  on only while the surplus after it (the income of the nation's towns less their upkeep, less the
  need buildings, farms and luxury works placed but not staffed, less what this planner run took on)
  stays at 0 or more, never an upkeep beyond the income, and while the treasury above the training
  floor pays what that surplus falls short of the training flow for BUDGET_ROUNDS (200) rounds
  (60,000 ticks). With the surplus at or above the flow, the treasury only has to stand at the floor.
- **The training floor** (`trainingFloor`): FLOOR_ORDERS (5) orders of the dearest fighter the nation
  can train now (hunter or soldier: researched, not disabled, its training building completed in one
  of its towns), at least FLOOR_MIN (1,000) gold. Sized from what the military spends (a probe, section
  4): with h+f+hauling its orders cost about 560..1,130 gold per 3,000 ticks from 30,000 ticks on,
  1,900..3,200 in the busiest tenth of those spans (with every switch off 1,000..1,700 and 1,900..3,900);
  the dearest fighters cost 380..600, so the floor is 1,900..3,000 once the soldiers are researched,
  about one busy span of orders. The minimum: the original's research slider keeps no reserve from 600
  gold on, so while research runs the money stays at a few hundred; a floor above that keeps the
  treasury rule shut during research (round 1's failure: the upkeep eating research's surplus), and
  1,000 gold are ten archers or 25 hunters, the fighters before the barracks' soldiers.
- **The training flow**: the floor once every FLOOR_ROUNDS (10) rounds, 3,000 ticks: 190..300 gold a
  round, the busiest tenth of the military's spending, against a mean of about 100.
- While research runs the money stays below the floor (above), so the treasury rule opens only once
  research is complete; the research phase is unchanged.

*2. The motivation slider* (`motivationWanted`, `motivationPlan`; the economy job every 150 ticks,
after the original's `sliders`; the gate `humanMotivation`):

- **Which towns.** A town wants the smallest percent whose bonus lifts the happiness it has **without**
  the bonus (the formula with no motivation spending, `economy.md` 5.5; deciding from the stored
  happiness would switch the slider off as soon as it works) to 80, where every birth succeeds; only
  when that takes at most MOT_CAP (20) percent, and only while a birth can happen (a completed
  residence of the town with a free place beyond its homeless; a full town gains nothing). The search
  goes through both truncations (M = trunc(percent x income / 100), bonus = trunc(M x 100 / income)),
  which often take one point more than the gap.
- **What the nation pays.** The towns that want one, the cheapest M first (ties by town id), while
  their sum stays within the treasury above the training floor divided by MOT_ROUNDS (10): the money
  then lasts that many rounds of it above the floor. The settlement tests every town's M against the
  same money (4.3), so the plan tests the nation's sum; it is set only while the treasury above the floor
  pays it (the settlement comes up to 150 ticks after the decision, so the money can have moved), and it
  does not rely on the bonus that an unpaid slider still gives.
- **Research.** The research slider is lowered by the town's percent, so that motivation and research
  together spend what the original's rule gives research alone (the settlement pays the motivation
  first, 4.3).
- **When.** While research runs the money stays below the floor, so the slider is used once research is
  complete, out of the gold the nations piled up: last of the step-2 items, as the maintainer asked.

*3. The wood deliveries of round 3* (`toWorks`: a woodcutter carrying wood is ordered to a luxury works
that asks for it, without a guard for the wood reserve; round 3 saw one wood flag): checked with a probe
of twelve worlds against a copy without the wood deliveries (section 4): 1.3..4.8 % of the wood goes
straight to the works, the store is at 0 wood in about 1 % of the samples of the towns with a works
either way, and no town stood at 0 wood for 5,000 ticks in either. No guard was added.

**Step 2, round 6: the look across the water (December 2026, our build).** The follow-up of round 4
found that under the vision switch the computer player almost never attacks across the water: a main
attack needs a look at the target's town hall in the last DEF_FRESH (6,000) ticks (round 4, part 1), and
the explorers look only on their own island. The maintainer's decision 1 of that follow-up: a look by
ship, a look a human player could make, counted because the ship really saw the town hall (through the
knowledge's own update, `Sight.update`: the town hall's cell in a disc of one of the nation's sight
sources), with no launch on old or remembered defence and no change to the defence estimate (a later
round; it moves the same launch decision).

*What the docs give (no reverse engineering was needed):* the ships' sight radii (`odb.md`: fishing
boat 8, light warship 8 / 10 / 8 for the three races, heavy warship 12 / 12 / 10, transport 12; a ship's
disc is its unit disc of `fog-of-war.md` 2, units inside a ship see nothing), the ships' grid (open sea
without objects, `addon.md` 2.3), the naval planner's requests, which carry the computer player's units
across the water (`addon.md` 8.4, inventory row 25), the Enhanced warship patrol (2.11) and round 4's
explorers.

*How far a ship sees, measured first.* Of the 220 towns of the island free plays of 27 different worlds
(seeds 1..30, of which 1, 5 and 8 re-roll to the worlds of 29, 7 and 11, section 4; every town that existed
at a 5,000-tick sample, every switch off), the town hall's cell lies within 8 cells of a cell a ship may use
for 20 %, within 10 for 32 %, within 12 (a transport's sight) for 44 %, within 15 for 59 %. So a look from
the sea reaches at most about two towns in five; most town halls stand inland. A probe of the build with
the ship's look alone (six seeds, vision, every 150 ticks) found the stale targets across the water inland
(no ship cell within 12 of any of them) in 74 % of the samples that had one.

*1. The look by ship* (`shipLook`, `lookTrip`, `lookPoint` in `ai-plus/military.ts`; vision switch,
add-on worlds; every think of the nation, while none of its ships is on a look trip):

- **Which town.** Of the attack targets in their order (`rankTargets`), the first that was not looked at
  in the last DEF_FRESH ticks and stands on an island without a town of the nation, and whose town hall a
  free ship of the nation can see from the sea (the launch takes any target with a fresh look, so not only
  the town the rally faces).
- **Which ship.** A warship of the economy gang on its patrol (2.11) first, the one nearest its look
  point; else a transport the naval planner holds idle (state 1, no passengers, no job). The planner takes
  such a transport back at once when it needs it (its request service and a new request give it the
  sail-to-coast job, which ends the trip), so an army never waits for a look; a transport working for the
  planner is never taken.
- **Where.** The look point (`lookPoint`): of the cells a ship may use in the ship's own sea within its
  sight of the town hall (dx² + dy² < r², the knowledge's disc), the one outside the range + 4 of every
  outpost the nation has seen, then one with a cell's margin inside the disc (the walk may end next to its
  goal), then the nearest to the ship.
- **The trip** (the ship's explore job 0x28 with the target and the start tick in its data; for a
  transport the job is given for the trip): the ship sails to the look point; there it waits for the
  knowledge's next update (every 50 ticks); the trip is over once the knowledge has a look at the town
  hall since the trip started, or the town is gone or no longer hostile, or after LOOK_TRIP_MAX (6,000)
  ticks. Then a warship patrols again and a transport sails back to the coast of its town (the first ship
  cell of a spiral around its town hall) and its job ends.
- **The look is the knowledge's**: nothing in the computer player writes a look; the defence seen is what
  the ship's disc covers then, as for any look (round 4).

*2. The explorer want* (`scoutLook`): a look keeps an explorer wanted only when an explorer can make it:
the town the rally faces stands on the landmass (add-on worlds: the island) of one of the nation's towns,
or it is the carried explorer's look below. On maps without water between the towns every target is on
such a landmass, so nothing changes there.

*3. The carried explorer* (`ferryScout`, `ferryLook`; the gate `SCOUT_FERRY`; measured on its own,
section 4): for a town the rally faces on an island without a town of the nation, whose town hall none of
the nation's transports (the largest sight of the ships) can see from the sea, while the nation has a
transport: one scout of the nation at a time, the explorer nearest the town first, else a free scout, asks
the naval planner for a ship from his cell to the town hall (a transport request of one unit, the computer
player's way to carry units, inventory row 25) and waits; put ashore on the town's island he gets the
explore job, whose next leg is the look (`scoutGoal`: the town the rally faces now stands on his island),
and he stays there as an explorer. A scout still waiting for a ship to an island the look no longer needs
goes back to exploring; none is sent while a scout of the nation stands on that island or is on his way.
The explorer want counts the scout on his way (waiting, boarding, aboard, leaving the ship).

*State.* None of its own: the look trip is in the ship's explore job (the target and the start tick in two
more data slots, saved and hashed with the job like any job's data), the carried explorer is a scout with a
transport request; everything else is read from the world and the knowledge each think. No new snapshot
version.

*Not built:* exploring other coasts by ship for a nation that knows no reachable foreign town: in the new
baselines (section 4) first contact on the island maps comes about as early with the switch as without it,
and one to five nations of 90 never know a town they can reach, with and without the switch alike, so it was
not the bottleneck.

*Smaller leaks* (as round 4 listed its own): the look point and the carried explorer's test read the
ships' grid and the seas (`shipBlocked`, `Naval.seaComp`) around a known town hall whose coast the nation
may never have explored; a player sees the coast on the map only once explored. The look trip's way is the
engine's ship path over the whole sea, as for any ship order.

*Neutrality.* Everything above acts only under the vision switch in add-on worlds (the explorer want also
under the switch on other maps, where it reads as before), and draws rand() only for the carried
explorer's explore job. On a map with ships whose towns all stand on one landmass (Binnenmeer with ships,
whose towns stand on the mainland) nothing acts either, but only as long as no town stands on another
island: the island test is the world's, not the map type's, so a town founded across the water there gets
the look as on the island maps. Checked by hash, section 4 "Human rules, step 2, round 6: measured".

*The island armies that end by a time limit, without the switch (diagnosis, our build without any
change).* The follow-up of round 4 left open whether the 2.7 armies per nation on the island maps that end
neither with a town taken nor in a retreat, but by the army's 9,000-tick time limits, are the computer
armies "stuck at the coast" of the play-testers' reports. A read-only probe of every army (it plays the
benchmark's island worlds, every switch off and h+f+hauling, 30 seeds; the world hash at the end equal to
the benchmark's in 60 of 60 runs) classified the members at the last 50-tick sample before the army's end:
they are. Of the 366 armies across the water with every switch off, 101 ended by a time limit (99 the
attack limit, 2 the march limit), and at their last sample 86 % of their living fighters stood on their
home island with an attack order on a building across the water (85 % had been sent to a ship before and
not taken in); 9 % still waited for a ship, 3 % fought at the target, 1 % were aboard. Such an army had
at most 3.0 members on the target's island at once (34 of the 99 never one), of 31.8 at the launch; over
all 366 armies across the water at most 3.1 at once (116 never one) of 26.3. With h+f+hauling the same
picture (114 attack limits, 77 % at home with an attack order). The retreats (100) and the other ends look
alike at their end (69 % of the retreating armies' fighters at home with an attack order). Two causes, one
after the other:

- **The naval planner drops all but one ship-load.** A ship of the request service sends every waiting unit
  of the request to its door, five or six get in, and the others are dropped from the request for good (the
  original's quirk, `addon.md` 8.4, "The ship counter c"); the Enhanced army never asks again for them. So
  one ship-load crosses per request and island group.
- **The attack phase orders the rest across the water.** The army leaves its march for the attack phase 600
  ticks after reaching its staging point once none of its members has the wait job any more (a median
  1,200 ticks after the launch for these armies), and the assault (`assignTargets`) then gives every member
  outside a ship and not waiting an attack order on the target's buildings, on the target's island: in
  add-on worlds without the landmass filter of 2.9. A unit with an attack order on a target it cannot reach
  walks to its own coast and stands there until the attack limit ends the army: the "stuck at the coast".

*The fix* (the live Enhanced game, 2.11 "Armies across the water"; committed on its own after this round):
in the Enhanced Edition the boarding step sends only as many waiting units as the ship has free places, and an
entry that cannot board (dead, aboard, inside) leaves the list without using a place, so the rest stay on
the open request with their wait job for the next ship or the next trip (the request service sends the next
idle ship at once); members of an army standing idle on another island than its staging point (a ship
left without them) ask for a ship again, as at the launch; and in add-on worlds the army's attack orders
and its priests' healing go only to the members on the target's island. Classic keeps the original's
planner. Measured in section 4: no army stands at the coast any more, and the island wars get bloodier
(more towns taken, more nations dead, more fighters left across the water after an army ends); a variant
that also ships the field army's idle units home across the water was measured and is not proposed (it
loses the transports that fetch them).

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
the time each pair of nations was at peace). Found while checking the tool (December 2026): the
room check above calls the Enhanced site finder, which draws two rand() per call (its padding,
2.6), so every 3,000 ticks the benchmark drew two numbers per computer town from the world's
generator, and its worlds were variants of the plain games. Every table up to 2.13 "Step 2, round
4" (and its follow-up) was measured that way; every row was perturbed alike, so their comparisons
hold. Since round 5 the check keeps the generator's state around the call: the benchmark's worlds
are the plain games (the same world hash at every report as a world played without the tool,
checked at 10,000..30,000 and at 120,000 ticks), and round 5 re-measured every baseline with it
("Human rules, step 2, round 5: measured"). Round 5 also added the money columns (2.13 round 5).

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
entry of the open set; our open set is sorted by type id (our build's reading, settled below as a
Classic fidelity bug and fixed since, "The urgent-need fix" at the end of this section), so that is
the news stand whenever it is open. Taverns come only where nothing of a lower id is open (in
towns of 15..24, or once news, police and culture are closed), temples almost never (1 iron,
queued only with the iron in stock, ADT 1.5), cultural buildings rarely. So the tavern need, open
from 15 people, stays open in 90..99 % of the towns of every size, the temple's in all towns from
35, the culture's in 95 % from 45.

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
   town of 100), instead of one chance in 30 for the lowest type id (our build's reading): above
   all taverns (1.1..4.2 built per nation against 8.6..13.1 needed), temples (0.0..0.4 against
   5.1..7.7; keep its iron) and cultural buildings (0.6..1.4 against 4.5..6.8); news stands and
   police stations are nearly covered today; staffing works. With food at 100 %, closing them lifts
   h from 75..76 to 82..83.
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
trade in practice (peace was too rare in these runs to see foreign luxuries arrive). *The most
urgent need:* settled (December 2026, `economy.md` 5.3/5.4, ADT 1.4): the original's most urgent
need is the need-list entry with the lowest current threshold, if the population is above it
(luxuries never); the police row then overwrites an urgent police station, so a computer town stops
at 2 taverns, 2 news stands, 1 police station, 1 temple, 1 cultural building. Our build read the
open set (lowest type id) and let the urgent need raise the police target; the figures above
describe our build. The Classic fix is ADT 1.4 (a) and (b), made in December 2026 for both
editions ("The urgent-need fix" at the end of this section).

**Human rules, step 2, round 1: measured (December 2026, 2.13 "Step 2, round 1").** The computer
player of 2.13 step 2 round 1 against today's (the tree before it): `tools/ai-bench.ts --edition
enhanced --rules ... --json --every 10000`, Normal, ten seeds (473942186 and 1..9), 120,000 ticks,
free-play menu defaults; means per computer nation (20 with an idle human, 30 with three computer
players), as in step 1. The rows: **off** = every switch off (today's computer player as the
maintainer plays against it; the new routines are not called), **today** = today's computer player
with the switches (the step-1 rows, re-measured with the new columns), **food** / **needs** /
**both** = the new computer player with only the food part, only the need-building part
(`humanFood` / `humanNeedBuildings` switched off in a scratch copy) or both (the build); "h" =
`--rules happiness`, "h+f" = `--rules happiness,food`. Columns as in step 1, and: open needs = the
share of the 50-tick town samples from 20,000 ticks on with that need open (tavern / news / police
/ temple / culture / own luxury); food short = the share of all 50-tick town samples below one
round's food; first army / raid = the median tick of the nations' first (the earliest of all
nations, and how many never launched one). Halves: the people on the seeds 473942186, 1..4 and on
5..9; a difference smaller than their gap is noise.

*Off is unchanged.* The build's 40 switches-off runs (four modes, ten seeds) print the same JSON
lines, world hashes every 10,000 ticks included, as the tree before step 2 (the "off" rows below,
the same as step 1's). Plain worlds without the benchmark (no observer): the world hashes at
10,000, 20,000 and 30,000 ticks of free-play worlds (Classic and Enhanced, an idle human and three
computer players, seeds 473942186, 1, 2, the Enhanced three-computer worlds also with `--peace
120000`), with no switch, with the food switch, with the imports switch and with both (none of them
is the happiness switch), and Classic worlds given all four, are identical to the tree before. The
off paths call none of the new routines, so they draw no rand() and change no state.

*Idle human:*

| run | people (halves) | area | fighters | towns | buildings | dead / stalled nations | h (hf) | towns below 80 / 50 | open needs, % of town samples from 20,000 (tav / news / pol / tem / cul / own lux) | food short | births failed of tried | decay (hp) | criminals born / alive | gold | first army / first raid (median tick) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| off | 482 (472 / 492) | 17,488 | 156 | 4.7 | 276 | 0 / 1 of 20 | 100 (48) | 0.0 / 0.0 (hf 4.3 / 3.6) | 88 / 38 / 31 / 77 / 65 / 64 | 72 % | 0 of 969 | 0 | 27 / 0.8 | 273,298 | 39,050 / 38,900 (earliest 17,900 / 17,600; never 5 / 4) |
| today, h | 427 (421 / 432) | 16,270 | 139 | 4.5 | 255 | 1 / 4 of 20 | 51 (51) | 4.2 / 3.0 | 79 / 43 / 25 / 64 / 50 / 53 | 63 % | 3,024 of 3,852 | 43,704 | 84 / 5.4 | 148,255 | 41,600 / 43,400 (earliest 29,300 / 19,850; never 7 / 7) |
| today, h+f | 383 (398 / 368) | 14,351 | 131 | 4.0 | 226 | 3 / 2 of 20 | 44 (44) | 3.9 / 3.3 | 81 / 40 / 24 / 62 / 51 / 55 | 80 % | 2,888 of 3,618 | 43,127 | 76 / 6.3 | 158,720 | 35,600 / 37,100 (earliest 18,200 / 26,600; never 8 / 8) |
| food, h | 435 (441 / 428) | 15,875 | 123 | 4.6 | 261 | 0 / 0 of 20 | 67 (67) | 4.3 / 0.6 | 83 / 48 / 27 / 66 / 51 / 64 | 26 % | 1,705 of 2,520 | 8,751 | 83 / 6.2 | 148,672 | 36,200 / 36,500 (earliest 30,500 / 30,200; never 7 / 6) |
| food, h+f | 431 (450 / 412) | 15,369 | 120 | 5.0 | 259 | 0 / 2 of 20 | 63 (63) | 4.8 / 1.1 | 83 / 52 / 27 / 61 / 48 / 62 | 37 % | 1,928 of 2,717 | 10,174 | 85 / 3.8 | 173,805 | 40,250 / 38,300 (earliest 30,050 / 22,700; never 6 / 7) |
| needs, h | 419 (390 / 449) | 16,427 | 135 | 4.5 | 267 | 1 / 2 of 20 | 53 (53) | 3.9 / 3.1 | 33 / 22 / 10 / 46 / 37 / 54 | 65 % | 2,703 of 3,506 | 43,956 | 83 / 2.9 | 60,024 | 40,550 / 38,900 (earliest 23,450 / 20,900; never 5 / 4) |
| needs, h+f | 414 (412 / 416) | 16,416 | 127 | 4.7 | 265 | 0 / 2 of 20 | 48 (48) | 4.3 / 3.3 | 36 / 23 / 13 / 44 / 40 / 53 | 83 % | 3,011 of 3,775 | 49,389 | 82 / 5.1 | 66,438 | 41,900 / 41,450 (earliest 20,750 / 19,850; never 4 / 3) |
| **both, h** | 408 (423 / 393) | 14,815 | 111 | 4.5 | 255 | 1 / 2 of 20 | 65 (66) | 4.0 / 1.0 | 42 / 34 / 17 / 47 / 39 / 65 | 34 % | 1,658 of 2,444 | 14,162 | 77 / 4.0 | 67,856 | 40,700 / 39,650 (earliest 31,550 / 22,400; never 7 / 6) |
| **both, h+f** | 392 (412 / 373) | 13,146 | 107 | 4.1 | 238 | 2 / 1 of 20 | 68 (68) | 3.9 / 0.4 | 43 / 32 / 16 / 41 / 36 / 65 | 41 % | 1,599 of 2,286 | 11,512 | 72 / 5.1 | 76,098 | 41,000 / 43,250 (earliest 27,500 / 23,000; never 7 / 7) |

*Idle human, peace:*

| run | people (halves) | area | fighters | towns | buildings | dead / stalled nations | h (hf) | towns below 80 / 50 | open needs, % of town samples from 20,000 (tav / news / pol / tem / cul / own lux) | food short | births failed of tried | decay (hp) | criminals born / alive | gold | first army / first raid (median tick) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| off | 508 (515 / 500) | 18,441 | 199 | 5.5 | 286 | 0 / 0 of 20 | 100 (50) | 0.0 / 0.0 (hf 4.9 / 4.0) | 88 / 37 / 31 / 75 / 63 / 58 | 70 % | 0 of 493 | 0 | 12 / 0.1 | 328,759 | - / - (earliest - / -; never 20 / 20) |
| today, h | 497 (485 / 509) | 18,005 | 183 | 5.5 | 280 | 0 / 0 of 20 | 50 (50) | 5.0 / 3.8 | 84 / 49 / 24 / 63 / 52 / 51 | 61 % | 1,686 of 2,211 | 47,061 | 54 / 3.8 | 231,968 | - / - (earliest - / -; never 20 / 20) |
| today, h+f | 489 (493 / 485) | 16,885 | 185 | 5.3 | 274 | 0 / 0 of 20 | 45 (45) | 5.1 / 4.3 | 81 / 44 / 24 / 67 / 52 / 53 | 82 % | 1,989 of 2,514 | 53,051 | 55 / 4.5 | 242,535 | - / - (earliest - / -; never 20 / 20) |
| food, h | 448 (435 / 461) | 16,717 | 154 | 5.5 | 272 | 0 / 0 of 20 | 68 (68) | 5.0 / 0.5 | 80 / 48 / 24 / 65 / 51 / 63 | 27 % | 944 of 1,409 | 9,783 | 48 / 2.3 | 205,315 | - / - (earliest - / -; never 20 / 20) |
| food, h+f | 449 (464 / 434) | 16,303 | 155 | 5.2 | 265 | 0 / 0 of 20 | 67 (67) | 5.2 / 0.6 | 85 / 51 / 26 / 62 / 46 / 63 | 37 % | 1,136 of 1,619 | 10,898 | 52 / 3.9 | 196,392 | - / - (earliest - / -; never 20 / 20) |
| needs, h | 463 (474 / 452) | 16,836 | 158 | 5.4 | 280 | 0 / 3 of 20 | 54 (53) | 4.7 / 3.2 | 34 / 31 / 13 / 44 / 42 / 56 | 63 % | 1,370 of 1,856 | 45,793 | 49 / 2.8 | 122,916 | - / - (earliest - / -; never 20 / 20) |
| needs, h+f | 447 (459 / 435) | 16,587 | 157 | 5.3 | 276 | 0 / 0 of 20 | 49 (49) | 5.1 / 3.4 | 41 / 29 / 17 / 45 / 35 / 54 | 82 % | 1,834 of 2,344 | 50,540 | 52 / 6.2 | 85,941 | - / - (earliest - / -; never 20 / 20) |
| **both, h** | 447 (479 / 414) | 15,346 | 143 | 5.2 | 268 | 0 / 1 of 20 | 66 (67) | 4.5 / 0.9 | 41 / 34 / 19 / 42 / 35 / 70 | 35 % | 1,059 of 1,528 | 17,934 | 48 / 3.1 | 95,681 | - / - (earliest - / -; never 20 / 20) |
| **both, h+f** | 406 (414 / 399) | 14,761 | 133 | 4.8 | 256 | 0 / 0 of 20 | 66 (67) | 4.2 / 0.8 | 42 / 30 / 12 / 35 / 29 / 62 | 41 % | 1,061 of 1,522 | 11,545 | 49 / 5.7 | 92,859 | - / - (earliest - / -; never 20 / 20) |

*Three computer players:*

| run | people (halves) | area | fighters | towns | buildings | dead / stalled nations | h (hf) | towns below 80 / 50 | open needs, % of town samples from 20,000 (tav / news / pol / tem / cul / own lux) | food short | births failed of tried | decay (hp) | criminals born / alive | gold | first army / first raid (median tick) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| off | 419 (413 / 425) | 14,497 | 133 | 4.0 | 240 | 3 / 3 of 30 | 100 (48) | 0.0 / 0.0 (hf 3.5 / 3.1) | 85 / 42 / 37 / 75 / 66 / 66 | 73 % | 0 of 920 | 0 | 25 / 0.4 | 263,796 | 31,700 / 22,850 (earliest 17,000 / 14,150; never 6 / 6) |
| today, h | 345 (332 / 358) | 13,424 | 119 | 3.6 | 212 | 4 / 1 of 30 | 50 (50) | 3.2 / 2.5 | 78 / 39 / 23 / 66 / 53 / 56 | 65 % | 2,558 of 3,261 | 41,371 | 71 / 3.0 | 168,770 | 35,150 / 33,500 (earliest 21,950 / 18,200; never 10 / 10) |
| today, h+f | 334 (334 / 334) | 11,936 | 106 | 3.8 | 205 | 2 / 3 of 30 | 46 (47) | 3.7 / 3.0 | 77 / 38 / 22 / 62 / 48 / 54 | 82 % | 3,027 of 3,737 | 40,961 | 74 / 3.8 | 145,767 | 37,400 / 34,850 (earliest 20,600 / 17,750; never 7 / 7) |
| food, h | 360 (367 / 352) | 12,518 | 107 | 3.9 | 225 | 1 / 1 of 30 | 71 (71) | 3.4 / 0.3 | 81 / 47 / 29 / 64 / 50 / 62 | 29 % | 1,562 of 2,297 | 8,017 | 76 / 3.1 | 165,427 | 38,000 / 34,550 (earliest 27,500 / 20,900; never 9 / 8) |
| food, h+f | 333 (329 / 337) | 12,323 | 99 | 3.7 | 207 | 2 / 1 of 30 | 63 (64) | 3.6 / 0.8 | 81 / 45 / 25 / 62 / 47 / 61 | 40 % | 1,636 of 2,350 | 8,395 | 77 / 3.7 | 163,349 | 39,800 / 40,250 (earliest 19,700 / 18,350; never 8 / 9) |
| needs, h | 343 (346 / 341) | 12,536 | 112 | 3.6 | 218 | 5 / 0 of 30 | 51 (50) | 3.1 / 2.4 | 33 / 24 / 15 / 44 / 31 / 57 | 67 % | 2,338 of 3,018 | 37,879 | 72 / 5.2 | 76,682 | 32,900 / 28,100 (earliest 21,350 / 19,550; never 8 / 7) |
| needs, h+f | 311 (310 / 312) | 11,611 | 99 | 3.4 | 199 | 2 / 2 of 30 | 48 (48) | 3.4 / 2.5 | 41 / 24 / 14 / 42 / 34 / 56 | 85 % | 2,823 of 3,538 | 41,379 | 78 / 3.6 | 75,849 | 31,250 / 24,800 (earliest 20,600 / 19,550; never 8 / 6) |
| **both, h** | 323 (305 / 340) | 11,502 | 85 | 3.7 | 207 | 3 / 0 of 30 | 68 (68) | 3.1 / 0.9 | 42 / 32 / 18 / 44 / 34 / 67 | 36 % | 1,507 of 2,192 | 11,040 | 69 / 5.2 | 70,981 | 43,250 / 43,100 (earliest 29,750 / 21,650; never 9 / 10) |
| **both, h+f** | 310 (301 / 319) | 10,932 | 80 | 3.6 | 203 | 5 / 1 of 30 | 65 (65) | 3.3 / 0.9 | 44 / 28 / 16 / 42 / 36 / 62 | 48 % | 1,631 of 2,284 | 11,787 | 70 / 6.2 | 64,897 | 34,850 / 33,200 (earliest 26,000 / 20,600; never 7 / 6) |

*Three computer players, peace:*

| run | people (halves) | area | fighters | towns | buildings | dead / stalled nations | h (hf) | towns below 80 / 50 | open needs, % of town samples from 20,000 (tav / news / pol / tem / cul / own lux) | food short | births failed of tried | decay (hp) | criminals born / alive | gold | first army / first raid (median tick) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| off | 455 (450 / 461) | 14,619 | 178 | 4.5 | 257 | 0 / 0 of 30 | 100 (47) | 0.0 / 0.0 (hf 4.1 / 3.6) | 86 / 49 / 40 / 74 / 64 / 63 | 73 % | 0 of 444 | 1,349 | 11 / 0.4 | 322,025 | - / - (earliest - / -; never 30 / 30) |
| today, h | 411 (405 / 416) | 14,089 | 156 | 4.4 | 230 | 0 / 0 of 30 | 50 (49) | 4.1 / 2.8 | 80 / 46 / 28 / 64 / 52 / 53 | 65 % | 1,485 of 1,924 | 43,378 | 45 / 4.7 | 218,018 | - / - (earliest - / -; never 30 / 30) |
| today, h+f | 397 (392 / 403) | 13,606 | 154 | 4.3 | 224 | 0 / 0 of 30 | 44 (44) | 4.2 / 3.6 | 82 / 45 / 26 / 61 / 49 / 53 | 83 % | 1,880 of 2,348 | 45,514 | 49 / 5.8 | 217,882 | - / - (earliest - / -; never 30 / 30) |
| food, h | 399 (414 / 383) | 13,082 | 142 | 4.4 | 235 | 0 / 0 of 30 | 64 (65) | 3.9 / 1.1 | 83 / 53 / 32 / 67 / 49 / 67 | 34 % | 998 of 1,432 | 10,520 | 44 / 4.1 | 202,715 | - / - (earliest - / -; never 30 / 30) |
| food, h+f | 381 (362 / 401) | 12,844 | 137 | 4.3 | 224 | 0 / 0 of 30 | 60 (60) | 4.2 / 1.4 | 84 / 49 / 30 / 62 / 47 / 59 | 46 % | 1,128 of 1,570 | 11,061 | 47 / 5.7 | 204,860 | - / - (earliest - / -; never 30 / 30) |
| needs, h | 396 (411 / 382) | 13,895 | 141 | 4.6 | 246 | 0 / 0 of 30 | 52 (52) | 4.1 / 2.8 | 37 / 28 / 18 / 43 / 38 / 56 | 65 % | 1,437 of 1,887 | 43,229 | 45 / 6.3 | 102,902 | - / - (earliest - / -; never 30 / 30) |
| needs, h+f | 386 (394 / 378) | 13,423 | 132 | 4.5 | 233 | 0 / 0 of 30 | 48 (48) | 4.3 / 3.1 | 38 / 26 / 16 / 44 / 35 / 55 | 84 % | 1,623 of 2,073 | 46,593 | 46 / 4.2 | 107,015 | - / - (earliest - / -; never 30 / 30) |
| **both, h** | 388 (381 / 394) | 13,169 | 122 | 4.7 | 244 | 0 / 0 of 30 | 67 (67) | 4.1 / 1.0 | 43 / 32 / 18 / 44 / 33 / 66 | 37 % | 917 of 1,323 | 13,506 | 43 / 4.3 | 100,569 | - / - (earliest - / -; never 30 / 30) |
| **both, h+f** | 357 (374 / 340) | 12,933 | 110 | 4.4 | 228 | 0 / 0 of 30 | 62 (63) | 4.2 / 1.0 | 41 / 31 / 17 / 43 / 34 / 64 | 51 % | 1,080 of 1,494 | 13,409 | 43 / 4.9 | 101,243 | - / - (earliest - / -; never 30 / 30) |

*By town size* (the 50-tick town samples from 20,000 ticks on, all nations of the mode together;
per band: its share of the samples, mean h (hf for "off", where h is 100), the share below 80, the
share below one round's food, and the share with each need open: tavern / news / police / temple /
culture / own luxury / foreign luxuries, the last counted per luxury, so up to 200 % from 75
people):

| mode, run | under 45 | 45..74 | 75 and more |
|---|---|---|---|
| idle human, off | 32 %: hf 76, food short 31 %, open 65 / 42 / 8 / 29 / 0 / 43 / 0 | 16 %: hf 49, food short 90 %, open 96 / 57 / 25 / 100 / 96 / 71 / 100 | 52 %: hf 42, food short 100 %, open 99 / 29 / 46 / 100 / 95 / 74 / 200 |
| idle human, today, h | 45 %: h 72, <80 73 %, food short 33 %, open 70 / 48 / 8 / 21 / 0 / 38 / 0 | 19 %: h 50, <80 100 %, food short 85 %, open 69 / 53 / 24 / 99 / 95 / 63 / 100 | 36 %: h 42, <80 100 %, food short 100 %, open 95 / 30 / 47 / 100 / 91 / 69 / 200 |
| idle human, today, h+f | 47 %: h 61, <80 87 %, food short 69 %, open 70 / 43 / 5 / 19 / 0 / 34 / 0 | 16 %: h 46, <80 100 %, food short 91 %, open 76 / 54 / 24 / 100 / 97 / 73 / 100 | 37 %: h 41, <80 100 %, food short 100 %, open 96 / 29 / 47 / 100 / 95 / 73 / 200 |
| idle human, food, h | 46 %: h 75, <80 72 %, food short 22 %, open 73 / 52 / 7 / 26 / 0 / 48 / 0 | 19 %: h 63, <80 100 %, food short 36 %, open 80 / 56 / 22 / 100 / 95 / 81 / 100 | 36 %: h 65, <80 100 %, food short 30 %, open 97 / 40 / 57 / 100 / 92 / 75 / 200 |
| idle human, food, h+f | 50 %: h 68, <80 86 %, food short 40 %, open 76 / 53 / 6 / 21 / 0 / 44 / 0 | 19 %: h 63, <80 100 %, food short 40 %, open 78 / 53 / 20 / 98 / 92 / 82 / 100 | 31 %: h 63, <80 100 %, food short 37 %, open 98 / 49 / 64 / 100 / 96 / 76 / 200 |
| idle human, needs, h | 42 %: h 77, <80 59 %, food short 32 %, open 44 / 24 / 3 / 17 / 0 / 34 / 0 | 19 %: h 52, <80 100 %, food short 87 %, open 26 / 29 / 13 / 65 / 66 / 66 / 100 | 39 %: h 44, <80 100 %, food short 100 %, open 24 / 17 / 17 / 67 / 62 / 68 / 200 |
| idle human, needs, h+f | 42 %: h 64, <80 81 %, food short 72 %, open 44 / 22 / 4 / 17 / 0 / 33 / 0 | 17 %: h 48, <80 100 %, food short 93 %, open 31 / 36 / 15 / 63 / 73 / 63 / 100 | 40 %: h 42, <80 100 %, food short 100 %, open 30 / 18 / 23 / 65 / 69 / 70 / 200 |
| idle human, **both, h** | 46 %: h 75, <80 67 %, food short 26 %, open 51 / 33 / 10 / 25 / 0 / 45 / 0 | 20 %: h 65, <80 99 %, food short 40 %, open 32 / 39 / 16 / 71 / 61 / 83 / 100 | 34 %: h 62, <80 100 %, food short 49 %, open 35 / 32 / 27 / 63 / 78 / 81 / 200 |
| idle human, **both, h+f** | 46 %: h 71, <80 79 %, food short 42 %, open 50 / 30 / 8 / 18 / 0 / 44 / 0 | 19 %: h 64, <80 99 %, food short 41 %, open 35 / 32 / 16 / 55 / 59 / 88 / 100 | 35 %: h 63, <80 100 %, food short 46 %, open 40 / 34 / 26 / 63 / 69 / 79 / 200 |
| idle human, peace, off | 34 %: hf 77, food short 28 %, open 70 / 36 / 8 / 26 / 0 / 45 / 0 | 17 %: hf 50, food short 90 %, open 93 / 52 / 16 / 100 / 96 / 60 / 100 | 49 %: hf 42, food short 100 %, open 98 / 32 / 53 / 100 / 96 / 65 / 200 |
| idle human, peace, today, h | 46 %: h 73, <80 74 %, food short 28 %, open 77 / 54 / 4 / 21 / 0 / 40 / 0 | 18 %: h 50, <80 100 %, food short 88 %, open 73 / 59 / 14 / 100 / 98 / 52 / 100 | 36 %: h 42, <80 100 %, food short 100 %, open 98 / 39 / 54 / 100 / 96 / 65 / 200 |
| idle human, peace, today, h+f | 44 %: h 61, <80 86 %, food short 69 %, open 73 / 49 / 4 / 24 / 0 / 38 / 0 | 17 %: h 46, <80 100 %, food short 93 %, open 73 / 59 / 21 / 100 / 94 / 58 / 100 | 40 %: h 40, <80 100 %, food short 100 %, open 93 / 31 / 49 / 100 / 90 / 69 / 200 |
| idle human, peace, food, h | 47 %: h 76, <80 73 %, food short 21 %, open 70 / 52 / 2 / 26 / 0 / 48 / 0 | 20 %: h 64, <80 100 %, food short 35 %, open 75 / 52 / 17 / 100 / 96 / 81 / 100 | 33 %: h 63, <80 100 %, food short 37 %, open 98 / 41 / 59 / 100 / 97 / 73 / 200 |
| idle human, peace, food, h+f | 50 %: h 68, <80 88 %, food short 39 %, open 77 / 52 / 3 / 27 / 0 / 48 / 0 | 16 %: h 63, <80 100 %, food short 40 %, open 83 / 60 / 18 / 95 / 93 / 88 / 100 | 33 %: h 64, <80 100 %, food short 37 %, open 99 / 45 / 64 / 100 / 93 / 74 / 200 |
| idle human, peace, needs, h | 42 %: h 77, <80 59 %, food short 28 %, open 45 / 28 / 4 / 21 / 0 / 45 / 0 | 20 %: h 53, <80 100 %, food short 87 %, open 22 / 33 / 10 / 58 / 69 / 59 / 100 | 38 %: h 44, <80 100 %, food short 100 %, open 29 / 32 / 26 / 62 / 73 / 66 / 200 |
| idle human, peace, needs, h+f | 46 %: h 63, <80 81 %, food short 70 %, open 48 / 28 / 4 / 22 / 0 / 39 / 0 | 18 %: h 49, <80 100 %, food short 94 %, open 32 / 34 / 16 / 65 / 65 / 62 / 100 | 36 %: h 42, <80 100 %, food short 100 %, open 37 / 29 / 33 / 63 / 63 / 68 / 200 |
| idle human, peace, **both, h** | 46 %: h 77, <80 63 %, food short 23 %, open 47 / 32 / 7 / 27 / 0 / 53 / 0 | 23 %: h 64, <80 99 %, food short 44 %, open 33 / 37 / 20 / 49 / 60 / 86 / 100 | 31 %: h 61, <80 100 %, food short 52 %, open 39 / 36 / 35 / 59 / 69 / 84 / 200 |
| idle human, peace, **both, h+f** | 51 %: h 69, <80 77 %, food short 39 %, open 54 / 34 / 5 / 21 / 0 / 42 / 0 | 18 %: h 65, <80 99 %, food short 43 %, open 28 / 27 / 12 / 40 / 52 / 83 / 100 | 31 %: h 62, <80 100 %, food short 51 %, open 29 / 25 / 24 / 57 / 63 / 82 / 200 |
| three computer players, off | 31 %: hf 77, food short 34 %, open 60 / 40 / 13 / 21 / 0 / 39 / 0 | 15 %: hf 48, food short 92 %, open 93 / 68 / 22 / 100 / 98 / 73 / 100 | 54 %: hf 41, food short 100 %, open 98 / 35 / 55 / 100 / 96 / 80 / 200 |
| three computer players, today, h | 43 %: h 75, <80 63 %, food short 34 %, open 60 / 37 / 4 / 21 / 0 / 32 / 0 | 15 %: h 49, <80 100 %, food short 88 %, open 76 / 57 / 23 / 99 / 97 / 73 / 100 | 42 %: h 42, <80 100 %, food short 100 %, open 96 / 34 / 43 / 100 / 93 / 76 / 200 |
| three computer players, today, h+f | 47 %: h 60, <80 87 %, food short 73 %, open 66 / 40 / 5 / 19 / 0 / 32 / 0 | 15 %: h 45, <80 100 %, food short 94 %, open 73 / 54 / 21 / 100 / 94 / 79 / 100 | 38 %: h 40, <80 100 %, food short 100 %, open 92 / 28 / 43 / 100 / 90 / 73 / 200 |
| three computer players, food, h | 47 %: h 75, <80 66 %, food short 31 %, open 66 / 44 / 4 / 24 / 0 / 39 / 0 | 16 %: h 64, <80 100 %, food short 32 %, open 84 / 60 / 25 / 100 / 96 / 87 / 100 | 37 %: h 64, <80 100 %, food short 32 %, open 98 / 44 / 64 / 100 / 94 / 82 / 200 |
| three computer players, food, h+f | 48 %: h 67, <80 86 %, food short 52 %, open 67 / 42 / 6 / 21 / 0 / 36 / 0 | 15 %: h 63, <80 100 %, food short 36 %, open 87 / 59 / 21 / 100 / 92 / 91 / 100 | 36 %: h 64, <80 100 %, food short 30 %, open 96 / 42 / 54 / 100 / 92 / 83 / 200 |
| three computer players, needs, h | 42 %: h 75, <80 62 %, food short 38 %, open 41 / 29 / 6 / 17 / 0 / 33 / 0 | 16 %: h 52, <80 100 %, food short 87 %, open 32 / 30 / 18 / 71 / 64 / 76 / 100 | 42 %: h 44, <80 100 %, food short 100 %, open 26 / 17 / 23 / 62 / 50 / 75 / 200 |
| three computer players, needs, h+f | 44 %: h 61, <80 86 %, food short 79 %, open 48 / 23 / 5 / 17 / 0 / 31 / 0 | 16 %: h 48, <80 100 %, food short 93 %, open 35 / 31 / 15 / 67 / 62 / 73 / 100 | 40 %: h 42, <80 100 %, food short 100 %, open 36 / 22 / 23 / 60 / 61 / 76 / 200 |
| three computer players, **both, h** | 48 %: h 75, <80 64 %, food short 31 %, open 47 / 34 / 10 / 23 / 0 / 45 / 0 | 17 %: h 63, <80 98 %, food short 46 %, open 38 / 33 / 16 / 59 / 59 / 91 / 100 | 35 %: h 62, <80 100 %, food short 46 %, open 36 / 30 / 29 / 66 / 68 / 86 / 200 |
| three computer players, **both, h+f** | 46 %: h 67, <80 80 %, food short 54 %, open 54 / 28 / 5 / 19 / 0 / 38 / 0 | 21 %: h 63, <80 99 %, food short 48 %, open 32 / 32 / 16 / 56 / 58 / 87 / 100 | 33 %: h 62, <80 100 %, food short 47 %, open 37 / 26 / 30 / 66 / 72 / 81 / 200 |
| three computer players, peace, off | 33 %: hf 77, food short 35 %, open 62 / 42 / 9 / 22 / 0 / 41 / 0 | 14 %: hf 48, food short 92 %, open 89 / 77 / 29 / 100 / 96 / 78 / 100 | 53 %: hf 41, food short 100 %, open 99 / 46 / 61 / 100 / 96 / 72 / 200 |
| three computer players, peace, today, h | 43 %: h 73, <80 70 %, food short 35 %, open 68 / 45 / 6 / 17 / 0 / 36 / 0 | 16 %: h 50, <80 100 %, food short 88 %, open 75 / 59 / 22 / 100 / 90 / 65 / 100 | 41 %: h 42, <80 100 %, food short 100 %, open 94 / 42 / 53 / 100 / 92 / 67 / 200 |
| three computer players, peace, today, h+f | 48 %: h 57, <80 89 %, food short 75 %, open 72 / 47 / 7 / 19 / 0 / 36 / 0 | 15 %: h 45, <80 100 %, food short 93 %, open 76 / 58 / 16 / 100 / 91 / 65 / 100 | 38 %: h 40, <80 100 %, food short 100 %, open 96 / 36 / 54 / 100 / 95 / 71 / 200 |
| three computer players, peace, food, h | 47 %: h 71, <80 74 %, food short 32 %, open 74 / 56 / 10 / 29 / 0 / 50 / 0 | 17 %: h 62, <80 100 %, food short 44 %, open 83 / 54 / 16 / 99 / 91 / 88 / 100 | 36 %: h 63, <80 100 %, food short 39 %, open 95 / 48 / 67 / 100 / 92 / 78 / 200 |
| three computer players, peace, food, h+f | 48 %: h 63, <80 91 %, food short 57 %, open 72 / 48 / 2 / 21 / 0 / 37 / 0 | 16 %: h 62, <80 100 %, food short 41 %, open 86 / 59 / 21 / 100 / 89 / 87 / 100 | 36 %: h 63, <80 100 %, food short 39 %, open 100 / 46 / 72 / 100 / 92 / 75 / 200 |
| three computer players, peace, needs, h | 45 %: h 74, <80 63 %, food short 36 %, open 47 / 29 / 10 / 21 / 0 / 37 / 0 | 17 %: h 51, <80 100 %, food short 89 %, open 31 / 33 / 12 / 58 / 81 / 71 / 100 | 38 %: h 43, <80 100 %, food short 100 %, open 26 / 26 / 30 / 64 / 64 / 71 / 200 |
| three computer players, peace, needs, h+f | 45 %: h 60, <80 86 %, food short 75 %, open 44 / 27 / 5 / 20 / 0 / 36 / 0 | 17 %: h 47, <80 100 %, food short 94 %, open 34 / 34 / 13 / 60 / 62 / 70 / 100 | 38 %: h 42, <80 100 %, food short 100 %, open 32 / 21 / 30 / 66 / 65 / 70 / 200 |
| three computer players, peace, **both, h** | 45 %: h 74, <80 66 %, food short 31 %, open 50 / 30 / 6 / 26 / 0 / 48 / 0 | 21 %: h 65, <80 98 %, food short 43 %, open 32 / 34 / 13 / 53 / 59 / 82 / 100 | 34 %: h 62, <80 100 %, food short 49 %, open 40 / 33 / 39 / 61 / 62 / 80 / 200 |
| three computer players, peace, **both, h+f** | 50 %: h 66, <80 84 %, food short 54 %, open 48 / 30 / 8 / 28 / 0 / 47 / 0 | 19 %: h 62, <80 98 %, food short 51 %, open 29 / 32 / 10 / 48 / 64 / 85 / 100 | 32 %: h 61, <80 100 %, food short 54 %, open 38 / 32 / 33 / 63 / 71 / 79 / 200 |

*Need buildings* per nation at the end, completed / staffed / needed to close every building need
of its towns at their populations (`economy.md` 5.3):

| mode, run | tavern | news | police | temple | culture |
|---|---|---|---|---|---|
| idle human, off | 2.1 / 2.0 / 11.6 | 8.8 / 8.8 / 10.1 | 7.8 / 7.4 / 8.9 | 0.0 / 0.0 / 7.2 | 1.4 / 1.3 / 6.8 |
| idle human, today, h+f | 3.4 / 3.4 / 9.3 | 6.7 / 6.7 / 8.1 | 5.8 / 5.7 / 6.8 | 0.1 / 0.1 / 5.5 | 1.1 / 1.1 / 5.0 |
| idle human, needs, h+f | 11.1 / 11.0 / 10.6 | 8.1 / 8.1 / 8.5 | 7.3 / 6.8 / 7.5 | 4.3 / 4.2 / 6.3 | 3.1 / 3.0 / 5.4 |
| idle human, **both, h+f** | 9.8 / 9.7 / 9.8 | 7.3 / 7.0 / 8.0 | 6.4 / 6.2 / 6.8 | 4.0 / 4.0 / 5.9 | 3.0 / 3.0 / 5.1 |
| idle human, peace, off | 2.5 / 2.5 / 13.1 | 8.8 / 8.8 / 10.6 | 7.8 / 7.8 / 9.7 | 0.1 / 0.0 / 7.7 | 0.8 / 0.8 / 6.7 |
| idle human, peace, today, h+f | 4.3 / 4.3 / 12.4 | 7.8 / 7.8 / 10.2 | 7.3 / 7.3 / 9.3 | 0.3 / 0.1 / 7.3 | 1.4 / 1.4 / 6.3 |
| idle human, peace, needs, h+f | 10.9 / 10.9 / 11.8 | 8.1 / 8.0 / 9.6 | 7.3 / 7.2 / 8.6 | 3.7 / 3.7 / 6.7 | 3.0 / 3.0 / 5.5 |
| idle human, peace, **both, h+f** | 10.8 / 10.6 / 10.8 | 7.5 / 7.4 / 8.6 | 6.8 / 6.8 / 7.4 | 4.3 / 4.3 / 6.2 | 3.0 / 2.9 / 5.1 |
| three computer players, off | 1.1 / 1.1 / 9.6 | 6.8 / 6.8 / 8.5 | 5.9 / 5.6 / 7.7 | 0.0 / 0.0 / 6.0 | 0.7 / 0.7 / 5.8 |
| three computer players, today, h+f | 3.1 / 3.0 / 8.5 | 6.1 / 6.1 / 6.9 | 5.3 / 4.8 / 6.0 | 0.3 / 0.2 / 4.9 | 1.2 / 1.2 / 4.3 |
| three computer players, needs, h+f | 8.0 / 7.9 / 7.5 | 6.0 / 6.0 / 6.3 | 5.6 / 5.1 / 5.4 | 3.7 / 3.7 / 4.4 | 2.9 / 2.8 / 4.0 |
| three computer players, **both, h+f** | 7.9 / 7.8 / 8.2 | 5.7 / 5.6 / 6.3 | 5.3 / 4.8 / 5.6 | 3.1 / 3.1 / 4.6 | 2.3 / 2.2 / 4.0 |
| three computer players, peace, off | 1.4 / 1.4 / 10.9 | 6.9 / 6.9 / 9.5 | 6.1 / 6.1 / 8.7 | 0.0 / 0.0 / 6.7 | 0.6 / 0.6 / 5.9 |
| three computer players, peace, today, h+f | 2.6 / 2.6 / 9.8 | 6.0 / 6.0 / 8.2 | 5.5 / 5.4 / 7.3 | 0.2 / 0.0 / 5.6 | 0.8 / 0.8 / 4.9 |
| three computer players, peace, needs, h+f | 9.1 / 9.0 / 9.8 | 6.9 / 6.8 / 8.2 | 6.1 / 6.1 / 7.2 | 3.1 / 3.1 / 5.6 | 2.5 / 2.4 / 4.9 |
| three computer players, peace, **both, h+f** | 8.8 / 8.7 / 9.7 | 6.5 / 6.3 / 7.6 | 5.9 / 5.8 / 6.8 | 3.2 / 3.2 / 5.5 | 2.2 / 2.2 / 4.5 |

*Over time* (people, h and food% of the towns at 20,000 / 40,000 / 60,000 / 80,000 / 100,000 /
120,000 ticks):

| mode, run | people | h | food% |
|---|---|---|---|
| idle human, off | 78 / 210 / 330 / 440 / 468 / 482 | 100 / 100 / 100 / 100 / 100 / 100 | 84 / 51 / 37 / 28 / 28 / 22 |
| idle human, today, h+f | 52 / 128 / 216 / 293 / 364 / 383 | 70 / 58 / 52 / 48 / 49 / 44 | 66 / 42 / 29 / 20 / 24 / 13 |
| idle human, food, h+f | 57 / 125 / 213 / 310 / 391 / 431 | 73 / 68 / 64 / 61 / 62 / 63 | 89 / 70 / 65 / 57 / 67 / 67 |
| idle human, needs, h+f | 59 / 159 / 238 / 339 / 395 / 414 | 66 / 55 / 53 / 51 / 51 / 48 | 57 / 35 / 30 / 18 / 24 / 13 |
| idle human, **both, h+f** | 59 / 126 / 205 / 288 / 352 / 392 | 75 / 70 / 66 / 61 / 67 / 68 | 90 / 80 / 63 / 54 / 74 / 74 |
| idle human, peace, off | 79 / 206 / 368 / 495 / 508 / 508 | 100 / 100 / 100 / 100 / 100 / 100 | 79 / 60 / 42 / 33 / 30 / 24 |
| idle human, peace, today, h+f | 54 / 142 / 264 / 392 / 473 / 489 | 69 / 55 / 53 / 48 / 45 / 45 | 63 / 34 / 33 / 21 / 13 / 16 |
| idle human, peace, food, h+f | 58 / 130 / 247 / 356 / 431 / 449 | 73 / 68 / 66 / 62 / 65 / 67 | 89 / 75 / 72 / 66 / 75 / 80 |
| idle human, peace, needs, h+f | 59 / 153 / 261 / 367 / 428 / 447 | 66 / 54 / 54 / 52 / 50 / 49 | 56 / 32 / 29 / 25 / 17 / 17 |
| idle human, peace, **both, h+f** | 61 / 138 / 228 / 308 / 376 / 406 | 73 / 65 / 64 / 66 / 66 / 66 | 84 / 68 / 62 / 69 / 73 / 73 |
| three computer players, off | 78 / 196 / 307 / 381 / 408 / 419 | 100 / 100 / 100 / 100 / 100 / 100 | 82 / 45 / 33 / 30 / 26 / 19 |
| three computer players, today, h+f | 55 / 123 / 209 / 271 / 318 / 334 | 65 / 56 / 47 / 46 / 48 / 46 | 61 / 36 / 19 / 10 / 17 / 12 |
| three computer players, food, h+f | 57 / 132 / 213 / 276 / 310 / 333 | 73 / 65 / 63 / 64 / 66 / 63 | 80 / 72 / 68 / 64 / 69 / 63 |
| three computer players, needs, h+f | 59 / 137 / 216 / 279 / 308 / 311 | 65 / 55 / 51 / 52 / 48 / 48 | 54 / 34 / 24 / 19 / 9 / 7 |
| three computer players, **both, h+f** | 58 / 126 / 191 / 254 / 301 / 310 | 76 / 67 / 63 / 62 / 63 / 65 | 88 / 63 / 59 / 56 / 64 / 63 |
| three computer players, peace, off | 78 / 207 / 339 / 420 / 442 / 455 | 100 / 100 / 100 / 100 / 100 / 100 | 82 / 44 / 35 / 31 / 24 / 17 |
| three computer players, peace, today, h+f | 54 / 131 / 228 / 323 / 376 / 397 | 67 / 56 / 48 / 46 / 45 / 44 | 61 / 41 / 22 / 16 / 16 / 11 |
| three computer players, peace, food, h+f | 58 / 133 / 225 / 305 / 363 / 381 | 72 / 63 / 61 / 61 / 61 / 60 | 84 / 62 / 61 / 59 / 65 / 59 |
| three computer players, peace, needs, h+f | 58 / 147 / 245 / 322 / 368 / 386 | 66 / 55 / 52 / 50 / 49 / 48 | 58 / 35 / 20 / 18 / 16 / 13 |
| three computer players, peace, **both, h+f** | 59 / 137 / 221 / 292 / 330 / 357 | 75 / 64 / 61 / 61 / 62 / 62 | 90 / 65 / 56 / 53 / 62 / 60 |

*What round 1 reached* (both parts against today's computer player, `--rules happiness,food`; the
four modes in the order idle human / idle human with peace / three computer players / three
computer players with peace):

- **Happiness and what follows from it:** the mean h rises from 44 / 45 / 46 / 44 to 68 / 66 / 65 /
  62 (with the happiness rule alone from 50..51 to 65..68); towns below 50 fall from 3.3 / 4.3 /
  3.0 / 3.6 to 0.4 / 0.8 / 0.9 / 1.0 per nation; the town samples below one round's food from
  80..83 % to 41..51 %; decay from 41,000..53,000 to 11,500..13,400 hit points per nation; failed
  births from 79..81 % of the rolls to 70..72 %, and far fewer rolls (the houses fill).
- **Not reached: towns below 80** stay at 3.9 / 4.2 / 3.3 / 4.2 per nation (today 3.9 / 5.1 / 3.7 /
  4.2). From 45 people a town cannot reach 80 while a foreign luxury is open and its own luxury
  store empty (2.13; 99..100 % of those samples below 80, as today). Below 45 people (about half
  the samples) the share below 80 falls from 86..89 % to 77..84 %: food is short in 39..54 % of
  those samples, and the tavern is still open in 48..54 % (66..73 % today): while money is short
  the budget holds need buildings back (a scratch probe, three computer players, seeds 1..3: the
  budget was the reason in 26..59 % of the samples with an open tavern need in towns under 45,
  23..67 % for the news stand, 16..52 % for the temple), and the rest is the time to build and
  staff.
- **Not reached: people.** 392 / 406 / 310 / 357 against today's 383 / 489 / 334 / 397 and the
  switches-off 482 / 508 / 419 / 455. With an idle human the difference is within the noise (+2 %);
  with three computer players it is -7 % (halves 301 / 319 against 334 / 334) and 5 nations died
  instead of 2; with peace it is a loss of 10..17 %. Fighters are 18..29 % fewer, gold at the end a
  third to a half of today's (the upkeep of the need buildings and farms; gold is used for little
  else, 2.12).
- **Early game: not earlier.** First army / first raid at a median of 41,000 / 43,250 ticks (idle
  human) and 34,850 / 33,200 (three computer players), against 39,050 / 38,900 and 31,700 / 22,850
  with every switch off; the earliest nation 27,500 / 23,000 and 26,000 / 20,600 against 17,900 /
  17,600 and 17,000 / 14,150 with every switch off. With peace nobody attacks, as before. Dead /
  stalled nations: 2 / 1 of 20 and 5 / 1 of 30 (today 3 / 2 and 2 / 3; off 0 / 1 and 3 / 3), none
  with peace.

*Attribution.* **Food alone** brings most of the gain: h 63 / 67 / 63 / 60, food short 37..46 %,
decay 8,000..11,000, people 431 / 449 / 333 / 381 (today 383 / 489 / 334 / 397), gold nearly as
today's (163,000..205,000). **Need buildings alone** close the building needs (tavern open in
36..41 % of the samples instead of 77..82 %, temple 42..45 % instead of 61..67 %, culture 34..40 %
instead of 48..52 %; 8.0..11.1 taverns per nation instead of 2.6..4.3, about what the towns need;
temples 3.1..4.3 and cultural buildings 2.2..3.1 stay below the 4.4..6.7 and 4.0..5.5 needed) but
lift h by only 2..4 points (48 / 49 / 48 / 48): with food short and the luxuries open, one open
need less changes needs% little (`economy.md` 5.5: 4 open 20, 3 open 25), and from 45 people h
stays in 70..79 whatever is built. They cost gold (66,000..107,000 left) and people (414 / 447 /
311 / 386). **Both** change h by -1..+5 points against food alone and cost 6..10 % of its people.
With the birth-value rule (dropped, above) the both rows were 418 / 409 / 344 / 360 people, h 65 /
62 / 63 / 62.

*Why fewer people with peace.* Both parts cost people with peace and the costs add: food alone has
8 / 4 % fewer people than today's computer player, need buildings alone 9 / 3 %, both 17 / 10 %. A
scratch probe of the houses (idle human with peace, seeds 1..3) is consistent with stone and
porters as the limit: the towns fill their houses (occupancy 88..98 % at 90,000 ticks and 98..100 %
at 120,000, today 85..92 % and 88..100 %), the stores' stone is at 2..7 per town at 120,000, and
the nations have 192..204 houses against today's 242..281, but 48..68 farms (today 13..16) and more
need buildings, whose 117..154 operators and farmers (today 61..73) are porters fewer (134..158
against 178..243). The stone used per building type was not counted. A farm brings 0.86 crops a
round at best, its yield held back by the pickup (ripe crops waiting, 2.13), so a town short of
food keeps adding farms up to one per 8 people. Without peace the wars keep the nations below that
plateau.

*Variants tried* (`--rules happiness,food`, ten seeds unless marked, three computer players / idle
human without peace; people per nation at 120,000 ticks and mean h; today's computer player 334 /
383 people, h 46 / 44; on five seeds 334 / 398. The halves of the seeds differ by up to 8 % in
these rows, so a few percent is noise, and every variant was chosen on the same seeds it was
measured on):

| variant | people | h | kept? |
|---|---|---|---|
| first version: no budget, farms on the site finder's site, need-building priority 5 (open) / 9 (ahead) (five seeds) | 272 / 335 | 52 / 56 | no: gold at 0 by 40,000 ticks, research stopped, the upkeep of need buildings and farms above the income |
| + a budget per town (25 %), farm sites by planting land (five seeds) | 326 / 321 | 59 / 61 | the farm sites kept |
| the budget per nation (25 %) | 311 / 362 | 62 / 64 | kept: a new town's outposts cost more than its own tax |
| need-building priority 8 / 12 | 320 / 391 | 63 / 61 | kept |
| no lead (a need building only once its need is open) | 327 / 377 | 62 / 58 | no: within the noise, the needs open longer |
| + a birth-value rule: need buildings within the budget only where closing them raises the birth chance (food assumed at 100 %), elsewhere only from 2,000 gold | 317 / 382 | 61 / 64 | dropped at the end, see the last row and below |
| the same with the budget at 10 % | 307 / 328 | 61 / 63 | no |
| no budget at all | 279 / 317 | 59 / 64 | no |
| + operators only for completed buildings | 298 / 386 | 61 / 63 | kept (the start towns' porters, 2.13) |
| budget 40 % | 332 / 394 | 59 / 60 | kept |
| at most two farms on the way, one per 10 people | 327 / 394 | 66 / 63 | |
| at most three farms on the way, one per 8 people | 344 / 418 | 63 / 65 | kept |
| the same without the birth-value rule: **the build** | 310 / 392 | 65 / 68 | the build |

With peace (`--peace 120000`, the same rows; today's 397 / 489): one farm at a time 377 / 420, two
/ one per 10 people 384 / 408, two / one per 12 people 378 / 419, three / one per 8 people (with
the birth-value rule) 360 / 409, the same with farms on the site finder's site 372 / 447 (h 55 / 61
instead of 62 / 62). All of them lose people against today's computer player with peace; the farm
settings move the result within the noise (the four modes summed: 1,513..1,531 people). **The
birth-value rule** was dropped at the end although the tree with it measured 418 / 409 / 344 / 360
people in the four modes against the build's 392 / 406 / 310 / 357: the two peace modes, on which
nothing was tuned, are equal; the two without peace favour it, but they are the rows its variant
was picked on (and an earlier pair of runs gave the opposite, 298 / 386 with it against 323 / 391
without). The brief asks for every need building ahead of its threshold; the rule would leave them
out of the towns of 45 and more until the nation holds 2,000 gold. It is the first candidate if the
need buildings' cost is to be cut (below, "What the next round").

*The own luxury: why it is open* (diagnosis, no fix; a scratch copy of the world with counters, not
in the tree: `--rules happiness,food`, seeds 1, 2, 3, 120,000 ticks, three computer players and
idle human together for each tree; the towns of 31 or more people every 50 ticks from 20,000 on;
"works" = the race's luxury works, 2 crops and 1 wood per unit, at most one unit per 330 ticks, 0.9
a round, `units-and-jobs.md` 8.2; a town eats population / 80 of its luxury a round, `economy.md`
5.2):

| | today's computer player | round 1 |
|---|---|---|
| own luxury open (share of the samples) | 72..73 % | 90..91 % |
| towns without a luxury works / without a completed one | 11 % / 14..17 % | 19..28 % / 25..33 % |
| crops in the store (mean; below 2) | 34..42 (21..26 %) | 2..9 (60..76 %) |
| completed works: running | 26..28 % | 13..15 % |
| waiting for crops / for wood / for both | 15..17 % / 3..4 % / 7..12 % | 35..57 % / 1 % / 6..7 % |
| of the waits for crops: with 2 or more crops in the store | 11 / 17 % of the time | not counted |
| paused by the economy (wood at or below the reserve; luxury at 20: 0..1 %) | 37..44 % | 14..37 % |
| without operator | 0..1 % | 3..7 % |
| units waiting for pickup at the works | 0.09..0.14 | 0.04..0.05 |
| porters waiting at a store door (per town) | 0.76..0.92 | 0.53..0.82 |
| units made (three seeds) / what the towns of 31+ would eat | 3,043 / 8,257 and 2,150 / 5,964 (36..37 %) | 1,091 / 6,302 and 986 / 5,503 (17..18 %) |
| sold (to own towns / abroad) | 0 / 9..11 | 0 / 0 |

Today's computer player makes only about a third of what its towns of 31 or more eat, for three
reasons, in this order: (1) its works rest **paused by its own producer rule** in 37..44 % of the
time: a luxury works runs only while wood is above the reserve for the next wanted building (2.5
"Producers"), and in a growing town wood is at or below it in a quarter of the samples; (2) it
**waits for crops** 22..29 % of the time, half of it or more (11 / 17 % of the time) with 2 or more
crops in the store (the stores hold 34..42 on average, but fewer than 2 in 21..26 % of the
samples): the crops reach the works only through the porter gang (`units-and-jobs.md` 5.9, measured
before rule R6: the dispatcher sends a porter only while a unit is in the store, nothing is
reserved; the herd at the door that 5.9 describes is small here, 0.8 porters per town, since only
the gang hauls), and the
rest of the time the store is empty; (3) **one works cannot feed a large town**: at its maximum 0.9
units a round it covers a town of 72; the original's targets give a town one works per farm (two
above 40 people), so towns of 75+ are short even with every works running. Units are not lost on
the way (0.1 waiting for pickup), and the market sells nearly none (9..11 units abroad in three
runs); everything made is eaten. A few units in the store close the need only at the next
population change (`economy.md` 5.4), so the need also stays open for a while after a delivery.

Round 1 makes it worse (open 90..91 % instead of 72..73 %), for two reasons of its own: **the crop
ring takes the crops** (the store holds 2..9 instead of 34..42, the works wait for crops 35..57 %
of the time): the ring keeps crops for the luxury works only once the food goal is reached, and the
food is short in about half of the samples; and **fewer works are built** (none in 19..28 % of the
towns instead of 11 %): the works keep the original's priority (14) behind the need buildings and
farms, and the planner's queue is fuller. The units made fall to a third. What the next round can
do (all player actions): keep two runs of crops for every completed works also below the food goal
(convert only the crops beyond them: the ring set to that share, then "convert now"), run the works
regardless of the wood reserve while the own luxury is open (it takes 1 wood per 330 ticks), build
the second works by consumption (population / 80 a round against 0.9), and give it a priority when
the town's own luxury need is open.

*What the next round should tackle first* (ranked by what the measurements show):

1. **Food without eating the stone and the porters.** Food is the part that pays (above), but with
   peace both parts cost people, consistent with the farms and need buildings taking stone and
   porters that houses and hauling need. A farm's yield is held back by the pickup of its crops; the
   porter rework (with the hauling switch, 2.13 rows 7 and 8, and rule R6, implemented December
   2026) should raise it, and the farm count should then follow what a farm really brings and the
   stone left.
2. **The own luxury** (above): crops kept for every completed works, works that run while the need
   is open, a second works by consumption. Needed for the towns of 45..74, which reach 83 only with
   it.
3. **Money.** Under the human rules the upkeep takes 65..82 % of a young nation's income (one seed,
   18,000..30,000 ticks, measured on a variant with the budget at 25 %), research slows and the
   budget holds need buildings back where they pay most (towns under 45). Candidates: the bank
   earlier (+50 % tax), fewer buildings with upkeep that buys nothing, the motivation slider (the
   maintainer's last step-2 item).
4. **Need buildings in large towns** pay in births only once the foreign luxuries no longer hold h
   below 80 (the maintainer's rule decision, 2.13 step 2); until then the birth-value rule (tried
   above) would save their upkeep.
5. **Police against criminals**: 4.9..6.2 criminals alive per nation at the end (today 3.8..6.3),
   one born at every 9th birth while h is below 90.

**The urgent-need fix (December 2026, ADT 1.4 fixes (a) and (b), both editions).** The planner's
most urgent need is now the first entry of the town's need list (lowest current threshold, if
below the population), no longer the first entry of the open set (lowest type id), and the police
row is written after it, so an urgent police station keeps the target 1. It changes the computer
players' rand() stream, so every world hash of a game with computer players changed (all 20 runs
below). `tools/ai-bench.ts --json`, Normal, every switch off, seeds 473942186 and 1..4, 120,000
ticks, free-play menu defaults; means per computer nation at the end (15 with three computer
players, 10 with an idle human), the tree just before the fix against the fix:

| run | towns | people | area | tavern | news stand | police | temple | culture |
|---|---|---|---|---|---|---|---|---|
| Classic, three computer players | 2.4 / 2.4 | 273.4 / 273.6 | 3,581 / 3,581 | 0.3 / 1.7 | 2.2 / 0.5 | 2.5 / 2.2 | 0.0 / 0.1 | 0.1 / 0.0 |
| Classic, idle human | 3.3 / 3.1 | 337.4 / 343.3 | 4,924 / 4,625 | 0.2 / 1.6 | 3.0 / 0.5 | 3.7 / 3.1 | 0.0 / 0.1 | 0.0 / 0.0 |
| Enhanced, three computer players | 3.9 / 3.9 | 400.0 / 392.9 | 13,982 / 13,554 | 1.1 / 5.3 | 6.9 / 2.8 | 5.9 / 3.1 | 0.0 / 1.3 | 0.4 / 0.1 |
| Enhanced, idle human | 4.4 / 4.9 | 480.5 / 512.2 | 16,681 / 17,196 | 1.8 / 6.8 | 8.3 / 3.2 | 7.5 / 4.2 | 0.0 / 1.1 | 1.6 / 0.1 |

The need buildings are completed buildings per nation (before / after; a nation has 2.4..4.9
towns, so the per-town ceiling of ADT 1.4 is not visible here); the staffed ones are within 0.1 of
them except Enhanced with three computer players: police 5.3 of 5.9 staffed before and 2.9 of 3.1
after, temples 0.9 of 1.3 after. The means include nations that lost their last town: Classic with an idle human 2 before, 1 after; Enhanced with three computer players 2 before,
1 after; none in the other runs. People per seed (mean per nation) before / after: Classic, three
computer players 219..306 / 210..312; Classic, idle human 171..464 / 220..423; Enhanced, three
computer players 352..443 / 309..447; Enhanced, idle human 432..506 / 484..583 (higher in 4 of 5
seeds, +6.6 % in the mean). With five seeds none of the changes in people and area stands out from
the spread. What changed is the mix: taverns first (the lowest threshold), no second police station
from the urgent need, fewer news stands (they now wait behind the tavern), temples now and then.

Per town (a scratch run of three Classic and two Enhanced seeds, every computer town at 120,000
ticks): no town exceeded the original's ceiling of 2 taverns, 2 news stands, 1 police station,
1 temple and 1 cultural building (ADT 1.4), and none reached it either: the most were 2 taverns,
1 news stand, 1 police station and 1 temple. In every town of 18 or more people the first entry of
the need list was urgent, often for a long time (the tavern of one Classic town of 121 people from
tick 9,000 on). At the end of the run that first entry could not be requested in most towns: its
goods were not in the store (menu state 3: the wood and stone of a tavern or news stand, the
temple's 1 iron) in 14 of 19 Classic and 13 of 18 Enhanced towns; a building of its type stood
unstaffed in 1 Classic town (a news stand) and 3 Enhanced towns (two police stations, back at 31,
and a temple), or was a site in 1 Enhanced town; its invention was missing in 1 Classic town; it
was buildable, waiting for its draw, in 3 Classic towns and 1 Enhanced town. These are snapshots at
120,000 ticks: what held each town back over the run (goods, a late invention, the porter-shortage
branch, the site gate, a request whose site search failed) was not measured. The pattern is the
original's "nothing is skipped" (ADT 1.4): the next need waits behind the first. A target for 2.13
step 2 ("need buildings when the need opens").

**Human rules, step 2, round 2: measured (December 2026, 2.13 "Step 2, round 2").** As in round
1: `tools/ai-bench.ts --edition enhanced --rules ... --json --every 10000`, Normal, ten seeds
(473942186 and 1..9), 120,000 ticks, free-play menu defaults; means per computer nation (20 with an
idle human, 30 with three computer players). The rows: **off** = today's computer player with every
switch off (the game the maintainer plays against; this tree with R6 and the urgent-need fix, so
the numbers differ from the round-1 tables); **today, h+f** = today's computer player with `--rules
happiness,food` (round 1); then this round's computer player increment by increment, each on top of
the one before, with `--rules happiness,food,hauling` (h+f+hauling) once the hauling switch works;
at the end the whole round also with `--rules happiness,food` and `--rules all`. New columns: the
mean h of the 50-tick town samples from 20,000 ticks on and their share below 50 (beside h at the
end, a single sample; in the off rows the mean of hf, h being 100 there); own
luxury open in the towns of 45..74 and of 75 or more people (the share of their 50-tick samples from
20,000 ticks on; the all-sizes share is the last of the open needs), porters in the porter gang
(group 50) / outside it in group 0 (the bush porters and crop pickers of group 51 are neither; the
final rows count them separately), luxury works and farms per town (completed / active) at the end.
A difference smaller than the gap between the halves (seeds 473942186, 1..4 against 5..9) is
noise; in the modes with wars single war outcomes move the means (one nation pair can lose two towns
on one seed), so the median of the nations is given with the people. A second yardstick: two builds
that differ by one line with no effect of its own on the luxury moved the own luxury's open share
in the towns of 45..74 by up to 15 points and the mean h of the town samples by up to 2.2 (the
police invention first, increment 4; the station rule alone: up to 9 points and 0.9); differences
of that size are a direction, not a measure.

*Off is unchanged.* Every part of this round acts only while its switch is on. The world hashes at
10,000, 20,000 and 30,000 ticks of free-play worlds without the benchmark (Classic and Enhanced, an
idle human and three computer players, seeds 473942186, 1, 2, the Enhanced three-computer worlds
also with `--peace 120000`; with no switch, with the food switch, with the imports switch and with
both; Classic worlds also given all four) are identical to those of the tree before this round (a
`git archive HEAD` copy), 66 of 66, checked on the final build. So are the 40 benchmark runs with
every switch off (four modes, ten seeds, 120,000 ticks; the build before the last change of
increment 4, which only touches the happiness switch's research order): the world hash at every
report and the people, 40 of 40 (the tool's JSON lines gained columns, so they are not compared as
text). The off rows below are that tree's.

*Increment 1a: gang size and producer threshold with every switch off* (the computer player in
general; not kept). A probe of today's towns (switches off, two seeds, every 50 ticks from 10,000
on): 6.6..8.1 porters in the gang per town, of them 1.9..2.8 idle on average, beside 13..26 idle
porters of group 0 that do not haul; under `--rules happiness,food` 7.6..8.1 in the gang with 0.8
idle, and 16..19 ripe crops waiting on the farms' discs per town (34..36 in towns of 75+). People at
40,000 / 60,000 / 80,000 / 120,000 ticks and first army / first raid (median of the nations that
launched one; with the number of raids before 30,000 ticks):

| variant (every switch off) | idle human | idle human, peace | three computer players | three computer players, peace | four modes at 120,000 |
|---|---|---|---|---|---|
| today: gang max(original, open requests / 3), restart at reserve + 4 + own open wood | 197 / 324 / 432 / 471; army 33,650 / raid 36,350 (raids before 30,000: 6 of 20) | 205 / 356 / 506 / 529 | 193 / 297 / 378 / 421; 33,500 / 34,400 (9 of 30) | 202 / 342 / 420 / 451 | 1,872 |
| one gang porter per open request | 215 / 345 / 469 / 499; 37,100 / 42,200 (3 of 20) | 222 / 373 / 501 / 511 | 198 / 310 / 379 / 396; 26,300 / 23,600 (17 of 30) | 214 / 353 / 438 / 471 | 1,876 |
| one per two open requests | 204 / 336 / 469 / 510; 38,150 / 31,100 (6 of 20) | 210 / 357 / 490 / 503 | 197 / 307 / 381 / 398; 28,850 / 27,050 (13 of 30) | 214 / 351 / 423 / 448 | 1,860 |
| restart at reserve + 14 (the old effective threshold) | 197 / 330 / 441 / 487; 34,700 / 34,550 (6 of 20) | 207 / 367 / 504 / 521 | 191 / 303 / 375 / 400; 32,600 / 34,100 (9 of 30) | 202 / 344 / 434 / 461 | 1,869 |

A larger gang makes the nations grow faster while they build (+3..9 % at 40,000 ticks, +3..6 % at
60,000) and ends on the same plateau (the map's stones are used up between 40,000 and 80,000 ticks).
With three computer players it brought the first armies and raids earlier (17 of 30 nations raided
before 30,000 ticks instead of 9), with an idle human later (3 of 20 instead of 6): mixed evidence,
but the early-game requirement forbids the earlier wars, and the plateau does not move, so it was
not kept. The restart threshold of reserve + 14 changes nothing measurable. **No switches-off
change in this round.** (If the maintainer wants the faster middle game, the gang of one porter per
open request is the candidate, with the military's start held back.)

*Increment 1b: the hauling switch.* Step 1 froze every computer town at 4 people under the human
porter rule (only group 0 hauls, and the gang took both porters). Without the gang (2.13 "Step 2,
round 2") the towns grow as with the gang; the first try trained the start towns' two porters away
(a woodcutter and a scholar) and froze them anyway, hence the two haulers the training keeps. Rows:
today's computer player with every switch off and with `--rules happiness,food`, and this round's
first increment with `--rules happiness,food,hauling` (with only `happiness,food` it plays exactly
as today's computer player: the hauling routines are not called, world hashes checked on one seed):

| run | people (median; halves) | area | fighters | towns | dead / stalled nations | h (hf) at the end; mean h of the town samples from 20,000, share below 50 | towns below 80 / 50 | open needs, % of town samples from 20,000 (tav / news / pol / tem / cul / own lux) | own luxury open, towns of 45..74 / 75+ | food short | births failed of tried | decay (hp) | criminals born / alive | gold | porters gang / outside | luxury works per town (completed / active) | farms per town (completed / active) | first army / first raid (median tick) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| idle human: off | 471 (med 487; 443 / 499) | 17,095 | 159 | 4.5 | 0 / 1 of 20 | 100 (47); 53.1, <50 0 % | 0.0 / 0.0 (hf 4.2 / 3.4) | 85 / 81 / 58 / 74 / 66 / 63 | 61 / 75 % | 73 % | 0 of 1,007 | 19 | 30 / 0.2 | 296,982 | 37 / 137 | 1.5 / 1.2 | 1.6 / 1.5 | 33,650 / 36,350 (earliest 18,500 / 17,750; never 7 / 6) |
| idle human: today, h+f | 398 (med 398; 392 / 404) | 14,637 | 113 | 4.5 | 0 / 3 of 20 | 65 (66); 66.3, <50 19 % | 4.2 / 0.8 | 41 / 36 / 16 / 41 / 37 / 62 | 86 / 82 % | 42 % | 1,647 of 2,345 | 13,439 | 72 / 4.8 | 57,611 | 46 / 68 | 1.3 / 1.0 | 5.4 / 5.3 | 49,550 / 41,750 (earliest 22,550 / 22,100; never 6 / 6) |
| idle human: **hauling**, h+f+hauling | 399 (med 429; 403 / 395) | 14,665 | 106 | 4.5 | 1 / 2 of 20 | 67 (67); 69.0, <50 13 % | 4.0 / 0.7 | 34 / 28 / 14 / 46 / 38 / 59 | 71 / 72 % | 32 % | 1,624 of 2,350 | 12,564 | 79 / 3.2 | 52,113 | 0 / 125 | 1.4 / 1.1 | 5.0 / 4.9 | 68,300 / 44,000 (earliest 24,200 / 19,550; never 5 / 4) |
| idle human, peace: off | 529 (med 531; 547 / 512) | 18,078 | 209 | 5.5 | 0 / 0 of 20 | 100 (48); 54.6, <50 0 % | 0.0 / 0.0 (hf 5.0 / 4.0) | 81 / 80 / 55 / 74 / 65 / 57 | 56 / 64 % | 70 % | 0 of 514 | 1 | 13 / 0.1 | 400,481 | 42 / 95 | 1.5 / 1.4 | 1.6 / 1.6 | - / - (earliest - / -; never 20 / 20) |
| idle human, peace: today, h+f | 407 (med 405; 399 / 415) | 15,328 | 132 | 5.2 | 0 / 0 of 20 | 68 (69); 68.4, <50 15 % | 4.6 / 0.8 | 37 / 32 / 14 / 41 / 32 / 64 | 82 / 77 % | 36 % | 955 of 1,400 | 12,425 | 46 / 4.0 | 69,418 | 44 / 39 | 1.3 / 1.2 | 5.1 / 5.0 | - / - (earliest - / -; never 20 / 20) |
| idle human, peace: **hauling**, h+f+hauling | 411 (med 426; 409 / 414) | 15,894 | 133 | 5.3 | 0 / 0 of 20 | 70 (70); 69.2, <50 12 % | 4.5 / 0.5 | 32 / 31 / 12 / 40 / 39 / 56 | 68 / 68 % | 32 % | 997 of 1,459 | 10,999 | 47 / 4.5 | 66,250 | 0 / 82 | 1.3 / 1.2 | 4.6 / 4.6 | - / - (earliest - / -; never 20 / 20) |
| three computer players: off | 421 (med 410; 420 / 422) | 14,230 | 133 | 4.0 | 1 / 2 of 30 | 100 (48); 53.5, <50 0 % | 0.0 / 0.0 (hf 3.4 / 3.3) | 82 / 80 / 60 / 73 / 67 / 65 | 78 / 80 % | 72 % | 0 of 921 | 0 | 25 / 0.7 | 297,526 | 33 / 129 | 1.4 / 0.9 | 1.5 / 1.4 | 33,500 / 34,400 (earliest 17,900 / 17,000; never 7 / 6) |
| three computer players: today, h+f | 331 (med 325; 349 / 314) | 11,625 | 85 | 3.6 | 0 / 1 of 30 | 62 (63); 65.3, <50 21 % | 3.4 / 0.8 | 42 / 38 / 18 / 39 / 32 / 62 | 87 / 80 % | 44 % | 1,696 of 2,423 | 11,915 | 77 / 5.0 | 65,272 | 38 / 67 | 1.4 / 1.0 | 5.8 / 5.7 | 39,500 / 33,350 (earliest 22,850 / 19,850; never 7 / 8) |
| three computer players: **hauling**, h+f+hauling | 340 (med 308; 342 / 338) | 11,964 | 98 | 3.6 | 2 / 4 of 30 | 63 (64); 66.1, <50 19 % | 3.4 / 0.7 | 38 / 38 / 21 / 44 / 36 / 64 | 82 / 80 % | 39 % | 1,672 of 2,381 | 12,315 | 77 / 5.5 | 66,760 | 0 / 103 | 1.3 / 0.8 | 4.8 / 4.5 | 36,800 / 39,050 (earliest 26,150 / 23,600; never 10 / 8) |
| three computer players, peace: off | 451 (med 425; 462 / 439) | 15,286 | 181 | 4.7 | 0 / 0 of 30 | 100 (48); 53.8, <50 0 % | 0.0 / 0.0 (hf 4.1 / 3.5) | 80 / 78 / 56 / 73 / 63 / 61 | 64 / 74 % | 73 % | 0 of 439 | 0 | 11 / 0.8 | 318,131 | 34 / 87 | 1.2 / 1.1 | 1.4 / 1.4 | - / - (earliest - / -; never 30 / 30) |
| three computer players, peace: today, h+f | 383 (med 341; 382 / 383) | 12,568 | 121 | 4.6 | 0 / 2 of 30 | 62 (63); 64.2, <50 24 % | 4.2 / 1.3 | 43 / 37 / 18 / 40 / 27 / 64 | 89 / 82 % | 49 % | 1,120 of 1,554 | 14,842 | 46 / 6.2 | 92,340 | 37 / 55 | 1.2 / 1.1 | 4.3 / 4.3 | - / - (earliest - / -; never 30 / 30) |
| three computer players, peace: **hauling**, h+f+hauling | 368 (med 332; 384 / 351) | 12,803 | 118 | 4.4 | 0 / 0 of 30 | 61 (62); 65.6, <50 19 % | 4.1 / 1.3 | 38 / 34 / 19 / 40 / 29 / 59 | 83 / 73 % | 43 % | 1,063 of 1,499 | 15,244 | 46 / 7.0 | 71,944 | 0 / 88 | 1.1 / 1.1 | 4.2 / 4.1 | - / - (earliest - / -; never 30 / 30) |

- **Hauling by free porters is as good as the gang**: people 399 / 411 / 340 / 368 against 398 /
  407 / 331 / 383 (within the halves), the mean h of the town samples 69.0 / 69.2 / 66.1 / 65.6
  against 66.3 / 68.4 / 65.3 / 64.2, the samples below 50 13 / 12 / 19 / 19 % against 19 / 15 / 21
  / 24 %. Food is short less often (32 / 32 / 39 / 43 % of the samples instead of 42 / 36 / 44
  / 49 %) and the own luxury of the towns of 45..74 is open less often (71 / 68 / 82 / 83 % instead
  of 86 / 82 / 87 / 89 %): the farms' crops come in better. A probe (two seeds, every 50 ticks from
  10,000 on): with the gang 7.6..8.1 porters hauled per town and 0.8 of them were idle on average,
  with 16..19 ripe crops waiting for a porter on the farms' discs; under the hauling switch 4..6
  free porters idle on average and 10..17 crops waiting.
- 82..125 porters per nation outside a gang (today 39..68 outside and 37..46 in the gang).
- The leisure job comes with the switch and is in these rows (not split off).
- **Early game**: first army / first raid at the median 68,300 / 44,000 (idle human) and 36,800 /
  39,050 (three computer players), the earliest nation 24,200 / 19,550 and 26,150 / 23,600: not
  earlier than with every switch off (33,650 / 36,350 and 33,500 / 34,400; earliest 18,500 / 17,750
  and 17,900 / 17,000). With the luxury increment 36,500 / 37,400 and 41,300 / 37,550 (earliest
  32,600 / 26,600 and 25,700 / 22,700).

*Increment 2: the own luxury* (`humanLuxury`), on top of increment 1. "Luxury, first try": crops
kept for every completed works also below one round's food (ring 50 there), one works per 72 people
while its crops are in stock; "**luxury**" (kept, measured with the 72): food first below one round.

| run | people (median; halves) | area | fighters | towns | dead / stalled nations | h (hf) at the end; mean h of the town samples from 20,000, share below 50 | towns below 80 / 50 | open needs, % of town samples from 20,000 (tav / news / pol / tem / cul / own lux) | own luxury open, towns of 45..74 / 75+ | food short | births failed of tried | decay (hp) | criminals born / alive | gold | porters gang / outside | luxury works per town (completed / active) | farms per town (completed / active) | first army / first raid (median tick) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| idle human: hauling (increment 1) | 399 (med 429; 403 / 395) | 14,665 | 106 | 4.5 | 1 / 2 of 20 | 67 (67); 69.0, <50 13 % | 4.0 / 0.7 | 34 / 28 / 14 / 46 / 38 / 59 | 71 / 72 % | 32 % | 1,624 of 2,350 | 12,564 | 79 / 3.2 | 52,113 | 0 / 125 | 1.4 / 1.1 | 5.0 / 4.9 | 68,300 / 44,000 (earliest 24,200 / 19,550; never 5 / 4) |
| idle human: luxury, first try | 399 (med 385; 393 / 405) | 14,288 | 107 | 4.5 | 0 / 2 of 20 | 69 (69); 67.6, <50 16 % | 4.2 / 0.5 | 33 / 33 / 14 / 44 / 41 / 47 | 67 / 48 % | 39 % | 1,719 of 2,502 | 14,958 | 82 / 4.7 | 65,452 | 0 / 116 | 1.3 / 1.2 | 6.1 / 6.0 | 37,850 / 37,400 (earliest 32,600 / 26,600; never 6 / 7) |
| idle human: **luxury** | 409 (med 402; 393 / 426) | 15,178 | 114 | 4.8 | 0 / 2 of 20 | 67 (67); 68.5, <50 13 % | 4.5 / 0.6 | 31 / 30 / 15 / 44 / 43 / 55 | 75 / 61 % | 35 % | 1,636 of 2,410 | 10,384 | 82 / 4.9 | 85,911 | 0 / 112 | 1.2 / 1.1 | 5.6 / 5.5 | 36,500 / 37,400 (earliest 32,600 / 26,600; never 8 / 8) |
| idle human, peace: hauling (increment 1) | 411 (med 426; 409 / 414) | 15,894 | 133 | 5.3 | 0 / 0 of 20 | 70 (70); 69.2, <50 12 % | 4.5 / 0.5 | 32 / 31 / 12 / 40 / 39 / 56 | 68 / 68 % | 32 % | 997 of 1,459 | 10,999 | 47 / 4.5 | 66,250 | 0 / 82 | 1.3 / 1.2 | 4.6 / 4.6 | - / - (earliest - / -; never 20 / 20) |
| idle human, peace: luxury, first try | 420 (med 417; 424 / 416) | 15,320 | 128 | 5.1 | 0 / 0 of 20 | 62 (63); 64.3, <50 24 % | 4.8 / 1.4 | 38 / 31 / 20 / 46 / 41 / 53 | 79 / 50 % | 47 % | 1,203 of 1,700 | 20,282 | 52 / 7.1 | 62,672 | 0 / 95 | 1.1 / 1.0 | 5.6 / 5.6 | - / - (earliest - / -; never 20 / 20) |
| idle human, peace: **luxury** | 413 (med 401; 410 / 416) | 15,778 | 131 | 4.9 | 0 / 0 of 20 | 64 (65); 67.0, <50 18 % | 4.5 / 1.1 | 37 / 32 / 18 / 44 / 36 / 58 | 84 / 65 % | 38 % | 1,088 of 1,563 | 16,028 | 50 / 6.5 | 60,046 | 0 / 86 | 1.1 / 1.1 | 5.5 / 5.4 | - / - (earliest - / -; never 20 / 20) |
| three computer players: hauling (increment 1) | 340 (med 308; 342 / 338) | 11,964 | 98 | 3.6 | 2 / 4 of 30 | 63 (64); 66.1, <50 19 % | 3.4 / 0.7 | 38 / 38 / 21 / 44 / 36 / 64 | 82 / 80 % | 39 % | 1,672 of 2,381 | 12,315 | 77 / 5.5 | 66,760 | 0 / 103 | 1.3 / 0.8 | 4.8 / 4.5 | 36,800 / 39,050 (earliest 26,150 / 23,600; never 10 / 8) |
| three computer players: luxury, first try | 323 (med 318; 313 / 333) | 10,622 | 84 | 3.5 | 2 / 2 of 30 | 64 (64); 65.1, <50 21 % | 3.4 / 0.9 | 37 / 33 / 15 / 47 / 38 / 44 | 78 / 46 % | 45 % | 1,657 of 2,338 | 12,346 | 71 / 5.9 | 69,058 | 0 / 97 | 1.4 / 1.1 | 6.5 / 6.3 | 41,300 / 41,900 (earliest 25,700 / 22,700; never 8 / 9) |
| three computer players: **luxury** | 342 (med 354; 340 / 345) | 11,425 | 91 | 3.9 | 2 / 1 of 30 | 66 (66); 66.0, <50 19 % | 3.8 / 0.7 | 39 / 35 / 15 / 41 / 36 / 48 | 82 / 55 % | 41 % | 1,541 of 2,201 | 10,601 | 71 / 7.1 | 74,845 | 0 / 103 | 1.2 / 1.0 | 5.5 / 5.4 | 41,300 / 37,550 (earliest 25,700 / 22,700; never 8 / 11) |
| three computer players, peace: hauling (increment 1) | 368 (med 332; 384 / 351) | 12,803 | 118 | 4.4 | 0 / 0 of 30 | 61 (62); 65.6, <50 19 % | 4.1 / 1.3 | 38 / 34 / 19 / 40 / 29 / 59 | 83 / 73 % | 43 % | 1,063 of 1,499 | 15,244 | 46 / 7.0 | 71,944 | 0 / 88 | 1.1 / 1.1 | 4.2 / 4.1 | - / - (earliest - / -; never 30 / 30) |
| three computer players, peace: luxury, first try | 382 (med 365; 403 / 360) | 12,278 | 123 | 4.4 | 0 / 0 of 30 | 60 (61); 61.8, <50 29 % | 4.2 / 1.5 | 37 / 33 / 17 / 50 / 38 / 49 | 70 / 51 % | 54 % | 1,212 of 1,655 | 19,260 | 50 / 6.3 | 87,116 | 0 / 87 | 1.1 / 1.1 | 5.4 / 5.3 | - / - (earliest - / -; never 30 / 30) |
| three computer players, peace: **luxury** | 367 (med 356; 369 / 366) | 12,942 | 117 | 4.4 | 0 / 0 of 30 | 63 (64); 64.6, <50 21 % | 4.1 / 0.9 | 37 / 33 / 18 / 46 / 37 / 56 | 78 / 65 % | 45 % | 1,077 of 1,515 | 12,915 | 47 / 6.1 | 85,155 | 0 / 84 | 1.1 / 1.0 | 5.2 / 5.2 | - / - (earliest - / -; never 30 / 30) |

- **Towns of 75 or more**: the own luxury is open in 55..65 % of their samples instead of 68..80 %
  (the first try: 46..51 %). **Towns of 45..74**: no better (75..84 % against 68..83 %): at one works
  per 72 people they had one works where the original's target (one per farm, two from 41 people)
  gave two (1.1..1.2 works per town against 1.1..1.4); with the crop pickers of increment 3 the
  target became one per 40 people (below). A works waits for its 2 crops and 1 wood, which come
  from the store by porter (4 porter trips per unit, after 2 to bring the crops from the field): in
  a probe the completed works of the towns of 45..74 were running (an order under way) in 6..29 %
  of the samples.
- The first try bought its luxury with food: food short in 39 / 47 / 45 / 54 % of the samples
  instead of 32 / 32 / 39 / 43 %. With food first: 35 / 38 / 41 / 45 %, the mean h of the town
  samples 68.5 / 67.0 / 66.0 / 64.6 (increment 1: 69.0 / 69.2 / 66.1 / 65.6), people 409 / 413 /
  342 / 367 (399 / 411 / 340 / 368): the luxury of the big towns for 0..2 points of happiness
  (the first try: 1..5); the crop pickers of increment 3 bring that back.

*Increment 3: food without eating the stone and the porters* (`humanPickers`, `humanFarms`), on top
of increment 2. The variants were screened on five seeds in the two peace modes (they measure the
economy best), then the two candidates on the whole grid. A probe of today's towns under `--rules
happiness,food` (two seeds) had shown where the farms' food stays: 16..19 ripe crops waited on the
farms' discs per town (34..36 in towns of 75 or more, against 11..12 growing), a pickup the
dispatcher reaches last in most of its passes; so a farm brings far less than it grows, and a town
short of food keeps adding farms.

| variant (on increment 2; seeds 473942186, 1..4; idle human, peace / three computer players, peace) | people | mean h of the town samples from 20,000 | samples below 50 | food short | farms per town | own luxury open, 45..74 / 75+ |
|---|---|---|---|---|---|---|
| luxury (increment 2), no farm rule | 410 ; 369 | 67.5 ; 63.9 | 15 % ; 22 % | 35 % ; 47 % | 6.0 ; 4.9 | 87 / 64 % ; 79 / 66 % |
| + stone | 409 ; 385 | 67.5 ; 63.9 | 15 % ; 23 % | 35 % ; 48 % | 5.9 ; 4.6 | 87 / 66 % ; 83 / 64 % |
| + stone, food made but not brought in | 446 ; 403 | 65.0 ; 62.7 | 21 % ; 27 % | 48 % ; 55 % | 3.3 ; 3.7 | 87 / 78 % ; 88 / 71 % |
| + stone, fewer than 4 ripe crops waiting per farm | 424 ; 401 | 66.4 ; 63.5 | 18 % ; 24 % | 42 % ; 53 % | 4.3 ; 4.0 | 80 / 73 % ; 88 / 73 % |
| + stone, food made, fewer than 2 waiting | 451 ; 396 | 64.6 ; 61.9 | 22 % ; 29 % | 49 % ; 57 % | 3.3 ; 3.8 | 86 / 80 % ; 80 / 75 % |
| + crop pickers | 410 ; 387 | 70.1 ; 66.4 | 13 % ; 18 % | 28 % ; 40 % | 4.6 ; 4.1 | 75 / 71 % ; 85 / 69 % |
| + crop pickers, stone | 410 ; 384 | 70.3 ; 66.2 | 13 % ; 19 % | 29 % ; 41 % | 4.4 ; 4.0 | 76 / 72 % ; 83 / 66 % |
| + crop pickers, stone, food made, fewer than 2 waiting | 419 ; 384 | 68.0 ; 64.0 | 15 % ; 24 % | 35 % ; 47 % | 3.6 ; 3.4 | 89 / 75 % ; 90 / 79 % |
| + crop pickers, works per 40 without the crop test | 407 ; 377 | 70.5 ; 67.1 | 11 % ; 16 % | 29 % ; 40 % | 4.3 ; 4.7 | 62 / 57 % ; 83 / 65 % |

(The crop-picker rows of this screen ran on the first picker code, before two fixes: dead gang
members left the list only in the original's gathering routine, so the gang could stay short, and a
member beyond the gang's size walked into the school as in the original; only the works per 72 or
per 40 were measured again on the whole grid, below.)

- **The farm-count tests of "what a farm brings"** (food made but not brought in counted as food,
  no new farm while ripe crops wait) cut the farms to 3.3..4.3 per town and gave 3..10 % more
  people (their stone went into houses), but food was short more often (42..57 % against 35..48 %),
  happiness fell by 0.4..2.9 points and more samples were below 50 (18..29 % against 15..22 %); with
  the crop pickers they still cost 2 points of happiness for 0..2 % more people. Dropped.
- **The stone rule** alone changes little: the map's stone is used up late (40,000..80,000 ticks),
  when most farms stand. Kept (it is what a player does once the stone is gone).
- **Crop pickers** bring the crops in: food short 28..40 % of the samples instead of 35..47 %,
  happiness +2.5 points, fewer samples below 50, and **fewer farms** (4.0..4.6 per town instead of
  4.9..6.0): a town whose crops come in is short less often, so it adds fewer farms, which is the
  farm count following what a farm really brings. People as before or more (410 / 387 against
  410 / 369).
- On top of the pickers, **one works per 40 people** without the crop test lowered the own luxury's
  open share in one mode of the two (towns of 45..74: 62 % against 75 %, of 75+: 57 % against 71 %;
  in the other 83 / 65 % against 85 / 69 %); on the whole grid below.

On the whole grid (`--rules happiness,food,hauling`):

| run | people (median; halves) | area | fighters | towns | dead / stalled nations | h (hf) at the end; mean h of the town samples from 20,000, share below 50 | towns below 80 / 50 | open needs, % of town samples from 20,000 (tav / news / pol / tem / cul / own lux) | own luxury open, towns of 45..74 / 75+ | food short | births failed of tried | decay (hp) | criminals born / alive | gold | porters gang / outside | luxury works per town (completed / active) | farms per town (completed / active) | first army / first raid (median tick) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| idle human: luxury (increment 2) | 409 (med 402; 393 / 426) | 15,178 | 114 | 4.8 | 0 / 2 of 20 | 67 (67); 68.5, <50 13 % | 4.5 / 0.6 | 31 / 30 / 15 / 44 / 43 / 55 | 75 / 61 % | 35 % | 1,636 of 2,410 | 10,384 | 82 / 4.9 | 85,911 | 0 / 112 | 1.2 / 1.1 | 5.6 / 5.5 | 36,500 / 37,400 (earliest 32,600 / 26,600; never 8 / 8) |
| idle human: pickers, stone, works per 72 | 412 (med 418; 399 / 425) | 14,924 | 124 | 4.6 | 1 / 2 of 20 | 62 (62); 69.3, <50 13 % | 4.0 / 1.2 | 36 / 31 / 15 / 46 / 38 / 56 | 73 / 65 % | 32 % | 1,509 of 2,212 | 9,556 | 75 / 3.8 | 80,852 | 0 / 105 | 1.3 / 1.3 | 4.4 / 4.4 | 42,800 / 45,050 (earliest 30,650 / 35,150; never 7 / 7) |
| idle human: **pickers, stone, works per 40** | 393 (med 414; 384 / 403) | 15,635 | 104 | 4.8 | 1 / 2 of 20 | 66 (67); 70.1, <50 11 % | 4.3 / 0.9 | 32 / 30 / 13 / 47 / 37 / 52 | 70 / 59 % | 32 % | 1,636 of 2,421 | 9,836 | 83 / 3.2 | 63,482 | 0 / 107 | 1.6 / 1.4 | 4.5 / 4.4 | 45,200 / 50,000 (earliest 30,650 / 35,150; never 5 / 5) |
| idle human, peace: luxury (increment 2) | 413 (med 401; 410 / 416) | 15,778 | 131 | 4.9 | 0 / 0 of 20 | 64 (65); 67.0, <50 18 % | 4.5 / 1.1 | 37 / 32 / 18 / 44 / 36 / 58 | 84 / 65 % | 38 % | 1,088 of 1,563 | 16,028 | 50 / 6.5 | 60,046 | 0 / 86 | 1.1 / 1.1 | 5.5 / 5.4 | - / - (earliest - / -; never 20 / 20) |
| idle human, peace: pickers, stone, works per 72 | 420 (med 399; 407 / 432) | 16,284 | 142 | 5.1 | 0 / 0 of 20 | 65 (64); 68.0, <50 16 % | 4.4 / 1.2 | 38 / 32 / 15 / 43 / 38 / 57 | 74 / 68 % | 34 % | 1,075 of 1,561 | 9,436 | 51 / 7.6 | 70,538 | 0 / 76 | 1.1 / 1.1 | 3.9 / 3.9 | - / - (earliest - / -; never 20 / 20) |
| idle human, peace: **pickers, stone, works per 40** | 428 (med 403; 427 / 429) | 15,361 | 143 | 5.2 | 0 / 0 of 20 | 64 (65); 68.8, <50 15 % | 4.7 / 1.2 | 34 / 33 / 14 / 44 / 36 / 56 | 66 / 63 % | 34 % | 1,016 of 1,499 | 9,920 | 51 / 5.2 | 58,560 | 0 / 77 | 1.7 / 1.5 | 4.1 / 4.1 | - / - (earliest - / -; never 20 / 20) |
| three computer players: luxury (increment 2) | 342 (med 354; 340 / 345) | 11,425 | 91 | 3.9 | 2 / 1 of 30 | 66 (66); 66.0, <50 19 % | 3.8 / 0.7 | 39 / 35 / 15 / 41 / 36 / 48 | 82 / 55 % | 41 % | 1,541 of 2,201 | 10,601 | 71 / 7.1 | 74,845 | 0 / 103 | 1.2 / 1.0 | 5.5 / 5.4 | 41,300 / 37,550 (earliest 25,700 / 22,700; never 8 / 11) |
| three computer players: pickers, stone, works per 72 | 349 (med 348; 364 / 334) | 11,762 | 96 | 3.9 | 1 / 1 of 30 | 64 (64); 67.3, <50 17 % | 3.5 / 1.0 | 37 / 32 / 16 / 44 / 37 / 54 | 81 / 61 % | 37 % | 1,708 of 2,452 | 8,902 | 79 / 6.0 | 70,209 | 0 / 101 | 1.3 / 1.1 | 4.7 / 4.6 | 43,100 / 37,250 (earliest 29,900 / 25,400; never 9 / 9) |
| three computer players: **pickers, stone, works per 40** | 344 (med 333; 334 / 353) | 11,504 | 92 | 3.8 | 1 / 1 of 30 | 62 (62); 67.3, <50 16 % | 3.6 / 1.0 | 34 / 33 / 18 / 46 / 38 / 53 | 75 / 60 % | 39 % | 1,709 of 2,464 | 8,364 | 79 / 5.3 | 63,137 | 0 / 102 | 1.7 / 1.4 | 4.8 / 4.7 | 42,950 / 38,750 (earliest 29,900 / 25,400; never 8 / 7) |
| three computer players, peace: luxury (increment 2) | 367 (med 356; 369 / 366) | 12,942 | 117 | 4.4 | 0 / 0 of 30 | 63 (64); 64.6, <50 21 % | 4.1 / 0.9 | 37 / 33 / 18 / 46 / 37 / 56 | 78 / 65 % | 45 % | 1,077 of 1,515 | 12,915 | 47 / 6.1 | 85,155 | 0 / 84 | 1.1 / 1.0 | 5.2 / 5.2 | - / - (earliest - / -; never 30 / 30) |
| three computer players, peace: pickers, stone, works per 72 | 382 (med 359; 401 / 362) | 12,911 | 126 | 4.5 | 0 / 0 of 30 | 61 (61); 65.9, <50 20 % | 4.1 / 1.4 | 36 / 32 / 17 / 44 / 37 / 58 | 73 / 70 % | 42 % | 1,090 of 1,531 | 12,008 | 47 / 6.4 | 122,019 | 0 / 85 | 1.1 / 0.9 | 3.9 / 3.9 | - / - (earliest - / -; never 30 / 30) |
| three computer players, peace: **pickers, stone, works per 40** | 379 (med 364; 390 / 368) | 11,940 | 124 | 4.3 | 0 / 0 of 30 | 58 (59); 65.9, <50 20 % | 4.0 / 1.6 | 38 / 32 / 17 / 42 / 37 / 57 | 75 / 67 % | 42 % | 1,076 of 1,514 | 10,357 | 45 / 6.2 | 109,636 | 0 / 81 | 1.5 / 1.4 | 4.4 / 4.3 | - / - (earliest - / -; never 30 / 30) |

- The pickers with the stone rule against increment 2: people 412 / 420 / 349 / 382 against 409 /
  413 / 342 / 367 (+2 %), mean happiness of the town samples +0.8..1.3, food short 32 / 34 / 37 /
  42 % against 35 / 38 / 41 / 45 %, farms 3.9..4.7 per town against 5.2..5.6. The happiness of the
  towns at the end alone moved by -5..+1 (a single sample, noisy; the mean over the samples is the
  measure).
- With one works per 40 people (in the build; increment 3 as measured): own luxury open in the
  towns of 45..74 70 / 66 / 75 / 75 % (per 72: 73 / 74 / 81 / 73 %), of 75+ 59 / 63 / 60 / 67 % (65 /
  68 / 61 / 70 %); mean happiness +0..0.8; 1.4..1.7 works per town instead of 1.1..1.3; people 393 /
  428 / 344 / 379 (-1 %, within the halves); gold 10..22 % lower (the works' upkeep). These
  differences are within the second yardstick above, so 40 is not shown to be better than the
  brief's 72; **the constant is the maintainer's choice** (`LUX_PEOPLE` in `ai-plus/needs.ts`).
- Seeds 5..9, on which no variant was chosen: people (the four modes summed) 1,553 with works per
  40 and 1,554 with works per 72, against 1,552 for increment 2; mean happiness of the town samples
  69.7 / 68.9 / 68.1 / 67.0 and 68.7 / 67.5 / 67.3 / 67.4, against 68.6 / 66.4 / 65.7 / 65.2, and
  samples below 50 12..17 % and 14..18 % against 12..20 %.

*Increment 4: police where the criminals are* (`humanPolice`), on top of increment 3. A probe of
today's towns under `--rules happiness,food` (two seeds, every 500 ticks from 20,000 on): 0.7..0.9
criminals per town, in 29..37 % of the towns; of them 54..80 % lived in towns without a police
station and 59..67 % in towns under 31 people; the police invention was always researched. A first
version (stations where criminals live and their invention first, measured on an earlier base with
the farm tests of increment 3 that were dropped) lowered the criminals alive (mean over the reports
from 20,000 ticks) from 4.8 / 4.7 / 4.2 / 4.4 to 3.9 / 4.4 / 3.3 / 3.9 per nation, and a probe on one
seed found 62 % of the criminals (37 % with it) in towns whose station stood without its officer,
hence the officers sent back in. The parts, one at a time, in the two modes with wars:

| variant (`--rules happiness,food,hauling`, ten seeds) | three computer players: people, dead nations; criminals alive (mean of the reports from 20,000); mean h of the town samples / share below 50; first army, first raid (median; nations before the ticks) | idle human: the same |
|---|---|---|
| every switch off (the baseline) | 421, dead 1; criminals 0.5; h -; army 33,500 (10 before 30,000); raid 34,400 (9 / 9 before 25,000 / 30,000) | 471, dead 0; criminals 0.6; h -; army 33,650 (5 before 30,000); raid 36,350 (6 / 6 before 25,000 / 30,000) |
| increment 3 (no police rule) | 344, dead 1; criminals 4.0; h 67.3 / 16 %; army 42,950 (2 before 30,000); raid 38,750 (0 / 4 before 25,000 / 30,000) | 393, dead 1; criminals 3.2; h 70.1 / 11 %; army 45,200 (0 before 30,000); raid 50,000 (0 / 0 before 25,000 / 30,000) |
| stations where criminals live, their invention first | 335, dead 4; criminals 2.9; h 68.6 / 14 %; army 37,100 (3 before 30,000); raid 32,750 (8 / 10 before 25,000 / 30,000) | - |
| officers back into their stations only | 346, dead 1; criminals 3.4; h 67.5 / 16 %; army 42,950 (2 before 30,000); raid 37,250 (0 / 4 before 25,000 / 30,000) | 396, dead 1; criminals 3.1; h 70.2 / 11 %; army 45,200 (0 before 30,000); raid 50,000 (0 / 0 before 25,000 / 30,000) |
| stations where criminals live only | 348, dead 1; criminals 4.3; h 66.8 / 15 %; army 40,700 (1 before 30,000); raid 36,500 (0 / 2 before 25,000 / 30,000) | 404, dead 0; criminals 3.7; h 69.7 / 12 %; army 50,000 (1 before 30,000); raid 51,800 (1 / 1 before 25,000 / 30,000) |
| all three | 327, dead 4; criminals 2.7; h 69.0 / 13 %; army 37,400 (3 before 30,000); raid 32,600 (8 / 11 before 25,000 / 30,000) | 388, dead 0; criminals 5.0; h 69.5 / 11 %; army 40,850 (1 before 30,000); raid 40,550 (3 / 4 before 25,000 / 30,000) |
| **stations where criminals live, officers back in** (kept; the officers removed in round 3 as a no-op) | 348, dead 1; criminals 4.3; h 66.8 / 15 %; army 40,700 (1 before 30,000); raid 36,500 (0 / 2 before 25,000 / 30,000) | 404, dead 0; criminals 3.7; h 69.7 / 12 %; army 50,000 (1 before 30,000); raid 51,800 (1 / 1 before 25,000 / 30,000) |

- **The invention first** is what lowers the criminals (2.7..2.9 alive per nation with three
  computer players against 4.0), and it brought the first raids back to the switches-off game's
  timing (8 of 30 nations before 25,000 ticks against 0 in increment 3 and 9 with every switch off,
  median 32,600..32,750 against 34,400), with 4 nations dead instead of 1. The likely mechanism:
  it moves the research order of 2.8 forward (at 30,000 ticks 1.1..1.3 more inventions, 7..11 %
  more people and fighters, and the luxury works 0.4..0.65 per nation at 40,000 ticks against
  0..0.3), so its prerequisites are a lever for the luxury works too (the own luxury of the towns of
  45..74 open 63..70 % with it against 75..82 % without). The early-game requirement rules it out
  in this form: **dropped**; the trade-off (about 30 % fewer criminals with three computer players,
  earlier luxury works, earlier raids) is the maintainer's.
- Stations where criminals live, and officers back in, each change the criminals within the noise
  (4.3 and 3.4 against 4.0 with three computer players; 3.7 and 3.1 against 3.2 with an idle human),
  and neither moves the first raids. A probe of the round with all three parts (one seed) still found
  40 % of the criminals in towns whose station stood without its officer (37 % before the officers
  were sent back): the stations wait for officers from the school (below).
- **Kept**: stations where criminals live and officers back in, as the maintainer asked for police as
  a player builds it; a measurable gain against the criminals is not shown at this noise.

On the whole grid:

| run | people (median; halves) | area | fighters | towns | dead / stalled nations | h (hf) at the end; mean h of the town samples from 20,000, share below 50 | towns below 80 / 50 | open needs, % of town samples from 20,000 (tav / news / pol / tem / cul / own lux) | own luxury open, towns of 45..74 / 75+ | food short | births failed of tried | decay (hp) | criminals born / alive | gold | porters gang / outside | luxury works per town (completed / active) | farms per town (completed / active) | first army / first raid (median tick) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| idle human: increment 3 | 393 (med 414; 384 / 403) | 15,635 | 104 | 4.8 | 1 / 2 of 20 | 66 (67); 70.1, <50 11 % | 4.3 / 0.9 | 32 / 30 / 13 / 47 / 37 / 52 | 70 / 59 % | 32 % | 1,636 of 2,421 | 9,836 | 83 / 3.2 | 63,482 | 0 / 107 | 1.6 / 1.4 | 4.5 / 4.4 | 45,200 / 50,000 (earliest 30,650 / 35,150; never 5 / 5) |
| idle human: **police** (the round as built) | 404 (med 391; 401 / 407) | 15,266 | 119 | 4.8 | 0 / 1 of 20 | 67 (67); 69.7, <50 12 % | 4.3 / 0.8 | 38 / 32 / 10 / 41 / 38 / 53 | 75 / 59 % | 32 % | 1,524 of 2,256 | 7,521 | 76 / 2.9 | 74,386 | 0 / 97 | 1.8 / 1.5 | 4.7 / 4.6 | 50,000 / 51,800 (earliest 29,900 / 23,900; never 6 / 6) |
| idle human, peace: increment 3 | 428 (med 403; 427 / 429) | 15,361 | 143 | 5.2 | 0 / 0 of 20 | 64 (65); 68.8, <50 15 % | 4.7 / 1.2 | 34 / 33 / 14 / 44 / 36 / 56 | 66 / 63 % | 34 % | 1,016 of 1,499 | 9,920 | 51 / 5.2 | 58,560 | 0 / 77 | 1.7 / 1.5 | 4.1 / 4.1 | - / - (earliest - / -; never 20 / 20) |
| idle human, peace: **police** (the round as built) | 431 (med 418; 431 / 431) | 15,058 | 136 | 5.0 | 0 / 0 of 20 | 66 (66); 69.1, <50 13 % | 4.3 / 1.1 | 35 / 31 / 11 / 46 / 37 / 57 | 75 / 62 % | 32 % | 967 of 1,440 | 10,350 | 50 / 4.1 | 76,572 | 0 / 89 | 1.7 / 1.6 | 4.3 / 4.3 | - / - (earliest - / -; never 20 / 20) |
| three computer players: increment 3 | 344 (med 333; 334 / 353) | 11,504 | 92 | 3.8 | 1 / 1 of 30 | 62 (62); 67.3, <50 16 % | 3.6 / 1.0 | 34 / 33 / 18 / 46 / 38 / 53 | 75 / 60 % | 39 % | 1,709 of 2,464 | 8,364 | 79 / 5.3 | 63,137 | 0 / 102 | 1.7 / 1.4 | 4.8 / 4.7 | 42,950 / 38,750 (earliest 29,900 / 25,400; never 8 / 7) |
| three computer players: **police** (the round as built) | 348 (med 316; 349 / 347) | 11,654 | 88 | 3.8 | 1 / 1 of 30 | 65 (65); 66.8, <50 15 % | 3.6 / 0.6 | 38 / 34 / 12 / 45 / 41 / 52 | 77 / 62 % | 40 % | 1,781 of 2,540 | 9,735 | 80 / 4.8 | 72,383 | 0 / 111 | 1.7 / 1.4 | 5.2 / 5.0 | 40,700 / 36,500 (earliest 29,450 / 25,400; never 8 / 7) |
| three computer players, peace: increment 3 | 379 (med 364; 390 / 368) | 11,940 | 124 | 4.3 | 0 / 0 of 30 | 58 (59); 65.9, <50 20 % | 4.0 / 1.6 | 38 / 32 / 17 / 42 / 37 / 57 | 75 / 67 % | 42 % | 1,076 of 1,514 | 10,357 | 45 / 6.2 | 109,636 | 0 / 81 | 1.5 / 1.4 | 4.4 / 4.3 | - / - (earliest - / -; never 30 / 30) |
| three computer players, peace: **police** (the round as built) | 385 (med 353; 384 / 387) | 13,010 | 122 | 4.7 | 0 / 0 of 30 | 59 (59); 65.0, <50 21 % | 4.4 / 1.6 | 40 / 35 / 13 / 47 / 34 / 55 | 82 / 59 % | 45 % | 1,108 of 1,548 | 13,033 | 48 / 6.1 | 92,876 | 0 / 80 | 1.4 / 1.2 | 3.9 / 3.9 | - / - (earliest - / -; never 30 / 30) |

- **Police stations** completed / staffed at the end 7.8 / 7.5, 8.1 / 8.0, 6.3 / 5.8, 7.0 / 6.8 per
  nation against 7.3 / 7.0, 7.7 / 7.6, 5.7 / 5.3, 6.1 / 6.0; **criminals alive** (mean of the reports
  from 20,000 ticks) 3.7 / 4.0 / 4.3 / 4.4 against 3.2 / 4.6 / 4.0 / 4.4: no change beyond the noise
  (born 76 / 50 / 80 / 48 against 83 / 51 / 79 / 45; one at every 9th birth while the town is below
  90 decides it, `economy.md` 3.2).
- The officers sent back in changed no world of the 20 runs where the round was compared with and
  without them (the same world hashes): a station without its officer had its worker request open,
  i.e. it waited for an officer from the school, not for one that stood idle; alone (without the
  station rule) they changed 5 of 20 runs.
- Mean happiness of the town samples 69.7 / 69.1 / 66.8 / 65.0 against 70.1 / 68.8 / 67.3 / 65.9,
  people 404 / 431 / 348 / 385 against 393 / 428 / 344 / 379, first army / first raid with three
  computer players 40,700 / 36,500 against 42,950 / 38,750 (earliest 29,450 / 25,400 both), with an
  idle human 50,000 / 51,800 against 45,200 / 50,000.

*The round as built* against today's computer player: every switch off (the game played against
today), today's computer player with `--rules happiness,food` (round 1), and this round's with
`--rules happiness,food`, `--rules happiness,food,hauling` and `--rules all` (with paid imports).
Besides the porters of the columns, 21 / 20 / 16 / 15 per nation with
`happiness,food`, 14 / 14 / 8 / 11 with h+f+hauling and 14 / 15 / 7 / 11 with `all` (the four
modes in the order of the table) are bush porters and crop pickers in group 51.

| run | people (median; halves) | area | fighters | towns | dead / stalled nations | h (hf) at the end; mean h of the town samples from 20,000, share below 50 | towns below 80 / 50 | open needs, % of town samples from 20,000 (tav / news / pol / tem / cul / own lux) | own luxury open, towns of 45..74 / 75+ | food short | births failed of tried | decay (hp) | criminals born / alive | gold | porters gang / outside | luxury works per town (completed / active) | farms per town (completed / active) | first army / first raid (median tick) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| idle human: off | 471 (med 487; 443 / 499) | 17,095 | 159 | 4.5 | 0 / 1 of 20 | 100 (47); 53.1, <50 0 % | 0.0 / 0.0 (hf 4.2 / 3.4) | 85 / 81 / 58 / 74 / 66 / 63 | 61 / 75 % | 73 % | 0 of 1,007 | 19 | 30 / 0.2 | 296,982 | 37 / 137 | 1.5 / 1.2 | 1.6 / 1.5 | 33,650 / 36,350 (earliest 18,500 / 17,750; never 7 / 6) |
| idle human: today, h+f | 398 (med 398; 392 / 404) | 14,637 | 113 | 4.5 | 0 / 3 of 20 | 65 (66); 66.3, <50 19 % | 4.2 / 0.8 | 41 / 36 / 16 / 41 / 37 / 62 | 86 / 82 % | 42 % | 1,647 of 2,345 | 13,439 | 72 / 4.8 | 57,611 | 46 / 68 | 1.3 / 1.0 | 5.4 / 5.3 | 49,550 / 41,750 (earliest 22,550 / 22,100; never 6 / 6) |
| idle human: **round 2, h+f** | 389 (med 371; 391 / 386) | 14,791 | 102 | 4.6 | 0 / 2 of 20 | 67 (67); 71.1, <50 10 % | 4.2 / 0.8 | 37 / 33 / 13 / 37 / 32 / 55 | 77 / 63 % | 27 % | 1,490 of 2,212 | 9,262 | 75 / 3.3 | 55,198 | 44 / 58 | 1.7 / 1.4 | 4.6 / 4.5 | 40,100 / 35,300 (earliest 31,850 / 24,050; never 8 / 8) |
| idle human: **round 2, h+f+hauling** | 404 (med 391; 401 / 407) | 15,266 | 119 | 4.8 | 0 / 1 of 20 | 67 (67); 69.7, <50 12 % | 4.3 / 0.8 | 38 / 32 / 10 / 41 / 38 / 53 | 75 / 59 % | 32 % | 1,524 of 2,256 | 7,521 | 76 / 2.9 | 74,386 | 0 / 97 | 1.8 / 1.5 | 4.7 / 4.6 | 50,000 / 51,800 (earliest 29,900 / 23,900; never 6 / 6) |
| idle human: round 2, all | 406 (med 387; 401 / 411) | 15,396 | 121 | 4.7 | 0 / 1 of 20 | 66 (67); 69.4, <50 13 % | 4.3 / 0.8 | 37 / 31 / 10 / 41 / 40 / 54 | 75 / 62 % | 33 % | 1,538 of 2,270 | 7,810 | 76 / 2.4 | 73,146 | 0 / 98 | 1.8 / 1.4 | 4.7 / 4.6 | 50,000 / 51,800 (earliest 29,900 / 23,900; never 6 / 6) |
| idle human, peace: off | 529 (med 531; 547 / 512) | 18,078 | 209 | 5.5 | 0 / 0 of 20 | 100 (48); 54.6, <50 0 % | 0.0 / 0.0 (hf 5.0 / 4.0) | 81 / 80 / 55 / 74 / 65 / 57 | 56 / 64 % | 70 % | 0 of 514 | 1 | 13 / 0.1 | 400,481 | 42 / 95 | 1.5 / 1.4 | 1.6 / 1.6 | - / - (earliest - / -; never 20 / 20) |
| idle human, peace: today, h+f | 407 (med 405; 399 / 415) | 15,328 | 132 | 5.2 | 0 / 0 of 20 | 68 (69); 68.4, <50 15 % | 4.6 / 0.8 | 37 / 32 / 14 / 41 / 32 / 64 | 82 / 77 % | 36 % | 955 of 1,400 | 12,425 | 46 / 4.0 | 69,418 | 44 / 39 | 1.3 / 1.2 | 5.1 / 5.0 | - / - (earliest - / -; never 20 / 20) |
| idle human, peace: **round 2, h+f** | 416 (med 407; 428 / 403) | 15,311 | 127 | 5.1 | 0 / 0 of 20 | 67 (67); 70.2, <50 11 % | 4.3 / 0.8 | 32 / 27 / 8 / 37 / 35 / 54 | 78 / 64 % | 31 % | 916 of 1,379 | 9,765 | 48 / 4.8 | 66,401 | 39 / 43 | 1.7 / 1.6 | 4.0 / 4.0 | - / - (earliest - / -; never 20 / 20) |
| idle human, peace: **round 2, h+f+hauling** | 431 (med 418; 431 / 431) | 15,058 | 136 | 5.0 | 0 / 0 of 20 | 66 (66); 69.1, <50 13 % | 4.3 / 1.1 | 35 / 31 / 11 / 46 / 37 / 57 | 75 / 62 % | 32 % | 967 of 1,440 | 10,350 | 50 / 4.1 | 76,572 | 0 / 89 | 1.7 / 1.6 | 4.3 / 4.3 | - / - (earliest - / -; never 20 / 20) |
| idle human, peace: round 2, all | 438 (med 414; 438 / 437) | 15,504 | 139 | 5.2 | 0 / 0 of 20 | 63 (63); 68.3, <50 14 % | 4.5 / 1.4 | 36 / 31 / 11 / 46 / 36 / 58 | 75 / 64 % | 35 % | 1,027 of 1,513 | 11,382 | 52 / 5.1 | 80,451 | 0 / 91 | 1.6 / 1.5 | 4.1 / 4.1 | - / - (earliest - / -; never 20 / 20) |
| three computer players: off | 421 (med 410; 420 / 422) | 14,230 | 133 | 4.0 | 1 / 2 of 30 | 100 (48); 53.5, <50 0 % | 0.0 / 0.0 (hf 3.4 / 3.3) | 82 / 80 / 60 / 73 / 67 / 65 | 78 / 80 % | 72 % | 0 of 921 | 0 | 25 / 0.7 | 297,526 | 33 / 129 | 1.4 / 0.9 | 1.5 / 1.4 | 33,500 / 34,400 (earliest 17,900 / 17,000; never 7 / 6) |
| three computer players: today, h+f | 331 (med 325; 349 / 314) | 11,625 | 85 | 3.6 | 0 / 1 of 30 | 62 (63); 65.3, <50 21 % | 3.4 / 0.8 | 42 / 38 / 18 / 39 / 32 / 62 | 87 / 80 % | 44 % | 1,696 of 2,423 | 11,915 | 77 / 5.0 | 65,272 | 38 / 67 | 1.4 / 1.0 | 5.8 / 5.7 | 39,500 / 33,350 (earliest 22,850 / 19,850; never 7 / 8) |
| three computer players: **round 2, h+f** | 338 (med 344; 345 / 332) | 11,611 | 87 | 3.8 | 1 / 0 of 30 | 62 (62); 69.2, <50 13 % | 3.7 / 0.9 | 35 / 33 / 11 / 36 / 30 / 54 | 77 / 65 % | 32 % | 1,502 of 2,219 | 6,726 | 76 / 3.7 | 46,300 | 36 / 56 | 1.7 / 1.6 | 4.6 / 4.5 | 41,300 / 37,250 (earliest 28,100 / 22,700; never 9 / 8) |
| three computer players: **round 2, h+f+hauling** | 348 (med 316; 349 / 347) | 11,654 | 88 | 3.8 | 1 / 1 of 30 | 65 (65); 66.8, <50 15 % | 3.6 / 0.6 | 38 / 34 / 12 / 45 / 41 / 52 | 77 / 62 % | 40 % | 1,781 of 2,540 | 9,735 | 80 / 4.8 | 72,383 | 0 / 111 | 1.7 / 1.4 | 5.2 / 5.0 | 40,700 / 36,500 (earliest 29,450 / 25,400; never 8 / 7) |
| three computer players: round 2, all | 353 (med 333; 357 / 349) | 11,781 | 87 | 3.8 | 1 / 3 of 30 | 63 (64); 66.5, <50 16 % | 3.7 / 0.7 | 37 / 34 / 12 / 45 / 42 / 52 | 75 / 62 % | 41 % | 1,778 of 2,521 | 10,942 | 80 / 4.3 | 70,999 | 0 / 116 | 1.7 / 1.4 | 5.1 / 4.9 | 40,700 / 36,500 (earliest 29,450 / 25,400; never 8 / 7) |
| three computer players, peace: off | 451 (med 425; 462 / 439) | 15,286 | 181 | 4.7 | 0 / 0 of 30 | 100 (48); 53.8, <50 0 % | 0.0 / 0.0 (hf 4.1 / 3.5) | 80 / 78 / 56 / 73 / 63 / 61 | 64 / 74 % | 73 % | 0 of 439 | 0 | 11 / 0.8 | 318,131 | 34 / 87 | 1.2 / 1.1 | 1.4 / 1.4 | - / - (earliest - / -; never 30 / 30) |
| three computer players, peace: today, h+f | 383 (med 341; 382 / 383) | 12,568 | 121 | 4.6 | 0 / 2 of 30 | 62 (63); 64.2, <50 24 % | 4.2 / 1.3 | 43 / 37 / 18 / 40 / 27 / 64 | 89 / 82 % | 49 % | 1,120 of 1,554 | 14,842 | 46 / 6.2 | 92,340 | 37 / 55 | 1.2 / 1.1 | 4.3 / 4.3 | - / - (earliest - / -; never 30 / 30) |
| three computer players, peace: **round 2, h+f** | 382 (med 358; 400 / 364) | 12,257 | 119 | 4.6 | 0 / 0 of 30 | 62 (63); 66.6, <50 18 % | 4.4 / 1.4 | 35 / 33 / 11 / 38 / 33 / 59 | 80 / 73 % | 42 % | 1,052 of 1,483 | 10,705 | 46 / 5.8 | 92,230 | 33 / 47 | 1.4 / 1.3 | 3.7 / 3.6 | - / - (earliest - / -; never 30 / 30) |
| three computer players, peace: **round 2, h+f+hauling** | 385 (med 353; 384 / 387) | 13,010 | 122 | 4.7 | 0 / 0 of 30 | 59 (59); 65.0, <50 21 % | 4.4 / 1.6 | 40 / 35 / 13 / 47 / 34 / 55 | 82 / 59 % | 45 % | 1,108 of 1,548 | 13,033 | 48 / 6.1 | 92,876 | 0 / 80 | 1.4 / 1.2 | 3.9 / 3.9 | - / - (earliest - / -; never 30 / 30) |
| three computer players, peace: round 2, all | 385 (med 353; 388 / 381) | 12,950 | 122 | 4.7 | 0 / 0 of 30 | 58 (59); 65.0, <50 22 % | 4.3 / 1.8 | 40 / 36 / 13 / 47 / 35 / 55 | 80 / 62 % | 44 % | 1,105 of 1,551 | 12,659 | 48 / 6.8 | 92,419 | 0 / 79 | 1.4 / 1.3 | 3.9 / 3.9 | - / - (earliest - / -; never 30 / 30) |

*By town size* (as in round 1; the last value per band is the foreign luxuries, per luxury):

| mode, run | under 45 | 45..74 | 75 and more |
|---|---|---|---|
| idle human, off | 33 %: hf 74, food short 39 %, open 65 / 51 / 9 / 24 / 0 / 44 / 0 | 15 %: hf 49, food short 91 %, open 79 / 82 / 20 / 99 / 100 / 61 / 100 | 52 %: hf 41, food short 100 %, open 100 / 100 / 100 / 100 / 100 / 75 / 200 |
| idle human, today, h+f | 47 %: h 69, <80 79 %, food short 45 %, open 54 / 33 / 4 / 17 / 0 / 39 / 0 | 19 %: h 66, <80 99 %, food short 37 %, open 26 / 37 / 17 / 53 / 60 / 86 / 100 | 34 %: h 63, <80 100 %, food short 48 %, open 32 / 41 / 33 / 68 / 75 / 82 / 200 |
| idle human, round 2, h+f | 47 %: h 74, <80 73 %, food short 29 %, open 49 / 34 / 6 / 18 / 0 / 40 / 0 | 21 %: h 71, <80 93 %, food short 15 %, open 32 / 38 / 17 / 52 / 60 / 77 / 100 | 32 %: h 66, <80 100 %, food short 35 %, open 23 / 30 / 21 / 56 / 62 / 63 / 200 |
| idle human, round 2, h+f+hauling | 46 %: h 73, <80 72 %, food short 35 %, open 50 / 33 / 5 / 19 / 0 / 40 / 0 | 17 %: h 71, <80 91 %, food short 17 %, open 31 / 32 / 8 / 58 / 60 / 75 / 100 | 37 %: h 65, <80 100 %, food short 39 %, open 25 / 30 / 17 / 59 / 76 / 59 / 200 |
| idle human, peace, off | 35 %: hf 76, food short 32 %, open 60 / 50 / 5 / 27 / 0 / 47 / 0 | 14 %: hf 50, food short 89 %, open 69 / 82 / 23 / 99 / 100 / 56 / 100 | 51 %: hf 41, food short 100 %, open 99 / 100 / 100 / 100 / 100 / 64 / 200 |
| idle human, peace, today, h+f | 49 %: h 72, <80 74 %, food short 37 %, open 49 / 30 / 5 / 23 / 0 / 49 / 0 | 21 %: h 67, <80 99 %, food short 33 %, open 26 / 36 / 11 / 53 / 59 / 82 / 100 | 30 %: h 64, <80 100 %, food short 42 %, open 27 / 34 / 31 / 62 / 67 / 77 / 200 |
| idle human, peace, round 2, h+f | 48 %: h 73, <80 73 %, food short 34 %, open 47 / 33 / 4 / 20 / 0 / 39 / 0 | 18 %: h 72, <80 96 %, food short 15 %, open 26 / 30 / 12 / 57 / 64 / 78 / 100 | 34 %: h 66, <80 100 %, food short 39 %, open 13 / 17 / 12 / 51 / 70 / 64 / 200 |
| idle human, peace, round 2, h+f+hauling | 44 %: h 72, <80 70 %, food short 32 %, open 50 / 32 / 8 / 24 / 0 / 47 / 0 | 19 %: h 70, <80 95 %, food short 19 %, open 33 / 37 / 13 / 62 / 59 / 75 / 100 | 37 %: h 65, <80 100 %, food short 43 %, open 19 / 26 / 13 / 63 / 71 / 62 / 200 |
| three computer players, off | 33 %: hf 77, food short 34 %, open 55 / 46 / 9 / 18 / 0 / 35 / 0 | 14 %: hf 47, food short 93 %, open 79 / 87 / 26 / 100 / 100 / 78 / 100 | 53 %: hf 40, food short 100 %, open 100 / 99 / 100 / 100 / 100 / 80 / 200 |
| three computer players, today, h+f | 47 %: h 66, <80 82 %, food short 54 %, open 55 / 35 / 6 / 20 / 0 / 38 / 0 | 18 %: h 65, <80 97 %, food short 40 %, open 26 / 37 / 15 / 53 / 50 / 87 / 100 | 35 %: h 64, <80 100 %, food short 41 %, open 32 / 41 / 35 / 58 / 65 / 80 / 200 |
| three computer players, round 2, h+f | 49 %: h 70, <80 77 %, food short 42 %, open 47 / 35 / 6 / 18 / 0 / 38 / 0 | 17 %: h 73, <80 96 %, food short 10 %, open 25 / 40 / 9 / 55 / 53 / 77 / 100 | 35 %: h 66, <80 100 %, food short 34 %, open 24 / 26 / 20 / 53 / 60 / 65 / 199 |
| three computer players, round 2, h+f+hauling | 44 %: h 68, <80 82 %, food short 50 %, open 51 / 35 / 8 / 21 / 0 / 34 / 0 | 16 %: h 70, <80 93 %, food short 21 %, open 33 / 40 / 13 / 58 / 62 / 77 / 100 | 40 %: h 64, <80 100 %, food short 43 %, open 27 / 31 / 16 / 65 / 79 / 62 / 199 |
| three computer players, peace, off | 37 %: hf 74, food short 41 %, open 58 / 48 / 10 / 28 / 0 / 43 / 0 | 14 %: hf 48, food short 92 %, open 67 / 80 / 23 / 100 / 100 / 64 / 100 | 49 %: hf 40, food short 100 %, open 99 / 100 / 100 / 100 / 100 / 74 / 200 |
| three computer players, peace, today, h+f | 49 %: h 66, <80 82 %, food short 57 %, open 51 / 34 / 6 / 22 / 0 / 42 / 0 | 20 %: h 65, <80 96 %, food short 45 %, open 30 / 34 / 11 / 51 / 44 / 89 / 100 | 31 %: h 62, <80 100 %, food short 49 %, open 38 / 43 / 43 / 63 / 59 / 82 / 200 |
| three computer players, peace, round 2, h+f | 48 %: h 68, <80 82 %, food short 49 %, open 47 / 36 / 7 / 23 / 0 / 41 / 0 | 18 %: h 70, <80 95 %, food short 21 %, open 25 / 35 / 10 / 56 / 60 / 80 / 100 | 34 %: h 63, <80 100 %, food short 48 %, open 23 / 28 / 16 / 50 / 66 / 73 / 199 |
| three computer players, peace, round 2, h+f+hauling | 46 %: h 65, <80 85 %, food short 56 %, open 53 / 35 / 10 / 25 / 0 / 41 / 0 | 20 %: h 68, <80 93 %, food short 28 %, open 33 / 40 / 10 / 60 / 61 / 82 / 99 | 34 %: h 63, <80 100 %, food short 47 %, open 26 / 33 / 18 / 69 / 66 / 59 / 199 |

*What round 2 reached* (the round with `--rules happiness,food,hauling` against today's computer
player with `--rules happiness,food`; the four modes in the order idle human / idle human with peace
/ three computer players / three computer players with peace):

- **Happiness**: the mean of the town samples from 20,000 ticks rises from 66.3 / 68.4 / 65.3 / 64.2
  to 69.7 / 69.1 / 66.8 / 65.0, the samples below 50 (every building decays) fall from 19 / 15 /
  21 / 24 % to 12 / 13 / 15 / 21 %, food is short in 32 / 32 / 40 / 45 % of the samples instead of
  42 / 36 / 44 / 49 %.
- **The own luxury**: open in 75 / 75 / 77 / 82 % of the samples of the towns of 45..74 (today 86 /
  82 / 87 / 89 %) and in 59 / 62 / 62 / 59 % of those of 75+ (82 / 77 / 80 / 82 %); 1.4..1.8 luxury
  works per town.
- **Not reached: towns below 80** stay at 3.6..4.4 per nation, as today (the ceiling of 83 / 77
  from 45 / 75 people while the foreign luxuries are open; 2.13).
- **People** 404 / 431 / 348 / 385 against today's 398 / 407 / 331 / 383 (+0..6 %; -14..-19 %
  against every switch off, round 1 -15..-23 %), 1 of 30 nations dead with three computer players
  (today none, every switch off 1). Fewer farms: 4.7 / 4.3 / 5.2 / 3.9 per town against 5.4 / 5.1 /
  5.8 / 4.3.
- **Gold** at the end 74,000 / 77,000 / 72,000 / 93,000 per nation against 58,000 / 69,000 / 65,000
  / 92,000 (every switch off: 297,000 / 400,000 / 298,000 / 318,000).
- **Criminals** alive (mean of the reports from 20,000 ticks) 3.7 / 4.0 / 4.3 / 4.4 against 3.8 /
  3.2 / 3.8 / 4.4: no change (increment 4).
- **Porters**: no gang; 80..111 porters per nation in group 0 and 8..14 in group 51 (bush porters
  and crop pickers); today 39..68 outside and 37..46 in the gang.
- **Early game: not earlier.** First army / first raid with three computer players at the median
  40,700 / 36,500 ticks against 33,500 / 34,400 with every switch off; raids before 25,000 / 30,000
  ticks by 0 / 2 of 30 nations against 9 / 9, the 10th percentile 30,350 against 17,150. With an idle
  human 50,000 / 51,800 against 33,650 / 36,350 (raids before 30,000: 1 of 20 against 6). With peace
  nobody attacks.
- **Without the hauling switch** (`--rules happiness,food`, the gang hauls; the crop pickers come
  from the idle trainees of group 0): happiness 71.1 / 70.2 / 69.2 / 66.6, below 50 10 / 11 / 13 /
  18 %, people 388 / 416 / 338 / 382, own luxury of the towns of 45..74 open 77 / 78 / 77 / 80 %,
  of 75+ 63 / 64 / 65 / 73 %. **With paid imports** (`all`): people 406 / 438 / 353 / 385, happiness
  within a point of h+f+hauling, gold within 4,000.
- **Stalled nations** (the tool's flag B: no new building for 20,000 ticks although wanted, while
  the map still has stone) stay at 0..3 of 30 in every row. An earlier build of the round had 7 with
  `--rules happiness,food` and three computer players: towns idle at the end on seeds where 3..27
  stones were left on the map (counted as X, "idle with the stone gone", where none was left), not
  stuck towns.

*What the next round should tackle* (ranked by what the measurements show):

0. **The research order for the own luxury.** The luxury works' invention is due from 22 people
   (2.8, round 2), but with the police invention first (increment 4, dropped) the works came 10,000
   ticks earlier and the own luxury of the towns of 45..74 was open in 63..70 % of their samples
   instead of 75..82 %: the works' prerequisites (shared with the police station's) arrive late.
   Researching the prerequisites of the due inventions, without bringing the raids earlier, is the
   first candidate.

1. **Money and the motivation slider.** Gold at the end is 19..29 % of the switches-off game's
   (the upkeep of the need buildings, farms and works), and from 45 people a town cannot pass 83 (77
   from 75) without the motivation bonus or foreign luxuries: towns below 80 stay at 3.4..4.6 per
   nation in every row with the human rules. The maintainer's last step-2 item (capped, with a
   gold floor for training); the bank earlier for its +50 % tax is a candidate too.
2. **Foreign trade**, once the foreign-luxury rule is decided (2.13 "Step 2: the maintainer's
   requirements").
3. **Repairs**: 12..21 % of the town samples are below 50, where every building decays (`economy.md`
   5.8); no computer routine repairs. A cap per town and towers first. Criminals: 3.7..4.4 alive per
   nation; police stations did not change that measurably, the police invention first did (and
   brought the raids earlier); the officers the stations wait for come from the school.
4. **The own luxury of the towns of 45..74** stays open in 75..82 % of their samples: a luxury
   unit takes 4 porter trips (2 crops and 1 wood to the works, the unit back) after the 2 that
   bring the crops in, and the works run in a minority of the samples. Candidates: the works' site
   next to the stores, crops kept per works by consumption, and more porters kept back from the
   training while the open transports pile up (under the hauling switch a town's haulers had no
   idle porter in 40..55 % of the samples, a probe of two seeds).
5. **Fog of war** (2.13 rows 10, 11, 24): a vision state per nation in the simulation.
6. The faster middle game of a larger porter gang (increment 1a) is there for the switches-off game
   if the maintainer wants it, with the military's start held back.

**Human rules, step 2, round 3: measured (December 2026, 2.13 "Step 2, round 3").** As in round 2:
`tools/ai-bench.ts --edition enhanced --rules ... --json --every 10000`, Normal, ten seeds (473942186
and 1..9), 120,000 ticks, free-play menu defaults; means per computer nation (20 with an idle human,
30 with three computer players); h+f = `--rules happiness,food`, h+f+hauling = `--rules
happiness,food,hauling`. **round 2** = the tree before this round, re-measured with the tool's new
columns; every column the round-2 tables have came out identical to them (e.g. three computer
players, h+f+hauling: 348 people, mean h 66.8, 15 % below 50, own luxury open 77 / 62 %, food short
40 %, first army / raid 40,700 / 36,500). The columns of the tables below: people (the median nation,
the two halves of the seeds); the mean h of the 50-tick town samples from 20,000 ticks on with their
shares below 80 and 50; the own luxury open in the samples of the towns of 45..74 and 75 or more
people; food short (all samples); hit points builders gave back to completed buildings, with the
builder-ticks on builder jobs at completed buildings (this includes the walk to the door after every
completion, `units-and-jobs.md` 6.4.1: 5,000..6,000 per nation in a game without any repair); decay
(hit points lost); the towns' condition at the end (`economy.md` 5.8, hit points in percent of the
maximum) with the completed buildings per nation below half their hit points; dead / stalled
nations; first army / first raid (the median nation's tick); the nations that raided before 25,000 /
30,000 ticks (and launched an army before 30,000); luxury works per town; the luxury works'
invention (median tick); gold at the end.

*The noise.* Round 2 measured the noise by the halves of the seeds and by two builds that differed
by one line. This round adds an **A/A run**: the round-2 tree with one extra rand() drawn in the
first 60 ticks under the happiness switch, nothing else changed. Its differences to round 2 are what
two builds playing the same rules differ by on these ten seeds:

| run | people (median; halves) | mean h from 20k, <80, <50 | own lux open 45..74 / 75+ | food short | hp repaired (builder-ticks at completed buildings) | decay hp | condition at end (bld <50 %) | dead / stalled | first army / raid (median) | raids <25k / <30k (armies <30k) | lux works / town | luxury invention (median) | gold |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| idle human: round 2 | 404 (med 391; 401 / 406) | 69.7, <80 85 %, <50 12 % | 75 / 59 % | 32 % | 31 (5,985) | 7,521 | 93 % (2.5) | 0 / 1 of 20 | 50,000 / 51,800 | 1 / 1 (1) | 1.8 | 12,500 | 74,386 |
| idle human: A/A (one rand() more) | 410 (med 386; 408 / 413) | 69.5, <80 86 %, <50 12 % | 70 / 57 % | 32 % | 1 (5,882) | 7,313 | 92 % (1.4) | 0 / 0 of 20 | 43,400 / 41,300 | 1 / 2 (1) | 1.7 | 12,550 | 68,481 |
| idle human, peace: round 2 | 431 (med 418; 431 / 431) | 69.1, <80 86 %, <50 13 % | 75 / 62 % | 32 % | 0 (5,512) | 10,350 | 91 % (4.4) | 0 / 0 of 20 | - / - | 0 / 0 (0) | 1.7 | 12,500 | 76,572 |
| idle human, peace: A/A (one rand() more) | 422 (med 425; 435 / 409) | 69.6, <80 85 %, <50 12 % | 56 / 57 % | 33 % | 0 (5,665) | 12,816 | 89 % (6.3) | 0 / 0 of 20 | - / - | 0 / 0 (0) | 1.6 | 12,500 | 73,975 |
| three computer players: round 2 | 348 (med 316; 349 / 347) | 66.8, <80 91 %, <50 15 % | 77 / 62 % | 40 % | 13 (5,405) | 9,735 | 90 % (4.2) | 1 / 1 of 30 | 40,700 / 36,500 | 0 / 2 (1) | 1.7 | 12,550 | 72,383 |
| three computer players: A/A (one rand() more) | 308 (med 274; 321 / 295) | 66.5, <80 89 %, <50 18 % | 74 / 62 % | 40 % | 15 (4,890) | 10,353 | 89 % (3.4) | 3 / 2 of 30 | 45,050 / 36,950 | 0 / 0 (0) | 1.6 | 12,550 | 52,435 |
| three computer players, peace: round 2 | 385 (med 353; 384 / 387) | 65.0, <80 92 %, <50 21 % | 82 / 59 % | 45 % | 0 (4,932) | 13,033 | 86 % (10.3) | 0 / 0 of 30 | - / - | 0 / 0 (0) | 1.4 | 12,500 | 92,876 |
| three computer players, peace: A/A (one rand() more) | 380 (med 356; 400 / 361) | 65.9, <80 89 %, <50 20 % | 70 / 69 % | 43 % | 0 (4,858) | 12,808 | 88 % (8.8) | 0 / 0 of 30 | - / - | 0 / 0 (0) | 1.4 | 12,600 | 86,541 |

So on ten seeds: up to 12 % in people (the mean; one war outcome moves it, the medians move by up to
13 %), up to 0.9 in the mean h, up to 3 points in the share below 50, **up to 19 points in the own
luxury's open share of the towns of 45..74** and 10 of those of 75+, up to 2 points in food short,
1 against 3 dead nations, up to 11,000 ticks in the median first raid with an idle human. A change has
to beat these to count; differences of that size are reported as within the noise.

*Off is unchanged.* Every part of this round acts only while the happiness switch is on, the
variant bits only while set. The 40 benchmark runs with every switch off (four modes, ten seeds,
120,000 ticks) print the same JSON lines as round 2's tree, the world hash at every report included,
40 of 40 (both trees with the new tool). The world hashes at 10,000, 20,000 and 30,000 ticks of
free-play worlds without the benchmark (Classic and Enhanced, an idle human and three computer
players, seeds 473942186, 1, 2, the Enhanced three-computer worlds also with `--peace 120000`; with no
switch, with the food switch, with the imports switch and with both; Classic worlds also given every
bit, the variant bits included) are identical to round 2's, 66 of 66. The off paths call none of the
new routines, so they draw no rand() and change no state.

*Increment 0: the cleanup* (2.13 "Step 2, round 3", 0), on round 2. The food gift's reading changes
nothing under the food switch; the officer rule's removal changed 15 of the 80 runs with h+f+hauling
and h+f, all in the two modes with wars (where a station loses its officer when his arrest job is
destroyed), none before 30,000 ticks (the first report that differs: 40,000 in two runs, 60,000..110,000
in the others); the peace modes and every switches-off run are identical:

| run | people (median; halves) | mean h from 20k, <80, <50 | own lux open 45..74 / 75+ | food short | hp repaired (builder-ticks at completed buildings) | decay hp | condition at end (bld <50 %) | dead / stalled | first army / raid (median) | raids <25k / <30k (armies <30k) | lux works / town | luxury invention (median) | gold |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| idle human, h+f+hauling: round 2 | 404 (med 391; 401 / 406) | 69.7, <80 85 %, <50 12 % | 75 / 59 % | 32 % | 31 (5,985) | 7,521 | 93 % (2.5) | 0 / 1 of 20 | 50,000 / 51,800 | 1 / 1 (1) | 1.8 | 12,500 | 74,386 |
| idle human, h+f+hauling: cleanup | 404 (med 391; 401 / 407) | 69.6, <80 86 %, <50 12 % | 77 / 60 % | 33 % | 24 (5,848) | 7,514 | 93 % (2.3) | 0 / 1 of 20 | 50,000 / 51,800 | 1 / 1 (1) | 1.7 | 12,500 | 74,142 |
| idle human, h+f: round 2 | 388 (med 371; 391 / 386) | 71.1, <80 86 %, <50 10 % | 77 / 63 % | 27 % | 75 (6,198) | 9,262 | 90 % (4.9) | 0 / 2 of 20 | 40,100 / 35,300 | 1 / 3 (0) | 1.7 | 12,300 | 55,198 |
| idle human, h+f: cleanup | 376 (med 371; 373 / 378) | 71.4, <80 85 %, <50 10 % | 79 / 62 % | 25 % | 55 (6,110) | 9,096 | 90 % (4.8) | 0 / 2 of 20 | 40,100 / 35,300 | 1 / 3 (0) | 1.7 | 12,300 | 49,356 |
| idle human, peace, h+f+hauling: round 2 | 431 (med 418; 431 / 431) | 69.1, <80 86 %, <50 13 % | 75 / 62 % | 32 % | 0 (5,512) | 10,350 | 91 % (4.4) | 0 / 0 of 20 | - / - | 0 / 0 (0) | 1.7 | 12,500 | 76,572 |
| idle human, peace, h+f+hauling: cleanup | 431 (med 418; 431 / 431) | 69.1, <80 86 %, <50 13 % | 75 / 62 % | 32 % | 0 (5,512) | 10,350 | 91 % (4.4) | 0 / 0 of 20 | - / - | 0 / 0 (0) | 1.7 | 12,500 | 76,572 |
| idle human, peace, h+f: round 2 | 416 (med 407; 428 / 403) | 70.2, <80 86 %, <50 11 % | 78 / 64 % | 31 % | 0 (5,358) | 9,765 | 92 % (3.9) | 0 / 0 of 20 | - / - | 0 / 0 (0) | 1.7 | 12,400 | 66,401 |
| idle human, peace, h+f: cleanup | 416 (med 407; 428 / 403) | 70.2, <80 86 %, <50 11 % | 78 / 64 % | 31 % | 0 (5,358) | 9,765 | 92 % (3.9) | 0 / 0 of 20 | - / - | 0 / 0 (0) | 1.7 | 12,400 | 66,401 |
| three computer players, h+f+hauling: round 2 | 348 (med 316; 349 / 347) | 66.8, <80 91 %, <50 15 % | 77 / 62 % | 40 % | 13 (5,405) | 9,735 | 90 % (4.2) | 1 / 1 of 30 | 40,700 / 36,500 | 0 / 2 (1) | 1.7 | 12,550 | 72,383 |
| three computer players, h+f+hauling: cleanup | 349 (med 323; 357 / 341) | 67.2, <80 90 %, <50 15 % | 77 / 60 % | 39 % | 11 (5,593) | 9,647 | 90 % (4.3) | 1 / 2 of 30 | 39,650 / 36,500 | 0 / 2 (1) | 1.7 | 12,550 | 69,382 |
| three computer players, h+f: round 2 | 338 (med 344; 345 / 332) | 69.2, <80 88 %, <50 13 % | 77 / 65 % | 32 % | 37 (5,142) | 6,726 | 91 % (3.9) | 1 / 0 of 30 | 41,300 / 37,250 | 1 / 3 (1) | 1.7 | 12,450 | 46,300 |
| three computer players, h+f: cleanup | 340 (med 339; 339 / 341) | 68.8, <80 88 %, <50 14 % | 78 / 67 % | 34 % | 33 (5,115) | 7,050 | 90 % (3.9) | 1 / 1 of 30 | 41,000 / 37,250 | 1 / 3 (1) | 1.6 | 12,450 | 48,994 |
| three computer players, peace, h+f+hauling: round 2 | 385 (med 353; 384 / 387) | 65.0, <80 92 %, <50 21 % | 82 / 59 % | 45 % | 0 (4,932) | 13,033 | 86 % (10.3) | 0 / 0 of 30 | - / - | 0 / 0 (0) | 1.4 | 12,500 | 92,876 |
| three computer players, peace, h+f+hauling: cleanup | 385 (med 353; 384 / 387) | 65.0, <80 92 %, <50 21 % | 82 / 59 % | 45 % | 0 (4,932) | 13,033 | 86 % (10.3) | 0 / 0 of 30 | - / - | 0 / 0 (0) | 1.4 | 12,500 | 92,876 |
| three computer players, peace, h+f: round 2 | 382 (med 358; 400 / 364) | 66.6, <80 90 %, <50 18 % | 80 / 73 % | 42 % | 0 (4,797) | 10,705 | 90 % (6.2) | 0 / 0 of 30 | - / - | 0 / 0 (0) | 1.4 | 12,500 | 92,230 |
| three computer players, peace, h+f: cleanup | 382 (med 358; 400 / 364) | 66.6, <80 90 %, <50 18 % | 80 / 73 % | 42 % | 0 (4,797) | 10,705 | 90 % (6.2) | 0 / 0 of 30 | - / - | 0 / 0 (0) | 1.4 | 12,500 | 92,230 |

*The own luxury.*

**The research order is not what holds the works back.** Under the human rules the works' invention
is complete at a median 12,500 ticks (switches off: 20,400..20,950) and the barracks' at
17,850..19,050 (switches off: 11,750..11,900; the four modes, h+f+hauling): round 1's research order
(the works due from 22 people, 2.8) already puts the works' prerequisites (the embassy, writing and
the market, which the barracks needs too; the farm) ahead of the military's. The largest town of a
nation reaches 30 people at about 11,000..13,000 ticks. A probe of the round-2 tree (seeds 1..3,
three computer players with and without peace and the idle human, the first 60,000 ticks) found the
nations' first completed works at 36,000..58,000 ticks, 23,000..45,000 ticks after the invention, and
5 of 27 nations without one at 60,000 ticks. Of the samples of towns of 25 or more people that had
the invention and no works, the budget (`affordable`) refused the works' upkeep (25 a round) in
40..92 % (63..92 % in seven of the nine runs; the works is then not even queued), and in nearly all of
those it had no room for a farm's 15 either (that fitted in at most 2 % of them): the nation's upkeep
stood at the budget's limit, and whichever want came first when the income grew took the room. The
rest: the works' goods not in stock (the build menu's state 3; the original queues
only with the goods there) and the placement gate (sites above builders). The research order was
left as it is.

**Where the open share comes from** (a probe: round 2, the A/A run and three variants, the two peace
modes, seeds 1..4, the 50-tick samples from 20,000 ticks on; "got of asked" = luxury units arriving in
the stores of the towns of the band, against what their consumption asked for, `economy.md` 5.2;
"works running" = completed works with a run under way):

| tree | 45..74: no works / works, store empty / stock, need still open / closed | got of asked | works running | 75+: no works / store empty / stock, open / closed | got of asked |
|---|---|---|---|---|---|
| round 2 | 31 % / 34 % / 9 % / 27 % | 40 % | 28 % | 11 % / 40 % / 7 % / 42 % | 51 % |
| A/A | 35 % / 35 % / 9 % / 21 % | 35 % | 23 % | 12 % / 44 % / 8 % / 36 % | 46 % |
| deliveries (kept) | 30 % / 30 % / 6 % / 34 % | 47 % | 30 % | 15 % / 39 % / 8 % / 39 % | 49 % |
| first works regardless of the budget | 6 % / 42 % / 11 % / 42 % | 56 % | 29 % | 0 % / 46 % / 6 % / 47 % | 52 % |
| reservation | 26 % / 38 % / 6 % / 30 % | 38 % | 24 % | 9 % / 52 % / 10 % / 29 % | 40 % |

In round 2 a third of the samples of the towns of 45..74 had no completed works, a third had works and
an empty store, and in about a tenth the luxury was in stock but the need still open (it closes only
at the next population change, `economy.md` 5.4, which no supply can change); the units arriving
covered 40 % of the consumption, the works ran in 28 % of the samples. So both the missing works and
the supply count.

**The variants** (h+f+hauling; on round 2 with the cleanup, so each differs from the round-2 rows by
its own part and the noise):

| run | people (median; halves) | mean h from 20k, <80, <50 | own lux open 45..74 / 75+ | food short | hp repaired (builder-ticks at completed buildings) | decay hp | condition at end (bld <50 %) | dead / stalled | first army / raid (median) | raids <25k / <30k (armies <30k) | lux works / town | luxury invention (median) | gold |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| idle human: round 2 | 404 (med 391; 401 / 406) | 69.7, <80 85 %, <50 12 % | 75 / 59 % | 32 % | 31 (5,985) | 7,521 | 93 % (2.5) | 0 / 1 of 20 | 50,000 / 51,800 | 1 / 1 (1) | 1.8 | 12,500 | 74,386 |
| idle human: first works regardless of the budget | 381 (med 365; 367 / 395) | 68.7, <80 85 %, <50 14 % | 74 / 56 % | 36 % | 27 (6,078) | 12,552 | 89 % (11.8) | 1 / 0 of 20 | 41,000 / 38,900 | 0 / 0 (0) | 1.7 | 12,450 | 51,920 |
| idle human: the same from 40 people | 408 (med 413; 413 / 403) | 68.8, <80 88 %, <50 14 % | 70 / 55 % | 34 % | 11 (5,835) | 11,109 | 89 % (9.9) | 0 / 2 of 20 | 45,200 / 48,500 | 0 / 0 (0) | 1.7 | 12,500 | 70,362 |
| idle human: reservation | 390 (med 419; 422 / 358) | 69.1, <80 86 %, <50 12 % | 60 / 64 % | 33 % | 15 (5,830) | 11,846 | 90 % (2.4) | 1 / 1 of 20 | 48,950 / 48,800 | 0 / 0 (1) | 1.7 | 12,450 | 62,211 |
| idle human: first works + deliveries | 403 (med 407; 419 / 387) | 69.3, <80 84 %, <50 14 % | 58 / 57 % | 35 % | 22 (6,078) | 11,548 | 90 % (5.5) | 0 / 2 of 20 | 41,600 / 45,050 | 0 / 0 (0) | 1.8 | 12,450 | 44,236 |
| idle human: **deliveries** (kept) | 401 (med 390; 391 / 410) | 69.9, <80 86 %, <50 11 % | 59 / 62 % | 32 % | 24 (6,140) | 7,691 | 93 % (2.2) | 0 / 2 of 20 | 55,700 / 52,100 | 1 / 1 (1) | 1.7 | 12,500 | 80,730 |
| idle human, peace: round 2 | 431 (med 418; 431 / 431) | 69.1, <80 86 %, <50 13 % | 75 / 62 % | 32 % | 0 (5,512) | 10,350 | 91 % (4.4) | 0 / 0 of 20 | - / - | 0 / 0 (0) | 1.7 | 12,500 | 76,572 |
| idle human, peace: first works regardless of the budget | 434 (med 429; 436 / 432) | 67.8, <80 86 %, <50 17 % | 61 / 65 % | 38 % | 0 (5,692) | 11,656 | 91 % (3.2) | 0 / 0 of 20 | - / - | 0 / 0 (0) | 1.5 | 12,500 | 68,547 |
| idle human, peace: the same from 40 people | 422 (med 410; 402 / 442) | 69.1, <80 85 %, <50 14 % | 65 / 60 % | 33 % | 0 (5,280) | 12,704 | 90 % (6.0) | 0 / 0 of 20 | - / - | 0 / 0 (0) | 1.7 | 12,500 | 63,199 |
| idle human, peace: reservation | 433 (med 449; 433 / 433) | 67.8, <80 87 %, <50 15 % | 73 / 64 % | 37 % | 0 (5,410) | 16,377 | 86 % (13.7) | 0 / 0 of 20 | - / - | 0 / 0 (0) | 1.5 | 12,500 | 80,729 |
| idle human, peace: first works + deliveries | 423 (med 414; 438 / 407) | 68.9, <80 85 %, <50 14 % | 51 / 55 % | 34 % | 0 (5,652) | 16,122 | 85 % (13.5) | 0 / 1 of 20 | - / - | 0 / 0 (0) | 1.6 | 12,500 | 43,225 |
| idle human, peace: **deliveries** (kept) | 420 (med 404; 430 / 410) | 69.7, <80 84 %, <50 13 % | 58 / 55 % | 31 % | 0 (5,498) | 12,822 | 88 % (7.2) | 0 / 0 of 20 | - / - | 0 / 0 (0) | 1.6 | 12,500 | 56,712 |
| three computer players: round 2 | 348 (med 316; 349 / 347) | 66.8, <80 91 %, <50 15 % | 77 / 62 % | 40 % | 13 (5,405) | 9,735 | 90 % (4.2) | 1 / 1 of 30 | 40,700 / 36,500 | 0 / 2 (1) | 1.7 | 12,550 | 72,383 |
| three computer players: first works regardless of the budget | 312 (med 306; 305 / 320) | 65.2, <80 92 %, <50 20 % | 72 / 66 % | 44 % | 9 (5,030) | 13,165 | 87 % (9.8) | 2 / 2 of 30 | 35,450 / 35,150 | 0 / 5 (2) | 1.7 | 12,550 | 62,677 |
| three computer players: the same from 40 people | 325 (med 342; 326 / 324) | 65.7, <80 91 %, <50 20 % | 75 / 65 % | 43 % | 11 (4,903) | 13,520 | 87 % (9.7) | 3 / 2 of 30 | 38,000 / 35,150 | 0 / 3 (1) | 1.7 | 12,550 | 60,330 |
| three computer players: reservation | 316 (med 339; 308 / 323) | 67.0, <80 90 %, <50 17 % | 71 / 56 % | 38 % | 18 (5,072) | 9,556 | 90 % (6.3) | 3 / 2 of 30 | 41,000 / 39,200 | 1 / 5 (2) | 1.7 | 12,550 | 60,176 |
| three computer players: first works + deliveries | 314 (med 321; 312 / 316) | 66.4, <80 90 %, <50 18 % | 60 / 56 % | 42 % | 35 (5,350) | 10,303 | 88 % (6.7) | 2 / 4 of 30 | 41,000 / 35,600 | 0 / 4 (3) | 1.8 | 12,550 | 48,281 |
| three computer players: **deliveries** (kept) | 340 (med 329; 358 / 322) | 67.0, <80 91 %, <50 16 % | 74 / 56 % | 40 % | 27 (5,413) | 11,099 | 89 % (7.3) | 2 / 1 of 30 | 40,700 / 36,500 | 0 / 2 (1) | 1.7 | 12,550 | 65,969 |
| three computer players, peace: round 2 | 385 (med 353; 384 / 387) | 65.0, <80 92 %, <50 21 % | 82 / 59 % | 45 % | 0 (4,932) | 13,033 | 86 % (10.3) | 0 / 0 of 30 | - / - | 0 / 0 (0) | 1.4 | 12,500 | 92,876 |
| three computer players, peace: first works regardless of the budget | 360 (med 355; 366 / 354) | 62.7, <80 93 %, <50 25 % | 73 / 66 % | 49 % | 0 (4,640) | 17,701 | 78 % (19.9) | 0 / 2 of 30 | - / - | 0 / 0 (0) | 1.6 | 12,550 | 72,656 |
| three computer players, peace: the same from 40 people | 372 (med 377; 367 / 376) | 65.9, <80 89 %, <50 20 % | 75 / 59 % | 42 % | 0 (4,627) | 12,315 | 87 % (7.8) | 0 / 0 of 30 | - / - | 0 / 0 (0) | 1.5 | 12,500 | 98,858 |
| three computer players, peace: reservation | 366 (med 371; 382 / 350) | 66.4, <80 90 %, <50 18 % | 72 / 53 % | 40 % | 0 (4,758) | 11,489 | 87 % (8.9) | 0 / 0 of 30 | - / - | 0 / 0 (0) | 1.7 | 12,550 | 81,792 |
| three computer players, peace: first works + deliveries | 370 (med 374; 376 / 364) | 64.0, <80 90 %, <50 24 % | 62 / 62 % | 47 % | 0 (4,762) | 15,461 | 83 % (12.5) | 0 / 1 of 30 | - / - | 0 / 0 (0) | 1.5 | 12,550 | 66,861 |
| three computer players, peace: **deliveries** (kept) | 376 (med 359; 375 / 377) | 66.4, <80 88 %, <50 20 % | 68 / 53 % | 40 % | 0 (4,842) | 12,361 | 86 % (10.7) | 0 / 3 of 30 | - / - | 0 / 0 (0) | 1.6 | 12,500 | 77,947 |

- **A town's first works regardless of the budget** (from 25 people, its upkeep coming out of the
  research slider, which takes the surplus, ai-town `sliders`) removes most of the towns without a
  works (6 % of the samples of 45..74 instead of 31 %) and closes the own luxury of that band more
  often (42 % instead of 27 %), but it costs: people 6..10 % fewer in three modes, the mean h 1.0..2.3
  points lower, food short 4..6 points more often, decay up by 13..67 %, and the own luxury of the
  towns of 75+ open more often in three modes. The works takes 2 crops, 8 food, per unit, and its crops are kept
  ahead of the food ring's (2.13 round 2): a town of 60 eats about 6 food a round in luxury beside its
  12 of food. **Dropped.** From 40 people only (where the first foreign luxury is near and the own
  luxury decides 77 against 83): smaller in both directions, within the noise. **Dropped.**
- **A reservation** (the first works within the budget, but while it does not fit, the town's cheaper
  budget wants wait): within the noise in every column (3 dead nations with three computer players is
  the A/A run's count too). **Dropped.**
- **First works and deliveries together**: the own luxury of the towns of 45..74 open in 51..62 % of
  their samples instead of 75..82 % (17..24 points, at the edge of the A/A spread), at the costs of the
  first works (mean h 0.2..1.0 lower, food short 2..3 points more, gold a third to two fifths lower). Not kept with
  the first works dropped; the candidate if the maintainer prefers the own luxury over food.
- **Deliveries** (kept): the units arriving in the stores of the towns of 45..74 cover 47 % of their
  consumption instead of 40 % (A/A: 35 %; on the seeds 10..19, on which nothing was chosen, 49 / 54 %
  against 38 / 43 % in the two peace modes, with the need closed in 40 / 40 % of the samples against
  26 / 30 %), the own luxury of those towns is open 3..17 points less often
  (59 / 58 / 74 / 68 % against 75 / 75 / 77 / 82 %, inside the A/A spread of 19), of 75+ 3..7 points
  less often in three modes; the mean h 0.2..1.4 higher, food short equal or lower (40 against 45 % with
  three computer players and peace); people within the noise (-1..-3 % in the means). The first army
  and raid unchanged with three computer players, later with an idle human. The three stalled nations
  with three computer players and peace are the three nations of one seed whose map had 3 stones left
  (the X case of round 2: idle at the end with the stone nearly gone, not stuck).

*Repairs* (2.13 "Step 2, round 3", 2), on round 2 with the cleanup (without the deliveries), h+f+hauling:

| run | people (median; halves) | mean h from 20k, <80, <50 | own lux open 45..74 / 75+ | food short | hp repaired (builder-ticks at completed buildings) | decay hp | condition at end (bld <50 %) | dead / stalled | first army / raid (median) | raids <25k / <30k (armies <30k) | lux works / town | luxury invention (median) | gold |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| idle human: round 2 | 404 (med 391; 401 / 406) | 69.7, <80 85 %, <50 12 % | 75 / 59 % | 32 % | 31 (5,985) | 7,521 | 93 % (2.5) | 0 / 1 of 20 | 50,000 / 51,800 | 1 / 1 (1) | 1.8 | 12,500 | 74,386 |
| idle human: **repairs** (on the cleanup) | 403 (med 391; 410 / 396) | 69.2, <80 85 %, <50 13 % | 76 / 55 % | 33 % | 2,065 (13,412) | 8,612 | 92 % (1.1) | 0 / 0 of 20 | 45,800 / 51,800 | 1 / 1 (1) | 1.7 | 12,500 | 76,842 |
| idle human, peace: round 2 | 431 (med 418; 431 / 431) | 69.1, <80 86 %, <50 13 % | 75 / 62 % | 32 % | 0 (5,512) | 10,350 | 91 % (4.4) | 0 / 0 of 20 | - / - | 0 / 0 (0) | 1.7 | 12,500 | 76,572 |
| idle human, peace: **repairs** (on the cleanup) | 432 (med 418; 434 / 431) | 69.1, <80 86 %, <50 13 % | 74 / 62 % | 32 % | 168 (6,208) | 10,413 | 91 % (4.4) | 0 / 0 of 20 | - / - | 0 / 0 (0) | 1.7 | 12,500 | 78,482 |
| three computer players: round 2 | 348 (med 316; 349 / 347) | 66.8, <80 91 %, <50 15 % | 77 / 62 % | 40 % | 13 (5,405) | 9,735 | 90 % (4.2) | 1 / 1 of 30 | 40,700 / 36,500 | 0 / 2 (1) | 1.7 | 12,550 | 72,383 |
| three computer players: **repairs** (on the cleanup) | 348 (med 319; 376 / 320) | 66.6, <80 91 %, <50 16 % | 79 / 59 % | 40 % | 3,255 (18,510) | 9,066 | 91 % (0.9) | 1 / 2 of 30 | 45,950 / 36,500 | 0 / 2 (1) | 1.9 | 12,550 | 77,877 |
| three computer players, peace: round 2 | 385 (med 353; 384 / 387) | 65.0, <80 92 %, <50 21 % | 82 / 59 % | 45 % | 0 (4,932) | 13,033 | 86 % (10.3) | 0 / 0 of 30 | - / - | 0 / 0 (0) | 1.4 | 12,500 | 92,876 |
| three computer players, peace: **repairs** (on the cleanup) | 386 (med 354; 391 / 381) | 65.2, <80 91 %, <50 21 % | 81 / 61 % | 45 % | 1,786 (11,332) | 12,801 | 89 % (7.8) | 0 / 0 of 30 | - / - | 0 / 0 (0) | 1.4 | 12,500 | 93,447 |

The builders gave back 170..3,300 hit points per nation over the run (decay took 8,600..12,800),
700..13,100 builder-ticks above the floor of the door walks: 1..11 % of one builder's time. (A first
build of the routine, which counted a builder on his walk to the door as repairing, measured
700..2,400 hit points and the same nothing elsewhere.) A probe of
the final tree (seeds 1 and 2, three computer players and the idle human with peace, every 50 ticks)
found a builder repairing in 1.3..3.3 % of the town samples, two at once in at most 0.1 %, never
outside an attack (9.5..10.3 % of the samples of the war mode were under attack), and a site waiting
for a builder while a builder repaired something other than the defence in none. Free builders are not what limits
it (a free builder with no site waiting in 34..58 % of the samples): decay is slow and stops at a
tenth, most damaged buildings hover just under the 75 % line (houses of 350 hit points at 262, two
lost per 600 ticks), and the cap takes them one at a time; 0.5..3.6 buildings per town stood below 75 %
in the samples. The condition at the end moved by -1..+3 points, the buildings below half their hit
points fell (0.9..7.8 per nation against 2.5..10.3); people, happiness, dead nations and the first
raids are within the noise.

*Tower repairs with every switch off* (an option the brief asked to measure, not built: repairs of
towers, outposts and town halls only, the defence first under attack, in the switches-off game;
the two modes with wars):

| run | people (median; halves) | mean h from 20k, <80, <50 | own lux open 45..74 / 75+ | food short | hp repaired (builder-ticks at completed buildings) | decay hp | condition at end (bld <50 %) | dead / stalled | first army / raid (median) | raids <25k / <30k (armies <30k) | lux works / town | luxury invention (median) | gold |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| three computer players, every switch off: round 2 | 421 (med 410; 420 / 422) | 53.5, <80 0 %, <50 0 % | 78 / 80 % | 72 % | 11 (5,387) | 0 | 98 % (1.6) | 1 / 2 of 30 | 33,500 / 34,400 | 9 / 9 (10) | 1.4 | 20,950 | 297,526 |
| three computer players, every switch off: + tower repairs (option, not built) | 396 (med 369; 381 / 410) | 53.8, <80 0 %, <50 0 % | 78 / 81 % | 71 % | 1,938 (13,315) | 0 | 99 % (0.5) | 1 / 3 of 30 | 33,500 / 23,450 | 12 / 13 (10) | 1.4 | 21,000 | 293,894 |
| idle human, every switch off: round 2 | 471 (med 487; 443 / 499) | 53.1, <80 0 %, <50 0 % | 61 / 75 % | 73 % | 6 (6,035) | 18 | 99 % (1.2) | 0 / 1 of 20 | 33,650 / 36,350 | 6 / 6 (5) | 1.5 | 20,400 | 296,982 |
| idle human, every switch off: + tower repairs (option, not built) | 500 (med 507; 489 / 511) | 53.1, <80 0 %, <50 0 % | 68 / 74 % | 72 % | 1,605 (13,445) | 3 | 99 % (0.6) | 0 / 0 of 20 | 35,150 / 34,100 | 5 / 5 (4) | 1.5 | 20,400 | 327,984 |

They give back 1,600..1,900 hit points per nation over a run, and show no gain beyond the noise: towns
lost 0.80 against 0.67 per nation with three computer players, 0.50 against 0.60 with an idle human;
the median first raid with three computer players came at 23,450 instead of 34,400 (the war timing
of the switches-off game moves with any change). Not recommended.

*The round as built* against round 2, with the same switches (h+f and h+f+hauling; the round:
the cleanup, the deliveries and the repairs):

| run | people (median; halves) | mean h from 20k, <80, <50 | own lux open 45..74 / 75+ | food short | hp repaired (builder-ticks at completed buildings) | decay hp | condition at end (bld <50 %) | dead / stalled | first army / raid (median) | raids <25k / <30k (armies <30k) | lux works / town | luxury invention (median) | gold |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| idle human, h+f: round 2 | 388 (med 371; 391 / 386) | 71.1, <80 86 %, <50 10 % | 77 / 63 % | 27 % | 75 (6,198) | 9,262 | 90 % (4.9) | 0 / 2 of 20 | 40,100 / 35,300 | 1 / 3 (0) | 1.7 | 12,300 | 55,198 |
| idle human, h+f: **round 3** | 388 (med 412; 382 / 393) | 70.8, <80 84 %, <50 11 % | 71 / 61 % | 28 % | 2,028 (13,855) | 8,646 | 93 % (2.5) | 0 / 2 of 20 | 40,100 / 35,300 | 1 / 3 (0) | 1.7 | 12,300 | 61,964 |
| idle human, h+f+hauling: round 2 | 404 (med 391; 401 / 406) | 69.7, <80 85 %, <50 12 % | 75 / 59 % | 32 % | 31 (5,985) | 7,521 | 93 % (2.5) | 0 / 1 of 20 | 50,000 / 51,800 | 1 / 1 (1) | 1.8 | 12,500 | 74,386 |
| idle human, h+f+hauling: **round 3** | 397 (med 375; 394 / 400) | 70.0, <80 85 %, <50 12 % | 61 / 58 % | 31 % | 1,549 (11,905) | 7,766 | 94 % (1.4) | 0 / 1 of 20 | 50,000 / 52,100 | 1 / 1 (1) | 1.7 | 12,500 | 83,808 |
| idle human, peace, h+f: round 2 | 416 (med 407; 428 / 403) | 70.2, <80 86 %, <50 11 % | 78 / 64 % | 31 % | 0 (5,358) | 9,765 | 92 % (3.9) | 0 / 0 of 20 | - / - | 0 / 0 (0) | 1.7 | 12,400 | 66,401 |
| idle human, peace, h+f: **round 3** | 416 (med 413; 428 / 404) | 70.6, <80 85 %, <50 11 % | 68 / 61 % | 29 % | 1,034 (9,210) | 9,309 | 93 % (0.9) | 0 / 0 of 20 | - / - | 0 / 0 (0) | 1.6 | 12,400 | 77,442 |
| idle human, peace, h+f+hauling: round 2 | 431 (med 418; 431 / 431) | 69.1, <80 86 %, <50 13 % | 75 / 62 % | 32 % | 0 (5,512) | 10,350 | 91 % (4.4) | 0 / 0 of 20 | - / - | 0 / 0 (0) | 1.7 | 12,500 | 76,572 |
| idle human, peace, h+f+hauling: **round 3** | 422 (med 408; 435 / 410) | 69.6, <80 85 %, <50 13 % | 61 / 55 % | 31 % | 948 (9,005) | 12,071 | 90 % (7.2) | 0 / 0 of 20 | - / - | 0 / 0 (0) | 1.7 | 12,500 | 56,820 |
| three computer players, h+f: round 2 | 338 (med 344; 345 / 332) | 69.2, <80 88 %, <50 13 % | 77 / 65 % | 32 % | 37 (5,142) | 6,726 | 91 % (3.9) | 1 / 0 of 30 | 41,300 / 37,250 | 1 / 3 (1) | 1.7 | 12,450 | 46,300 |
| three computer players, h+f: **round 3** | 321 (med 312; 315 / 326) | 69.8, <80 85 %, <50 12 % | 72 / 53 % | 32 % | 1,275 (9,773) | 9,377 | 89 % (4.8) | 1 / 3 of 30 | 40,850 / 38,000 | 1 / 3 (1) | 1.7 | 12,450 | 41,469 |
| three computer players, h+f+hauling: round 2 | 348 (med 316; 349 / 347) | 66.8, <80 91 %, <50 15 % | 77 / 62 % | 40 % | 13 (5,405) | 9,735 | 90 % (4.2) | 1 / 1 of 30 | 40,700 / 36,500 | 0 / 2 (1) | 1.7 | 12,550 | 72,383 |
| three computer players, h+f+hauling: **round 3** | 346 (med 333; 359 / 334) | 66.4, <80 91 %, <50 16 % | 69 / 59 % | 42 % | 2,695 (16,097) | 10,016 | 91 % (2.6) | 2 / 3 of 30 | 43,100 / 36,500 | 0 / 2 (1) | 1.7 | 12,550 | 69,890 |
| three computer players, peace, h+f: round 2 | 382 (med 358; 400 / 364) | 66.6, <80 90 %, <50 18 % | 80 / 73 % | 42 % | 0 (4,797) | 10,705 | 90 % (6.2) | 0 / 0 of 30 | - / - | 0 / 0 (0) | 1.4 | 12,500 | 92,230 |
| three computer players, peace, h+f: **round 3** | 395 (med 370; 417 / 373) | 67.4, <80 87 %, <50 17 % | 70 / 76 % | 41 % | 1,721 (11,383) | 10,632 | 92 % (3.8) | 0 / 0 of 30 | - / - | 0 / 0 (0) | 1.4 | 12,500 | 95,204 |
| three computer players, peace, h+f+hauling: round 2 | 385 (med 353; 384 / 387) | 65.0, <80 92 %, <50 21 % | 82 / 59 % | 45 % | 0 (4,932) | 13,033 | 86 % (10.3) | 0 / 0 of 30 | - / - | 0 / 0 (0) | 1.4 | 12,500 | 92,876 |
| three computer players, peace, h+f+hauling: **round 3** | 368 (med 359; 370 / 366) | 66.6, <80 88 %, <50 19 % | 66 / 53 % | 40 % | 1,073 (8,683) | 12,220 | 88 % (8.6) | 0 / 0 of 30 | - / - | 0 / 0 (0) | 1.5 | 12,500 | 72,898 |

- **Own luxury of the towns of 45..74** open in 61 / 61 / 69 / 66 % of their samples with
  h+f+hauling (round 2: 75 / 75 / 77 / 82 %) and 71 / 68 / 72 / 70 % with h+f (77 / 78 / 77 / 80 %):
  lower in all eight rows, by 5..16 points, but the A/A run of round 2's own tree came out 3..19 points
  below round 2 too (70 / 56 / 74 / 70 %); measured by the units arriving (47 % of the consumption
  against 40 %, A/A 35 %; confirmed on the seeds 10..19) the gain is real but small. **Of 75+**: 53..76 % against 59..73 %, lower
  in seven rows of eight (three computer players with peace, h+f: 76 against 73 %).
- **Happiness**: the mean of the town samples within -0.4..+1.6 of round 2, the share below 50 within
  -2..+1 points: no change beyond the noise. Food short within -5..+2 points.
- **Repairs**: 950..2,700 hit points given back per nation (round 2: none), the condition at the end
  within -2..+3 points, the buildings below half their hit points 0.9..8.6 per nation against
  2.5..10.3.
- **People** within the noise (-5..+3 %; the A/A spread is up to 12 %).
- **Dead / stalled nations**: with wars 2 / 3 of 30 (h+f+hauling) and 1 / 3 (h+f) against 1 / 1 and
  1 / 0; the A/A run of round 2's tree had 3 / 2. Every stall in these rows is a nation idle at the
  end of a map with 1..11 stones left (round 2's X case, counted as B while any stone is left), except
  one wood flag (h+f+hauling, three computer players, seed 2: a town of a nation of 541 people at wood
  0 for 5,000 ticks at the end, with 256 trees on the map; none of the 40 runs with the deliveries
  alone had one; the wood a woodcutter delivers to a works never passes through the store, so the
  flag may come from that).
- **Early game: not earlier.** First army / first raid at the median 43,100 / 36,500 (h+f+hauling)
  and 40,850 / 38,000 (h+f) with three computer players, against 40,700 / 36,500 and 41,300 / 37,250
  in round 2 and 33,500 / 34,400 with every switch off; raids before 25,000 / 30,000 ticks 0 / 2 and
  1 / 3 of 30 nations (round 2 the same; every switch off 9 / 9). With an idle human 50,000 / 52,100
  with h+f+hauling (round 2 50,000 / 51,800; every switch off 33,650 / 36,350); with h+f 40,100 /
  35,300 and raids before 30,000 ticks by 3 of 20 nations, the same as round 2 (its first raid with
  h+f was already 1,050 ticks before the switches-off game's; raids before 30,000 there 6 of 20).

*The foreign-luxury variants* (the maintainer's decision; 2.13 "Step 2, round 3", 3): round 3's
computer player with `--rules happiness,food,hauling` (C, the original rule), `...,foreignluxone` (A)
and `...,foreignluxnone` (B). The ceilings by `economy.md` 5.5 for a town with everything else in
order: C 83 from 45 people and 77 from 75; A 83 from 45 on; B 100.

| run | people (median; halves) | mean h from 20k, <80, <50 | own lux open 45..74 / 75+ | food short | hp repaired (builder-ticks at completed buildings) | decay hp | condition at end (bld <50 %) | dead / stalled | first army / raid (median) | raids <25k / <30k (armies <30k) | lux works / town | luxury invention (median) | gold |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| idle human: C (the original rule) | 397 (med 375; 394 / 400) | 70.0, <80 85 %, <50 12 % | 61 / 58 % | 31 % | 1,549 (11,905) | 7,766 | 94 % (1.4) | 0 / 1 of 20 | 50,000 / 52,100 | 1 / 1 (1) | 1.7 | 12,500 | 83,808 |
| idle human: A (one need) | 402 (med 416; 423 / 380) | 71.5, <80 79 %, <50 10 % | 55 / 55 % | 30 % | 1,756 (12,725) | 7,833 | 94 % (0.3) | 0 / 0 of 20 | 50,000 / 49,850 | 1 / 1 (1) | 1.8 | 12,500 | 78,569 |
| idle human: B (not counted) | 410 (med 390; 419 / 400) | 72.7, <80 73 %, <50 10 % | 62 / 56 % | 31 % | 2,345 (15,000) | 8,398 | 93 % (0.3) | 0 / 0 of 20 | 50,000 / 54,800 | 1 / 1 (0) | 1.7 | 12,500 | 59,889 |
| idle human, peace: C (the original rule) | 422 (med 408; 435 / 410) | 69.6, <80 85 %, <50 13 % | 61 / 55 % | 31 % | 948 (9,005) | 12,071 | 90 % (7.2) | 0 / 0 of 20 | - / - | 0 / 0 (0) | 1.7 | 12,500 | 56,820 |
| idle human, peace: A (one need) | 418 (med 405; 434 / 402) | 70.6, <80 81 %, <50 12 % | 60 / 55 % | 31 % | 1,387 (10,595) | 10,855 | 92 % (1.9) | 0 / 0 of 20 | - / - | 0 / 0 (0) | 1.6 | 12,500 | 60,754 |
| idle human, peace: B (not counted) | 417 (med 410; 428 / 406) | 72.5, <80 70 %, <50 12 % | 64 / 58 % | 32 % | 1,164 (9,395) | 14,248 | 89 % (10.4) | 0 / 0 of 20 | - / - | 0 / 0 (0) | 1.6 | 12,500 | 65,570 |
| three computer players: C (the original rule) | 346 (med 333; 359 / 334) | 66.4, <80 91 %, <50 16 % | 69 / 59 % | 42 % | 2,695 (16,097) | 10,016 | 91 % (2.6) | 2 / 3 of 30 | 43,100 / 36,500 | 0 / 2 (1) | 1.7 | 12,550 | 69,890 |
| three computer players: A (one need) | 332 (med 342; 357 / 307) | 67.9, <80 85 %, <50 16 % | 66 / 58 % | 39 % | 2,198 (14,190) | 9,539 | 92 % (1.8) | 2 / 3 of 30 | 42,500 / 36,500 | 0 / 2 (1) | 1.7 | 12,550 | 57,467 |
| three computer players: B (not counted) | 325 (med 326; 327 / 324) | 68.7, <80 80 %, <50 16 % | 74 / 59 % | 42 % | 1,522 (11,702) | 10,200 | 89 % (5.5) | 2 / 4 of 30 | 37,400 / 38,450 | 1 / 2 (0) | 1.6 | 12,550 | 68,549 |
| three computer players, peace: C (the original rule) | 368 (med 359; 370 / 366) | 66.6, <80 88 %, <50 19 % | 66 / 53 % | 40 % | 1,073 (8,683) | 12,220 | 88 % (8.6) | 0 / 0 of 30 | - / - | 0 / 0 (0) | 1.5 | 12,500 | 72,898 |
| three computer players, peace: A (one need) | 385 (med 374; 390 / 380) | 66.4, <80 87 %, <50 20 % | 64 / 58 % | 42 % | 1,801 (11,387) | 10,799 | 91 % (3.8) | 0 / 0 of 30 | - / - | 0 / 0 (0) | 1.4 | 12,500 | 76,586 |
| three computer players, peace: B (not counted) | 372 (med 362; 383 / 361) | 67.4, <80 79 %, <50 20 % | 72 / 62 % | 45 % | 1,501 (10,030) | 12,267 | 89 % (7.9) | 0 / 0 of 30 | - / - | 0 / 0 (0) | 1.4 | 12,500 | 83,543 |

By town size (the 50-tick town samples from 20,000 ticks on: mean h and the share below 80; the
failed births of the run per nation):

| run | under 45: mean h, <80 | 45..74: mean h, <80 | 75+: mean h, <80 | births failed of tried |
|---|---|---|---|---|
| idle human: C | 73.2, 70 % | 70.2, 91 % | 65.8, 100 % | 1,455 of 2,129 |
| idle human: A | 73.6, 70 % | 72.7, 82 % | 68.1, 89 % | 1,399 of 2,063 |
| idle human: B | 73.6, 69 % | 75.4, 70 % | 69.9, 79 % | 1,436 of 2,200 |
| idle human, peace: C | 72.4, 73 % | 69.9, 88 % | 65.3, 100 % | 967 of 1,435 |
| idle human, peace: A | 73.0, 71 % | 70.6, 85 % | 67.1, 94 % | 948 of 1,411 |
| idle human, peace: B | 72.7, 73 % | 74.2, 68 % | 71.3, 68 % | 883 of 1,342 |
| three computer players: C | 67.7, 83 % | 69.6, 92 % | 63.7, 100 % | 1,809 of 2,579 |
| three computer players: A | 68.6, 81 % | 70.1, 91 % | 66.0, 88 % | 1,669 of 2,402 |
| three computer players: B | 67.5, 80 % | 71.9, 83 % | 68.8, 79 % | 1,550 of 2,299 |
| three computer players, peace: C | 67.0, 79 % | 68.1, 89 % | 65.2, 100 % | 1,026 of 1,447 |
| three computer players, peace: A | 65.2, 81 % | 69.6, 93 % | 66.3, 92 % | 1,106 of 1,550 |
| three computer players, peace: B | 66.0, 81 % | 71.4, 80 % | 67.3, 76 % | 995 of 1,428 |

- **Under C every sample of a town of 75 or more is below 80** (its ceiling is 77); under A 88..94 %
  of them, under B 68..79 %. The towns of 45..74 have one foreign luxury open, which A counts as
  before (ceiling 83 under C and A); they gain under B (68..83 % below 80 against 88..92 %); the small
  towns not at all.
- **The mean h of all town samples** rises by 1.0..1.5 points under A in three of four modes (-0.2 in
  the fourth) and by 0.8..2.9 under B; most towns are held below 80 by other open needs and food, not
  by the foreign luxuries (2.13 round 1: from 45 people a town needs every building need closed, its
  own luxury and food for a round to reach the ceiling).
- **People, gold, dead and stalled nations** within the noise in both variants; the failed births per
  nation 1..14 % fewer under B.
- **The first army and raids** are not earlier than with every switch off under either variant
  (three computer players: A 42,500 / 36,500, B 37,400 / 38,450; raids before 25,000 / 30,000 ticks
  0 / 2 and 1 / 2 of 30).
- So the rule decides the ceiling of the large towns, about 2 points of mean happiness, and whether a
  town of 75+ can ever have certain births without trade; it changes nothing measurable in the size of
  the nations within 120,000 ticks. Under B the own luxury is worth less (83 against 100, births
  certain either way), so a strong push for it would buy less.

*What the next round should tackle* (ranked by what the measurements show):

1. **Money and the motivation slider** (the maintainer's next item): gold at the end 41,000..95,000
   per nation against 297,000..400,000 with every switch off; from 45 people a town cannot pass 83 (77
   from 75 under C) without the motivation bonus or foreign luxuries.
2. **The foreign-luxury rule** (the table above): the maintainer's decision; under B the large towns
   can reach certain births. Decided (December 2026): A, rule R7.
3. **The own luxury against food.** The works is held back by the budget, and lifting the budget costs
   food and people (a works eats 8 food of crops per unit). If the maintainer prefers the own luxury,
   the first works regardless of the budget together with the deliveries is the candidate (45..74 open
   in 51..62 % of the samples instead of 75..82 %), at up to a point of happiness and 2..3 points of
   food short; more farms for the works' crops would be the way to have both.
4. **Repairs**: with free builders in 34..58 % of the town samples, the cap of one repair per town
   could rise while no site waits, if the maintainer wants the towns whole; today it keeps the
   damaged buildings just under 75 %.
5. **Fog of war** (2.13 rows 10, 11, 24), in its own round (round 4, below).

**Human rules, step 2, round 4: measured (December 2026, 2.13 "Step 2, round 4").** As in round 3:
`tools/ai-bench.ts --edition enhanced --rules ... --json --every 10000`, Normal, ten seeds (473942186
and 1..9), 120,000 ticks, free-play menu defaults; means per computer nation (20 with an idle human,
30 with three computer players). vision = `--rules vision`, h+f+hauling+vision = `--rules
happiness,food,hauling,vision`; the comparisons are like for like: vision against every switch off,
h+f+hauling+vision against h+f+hauling. The rows without the vision bit are round 3's runs of the
same tree (34a0cb8), re-run with this tree's tool: identical (below), now with the new columns, which an
observer with the same rules computes for every nation also without the switch (what the nations would
know). The noise: the A/A run of round 3 (people up to 12 %, the mean h 0.9, the first raid with an idle
human up to 11,000 ticks, 1 against 3 dead nations).

*Off is unchanged.* The 80 benchmark runs without the vision bit (every switch off and h+f+hauling, four
modes, ten seeds) print the same JSON lines as round 3's tree, the world hash at every report included,
80 of 80 (the new vision fields left out; run on a build before the explorers' look and cost rules, which
act only under the switch; seeds 1 and 2 of the same eight configurations again on the later builds, the
final one included: 16 of 16). The world hashes at 10,000, 20,000 and 30,000 ticks of
free-play worlds without the benchmark (Classic and Enhanced, an idle human and three computer
players, seeds 473942186, 1, 2, the Enhanced three-computer worlds also with `--peace 120000`; with no
switch, food + imports and h+f+hauling) of the final build are identical to 34a0cb8's, 51 of 51, and a Classic world given
every bit (127) hashes as one given none, 6 of 6. Saves of version 31 made by 34a0cb8 at 5,000 ticks
(Enhanced with no switch and with h+f+hauling, three computer players and an idle human; Classic)
restore with the same hashes as in 34a0cb8, at once and 2,000 ticks later. (A restored Classic world's
hash differs from the saved world's at once in both trees, since the research cursor is not saved, ADT
1.11, and agrees again 2,000 ticks later.)

*What the nations know* (first contact per pair: the earlier of the two nations, with the idle human
the computer nation's first sighting of his lone founder; explored share of the map; known living foreign
towns at the end, of all living foreign towns; the first update at which a nation knew a living foreign
town on the landmass of one of its towns; explorers = scouts with the explore job, scouts = every living
scout, the watchtowers' ones included):

| run | first contact per pair (median tick; earliest; never) | a nation's first contact (median) | explored at 20k / 30k / end | known foreign towns at the end | first reachable foreign town (median; never) | explorers / scouts at 30k; at the end |
|---|---|---|---|---|---|---|
| idle human: every switch off | 15,600 (7,300; 2 of 30) | 11,650 | 38 / 53 / 86 % | 4.3 of 4.5 | 13,250 (0 of 20) | 0.5 / 4.6; 0.3 / 15.1 |
| idle human: **vision** | 16,450 (9,400; 0 of 30) | 12,100 | 55 / 88 / 100 % | 4.7 of 4.8 | 13,300 (0 of 20) | 1.0 / 4.7; 0.3 / 14.9 |
| idle human: h+f+hauling | 21,150 (11,150; 1 of 30) | 13,650 | 31 / 48 / 87 % | 4.5 of 4.8 | 15,000 (0 of 20) | 0.5 / 3.4; 0.3 / 12.3 |
| idle human: **h+f+hauling+vision** | 18,900 (12,700; 0 of 30) | 13,550 | 45 / 83 / 100 % | 3.9 of 4.4 | 14,450 (0 of 20) | 1.0 / 3.6; 0.3 / 11.1 |
| idle human, peace: every switch off | 18,150 (7,300; 1 of 30) | 11,200 | 37 / 52 / 86 % | 5.3 of 5.5 | 13,250 (0 of 20) | 0.6 / 4.7; 0.6 / 16.4 |
| idle human, peace: **vision** | 16,300 (9,400; 0 of 30) | 12,100 | 55 / 90 / 100 % | 5.0 of 5.2 | 13,300 (0 of 20) | 1.1 / 4.8; 1.1 / 15.5 |
| idle human, peace: h+f+hauling | 15,950 (11,800; 1 of 30) | 13,750 | 30 / 49 / 87 % | 5.0 of 5.3 | 13,850 (0 of 20) | 0.6 / 3.6; 0.6 / 12.6 |
| idle human, peace: **h+f+hauling+vision** | 19,800 (12,700; 0 of 30) | 13,550 | 46 / 83 / 100 % | 4.8 of 5.0 | 14,450 (0 of 20) | 1.1 / 3.9; 1.1 / 11.8 |
| three computer players: every switch off | 11,400 (8,200; 0 of 30) | 11,000 | 35 / 48 / 87 % | 7.6 of 8.0 | 11,200 (0 of 30) | 0.4 / 4.5; 0.4 / 13.8 |
| three computer players: **vision** | 12,100 (10,300; 0 of 30) | 11,450 | 53 / 85 / 100 % | 6.3 of 7.1 | 11,750 (0 of 30) | 0.9 / 4.6; 0.3 / 10.9 |
| three computer players: h+f+hauling | 12,850 (9,950; 0 of 30) | 12,250 | 31 / 47 / 82 % | 6.7 of 7.5 | 13,200 (0 of 30) | 0.5 / 3.3; 0.1 / 9.1 |
| three computer players: **h+f+hauling+vision** | 13,350 (10,850; 0 of 30) | 13,050 | 44 / 80 / 100 % | 5.9 of 6.9 | 13,300 (0 of 30) | 1.0 / 3.5; 0.3 / 8.6 |
| three computer players, peace: every switch off | 11,400 (8,200; 0 of 30) | 10,550 | 34 / 49 / 81 % | 8.6 of 9.3 | 11,250 (0 of 30) | 0.5 / 4.5; 0.5 / 13.7 |
| three computer players, peace: **vision** | 12,100 (10,300; 0 of 30) | 11,450 | 53 / 88 / 100 % | 8.7 of 9.1 | 11,750 (0 of 30) | 1.0 / 4.7; 1.0 / 12.3 |
| three computer players, peace: h+f+hauling | 13,700 (9,950; 0 of 30) | 13,050 | 29 / 45 / 78 % | 8.1 of 9.1 | 13,150 (0 of 30) | 0.5 / 3.2; 0.5 / 10.8 |
| three computer players, peace: **h+f+hauling+vision** | 13,350 (10,850; 0 of 30) | 13,050 | 44 / 81 / 100 % | 7.6 of 8.3 | 13,300 (0 of 30) | 1.0 / 3.6; 1.0 / 9.9 |

*What they do with it* (people: mean, median nation, the two halves of the seeds; the mean h of the
50-tick town samples from 20,000 ticks on, with every switch off and with vision alone the human formula
hf, since the stored h is 100; first army / first raid: the median nation's tick and the nations that
never had one; raids before 25,000 / 30,000 ticks and armies before 30,000; armies launched per nation,
those that took their town / retreated; towns lost and towns at the end per nation):

| run | people (median; halves) | mean h from 20k, <80, <50 | dead / stalled | first army / raid (median; never) | raids <25k / <30k (armies <30k) | armies (won / back) | raids | towns lost | towns | gold |
|---|---|---|---|---|---|---|---|---|---|---|
| idle human: every switch off | 471 (med 487; 443 / 499) | hf 53.1 | 0 / 1 of 20 | 33,650 / 36,350 (7 / 6) | 6 / 6 (5) | 6.5 (0.6 / 4.5) | 4.0 | 0.6 | 4.5 | 296,982 |
| idle human: **vision** | 495 (med 496; 506 / 485) | hf 53.6 | 0 / 3 of 20 | 36,050 / 41,600 (6 / 4) | 3 / 3 (4) | 5.0 (0.8 / 2.7) | 3.0 | 0.8 | 4.8 | 334,610 |
| idle human: h+f+hauling | 397 (med 375; 394 / 400) | 70.0, <80 85 %, <50 12 % | 0 / 1 of 20 | 50,000 / 52,100 (6 / 7) | 1 / 1 (1) | 4.1 (0.5 / 2.2) | 2.6 | 0.6 | 4.8 | 83,808 |
| idle human: **h+f+hauling+vision** | 383 (med 366; 380 / 385) | 70.6, <80 85 %, <50 11 % | 0 / 1 of 20 | 39,350 / 42,350 (9 / 8) | 1 / 1 (1) | 2.9 (0.3 / 1.8) | 2.3 | 0.3 | 4.4 | 49,896 |
| idle human, peace: every switch off | 529 (med 531; 547 / 512) | hf 54.6 | 0 / 0 of 20 | - / - | 0 / 0 (0) | 0 | 0 | 0 | 5.5 | 400,481 |
| idle human, peace: **vision** | 495 (med 481; 509 / 482) | hf 53.8 | 0 / 0 of 20 | - / - | 0 / 0 (0) | 0 | 0 | 0 | 5.2 | 321,070 |
| idle human, peace: h+f+hauling | 422 (med 408; 435 / 410) | 69.6, <80 85 %, <50 13 % | 0 / 0 of 20 | - / - | 0 / 0 (0) | 0 | 0 | 0 | 5.3 | 56,820 |
| idle human, peace: **h+f+hauling+vision** | 391 (med 409; 375 / 406) | 70.7, <80 84 %, <50 10 % | 0 / 0 of 20 | - / - | 0 / 0 (0) | 0 | 0 | 0 | 5.0 | 59,822 |
| three computer players: every switch off | 421 (med 410; 420 / 422) | hf 53.5 | 1 / 2 of 30 | 33,500 / 34,400 (7 / 6) | 9 / 9 (10) | 6.2 (0.7 / 3.9) | 4.6 | 0.7 | 4.0 | 297,526 |
| three computer players: **vision** | 382 (med 357; 389 / 374) | hf 53.6 | 4 / 0 of 30 | 33,350 / 35,000 (7 / 7) | 8 / 11 (11) | 5.6 (1.5 / 3.2) | 4.2 | 1.3 | 3.5 | 289,585 |
| three computer players: h+f+hauling | 346 (med 333; 359 / 334) | 66.4, <80 91 %, <50 16 % | 2 / 3 of 30 | 43,100 / 36,500 (11 / 9) | 0 / 2 (1) | 6.0 (1.0 / 3.7) | 4.3 | 0.9 | 3.7 | 69,890 |
| three computer players: **h+f+hauling+vision** | 293 (med 306; 308 / 278) | 67.2, <80 86 %, <50 18 % | 4 / 1 of 30 | 35,750 / 41,000 (13 / 16) | 1 / 1 (2) | 3.5 (1.4 / 1.4) | 2.3 | 1.1 | 3.5 | 48,964 |
| three computer players, peace: every switch off | 451 (med 425; 462 / 439) | hf 53.8 | 0 / 0 of 30 | - / - | 0 / 0 (0) | 0 | 0 | 0 | 4.7 | 318,131 |
| three computer players, peace: **vision** | 453 (med 425; 451 / 454) | hf 53.8 | 0 / 0 of 30 | - / - | 0 / 0 (0) | 0 | 0 | 0 | 4.5 | 323,820 |
| three computer players, peace: h+f+hauling | 368 (med 359; 370 / 366) | 66.6, <80 88 %, <50 19 % | 0 / 0 of 30 | - / - | 0 / 0 (0) | 0 | 0 | 0 | 4.5 | 72,898 |
| three computer players, peace: **h+f+hauling+vision** | 354 (med 369; 373 / 335) | 65.9, <80 88 %, <50 20 % | 0 / 0 of 30 | - / - | 0 / 0 (0) | 0 | 0 | 0 | 4.2 | 64,006 |

*The own luxury and food* (the own luxury open in the samples of the towns of 45..74 / 75+ people from
20,000 ticks on; food short in all samples): idle human 61 / 75 % and 73 % (vision 61 / 70 %, 72 %),
h+f+hauling 61 / 58 %, 31 % (+vision 53 / 47 %, 29 %); idle human, peace 56 / 64 %, 70 % (58 / 64 %, 71
%), 61 / 55 %, 31 % (51 / 47 %, 29 %); three computer players 78 / 80 %, 72 % (89 / 80 %, 72 %), 69 / 59
%, 42 % (66 / 60 %, 40 %); with peace 64 / 74 %, 73 % (64 / 74 %, 72 %), 66 / 53 %, 40 % (63 / 59 %, 41
%): within -10..+11 points (A/A 19), food within 2.

- **First contact comes as early as before.** With the switch the nations meet at a median 12,100
  ticks (three computer players) and 13,350 (with h+f+hauling); the observer finds nearly the same
  moments without it (11,400 / 12,850). Two things bring it that early on these 256 x 256 maps with
  three nations: the second towns, founded at 10,000..13,000 ticks 35..70 cells out, whose founders,
  builders and buildings see the neighbours; and the **embassies**, which the computer player wants from
  16 people: a probe (ten seeds, three computer players, vision alone, 60,000 ticks) found the relation
  already out of 0 (both nations with an active embassy, ADT 3.3) at 36 of the 60 first contacts, the
  embassy contacts at 11,000..15,000 ticks, and each one reveals the other's embassy town at once (its
  disc). The explorers add little to the first contact; what they change is the map: 53..55 % explored at
  20,000 ticks instead of 34..38 %, 85..90 % at 30,000 instead of 48..53 %, all of it at the end instead of
  81..87 %. (With an idle human the pairs with him are the computer nations' first sight of his lone
  founder: he has no town to find.)
- **Nobody fails to find a reachable enemy.** The new stall class did not occur: 0 of 20 / 30 nations in
  every row, with and without the switch; the first reachable foreign town was known at a median
  11,750..14,450 ticks. Maps with more room (512 x 512, size 2 of the menu) or with water between the
  nations, where it could occur, were not measured.
- **Explorers**: about one per nation at 30,000 ticks (0.4..0.6 random explorers of profiles 0 and 1
  without the switch); at the end 0.3 in the modes with wars and 1.0..1.1 at peace. Where they die (a
  probe of eight seeds, three computer players and the idle human, h+f+hauling+vision): 3..19 cells, most
  6..14, from another nation's outpost or town hall, almost never near the town the rally faces: the
  garrisons shoot them on their exploring legs. With the watchtowers' scouts 3.5..4.8 scouts per nation at
  30,000 ticks and 8.6..15.5 at the end, within 1..2 of the switches-off game.
- **The early game is not later, and with h+f+hauling the first army comes earlier.** Three computer
  players, vision: first army / raid at 33,350 / 35,000 against 33,500 / 34,400, armies before 30,000 ticks
  11 against 10, raids before 25,000 / 30,000 8 / 11 against 9 / 9. Idle human, vision: 36,050 / 41,600
  against 33,650 / 36,350 (later). With h+f+hauling: three computer players 35,750 / 41,000 against
  43,100 / 36,500, idle human 39,350 / 42,350 against 50,000 / 52,100: the median first army 7,350 and
  10,650 ticks earlier (the A/A spread: 4,350 and 6,600), while more nations never attack at all (13 / 16
  of 30 against 11 / 9, 9 / 8 of 20 against 6 / 7) and the counts before 30,000 ticks hardly move (armies
  2 against 1 and 1 against 1, raids 1 / 1 against 0 / 2 and 1 / 1 against 1 / 1; the earliest raid
  21,050 against 25,400, the earliest army 25,100 against 29,900, one nation each). A likely cause, not
  measured: the look sees the town hall's surroundings from 12 cells out with a scout's 15, about a third
  of the 40-cell circle the defence is counted in, so the defence seen is short of the real one and the
  superiority test passes sooner. The rule that holds the armies back at all is the look: with a first
  draft that took an unseen defence as 0, all five nations that launched an army within 40,000 ticks in a
  probe of two seeds (vision and h+f+hauling+vision) did so earlier than their counterparts without the
  switch, by 900..5,550 ticks.
- **People**: vision alone -9..+5 % (495 / 495 / 382 / 453 against 471 / 529 / 421 / 451); with
  h+f+hauling lower in every mode, -4..-15 % (383 / 391 / 293 / 354 against 397 / 422 / 346 / 368). The two
  rows of three computer players at war have 4 dead nations of 30 each (against 1 and 2; the A/A run had 1
  against 3): over the living nations 441 against 436 and 338 against 371 (-9 %). So -15 % is beyond the
  A/A spread by the dead nations, the rest inside it; no cause was found for the lower people with
  h+f+hauling, which hold in the peace modes too (-4 and -7 %, 0.3 fewer towns at the end). Happiness: the
  mean h within -0.8..+1.1 (A/A 0.9). Stalled nations 3 against 1 with vision alone and an idle human, the
  other rows within 2 of the switches-off or h+f+hauling game.
- **Tried and changed** (each measured on all 80 runs of the vision rows; the peace modes are identical
  where no nation is hostile):
  - *Looks at every hostile known town*: the first build sent its explorers to every known town of a
    hostile nation not looked at in 6,000 ticks; in the modes with wars every nation is hostile from the
    start, so they spent most of their legs looking. Idle human: vision 495 people, first army / raid
    38,600 / 40,850, h+f+hauling+vision 363, 46,700 / 48,950; three computer players: 391, 34,400 / 42,800
    and 322, 39,650 / 41,600. Within the noise of the kept rule (a look only at the town the rally faces,
    the one the next attack needs).
  - *Explorers without the cost rules* (no goal kept out of the outposts' range, the dead replaced
    for good): vision 490 / 515 / 413 / 456 people, h+f+hauling+vision 388 / 399 / 305 / 353; first army /
    raid with h+f+hauling+vision 39,050 / 52,550 (idle human) and 39,200 / 42,950 (three computer players).
    Its explorers: 5.5 trained per nation over a run, 5.1 of them killed, up to 24 in one nation (the probe
    of eight seeds above); with the cost rules 2.4 trained and 2.1 killed, at most 9 (about 150 gold and
    three porters less per nation). The other columns within the noise; kept for the cost.
  - The give-up rule first gave up a goal the scout stood at before the next update had explored it;
    with the 12-cell condition the runs are bit-identical (an update always comes while a scout walks
    the last 15 cells to its goal).

*The cost.* The updates take 0.6..0.7 ms each for three nations (seed 3, three computer players,
120,000 ticks, one process at a time): 1.4..1.7 s of a 36..40-second run (4..5 %). The explorers' goals
take 0.05 s; the filters run inside the military and army jobs, which took 0.3 and 0.5 s more in a world
with h+f+hauling+vision (its AI jobs 10.3 s against 7.5 s without the switch, most of the difference in the
economy job, which the switch does not touch: a different game). With vision alone the run took 33.7 s
against 32.3..33.0 s (a build before the explorers' cost rules; the final one 35.9 s, a different game
again). The knowledge adds about 14 KB of text to a snapshot at 120,000 ticks (three nations, 256 x 256).

*Decisions for the maintainer.*

1. **Keep vision as one of the human rules for step 3?** Recommended: yes. The computer player then
   knows what a player knows, finds the others on its own and gets the embassy and market reveals.
   What it costs: with h+f+hauling the people are 4..15 % lower (beyond the A/A spread only through the
   dead nations of one mode) and the first armies of the nations that attack come earlier (item 2).
2. **The earlier first army with h+f+hauling+vision** (the median 7,350 and 10,650 ticks earlier, beyond
   the A/A spread; the counts before 30,000 ticks unchanged). The early-game requirement of step 2 was
   set aside for this round on the expectation that the armies would come later. Recommended: count the
   defence seen over the whole 40-cell circle only when most of it was in sight (or scale it by the share
   in sight), and look from closer than 12 cells; re-measure before step 3.
3. **The gatherers' whole-map search and the mine search** (row 10, not in this round): recommended to
   restrict them to explored land in a next round; the map is explored by 30,000..40,000 ticks, so it would
   matter only in the early game.
4. **Placement in sight** (row 11: a player's click needs the footprint plus one cell in sight, also the
   founder's): recommended to leave it (sites on explored land are the information rule; sight at the
   click is a walk and a look more for every placement, a mechanical handicap).
5. **The opinion's power factor for a met nation** (it still reads every armed unit): recommended to keep
   it until the diplomacy is reworked; replacing it with the power seen would make every unseen army
   count as 0 and push the opinions toward war.
6. **The intruder records** (row 12): recommended to keep; a player hears his towns being attacked too.
7. **The numbers** (a look counts 6,000 ticks; one explorer from 16 people, two from 41 while a nation
   is unknown; the look 12 cells short of the town hall; outposts kept at their range + 4): the
   maintainer's choice; none was tuned.
8. **Measure the stall class where it can occur**: larger maps (menu size 2, 512 x 512) and maps with
   water between the nations; on the benchmark's 256 x 256 land maps every nation finds a reachable town
   by 15,000 ticks, with or without the switch. (Done in the follow-up below.)

**Human rules, step 2, round 4, follow-up: measured (December 2026, 2.13 "Step 2, round 4", "Follow-up").**
The same benchmark, three computer players at war (no peace time), Normal, 120,000 ticks, on 30 seeds
(473942186 and 1..29); the rows of the first ten seeds are round 4's runs, identical when re-run (every
world hash). Two new kinds of runs:

- **The A/A variant**: the benchmark without its full-town check. That check (`findSite` for every
  computer town every 3,000 ticks) draws the site padding from the AI's rand(), so the benchmark's worlds
  are variants of the plain games; without it the same seeds play other, equally valid worlds.
- **Ablations**: scratch copies of the tree in which one part of the computer player reads the shared
  view again under the switch. "Military readers": the targets and the launch's defence (`rankTargets`),
  the army's march, retreat and fall tests, the assault, the raids and the defence's threat (`viewFor`);
  explorers, founding and watchtowers stay on the knowledge. "Diplomacy": the opinion's border and
  crowding (`diplomacyThink`). "Every building known to the assault": `assignTargets` without its
  knowledge filter for buildings.

*The probe* (ten seeds, every army; read-only, it plays the benchmark's worlds, the world hash at the end
checked against the benchmark's): vision / h+f+hauling+vision / every switch off / h+f+hauling.

- Armies 167 / 105 / 184 / 180, towns taken 44 / 43 / 21 / 31.
- The defence the launch used, of the real one within 40 cells: a median 0.40 / 0.50 / 1.00 / 1.00.
- Launches the real defence would have held back (the army below the personality's superiority over it):
  55 / 28 / 5 / 4, of them took their town 1 / 3 / 0 / 0, came back 51 / 21 / 4 / 2. Towns taken by
  launches the real count allows: 43 of 112 / 40 of 77 / 21 of 179 / 31 of 176.
- At the staging point (the first sample of the attack phase), enemy armed units within 40 cells of the
  target in sight / there: a median 0 / 5 with the switch, 3 / 3 without.
- The first assault target (the first of the important list the army knows; ADT 2.5) differs from the
  one without the switch in 19 of 153 and 13 of 97 attacks.
- An enemy army within 35 cells of the victim's town hall entered the victim's sight at the same 50-tick
  sample in nearly every case, at most 100 ticks later (153 and 94 armies; none unseen). At the first
  sample of the attack phase (the army at its staging point): the victim's threat in sight within 35
  cells a median 5,250 / 0 / 15,535 / 10,285 of a real 10,285 / 15,535 / 15,535 / 10,285; its
  remembered threat 20,785 / 15,750 / 30,855 / 28,833; its defence floor 67,390 / 53,340 / 46,605 /
  39,083; its defence group 5,250 / 5,250 / 5,250 / 0.

A second probe of every nation (30 seeds, h+f+hauling with and without the vision bit, every 150 ticks
from 15,000): the cautious nations' rally faced no target in 95 % of the samples with the vision bit and
88 % without; their opinion of a hostile nation mostly asks for a truce, and the military attacks only
where it asks for war (2.10).

*The dead nations of round 4's grids* (ten seeds; killers: the races whose army aimed at the lost
towns; the last army that took one of its towns: the defence it launched on against the real one, and
the victim's remembered threat / defence floor / defence group power at its attack phase; the victim's
own armies; the same nation in the world without the vision bit):

| run | seed | race (personality) | dead at | towns lost: tick (people) | killers | armies against it (took a town) | last taker: defence used / real | victim: threat / floor / defence group | own armies | without the vision bit |
|---|---|---|---|---|---|---|---|---|---|---|
| vision | 2 | 2 (opportunist) | 100,450 | 4: 43,204 (2), 74,030 (59), 91,553 (2), 100,406 (52) | 0 | 8 (4) | 0 / 0 | 143,660 / 172,392 / 0 | 1 | alive, 315 people |
| vision | 4 | 0 (cautious) | 54,550 | 2: 28,800 (5), 54,506 (28) | 1, 2 | 7 (3) | 0 / 0 | 311,353 / 373,623 / 0 | 0 | alive, 261 people |
| vision | 7 | 0 (cautious) | 112,450 | 5: 76,665 (1), 94,240 (20), 101,369 (76), 103,742 (73), 112,439 (40) | 2, 1 | 11 (7) | 88,306 / 134,696 | 51,425 / 113,780 / 52,500 | 4 | alive, 635 people |
| vision | 8 | 1 (aggressive) | 111,150 | 2: 109,062 (6), 111,113 (61) | 2, 0 | 13 (2) | 0 / 10,200 | 119,210 / 143,052 / 0 | 5 | alive, 296 people |
| h+f+hauling+vision | 4 | 0 (cautious) | 117,500 | 3: 39,767 (2), 108,496 (2), 117,469 (48) | 1, 2 | 9 (3) | 6,200 / 6,200 | 248,600 / 298,320 / 0 | 0 | alive, 366 people |
| h+f+hauling+vision | 7 | 2 (cautious) | 67,950 | 3: 39,592 (9), 66,133 (5), 67,925 (18) | 1 | 4 (3) | 5,100 / 10,200 | 50,400 / 60,480 / 0 | 0 | alive, 284 people |
| h+f+hauling+vision | 8 | 0 (cautious) | 88,850 | 4: 66,934 (4), 71,532 (13), 86,174 (38), 88,824 (25) | 1, 2 | 12 (8) | 0 / 0 | 564,887 / 677,864 / 0 | 0 | alive, 354 people |
| h+f+hauling+vision | 9 | 0 (opportunist) | 73,200 | 4: 50,386 (32), 54,439 (31), 70,050 (5), 73,187 (7) | 2, 1 | 6 (5) | 5,100 / 3,000 | 419,269 / 503,122 / 0 | 0 | alive, 412 people |

Every town lost had an army aiming at it (no town fell to raids). In seven of the eight the last
taker met a town with no defence group at all, while the town's threat and floor stood high: the town
had seen the enemy and wanted a large defence but had no units for it. All eight nations survive in the
world without the vision bit, which is another world (the knowledge changes the computer player's
founding and scouting from its first town on), so the pairs say little one by one; the 30 seeds below
are the evidence.

*Dead nations over 30 seeds* (of 90 nations; worlds with a dead nation; people per nation at the end):

| run | people (median) | dead (worlds) | first army / raid (median) | armies (won / back) | towns lost |
|---|---|---|---|---|---|
| vision | 384 (med 386) | 14 of 90 (13 worlds) | 31,250 / 30,500 | 5.9 (1.6 / 3.1) | 1.3 |
| vision, A/A variant | 396 (med 432) | 13 of 90 (13 worlds) | 33,200 / 35,300 | 5.7 (1.5 / 2.9) | 1.2 |
| vision, military readers on the shared view | 397 (med 411) | 9 of 90 (9 worlds) | 31,100 / 30,350 | 7.4 (1.6 / 3.9) | 1.2 |
| vision, military readers and diplomacy on the shared view | 396 (med 407) | 7 of 90 (6 worlds) | 30,350 / 30,500 | 7.4 (1.3 / 3.9) | 1.1 |
| vision, diplomacy on the shared view | 384 (med 373) | 11 of 90 (10 worlds) | 31,700 / 33,800 | 5.5 (1.7 / 2.6) | 1.5 |
| vision, every building known to the assault | 390 (med 422) | 15 of 90 (14 worlds) | 31,100 / 35,450 | 5.8 (1.5 / 2.8) | 1.3 |
| every switch off | 397 (med 397) | 8 of 90 (8 worlds) | 29,000 / 27,200 | 6.7 (1.4 / 3.5) | 1.1 |
| every switch off, A/A variant | 405 (med 416) | 10 of 90 (9 worlds) | 30,800 / 29,000 | 6.4 (1.4 / 3.2) | 1.1 |
| h+f+hauling+vision | 305 (med 325) | 13 of 90 (12 worlds) | 37,100 / 40,400 | 4.2 (1.5 / 1.9) | 1.3 |
| h+f+hauling+vision, A/A variant | 307 (med 333) | 10 of 90 (9 worlds) | 37,850 / 38,000 | 4.9 (1.4 / 2.8) | 1.2 |
| h+f+hauling+vision, military readers on the shared view | 319 (med 324) | 6 of 90 (6 worlds) | 41,600 / 39,200 | 5.7 (1.3 / 3.1) | 1.0 |
| h+f+hauling+vision, military readers and diplomacy on the shared view | 308 (med 307) | 10 of 90 (9 worlds) | 37,400 / 36,500 | 5.3 (1.1 / 2.8) | 1.0 |
| h+f+hauling+vision, diplomacy on the shared view | 302 (med 318) | 9 of 90 (9 worlds) | 39,350 / 40,250 | 4.4 (1.3 / 2.1) | 1.1 |
| h+f+hauling+vision, every building known to the assault | 319 (med 338) | 13 of 90 (13 worlds) | 38,900 / 41,300 | 5.0 (1.3 / 2.6) | 1.0 |
| h+f+hauling | 340 (med 333) | 5 of 90 (5 worlds) | 43,100 / 36,050 | 6.1 (1.4 / 3.1) | 1.2 |
| h+f+hauling, A/A variant | 318 (med 325) | 8 of 90 (8 worlds) | 38,750 / 35,600 | 6.0 (1.5 / 3.0) | 1.2 |

- **The ten seeds of round 4 alone are too few.** The A/A variant moved the towns taken per nation on
  them from 1.5 to 1.2 (vision) and 1.4 to 0.9 (h+f+hauling+vision), as far as the assault ablation did
  (0.9, 1.0); on the seeds 10..29 vision and its baseline took the same (1.7 and 1.7, 1.5 and 1.6).
- **Dead nations**: the four arms with the military readers on the knowledge (the switch, the A/A
  variant, the diplomacy and the assault ablations) lost 53 of 360 (vision) and 45 of 360
  (h+f+hauling+vision) nations, the two with the military readers on the shared view 16 and 16 of 180,
  the baselines 18 and 13 of 180: about 4 nations in 90 more, gone when the military readers as a group
  read the shared view. They are spread over 24 and 18 of the 30 seeds. The same rules give counts up
  to 3 apart in the benchmark's worlds and the A/A variant, so the excess could not be split further,
  and a fix of that size could not be judged by its own before and after (splitting it would take well
  over 100 seeds per arm). The retreat tests on the shared view were tried on the ten seeds only (4 and 5
  dead of 30, round 4: 4 and 4).
- **People** within the noise of the A/A variant (vision -3 and -2 %, h+f+hauling+vision -10 and -3 %).
  At peace (round 4's ten seeds) vision alone grows as without it (338 against 342 people at 60,000
  ticks); h+f+hauling+vision is 6 % behind at 60,000 ticks (225 against 240) with 0.4 fewer towns (3.5
  against 3.9), the founding on explored land being the likely part (not measured; an economy part, left
  out of this follow-up).
- **First army** (three computer players): with h+f+hauling+vision 6,000 ticks earlier than without the
  vision bit in the benchmark's worlds and 900 earlier in the A/A variant; round 4's "7,350 ticks
  earlier, beyond the A/A spread" (ten seeds, its decision 2) does not hold for this mode. Vision alone:
  2,250 and 2,400 ticks later. The idle human's mode was not re-measured.

*The stall class on maps with water and on large maps* (`--maptype 1..3`, `--maptype 2 --seafaring`,
`--addon`, `--size 2`; five seeds 1..5 each, three computer players at war, 120,000 ticks; 15 nations per
row; "never found a reachable town": round 4's rule / 2.9's reach (the landmass of one of its towns, in
add-on worlds its island or anywhere while it has a transport); "the rally faced a town across the
water": ticks per nation, of them with a look at that town in the last 6,000 ticks, and the nations whose
rally faced one but never with a fresh look; armies across the water: launched at a town on no landmass /
island of the rally's home town, and of them with a member set down on the target's island; transports:
nations with one at the end):

| run | first contact per pair (median; never) | never found a reachable town | first reachable by 2.9 (median) | the rally faced a town across the water: ticks / with a fresh look (nations never) | armies across the water: launched / landed | transports | people | dead | first army (median) | armies (won / back) | explored at the end |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Seen, vision | 11,850 (0 of 15) | 0 / 0 of 15 | 11,850 | - | - | - | 370 | 1 | 34,250 | 6.1 (1.5 / 2.9) | 99 % |
| Seen, every switch off | 10,450 (0 of 15) | 0 / 0 of 15 | 11,000 | - | - | - | 391 | 1 | 32,300 | 6.5 (1.5 / 3.0) | 89 % |
| Seen, h+f+hauling+vision | 14,350 (0 of 15) | 0 / 0 of 15 | 14,100 | - | - | - | 256 | 2 | 46,100 | 6.3 (1.5 / 3.7) | 99 % |
| Seen, h+f+hauling | 13,100 (0 of 15) | 0 / 0 of 15 | 13,100 | - | - | - | 295 | 1 | 38,150 | 6.5 (1.5 / 2.8) | 82 % |
| Binnenmeer, vision | 12,050 (0 of 15) | 0 / 0 of 15 | 12,000 | - | - | - | 342 | 3 | 23,600 | 6.1 (2.1 / 2.7) | 89 % |
| Binnenmeer, every switch off | 11,650 (0 of 15) | 0 / 0 of 15 | 10,850 | - | - | - | 400 | 1 | 24,200 | 7.0 (1.1 / 4.5) | 85 % |
| Binnenmeer, h+f+hauling+vision | 14,100 (0 of 15) | 0 / 0 of 15 | 14,100 | - | - | - | 262 | 3 | 39,800 | 7.0 (2.0 / 3.3) | 88 % |
| Binnenmeer, h+f+hauling | 12,400 (0 of 15) | 0 / 0 of 15 | 12,450 | - | - | - | 318 | 1 | 39,500 | 5.7 (1.5 / 2.5) | 81 % |
| Küsten, vision | 11,600 (0 of 15) | 0 / 0 of 15 | 11,600 | - | - | - | 352 | 2 | 21,500 | 6.1 (1.2 / 3.1) | 78 % |
| Küsten, every switch off | 11,700 (0 of 15) | 0 / 0 of 15 | 11,400 | - | - | - | 355 | 1 | 33,200 | 5.3 (0.7 / 3.3) | 67 % |
| Küsten, h+f+hauling+vision | 13,150 (0 of 15) | 0 / 0 of 15 | 13,300 | - | - | - | 251 | 3 | 35,750 | 3.1 (1.3 / 1.0) | 77 % |
| Küsten, h+f+hauling | 13,350 (0 of 15) | 0 / 0 of 15 | 14,500 | - | - | - | 272 | 2 | 54,500 | 4.8 (1.3 / 1.8) | 64 % |
| 512 x 512, vision | 12,800 (0 of 15) | 0 / 0 of 15 | 12,250 | - | - | - | 556 | 0 | 41,150 | 5.7 (1.0 / 3.0) | 87 % |
| 512 x 512, every switch off | 12,650 (0 of 15) | 0 / 0 of 15 | 12,450 | - | - | - | 502 | 0 | 25,400 | 8.3 (0.9 / 4.4) | 69 % |
| 512 x 512, h+f+hauling+vision | 13,800 (0 of 15) | 0 / 0 of 15 | 13,550 | - | - | - | 362 | 0 | 44,150 | 3.7 (0.6 / 2.0) | 73 % |
| 512 x 512, h+f+hauling | 14,150 (0 of 15) | 0 / 0 of 15 | 13,500 | - | - | - | 392 | 0 | 40,100 | 8.3 (1.5 / 4.1) | 64 % |
| Binnenmeer with ships, vision | 13,150 (0 of 15) | 0 / 0 of 15 | 12,850 | 0 / 0 | 0.0 / 0.0 | 12 | 268 | 3 | 29,450 | 3.1 (1.5 / 0.7) | 94 % |
| Binnenmeer with ships, every switch off | 12,300 (0 of 15) | 0 / 0 of 15 | 12,800 | 0 / 0 | 0.0 / 0.0 | 12 | 289 | 3 | 34,550 | 5.1 (2.1 / 1.5) | 77 % |
| Binnenmeer with ships, h+f+hauling+vision | 15,550 (0 of 15) | 0 / 0 of 15 | 13,750 | 0 / 0 | 0.0 / 0.0 | 11 | 222 | 4 | 35,300 | 5.5 (1.6 / 2.3) | 90 % |
| Binnenmeer with ships, h+f+hauling | 13,950 (0 of 15) | 0 / 0 of 15 | 13,650 | 0 / 0 | 0.0 / 0.0 | 15 | 291 | 0 | 38,000 | 6.1 (1.5 / 3.3) | 84 % |
| island free play, vision | 13,950 (0 of 15) | 0 / 0 of 15 | 14,400 | 36,553 / 1,273 (6 of 8) | 0.1 / 0.1 | 14 | 202 | 1 | 21,950 | 0.1 (0.1 / 0.0) | 31 % |
| island free play, every switch off | 13,850 (0 of 15) | 0 / 0 of 15 | 14,500 | 42,763 / 11,287 (4 of 12) | 4.3 / 3.7 | 14 | 214 | 1 | 24,500 | 4.3 (0.3 / 1.3) | 40 % |
| island free play, h+f+hauling+vision | 16,100 (1 of 15) | 1 / 1 of 15 | 26,800 | 35,150 / 0 (9 of 9) | 0.0 / 0.0 | 15 | 163 | 0 | - | 0.0 (0.0 / 0.0) | 29 % |
| island free play, h+f+hauling | 20,750 (0 of 15) | 1 / 1 of 15 | 24,200 | 45,220 / 14,223 (7 of 14) | 3.1 / 2.7 | 13 | 170 | 2 | 37,400 | 3.1 (0.3 / 0.7) | 39 % |

(The rows without the vision bit show what the observer would know: the look columns are the
observer's, which the computer player does not use there. In the island free play most of the map is
sea and other islands, which no explorer reaches, so the explored share stays low.)

- **The stall class did not occur on the land of these maps**: every nation of the R2 map types and of
  the 512 x 512 maps knew a reachable town, at about the same first contact as on land maps (10,450 ..
  15,550 ticks). In the island free play one nation of 15 with h+f+hauling(+vision) never knew any
  foreign town (seed 3, race 2, on a remote island, alive at the end with one town of 28 people with the
  switch, dead at 95,150 ticks without it): the map, not the switch.
- **No look across the water, so no attack across it**: with the switch the island nations' rally faced
  a town across the water for about 36,000 ticks per nation, but saw its town hall in the 6,000 ticks a
  launch needs for 1,273 of them (vision) and never (h+f+hauling+vision); two nations launched one army
  each (vision), none with h+f+hauling+vision; without the vision bit 4.3 and 3.1 armies per nation,
  3.7 and 2.7 of them set a member down on the target's island. The explorers look only on their own
  island (`scoutGoal`: the look and the exploring grid are restricted to the scout's island) and nothing
  else of the computer player's looks across the water; the explorer want never ends there (0.9
  explorers per nation to the end, 0.2..0.5 on the land maps).
- **The R2 map types with ships** build transports (11..15 of 15 nations), but the rally never faced a
  town across the water and no army crossed; first contact and the stall class are as without ships.

*Neutrality.* No file under `src/` changed in this follow-up (only `tools/ai-bench.ts` and this
document), so every world, with and without the switch, is the one of 640379e by construction. The
benchmark's new options are off by default and its new columns read only: runs without them print the
same world hash at every report as 640379e's benchmark (26 runs of the tool's versions, the final one
included: every switch off, h+f+hauling, vision and h+f+hauling+vision, three computer players with and
without peace, seeds 1 and 2), and the island runs repeat from one version of the tool to the next (22 of
22). 795 tests pass.

*Decisions for the maintainer (follow-up).*

1. **The look across the water** (the add-on, and the R2 map types with ships once a town stands off the
   mainland): under the switch the computer player never attacks across the water. Recommended, as its
   own round: a look by ship (a warship or transport of the nation sails to the coast nearest the town
   hall of the town the rally faces, as close as its sight reaches, when the nation has one; the
   explorer want then counts only the looks a scout can make on its island). Alternatives: count a look
   that any sight source makes (already so; the ships simply never go), or launch on the last defence
   seen however old when the town is across the water.
2. **The small excess of dead nations** (about 4 in 90 nations, in the military readers as a group):
   recommended to accept it for now and look again with the look across the water and the estimate (item
   3), each of which changes the military readers; splitting it needs over 100 seeds per arm. The first
   suspects: the threat, which at the staging moment counts only the part of the army in sight, and the
   assault starting with no foe in sight at the staging point (neither ablated on its own).
3. **The defence estimate** (round 4, decision 2: the defence seen from 12 cells covers a third of the
   circle): not the cause of the dead nations (launches the real defence would refuse took 1 and 3 towns
   of 55 and 28; the others came back). Recommended as its own round, judged on those refused launches: scale the defence seen by the share of the 40-cell circle in sight at the look, or
   count it only when most of the circle was in sight.
4. **The benchmark's full-town check draws random numbers** (`findSite`'s padding): recommended to make it
   draw nothing (keep the AI's random state around it) at the next round that re-runs every baseline
   anyway; until then the like-for-like comparisons stand as they are.
5. **Island armies that end by their time limits without the switch** (2.7 of 4.3 per nation): not a
   vision effect; worth a look of its own (whether they are the reported armies "stuck at the coast").

**Human rules, step 2, round 5: measured (December 2026, 2.13 "Step 2, round 5").** The same grid as
rounds 1..4: `tools/ai-bench.ts --edition enhanced --rules ... --json --every 10000`, Normal, ten seeds
(473942186 and 1..9), 120,000 ticks, free-play menu defaults; means per computer nation (20 with an
idle human, 30 with three computer players); h+f = `--rules happiness,food`, h+f+hauling = `--rules
happiness,food,hauling`, all = the four human rules. The noise: the A/A run of round 3 (people up to
12 %, the mean h 0.9, the own luxury's open share up to 19 points in the towns of 45..74 and 10 in those
of 75+, food short 2 points, 1 against 3 dead nations, the median first raid with an idle human up to
11,000 ticks).

*The benchmark fixed, and the new baselines.* The full-town check now keeps the world's random state
around its call to the site finder (section 4 at its start), so the benchmark's worlds are the plain
games: the world hashes at 10,000, 20,000 and 30,000 ticks of the benchmark's worlds equal those of
worlds played without it, 24 of 24 (Enhanced, idle human and three computer players, seeds 473942186,
1, 2; every switch off, h+f+hauling, vision, all), and at 120,000 ticks 6 of 6 (both modes, with and
without peace, every switch off, h+f, h+f+hauling, all). The new money columns (2.13 round 5: the
settlements' income, upkeep, research and motivation, the training orders with their gold, the orders
refused for want of gold, the samples at money 0, the upkeep by kind, the happiness without the
bonus) read only: the 160 baseline runs give the same world hash, people and money at every report
with and without them, 160 of 160. Every baseline was re-measured at 1ed0785 with that tool; every
comparison of this round is against these rows. The rows "old benchmark" are the same tree with the
tool before the fix: with every switch off they are round 4's rows exactly (R7 does not reach a
computer town without the happiness switch), with h+f+hauling round 3's variant-A rows exactly (R7 is
that variant), so R7's effect is the one round 3 measured (C against A: the mean h 1.0..1.5 points
higher in three modes, the share below 80 lower, people and gold within the noise), and the
difference between the old and the new benchmark is the fix alone: another world of the same seeds,
an A/A difference.

| run | people (median; halves) | mean h from 20k, <80, <50 | own lux open 45..74 / 75+ | food short | births failed of tried | dead / stalled | first army / raid (median; never) | raids <25k / <30k (armies <30k) | gold at 30k / 60k / 90k / end | nations at money 0 (at the end; ticks at 0 per nation) |
|---|---|---|---|---|---|---|---|---|---|---|
| three computer players, every switch off | 418 (med 416; 408 / 429) | hf 53.1, <80 0 %, <50 0 % | 74 / 81 % | 73 % | 0 of 1,062 | 1 / 2 of 30 | 28,550 / 27,350 (never 7 / 5) | 12 / 13 (12) | 1,315 / 71,209 / 182,994 / 306,313 | 4 (0; 82) |
| three computer players, h+f | 324 (med 318; 315 / 334) | 70.2, <80 82 %, <50 12 % | 72 / 64 % | 34 % | 1,331 of 2,013 | 1 / 1 of 30 | 40,100 / 39,950 (never 7 / 6) | 1 / 4 (3) | 455 / 16,227 / 37,990 / 63,035 | 8 (0; 958) |
| three computer players, h+f+hauling | 334 (med 358; 342 / 327) | 67.9, <80 84 %, <50 16 % | 69 / 52 % | 39 % | 1,691 of 2,436 | 2 / 1 of 30 | 39,200 / 36,650 (never 7 / 6) | 1 / 3 (1) | 464 / 17,248 / 37,233 / 56,279 | 10 (1; 2,877) |
| three computer players, all | 352 (med 362; 361 / 343) | 67.9, <80 85 %, <50 16 % | 70 / 54 % | 40 % | 1,690 of 2,422 | 1 / 1 of 30 | 39,200 / 37,100 (never 5 / 5) | 1 / 3 (1) | 464 / 17,639 / 39,087 / 60,853 | 10 (1; 2,037) |
| three computer players, every switch off: old benchmark | 421 (med 410; 420 / 422) | hf 53.7, <80 0 %, <50 0 % | 78 / 80 % | 72 % | 0 of 921 | 1 / 2 of 30 | 33,500 / 34,400 (never 7 / 6) | 9 / 9 (10) | 1,041 / 71,573 / 177,955 / 297,526 | - |
| three computer players, h+f+hauling: old benchmark | 332 (med 342; 357 / 307) | 67.9, <80 85 %, <50 16 % | 66 / 58 % | 39 % | 1,669 of 2,402 | 2 / 3 of 30 | 42,500 / 36,500 (never 8 / 7) | 0 / 2 (1) | 501 / 19,185 / 40,308 / 57,467 | - |
| three computer players, peace, every switch off | 439 (med 401; 450 / 428) | hf 54.2, <80 0 %, <50 0 % | 64 / 75 % | 73 % | 0 of 425 | 0 / 0 of 30 | - / - (never 30 / 30) | 0 / 0 (0) | 1,443 / 74,449 / 188,140 / 314,646 | 0 (0; 0) |
| three computer players, peace, h+f | 379 (med 381; 369 / 389) | 67.5, <80 84 %, <50 17 % | 69 / 70 % | 41 % | 959 of 1,387 | 0 / 2 of 30 | - / - (never 30 / 30) | 0 / 0 (0) | 527 / 20,362 / 54,381 / 105,238 | 5 (3; 4,427) |
| three computer players, peace, h+f+hauling | 366 (med 359; 366 / 365) | 66.6, <80 86 %, <50 18 % | 63 / 62 % | 44 % | 1,023 of 1,440 | 0 / 0 of 30 | - / - (never 30 / 30) | 0 / 0 (0) | 414 / 18,450 / 34,011 / 61,211 | 11 (5; 5,423) |
| three computer players, peace, all | 365 (med 349; 358 / 372) | 66.8, <80 86 %, <50 18 % | 66 / 59 % | 42 % | 1,048 of 1,476 | 0 / 1 of 30 | - / - (never 30 / 30) | 0 / 0 (0) | 414 / 19,225 / 38,959 / 65,690 | 9 (6; 6,593) |
| three computer players, peace, every switch off: old benchmark | 451 (med 425; 462 / 439) | hf 54.0, <80 0 %, <50 0 % | 64 / 74 % | 73 % | 0 of 439 | 0 / 0 of 30 | - / - (never 30 / 30) | 0 / 0 (0) | 1,097 / 79,592 / 196,679 / 318,131 | - |
| three computer players, peace, h+f+hauling: old benchmark | 385 (med 374; 390 / 380) | 66.4, <80 87 %, <50 20 % | 64 / 58 % | 42 % | 1,106 of 1,550 | 0 / 0 of 30 | - / - (never 30 / 30) | 0 / 0 (0) | 513 / 20,590 / 44,620 / 76,586 | - |
| idle human, every switch off | 498 (med 485; 511 / 485) | hf 53.3, <80 0 %, <50 0 % | 70 / 74 % | 72 % | 0 of 1,057 | 0 / 4 of 20 | 35,600 / 35,750 (never 4 / 3) | 5 / 5 (4) | 1,855 / 66,862 / 175,768 / 317,795 | 0 (0; 0) |
| idle human, h+f | 368 (med 391; 339 / 397) | 71.9, <80 81 %, <50 9 % | 73 / 60 % | 28 % | 1,368 of 2,076 | 1 / 2 of 20 | 47,150 / 41,300 (never 7 / 5) | 0 / 1 (1) | 565 / 12,592 / 25,374 / 47,983 | 7 (1; 4,675) |
| idle human, h+f+hauling | 388 (med 406; 374 / 403) | 69.6, <80 83 %, <50 14 % | 61 / 63 % | 34 % | 1,488 of 2,185 | 1 / 0 of 20 | 37,400 / 39,200 (never 10 / 10) | 0 / 0 (0) | 369 / 19,698 / 39,177 / 63,134 | 11 (3; 5,195) |
| idle human, all | 387 (med 391; 372 / 402) | 69.6, <80 82 %, <50 13 % | 61 / 62 % | 34 % | 1,486 of 2,183 | 1 / 0 of 20 | 37,400 / 39,200 (never 10 / 10) | 0 / 0 (0) | 369 / 19,654 / 38,789 / 58,741 | 11 (3; 5,383) |
| idle human, every switch off: old benchmark | 471 (med 487; 443 / 499) | hf 53.3, <80 0 %, <50 0 % | 61 / 75 % | 73 % | 0 of 1,007 | 0 / 1 of 20 | 33,650 / 36,350 (never 7 / 6) | 6 / 6 (5) | 1,300 / 62,477 / 169,432 / 296,982 | - |
| idle human, h+f+hauling: old benchmark | 402 (med 416; 423 / 380) | 71.5, <80 79 %, <50 10 % | 55 / 55 % | 30 % | 1,399 of 2,063 | 0 / 0 of 20 | 50,000 / 49,850 (never 7 / 8) | 1 / 1 (1) | 418 / 24,450 / 52,114 / 78,569 | - |
| idle human, peace, every switch off | 525 (med 522; 520 / 531) | hf 54.4, <80 0 %, <50 0 % | 58 / 72 % | 71 % | 0 of 509 | 0 / 0 of 20 | - / - (never 20 / 20) | 0 / 0 (0) | 1,829 / 74,258 / 212,216 / 379,895 | 0 (0; 0) |
| idle human, peace, h+f | 402 (med 399; 400 / 403) | 72.0, <80 80 %, <50 9 % | 57 / 66 % | 27 % | 801 of 1,250 | 0 / 0 of 20 | - / - (never 20 / 20) | 0 / 0 (0) | 554 / 23,214 / 40,431 / 63,159 | 7 (2; 3,600) |
| idle human, peace, h+f+hauling | 418 (med 419; 409 / 426) | 69.9, <80 83 %, <50 12 % | 62 / 61 % | 33 % | 949 of 1,419 | 0 / 0 of 20 | - / - (never 20 / 20) | 0 / 0 (0) | 383 / 22,796 / 43,185 / 76,046 | 4 (1; 2,043) |
| idle human, peace, all | 418 (med 419; 409 / 426) | 69.9, <80 83 %, <50 12 % | 62 / 61 % | 33 % | 949 of 1,419 | 0 / 0 of 20 | - / - (never 20 / 20) | 0 / 0 (0) | 383 / 22,714 / 42,908 / 75,620 | 4 (1; 2,043) |
| idle human, peace, every switch off: old benchmark | 529 (med 531; 547 / 512) | hf 54.8, <80 0 %, <50 0 % | 56 / 64 % | 70 % | 0 of 514 | 0 / 0 of 20 | - / - (never 20 / 20) | 0 / 0 (0) | 1,711 / 83,854 / 225,400 / 400,481 | - |
| idle human, peace, h+f+hauling: old benchmark | 418 (med 405; 434 / 402) | 70.6, <80 81 %, <50 12 % | 60 / 55 % | 31 % | 948 of 1,411 | 0 / 0 of 20 | - / - (never 20 / 20) | 0 / 0 (0) | 499 / 17,764 / 32,989 / 60,754 | - |

- **The bench fix moves the war timing as an A/A variant would**: with every switch off the median
  first army / raid of three computer players 28,550 / 27,350 instead of 33,500 / 34,400 (raids before
  25,000 / 30,000 ticks 12 / 13 of 30 instead of 9 / 9), with an idle human 35,600 / 35,750 instead of
  33,650 / 36,350; with h+f+hauling and an idle human 37,400 / 39,200 instead of 50,000 / 49,850 (12,600
  ticks: the idle mode's median first army is noisier than the A/A run showed). People within 1..6 %.
- **The early-game margins against these baselines**: three computer players, the first army / raid
  with h+f+hauling at 39,200 / 36,650 against 28,550 / 27,350 with every switch off (raids before 25,000
  / 30,000 ticks 1 / 3 against 12 / 13); with an idle human 37,400 / 39,200 against 35,600 / 35,750
  (raids 0 / 0 against 5 / 5): 1,800 ticks of room for the median first army in that mode.

*Where the money goes* (the baselines; gold per nation over the run; the upkeep at the end per round
by kind, of the income at the end; orders refused for gold: training orders the execution found too
dear, `trainState` 6; soldier types left out for gold: the military's wants test every soldier type
against the money, `Ai.trainable`, so a dear type is left out while the money is short):

| run | income over the run | upkeep charged | research charged | military orders (gold) | other orders (gold) | orders refused for gold / soldier types left out for gold | upkeep at the end: need / farm / lux / outposts and towers / houses / rest (of the income) | motivation to 80 at the end (per round) |
|---|---|---|---|---|---|---|---|---|
| three computer players, every switch off | 904,151 | 519,115 (57 %) | 10,592 | 430.9 (53,443) | 342.9 (15,055) | 36 / 244 | 322 / 88 / 97 / 742 / 636 / 377 (61 % of 3,689) | 1,492 |
| three computer players, h+f | 677,531 | 555,301 (82 %) | 10,274 | 263.3 (34,824) | 337.7 (14,982) | 172 / 1,104 | 774 / 278 / 128 / 545 / 495 / 357 (86 % of 3,002) | 381 |
| three computer players, h+f+hauling | 655,376 | 544,447 (83 %) | 10,175 | 256.2 (31,065) | 339.3 (15,094) | 326 / 1,177 | 785 / 305 / 131 / 499 / 515 / 322 (88 % of 2,890) | 350 |
| three computer players, all | 674,136 | 554,992 (82 %) | 10,175 | 267.8 (33,575) | 345.1 (15,339) | 317 / 1,135 | 789 / 304 / 139 / 540 / 540 / 340 (87 % of 3,046) | 419 |
| three computer players, peace, every switch off | 942,134 | 576,548 (61 %) | 10,581 | 182.2 (30,702) | 221.1 (10,025) | 7 / 207 | 315 / 98 / 132 / 875 / 661 / 373 (66 % of 3,731) | 1,469 |
| three computer players, peace, h+f | 736,488 | 587,680 (80 %) | 10,183 | 129.1 (24,557) | 250.0 (11,244) | 369 / 733 | 829 / 262 / 143 / 562 / 558 / 378 (82 % of 3,349) | 643 |
| three computer players, peace, h+f+hauling | 702,210 | 602,413 (86 %) | 10,500 | 126.3 (21,813) | 243.9 (11,135) | 476 / 2,167 | 812 / 280 / 129 / 615 / 543 / 326 (90 % of 3,020) | 537 |
| three computer players, peace, all | 701,314 | 597,590 (85 %) | 10,497 | 125.5 (21,654) | 244.4 (11,136) | 448 / 2,240 | 816 / 287 / 129 / 604 / 542 / 333 (90 % of 3,017) | 526 |
| idle human, every switch off | 999,475 | 593,514 (59 %) | 10,572 | 528.4 (61,980) | 364.2 (16,170) | 5 / 161 | 412 / 110 / 130 / 781 / 737 / 446 (60 % of 4,378) | 1,711 |
| idle human, h+f | 731,265 | 623,568 (85 %) | 10,422 | 288.4 (37,185) | 341.9 (15,274) | 1,226 / 2,116 | 936 / 317 / 181 / 562 / 547 / 402 (89 % of 3,309) | 335 |
| idle human, h+f+hauling | 758,829 | 635,506 (84 %) | 10,480 | 276.3 (36,454) | 339.1 (15,309) | 1,024 / 2,386 | 961 / 306 / 176 / 640 / 586 / 384 (90 % of 3,383) | 460 |
| idle human, all | 755,297 | 636,487 (84 %) | 10,480 | 275.3 (36,091) | 338.1 (15,279) | 1,035 / 2,395 | 971 / 305 / 181 / 644 / 582 / 380 (91 % of 3,352) | 433 |
| idle human, peace, every switch off | 1,112,297 | 673,149 (61 %) | 10,582 | 218.6 (36,767) | 273.8 (12,483) | 5 / 191 | 421 / 125 / 193 / 842 / 759 / 493 (62 % of 4,573) | 1,740 |
| idle human, peace, h+f | 741,286 | 635,748 (86 %) | 10,238 | 139.3 (22,108) | 286.0 (13,001) | 571 / 2,091 | 1,041 / 318 / 190 / 582 / 577 / 456 (90 % of 3,503) | 496 |
| idle human, peace, h+f+hauling | 805,567 | 683,988 (85 %) | 10,400 | 148.4 (23,491) | 286.6 (13,118) | 402 / 1,435 | 1,007 / 329 / 173 / 682 / 608 / 425 (88 % of 3,642) | 508 |
| idle human, peace, all | 805,567 | 683,988 (85 %) | 10,400 | 148.4 (23,491) | 286.6 (13,118) | 402 / 1,435 | 1,007 / 329 / 173 / 682 / 608 / 425 (88 % of 3,642) | 508 |

- **Under the human rules the upkeep takes 80..86 % of the income over the run** (57..61 % with every
  switch off), 82..91 % at the end (60..66 %), where the need buildings alone take 25..30 % of the income (a town
  of 100 with every need closed pays 360 of its 700 gold a round for taverns, news stands, police
  stations, temples and cultural buildings), farms and works another 12..15 %; the buildings the budget
  does not gate (outposts and towers, houses, the rest) 45..48 %, about half of the upkeep.
- **Gold limits the training** under the human rules: 126..288 military orders per nation (21,700..37,200
  gold) against 182..528 (30,700..62,000), and 170..1,230 orders refused for gold per nation against
  5..36. Research costs about 10,400 gold per nation over the run in every row (1..2 % of the income),
  but while it runs it takes the whole surplus (below).
- **Motivation to 80 at the end** (the slider every town below 80 would need, without a cap): 335..643
  gold a round, 10..19 % of the income.

*The training floor's measure* (a probe of the baseline tree, seeds 3 and 4: the gold of the military's
training orders, fighters, priests and saboteurs, per 3,000-tick span and nation; mean, median, the
busiest tenth and the most of a span; orders per span):

| run | 0..30,000 ticks | 30,000..60,000 | 60,000..120,000 |
|---|---|---|---|
| three computer players, h+f+hauling | 184 / 120 / 500 / 1,460; 2.6 | 951 / 920 / 1,900 / 3,660; 7.1 | 936 / 560 / 2,340 / 4,520; 7.5 |
| three computer players, peace, h+f+hauling | 171 / 100 / 480 / 1,460; 2.6 | 951 / 920 / 1,900 / 3,240; 5.3 | 564 / 0 / 2,200 / 3,920; 2.6 |
| idle human, h+f+hauling | 242 / 100 / 840 / 1,940; 3.3 | 974 / 780 / 1,880 / 3,180; 6.3 | 1,129 / 860 / 3,160 / 5,320; 7.1 |
| three computer players, every switch off | 604 / 240 / 2,020 / 2,620; 4.8 | 1,042 / 900 / 1,940 / 2,980; 9.7 | 1,681 / 1,220 / 3,940 / 6,020; 10.8 |
| idle human, every switch off | 589 / 360 / 1,720 / 2,820; 4.3 | 1,082 / 1,060 / 2,000 / 2,580; 12.0 | 1,476 / 1,160 / 3,140 / 5,000; 9.8 |

The other training orders (builders, scholars, specialists, porters) cost 160..580 gold per span on
average. The floor of five orders of the dearest fighter, 1,900..3,000 gold once the soldiers are
researched, covers about one busy span of the military's orders.

*Why the budget refused* (a probe of the baseline tree: h+f+hauling, three computer players and the idle
human with peace, seeds 1 and 2, every 150 ticks: the budget asked for a 25-gold upkeep in every town of
every computer nation; the share of those samples refused, with the money below 2,000, and the nation's
upkeep against its income):

| ticks | 10,000 | 20,000 | 30,000 | 40,000 | 50,000 | 60,000 | 80,000 | 100,000 | 120,000 |
|---|---|---|---|---|---|---|---|---|---|
| refused | 90 % | 99 % | 100 % | 86 % | 48 % | 14 % | 13 % | 26 % | 20 % |
| money below 2,000 | 100 % | 100 % | 100 % | 88 % | 48 % | 16 % | 13 % | 26 % | 20 % |
| nation samples researching | 76 % | 100 % | 100 % | 92 % | 57 % | 39 % | 20 % | 20 % | 15 % |
| upkeep of the income | 47 % | 59 % | 67 % | 69 % | 69 % | 77 % | 91 % | 92 % | 91 % |

A refusal came with money below 2,000 in every sample: while research runs, its slider spends the whole
surplus and the money stays at a few hundred (the nations held 50..730 gold at 10,000..30,000 ticks), and
the share rule fails once the upkeep passes 60 % of the income. The order of the wants (the works, then
farms, police and need buildings) does not matter there: 99 % of the samples that refused a 25-gold upkeep
(the works) refused a 15-gold one (a farm) too (15,000..45,000 ticks). When research ends the money climbs past
2,000 and nothing is refused any more, until the upkeep has eaten the surplus: the refusals from 80,000
ticks on are nations whose money has fallen back below 2,000, most of them at 0. (In the same probe on the
final tree the research phase is the same, 90..100 % refused to 40,000 ticks, and from 70,000 ticks on
7..28 % of the samples are refused by the treasury rule with the money above 2,000; no nation at 0; the
upkeep at 82 % of the income at the end instead of 91 %.)

*This round's parts against the baselines* (h+f+hauling in all four modes, h+f in four; budget = the
treasury rule of 2.13 round 5, built; flow only = the same without the treasury carrying a shortfall
(BUDGET_ROUNDS endless: the surplus has to cover the training flow); share 25 % = the budget with the share
rule at 25 % instead of 40 %; budget + motivation = the round as built (cap 20); cap 30 = the same with the
slider capped at 30; the column "without the bonus" is the happiness the formula gives with no motivation
spending, so with the slider the stored happiness is above it):

| run | people (median; halves) | mean h from 20k, <80, <50 (without the bonus: mean, <80) | own lux open 45..74 / 75+ | food short | births failed of tried | dead / stalled | first army / raid (median; never) | raids <25k / <30k (armies <30k) | gold at 30k / 60k / 90k / end | nations at money 0 (at the end; ticks at 0 per nation) |
|---|---|---|---|---|---|---|---|---|---|---|
| three computer players, h+f+hauling: baseline | 334 (med 358; 342 / 327) | 67.9, <80 84 %, <50 16 % (67.9, <80 84 %) | 69 / 52 % | 39 % | 1,691 of 2,436 | 2 / 1 of 30 | 39,200 / 36,650 (never 7 / 6) | 1 / 3 (1) | 464 / 17,248 / 37,233 / 56,279 | 10 (1; 2,877) |
| three computer players, h+f+hauling: budget | 331 (med 347; 311 / 352) | 66.8, <80 88 %, <50 18 % (66.7, <80 88 %) | 77 / 60 % | 41 % | 1,877 of 2,655 | 3 / 1 of 30 | 39,200 / 38,300 (never 9 / 3) | 1 / 3 (1) | 516 / 18,921 / 44,603 / 63,632 | 6 (0; 387) |
| three computer players, h+f+hauling: budget, flow only | 349 (med 340; 332 / 366) | 66.7, <80 89 %, <50 18 % (66.7, <80 89 %) | 71 / 67 % | 41 % | 1,889 of 2,674 | 2 / 3 of 30 | 39,200 / 37,100 (never 6 / 5) | 1 / 3 (1) | 506 / 19,312 / 48,754 / 78,574 | 7 (0; 430) |
| three computer players, h+f+hauling: budget, share 25 % | 339 (med 353; 342 / 336) | 66.2, <80 90 %, <50 18 % (66.2, <80 90 %) | 73 / 65 % | 43 % | 1,756 of 2,494 | 1 / 2 of 30 | 40,250 / 33,500 (never 7 / 6) | 3 / 5 (0) | 465 / 10,464 / 37,869 / 67,790 | 10 (0; 2,593) |
| three computer players, h+f+hauling: **budget + motivation** | 338 (med 341; 336 / 340) | 68.8, <80 72 %, <50 16 % (66.7, <80 87 %) | 72 / 61 % | 41 % | 1,118 of 1,866 | 4 / 2 of 30 | 39,200 / 37,100 (never 7 / 5) | 1 / 3 (1) | 498 / 18,886 / 45,097 / 69,289 | 6 (0; 638) |
| three computer players, h+f+hauling: budget + motivation, cap 30 | 343 (med 342; 341 / 346) | 70.3, <80 68 %, <50 13 % (66.8, <80 86 %) | 75 / 60 % | 40 % | 1,028 of 1,844 | 2 / 1 of 30 | 39,500 / 38,300 (never 6 / 4) | 1 / 3 (1) | 497 / 17,966 / 37,925 / 54,085 | 8 (1; 1,318) |
| three computer players, peace, h+f+hauling: baseline | 366 (med 359; 366 / 365) | 66.6, <80 86 %, <50 18 % (66.6, <80 86 %) | 63 / 62 % | 44 % | 1,023 of 1,440 | 0 / 0 of 30 | - / - (never 30 / 30) | 0 / 0 (0) | 414 / 18,450 / 34,011 / 61,211 | 11 (5; 5,423) |
| three computer players, peace, h+f+hauling: budget | 387 (med 353; 391 / 383) | 65.6, <80 88 %, <50 20 % (65.6, <80 88 %) | 71 / 65 % | 46 % | 1,061 of 1,489 | 0 / 0 of 30 | - / - (never 30 / 30) | 0 / 0 (0) | 414 / 20,534 / 50,092 / 91,999 | 2 (0; 55) |
| three computer players, peace, h+f+hauling: budget, flow only | 384 (med 360; 390 / 377) | 65.3, <80 90 %, <50 21 % (65.2, <80 90 %) | 65 / 66 % | 46 % | 1,099 of 1,532 | 0 / 0 of 30 | - / - (never 30 / 30) | 0 / 0 (0) | 414 / 21,226 / 59,339 / 117,214 | 1 (0; 5) |
| three computer players, peace, h+f+hauling: budget, share 25 % | 381 (med 355; 370 / 393) | 65.6, <80 90 %, <50 20 % (65.6, <80 90 %) | 59 / 61 % | 45 % | 1,176 of 1,618 | 0 / 0 of 30 | - / - (never 30 / 30) | 0 / 0 (0) | 391 / 18,896 / 50,645 / 99,503 | 3 (1; 2,433) |
| three computer players, peace, h+f+hauling: **budget + motivation** | 374 (med 351; 371 / 378) | 67.0, <80 81 %, <50 19 % (65.8, <80 89 %) | 72 / 65 % | 44 % | 767 of 1,187 | 0 / 0 of 30 | - / - (never 30 / 30) | 0 / 0 (0) | 414 / 18,801 / 50,451 / 90,710 | 2 (0; 15) |
| three computer players, peace, h+f+hauling: budget + motivation, cap 30 | 393 (med 359; 393 / 393) | 67.3, <80 80 %, <50 16 % (65.0, <80 89 %) | 74 / 66 % | 47 % | 724 of 1,164 | 0 / 0 of 30 | - / - (never 30 / 30) | 0 / 0 (0) | 414 / 16,438 / 42,067 / 82,717 | 4 (1; 783) |
| idle human, h+f+hauling: baseline | 388 (med 406; 374 / 403) | 69.6, <80 83 %, <50 14 % (69.5, <80 83 %) | 61 / 63 % | 34 % | 1,488 of 2,185 | 1 / 0 of 20 | 37,400 / 39,200 (never 10 / 10) | 0 / 0 (0) | 369 / 19,698 / 39,177 / 63,134 | 11 (3; 5,195) |
| idle human, h+f+hauling: budget | 401 (med 391; 377 / 425) | 68.3, <80 85 %, <50 15 % (68.3, <80 85 %) | 72 / 69 % | 38 % | 1,539 of 2,266 | 0 / 3 of 20 | 39,050 / 38,900 (never 8 / 8) | 0 / 0 (0) | 369 / 21,110 / 47,250 / 91,381 | 6 (0; 788) |
| idle human, h+f+hauling: budget, flow only | 419 (med 417; 398 / 441) | 67.9, <80 86 %, <50 16 % (67.9, <80 86 %) | 67 / 71 % | 38 % | 1,689 of 2,424 | 0 / 0 of 20 | 39,050 / 38,900 (never 9 / 9) | 0 / 0 (0) | 369 / 20,887 / 48,724 / 84,261 | 6 (0; 723) |
| idle human, h+f+hauling: budget, share 25 % | 416 (med 430; 409 / 423) | 69.0, <80 85 %, <50 13 % (68.9, <80 85 %) | 60 / 67 % | 37 % | 1,519 of 2,237 | 0 / 1 of 20 | 40,550 / 41,750 (never 6 / 7) | 1 / 2 (0) | 449 / 13,714 / 33,418 / 64,138 | 6 (1; 1,118) |
| idle human, h+f+hauling: **budget + motivation** | 405 (med 416; 399 / 412) | 69.3, <80 73 %, <50 14 % (67.8, <80 85 %) | 70 / 71 % | 38 % | 1,180 of 1,938 | 0 / 0 of 20 | 39,050 / 39,200 (never 8 / 8) | 0 / 0 (0) | 369 / 18,607 / 39,130 / 73,489 | 7 (0; 2,228) |
| idle human, h+f+hauling: budget + motivation, cap 30 | 419 (med 417; 400 / 437) | 70.5, <80 70 %, <50 12 % (67.8, <80 86 %) | 59 / 68 % | 38 % | 949 of 1,691 | 0 / 0 of 20 | 39,050 / 39,200 (never 9 / 9) | 0 / 0 (0) | 369 / 15,946 / 33,927 / 60,110 | 6 (0; 483) |
| idle human, peace, h+f+hauling: baseline | 418 (med 419; 409 / 426) | 69.9, <80 83 %, <50 12 % (69.8, <80 83 %) | 62 / 61 % | 33 % | 949 of 1,419 | 0 / 0 of 20 | - / - (never 20 / 20) | 0 / 0 (0) | 383 / 22,796 / 43,185 / 76,046 | 4 (1; 2,043) |
| idle human, peace, h+f+hauling: budget | 430 (med 408; 422 / 437) | 68.9, <80 83 %, <50 14 % (68.8, <80 83 %) | 58 / 60 % | 35 % | 1,016 of 1,499 | 0 / 1 of 20 | - / - (never 20 / 20) | 0 / 0 (0) | 383 / 23,225 / 55,440 / 112,959 | 1 (0; 83) |
| idle human, peace, h+f+hauling: budget, flow only | 426 (med 426; 430 / 421) | 68.7, <80 86 %, <50 14 % (68.7, <80 86 %) | 62 / 64 % | 35 % | 968 of 1,436 | 0 / 0 of 20 | - / - (never 20 / 20) | 0 / 0 (0) | 383 / 23,330 / 53,370 / 108,745 | 1 (0; 295) |
| idle human, peace, h+f+hauling: budget, share 25 % | 440 (med 447; 445 / 436) | 68.3, <80 87 %, <50 14 % (68.3, <80 87 %) | 63 / 68 % | 36 % | 1,023 of 1,499 | 0 / 0 of 20 | - / - (never 20 / 20) | 0 / 0 (0) | 554 / 14,600 / 41,716 / 92,607 | 4 (0; 88) |
| idle human, peace, h+f+hauling: **budget + motivation** | 425 (med 429; 422 / 429) | 70.1, <80 73 %, <50 14 % (68.8, <80 83 %) | 69 / 64 % | 36 % | 648 of 1,127 | 0 / 0 of 20 | - / - (never 20 / 20) | 0 / 0 (0) | 383 / 22,922 / 53,760 / 106,424 | 2 (0; 93) |
| idle human, peace, h+f+hauling: budget + motivation, cap 30 | 425 (med 435; 425 / 426) | 71.3, <80 70 %, <50 12 % (69.2, <80 81 %) | 62 / 68 % | 35 % | 554 of 1,024 | 0 / 0 of 20 | - / - (never 20 / 20) | 0 / 0 (0) | 383 / 20,000 / 42,397 / 86,877 | 2 (0; 55) |
| three computer players, h+f: baseline | 324 (med 318; 315 / 334) | 70.2, <80 82 %, <50 12 % (70.2, <80 82 %) | 72 / 64 % | 34 % | 1,331 of 2,013 | 1 / 1 of 30 | 40,100 / 39,950 (never 7 / 6) | 1 / 4 (3) | 455 / 16,227 / 37,990 / 63,035 | 8 (0; 958) |
| three computer players, h+f: budget | 329 (med 332; 321 / 337) | 68.6, <80 85 %, <50 14 % (68.6, <80 85 %) | 79 / 65 % | 38 % | 1,555 of 2,272 | 2 / 6 of 30 | 40,700 / 37,850 (never 5 / 6) | 1 / 4 (3) | 453 / 17,418 / 42,834 / 70,085 | 6 (0; 1,012) |
| three computer players, h+f: **budget + motivation** | 341 (med 331; 343 / 338) | 70.1, <80 70 %, <50 14 % (68.1, <80 86 %) | 70 / 65 % | 38 % | 1,014 of 1,750 | 1 / 2 of 30 | 38,600 / 37,550 (never 8 / 8) | 1 / 4 (3) | 453 / 16,040 / 38,288 / 66,241 | 4 (0; 1,040) |
| three computer players, h+f: budget + motivation, cap 30 | 338 (med 356; 327 / 349) | 71.7, <80 67 %, <50 11 % (68.4, <80 86 %) | 76 / 70 % | 38 % | 883 of 1,667 | 1 / 3 of 30 | 40,100 / 37,850 (never 7 / 7) | 1 / 4 (3) | 453 / 14,230 / 35,608 / 57,408 | 5 (0; 955) |
| three computer players, peace, h+f: baseline | 379 (med 381; 369 / 389) | 67.5, <80 84 %, <50 17 % (67.5, <80 84 %) | 69 / 70 % | 41 % | 959 of 1,387 | 0 / 2 of 30 | - / - (never 30 / 30) | 0 / 0 (0) | 527 / 20,362 / 54,381 / 105,238 | 5 (3; 4,427) |
| three computer players, peace, h+f: budget | 372 (med 365; 375 / 369) | 66.9, <80 88 %, <50 18 % (66.8, <80 88 %) | 60 / 70 % | 41 % | 965 of 1,394 | 0 / 0 of 30 | - / - (never 30 / 30) | 0 / 0 (0) | 544 / 22,084 / 60,148 / 112,999 | 5 (1; 2,327) |
| three computer players, peace, h+f: **budget + motivation** | 372 (med 357; 376 / 369) | 68.9, <80 76 %, <50 14 % (67.4, <80 86 %) | 68 / 70 % | 41 % | 587 of 1,002 | 0 / 0 of 30 | - / - (never 30 / 30) | 0 / 0 (0) | 546 / 19,893 / 59,004 / 118,241 | 5 (1; 2,083) |
| three computer players, peace, h+f: budget + motivation, cap 30 | 374 (med 369; 377 / 370) | 68.8, <80 76 %, <50 15 % (66.5, <80 88 %) | 75 / 73 % | 43 % | 588 of 1,019 | 0 / 0 of 30 | - / - (never 30 / 30) | 0 / 0 (0) | 544 / 17,804 / 50,600 / 102,093 | 6 (1; 2,245) |
| idle human, h+f: baseline | 368 (med 391; 339 / 397) | 71.9, <80 81 %, <50 9 % (71.8, <80 81 %) | 73 / 60 % | 28 % | 1,368 of 2,076 | 1 / 2 of 20 | 47,150 / 41,300 (never 7 / 5) | 0 / 1 (1) | 565 / 12,592 / 25,374 / 47,983 | 7 (1; 4,675) |
| idle human, h+f: budget | 399 (med 402; 405 / 392) | 69.8, <80 87 %, <50 11 % (69.7, <80 87 %) | 72 / 73 % | 34 % | 1,623 of 2,400 | 0 / 1 of 20 | 41,450 / 39,950 (never 7 / 6) | 0 / 1 (1) | 592 / 13,383 / 41,284 / 71,703 | 3 (0; 303) |
| idle human, h+f: **budget + motivation** | 409 (med 420; 392 / 426) | 71.0, <80 70 %, <50 11 % (68.8, <80 86 %) | 80 / 73 % | 35 % | 1,114 of 2,007 | 0 / 5 of 20 | 44,750 / 41,750 (never 6 / 5) | 0 / 1 (1) | 551 / 11,558 / 33,397 / 69,782 | 6 (0; 1,320) |
| idle human, h+f: budget + motivation, cap 30 | 407 (med 429; 377 / 436) | 71.6, <80 69 %, <50 11 % (68.6, <80 86 %) | 81 / 74 % | 37 % | 944 of 1,759 | 0 / 0 of 20 | 41,750 / 41,450 (never 8 / 7) | 0 / 1 (1) | 548 / 11,314 / 28,166 / 60,053 | 4 (0; 555) |
| idle human, peace, h+f: baseline | 402 (med 399; 400 / 403) | 72.0, <80 80 %, <50 9 % (72.0, <80 80 %) | 57 / 66 % | 27 % | 801 of 1,250 | 0 / 0 of 20 | - / - (never 20 / 20) | 0 / 0 (0) | 554 / 23,214 / 40,431 / 63,159 | 7 (2; 3,600) |
| idle human, peace, h+f: budget | 404 (med 398; 402 / 406) | 70.9, <80 82 %, <50 11 % (70.9, <80 82 %) | 66 / 63 % | 28 % | 843 of 1,286 | 0 / 0 of 20 | - / - (never 20 / 20) | 0 / 0 (0) | 511 / 21,647 / 47,226 / 80,710 | 1 (0; 3) |
| idle human, peace, h+f: **budget + motivation** | 411 (med 419; 431 / 392) | 71.8, <80 71 %, <50 10 % (70.1, <80 84 %) | 71 / 61 % | 31 % | 524 of 984 | 0 / 0 of 20 | - / - (never 20 / 20) | 0 / 0 (0) | 551 / 20,942 / 42,420 / 76,027 | 2 (0; 93) |
| idle human, peace, h+f: budget + motivation, cap 30 | 406 (med 408; 402 / 409) | 72.8, <80 69 %, <50 9 % (70.7, <80 82 %) | 70 / 67 % | 29 % | 463 of 916 | 0 / 0 of 20 | - / - (never 20 / 20) | 0 / 0 (0) | 551 / 19,225 / 37,049 / 67,212 | 3 (0; 438) |

| run | motivation paid (of the income) | slider: town samples with it, mean slider, samples lifted to 80 | military orders (gold) | orders refused for gold / soldier types left out for gold | upkeep charged over the run (of the income); upkeep at the end: need / farm / lux / outposts and towers / houses / rest | people at 40k / 60k / 80k / 120k |
|---|---|---|---|---|---|---|
| three computer players, h+f+hauling: baseline | 0 (0 %) | 0 %, - %, 0 % | 256.2 (31,065) | 326 / 1,177 | 544,447 (83 %); 785 / 305 / 131 / 499 / 515 / 322 (88 % of 2,890) | 133 / 220 / 284 / 334 |
| three computer players, h+f+hauling: budget | 0 (0 %) | 0 %, - %, 0 % | 278.5 (34,509) | 71 / 628 | 532,625 (81 %); 675 / 268 / 128 / 567 / 522 / 314 (88 % of 2,805) | 134 / 219 / 282 / 331 |
| three computer players, h+f+hauling: budget, flow only | 0 (0 %) | 0 %, - %, 0 % | 305.3 (36,101) | 77 / 588 | 528,568 (79 %); 680 / 269 / 135 / 593 / 544 / 336 (84 % of 3,048) | 134 / 222 / 285 / 349 |
| three computer players, h+f+hauling: budget, share 25 % | 0 (0 %) | 0 %, - %, 0 % | 276.5 (33,867) | 430 / 1,100 | 514,742 (80 %); 655 / 257 / 105 / 552 / 539 / 307 (84 % of 2,875) | 127 / 212 / 285 / 339 |
| three computer players, h+f+hauling: **budget + motivation** | 15,986 (2 %) | 23 %, 9.7 %, 15 % | 276.5 (33,793) | 67 / 649 | 523,934 (79 %); 725 / 297 / 123 / 517 / 513 / 326 (85 % of 2,944) | 133 / 230 / 290 / 338 |
| three computer players, h+f+hauling: budget + motivation, cap 30 | 30,287 (4 %) | 29 %, 12.3 %, 19 % | 299.8 (36,885) | 132 / 813 | 541,613 (79 %); 715 / 280 / 107 / 579 / 532 / 320 (87 % of 2,920) | 134 / 241 / 298 / 343 |
| three computer players, peace, h+f+hauling: baseline | 0 (0 %) | 0 %, - %, 0 % | 126.3 (21,813) | 476 / 2,167 | 602,413 (86 %); 812 / 280 / 129 / 615 / 543 / 326 (90 % of 3,020) | 145 / 249 / 315 / 366 |
| three computer players, peace, h+f+hauling: budget | 0 (0 %) | 0 %, - %, 0 % | 139.1 (23,677) | 8 / 371 | 595,097 (81 %); 752 / 278 / 148 / 641 / 573 / 347 (84 % of 3,259) | 145 / 249 / 325 / 387 |
| three computer players, peace, h+f+hauling: budget, flow only | 0 (0 %) | 0 %, - %, 0 % | 140.9 (24,268) | 6 / 334 | 586,056 (78 %); 715 / 258 / 144 / 645 / 568 / 356 (80 % of 3,377) | 145 / 250 / 323 / 384 |
| three computer players, peace, h+f+hauling: budget, share 25 % | 0 (0 %) | 0 %, - %, 0 % | 133.5 (23,023) | 153 / 668 | 592,829 (81 %); 716 / 277 / 157 / 610 / 574 / 345 (83 % of 3,239) | 142 / 250 / 324 / 381 |
| three computer players, peace, h+f+hauling: **budget + motivation** | 9,896 (1 %) | 13 %, 9.9 %, 8 % | 137.0 (23,087) | 6 / 326 | 601,399 (81 %); 754 / 289 / 120 / 678 / 552 / 337 (86 % of 3,192) | 146 / 260 / 332 / 374 |
| three computer players, peace, h+f+hauling: budget + motivation, cap 30 | 19,820 (3 %) | 16 %, 13.7 %, 10 % | 141.1 (24,087) | 29 / 645 | 596,409 (80 %); 763 / 275 / 149 / 632 / 574 / 338 (84 % of 3,248) | 147 / 262 / 335 / 393 |
| idle human, h+f+hauling: baseline | 0 (0 %) | 0 %, - %, 0 % | 276.3 (36,454) | 1,024 / 2,386 | 635,506 (84 %); 961 / 306 / 176 / 640 / 586 / 384 (90 % of 3,383) | 148 / 251 / 327 / 388 |
| idle human, h+f+hauling: budget | 0 (0 %) | 0 %, - %, 0 % | 277.7 (37,466) | 180 / 604 | 625,195 (80 %); 844 / 288 / 130 / 649 / 605 / 387 (83 % of 3,488) | 149 / 253 / 335 / 401 |
| idle human, h+f+hauling: budget, flow only | 0 (0 %) | 0 %, - %, 0 % | 317.5 (42,180) | 211 / 910 | 620,952 (80 %); 829 / 272 / 150 / 691 / 635 / 410 (83 % of 3,592) | 149 / 250 / 329 / 419 |
| idle human, h+f+hauling: budget, share 25 % | 0 (0 %) | 0 %, - %, 0 % | 321.8 (39,603) | 403 / 1,200 | 677,217 (84 %); 884 / 301 / 166 / 746 / 643 / 427 (88 % of 3,617) | 141 / 265 / 359 / 416 |
| idle human, h+f+hauling: **budget + motivation** | 15,614 (2 %) | 18 %, 8.9 %, 13 % | 282.5 (36,620) | 382 / 1,518 | 637,775 (81 %); 878 / 281 / 149 / 684 / 608 / 399 (83 % of 3,610) | 152 / 258 / 339 / 405 |
| idle human, h+f+hauling: budget + motivation, cap 30 | 26,863 (3 %) | 24 %, 11.8 %, 16 % | 301.4 (40,445) | 234 / 1,010 | 638,107 (81 %); 888 / 302 / 144 / 707 / 620 / 394 (85 % of 3,580) | 151 / 259 / 344 / 419 |
| idle human, peace, h+f+hauling: baseline | 0 (0 %) | 0 %, - %, 0 % | 148.4 (23,491) | 402 / 1,435 | 683,988 (85 %); 1,007 / 329 / 173 / 682 / 608 / 425 (88 % of 3,642) | 140 / 253 / 351 / 418 |
| idle human, peace, h+f+hauling: budget | 0 (0 %) | 0 %, - %, 0 % | 153.7 (23,592) | 55 / 463 | 667,333 (81 %); 914 / 315 / 174 / 666 / 623 / 457 (81 % of 3,875) | 140 / 257 / 348 / 430 |
| idle human, peace, h+f+hauling: budget, flow only | 0 (0 %) | 0 %, - %, 0 % | 155.7 (24,824) | 96 / 638 | 670,839 (81 %); 856 / 289 / 161 / 737 / 623 / 438 (83 % of 3,751) | 140 / 258 / 351 / 426 |
| idle human, peace, h+f+hauling: budget, share 25 % | 0 (0 %) | 0 %, - %, 0 % | 156.8 (25,466) | 37 / 729 | 659,716 (82 %); 935 / 293 / 184 / 661 / 632 / 435 (84 % of 3,726) | 136 / 257 / 373 / 440 |
| idle human, peace, h+f+hauling: **budget + motivation** | 12,106 (1 %) | 15 %, 9.6 %, 10 % | 154.7 (23,923) | 50 / 437 | 680,585 (80 %); 910 / 322 / 184 / 686 / 624 / 439 (85 % of 3,724) | 143 / 270 / 375 / 425 |
| idle human, peace, h+f+hauling: budget + motivation, cap 30 | 21,508 (3 %) | 18 %, 12.3 %, 12 % | 154.8 (24,533) | 51 / 415 | 678,804 (81 %); 914 / 315 / 163 / 684 / 631 / 437 (85 % of 3,682) | 143 / 269 / 363 / 425 |
| three computer players, h+f: baseline | 0 (0 %) | 0 %, - %, 1 % | 263.3 (34,824) | 172 / 1,104 | 555,301 (82 %); 774 / 278 / 128 / 545 / 495 / 357 (86 % of 3,002) | 130 / 206 / 273 / 324 |
| three computer players, h+f: budget | 0 (0 %) | 0 %, - %, 1 % | 295.4 (38,460) | 139 / 607 | 545,850 (80 %); 760 / 255 / 124 / 512 / 513 / 366 (85 % of 2,993) | 130 / 208 / 267 / 329 |
| three computer players, h+f: **budget + motivation** | 19,025 (3 %) | 24 %, 8.9 %, 16 % | 283.3 (39,449) | 91 / 569 | 550,862 (79 %); 777 / 279 / 137 / 488 / 516 / 363 (83 % of 3,087) | 130 / 217 / 281 / 341 |
| three computer players, h+f: budget + motivation, cap 30 | 30,945 (4 %) | 29 %, 11.9 %, 19 % | 283.3 (36,666) | 235 / 964 | 543,916 (78 %); 738 / 276 / 134 / 489 / 510 / 368 (83 % of 3,018) | 130 / 218 / 282 / 338 |
| three computer players, peace, h+f: baseline | 0 (0 %) | 0 %, - %, 1 % | 129.1 (24,557) | 369 / 733 | 587,680 (80 %); 829 / 262 / 143 / 562 / 558 / 378 (82 % of 3,349) | 132 / 226 / 308 / 379 |
| three computer players, peace, h+f: budget | 0 (0 %) | 0 %, - %, 0 % | 128.8 (23,049) | 136 / 465 | 578,673 (79 %); 794 / 260 / 145 / 560 / 548 / 375 (81 % of 3,295) | 133 / 229 / 308 / 372 |
| three computer players, peace, h+f: **budget + motivation** | 13,246 (2 %) | 16 %, 9.3 %, 10 % | 128.1 (23,627) | 106 / 409 | 583,881 (77 %); 808 / 272 / 143 / 520 / 542 / 365 (79 % of 3,345) | 134 / 241 / 317 / 372 |
| three computer players, peace, h+f: budget + motivation, cap 30 | 20,337 (3 %) | 20 %, 12.6 %, 12 % | 129.8 (24,444) | 136 / 552 | 590,386 (78 %); 824 / 257 / 148 / 555 / 554 / 368 (80 % of 3,366) | 134 / 245 / 318 / 374 |
| idle human, h+f: baseline | 0 (0 %) | 0 %, - %, 1 % | 288.4 (37,185) | 1,226 / 2,116 | 623,568 (85 %); 936 / 317 / 181 / 562 / 547 / 402 (89 % of 3,309) | 137 / 229 / 309 / 368 |
| idle human, h+f: budget | 0 (0 %) | 0 %, - %, 0 % | 335.3 (43,567) | 126 / 527 | 630,531 (82 %); 961 / 296 / 184 / 630 / 603 / 487 (87 % of 3,613) | 135 / 224 / 327 / 399 |
| idle human, h+f: **budget + motivation** | 23,746 (3 %) | 25 %, 9.2 %, 17 % | 356.1 (44,155) | 689 / 1,650 | 624,426 (79 %); 885 / 305 / 154 / 648 / 610 / 433 (82 % of 3,718) | 138 / 234 / 338 / 409 |
| idle human, h+f: budget + motivation, cap 30 | 33,393 (4 %) | 27 %, 11.6 %, 17 % | 335.8 (42,915) | 417 / 1,277 | 623,590 (79 %); 892 / 290 / 173 / 596 / 602 / 426 (82 % of 3,610) | 138 / 240 / 344 / 407 |
| idle human, peace, h+f: baseline | 0 (0 %) | 0 %, - %, 1 % | 139.3 (22,108) | 571 / 2,091 | 635,748 (86 %); 1,041 / 318 / 190 / 582 / 577 / 456 (90 % of 3,503) | 137 / 226 / 311 / 402 |
| idle human, peace, h+f: budget | 0 (0 %) | 0 %, - %, 0 % | 144.3 (22,806) | 9 / 350 | 625,157 (83 %); 957 / 325 / 193 / 609 / 583 / 437 (87 % of 3,555) | 137 / 225 / 313 / 404 |
| idle human, peace, h+f: **budget + motivation** | 14,969 (2 %) | 19 %, 9.0 %, 13 % | 148.8 (23,504) | 92 / 634 | 618,387 (82 %); 928 / 322 / 178 / 641 / 585 / 411 (87 % of 3,525) | 137 / 229 / 319 / 411 |
| idle human, peace, h+f: budget + motivation, cap 30 | 19,741 (3 %) | 20 %, 11.4 %, 13 % | 146.1 (22,993) | 126 / 797 | 625,277 (83 %); 935 / 321 / 166 / 617 / 585 / 440 (87 % of 3,530) | 137 / 235 / 322 / 406 |

- **What the round does not change.** The research phase: the budget refuses the works and farms of
  the growing towns as before (90..100 % of the probe's samples from 20,000 ticks until research is
  complete), since the money stays below the floor; the reason is the original's research slider, and
  the one variant that let more upkeep in there (share 25 %, below) did worse. The own luxury is not open
  less often (slightly more, inside the A/A spread), and the budget alone costs 1..2 points of happiness.
- **The budget** (the treasury rule with the training floor) **cuts the bankruptcies of the late game**:
  nations that stood at money 0 at some time 6 / 2 / 6 / 1 instead of 10 / 11 / 11 / 4 (h+f+hauling; with h+f 6 / 5 / 3
  / 1 instead of 8 / 5 / 7 / 7), none at the end instead of 1 / 5 / 3 / 1, and with h+f+hauling 55..790 ticks
  at 0 per nation instead of 2,000..5,400; the 50-tick samples at money 0 after 50,000 ticks 7 / 0 / 132 / 11
  instead of 1,275 / 3,249 / 1,965 / 810 (with h+f 350 / 1,246 / 3 / 0 instead of 319 / 2,509 / 1,713 /
  1,439: not fewer with three computer players at war). Those before 50,000 ticks (5..450 per row) are the
  research phase's and stay. The upkeep ends at 81..88 % of the income instead of 88..90 %, the
  need buildings' share of it lower (675..914 gold a round at the end instead of 785..1,007), and the mean h
  is 1.0..1.3 points lower with h+f+hauling and 0.6..2.1 with h+f, in all eight rows (A/A: 0.9): the price
  of the refused need buildings, small but consistent. Gold at the end 64,000..113,000 instead of
  56,000..76,000; orders refused for gold 8..180 instead of 326..1,024, the military's orders slightly up
  (139..278 instead of 126..276); people within the noise (-1..+6 %, h+f -2..+8 %). The research phase is
  unchanged (the money stays below the floor). The first army and raid are not earlier than with every
  switch off (three computer players 39,200 / 38,300, raids before 25,000 / 30,000 ticks 1 / 3; idle human
  39,050 / 38,900, 0 / 0). The stalls (3 of 20 with an idle human, 6 of 30 with h+f and three computer
  players) are all the X case of round 2: the map's stone used up but for 3..11 stones, so the flag counts
  them as B; none is a wood flag. Counted with the X flags (idle with the stone gone), the nations flagged
  at the end are 6 / 26 / 13 / 18 against 12 / 28 / 11 / 20 (h+f 14 / 23 / 8 / 16 against 9 / 22 / 12 / 18);
  the old and the new benchmark, an A/A pair, differ by up to 4 (10 / 27 / 15 / 17 against 12 / 28 / 11 /
  20), so the 14 against 9 is at the edge of that spread.
- **Flow only** (no treasury for a shortfall) is the same within the noise (people -1..+5 %, the mean h
  equal, more gold kept: 79,000..117,000 at the end). Kept: the treasury rule, which spends a large
  treasury when it is there, as the maintainer's "from the treasury" asks.
- **Share 25 %** (more need buildings while research runs) slows the early game: people at 40,000 ticks
  2..8 % lower in all eight rows, the first raid of three computer players at 33,500 instead of 38,300 with
  raids before 25,000 / 30,000 ticks 3 / 5 (idle human 1 / 2 instead of 0 / 0), more nations at money 0;
  no gain in happiness. Dropped: the research share stays at 40 %.
- **The motivation slider** (on the budget) costs 10,000..24,000 gold per nation over the run (1..3 % of
  the income; 16,000 / 9,900 / 15,600 / 12,100 with h+f+hauling), set in 13..25 % of the town samples
  from 20,000 ticks at a mean 9..10 %, and lifts 8..17 % of them to 80 or more. It was paid when set
  (paid of set: equal to within a few gold). Against the budget alone: the mean h 1.2..2.0 points higher in all eight
  rows (h+f+hauling 68.8 / 67.0 / 69.3 / 70.1 against 66.8 / 65.6 / 68.3 / 68.9), the share below 80 at
  70..81 % instead of 82..88 %, the failed births 23..40 % fewer. The births themselves hardly change
  (tried minus failed 748 / 420 / 758 / 479 against 778 / 428 / 727 / 483): a town at 80 fills its free
  places sooner, but the places are what limits it. So people grow faster for a while, 2..5 % at 60,000
  ticks and 1..8 % at 80,000 in all eight rows, and end equal (-3..+4 %, within the noise): by then the
  houses are full and the map's stone, which new houses need, is nearly used up (below). Each of those
  differences is inside the A/A spread; that all eight point the same way, and that cap 30 (another set of
  worlds) is ahead of the budget alone at 60,000 ticks in all eight rows too, makes the mid-game gain
  likely, small as it is. In the idle-human mode the slider keeps the treasury nearer the floor and
  leaves less to fall back on: the ticks at money 0 per nation 2,228 against 788 with the budget alone
  (h+f 1,320 against 303), 696 samples after 50,000 ticks against 132. The training is untouched: the
  military's orders 276 / 137 / 283 / 155 against 279 / 139 / 278 / 154 with the budget alone, their gold
  equal within 3 %; orders refused for gold 6..382 (h+f 91..689) against 8..180 (9..139): more in the idle
  mode, where the slider keeps the treasury lower, without fewer orders. The first army and raid are not earlier than with every switch off: three
  computer players 39,200 / 37,100 (h+f 38,600 / 37,550), raids before 25,000 / 30,000 ticks 1 / 3 (1 / 4) as
  in the baseline; idle human 39,050 / 39,200 (h+f 44,750 / 41,750), 0 / 0 (0 / 1). Dead nations 4 of 30
  with three computer players and h+f+hauling against 2 in the baseline (1 against 3 is the A/A spread).
- **Cap 30** spends twice the gold (20,000..33,000, 3..4 % of the income), lifts a few more towns (10..19 %
  of the samples) and the mean h by another -0.1..+1.6 points; people within the noise of cap 20 (-1..+5 %),
  gold at the end 54,000..102,000. Kept: cap 20, the cheaper.
- **Against the baselines, the round as built** (h+f+hauling): people 338 / 374 / 405 / 425 against 334 /
  366 / 388 / 418 (+1..+4 %), the mean h 68.8 / 67.0 / 69.3 / 70.1 against 67.9 / 66.6 / 69.6 / 69.9, the
  share below 80 72 / 81 / 73 / 73 % against 84 / 86 / 83 / 83 %, the failed births 1,118 / 767 / 1,180 /
  648 against 1,691 / 1,023 / 1,488 / 949, the nations at money 0 6 / 2 / 7 / 2 (none at the end) against 10
  / 11 / 11 / 4 (10 at the end), gold at the end 69,000..106,000 against 56,000..76,000. The own luxury is
  open a little more often (45..74: 69..72 % against 61..69 %; inside the A/A spread), food short 0..4
  points more often (A/A: 2). With h+f: people 341 / 372 / 409 / 411 against 324 / 379 / 368 / 402 (-2..+11 %),
  the mean h 70.1 / 68.9 / 71.0 / 71.8 against 70.2 / 67.5 / 71.9 / 72.0.
- **The wood deliveries of round 3** (`toWorks`): a probe of twelve worlds (h+f+hauling, three computer
  players and the idle human with and without peace, seeds 1..3) against a copy without the wood deliveries:
  1.3..4.8 % of the wood reaching the stores or the works goes straight to the works; the store at 0 wood in
  0.0..5.4 % (mean 1.0 %) of the samples of the towns with a works, without the deliveries 0.0..2.5 % (mean
  1.1 %), different worlds both; works asking for wood 6..46 % of their active samples against 9..49 %; no
  town at 0 wood for 5,000 ticks in either, and no wood flag at any report of the 480 benchmark runs of this
  round with the happiness switch. No guard needed.

*Off is unchanged.* The round adds no persistent state (the snapshot stays at version 32) and acts only
under the happiness switch (`humanBudget` and `humanMotivation` follow it; `affordable` is called only by
the planner's human-rule wants). The 40 benchmark runs of the final tree with every switch off (four
modes, ten seeds) print the same JSON lines as the baselines', the world hash at every report included,
40 of 40; its runs with h+f and h+f+hauling are those of the row "budget + motivation" above, 80 of 80 (the same JSON lines). The
world hashes at 10,000, 20,000 and 30,000 ticks of free-play worlds played without the benchmark (Classic
and Enhanced, an idle human and three computer players, seeds 473942186, 1, 2, the Enhanced three-computer
worlds also with `--peace 120000`; with no switch, with food + imports and with vision alone; Classic
worlds also given every bit, 127) are identical to 1ed0785's, 51 of 51, and a Classic world given every
bit hashes as one given none, 6 of 6.

*With all four human rules* (the final tree; all = h+f+hauling+imports, which within the noise plays like
h+f+hauling, as in the baselines):

| run | people (median; halves) | mean h from 20k, <80, <50 (without the bonus: mean, <80) | own lux open 45..74 / 75+ | food short | births failed of tried | dead / stalled | first army / raid (median; never) | raids <25k / <30k (armies <30k) | gold at 30k / 60k / 90k / end | nations at money 0 (at the end; ticks at 0 per nation) |
|---|---|---|---|---|---|---|---|---|---|---|
| three computer players, all: baseline | 352 (med 362; 361 / 343) | 67.9, <80 85 %, <50 16 % (67.9, <80 85 %) | 70 / 54 % | 40 % | 1,690 of 2,422 | 1 / 1 of 30 | 39,200 / 37,100 (never 5 / 5) | 1 / 3 (1) | 464 / 17,639 / 39,087 / 60,853 | 10 (1; 2,037) |
| three computer players, all: **round 5** | 341 (med 329; 334 / 348) | 69.0, <80 71 %, <50 16 % (66.8, <80 87 %) | 71 / 62 % | 41 % | 1,098 of 1,865 | 2 / 5 of 30 | 39,200 / 36,350 (never 7 / 7) | 1 / 3 (1) | 498 / 18,943 / 43,351 / 66,209 | 8 (1; 655) |
| three computer players, peace, all: baseline | 365 (med 349; 358 / 372) | 66.8, <80 86 %, <50 18 % (66.7, <80 86 %) | 66 / 59 % | 42 % | 1,048 of 1,476 | 0 / 1 of 30 | - / - (never 30 / 30) | 0 / 0 (0) | 414 / 19,225 / 38,959 / 65,690 | 9 (6; 6,593) |
| three computer players, peace, all: **round 5** | 387 (med 353; 387 / 387) | 67.6, <80 79 %, <50 18 % (66.3, <80 87 %) | 68 / 67 % | 43 % | 791 of 1,217 | 0 / 0 of 30 | - / - (never 30 / 30) | 0 / 0 (0) | 414 / 19,314 / 49,279 / 92,770 | 2 (0; 15) |
| idle human, all: baseline | 387 (med 391; 372 / 402) | 69.6, <80 82 %, <50 13 % (69.6, <80 82 %) | 61 / 62 % | 34 % | 1,486 of 2,183 | 1 / 0 of 20 | 37,400 / 39,200 (never 10 / 10) | 0 / 0 (0) | 369 / 19,654 / 38,789 / 58,741 | 11 (3; 5,383) |
| idle human, all: **round 5** | 402 (med 416; 394 / 411) | 69.6, <80 72 %, <50 14 % (68.0, <80 85 %) | 68 / 68 % | 38 % | 1,164 of 1,921 | 0 / 0 of 20 | 39,050 / 39,200 (never 8 / 8) | 0 / 0 (0) | 369 / 18,604 / 38,536 / 71,157 | 7 (0; 2,228) |
| idle human, peace, all: baseline | 418 (med 419; 409 / 426) | 69.9, <80 83 %, <50 12 % (69.8, <80 83 %) | 62 / 61 % | 33 % | 949 of 1,419 | 0 / 0 of 20 | - / - (never 20 / 20) | 0 / 0 (0) | 383 / 22,714 / 42,908 / 75,620 | 4 (1; 2,043) |
| idle human, peace, all: **round 5** | 428 (med 429; 423 / 434) | 70.1, <80 72 %, <50 15 % (68.7, <80 82 %) | 67 / 68 % | 37 % | 658 of 1,142 | 0 / 0 of 20 | - / - (never 20 / 20) | 0 / 0 (0) | 383 / 22,813 / 51,994 / 102,853 | 2 (0; 93) |

| run | motivation paid (of the income) | slider: town samples with it, mean slider, samples lifted to 80 | military orders (gold) | orders refused for gold / soldier types left out for gold | upkeep charged over the run (of the income); upkeep at the end: need / farm / lux / outposts and towers / houses / rest | people at 40k / 60k / 80k / 120k |
|---|---|---|---|---|---|---|
| three computer players, all: baseline | 0 (0 %) | 0 %, - %, 0 % | 267.8 (33,575) | 317 / 1,135 | 554,992 (82 %); 789 / 304 / 139 / 540 / 540 / 340 (87 % of 3,046) | 133 / 221 / 289 / 352 |
| three computer players, all: **round 5** | 18,303 (3 %) | 24 %, 9.6 %, 16 % | 306.8 (35,198) | 77 / 840 | 526,926 (78 %); 705 / 296 / 119 / 531 / 524 / 329 (84 % of 2,966) | 133 / 231 / 295 / 341 |
| three computer players, peace, all: baseline | 0 (0 %) | 0 %, - %, 0 % | 125.5 (21,654) | 448 / 2,240 | 597,590 (85 %); 816 / 287 / 129 / 604 / 542 / 333 (90 % of 3,017) | 145 / 250 / 316 / 365 |
| three computer players, peace, all: **round 5** | 9,862 (1 %) | 13 %, 9.9 %, 9 % | 141.5 (23,988) | 7 / 330 | 604,658 (80 %); 765 / 282 / 128 / 671 / 569 / 348 (83 % of 3,332) | 147 / 259 / 331 / 387 |
| idle human, all: baseline | 0 (0 %) | 0 %, - %, 1 % | 275.3 (36,091) | 1,035 / 2,395 | 636,487 (84 %); 971 / 305 / 181 / 644 / 582 / 380 (91 % of 3,352) | 148 / 251 / 328 / 387 |
| idle human, all: **round 5** | 15,898 (2 %) | 19 %, 8.9 %, 13 % | 281.5 (36,469) | 382 / 1,481 | 638,012 (81 %); 878 / 284 / 146 / 695 / 604 / 408 (84 % of 3,589) | 152 / 257 / 339 / 402 |
| idle human, peace, all: baseline | 0 (0 %) | 0 %, - %, 0 % | 148.4 (23,491) | 402 / 1,435 | 683,988 (85 %); 1,007 / 329 / 173 / 682 / 608 / 425 (88 % of 3,642) | 140 / 253 / 351 / 418 |
| idle human, peace, all: **round 5** | 12,890 (2 %) | 16 %, 9.8 %, 10 % | 155.1 (24,476) | 50 / 437 | 680,645 (81 %); 924 / 320 / 179 / 678 / 626 / 441 (84 % of 3,750) | 143 / 270 / 372 / 428 |

People within the noise (-3..+6 %), the mean h 0.0..1.0 higher, the share below 80 lower by 7..14 points, the
failed births 22..35 % fewer; nations at money 0 8 / 2 / 7 / 2 (at the end 1 / 0 / 0 / 0) against 10 / 9 / 11 / 4 (1 /
6 / 3 / 1); the first army / raid not earlier than with every switch off (three computer players 39,200 / 36,350,
raids before 25,000 / 30,000 ticks 1 / 3 as in the baseline; idle human 39,050 / 39,200, 0 / 0). The five stalled
nations of three computer players are the X case (2..7 stones left on the map).

*Decisions for the maintainer.*

1. **Keep the round as built?** Recommended: yes. The treasury rule cuts the bankruptcies of the late game
   (with h+f+hauling no nation at money 0 at the end, against 10 in the baseline; with all four rules 1
   against 11) at a small, consistent price in happiness (the refused need buildings: 1..2 points), which
   the slider about pays back (the mean h against the baseline -0.3..+0.9 with h+f+hauling, -0.9..+1.4 with
   h+f, 0.0..+1.0 with all four rules); the slider spends 1..3 % of the income out of the piled-up gold and
   makes growth faster in the middle of the game; the research phase, the training and the early game are
   unchanged.
2. **The numbers** (none tuned beyond the variants above): the floor (5 orders of the dearest fighter the
   nation can train, at least 1,000 gold), the training flow (the floor every 10 rounds), the treasury
   carrying a shortfall for 200 rounds, the slider capped at 20 and paid while the treasury above the
   floor covers 10 rounds of it. Cap 30 is the option if happiness itself is the aim: twice the gold, about
   one point more, no more people.
3. **The research phase.** The budget still refuses most wants from 20,000 ticks until research is
   complete, because the original's research slider spends the whole surplus; keeping more of it for the
   upkeep (the share at 25 %) made the early game slower and the raids earlier. Recommended: leave it.
   The alternative would be a research slider of the human rules that keeps the training floor in the
   treasury (more gold for soldiers during growth, so to be measured against the early-game requirement).
4. **The upkeep the budget does not gate** (outposts and towers, houses, the rest: about half of the
   upkeep at the end, 45..48 % of the income): once it has eaten the surplus, the treasury rule refuses the need buildings and
   farms. Gating the outposts too would slow the expansion of 2.7. Recommended: not now.
5. **What would raise the people at the end**: not money. With the slider the towns reach 80 more often,
   but the births are bounded by the free resident places, and new houses wait for the map's stone: in
   the final tree's runs (h+f+hauling) the nations add 15..36 houses per 20,000 ticks up to 80,000 ticks,
   while the map's stone falls from about 260 to 7..53; then 0..15, and none at peace once the stone is
   gone (100 % of the maps at 0 from 100,000 ticks in the peace modes), and the people follow the houses.
   Large houses need iron (2.5).
6. **The idle-human mode's early-game margin** is small in the new baselines (the median first army with
   h+f+hauling 1,800 ticks after the one with every switch off), and that median moved by 12,600 ticks
   with the benchmark fix alone: future rounds should judge that mode by the raids before 25,000 / 30,000
   ticks as much as by the median.

**Human rules, step 2, round 6: measured (December 2026, 2.13 "Step 2, round 6").** Three computer players
at war (no peace time), Normal, 120,000 ticks, free-play menu defaults, seeds 1..30, on the two maps with
water of the follow-up of round 4: the island free play (`--addon`) and Binnenmeer with ships (`--maptype 2
--seafaring`); every switch off, vision, h+f+hauling, h+f+hauling+vision; means per computer nation (90 per
row). On the island free play the seeds 1, 5 and 8 re-roll (the world builder retries a seed whose
populator fails) to the worlds of the seeds 29, 7 and 11, so a row of 30 seeds holds 27 different worlds
and three of them twice; the rows of every arm share that.

*The benchmark's new columns* (2.13 round 6, read-only, also without the switch): how the armies ended (town
taken, retreat, the march or attack limit, other: a truce, the relation, the nation's end), all and those
across the water; the observer's fresh looks across the water (a look at the town hall of a known town on
no island of the nation's towns whose previous look was more than 6,000 ticks before or never), with a ship
and with a scout of the nation seeing the town hall at that update; the ticks with a fresh look at any
known town across the water; ship trips toward a look (a ship whose path ends within its sight of such a
town hall, once per ship and town: a transport that carries an army there counts too, so the rows without
the switch show some); the scouts that stood on an island without a town of the nation; warships and
transports lost; the fighters standing on an island without a town of the nation at the end (left behind
by an army); the ceiling of a look from the sea (ticks with a hostile known town across the water whose town
hall lies within a transport's sight of a cell a ship may use). The tool with these columns, minus the two
scout columns added last, gives the same world hash at every report as the tool of 2b97462 in all 240
baseline runs below (8,880 reports); the final tool is checked by the neutrality runs (below).

*The new baselines* (the benchmark of round 5, which draws no random numbers; the two halves of the seeds
as the noise):

| run | people (median) | dead | first army / raid (median; never) | armies (won / back) | across the water: launched / landed | army ends across: taken / retreat / time limits / other | rally faced a town across: ticks / with a fresh look | ticks with a fresh look at a town across | explorers at the end | first contact per pair (median; never) | transports lost | fighters stranded at the end |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| island free play, every switch off | 253 (med 244) | 3 | 26,750 / 42,050 (never 31 / 79) | 4.50 (0.49 / 1.13) | 4.07 / 2.96 | 0.31 / 1.11 / 1.12 / 1.23 | 41,561 / 10,081 | 37,534 | 0.64 | 14,050 (0) | 0.96 | 2.8 |
| island free play, every switch off, seeds 1..15 | 263 (med 264) | 1 | 25,850 / 20,300 (never 15 / 43) | 4.56 (0.49 / 0.93) | 4.29 / 3.27 | 0.38 / 0.93 / 1.31 / 1.33 | 45,892 / 10,759 | 28,991 | 0.69 | 13,650 (0) | 0.93 | 2.9 |
| island free play, every switch off, seeds 16..30 | 243 (med 233) | 2 | 30,200 / 45,200 (never 16 / 36) | 4.44 (0.49 / 1.33) | 3.84 / 2.64 | 0.24 / 1.29 / 0.93 / 1.13 | 37,230 / 9,402 | 46,078 | 0.60 | 15,750 (0) | 0.98 | 2.6 |
| island free play, vision | 232 (med 191) | 0 | 41,750 / 52,550 (never 83 / 88) | 0.43 (0.00 / 0.08) | 0.43 / 0.39 | 0.00 / 0.08 / 0.20 / 0.14 | 33,197 / 1,906 | 16,917 | 1.07 | 14,550 (1) | 0.19 | 0.1 |
| island free play, vision, seeds 1..15 | 238 (med 201) | 0 | 48,200 / 52,550 (never 42 / 44) | 0.18 (0.00 / 0.04) | 0.18 / 0.11 | 0.00 / 0.04 / 0.02 / 0.11 | 36,720 / 80 | 14,268 | 1.04 | 13,850 (0) | 0.18 | 0.1 |
| island free play, vision, seeds 16..30 | 226 (med 191) | 0 | 26,150 / 75,200 (never 41 / 44) | 0.69 (0.00 / 0.11) | 0.69 / 0.67 | 0.00 / 0.11 / 0.38 / 0.18 | 29,673 / 3,731 | 19,566 | 1.09 | 16,800 (1) | 0.20 | 0.2 |
| island free play, h+f+hauling | 204 (med 187) | 7 | 39,350 / 57,650 (never 31 / 76) | 3.90 (0.52 / 0.98) | 3.71 / 2.86 | 0.40 / 0.96 / 1.27 / 0.88 | 44,765 / 10,317 | 27,068 | 0.60 | 18,800 (0) | 0.47 | 4.6 |
| island free play, h+f+hauling, seeds 1..15 | 202 (med 187) | 2 | 39,350 / 67,700 (never 15 / 40) | 4.02 (0.49 / 0.98) | 3.82 / 3.24 | 0.31 / 0.98 / 1.33 / 0.98 | 42,184 / 10,651 | 28,907 | 0.69 | 16,650 (0) | 0.38 | 5.2 |
| island free play, h+f+hauling, seeds 16..30 | 207 (med 189) | 5 | 37,550 / 54,950 (never 16 / 36) | 3.78 (0.56 / 0.98) | 3.60 / 2.47 | 0.49 / 0.93 / 1.20 / 0.78 | 47,346 / 9,982 | 25,229 | 0.51 | 20,050 (0) | 0.56 | 4.0 |
| island free play, h+f+hauling+vision | 203 (med 185) | 0 | 29,300 / - (never 82 / 90) | 0.51 (0.02 / 0.16) | 0.49 / 0.40 | 0.02 / 0.16 / 0.17 / 0.11 | 29,804 / 1,847 | 9,948 | 1.00 | 18,850 (1) | 0.04 | 0.2 |
| island free play, h+f+hauling+vision, seeds 1..15 | 205 (med 197) | 0 | 29,300 / - (never 42 / 45) | 0.33 (0.00 / 0.11) | 0.31 / 0.27 | 0.00 / 0.11 / 0.11 / 0.07 | 30,020 / 1,293 | 7,519 | 1.00 | 16,600 (1) | 0.02 | 0.0 |
| island free play, h+f+hauling+vision, seeds 16..30 | 201 (med 182) | 0 | 35,150 / - (never 40 / 45) | 0.69 (0.04 / 0.20) | 0.67 / 0.53 | 0.04 / 0.20 / 0.22 / 0.16 | 29,588 / 2,400 | 12,378 | 1.00 | 19,600 (0) | 0.07 | 0.4 |

| run | people (median) | dead | first army / raid (median; never) | armies (won / back) | across the water | explorers at the end | first contact per pair (median; never) | transports at the end |
|---|---|---|---|---|---|---|---|---|
| Binnenmeer with ships, every switch off | 287 (med 330) | 18 | 40,400 / 38,600 (never 16 / 14) | 5.66 (1.61 / 2.54) | 0.01 | 0.40 | 12,150 (0) | 5.6 |
| Binnenmeer with ships, every switch off, seeds 1..15 | 285 (med 340) | 8 | 42,800 / 41,000 (never 8 / 6) | 5.44 (1.78 / 2.09) | 0.00 | 0.38 | 12,250 (0) | 6.4 |
| Binnenmeer with ships, every switch off, seeds 16..30 | 290 (med 318) | 10 | 39,050 / 38,600 (never 8 / 8) | 5.87 (1.44 / 3.00) | 0.02 | 0.42 | 11,550 (0) | 4.8 |
| Binnenmeer with ships, vision | 276 (med 315) | 22 | 36,350 / 36,200 (never 33 / 35) | 3.44 (1.26 / 1.29) | 0.00 | 0.29 | 13,350 (0) | 4.9 |
| Binnenmeer with ships, vision, seeds 1..15 | 273 (med 315) | 11 | 36,650 / 35,600 (never 18 / 22) | 3.09 (1.20 / 1.11) | 0.00 | 0.27 | 13,100 (0) | 4.7 |
| Binnenmeer with ships, vision, seeds 16..30 | 280 (med 321) | 11 | 33,500 / 36,800 (never 15 / 13) | 3.80 (1.31 / 1.47) | 0.00 | 0.31 | 13,600 (0) | 5.0 |
| Binnenmeer with ships, h+f+hauling | 258 (med 283) | 17 | 41,300 / 36,050 (never 20 / 16) | 6.09 (1.33 / 3.02) | 0.06 | 0.33 | 12,600 (0) | 3.7 |
| Binnenmeer with ships, h+f+hauling, seeds 1..15 | 260 (med 290) | 8 | 41,750 / 36,800 (never 10 / 8) | 6.09 (1.33 / 3.11) | 0.11 | 0.36 | 12,950 (0) | 3.9 |
| Binnenmeer with ships, h+f+hauling, seeds 16..30 | 256 (med 240) | 9 | 41,300 / 36,050 (never 10 / 8) | 6.09 (1.33 / 2.93) | 0.00 | 0.31 | 12,350 (0) | 3.4 |
| Binnenmeer with ships, h+f+hauling+vision | 245 (med 276) | 19 | 39,050 / 39,050 (never 30 / 28) | 4.20 (1.12 / 2.11) | 0.00 | 0.28 | 13,150 (0) | 3.7 |
| Binnenmeer with ships, h+f+hauling+vision, seeds 1..15 | 225 (med 256) | 11 | 38,150 / 37,400 (never 15 / 17) | 3.98 (1.11 / 1.98) | 0.00 | 0.47 | 13,250 (0) | 4.2 |
| Binnenmeer with ships, h+f+hauling+vision, seeds 16..30 | 266 (med 291) | 8 | 40,250 / 39,200 (never 15 / 11) | 4.42 (1.13 / 2.24) | 0.00 | 0.09 | 13,150 (0) | 3.1 |

- **The noise** (the halves of 15 seeds): on the island free play the armies across the water launched per
  nation 4.29 / 3.84 with every switch off, 0.18 / 0.69 with vision, 3.82 / 3.60 with h+f+hauling and 0.31 /
  0.67 with h+f+hauling+vision; people 8 % apart at most (263 / 243); dead nations 1 / 2, 0 / 0, 2 / 5, 0 / 0;
  the median first army up to 4,350 ticks apart with every switch off and 22,000 with vision (only 7 and 8
  nations of 90 launched any army there, so that median says little). On Binnenmeer people up to 41 apart
  (225 / 266, h+f+hauling+vision), dead 8..11 per half.
- **Against the old island numbers** (1ed0785, the benchmark that drew random numbers, five seeds): armies
  across the water 4.07 / 0.43 / 3.71 / 0.49 per nation instead of 4.3 / 0.1 / 3.1 / 0.0; the look on the
  town the rally faces, while it faced one across the water, fresh during 1,906 of 33,197 ticks (vision) and
  1,847 of 29,804 (h+f+hauling+vision) instead of 1,273 of 36,553 and 0. The picture of the follow-up holds:
  under the switch the island nations attack across the water about a tenth as often.
- **First contact is not the bottleneck**: the median first contact per pair with the switch (14,550 and
  18,850 ticks) is within 500 ticks of the rows without it, one pair of 90 never met, and one to five nations
  of 90 never knew a town they could reach by 2.9's rule, with and without the switch (the remote island of
  the follow-up). So no exploring of other coasts by ship was built (2.13 round 6).
- **The ceiling of a look from the sea**: while the rally faced a town across the water (33,197 and 29,804
  ticks per nation), its town hall lay within a transport's sight of a cell a ship may use during 15,437 and
  16,522 of them, about half.
- **Binnenmeer with ships**: as in the follow-up no army crossed (all towns stand on the mainland or close
  to it); many nations die on this map, 17..22 of 90 in every row (with and without the switch), against 0..7
  on the island maps.

*The island armies that end by a time limit (Phase A, every switch off and h+f+hauling; a read-only probe of
every army, 30 seeds, the world hash at the end equal to the benchmark's in 60 of 60 runs; the members of an
army at the last 50-tick sample before its end; "sent to a ship" = given the go-to job to a ship by the
planner's boarding step at some time of the army):*

| run | armies across the water (ended) | ended: taken / retreat / time limits / no longer hostile / other | the time-limit armies' fighters at the end: at home with an attack order (sent to a ship) / at home waiting / at home idle (sent to a ship) / aboard / at the target | members on the target's island at once (mean; never) |
|---|---|---|---|---|
| every switch off | 340 | 28 / 100 / 101 / 40 / 71 | 86 % (85 % sent) / 9 % / 2 % / 1 % / 3 % | 3.1 (116) |
| every switch off, with the fix | 303 | 52 / 125 / 26 / 56 / 44 | 0 % (0 % sent) / 52 % / 0 % / 6 % / 41 % | 6.8 (81) |
| h+f+hauling | 315 | 36 / 86 / 114 / 23 / 56 | 81 % (77 % sent) / 7 % / 2 % / 1 % / 8 % | 3.6 (97) |
| h+f+hauling, with the fix | 302 | 62 / 133 / 43 / 41 / 23 | 0 % (0 % sent) / 49 % / 1 % / 9 % / 30 % | 6.4 (70) |

The armies with every switch off had 26.3 members at the launch on average, 31.8 those that ended by the
attack limit. With h+f+hauling the same picture: 114 armies across the water ended by the attack limit, and
77 % of their fighters stood at home with an attack order on a target across the water.

*The fix of the island armies* (2.11; measured on 2b97462 with the fix, before it was committed; the probe
above on it, 60 of 60 runs with the benchmark's world hash; the
benchmark on the same 30 seeds; "the pool shipped home" = a variant that also sends the field army's idle
units standing on another island than their goal back by ship, measured and not proposed):

| run | people (median) | dead | first army / raid (median; never) | armies (won / back) | across the water: launched / landed | army ends across: taken / retreat / time limits / other | rally faced a town across: ticks / with a fresh look | ticks with a fresh look at a town across | explorers at the end | first contact per pair (median; never) | transports lost | fighters stranded at the end |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| every switch off: baseline | 253 (med 244) | 3 | 26,750 / 42,050 (never 31 / 79) | 4.50 (0.49 / 1.13) | 4.07 / 2.96 | 0.31 / 1.11 / 1.12 / 1.23 | 41,561 / 10,081 | 37,534 | 0.64 | 14,050 (0) | 0.96 | 2.8 |
| every switch off: **the fix** | 238 (med 200) | 6 | 27,350 / 53,000 (never 32 / 76) | 3.91 (0.76 / 1.39) | 3.48 / 2.64 | 0.58 / 1.39 / 0.29 / 1.11 | 35,312 / 8,363 | 34,826 | 0.61 | 14,050 (0) | 0.92 | 9.5 |
| every switch off: the fix with the pool shipped home | 232 (med 224) | 9 | 29,450 / 39,650 (never 33 / 77) | 4.01 (0.69 / 1.74) | 3.56 / 2.74 | 0.48 / 1.64 / 0.36 / 1.00 | 35,668 / 7,777 | 33,243 | 0.61 | 14,150 (0) | 3.39 | 0.7 |
| h+f+hauling: baseline | 204 (med 187) | 7 | 39,350 / 57,650 (never 31 / 76) | 3.90 (0.52 / 0.98) | 3.71 / 2.86 | 0.40 / 0.96 / 1.27 / 0.88 | 44,765 / 10,317 | 27,068 | 0.60 | 18,800 (0) | 0.47 | 4.6 |
| h+f+hauling: **the fix** | 196 (med 171) | 11 | 39,200 / 54,200 (never 33 / 77) | 3.64 (0.81 / 1.48) | 3.49 / 2.77 | 0.69 / 1.48 / 0.48 / 0.71 | 45,394 / 8,966 | 24,304 | 0.56 | 18,800 (0) | 0.91 | 11.2 |
| h+f+hauling: the fix with the pool shipped home | 194 (med 175) | 15 | 39,350 / 54,350 (never 31 / 73) | 4.12 (0.87 / 1.88) | 3.80 / 3.02 | 0.69 / 1.82 / 0.43 / 0.67 | 41,266 / 9,053 | 24,042 | 0.59 | 18,800 (0) | 2.18 | 1.5 |
| vision: baseline | 232 (med 191) | 0 | 41,750 / 52,550 (never 83 / 88) | 0.43 (0.00 / 0.08) | 0.43 / 0.39 | 0.00 / 0.08 / 0.20 / 0.14 | 33,197 / 1,906 | 16,917 | 1.07 | 14,550 (1) | 0.19 | 0.1 |
| vision: **the fix** | 231 (med 188) | 0 | 41,750 / 75,200 (never 82 / 87) | 0.22 (0.03 / 0.06) | 0.21 / 0.14 | 0.03 / 0.06 / 0.04 / 0.08 | 31,669 / 833 | 15,530 | 1.06 | 14,550 (1) | 0.18 | 0.5 |
| h+f+hauling+vision: baseline | 203 (med 185) | 0 | 29,300 / - (never 82 / 90) | 0.51 (0.02 / 0.16) | 0.49 / 0.40 | 0.02 / 0.16 / 0.17 / 0.11 | 29,804 / 1,847 | 9,948 | 1.00 | 18,850 (1) | 0.04 | 0.2 |
| h+f+hauling+vision: **the fix** | 201 (med 182) | 1 | 32,000 / - (never 82 / 90) | 0.40 (0.02 / 0.14) | 0.40 / 0.28 | 0.02 / 0.14 / 0.00 / 0.22 | 28,652 / 996 | 9,602 | 0.99 | 18,850 (1) | 0.08 | 0.7 |

- **The cause is gone**: with the fix no fighter of an army stands at home with an attack order at its end
  (86 % and 81 % before); the time-limit ends across the water fall from 101 to 26 and from 114 to 43 (the
  probe), from 1.12 to 0.29 and from 1.27 to 0.48 per nation (the benchmark); the armies have 6.8 and 6.4
  members on the target's island at once instead of 3.1 and 3.6; what still ends by the time limit is an
  army waiting for its ferry (about half of its fighters still on the request at the end: one or two
  transports per nation carry five at a time).
- **The wars across the water get bloodier**: towns taken by armies across the water 0.58 and 0.69 per nation
  instead of 0.31 and 0.40, retreats 1.39 and 1.48 instead of 1.11 and 0.96, fighters lost 44.7 and 32.3
  instead of 27.8 and 17.0, towns lost 0.62 and 0.67 instead of 0.37 and 0.39, dead nations 6 and 11 of 90
  instead of 3 and 7 (the halves of the fix: 3 / 3 and 4 / 7), people 6 % and 4 % fewer (within the noise of
  the halves, 8 %). The first army is not earlier (27,350 and 39,200 ticks).
- **Fighters left across the water**: an army that ends walks its members to the rally, which those on the
  target's island cannot reach, so the fighters standing on an island without a town of their nation at the
  end rise from 2.8 and 4.6 to 9.5 and 11.2 per nation. Shipping the pool home (the variant) brings them back
  (0.7 and 1.5) but the transports that fetch them at the enemy's coast are lost: 3.39 and 2.18 per nation
  instead of 0.92 and 0.91, and dead nations 9 and 15. So the variant is not proposed.
- **Under the vision switch** the fix alone changes little (armies across the water are rare there without
  round 6: 0.21 and 0.40 per nation against 0.43 and 0.49, within the noise of those rows); with round 6, below.

*Round 6 against the baselines* (island free play, 30 seeds; "the ship's look alone" = the build with
`SCOUT_FERRY` off; "with the fix of the island armies" = round 6 with the fix above applied on top;
the look columns of the rows without the switch are the observer's):

| run | people (median) | dead | first army / raid (median; never) | armies (won / back) | across the water: launched / landed | rally faced a town across: ticks / with a fresh look | ticks with a fresh look at a town across | fresh looks across (with a ship / a scout seeing the town hall) | ship look trips | scouts carried over | army ends across: taken / retreat / time limits / other | explorers at the end | first contact per pair (median; never) | warships / transports lost | fighters stranded at the end |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| every switch off: baseline | 253 (med 244) | 3 | 26,750 / 42,050 (never 31 / 79) | 4.50 (0.49 / 1.13) | 4.07 / 2.96 | 41,561 / 10,081 | 37,534 | 2.4 (0.5 / -) | 1.0 | - | 0.31 / 1.11 / 1.12 / 1.23 | 0.64 | 14,050 (0) | 0.10 / 0.96 | 2.8 |
| vision: baseline | 232 (med 191) | 0 | 41,750 / 52,550 (never 83 / 88) | 0.43 (0.00 / 0.08) | 0.43 / 0.39 | 33,197 / 1,906 | 16,917 | 0.5 (0.3 / -) | 0.8 | - | 0.00 / 0.08 / 0.20 / 0.14 | 1.07 | 14,550 (1) | 0.04 / 0.19 | 0.1 |
| vision: the ship’s look alone | 231 (med 158) | 0 | 32,750 / - (never 60 / 90) | 1.44 (0.02 / 0.21) | 1.41 / 1.18 | 34,772 / 7,879 | 27,267 | 2.3 (2.1 / 0.0) | 2.1 | 0.0 | 0.02 / 0.21 / 0.81 / 0.34 | 0.96 | 14,550 (1) | 0.40 / 0.68 | 0.2 |
| vision: **round 6** (the ship’s look and the carried explorer) | 232 (med 185) | 3 | 33,500 / 72,800 (never 40 / 89) | 2.66 (0.11 / 0.40) | 2.58 / 2.04 | 33,903 / 18,653 | 44,205 | 4.2 (2.6 / 1.4) | 2.4 | 1.3 | 0.09 / 0.39 / 1.24 / 0.67 | 0.56 | 14,550 (1) | 0.49 / 1.17 | 1.1 |
| vision: round 6, seeds 1..15 | 233 (med 160) | 3 | 33,500 / - (never 18 / 45) | 2.51 (0.11 / 0.31) | 2.47 / 2.02 | 36,113 / 19,329 | 44,187 | 4.4 (2.5 / 1.7) | 2.3 | 1.6 | 0.11 / 0.31 / 1.24 / 0.67 | 0.58 | 13,850 (0) | 0.51 / 1.18 | 1.4 |
| vision: round 6, seeds 16..30 | 232 (med 188) | 0 | 33,950 / 72,800 (never 22 / 44) | 2.80 (0.11 / 0.49) | 2.69 / 2.07 | 31,693 / 17,977 | 44,223 | 4.0 (2.6 / 1.1) | 2.6 | 1.0 | 0.07 / 0.47 / 1.24 / 0.67 | 0.53 | 16,800 (1) | 0.47 / 1.16 | 0.8 |
| vision: round 6 with the fix of the island armies | 221 (med 203) | 9 | 33,500 / 111,350 (never 40 / 86) | 2.10 (0.30 / 0.78) | 2.07 / 1.58 | 27,003 / 12,642 | 39,056 | 3.3 (1.8 / 1.1) | 2.1 | 1.2 | 0.28 / 0.78 / 0.24 / 0.66 | 0.47 | 14,550 (1) | 0.57 / 1.50 | 4.6 |
| h+f+hauling: baseline | 204 (med 187) | 7 | 39,350 / 57,650 (never 31 / 76) | 3.90 (0.52 / 0.98) | 3.71 / 2.86 | 44,765 / 10,317 | 27,068 | 2.3 (0.5 / -) | 0.9 | - | 0.40 / 0.96 / 1.27 / 0.88 | 0.60 | 18,800 (0) | 0.10 / 0.47 | 4.6 |
| h+f+hauling+vision: baseline | 203 (med 185) | 0 | 29,300 / - (never 82 / 90) | 0.51 (0.02 / 0.16) | 0.49 / 0.40 | 29,804 / 1,847 | 9,948 | 0.3 (0.2 / -) | 0.4 | - | 0.02 / 0.16 / 0.17 / 0.11 | 1.00 | 18,850 (1) | 0.08 / 0.04 | 0.2 |
| h+f+hauling+vision: the ship’s look alone | 197 (med 192) | 1 | 40,700 / 81,200 (never 54 / 83) | 1.79 (0.10 / 0.46) | 1.69 / 1.43 | 26,867 / 9,892 | 25,487 | 2.3 (2.1 / 0.0) | 1.6 | 0.0 | 0.10 / 0.46 / 0.67 / 0.36 | 0.89 | 18,700 (3) | 0.37 / 0.46 | 1.7 |
| h+f+hauling+vision: **round 6** | 193 (med 174) | 3 | 43,250 / 81,050 (never 48 / 86) | 2.00 (0.16 / 0.54) | 1.92 / 1.62 | 26,312 / 13,596 | 33,534 | 2.9 (2.0 / 0.8) | 1.7 | 0.6 | 0.16 / 0.54 / 0.72 / 0.38 | 0.46 | 18,700 (2) | 0.38 / 0.77 | 1.8 |
| h+f+hauling+vision: round 6, seeds 1..15 | 202 (med 177) | 1 | 40,850 / 81,050 (never 23 / 42) | 2.04 (0.16 / 0.71) | 1.93 / 1.58 | 27,600 / 13,294 | 34,214 | 2.6 (1.7 / 0.8) | 1.5 | 0.7 | 0.16 / 0.71 / 0.58 / 0.38 | 0.44 | 16,600 (1) | 0.40 / 0.71 | 1.8 |
| h+f+hauling+vision: round 6, seeds 16..30 | 184 (med 174) | 2 | 44,900 / 81,050 (never 25 / 44) | 1.96 (0.16 / 0.38) | 1.91 / 1.67 | 25,023 / 13,897 | 32,854 | 3.2 (2.4 / 0.7) | 1.9 | 0.6 | 0.16 / 0.38 / 0.87 / 0.38 | 0.47 | 19,600 (1) | 0.36 / 0.82 | 1.7 |
| h+f+hauling+vision: round 6 with the fix of the island armies | 193 (med 173) | 5 | 45,500 / 43,400 (never 42 / 89) | 1.94 (0.14 / 1.06) | 1.93 / 1.49 | 24,181 / 11,215 | 31,013 | 2.4 (1.6 / 0.6) | 1.5 | 0.7 | 0.14 / 1.06 / 0.16 / 0.56 | 0.49 | 18,700 (2) | 0.36 / 1.12 | 2.3 |

- **Armies across the water** (launched / landed per nation): with vision 2.58 / 2.04 instead of 0.43 / 0.39,
  63 % / 69 % of the row with every switch off (4.07 / 2.96); with h+f+hauling+vision 1.92 / 1.62 instead of
  0.49 / 0.40, 52 % / 57 % of h+f+hauling (3.71 / 2.86). The halves of the seeds give 2.47 / 2.69 and 1.93 /
  1.91 launched. The ship's look alone gave 1.41 / 1.18 and 1.69 / 1.43.
- **The look**: the town the rally faced across the water had a fresh look during 18,653 of 33,903 ticks
  (vision) and 13,596 of 26,312 (h+f+hauling+vision) per nation, against 1,906 and 1,847 in the baselines,
  more than the observer counts without the switch (10,081 and 10,317, where nothing looks on purpose); any
  town across the water 44,205 and 33,534 ticks against 16,917 and 9,948. Per nation 4.2 and 2.9 fresh looks
  across the water, 2.6 and 2.0 of them with a ship seeing the town hall and 1.4 and 0.8 with a scout; 2.4 and
  1.7 ship trips; 1.3 and 0.6 scouts that stood on an island without a town of the nation. The ship's look
  alone reached 7,879 and 9,892 ticks on the town the rally faced: the town halls a ship can see.
- **The explorer want** (a probe of ten seeds, read-only, the world hash at the end equal to the
  benchmark's in 80 of 80 runs; every 150 ticks from 20,000: the scouts the nation's towns want, C[24]):
  0.12 and 0.11 per nation and sample (12 % and 11 % of the samples want one) instead of 0.42 and 0.29 (42 %
  and 27 %); on land maps 0.28 and 0.40 (land free play, the same probe). With the ship's look alone 0.07 and
  0.02. The explorers alive with the explore job at the end fall from 1.07 and 1.00 to 0.56 and 0.46 (the
  living explorers go on, round 4; with the ship's look alone 0.96 and 0.89: the want falls, the explorers
  sent before go on).
- **People and dead nations**: people 232 and 193 against 232 and 203 (the halves of round 6: 233 / 232 and
  202 / 184), within the noise; dead nations 3 and 3 of 90 against 0 and 0 in the baselines (the rows
  without the switch: 3 and 7): the wars across the water come back with their losses (towns lost 0.08 and
  0.10 per nation against 0.00 and 0.02; without the switch 0.37 and 0.39).
- **The early game**: the median first army 33,500 and 43,250 ticks against 26,750 and 39,350 with every
  switch off and with h+f+hauling; nations with an army before 30,000 ticks 18 and 4 of 90 against 32 and 7;
  no raid before 30,000 ticks in either row. Not earlier.
- **The cost in ships**: warships lost 0.49 and 0.38 per nation (baselines 0.04 and 0.08), transports 1.17
  and 0.77 (0.19 and 0.04; without the switch 0.96 and 0.47): the look trips and the crossings.
- **The armies stuck at the coast come back with the armies**: the time-limit ends across the water rise to
  1.24 and 0.72 per nation (every switch off 1.12, h+f+hauling 1.27), the cause of Phase A. With the fix on
  top: 0.24 and 0.16, towns taken by armies across the water 0.28 and 0.14 per nation instead of 0.09 and
  0.16, launched armies 2.07 and 1.93, dead nations 9 and 5 of 90 (the fix's own side effects, above).

*Neutrality* (the world hash at every report, 37 per run, against the same run of 2b97462 with the same
tool; the final tool):

- **Every world without the vision bit is unchanged** (round 6 acts only under the switch, in add-on worlds,
  apart from the explorer want, which reads as before where every target stands on a town's landmass): the
  island free play with every switch off and with h+f+hauling (seeds 1..10 each), Binnenmeer with ships with
  every switch off and with h+f+hauling (1..5 each), the land free play with every switch off (1..3), Classic
  island and land free play given happiness, food, hauling and vision (which Classic ignores; 1..3 each):
  39 of 39 runs identical.
- **Vision on maps without water between the towns is unchanged**: the land free play with vision and with
  h+f+hauling+vision (seeds 1..10 each), Seen, Binnenmeer and Küsten without ships with vision (1..3 each),
  Binnenmeer with ships with vision and with h+f+hauling+vision (1..10 each): 49 of 49 runs identical. On
  Binnenmeer with ships this holds for the runs checked, not by construction: a town founded on an island
  there would get the look (2.13 round 6, "Neutrality"); the baselines show such towns in a few seeds
  without the switch (armies across the water 0.01..0.06 per nation). (A first
  version counted every scout with the leave job as carried over, also one leaving the school: Binnenmeer with
  ships, vision, seed 10 changed at 60,000 ticks; the carried scout now needs a ship as the object of his
  go-to or leave job. The runs above are of the corrected build.)
- **The fix of the island armies** leaves Classic island and land worlds (given the four switches, 1..3 each), the land free play
  (every switch off 1..5, vision 1..3) and Binnenmeer with ships (every switch off, 1..5) unchanged: 19 of 19.
- **The tools are read-only**: the round-6 benchmark (without its two scout columns) gives the same hash at
  every report as 2b97462's in all 240 baseline runs; the army probe the benchmark's final hash in 120 of 120
  runs (head and fix, both rule sets); the explorer-want probe in 80 of 80.
- 810 tests pass (803 and the 7 of `test/ai-plus-vision2.test.ts`); with the fix 812 (its 2 in `test/addon-ferry.test.ts`).

*Decisions for the maintainer (round 6).*

1. **Keep the look across the water as built, with the carried explorer** (`SCOUT_FERRY`)? Recommended: yes.
   The ship's look alone reaches only the town halls near a coast (about half of the towns the rally faces
   across the water); with the carried explorer the island nations attack across the water four to six
   times as often as in the baseline (63 % / 69 % of the armies launched / landed of the row without the switch with
   vision, 52 % / 57 % with h+f+hauling+vision), look at the town they face more often than the observer
   sees it without the switch, want fewer explorers than on land maps, grow as before, lose as many nations
   as without the switch, and do not start earlier. The price: about half a warship and one transport more
   lost per nation. Turning `SCOUT_FERRY` off leaves the ship's look.
2. **The fix of the island armies** (2.11, committed on its own; the live Enhanced game, every switch off):
   the reported "stuck at the coast" is the computer army's, and the fix removes it. Kept as an Enhanced
   rule, knowing that it makes the island wars bloodier (more towns taken, more nations dead: 6
   against 3 of 90 with every switch off, 11 against 7 with h+f+hauling) and leaves more fighters across the
   water after an army ends. The variant that ships the pool home is not recommended (it trades those
   fighters for lost transports). A later step could make the attack phase wait for the ferry (half of
   the remaining time-limit armies still wait for a ship) or size the fleet to the army (the planner builds
   a transport only beyond three unserved requests, `addon.md` 8.4).
3. **The defence estimate across the water** (round 4, decision 3): a ship sees the town hall from 8..12
   cells and so less of the 40-cell circle than a scout from 12 with sight 15; the launches on those looks
   are the next thing to judge, with the estimate's round, as planned.
4. **Explorers that are no longer wanted** keep exploring (round 4: the living ones go on): 0.56 and 0.46
   per nation at the end. Recommended: leave it (a scout is cheap and keeps the knowledge fresh).
5. **Island benchmark seeds**: the seeds 1, 5 and 8 re-roll to the worlds of 29, 7 and 11. Future island
   grids should skip them (or report them as one).

Tests: `test/ai-plus-economy.test.ts` (producer pause and resume with the backlog, the reserve, no
wood-to-iron conversion (Classic keeps it), the large outpost only with its iron or a mine and the
first mine as key building, gatherers beyond the original's search, the site finder on a plateau
the original refuses, the outpost wish, the room count and the outpost priority, making room only
for an outpost without any site, the lent builder who moves, stuck sites, the research scan and
re-scan, the founder fixes, the snapshot round trip with older Enhanced saves);
`test/ai-plus-military.test.ts` (in the add-on, a mine site only on the town's island);
`test/ai-plus-difficulty.test.ts` (2.12); `test/ai-plus-needs.test.ts` (2.13 step 2 round 1: the
gate, the food goal, the crop ring and "convert now", the food gatherers, the food market setting,
farms and farm sites, need buildings ahead of their thresholds with the budget, the research order,
operators only for completed buildings, the temple's iron, priests back to temples);
`test/ai-plus-human2.test.ts` (2.13 step 2 round 2: no porter gang under the hauling switch and the
gang without it, the two haulers the training keeps, towns that grow under the human porter rule;
the own luxury wanted from 25 people, crops kept for every completed works and food first below
one round, works that run below the wood reserve, works by consumption; crop pickers by the ripe
crops waiting and the economy's harvest order, a farm's stone once the map has none; police
stations where criminals live and their invention; and, added in round 3, dead members leaving the
porter gang in the picker branch, idle members beyond the gang's size released to group 0, the
food gift's reading of the bush porters); `test/ai-plus-human3.test.ts` (2.13 step 2 round 3:
crops and wood carried straight to a luxury works, food first; repairs: the switch, the cap,
expansion first, the defence first under attack); `test/human-rules.test.ts` also covers the
foreign-luxury variant bits (round 3: the count, the ceilings, the snapshot and the hash) and the vision
bit (round 4: its number, name and mask); `test/ai-plus-vision.test.ts` (2.13 step 2 round 4: the knowledge
only under the switch and only in Enhanced worlds, its sight equal to the client's fog of a player of the
race, the embassy and market reveals by relation, a known town kept at its last known position and
dropped at its ruins, the snapshot round trip also between two updates and a version-31 save without
knowledge, targets only among the known towns and a defence not seen lately not ready, the explorers'
look at the rally's aim and unexplored goals, founding sites only on explored land, and the benchmark's
observer leaving the world unchanged); `test/ai-plus-human5.test.ts` (2.13 step 2 round 5: the gates, the
training floor by the dearest trainable fighter, the budget's share rule and treasury rule against the
old cliff, the slider a town wants with both truncations and without free places or beyond the cap, the
nation's plan cheapest first within the treasury above the floor, the economy job setting the slider,
lowering research and the settlement paying it, and no slider without the switch);
`test/addon-ferry.test.ts` (2.11: an Enhanced ship sends only as many waiting units as it has places,
Classic every one; an Enhanced army's attack orders only on the target's island, and members a ship left
at home asking for one again); `test/ai-plus-vision2.test.ts` (2.13 step 2 round 6: a warship's look trip to a cell from which its own sight
covers a town hall across the water, the look made by the knowledge's update, the patrol again after it; an
idle transport of the naval planner on the trip, taken back at once by a request, sailing home after the
look; no trip to a town hall no ship can see and none without the switch; an explorer carried across by
transport whose look is his own; a scout leaving a building not counted as carried; a trip that survives a
save; the explorer want only for a look an explorer can make, on an island and on land).
