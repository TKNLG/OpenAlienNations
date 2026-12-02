# Integrating the add-on ("AO") gameplay

What the engine now does for the Gold Edition mission pack (harbours, shipyards, ships, islands,
transport, fishing, sea combat, sea trade, goals 17..20, the computer players' navy), and what the
client (`src/client/*`) has to add to make it playable. Gameplay spec:
[../game/addon.md](../game/addon.md) (section numbers below); data and world generation:
[integration-addon.md](integration-addon.md), [../formats/addon.md](../formats/addon.md).

## 1. Switching it on

- **Add-on mode is per `World`.** `World.addon` is `setup.addon ?? (terrain is an AddonTerrain)`.
  Passing the `AddonTerrain` of an AO mission (stored map or InfiniteAO generator) is enough;
  `World.restore` detects it the same way, and the snapshot records `addon` and the options.
  A base terrain keeps every base rule: no ship grid, no island tests, mountain 250, 62 types per
  group, and the hash sequences of base missions are unchanged (checked against a recorded
  oracle of five base missions, GOG and Gold data).
- **Gold options** (`WorldSetup.gold`, type `GoldOptions` in `src/engine/naval.ts`). Defaults are
  the GOG behaviour in base games and the Gold behaviour in add-on games:

  | option | base default | add-on default | rule |
  |---|---|---|---|
  | `pathFlag` | false | true | worn paths by record flag 0x80, roll only for flagged units (10.1) |
  | `class0Respawn` | false | true | respawn avoids class-0 cells: meadow in base, beach and paths in add-on (10.2) |
  | `aiCapacitySkip` | false | true | AI economy job skipped while capacity is 0 (10.4) |
  | `shipyardTopUp` | false | true | the shipyard's goods top-up, in the simulation only (3.5) |
  | `fishTwice` | true | true | each fish is caught twice (6.2 quirk) |
  | `fishHarvestBug` | true | true | right-click boat on fish: original endless harvest loop (6.3); false gives the fishing job instead |
  | `foreignBoarding` | true | true | units of any race may board any transport (5.2 quirk) |

  To play a base campaign "as the Gold executable", pass `{ pathFlag: true, class0Respawn: true,
  aiCapacitySkip: true }`.
- `main.ts` only needs the AO branch of integration-addon.md section 3; the cargo, goal and ship
  gaps listed there in section 4 are closed by this pass (4.1 cargo, 4.2 ids, 4.3 goals, 4.4
  ships on water, 4.5 mountain limit).

## 2. Commands (all `World.Command` variants)

| command | add-on use |
|---|---|
| `{ type: 'unload', player, ship, unit? }` | **new.** `AUSSTEIGEN` (unit omitted / -1: everyone) and the passengers page's per-type send-out (`unit` = a unit type). Passengers leave the list at once (the ship's eject) and land through the leave job's ship branch from 10 ticks on, on the nearest free land cell within 5 rings, facing 5; out at sea the idle ship first sails to the coast (job 0x3B) and the leave job retries every 50 ticks (addon.md 5.3). |
| `{ type: 'order', ids, target }` | own land units on a **transport ship** (type 67, room left): they walk to a shore cell next to the ship and board (5.2). Armed units on a foreign ship still attack it. A fishing boat on a **fish**: fishing job on that fish. Any other ship order: the ship sails next to the target; warships attack hostile targets as usual. |
| `{ type: 'move', ids, x, y }` | ships get distinct free open-sea cells near the point (spiral, ship mask); a **fishing boat** gets a fishing job with that cell as its grounds (6.1). Land and ships may be mixed in one order. |
| `{ type: 'patrol', id, points }` | now also warships 65 and 66 (4.1). |
| `{ type: 'route', unit, ... }` | any trader: merchants (type 28) and **transport ships** (record flag 0x40). Ships trade between harbours of any island; merchants only with towns on their own island. |
| `{ type: 'train', building, unit }` | at a shipyard: types 64..67 (porter goes in, the ship comes out on the nearest open-sea cell). |
| `{ type: 'build', building: 62 / 63, x, y }` | harbour / shipyard; `logistics.canPlace` implements the shore rule (below). |
| `{ type: 'market', town, ... }` | the harbour uses the town's market settings (shared with a market). |

## 3. Side panel (docs/ui/side-panel.md 3.4 / 5.x with addon.md 5.6)

Function-bar additions:

