# Enhanced Edition (design spec)

Status: **design, December 2026.** Nothing in this file is implemented yet unless an item says so.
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
   divisor 36, the free goods, free imports, only gang porters haul) stay at first; changing
   them is a balance decision taken from measurements (section 4).
4. **Keep the game simple.** No new units, buildings or screens beyond the options listed
   here. A player who knows the original should recognise everything.
5. **Measured.** Every change to the computer player is checked with the benchmark (section 4):
   long free-play runs, Classic against Enhanced, with numbers for growth and stalls.

## 1. Rule changes for everybody (Enhanced only)

| id | rule | status |
|---|---|---|
| R1 | peace time | planned |
| R2 | map types for free play and multiplayer | planned |
| R3 | food rebalance | planned (proposal) |
| R4 | selections of more than 12 units | planned |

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

When it ends, the relations in force apply. The side panel shows the remaining time (a line in
the game's own font, our text through `t()`), and the advisor-style message "Die Friedenszeit
ist vorbei" is shown once (no speech: the original has no recording for it).

Missions keep their own rules: the setting exists only for free play and multiplayer.

### R2 Map types

A setting **Kartentyp** next to the resources setting:

| type | what it is |
|---|---|
| Klassisch | the original generator, unchanged (default) |
| Seen | the original terrain, then several large lakes (radius 10..25) instead of only the small ponds |
| Binnenmeer | the original terrain, then one large sea in the middle of the map (about a third of the map's width), with a few islands, and a ring of land around it |
| Küsten | the original terrain, then sea along two opposite map edges (the map wraps, so it is one sea band) |

Rules:

- The original generator runs first, bit-exact; the map type is a deterministic second pass
  from the same seed (its own generator, not the original's), followed by the shore tiles
  (`terrain-gen.md` step 4 and the 14 transition tiles). Start positions and nature are
  placed afterwards by the populator, which already avoids water.
- The map type is stored in the mission record of a save (like the resource setting) so that
  the save rebuilds the same terrain (`world/free-play.ts`).
- **Ships on these maps** need the add-on's rules and art (harbour, shipyard, the four ship
  types), which only a Gold Edition install has. With Gold data, an Enhanced game on Seen /
  Binnenmeer / Küsten runs with the merged add-on rules like an island game: the terrain gets
  its island grid (land components and 8-connected sea bodies, `integration-addon.md`), and
  harbours and shipyards can be built at its coasts. With a base install the map types only
  change the landscape. To be investigated before implementation: what the engine's add-on
  mode needs beyond the island grid (terrain classes of the add-on tile set, fish, the naval
  planner's assumptions).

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

### R4 Selections of more than 12 units

Classic keeps at most 12 own units in a selection (`rendering/objects.md` 8, the 12 frontmost)
and the group page shows 12 portraits (`ui/side-panel.md` 5.2 class 2). Enhanced:

- the selection keeps up to **100** own units (click, box, shift / ctrl);
- the group page shows them in its grid of three columns, scrolled by whole rows, with the
  base game's iron scrollbar (`RING` handle on the track, as the town list, `ui/side-panel.md`
  4.1) at its right edge, and the mouse wheel;
- orders and moves already take any number of units (the move order's spiral, `units-and-jobs.md`
  3.2).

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
| S10 | army: every candidate sent at once, members walk alone, retreat-and-recreate loops; profile 2 never attacks a stronger human | ADT 2.4, 2.5 | units lost one by one; armies never grow |
| S11 | add-on: after about 50 transport requests no army request is accepted; fishing boats sent to random sea cells | `addon.md` 8.3, 8.4 | no landings late in a game |
| S12 | diplomacy: fixed strength thresholds, offers only every 6,001+ ticks with chance 1/15, no reason to break a peace | ADT 3.5 | permanent peace once strengths are even |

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
town has no completed school, else at least 6 wood and 6 stone) are reserved: producers and the
iron conversion only use goods above the reserve.

**Producers (fixes S1).** Every 150 ticks per producing building:

| building | runs while | otherwise |
|---|---|---|
| mine (iron from wood) | iron below capacity - 5, iron wanted (armoury running, buildings or training that need iron), wood above the reserve | deactivated |
| armoury (weapons from wood and iron) | weapons below what the military wants for queued and planned soldiers, inputs above reserve | deactivated |
| luxury works | luxury below 20 and wood above the reserve (luxury is only for the market) | deactivated |

Deactivating is the player's command (the operator walks out); reactivating sends a free unit
of the operator type in (a worker request). The AI's wood-to-iron conversion (ADT 1.8) only
fires when wood is above the reserve.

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

### 2.7 Expansion

- **Outposts (fixes S4)**: wanted when (a) wanted buildings found no site in the last three
  evaluations, (b) a needed resource (forest, stone, mountain for a mine, a coast for a
  harbour) lies outside the territory within 40 cells, or (c) the town is large (population
  above 40) and has fewer than population / 20 outposts. Large outposts when researched, else
  small. Placed at the border cell facing the goal. Research gives the outpost inventions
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

### 2.8 Research (fixes S7)

At every choice the whole table is scanned from the start; the first invention that is neither
complete nor being researched by another town of the nation, whose prerequisites are
complete, in a **priority order** per race: the gatherers' inventions, hunting, warehouse,
barracks, outposts, metallurgy (mine, armoury), then the original table order. A laboratory
with no topic re-scans every 500 ticks, so nothing stays open for good. Research spending as
the original (ADT 1.9), with the reserve of 2.5 for money.

### 2.9 Military

**Measures.** Unit power = HP x 100 + max damage x 500 / cooldown (the army power of ADT 2.1);
the strength of a group is the sum. The computer player knows every nation's units (as the
original's strength measure does).

**Defence floor (goal 4).** Per town: defence power wanted = max(population x 40, 1.2 x the
power of the strongest enemy group seen in or near its territory in the last 6,000 ticks).
Defenders (group 52) are trained and kept up to that; garrisons count. Defenders stay inside
the territory, answer intruders as a group (three defenders per intruder as the original, but
only when the defenders' power exceeds the intruders'), and return after the fight.

**Field army.** Fighters beyond the defence floor gather at a rally point inside the home
territory (the side facing the chosen target). A main attack starts when:

- the target is a nation at war (relation 0 or 1) chosen by: weakest town power at the target
  town, distance, grudge (who attacked us), profile;
- the field army's power is at least 1.5 x the target town's defence power (its fighters within
  40 cells of its town hall plus 2 x each garrisoned outpost), and at least 8 units;
- the nation's economy is not stalled (no stall flag, 2.1).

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

### 2.11 Add-on

- The founder carried by ship keeps his mission (fix of S8 in `addon.md` 8.4).
- Transport requests are removed when served, so the 50-request cap never blocks armies (S11).
- Fishing boats fish at the nearest fish to the harbour instead of random sea cells.
- Warships patrol the town's coast instead of random sea cells.

## 3. Phases

| phase | content | depends on |
|---|---|---|
| 0 | edition switch (roadmap) | - |
| 1 | benchmark tool (section 4); enhanced AI skeleton (module, state, snapshot, dispatch) | 0 |
| 2 | economy and planner (2.5, 2.6, 2.8), the stall fixes S1..S7 | 1 |
| 3 | expansion (2.7), founding fixes S8, garrisons S9 | 2 |
| 4 | military (2.9), add-on fixes (2.11) | 1 |
| 5 | diplomacy (2.10) | 4 |
| 6 | rules R1 peace time, R3 food, R4 selection | 0 |
| 7 | map types R2 | 0 (ships: Gold data) |

## 4. Benchmark

A tool (`tools/ai-bench.ts`, runs headless with the game data) plays free-play worlds with an
idle human or with three computer players, for a list of seeds and both editions, and prints per
nation every 10,000 ticks: towns, buildings, sites, population, territory cells, outposts,
units by role, army power, research count, money, and stall flags (wood at 0 for 5,000 ticks, a
want without a site for 10 evaluations, no new building for 20,000 ticks). It is the measure
for every change of section 2 and for the balance decisions of principle 3.