| selection | buttons / pages |
|---|---|
| one own transport ship (67) | `BEWOHNER` (tooltip T329 "An Bord", logical 6; shown for the ship while the selection page is 6, side-panel.md 5.1): grid of passengers by type (`ship.passengers`, in boarding order), click = `unload` with that type; `HANDEL` (T50) trade-route page (flag 0x40) with `trade.partnerLists(town, ship)` (harbour towns, any island) |
| any trader unit (type 28 or flag 0x40) | `HANDEL` (not only type 28) |
| one own shipyard (63, class 5) | `KAEMPFERBAUEN` training page; the unit grid is the shipyard's made-at list (64..67) with `logistics.trainState` |
| a harbour (62, flag 0x20), own or foreign | `VERKAUF` / `EINKAUF` exactly like a market (flag 0x20 instead of type 48; foreign only at peace) |

Unit info page (class 0):

- Transport ship: `AUSSTEIGEN` button (tooltip T330 "Ausladen"), disabled while
  `ship.passengers.length === 0`; it sends `{ type: 'unload', ship }`.
- `PATROL` for types 65 and 66 as well as 29..36. No `MOVEHOME` for ships (the engine ignores it).
- No experience badge for ships (they never gain rank); hit points never go up (no healing or
  repair of ships).
- Status text: a unit inside a ship shows T280 with the **ship type name** ("in Transportschiff");
  fishing boats: `naval.fishingPhase(boat)` 0 = T327 "Unterwegs zu Fischgründen", 1 = T328
  "Fischt", 2 = the transport status (carrying food to the harbour).
- Carried goods: a fishing boat or trading ship shows its load like a porter (`carryGood`,
  `carryAmount`); this is separate from the passengers.

Build menu: harbour and shipyard come from `menuState` like every building. With the top-up on,
`menuState(t, 63)` answers 1 even when goods are short (the goods are added when it is placed).

## 4. Cursor and selection rules

> The original's cursors are now specified in [../ui/cursors.md](../ui/cursors.md): there is no
> target-dependent cursor at all (no boarding, harvest or attack cursor); the cursor bullets below
> describe our stand-in only.

- **Boarding cursor**: own land units selected and the mouse on an own (or, with
  `foreignBoarding`, any non-hostile) transport ship with `ship.passengers.length < 5` → "enter"
  cursor; the click sends `order`. Ships cannot board ships.
- **Ships selected**: a click on water or land sends `move` (the engine picks sea cells within
  24 rings, so clicking a coast works). A fishing boat over a fish shows the harvest cursor and
  sends `order` on the fish; over plain water a move (= fishing grounds).
- Hostile ship under the cursor with armed units (ships or ranged land units) → attack cursor as
  for land targets. Melee land units may get the order; they give up (no reachable cell).
- Passengers (`inside` = a ship's id) are hidden and not selectable, like units inside buildings;
  the info page of a ship lists them. A selected unit that boards should be dropped from the
  selection like one entering a building.
- Harbour / shipyard placement preview: `logistics.canPlace(t, rule, x, y)` (shore rule: the
  footprint grown by one holds 1..size_y + 3 land cells and no building, nature object or unit;
  water allowed; slope ring and town area as usual). The building stands mostly in the water.

## 5. Rendering

- **Ships** are units (`kind` 0, rule class 14) on open-sea cells; water cells are flat at height
  120, so draw them at the cell's terrain height like any unit (no bob needed for correctness).
  Actions: `Walk` (0) while sailing, `Idle` (3), `Fight` (1) when firing, `Work` (2) while a
  fishing boat fishes. Sprites come from `Addon.gd` / `Addon.od` (second archive, see
  integration-addon.md 2). Facing 0..7 as for units.
- **Shots** from ships are ordinary `shot` effects (projectiles 3 and 9). A sinking ship emits the
  normal `die` effect at its cell (race death effect, no wreck, no rubble). Passengers die with it
  and emit their own `die` effects at the ship's cell (suppress them if that looks wrong).
- **Fish** (nature, class 15, types 41..45) stay where they are; `alive === false` after the
  first catch (they still exist until the second catch). Fish dying play no carcass sprite and no
  death cry (types >= 41).
- **Harbour / shipyard** footprints cover water cells; draw them over the water tiles. They get
  no foundation, so no ground edit / chunk rebuild happens when they are placed.
- **Docking**: a ship trading or delivering at a harbour never leaves its cell (`inside` stays
  -1); the harbour's `doorTick` changes as for any door.
- **Fog** (client `vision.ts`): passengers have no vision; a ship sees its record radius; a
  **foreign harbour at peace** gives vision of radius 6 like a foreign market (flag 0x20 instead
  of type 48, addon.md 3.3).
- Minimap: ships are units of their race.

## 6. Engine overview (for reference)

| file | content |
|---|---|
| `naval.ts` (new) | `Naval`: sea bodies, ship walking and target chooser, ship placement/launch, boarding (job 0x07), leave ship (0x0D), sail to coast (0x3B), fishing (0x3A), docking, wait (0x3E), naval planner (0x3D) with snapshot/digest; `GoldOptions` |
| `world.ts` | `addon`, `gold`, `island`, `shipBlocked`, `mountain`, `typeWidth`, `islandAt`, `isShip`, `plan`; cargo creation; island test and target chooser for land walks; ship move orders; `unload` command; passengers die with their ship; snapshot / restore / hash |
| `path.ts` | `Planner`: the original planner (`units-and-jobs.md` 4.1.1), used by land units, animals and ships alike (ships with the ship grid, their step times and no path cells on water) |
| `logistics.ts` | shore placement, top-up, builder stays put at 62/63, lenient arrival at buildings whose door is inside the footprint, ship launch, fishing/boarding orders, class-0 respawn, mountain limit, `walkToCell`, `deliver`, `doorInside` |
| `combat.ts` | ships' firing-position search on the sea, fishing boat may act on fish, no healing of ships, no rubble of 62/63 |
| `economy.ts` | goals 17..20; storage capacity by flag 0x10 in add-on games |
| `trade.ts`, `visit.ts` | traders by flag 0x40, harbour as terminal, island filter for merchants, docking |
| `diplomacy.ts` | diplomats only walk to embassies on their embassy's island; across water the offer is decided as he steps out, then he goes back in (9.3) |
| `ai.ts`, `ai-town.ts` | targets 62/63, priorities, fishing / warship gangs, AI fishing, wandering warship (0x28), harbour/transport market pass, training hook, planner users (founding, army), capacity skip, 68-type tables |

Speed (Node 22, this container): AmazonsAO 4 with computer players **0.01..0.05 ms/tick** (was
~8 ms/tick before ships had their own grid); SajikisAO 8 0.5 ms/tick; AmazonsAO 5 with all three
nations computer-controlled 0.12 ms/tick; InfiniteAO 256 map, three computer nations, 0.18 ms/tick.

## 7. Deviations, interpretations and gaps

- **Target chooser.** Ships (go-to targets: harbours, a fish for the harvest, move goals): a
  water target they may not use is replaced as by `Map::GetFreeNeighbour`: the cell, its four
  orthogonal neighbours (N, W, S, E), then the nearest usable cell of an unlimited spiral, of any
  sea body; a cell in another body fails the walk at once (the planner would fail). A land target
  fails at once (the ship's island is 0, 2.5). The sail-to-coast and fishing children walk to
  their exact cell (`Naval.followShip`): a coastal or fish cell is approached and the walk ends
  next to it with success (arrival tolerance), as in the original (fidelity audit A3, A10,
  November 2026). Land units in add-on mode: a goal on water or on a building is replaced by the
  nearest free land cell of their island within 6 rings, and the walk fails at once when there is
  none (otherwise melee units retaliating against ships ran 2000-node searches every tick; the
  original replaces goals only in the go-to and the move command, with an unlimited spiral and no
  island filter, then fails the follow path by the island test: audit A11, not changed; re-checked in batch 8,
  2026-11: harbour and shipyard entrances lie in the water and our go-to aims at the entrance,
  so the original's go-to chooser, `Map::GetFreeNeighbour` `00485dc0`, would first have to
  replace ours for every add-on go-to; kept as a documented deviation). Trees
  and other goals keep the base search.
- **Sea bodies.** Open-sea cells are labelled once (static terrain), **8-connected**: ships cut
  diagonal corners like units (the planner and the step test only the destination cell,
  `units-and-jobs.md` 4.1; Gold `0047af50` / `0047b210`), so two open-sea cells that meet only at
  a corner (both orthogonal neighbours coastal water or land) belong to one body and the strait
  is passable (fidelity audit A7; until November 2026 the labelling was 4-connected and a walk
  across such a strait failed at once). A walk to another body fails at once (a shortcut: the
  planner would fail the same way). Buildings and fish are dynamic and only enter the path grid.
- **Search.** Ships plan with the original planner (`units-and-jobs.md` 4.1.1: two searches,
  2000-iteration cap, never a partial way; Gold uses the same code with the ship's masks and step
  times, which are equal in all slope classes). So a sea route that needs more than 2000
  iterations fails, as in the original (until November 2026 ships could expand 30000 nodes of a
  one-way A*). Ship walks still decide on one search: a plan that finds nothing fails the walk at once
  (also a re-plan after a blocked step), where the original's follow path would plan again in
  mode 1 up to 15 times, which gives the same answer for a ship that has not moved, only later.
  Ships do not block each other in our engine, so no unit cells enter their plans.
- **Entering without a distance test.** The original lets buildings be entered from wherever a
  unit stopped. Here a ship docks, and a land unit enters a harbour or shipyard (door 0,0 inside
  the footprint), from up to 6 cells around the footprint; other buildings keep the base rule.
- **Boarding** (5.1, 5.2, re-done November 2026): go-to walk (its result ignored), turn, door
  queue with the may-enter test only at the first request, admission (computer ship: at once;
  human ship: closer than 4), the admitted unit's walk to the land cell nearest the ship and
  "entered" whether or not that walk succeeded, while passengers ≤ capacity (a sixth passenger;
  a seventh admitted unit ends without a job on the shore). The player's order and the planner
  set the job directly (no eject, +0x78 kept). Step aside (0x0F) is an immediate one-cell walk,
  not a job. Ours: the queue drops units whose job ended (the original's enter-job destructor).
- **Leaving a ship** (5.3): every way out is the ship's eject and the leave job's ship branch
  (`Naval.eject`), including a job given to a passenger through the general job assignment
  (`Logistics.assign` = `AssignJobInHouse`: a dispatcher order, the AI's gang release, a recalled
  diplomat, ...). The passenger lands near the ship when land is within 4 cells (facing 5; the
  radius-5 search never returns the corner of ring 5, `world-populate.md` 2.3), never
  on water; it waits aboard while the ship sails on (until November 2026 it was put ashore at
  once, on the ship's own water cell if no land was near, and a job given aboard walked from
  inside the ship).
- **Docking and launch hold** (3.4, 5.8): the harbour's leave job holds a docked ship 35 ticks
  (`Naval.dockHold`, leave-job data flag 3; the door counter stays up, as in the original); a
  ship trained in a shipyard comes out through the normal leave job at run 5 (35 ticks). Ours:
  the docked ship is not marked "inside" the harbour during the hold, so it stays targetable,
  visible and selectable for those 35 ticks (the original sets +0x6C).
- **Sail to coast** (5.4): no round limit, as in the original (a ship parked next to a coastal
  cell from which no near cell reaches the island repeats step 2 for ever there too).
- **Fishing** (6.2): the search runs in the job's creation (rand() draws in the original's
  order); the child walks from the next run (50 ticks after a fruitless search, 1 after docking);
  the catch adds the fish record's amount without testing the fish (the job keeps the record id),
  so every boat holding a fish catches it. References (refcounts) are not modelled; "fish set and
  alive" reads "the fish object still exists".
- **Harvest-bug mode** (`fishHarvestBug`, on by default: maintainer decision 2026-11-22, vanilla
  copies the original; saves made before keep the setting they were saved with): the
  boat attacks the living fish (weapon 27; the fish's die only clears its living flag), works the
  carcass (1 food per 100 ticks), and the delivery's go-to to the land store fails at once, so it
  retries after min(5 × trips, 25) + 2 ticks for ever; a boat carrying a kept catch starts in
  phase 2 (deliver first); the repeated-order rule applies. Ours: a boat that ends its walk not
  next to the carcass ends the harvest (the original's 0x3E spiral would look for land).
- **Units in the placement footprint** block a harbour/shipyard (mask 0x405E has the unit bit);
  the steep flag 0x40 is not tested, as for every building in this engine. The AI site test
  requires both its padded-rectangle rule (limit padded height + 1, no mountain) and the player's
  rule.
- **Top-up**: the raw-material branch (crop conversion) is simplified to +15 (never runs on
  shipped data).
- **Computer players** (re-audited 2026-10, `ai-diplomacy-trade.md` 9): the fishing gang is
  always wanted (the "food gangs enabled" condition is always on in the original too); a released
  fishing boat is not sent to the shipyard (the original's walk fails anyway); served planner
  requests no ship works for are dropped from the list (the original keeps them; nothing reads
  them); the army's island grouping happens at the join as in the original (fixed 2026-10,
  `integration-ai.md` 7d); the
  warship's explore job uses the nearest-cell spiral (`004853c0` order) for the random cell's
  usable neighbour, the original walks its own square spiral; dead or already embarked units in a
  request's waiting list use a place (counter + 1) as in the original and get no job; a dead or
  embarked entry still re-aims the ship at its (last) cell like the original's go-to constructor
  (a dead unit's cell is kept in the request, `PlannerRequest.gone`); a unit inside a building
  gets no job either (the original gives it the go-to without an eject; not traced further).
  **Fixed in the 2026-10 audit** (they kept every computer navy small or idle): the planner's
  claim counts were missing from the training wants (no transport was ever trained for the
  planner, so founders waited for ever); the naval part ran in the training step and ordered
  directly at a shipyard instead of queueing priority-0 entries in the training needs; the
  founding mission went on while the founder was aboard (the original ends it: the founder lands
  and stays idle), kept a waiting founder's job when its site moved (stuck in job 0x3E with a
  cancelled request), founded closer than 8 cells, and sent the ship to the site itself instead of
  the 8..15 cell of the 30-ring search; registration cancelled the ship's job; the boarding
  counter, the idle list of the request service and request cancelling (all ships of the
  request become idle) follow 8.4 now.
- **Goal 17** uses the object's own position; a unit aboard keeps the cell where it boarded (or
  was created). Goal 17 counts the object until it leaves the world, also while dead
  (`addon.md` 9.2; the original until the object is freed). **SajikisAO 8**'s goal ids point at
  the outpost/house objects in the original too (formats addon.md 7.3, settled 2026-11: the
  house porters are created at load for certain), so its lose conditions never fire;
  **SajikisAO 2**'s goal `19(1, ...)` can never hold (no island 1).
- **Map ships** are housed by the base housing rule when their town has room (ships are units);
  cargo is not housed.
- **Client (done)**: sections 3..5 are implemented in `src/client/` and checked in Chromium on
  SajikisAO 2 / PimmonsAO 6 (board, sail, AUSSTEIGEN and per-type send-out, shipyard training of
  a fishing boat, fishing on a fish, harbour market pages, ship trade-route page, harbour
  placement preview and construction over water). Shared rules live in `addon-ui.ts` (transport,
  trader by flag 0x40, market-like by flag 0x20, PATROL for 65/66, passengers by type, the
  right-click intent), tested in `test/addon-client.test.ts` together with the fog rules.
  - Side panel (`hud.ts`, `hud-pages.ts`, `hud-pages-trade.ts`): `BEWOHNER` (T329, page 6) is
    shown for a transport ship while the selection page is 6 (side-panel.md 5.1; the ship's type
    page starts at 0 like every unit's); the info page puts `AUSSTEIGEN` / `PATROL` /
    `WEGWERFEN` from the first slot because ships have no `MOVEHOME`, and adds an "An Bord: n/5"
    line under the status (our addition). Trade page: origin towns with an active terminal
    (market or harbour), partners from `partnerLists(town, trader)`. Market-like buildings get
    no `ROHSTOFFE` button (as the market). Status: board job T269 with the ship name, trade
    route T305 with the two towns, fishing T327 / T328 / T272 (good, nearest own harbour).
  - Strings: `main.ts` merges `Addon.tdb` into the HUD's DV.tdb strings in every mode.
  - Cursor (stand-in; the original is in [../ui/cursors.md](../ui/cursors.md)): the canvas gets a CSS
    cursor from `orderIntent` (mirror of `Logistics.order` / `Combat.order` /
    `Naval.boardOrder`, strongest intent of the selection wins): attack `crosshair`, board
    `alias`, harvest / fish `cell`, own building `pointer`, else the default arrow. This is a
    stand-in, not the original look.
  - Selection: units inside a building or a ship are skipped by click and box selection and
    dropped from the selection each frame (boarding, entering, death). Ships get a wider pick
    radius and, with the Enhanced Edition's selection rings on, a wider ring
    (`../rendering/objects.md` 7.3).
  - Rendering: ships use the unit branch of `looks.ts` (MG walk/idle, ST fight, WO work, CA
    while a loaded ship sails); fish loop their `ID0` sprite in place with a per-fish phase (the
    spec names `MS0` and `ID0` but not which one the original shows); harbour / shipyard need
    nothing special (no ground events are emitted for them).
  - Fog (`vision.ts`): a foreign completed market-like building (flag 0x20 or type 48) at peace
    gives vision of its record radius (6 for the harbour); passengers (inside >= 0) see nothing.
- **Still missing (client)**: ship sounds (ships have sound frame 0; nothing is played); the
  per-type send-out of the *building* inhabitants page (base game) has no command yet; no
  original cursor art; the minimap was not touched (ships are drawn as units there); the
  original's exact button positions for `AUSSTEIGEN` and the ship info page are not specified
  (ours: first slot at (10,135)); the passengers' `die` effects at a sinking ship's cell are
  shown unchanged.
- **Not verified in the original**: everything marked *(I)* / *(uncertain)* in addon.md 11.
