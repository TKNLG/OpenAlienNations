# In-game side panel (HUD) and screen layout

Status: **layout constants, widget behaviour and page contents read from AN.exe** (addresses are
cited as evidence, no code is reproduced). Items marked *(uncertain)* are inferred, not confirmed.
The 1024x768 layout is the reference. 800x600 differences are listed in section 9.

Conventions in this document:

- All rectangles are `(left, top)-(right, bottom)` in pixels, right/bottom **exclusive** unless
  written as `w x h`.
- "Panel coords" are relative to the panel's top-left corner. "Page coords" are relative to the
  page origin (section 5), which is panel (4, 335).
- `T<n>` is a `DV.tdb` string id (decode per `docs/formats/os-dvf-tdb.md`), quoted in German.
- Sprite names without a path are entries of `<RACE>/interface.gd` (each race has its own
  archive with the same names; the panel loads the player's race). Names like `BIPI\MI\...` are
  `dv.gd` entries.
- Colours are given as RGB triplets. In the executable they are stored as Windows-style
  `0x00BBGGRR` values (low byte = red). This was confirmed from the HP colouring (green/yellow/red)
  and the race colours on the minimap.

## 1. Screen layout

| region | rect (1024x768) | content |
|---|---|---|
| world view | (0,0)-(832,768) | the map. Width = screen width - 192, full height. No top bar. |
| side panel | (832,0)-(1024,768) | `INTERFACE1024` background + widgets, full height, flush right |

Layout constants are derived from the screen size W x H at mode switch (`00483da0`, tail of the
mode-setup function around `00486a30`): panel x = W - 192, panel width 192, panel height H,
page area top = 335, page area height = H - 335.

Overlays drawn by the world view (`00443ee0`), in this order:

1. **Message list** (top-left of the world view): timed text lines, font `dv7pts2.dvf`, white,
   first line at (20, 12), one line every 20 px downwards. Each entry expires 5000 ms after it
   was added. Mentor (advisor) lines use this list: when the advisor speaks, the line from
   `Mentor.tdb` is added here and `data\sound\mentor\NNN.wav` is played (`00410a20`). Chat and
   network notices (player joined/left, pause) are added to the same list.
2. **Input line** (bottom-left of the world view): only while chat/command input is active. Text
   drawn at (0, H - 20), font `dv7pts2.dvf`, prefix by target: T201 "Nachricht an Amazonen:",
   T244 "Nachricht an Pimmons:", T245 "Nachricht an Sajikis:", T246 "Nachricht an alle Spieler:",
   or the literal `Command: ` (cheat console). The strip (0, H-20)-(W-192, H) is redrawn each frame.
3. **Modal message box** (when open): fixed rect (200,190)-(600,440) (the `MESSAGEBOX` sprite is
   400x249). It is not centred for 1024x768 *(as coded; uncertain whether intentional)*.
4. **Tooltip** (section 4.3), drawn last.

There is no separate status/ticker bar; the money display lives in the panel (section 3.6).

### 1.1 Advisor (mentor) lines: who says what, cooldowns, voice and dropping (C)

The advisor has two halves. A **per-nation filter** sits in the simulation and decides whether a
line is sent at all. A **voice player** on each client decides whether a line that arrives is
heard and shown. Neither has priorities, and neither holds a line for longer than one frame.
So the advisor is mostly silent, and lines that come together are lost.

#### 1.1.1 The nation's filter (C, `0045e0e0` / `0045e120` → `00410df0`; arm `0045e170` → `00410e90`)

- Only nations with an advisor object (nation +0x22c) have one. Human players have it.
  **Computer players have none**, so every line addressed to a computer nation is ignored.
- The object holds **82 slots, one per line id 0..81**. Each slot has an interval and a last
  time. All are zero when it is created (`00410dd0`).
- Time is the machine's millisecond clock (GetTickCount), not game ticks.
- **Say(line, queue flag, interval, cell)**: the caller passes the interval in ms, 0 = none.
  1. The slot's interval is set to the given value. Every call overwrites it.
  2. If the interval is not 0 and |now − slot.last| < interval, the line is **dropped**. Nothing
     is sent and the last time stays as it was.
  3. If the interval is not 0, slot.last = now. **With interval 0, the last time is not
     touched.** A later call with an interval is then measured from the last time a call that had
     an interval was let through.
  4. Message 0x4D (line id, queue flag, cell; the cell is -1/-1 for lines without one) goes to
     that nation's own client.
- **Arm(line, interval)**: slot.last = now and slot.interval = interval. Nothing is said. It
  silences a related line for the interval, because that line's own say is then measured from
  now.
- The slots start at time 0 and the clock counts from machine start, so a line's first say is
  never dropped *(I)*.
- **Advisor time unit D** = `DAT_004a5d7c` = **60000 ms**. This is read from `.rdata` at
  0x4A5D7C, so **2 D = 120 s**. Every interval used is 2 D, or the random need interval
  rand() mod 2 D + 2 D (120..152.8 s, as rand() < 32768; economy.md 5.4).

#### 1.1.2 The client's voice player (C, `00410a20`; per-frame step `00410d10`)

The player has one **current voice** (a sound buffer, or none). It also has a **pending list**:
a first-in-first-out linked list of (line, cell). The list has no length limit.

**Speak(line, queue flag, cell)** runs when message 0x4D is handled (`00457d90`):

1. **Speech unavailable** (no sound device, or speech switched off): the pending list is
   **emptied**, and the text line is added to the message list (section 1, 5 s). No voice.
2. **A voice exists** (not yet released):
   - queue flag set: (line, cell) is appended to the pending list. No text yet;
   - queue flag clear: the line is **dropped**, with no text and no voice.
3. **Otherwise** `data\sound\mentor\NNN.wav` (3 digits) is loaded and played as the current
   voice, and the text line is added.
   - If loading fails (a missing file), the voice is released at once. The text is still shown,
     and the next line is not blocked.

**Per frame**: the world-view frame function calls this step once, after drawing (`004444c0`
tail → `00410d10`):

1. If a voice exists and its buffer no longer reports "playing", it is released.
2. If the pending list is not empty, its **oldest entry is removed and passed to Speak with the
   queue flag clear**. So if the voice is still playing, that entry is dropped (no text).

What follows from this:

- **A queued line does not really wait.** The step at the end of the frame in which it arrived
  (or, behind other pending entries, one frame later per entry) is its only chance. Only one
  pending entry is used up per frame. It plays only if the current voice stopped before that
  step.
- An advisor voice lasts one to three seconds, which is dozens of frames. So every line that
  arrives while a voice plays is lost, queued or not. A queued line survives only when the voice
  ends during the few frames before its turn.
- **A burst of lines in the same frame** (for example "training finished" and a happiness line
  from the same tick) is heard as **its first line only**. Which one comes first is simply the
  order in which the simulation said them. The others are dropped, one per frame, and leave no
  text.
- There are no priorities and no replacement of the playing line. There is no "next" slot that
  survives.
- With speech off, every line that passes the nation's filter is shown as text.

#### 1.1.3 Every line and its trigger (C)

"Q" = queue flag set. Interval 0 = none. "2 D" = 120 s. Lines go to the nation named, which
hears them only if it is human.

| id | text (Mentor.tdb) | said when | Q | interval | arms (2 D) | evidence |
|---|---|---|---|---|---|---|
| 1 | Ein Gebäude ist fertig. | a builder finishes a construction site. Not for a founded town hall (units-and-jobs.md 6.5, 11) | Q | 0 | | `004757f0` |
| 2..8 | Dir fehlt Holz/Stein/…/Maden! | the worker and goods dispatcher (`0046fa10`) finds none of a needed good in stock for a request. The id is the good record's +0x130, plus the race for the crop good. Human nation only | Q | 2 D | | `0046fa10` |
| 9 | Du hast keinen Baumeister! | the dispatcher has a builder request and the town has no builder at all (town +0x140 = 0) | Q | 2 D | | `0046fa10` |
| 10 | … hat seinen Betrieb aufgenommen. | an operator enters and the building activates (unless it was already in state 2) | Q | 0 | | `00460ed0` |
| 11 | … hat seinen Betrieb eingestellt. | an **active** building is deactivated (operator lost or sent out, `DEAKTIVIEREN`) while the building is **alive**. Not during destruction: phase 1 clears "alive" before it deactivates | Q | 0 | | `0045ff30` |
| 12 | Dem Gebäude fehlt ein Betreiber! | **client only**, from the finished-building info page (class 1): the page is built for an own building with upkeep that is **not active**, and the page has not said it yet. Exact rule in 1.1.5. Played directly, not through the filter | no | 0 | | `004187e0` → `004109f0` |
| 13 | Ausbildung abgeschlossen. | a training finishes | Q | 0 | | `00475ff0` |
| 14 | Du hast keine freien Träger! | the dispatcher finds no free porter **and** either the town has no porter at all (town +0x128 = 0) or the "no porter busy" flag is set, i.e. no porter has a current job other than a harvest (0x16). So it is **not** said while every porter is busy carrying or working, only when porters stand idle without being free (inside buildings, in the computer porter gang) or harvest. Two places (C): (a) a porter **worker request** (a training building's pupil request) finds no free porter: flag from `0045b2f0` (group 0; free porters do not clear it, but then one would have been found); (b) a **transport** request finds the free-porter list empty: flag from `0045aed0`, computed once at the start of the transport part (group 50 for computer nations, 0 otherwise): set when no porter is free and none has a job other than a harvest. Human nation only (the advisor) | Q | 2 D | | `0046fa10` (2 places) |
| 15 | Forschung abgeschlossen. | a human town's research project completes | Q | 0 | | `0046f490` |
| 16 | Du investierst nichts in Forschung! | the research command is executed while the town's research share is 0 or its stored research spending is below 1 | no | 0 | | `00450910` |
| 17 | Deine Lager sind voll! | two places, both before any goods are added (exact rule in 1.1.6): (a) the **may-enter test** at a unit's first request at a door, for a unit carrying goods on a transport job when the building has no room for **that one good**: a store (town hall, warehouse, market, harbour) when the **town's** stock of the good is at or above the town capacity, any other completed building when its local stock of the good is at or above its record +0x120 (10 for the producers). Entry is still allowed. (b) a porter putting a leftover load down at the **source** of a transport finds no room; that unit is lost. Never said after a delivery, so a partial or converted delivery (crops turned into food) never says it | Q | 2 D | | `00460a10`, `0047c400` |
| 18 | Dir geht das Geld aus! | after any change of the nation's money (settlement, income, spending) the money is below 6 | Q | 2 D | | `0045d780`, `0045dab0`, `0045db60` |
| 19 | … freut sich über eine neue Stadt! | a founder reaches his site and the town exists | Q | 0 | | `00479410` |
| 20 / 22 | Eine Stadt / Ein Rathaus wird angegriffen! | an impact hits a **building** that is alive with HP > 0. Line 22 for the town hall (type 40), otherwise 20. These are two separate slots | Q | 2 D | | `00481c40` |
| 21 | Eine Stadt wurde zerstört! | the town is destroyed (town hall died) | Q | 0 | | `00459400` |
| 23..25 | Die X wurden besiegt! | a nation is defeated. Sent to **every other** nation | Q | 0 | | `0045d2a0` |
| 26 / 27 | Nahrung knapp / Hungersnot | 50-tick happiness update of a human town (population > 0, first town hall active): food% < 100. Line 27 if food% < 50, otherwise 26 | Q | 2 D | 42, 43, 28 | `0045a7c0` |
| 42 | Zufriedenheit … angestiegen! | same update: happiness rose and food% = 100 | Q | 2 D | 43, 28 | `0045a7c0` |
| 43 | Zufriedenheit … gesunken! | same update: happiness fell and food% = 100 | Q | 2 D | 42, 28 | `0045a7c0` |
| 28 | Deine Bevölkerung ist unzufrieden! | **never said**. Its branch requires the happiness to be both changed and unchanged, so it cannot be reached (machine code at 0x45A9E2..0x45AAC2). It is only armed | | | | `0045a7c0` |
| 29..38 | … wünscht sich ein(e) X! | needs re-evaluation: each open need building (good record +0x130) | Q | rand() mod 2 D + 2 D | | `0045a2c0` (economy.md 5.4) |
| 39..41 | … verlangt mehr X! | needs re-evaluation: each open luxury | Q | same | | `0045a2c0` |
| 44..46 | Dein Friedensangebot wurde von den X abgelehnt. | **sender** of a peace offer, when the target refuses it (line 44 + target race). Said once, at the decision (the errand run after the diplomat entered the target's embassy, or at once for a Gold cross-water offer). The target hears nothing (its index 85 + sender has no text) | Q | 0 | | `00478910` (`0x47897f`, `0x478a57`) |
| 47..49 | … Friedensangebot … angenommen. | sender of an accepted peace offer (47 + target) | Q | 0 | | same |
| 50..52 | Dein angebotener Waffenstillstand wurde von den X abgelehnt. | **sender** of a refused ceasefire offer (50 + target); refused = the target's "accept ceasefire" flag for the sender is 0 and the two are not at peace. Receiver: index 82 + sender, no text | Q | 0 | | `0x4789ee`, `0x478a05` |
| 53..55 | … Waffenstillstand … angenommen. | sender of an accepted ceasefire offer (53 + target) | Q | 0 | | same |
| 56..58 | Du hast den X Krieg erklärt. | sender of a war declaration (56 + target; never refused) | Q | 0 | | same |
| 59..61 / 62..64 / 65..67 | Frieden geschlossen / Waffenstillstand angenommen / … Krieg erklärt! | **receiver** (target) of an accepted peace (59 + sender) / ceasefire (62 + sender) offer, or of a war declaration (65 + sender) | Q | 0 | | same |
| 68..70 | Die X haben eine Botschaft errichtet. | an embassy activates. Sent to every nation except its owner | Q | 0 | | `0045fa40` |
| 71 / 72 | Städte verfallen … Motivation / … Geld fehlt | the 600-tick condition run of a human town (economy.md 5.8): money = 0 → 72, otherwise happiness ≤ 49 → 71 | Q | 2 D | | `0045ab60` |
| 79 | Gebäude wird errichtet. | the simulation executes the player's place-building command (0x17, after the lockstep round trip, not on the click). Placement is re-checked OK (build-menu state 1 or 3, footprint and height range), then the line is said, then the site is created. Only the placing nation hears it | no | 0 | | `00451780` |
| 80 | Gebäude wurde abgerissen. | **phase 2 of any building's death** (combat.md 10.3, at the end of the collapse, not on the demolish click), if the building's town is still alive. **Every cause counts**: the demolish button, enemy fire, bombs, decay, a cancelled founding. Not for the buildings of a destroyed town (that town is no longer alive). A town hall says 80 and then 21 in the same tick, so 21 is lost (1.1.2) | Q | 0 | | `0045f5a0` |
| 81 | Tiere fressen Deine Plantagen auf! | an animal bites a crop. Sent to the crop's nation | Q | 2 D | | `00473d50` |

Lines 0 and 73..78 are empty and never said.

**Not said:** there is no line when a unit dies, when a criminal appears, or for an
enemy unit seen. Events of computer players never reach a human, except these:

- the defeat lines 23..25;
- the embassy lines 68..70;
- the diplomacy lines 44..67, which each concern the hearer's own relation.

**Diplomacy lines in detail (C, instruction level `0x478935`..`0x478a87`; Gold `004825c0`,
`0x482620`..`0x482737`, identical line numbers).** At the decision the errand job makes exactly
two say calls, both queued (flag 1) with interval 0, so no slot ever drops them in the filter:
first the **sender's** nation (the diplomat's owner) gets its line, then the **target's** nation
gets its line; both calls pass the diplomat's position as the message cell. Line numbers:

| offer | outcome | sender hears | target hears |
|---|---|---|---|
| peace (3) | accepted | 47 + target | 59 + sender |
| peace | refused | **44 + target** | 85 + sender (no text, see below) |
| ceasefire (2) | accepted | 53 + target | 62 + sender |
| ceasefire | refused | **50 + target** | 82 + sender (no text) |
| war (1) | always accepted | 56 + target | 65 + sender |

A computer nation has no advisor object, so its say calls do nothing: a human sender always gets
the line for his offer, whoever the target is; a human target gets its line only for accepted
offers and war (82..87 are past the end of `Mentor.tdb`, which has entries 0..81; what the
client does with them is uncertain, U). There is no extra message for a refusal (no dialog, no
sound effect), and no line when the errand fails (target embassy gone, no way in, diplomat dead,
recalled). Each errand decides at most once, so each line is said at most once per offer. Like
every queued line, it is still lost in the voice player if another voice is playing (1.1.2).

Lines are per nation, not per town. A human's other towns all feed the same advisor.

The mentor WAV files are not in the uploaded data, so whether each `NNN.wav` exists is
unchecked *(uncertain)*.

#### 1.1.4 Rebuild notes (I)

- The filter state is the 82 slots per nation. Keep it **out of the simulation hash**, because
  nothing in the simulation reads it. Measuring it in game ticks × the tick length instead of the
  wall clock is a defensible choice. It keeps the line choice deterministic and lets it survive a
  save.
- The voice player is client state. It must not feed back into the simulation.
- Enhanced Edition comfort option (setting "Advisor: queue lines", `advisorQueue`, off by
  default, always off in Classic; `client/advisor-voice.ts` `AdvisorQueue`): a real pending
  queue instead of 1.1.2. Each queued
  line plays when the previous voice ends, unqueued lines are still dropped while a voice plays,
  and a client-side guard drops a line said less than 60 s before (not lines 1, 10, 13, 79, 80).
  The nation's filter (1.1.1) and the triggers (1.1.3) are the same in both modes. In this mode
  the 60 s guard also applies to line 12.
- Line 12 (1.1.5) is a client trigger. It never goes through the nation's filter or the
  simulation, so it is not part of lockstep, the hash or saves. Its state is two client values:
  the page's "not yet said" flag and the "last building" id.

#### 1.1.5 Line 12 "Dem Gebäude fehlt ein Betreiber!" (C, `004187e0`; Gold `0041beb0`, identical)

This is the only place that says line 12. No simulation code passes 12 to the filter (1.1.1),
and the info page is the only caller of the direct entry `004109f0`. Checked at instruction
level: AN.exe 0x418A97..0x418AB7, Gold 0x41C167..0x41C187.

**Where.** It is said while the side panel builds the **finished-building info page** (display
class 1, section 5.2). The page is built when its page message arrives. That happens when the
selection changes and on the player's refresh job, every 10 ticks (`0046ed90`), so about twice
a second while the page is open.

**State.**

- The page object has a one-byte **"not yet said" flag** (page +0x30). It is set to 1 when the
  object is created (`004186b0`). A new class-1 page object is created whenever the panel switches
  to class 1 from another class or from no page (`00455d00`: a page message whose class differs
  from the current page's class destroys the old page and creates a new one, `00413640`). It is
  **not** created again while class 1 stays open and only its building changes.
- A process-wide **"last building"** (`DAT_004af4b0`, initially −1) holds the object id of the
  building the class-1 page was last built for.

**Each build of the class-1 page:**

1. If the shown building's id differs from "last building", that id becomes "last building" and
   the flag is set to 1.
2. The building's own name, town, HP and buttons are drawn as in 5.2.
3. Only if the building's record race (+0xA0) is the local player's race, **and** its upkeep
   (record +0xD4) is not 0: the upkeep block is drawn. Then, if the building's display object is
   **not active** (display +0x1FD = 0):
   - if the flag is 1: line 12 goes to the voice player (1.1.2) with the **queue flag clear** and
     no cell, and the flag is cleared;
   - the `KOSTEN` icon is drawn disabled (dim).

**The byte tested.** Display +0x1FD is the building's **active** flag (`objects.md` 4.2). The
constructor clears it (`00433e10`). It is set by display message 0x2E, which activation
(`0045fa40`, state 2) sends. It is cleared by 0x2F, which deactivation (`0045ff30`) sends. It is
saved with the display. It is **not** a "construction finished" flag. So "not active" means that
the building is complete but its operator has not entered yet (`units-and-jobs.md` 6.5 step 5,
8.1), or that it was deactivated (operator sent out, `DEAKTIVIEREN`, 4.11).

**Which buildings.** Every building record of every race has upkeep > 0 (Gold `dv.odb` +
`Addon.odb`: houses 5/7 up to library, bank, theatre 50). Buildings without an operator
(+0xD8 = −1: houses, warehouse, schools, barracks, outposts, market, harbour, shipyard, ...) are
activated at completion, so they are never inactive on this page. In practice the line concerns
the buildings with an operator: town hall (founder), embassy, the race's food/luxury producers
(44, 45), laboratory, library, bank, mine, newsstand, police, theatre (57), warrior table (58),
temple, watchtower and weapon factory (61).

**What follows.**

- The line is said **when the player opens the info page of an own inactive building**: on
  selecting it while another page or nothing is shown, on switching from another building's info
  page, or on returning to the info page from another page of it (inhabitants, production).
  Selecting the same building again right away (the page stays) says nothing.
- If the shown building was active when the page opened, the flag stays 1. When the building
  then becomes inactive while its page stays open (the operator is sent out, or `DEAKTIVIEREN`),
  the next refresh says line 12. Line 11 (queued, said by the simulation at the deactivation) has
  usually started its voice by then, so line 12 is then dropped (1.1.2).
- It is **per page opening**, not per building or town. There is no interval and no cooldown.
  Opening the page repeatedly says it each time, as long as no voice is playing.
- A building completed while its construction-site page is open switches to class 1 at the next
  refresh, which says line 12. But line 1 "Ein Gebäude ist fertig." (queued, said at the
  completion) is usually still playing, so line 12 is then lost.
- Unqueued: if any advisor voice is playing, the line is dropped with no text (1.1.2). With speech
  off it appears as text only.
- Computer players have no client, so they never hear it. In multiplayer each client says it for
  its own selection only. It never reaches the simulation.

#### 1.1.6 Line 17 "Deine Lager sind voll!" (C, `00460a10`, `0047c400`; Gold `00466cd0`, `00487190`, identical)

Only these two places pass line 17 to the filter (1.1.1); both use the queue flag, interval 2 D
(120 s) and the building's cell. Nothing arms it, and line 17 arms nothing. Checked at
instruction level: AN.exe 0x460A41..0x460B36 and 0x47C44F..0x47C549, Gold 0x466D30..0x466E04.

**Capacity used.** One number per town and the same for every good, town +0x54 (`economy.md` 7):
the sum of +0x120 of the town's **active** store buildings (town hall 25, each warehouse 25, so
25 x (1 + warehouses)). "Full" is tested **per good**: the room for good g is
capacity − stock[g] of the town that owns the building, and the line needs room < 1, i.e.
stock[g] ≥ capacity. Other goods being full does not matter. The page "Rohstofflager" shows the
same number (T130 "Lagerkapazität: %d / Typ").

**(a) The may-enter test** (`00460a10`, 4.4 of `units-and-jobs.md`). It runs at a unit's first
request at a building door. The line is reached only when all of these hold, in this order:

1. the unit's record race equals the building's record race (another race goes to the
   trade/errand branch, which never says it);
2. the building is not a construction site (state 1 returns before);
3. the building is not a training building (class 5 admits everybody before; Gold also refuses
   ships there first);
4. the unit's **current** job is not a builder job (0x0C);
5. the unit's job chain holds a **transport job** (0x05), and the unit carries something
   (carried amount +0x3C > 0, good +0x38);
6. there is no room for that good:
   - store building (record flag 0x1): town capacity − town stock[g], clamped at 0, is < 1;
   - any other building: record +0x120 − the building's local stock[g] ≤ 0.

Then line 17 goes to the **building's** nation, and the unit is **still admitted** (the test
returns "may enter"). Who carries goods on a transport job: porters on a dispatcher or player
delivery, porters bringing a producer's output back to a store, and the free deliveries of
woodcutters, stonemasons, hunters, harvesting porters (`units-and-jobs.md` 5.6) and fishing
boats docking at a harbour (Gold, `addon.md` 6.2). A porter delivering inputs to a producer
whose local stock of that input is already at 10 hears it too. Deliveries to a construction site
never say it.

**(b) The porter at the source** (`0047c400`, `units-and-jobs.md` 5.5 "At the source" step 1):
a porter that still carries something when it reaches the source of its transport puts 1 unit
down. Room is the town capacity rule above for a completed store, otherwise the local rule. With
no room line 17 goes to the **porter's** nation. In both cases the carried amount drops by 1
(not below 0): with no room that unit is simply lost.

**Not said:** at the destination step (the goods are dropped there, the town stock is clamped
and any excess is lost without a line, `economy.md` 7), after a crop delivery that was converted
to food, for goods added by production, trade, a new town's start goods or cheats, or when the
dispatcher skips a harvest because the town has no room. Computer nations have no filter, so
they never hear it (1.1.1).

**What follows:** with several warehouses the line comes only when the carried good has reached
25 x (1 + warehouses). A town showing "150 / Typ" says it only for a delivery of a good whose
stock is 150; a full stock of one good does not make deliveries of the others say it.

*Our build (fixed October 2026): the line was said after each drop when fewer units were stored
than carried. With the crop ring on (economy.md 7) a delivered crop is converted to food and the
crop stock does not grow, so every farm delivery said "stores full" with plenty of room; partial
hunter loads did the same. Now `Logistics.storesFullAtDoor` is the may-enter test (a) and the
source put-down (b) loses the unit; test `test/stores-full.test.ts`.*

### 1.2 Peace-time countdown (our addition, Enhanced Edition only)

Not in the original. While the Enhanced Edition's peace time lasts (`docs/game/enhanced-edition.md`
R1) the world view shows a countdown "Friedenszeit m:ss" (our text through `t()`; English "Peace
time m:ss", French "Trêve m:ss"): the remaining game time (600 ticks a minute at normal speed),
whole seconds rounded up, so it shows 0:01 in the last second and goes at the end tick.

- Font `dv14pt.dvf` (the menus' button and label font, front-end.md 1.3; capitals only in the
  German and English data), white, over a black copy 2 px right and 2 px lower (the tooltip's
  treatment, 4.3).
- Centred horizontally in the world view (by the measured width, os-dvf-tdb.md), the text's top
  at y = 6.
- Meanwhile the message list (overlay 1 above) starts below it, at y = 6 + font height + 10 (35
  with the German font) instead of 12, still one line every 20 px, so a long advisor line never
  runs into the countdown in a narrow world view. Without peace time the list is at 12 as in the
  original.
- It is drawn with the other overlays (`overlay.ts`; text and placement in `peace-timer.ts`) and
  redrawn when its text changes, i.e. once a second of game time.

When the peace time ends the countdown goes and the message list shows "Die Friedenszeit ist
vorbei" once, for 5 s, without a voice. The side panel itself is unchanged (an earlier build drew
the remaining time at the panel's bottom and shortened the page area; removed so that there is one
timer). The world-view cursor shows the arrow for selected fighters meanwhile
([cursors.md](cursors.md) 7.2).

## 2. Panel background and sprites

- Background: `INTERFACE1024` (192x768), blitted opaque (its alpha is 0 everywhere; ignore
  alpha). It contains all frames, the minimap's white placeholder square, the zoom track art,
  the brown town-list box, the red money bar, the wooden plank behind the function bar and the
  dark stone lower area.
- The background is identical for the three races except for colour details; the top 335 rows
  of `INTERFACE800` match `INTERFACE1024` pixel for pixel in the minimap area and visually in
  the rest.
- Sprite offsets: most interface sprites have rect (0,0,w,h). Exceptions that matter:
  `SCHATZKISTE` carries its panel position in its rect (Pimmons (106,256)-(171,318), Amazons
  (110,256)-(175,315), Sajiki (110,260)-(172,318)); it is drawn with that offset relative to the
  panel origin. `SIDE_PFEILOBEN/UNTEN` and `GOLD` have non-zero rects too, but the code only
  uses their width/height and positions them explicitly.

## 3. Fixed panel elements (always present)

Constructor `004230c0`; per-frame update `00423740`; draw `00424930`.

| element | rect (panel coords) | sprite | behaviour | tooltip |
|---|---|---|---|---|
| minimap | (6,6)-(158,158), 152x152 | drawn into the white square | section 6 | - |
| layer toggle: buildings | (166,54) 20x20 | `GEBAEUDE` | toggles minimap building layer; default **on** | T41 "Gebäude" |
| layer toggle: units | (166,82) 19x20 | `EINHEITEN` | units layer; default **on** | T60 "Einheiten" |
| layer toggle: resources | (166,109) 20x20 | `HAENDLER` (money bag icon) | nature/resource layer; default **off** | T61 "Rohstoffe" |
| layer toggle: town areas | (166,137) 20x20 | `STADTGEBIETE` | tints terrain by owning town's race; default **off** | T62 "Stadtgebiete" |
| options | (11,162) 30x30 | `OPTIONEN` | opens the in-game options menu (`004295e0`) | T63 "Optionen" |
| zoom slider | track (54,165)-(162,196) | handle `RING` 21x21 | section 7 | - |
| town list | (20,200)-(141,271) | none (text rows on the background box) | section 3.5 | - |
| town list scrollbar | track (172,207)-(203,291) | handle `RING` | vertical; only scrolls the town list | - |
| money counter | text rect (18,280)-(118,296) | - | section 3.6 | - |
| money chest | sprite rect (see section 2) | `SCHATZKISTE` 6-7 frames (0 closed .. last open) | opens once at 5 fps when the counter starts, holds open, closes once in reverse when it stops (3.6) | - |
| function bar | y = 300, x = 12 + 28*i | 30x30 icons | section 3.4 | per button |
| page area | (4,335)-(196,768) | dark background | pages, section 5 | - |

Nothing interactive exists in the top-right corner (x 160..190, y 0..50); the red crosshair there
is background art *(uncertain whether the original reacts to clicks there; no widget was found)*.

### 3.1 Generic button behaviour (all icon buttons)

Widget classes `004145d0` (plain), `004150b0` (command button), `00415af0` (image toggle).

- Size = the sprite's size; position = top-left as given.
- State bits (widget +0x30), C: 0x04 hover, **0x08 ignores clicks**, 0x10 "off" look, **0x20
  dim look**. "Disable" (`004149a0` false) sets 0x28 and clears 0x04; "off" (`004149d0` false)
  sets 0x10. A widget with only 0x20 looks disabled but is still clickable (the queued slots of
  the training page, class 7).
- **Which look** (`00414b90`, C). The first rule that matches wins:
  1. **hover**: the widget has the hover look enabled (+0x58, see "widget kinds" below) and bit
     0x04 is set;
  2. **dim**: bit 0x08 or bit 0x20;
  3. **off**: bit 0x10 (a toggle that is not active, such as a hidden minimap layer; a build-menu
     entry or a cost icon you cannot afford);
  4. otherwise **normal**.
- **How a look is drawn** (C, `00414b90` → colourize setup `0048de00`, alpha blit `0048ee90` with
  its inner loops `0048f2a0` / `0048f5c0`). Every panel button and picture is drawn with the
  **alpha blit**: the sprite's own 8-bit alpha plane decides how much of each pixel covers the
  background. (Only the list-box backgrounds, `LISTBOX`, switch to the plain colour-key blit, and
  they are never tinted.) A tinted look **mixes every sprite pixel 50:50 with one fixed tint
  colour**, then alpha-blends the result onto the background like a normal pixel:

  - mixed channel = (sprite channel + tint channel) / 2. In the original 16-bit (5-6-5) frame
    buffer the lowest bit of each colour field of both values is dropped before the add, so in
    8-bit terms it is close to floor(s / 2) + floor(t / 2).
  - output = background + (mixed - background) × alpha / 256, for every pixel of the sprite
    (alpha 0 changes nothing).

  | look | tint colour | per channel (s = sprite value 0..255) | what you see |
  |---|---|---|---|
  | hover | (150,150,255) | R = s/2 + 75, G = s/2 + 75, B = s/2 + 127 | the sprite lightened and washed with a pale lavender blue; all detail stays visible |
  | dim (disabled, or 0x20 alone) | (0,0,0) | each channel s/2 | **the sprite at half brightness**, colours and detail kept; clearly readable against the dark page |
  | off | (128,0,0) | R = s/2 + 64, G = s/2, B = s/2 | half brightness with a dull red cast |

  The colourize call also builds a 64-entry ramp table (black to the tint colour, indexed by the
  pixel's green field). That ramp is used only by the colour-key blit (`0048e830`), which panel
  buttons do not use; the alpha blit takes just the table's last entry, the full tint colour.
  *(An earlier version of this document read the ramp as the button look, which made dim
  buttons a solid black silhouette; that was wrong.)*
  The tint exists only in the 16-bit display mode the game runs in (in any other depth the
  colourize call switches itself off).
- **Normal look, alpha rule** (C, `0048f5c0` untinted): alpha below 64 is skipped, alpha 192 and
  more is copied opaque, values in between are blended by alpha / 256. A rebuild may simply use
  the sprite's alpha as is.
- There is **no pressed frame**; multi-frame button sprites (`PFEILLINKS/PFEILRECHTS` frame 1 is
  a green variant) are always drawn with frame 0 *(frame 1 use not found)*.
- **Widget kinds** (C, constructors):

  | kind | constructor | hover look | used for |
  |---|---|---|---|
  | button | `004145d0` | yes | function bar, toggles, page buttons, build-menu items, town-list status icons, scroll arrows |
  | command button | `004150b0` (same draw) | yes | training queue slots and trainable units, inhabitants, buildings list, unit portraits |
  | picture | `00424fe0` (hover look off, +0x58 = 0) | **no** | cost/goods bubbles, `GOLD`, `RAHMEN`, `LEISTE`, slider bars, list boxes, experience icons, message box art. Shows its tooltip; can still take the dim or off look |
  | text button | `004148b0` | text colour only: normal colour +0x70, hover colour +0x6c | town-list rows (white, hover red (255,0,0)), research and other list rows (white, hover red) |
- **Hover state** (C, `0048bdb0`, `00414e40`): mouse enter (window message 0x400) sets bit 0x04,
  mouse leave (0x401) clears it, and the widget (or the area it names in +0x74) is redrawn at once.
  A widget with bit 0x08 does **not** run this part, so a disabled button **never shows the hover
  look**, but it still shows and hides its tooltip. Widgets with only 0x20 (dim) or 0x10 (off)
  are clickable and **do** get the hover look, which wins over their own look while the mouse is
  over them.
- Hover has **no sound, no delay and no status-line text** (there is no status line). The cursor
  stays the arrow over the panel ([cursors.md](cursors.md) 5.2). The only hover feedback is the
  look above and the tooltip (4.3).
- *Our build* (`src/client/ui-tint.ts` `tintRgba`, `lookOf`; `hud.ts` `tint`, `imageButton`;
  `test/ui-tint.test.ts`): every panel sprite look is the 50:50 mix above with alpha kept, cached
  per sprite and look; the same per-pixel mix is applied to the HD image of a sprite (pack or
  rendered portrait) through `deriveHd`, so the HD mode looks the same. Buttons carry `disabled`
  (0x28), `dark` (0x20), `off` (0x10) and `picture` (hover look off, no click, no click sound);
  disabled buttons and pictures keep their tooltip.
- Input: left button down plays the UI click sound; the click fires on **left button up inside
  the same rect**. Command buttons send their stored game command on left-up, an optional
  second command on right-up, a third on double click (`00415220`). Commands go into the
  outgoing lockstep command queue; they are not applied locally.
- Mouse enter shows the tooltip immediately, mouse leave hides it (no delay, `004143c0` /
  `004143d0`).

### 3.2 Text widgets

- Label (`00416be0`): text placed at (x, y) in page coords; its box is the text's measured
  extent at creation, (x, y)-(x + w, y + h). Horizontal align 0 = left, 1 = centre, 2 = right;
  vertical 3 = top, 4 = centre, 5 = bottom, relative to that box, which makes left and centre
  start the text at x, **right at x + 1**, top and centre at y, bottom at y + 1 (C; the label never
  ends at x; [os-dvf-tdb.md](../formats/os-dvf-tdb.md) "Labels at a point").
- Text in rect (`00416ae0`): same, but with an explicit rect (x1,y1)-(x2,y2): box size
  x2 - x1 + 1 by y2 - y1 + 1, centred offsets truncated toward zero, the text clipped to
  x1..x2-1, y1..y2-1 ("Box alignment", "Clipping" there).
- Wrapped text (`00425fc0`): word-wrapped to its rect width x2 - x1 + 1, left-aligned, lines
  font height + 1 apart, white ("Word wrap" there).
- Every panel text is drawn once in its colour, **without a shadow** (C: the label repaint
  `00414b90` and the wrapped-text repaint `004262d0` draw the text a single time); only the
  tooltip has a black copy (4.3). The in-game message lines over the world view have none either
  (`00443ee0`).
- *Our build* (`hud-pages.ts` `text`): `w` / `h` given = a rect label with x2 = x + w,
  y2 = y + h; no `w` / `h` = a point label; both aligned and clipped as above. *(Until December
  2026 our build drew a black copy 1 px right and down under every panel text and message line,
  and centred with fractions rounded.)*

### 3.3 Fonts

Loaded at startup (`00486cc0`). Advance per glyph = glyph width + letter spacing (or a fixed
advance). Missing `a`..`z` fall back to `A`..`Z`; `ä ö ü` fall back to `Ä Ö Ü`; `'`
and `` ` `` fall back to `´` (`00488ec0`, `00488f90`). Lookup, drawing and measuring rules in
detail (a measured text includes the last letter spacing; a space is measured one spacing wider
than it is drawn), and which copy of a duplicated code the English / French fonts show:
[os-dvf-tdb.md](../formats/os-dvf-tdb.md).

| file | height (German / English) | letter spacing | space width | use in the panel |
|---|---|---|---|---|
| `dv7pts2.dvf` | 13 / 13 | 0 | 4 | almost all page text, town list, numbers, message list |
| `dv10pt.dvf` | 13 (caps only) / 12 | 1 | width of `E` | page titles, tooltips, section headings |
| `dv10pta.dvf` | 11 / 12 | 1, fixed advance 7 (8 px per char) | width of `E` drawn, 8 measured | money counter |
| `dv18pt.dvf` | 23 / 19 | 1 | width of `E` | big percentages (training, construction, production) |
| `dv14pt.dvf` | 19 / 17 | 1 | width of `E` | not in the panel (menu buttons, labels and values, front-end.md 1.3) |

Text colour is white unless stated. Other colours used: pale yellow (255,255,150) for the
needs page captions, red (255,0,0) for the research "Aktuell" heading and negative values,
green (0,255,0) for a positive balance.

### 3.4 Function bar

Built by `00423940` every time the selection changes and when the page message arrives. Buttons
are 30x30 sprites at y = 300, x = 12, 40, 68, 96, 124, 152 (step 28; consecutive buttons overlap
by 2 px). The first button is always `GEBAEUDEBAUEN` if the player owns at least one town; the others
shift right by one slot if it is absent. Clicking a button sends a "show page N" command
(logical page numbers, section 5.1). When the page data that arrives is empty (page -1), all bar
buttons are shown disabled.

**No "active page" look** (C, `00423940`, `00455d00`). The bar is rebuilt from the selection
only; the builder is never told which page is open, and nothing marks the button of the shown
page: no frame, no pressed frame, no tint. Every bar button is a plain icon button (3.1) with
just the hover look and, where the table says so, the disabled look. *(Our build once drew a thin
light frame around the button of the current page; that was our own addition and is removed.)*

| condition | buttons (left to right) | tooltip | logical page |
|---|---|---|---|
| player owns a town | `GEBAEUDEBAUEN` | T1 "Gebäudebau" | 8 |
| **nothing selected** | `GEBAEUDEINFO` | T41 "Gebäude" | 14 |
| | `BEWOHNER` | T39 "Stadtbewohner" | 6 |
| | `STADTSTATISTIK` | T10 "Finanzen" | 1 |
| | `MOTIVATION` | T27 "Bedürfnisse" | 7 |
| | `ROHSTOFFE` | T61 "Rohstoffe" | 5 |
| **something selected** | `INFO` | T2 "Information" | 0 |
| one own **building** | `BEWOHNER` | T38 "Im Gebäude" | 6 |
| ... embassy (type 42) | `DIPLOMATIE` (disabled until built) | T64 "Diplomatie" | 12 |
| ... laboratory (type 46) | `FORSCHUNG`, `HISTORY` (disabled until built) | T17 "Forschung", T24 "Geschichte" | 2, 3 |
| ... other building with a product (+0x11C != -1) | `PRODUKTION` (disabled until built) | T58 "Produktion" | 13 |
| one own **trader unit** (type 28) | `HANDEL` | T50 "Handelsroute" | 11 |
| one own training building (class 5) | `EINHEITENBAUEN` if school (type 55) else `KAEMPFERBAUEN` (disabled until built) | T0 "Ausbildung" | 4 |
| one own store building (flag 0x1) | town hall (40) only: `STADTSTATISTIK`, `MOTIVATION`; then `ROHSTOFFE` (disabled until built) | T10, T27, T61 | 1, 7, 5 |
| one **market** (type 48), own or foreign | `VERKAUF`, `EINKAUF` | T46 "Verkauf", T49 "Einkauf" | 9, 10 |

Market buttons are disabled until the market is built, and for a foreign market unless the two
races are at peace (relation state 3).

"Built" is the test of display +0x1FD. That byte is the building's **active** flag (set by
activation 0x2E, cleared by deactivation 0x2F, `objects.md` 4.2, 1.1.5), not the
construction-finished flag. So these buttons are really disabled while the building is inactive,
for example a laboratory without its operator. "Own" means record group (+0xA0) equals the
player's race. *Our build* (`hud.ts`) tests the active flag too.

### 3.5 Town list

Widget `00421b10` with rows built by `00422410`.

- Rect (20,200)-(140,270) (C, `004233d8..0042340a`); font `dv7pts2.dvf`; row height =
  int((13 + 1) * 1.2) = 16 px (front-end.md 1.4), so **4 rows** are visible (rows at y = 200, 216,
  232, 248). The list keeps the default **left / top** alignment: a name is drawn at (20, row y),
  clipped to x 20..121 and the row's first 15 lines (row box (20, y)-(122, y + 15), front-end.md
  1.4). *(Our build used 15-px rows until December 2026.)*
- One row per town of the player's race, text = town name. Names come from the town-name
  strings T142.. ("Joyshire", "Wood Creek", ...). The current town is the selected row.
- Row text colour white; hover colour red (255,0,0) (C: the rows are text buttons, 3.1). Rows
  carrying a per-row flag use RGB (80,24,20) for both *(meaning of the flag uncertain)*.
- Status icons at the right end of a row, placed right-to-left starting with their right edge at
  x = 123 (list right - 18), 2 px gap, top at row y + 2 (`00424df0`):

  | icon | shown when | tooltip |
  |---|---|---|
  | `FORSCHBUBBLE` | research flag of the town set *(inferred: nothing is being researched)* | T190 "Es wird nicht geforscht" |
  | `NAHRUNG` | food shortage | T258 "Die Nahrung ist knapp" or T259 "Dein Volk hungert" (severity) |
  | `CRIMINAL` | criminals present | T260 "Es gibt Kriminelle" |
  | `WISH` | unfulfilled wishes | T261 "Nicht alle Wünsche werden erfüllt" |

  The icons are ordinary **buttons** (`004145d0`, C), so they behave like every other panel
  button (3.1): the **hover look** (50:50 mix with (150,150,255)) while the mouse is over them,
  the tooltip at once on enter (4.3), the UI click sound on left button down, the action on left
  button up. Their action (`00424ad0`, C by reading):

  - `FORSCHBUBBLE`: carries the town's laboratory. If that object still exists, the selection is
    replaced by it and page 2 (research) is requested. *(I: then the research page of that
    laboratory opens.)*
  - `NAHRUNG`, `CRIMINAL`, `WISH`: the selection is cleared, the row's town becomes the current
    town (the same command as a left click on the row), and page 7 (needs) is requested.

  *Our build* (`hud.ts drawTownList`): the icons are `imageButton`s with the hover look, tooltip and
  click sound; `FORSCHBUBBLE` selects the town's finished laboratory (type 46) and shows page 2,
  the others clear the selection, set the current town and show page 7.
- Left click on a row: command "set current town" (the build menu and town pages then refer to
  it). Right click: command "jump to town" (centres the camera on the town hall and selects the
  town).
- Scrolling: an up arrow `SIDE_PFEILOBEN` (18x12) at (140,200) appears when the list is
  scrolled down; a down arrow `SIDE_PFEILUNTEN` at (140, bottom of last visible row - 12) =
  (140,247) appears when more rows follow. Each click scrolls one row. The `RING` scrollbar to
  the right (track (172,207)-(203,291)) has range 0..(rows - 4) and scrolls in whole rows.

### 3.6 Money counter and chest

- Text: player's money, format `%d`, font `dv10pta.dvf`, right-aligned and vertically centred in
  (18,280)-(118,296) (C, `0042385b..004238b4`), white. It sits on the red bar of the background,
  left of the chest. With the fixed advance every digit takes 8 px (spacing 1 + 7) and is drawn at
  the left of its cell, and the measured width is 8 per digit, so an n-digit amount starts at
  x = 119 - 8n; y = 280 + (17 - font height) / 2 truncated (German 283, English 282).

Code: per-redraw update `00423740` (Gold: same logic, fields shifted); the layer player of
`docs/rendering/objects.md` section 2 (`004394f0`, `004395a0`); treasury messages
`0045dab0` / `0045db60` / `0045d780` / `0045e4b0` → handler `00457a50`. All (C) unless marked.

**Real value.** Every change of the player's treasury (income, payment, upkeep, start of the
game) clamps it at 0 and sends the panel the new total. The panel keeps two numbers: *real*
(last total received) and *shown* (what the counter displays). Both start at -1 when the panel
is created at the start of a map.

**Counter.** Once per redraw of the world view (`00443ee0` calls `00423740` every frame it
draws; there is no timer, see "rate" below), with d = |real - shown|:

- d = 0: nothing changes (the text is not redrawn). See "chest" for the state change.
- d >= 10000: shown jumps to real - 5000 (counting up) or real + 5000 (counting down), so a
  large change never takes longer than the 5000 tail.
- otherwise shown moves one step towards real: **1000** if d >= 5001, **100** if d >= 1001,
  **50** if d >= 101, **10** if d >= 51, **5** if d >= 11, else **1**. The step never overshoots.
- After each step the text `%d` of the new shown value is rebuilt (right-aligned, rect above).
  Before the first step there is no text at all, so the very first total of a map is counted
  up from -1 (e.g. start money 1000: 99, 149, 199, ... in 32 redraws; "-1" itself is never
  displayed).

Redraws needed for a change of d: 5 → 5; 40 → 16; 200 → 25; 1000 → 41; 4000 → 71;
9999 → 85; any d >= 10000 → 82 (one jump plus the 5000 run). Income and payments count the
same way, only the direction differs.

**Rate (I).** The world view is redrawn as fast as the main loop runs (no frame limiter was
found; the main loop does not sleep), so the counting speed depended on the machine. A rebuild
should step **once per displayed world frame** at its normal frame rate (about 60 per second
with `requestAnimationFrame`; a 1999 machine was nearer 20-30), and must **not** step on extra
panel repaints caused by mouse movement or clicks.

**Chest.** `SCHATZKISTE` frame 0 is the **closed** chest, the last frame is **wide open with
the gold showing**; the frames between open the lid step by step. Frame count per race (data):
Pimmons 6 (wooden chest), Amazons 7 (red chest), Sajiki 7 (shell). The code is the same for all
three; only the frame count and art differ. The chest is driven by a two-state switch that is
evaluated in the same per-redraw call, using the wall clock (`GetTickCount`), not game ticks or
the redraw count:

| state | entered when | animation | duration |
|---|---|---|---|
| initial | panel created | frame 0 (closed), not running | - |
| counting (1) | shown != real and the state is not already "counting" | start at frame 0, **5 frames per second** (200 ms per frame), **once, forward**, then **hold the last (open) frame** | 1.2 s (6 frames) / 1.4 s (7 frames) |
| rest (2) | shown == real, the state is not already "rest", and the counter text exists (i.e. at least one step has happened) | **5 fps, once, reversed**: starts on the last (open) frame and runs back to frame 0, then **holds frame 0** (closed) | 1.2 / 1.4 s |

Consequences that a rebuild must reproduce:

- The animation is (re)started **only on a state change**. While the counter keeps moving the
  chest opens once and then stays open; it never loops.
- The close always starts from the fully open frame, even if the opening had not finished
  (small changes count for only a few redraws): the chest then **snaps open and closes slowly**.
- A new change while the chest is closing switches back to "counting", which restarts at
  frame 0: the chest **snaps shut and opens again**.
- Direction (income or payment) and size of the change do not select different frames; the
  size only decides how long the counter, and so the open hold, lasts.
- Mode bits used: 0x02 (once) while counting, 0x02 + 0x04 (once + reverse) at rest; speed 5
  in both; start frame 0 in both (`docs/rendering/objects.md` section 2 gives the frame formula).

## 4. Panel-wide behaviour

### 4.1 Mouse wheel

- Over the page area rect (W-188, 335)-(W, H): wheel up = click the page's "scroll up" arrow,
  wheel down = click its "scroll down" arrow (only grid pages have them, section 5.3).
- Over the world view: each 30 units of wheel delta (a standard notch is 120 = 4 steps) changes
  the zoom value by one; wheel up zooms in. The zoom slider follows.

### 4.2 Keyboard zoom

Page Up sets maximum zoom-out (value 64), Page Down sets normal zoom (value 16). The characters
`+` and `-` (C, `0043fb80`, character messages 0x2B / 0x2D, re-read November 2026) step the zoom by
one: `+` one step closer (value − 1, not below 16), `-` one step farther (value + 1, not above 64).
They work in network games too and are never part of a cheat word (`fog-of-war.md` 8). The
slider follows.

### 4.2a Edge scrolling (C, mouse tracker `0x4867e0`, read November 2026)

The game runs full screen, so the cursor cannot leave it. On every mouse move the tracker sets the
scroll speed per axis: cursor x < 2 → scroll left, x ≥ screen width − 2 → right (the right edge is
over the side panel), y < 2 → up, y ≥ screen height − 2 → down, at the arrow keys' speed
(`0x4AFC08` / `0x4AFC0C`); otherwise that axis stops. Exception: with the cursor on the **bottom
edge over the side panel** (x right of the panel's left border and x < screen width − 10) both
axes stop, unless the "menu scrolling" option is on (`0x4AF87C`, front-end.md 3.9). Nothing
scrolls while a menu is open (`0x4B393E`).

*Our build:* the same rule, measured against the browser window, but **only while the page is
full screen** (the settings switch or the browser's own full-screen mode, F11). In a window the
screen edge is not the window edge (several monitors, the window in the middle), so edge
scrolling there would run whenever the mouse passes over the border.

A full-screen browser on one of several monitors lets the mouse leave for the next monitor, and
the window then gets no more pointer positions (a finger or pen that is lifted is not pinned). So that pushing past an edge keeps scrolling, as
with the original's confined cursor, the position is **pinned where the pointer's path crossed the
window border** (`src/client/edge-scroll.ts` `exitPoint`, both editions): the position the leave
event reports, when it is on or beyond the border; else the movement from an earlier position at
least 6 px away to the last one, followed to the border; else the nearest border. The rule above
then goes on as if the cursor stood there, the bottom edge over the side panel included. It stops
when the pointer comes back (its real position counts again), when the window loses focus (a
click on the other monitor) or is hidden, and when full screen ends. *(Until December 2026
leaving the window stopped edge scrolling.)*

### 4.3 Tooltips

`004149f0` (attach), `004143f0` (draw).

- Font `dv10pt.dvf`, white text over a black copy drawn 2 px right and 2 px down (C, `0041443b`,
  `00414545`: the copy at (x + 2, y + 2), then the text at (x, y)). No box or background.
- A tooltip is one line of items (text, optionally preceded by a small icon); width = sum of the
  measured text widths (trailing letter spacing included) + 5 for the first item and + 15 for
  every further one, plus icon widths + 5; height = the tallest measured text (the font height).
  (When drawn, every item after the first starts only 15 px after the previous one, plus 5 after
  an icon, not after the previous text, C `0041457a`: several items would overlap. Whether any
  tooltip has more than one item was not checked; ours all have one.)
- Position: its **bottom-right corner touches the bottom-right corner of the world view**, i.e.
  top-left = (W - 192 - width, H - height). It is therefore always left of the panel's bottom-left
  corner, never next to the cursor. The text's last row is the screen's last row, so the bottom
  two rows of the black copy fall off the screen. *(Our build drew the tooltip 6 px higher with
  the copy only 2 px down until December 2026.)*
- Only one tooltip is active at a time (the last widget entered). It appears on mouse enter with
  no delay and disappears on mouse leave. Every widget kind with a tooltip shows it, including
  disabled buttons and pictures (3.1).

## 5. Page area (the dark lower part)

- Origin (4,335) in panel coords; nominal size 192 x (H - 335) = 192x433 at 1024x768. Every page
  widget position below is relative to this origin.
- Common page header: the page's icon sprite at (2,0), title label at (35,10) in `dv10pt.dvf`
  white, and a `LEISTE` separator (192x8) at (-3,30). Further `LEISTE` separators at the y given
  per page always use x = -3.
- Most pages end with a refresh that re-sends a synthetic mouse move so hover states update.

### 5.1 Logical pages and how one is chosen

The panel content is produced on the simulation side as a "page data" message and then shown by
the UI (`0044fc20` builds it, `00455d00` displays it). Which logical page is built is decided
from three pieces of player state (player object, C: base `0045cdf0` constructor, `0045d780`
game start, `0045d5d0` set, `0045d640` get; Gold `00462e10`, `00463670`, `004636e0`, identical
except the one Gold rule marked below):

| state | player +offset | initial value | meaning |
|---|---|---|---|
| **town page** | +0x24 | 8 (build menu) | the page while nothing is selected |
| **selection page** | +0x20 | **2** | the page last requested while something was selected |
| **type page** | +0x28 + 4 × type | per-type default (below) | one entry per object type number (record +0xA8), shared by all races' objects of that type |

**Type page defaults** (set once at game start, `0045d780`; Gold `004639c0`). All entries start
at 0. Then, for every type number 37 and up for which the player's own race has a record:
production page 13 if the record has a product (+0x11C ≠ -1), else training page 4 if its class
(+0xC0) is 5, else (Gold only) selling page 9 if its flags (+0xB8) have 0x20, else 0. After that
the laboratory (46) is set to 2 (research) and, in the base game, the market (48) to 9 (selling;
the Gold build gets the same value from the 0x20 flag of the market and the harbour). With the
shipped data that gives:

| type | default type page |
|---|---|
| barracks 39, artillery factory 43, school 55, alchemist hut 56; Gold shipyard 63 | 4 training |
| confectionery 44, mine 50, weapon factory 61 | 13 production |
| laboratory 46 | 2 research |
| market 48; Gold harbour 62 | 9 selling |
| everything else (all units, ships included; all other buildings; nature) | 0 info |

**Which page is shown** (the getter, `0045d640`):

| selection | page |
|---|---|
| nothing | the town page |
| two or more objects | 8 if the selection page is 8, else 0 |
| one building (record +0xA4 = 1) | the selection page if it is 0, 6 or 8; otherwise **the type page of the building's type** |
| one object of any other kind (unit, nature) | the selection page if it is 0 or 8; Gold only: 6 if the selection page is 6 and the unit is a transport ship (type 67); otherwise **the type page of its type** (so with selection page 6 an ordinary unit shows its type page) |

So the selection page acts as a switch: while it is 0 (INFO was the last button pressed with
something selected), every selection opens the info page; while it is 6 every building opens
its inhabitants page; while it is 8 the build menu stays; while it is anything else, each
selected object opens **the page of its own type**: the default above, or the page last chosen
for that type. A unit, a house or a foreign object therefore falls back to the info page, a school
reopens training, a mine production. The initial selection page 2 puts a new game in that
per-type mode, so the very first click on a school opens its training page.

**Requesting a page** ("show page N" from a function bar button, the research icon of the town
list or the needs icons; command handler `00451ac0` → setter `0045d5d0`):

| selection | effect |
|---|---|
| nothing | town page := N |
| one object | selection page := N; when N is not 0, 6 or 8 the type page of the object's type := N (any kind, also units) |
| two or more | selection page := N |

Type pages are never cleared or reset during a game; pressing INFO only sets the selection page
to 0, the type page keeps its value and comes back as soon as another type-page button is used.

**Selecting** (selection command handler `00450700`): after the new selection is stored, if it is
not empty and the page the getter now gives is 8 (the selection page is 8), the selection page is
set to 0 through the setter (type pages untouched). So selecting anything while the build menu
was open with a selection shows the info page. Deselecting (empty selection) changes nothing:
the town page shows, and the selection page waits for the next selection. The page is rebuilt
right after every selection command.

**Refresh timing (quirk, C).** After a page request the page is rebuilt at once only when the
setter reports a change: the town page changed, or (one object) a type page changed, or (two or
more objects) always. For one selected object and N = 0, 6 or 8, or a type page that already had
the value N, the setter reports no change and the new page appears with the player's next
periodic refresh (every 10 ticks, `0046ed90`). *(Our build switches at once; not reproduced.)*

**Validation** when the page data is built (`0044fc20`), in this order:

| situation | page shown |
|---|---|
| page 8 (any selection) | build menu if the player has a current town whose town hall is finished, else empty (-1) |
| nothing selected | the town page (1, 5, 6, 7, 14) for the current town; empty (-1) if there is no current town, empty (-2) for any other number |
| several objects selected | page 0 (group info) |
| one object selected, page 9/10 | only for an active (state 2, C at `0x44ffa4`) market (Gold: market or harbour) of the own race or a race at peace, else page 0 |
| one object selected, other page | the page applies only to own objects (record race +0xA0 = the player's race), and for a building only to page 6 or an **active** building (state +0xB0 = 2, C at `0x44ff8a`; Gold the same): a construction site (state 1) or a finished building waiting for its operator (state 0) shows page 0. So a laboratory without its scholar shows its info page, never the research page, and the same holds for every other building page (training, production; the market pages above test state 2 as well) of a building that is not active; else page 0 |

*Our build* (`hud-pages.ts` `PanelPages`, used by `hud.ts`): the three pieces of state above,
reset with each new world; type page defaults are computed from the local player's race records;
the selection rule runs when the player changes the selection (`main.ts`), not when an object
leaves the selection by dying or boarding. Page requests take effect at once (the refresh
quirk above is not reproduced). Extra guards in `pageFor` (page 11 only for a trader, page 6 of
a unit only for a transport ship, page 12 only for an embassy) never change the result of the
rules above. The building test is "active" (our `Entity.active`, state 2) since December 2026;
before, any finished building passed, so an unstaffed laboratory showed the research page.

Logical page -> display class (the class decides the layout):

| logical | meaning | display class |
|---|---|---|
| 0 | info: unit / building / construction site / nature / group | 0 / 1 / 15 / 17 / 2 |
| 1 | finances (town) | 3 |
| 2 | research (laboratory) | 4 |
| 3 | research history | 5 |
| 4 | training | 7 |
| 5 | raw material stock | 10 |
| 6 | inhabitants (town or building) | 9 |
| 7 | needs / motivation | 8 |
| 8 | build menu | 6 |
| 9 | market: selling | 11 |
| 10 | market: buying | 12 |
| 11 | trade route | 13 |
| 12 | diplomacy | 14 |
| 13 | production | 16 |
| 14 | buildings list (town) | 18 |
| -1 / -2 | nothing to show | page area left empty |

### 5.2 Info pages (logical page 0)

#### Class 0: unit (`00417fe0`, data `00455d50`)

| element | position (page) | details |
|---|---|---|
| header | | `INFO`, T2 "Information" |
| portrait | (73,50) | 45x45 `dv.gd` icon of object (race + 3, type), e.g. `BIPI\MI\BAUMEISTER\MS0` |
| type name | rect (0,93)-(192,120), centred | record name (+0x14C), `dv7pts2` |
| home town name | rect (0,108)-(192,135), centred | only if the unit has a home town |
| hit points | rect (118,50)-(183,95), left, bottom | `cur/max` (max = record +0xAC). Colour: green (0,220,0) if cur > 90% of max, red (255,0,0) if cur <= 30%, else yellow (220,220,0) |
| experience | (118,75) | level 1 `ERFAHRUNG3`, 2 `ERFAHRUNG2`, 3 `ERFAHRUNG1`; none at 0 |

Own units except criminals (type 12) also get the elements below. A selected criminal (own
or foreign) and every foreign unit show only the block above: portrait, name, home town, HP
and experience, with no buttons and **no status text** (C, `00455d50`; `combat.md` 12.6).

The extra elements:

| element | position | action / tooltip |
|---|---|---|
| separator | (-3,130) | |
| `MOVEHOME` | (10,135) | command 0x20 "go home": a walk to the first free cell around the town hall of the player's current town; it enters no building (`units-and-jobs.md` 3.2); T3 "Nach Hause". Disabled when the player has no town, or while the unit is inside a building |
| auto-scout | (40,135), 30 x 30 | **Enhanced Edition only** (`game/enhanced-edition.md` R8), own scouts (type 24): the nation's scout portrait at button size; command `unit` `explore`, tooltip "Automatisch erkunden"; while the scout explores, a 2-px frame in the nation's colour, tooltip "Erkunden beenden", a click sends `stopExplore`. Disabled while the scout is inside a building. Not in the original |
| `PATROL` | (40,135) | soldiers only (types 29..36): enters patrol-target mode (Ctrl adds waypoints); T5 "Patrouillieren (+STRG f. Wegpunkte)". Same disabling as above |
| `GRUENDEN` | (40,135) | founders only (type 10): enters town-hall placement mode (see "Town-hall placement" in 5.3); T6 "Stadt gründen". Disabled with T172 "Maximale Städteanzahl erreicht!" when the nation has exactly 10 towns; disabled with T6 while the founder is inside a building. Enabled for a founder whose player has no town yet (`00455d50`) |
| separator | (-3,163) | |
| status text | wrapped in (10,172)-(185,202) | "Ist in Gebäude: %s" (T280) when inside a building, else the current job description (T262..T281, T305, T310, e.g. "Trägt %s zu %s"; a news seller on his round T270 "Verkündet Neuigkeiten", `units-and-jobs.md` 8.6), else T278 "Ohne Aufgabe". Table: `docs/rendering/unit-motion.md` 6 |
| `WEGWERFEN` | (40,135), or (70,135) for founders | only when carrying goods: command "drop goods"; T140 "Rohstoff wegwerfen" |
| "Trägt" | rect (35,200)-(120,230), left, centre | T7, only when carrying |
| carried good icon | (100,200) | 30x30 `RS\MI\<GOOD>\MS0` (interface.OD group 6), tooltip = good name |
| carried amount | rect (130,200)-(160,230), left, bottom | `%d` |

#### Class 1: finished building (`004187e0`, data `00455e90`)

| element | position | details |
|---|---|---|
| header, portrait | portrait at (68,50) | `INFO`, T2; 45x45 icon of (race + 3, type) |
| name, town, HP | as for units | same rects and HP colouring |
| upkeep | T133 "Laufende Kosten" in (5,172)-(150,185); `KOSTEN` icon at (5,197); value `%d` (record +0xD4) in (45,190)-(150,235) | own buildings with upkeep only; icon disabled-tinted while the building is inactive |
| separator | (-3,130) | |
| `ABREISSEN` | (10,135) | command "demolish"; T8 "Abreißen" |
| `REPAIR` | (40,135) | command "repair"; T4 "Restaurieren"; disabled at full HP or when no repair is possible |
| operator | caption in (130,172)-(180,185) centred: T9 "Benötigt" (missing) or T174 "Anwesend" (present); operator portrait at (130,190), tooltip = operator unit name. "Present" (`00455e90`, message byte +0x15): 1 while the building has a **stored operator** (+0xA8), inside or away on the building's own duty (`units-and-jobs.md` 8.5: an officer hunting, a farmer planting, a diplomat on an errand, a news seller on his round), and also a news seller **killed** on his round, who stays the stand's stored operator (8.6 "Death"); without one, the number of residents (+0xB4, houses) or of occupants (+0x5C), so any occupant counts (C) | buildings with an operator (+0xD8 != -1) |
| `DEAKTIVIEREN` | (70,135) | stop operation (sends the operator out); T311 "Betrieb einstellen", for the embassy T312 "Diplomatische Beziehungen abbrechen". Disabled if no operator is present, and always for the town hall |
| `RENAME` | (100,135) | town hall only: opens the rename dialog (below); tooltip T180 "Wähle einen neuen Stadtnamen!" |
| occupancy | T129 "Belegt" in (130,172)-(180,185); portrait of a porter (houses 37/38) or archer (outposts 52/53) at (130,190); `occupied/capacity` in (115,190)-(130,235) | houses and outposts (capacity = +0xB4 or +0xDC) |
| separator | (-3,163) | |

Advisor line 12 "Dem Gebäude fehlt ein Betreiber!": when this page is opened (or switched to
another building) for an own building with upkeep that is not active (display +0x1FD = 0), the
client says line 12 directly, unqueued, once per page opening (section 1.1.5).

**Rename dialog** (C, `00417050` showCityNameDialog; confirm `00416e00`, Enter `00416fd0`). The
`RENAME` button opens a modal 800 x 600 dialog over the screen:

| element | box-relative | absolute | details |
|---|---|---|---|
| `MESSAGEBOX` | box at (200,190) | (200,190) | as the OK box (`front-end.md` 1.7) |
| text T180 "Wähle einen neuen Stadtnamen!" | (0,0)-(400,160) | (200,190)-(600,350) | font `dv10pt` (the OK box's button font, not the message font), brown, centred |
| `INPUT1` plate | (34,100) | (234,290) | |
| edit field | plate (33,21)-(299,40) | (267,311)-(533,330) | `dv7pts2`, brown, centred, **max 12 characters**, pre-filled with the name of the player's **current town** |
| `#181 "OK"` | (0,170)-(400,200) | (200,360)-(600,390) | `dv10pt`, brown / red; the whole width of the box |

There is no cancel button. OK and Enter do the same: an empty field is replaced by the current
town's name, the dialog closes and command 0x4B (`units-and-jobs.md` 11.2 "Renaming a town")
is sent with the text; it renames the **current town** (the town list's selected row), not
necessarily the town whose hall is shown.

#### Class 15: construction site (`0041ffb0`)

| element | position | details |
|---|---|---|
| header | | `INFO`, T2 |
| portrait | (48,50) | building icon |
| progress | rect (100,50)-(150,95), centred, `dv18pt` | `%d%%` |
| title | (0,93)-(192,120) centred | T56 "%s in Bau", or T248 "Bau ist pausiert" when paused |
| HP | (0,108)-(192,135) centred, `dv10pt` | `cur/max`, coloured as above |
| separator | (-3,130) | |
| `ABREISSEN` | (10,135) | demolish; T8 |
| `BAUSTOP` / `BAUWEITER` | (40,135) | pause / resume construction (one toggling command, `units-and-jobs.md` 6.8); `BAUSTOP` with T191 "Bauarbeiten pausieren" while running, `BAUWEITER` with T192 "Bauarbeiten fortsetzen" while paused |
| separator | (-3,164) | |
| T57 "Baumaterialien" | (0,175)-(192,190) centred, `dv10pt` | |
| materials | entry i = 0, 1, 2 | see below |

The buttons, the second separator, T57 and the materials are drawn only for a site of the
player's own race; others show the upper block only.

**Materials** ("Baumaterialien", C, message `00456af0`, page loop at `004202e6`): one entry per
good still listed in the construction order (`units-and-jobs.md` 6.2, 6.9), in list order (good
index order: wood before stone before ...), at most three:

| part | position (entry i) | details |
|---|---|---|
| good icon | (2 + 60i, 195) | `interface.OD` group 6 picture of the good (30x30); tooltip = the good's name |
| numbers | rect (32 + 60i, 195)-(62 + 60i, 225), left, bottom, default font (same as the title), white | `%d/%d` = **local stock at the site / units still to consume** |

The first number counts the goods lying at the site (delivered, not yet used); goods on the way
are not counted. The second is what the builder still has to use; it falls by one at each consume
(`units-and-jobs.md` 6.3) and the entry disappears when it reaches 0. A site with all goods used
shows no entry. Before any delivery a school shows `0/2` (wood) `0/4` (stone); with everything
delivered `2/2` `4/4`; then `1/1` `4/4`, `4/4`, `3/3`, ... and finally nothing.

#### Class 17: nature object (`00420900`)

Header `INFO` + T2, `LEISTE` separator at (-3,30), then:

| element | position | details |
|---|---|---|
| picture | top-left at (73,50) | sprite chosen by the rule below, drawn 1:1 (never scaled or centred) |
| name | (0,93)-(192,120), centred | the type's name from the object database (record +0x14C, e.g. "Busch", "Palme") |
| yield line | only if the type's amount (+0x120) is not 0 | see below |

**Picture rule** (GOG `00420900`, Gold `00423fd0`). Let t = the object's type (+0xA8) and c its
behaviour class (+0xC0). The sprite *name* is taken from one of two object-description tables,
each holding, per object, the name of the main layer of its slot 0 (the `MS0` sprite):
the race's `interface.OD` (panel icons) or the world `dv.OD` (Gold: `dv.OD` with `Addon.od`
loaded on top into the same table).

1. t = 9..12 (the four trees): `interface.OD` group 6 type **9** (`RS\MI\BAUM\MS0`).
2. Gold only: t = 46..49 (the four palms): `interface.OD` group 6 type **46** (`RS\MI\PALME1\MS0`).
3. Otherwise, c = 7 (animal), or in Gold c = 15 (fish): `interface.OD` group 6 type t.
4. Otherwise: `dv.OD` group 6 type t, i.e. the object's **own world sprite** `MS0`.
5. Finally, whatever was chosen, c = 13 (stone) replaces it with the fixed name
   `RS\VE\STEIN1\MS0` (the world sprite of stone type 29, used for all four stone types).

The name is then resolved like every panel picture: the race's `interface.gd` first, then `dv.gd`,
then (Gold) `Addon.gd`, then the shared menu library. `RS\MI\..` names are 45x45 icons from
`interface.gd`; `RS\VE\..` names are not in `interface.gd`, so the world sprite comes from
`dv.gd`/`Addon.gd` at its full size and overhangs the name band for the larger ones. If the table
has no entry for the type (no name), no picture is drawn. The race's `interface.OD` group 6 holds
only goods 0..8, 9 (`BAUM`), 33..37 (`TIER1..5`), Gold also 39, 40 (`TIER6`, `TIER7`) and
46 (`PALME1`); the three races' tables are identical.

| types | name | class | picture | from | size |
|---|---|---|---|---|---|
| 9..12 | Baum | 8 | `RS\MI\BAUM\MS0` | interface.gd | 45x45 |
| 13..16 | Busch | 9 | `RS\VE\BUSCH1..4\MS0` (own sprite, 13→1 ... 16→4) | dv.gd | 52x40, 40x40, 42x44, 50x42 |
| 17..20 | Kakao | 10 | `RS\VE\KAKO1..4\MS0` | dv.gd | 41x40, 37x40, 42x40, 41x37 |
| 21..24 | Pilze | 11 | `RS\VE\PILZ1..4\MS0` | dv.gd | 49x48, 51x37, 41x44, 46x42 |
| 25..28 | Maden | 12 | `RS\VE\FLEISCH1..4\MS0` | dv.gd | 64x44, 46x44, 47x35, 49x44 |
| 29..32 | Stein | 13 | `RS\VE\STEIN1\MS0` (all four) | dv.gd | 68x51 |
| 33..37 | Fasterator, Necktor, Echse, Sumpfling, Hase | 7 | `RS\MI\TIER1..5\MS0` | interface.gd | 45x45 |
| 38 | Schutt (rubble) | 0 | `RS\VE\BAUSCHUTT\MS0` | dv.gd | 52x39 |
| 39, 40 (Gold) | Gecko, Krabbe | 7 | `RS\MI\TIER6\MS0`, `RS\MI\TIER7\MS0` | interface.gd | 45x45 |
| 41..45 (Gold) | Fisch | 15 | none (`interface.OD` has no fish entry; fish cannot be clicked anyway, `docs/rendering/objects.md`) | | |
| 46..49 (Gold) | Palme | 8 | `RS\MI\PALME1\MS0` (all four) | interface.gd | 45x45 |
| 50 (Gold) | Aloe | -1 | `RS\VE\ALOE\MS0` (own sprite) | Addon.gd | 47x42 |
| 51 (Gold) | Venus | -1 | `RS\VE\VENUS\MS0` (own sprite) | Addon.gd | 77x50 |

Goods 0..8 never reach this page as nature objects; by rule 4 they would have no picture.

**Yield line** (only when the type's amount +0x120 is not 0, so not for Aloe/Venus):

- If the yield good (+0x11C) is 0 (raw material: the crops), a caption in (50,130)-(120,160)
  from T210 + class: T220 "Kakao", T221 "Pilze", T222 "Maden".
- Otherwise the good's icon (`interface.OD` group 6 type = good, 45x45, e.g. `RS\MI\HOLZ\MS0`
  for trees and palms, `NAHRUNG` for bushes, animals and fish, `STEIN` for stones and rubble) at
  (65,130), tooltip = the good's name.
- Then `remaining/initial` (`%d/%d`) in (95,130)-(180,160), `dv10pt`. Both start at the type's
  amount (+0x120) when the object is created.

#### Class 2: group (several units)

Header `INFO` + T2. Up to 12 units in a grid of 3 columns: x = 0, 60, 120; y = 50 + 45 * row.
Each: portrait button (click selects that unit alone, tooltip = unit name), HP `%d` in
(x+35, y)-(x+65, y+45) centred at the bottom with the HP colouring, experience icon at
(x+43, y+25).

**Enhanced Edition: the scrolled group page (our addition, `docs/game/enhanced-edition.md` R4).**
A selection may hold up to 100 own units. The page shows every selected unit; the visible rows are
(page height - 50) / 45 rounded down (8 on a 768-pixel panel). While all rows fit, the page is the
one above. With more rows:

| element | position (page) | details |
|---|---|---|
| portraits | x = 0, 54, 108; y = 50 + 45 * visible row | the rows from the scroll position on; HP as above, at x + 35 of each column |
| track | (167, 50), 21 wide, 45 x visible rows high | `SLIDERFORSCHUNG` (a vertical iron rod, 21 x 168, in every race's `interface.gd`; the original does not use it): its top and bottom 24 rows as they are, the rod between stretched |
| handle | x = 167, y = 50 + (track height - 21) x scroll / last scroll | `RING` (21 x 21), hover look as the zoom slider's (3.1) |

Scrolling is by whole rows: pressing on the track moves the handle's centre to the pointer and
dragging follows it; the mouse wheel over the page area steps one row (4.1). A new selection
starts at the top; units leaving the selection clamp the position. Classic keeps the 12-portrait
page. *Our build* (`hud-pages.ts` `groupPage`, `groupScrollbar`; `Hud.groupScroll`) draws only the
visible portraits (*our build* draws no experience icons on this page, in either edition).

### 5.3 Grid pages (build menu, training, inhabitants, buildings list)

Base class `00425090`, layout `00425310`, parameters (x0, y0, columns, row height):

- Visible rows = (page height - y0) / row height; visible items = rows * columns.
- Item i of the visible window goes to x = x0 + (i mod columns) * (172 / columns),
  y = y0 + (i div columns) * row height.
- Scrolling is by whole rows. Scroll arrows at the bottom of the page area:
  - "up" = `PFEILRECHTS` (64x13) at (101, page bottom - 14), shown when scrolled down;
  - "down" = `PFEILLINKS` (64x13) at (20, page bottom - 13), shown when more rows follow.
  (The sprite names say right/left; the shapes point up/down.) The mouse wheel triggers them.

#### Class 6: build menu (logical 8; `00417b60`, items `00417d60`)

- Header `GEBAEUDEBAUEN`, T1 "Gebäudebau".
- Town stock strip: wood, stone and iron icons (15x15 `BUBBLE\MI\HOLZ|STEIN|EISEN\MS0`) at
  (25,35), (75,35), (125,35), tooltips = good names, amounts in (40,35)-(65,50),
  (90,35)-(115,50) and the equivalent third slot.
- Grid (10, 55, 2 columns, 50): one item per building type the race can build, in list order
  (record +0x124). 7 rows = 14 items visible at 1024x768.
- Item at (x, y): building button 45x45 (portrait of the type). Click enters **building
  placement mode** for that type. State from the build check (see `docs/formats/odb.md`):

  | state | look | tooltip |
  |---|---|---|
  | 1 OK | normal | building name; the mine uses T315 "Mine (Nur auf Bergen - auch außerhalb der Stadt)" |
  | 2 invention missing | disabled (half brightness, no hover look, not clickable), no cost shown | T131 "Noch nicht erforscht!" |
  | 3 not enough goods | "off" (half brightness, red cast); clickable, so it gets the hover look | building name |
  | 4 unique and present | disabled | T132 "Nur einmal pro Stadt!" |

  Hover (3.1): an enabled or "off" item shows the hover look and its tooltip; a disabled item
  shows only its tooltip.

- Costs (goods 0..4 with a non-zero cost): 15x15 bubble icon at (x+50, y + 15*k), tooltip = good
  name, amount label at (x+70, y + 15*k); the icon gets the "off" tint if the town stock is
  below that cost. The cost icons are pictures (3.1): tooltip, but no hover look.

**Town-hall placement** (from a founder's `GRUENDEN`, not from this menu). Rules are in
`docs/game/units-and-jobs.md` 11.1:

- The placement mode is the same as for buildings (`00441c40`), with the race's town-hall
  record (type 40) and the preview mask 0x107E | 0x80.
- On a click, the footprint grown by one cell must be visible and free of units, buildings,
  nature and special objects, and the slope ring must be flat enough.
- None of the four test points around the footprint may lie in **any** town's territory
  (flag 0x1000, `00447cd0`). Unlike other buildings, there is no "inside the current town"
  test (0x800).
- A valid click sends the "found town" command (19) with the cursor cell and leaves the mode.
  An invalid click sends nothing *(I: the mode stays active)*.
- While the founder walks to the new site, his status text is T266 "Errichtet Stadt".
- On arrival the advisor says mentor#19 "Dein Volk freut sich über eine neue Stadt!". When he
  enters, it says mentor#10.
- The new town is the player's current town from the moment the command is executed.

#### Class 7: training (logical 4; `004176c0`, items `00417460`)

- Header: `EINHEITENBAUEN` (school) or `KAEMPFERBAUEN`, title T0 "Ausbildung".
- Queue of 5 slots, each a `RAHMEN` frame (45x45), always all five drawn: slot 0 at (2,45);
  slots 1..4 at (2,90), (47,90), (92,90), (137,90). A queued order shows the unit's portrait as a
  command button on its frame (tooltip = unit name). Left click sends command 0x29 (cancel
  training) with the unit type and the slot index, whatever the slot's look.
- **Page data** (`00456130`, the simulation's page message for this page; identical in Gold
  `0041ac60`, only the offsets differ): the queued unit types in order (0xFF = empty), the
  **number of units inside the building** (occupant count +0x5C, every occupant: the pupils,
  of any unit type, `units-and-jobs.md` 9.1), the **progress percent** of the running order (training job vtable[6] `00476130`: 0 while
  no order has started, otherwise progress × 100 / target, at least 1), and the building's stock of
  every good (local, or the town's for a store).
- **Slot look = is a pupil inside for this slot** (C). Slot i (0..4) is drawn **normally** when
  i < units inside. Otherwise it gets **only the 0x20 look bit**, the dim look of 3.1 (the
  portrait at **half brightness**, colours kept, on its normal frame; the frame itself is a
  separate picture and is not dimmed), but **not** bit 0x08, so it **stays clickable** and shows
  the hover look while the mouse is over it. Each queued order files a porter request (units-and-jobs.md 9)
  unless a pupil already inside covers it (a builder ordered into the school, 9.1: the slot is
  normal at once and no porter comes). Its slot
  therefore stays dark while no porter has come for it, also while the porter is still walking
  there (he is not inside yet). It turns normal at the "entered" step (4.10 step 6), the moment
  the porter vanishes into the door. The slots are compared by position only, not matched to
  persons: with 2 pupils inside, slots 0 and 1 are normal and slots 2..4 dark. A porter sent out
  again (4.11) darkens the last normal slot.
- **Status text for slot 0**, top-left at (50,45), white, by state:

  | state | look of slot 0 | text and extras |
  |---|---|---|
  | queue empty | empty frame | T139 "Niemand in Ausbildung..." |
  | order queued, **nobody inside** (no porter yet, porter walking, or the pupil was sent out, even after the training had started) | dark | T138 "Warte auf Schüler..." |
  | someone inside, order **not started** (progress 0), the unit needs goods | normal | T252 "Warte auf Material...". Below it, on y = 60 from x = 50, **one bubble icon per unit of every required good** (record +0xF0.., in goods order), 12 px apart, tooltip = good name. The icons of units the building's stock does not cover (icon index ≥ stock of that good) get the dark look; the covered ones are normal. This also shows for up to 30 ticks when all goods are present, until the training job's next run starts the order |
  | someone inside, progress > 0, or not started and the unit needs no goods | normal | T137 "In Ausbildung:" at (50,45), the unit name at (50,65), and `%d%%` (the progress percent; 0 % for a unit without goods that has not started yet) in the large font centred in (130,45)-(192,90) |

  The percent only moves in steps: the training job adds 5 to the progress every 30 ticks, so a
  50-HP unit shows 10 %, 20 %, ... (and 1 % when 5 × 100 / target < 2, for example a 500-HP
  unit's first step).
- No progress bar exists. Slots 1..4 never show a status, only their look.

*Our build* (`src/client/hud-pages.ts trainingPage`, `trainingView`; fixed October 2026,
`test/training-page.test.ts`): as above. The slot look, status texts, material icons (one per unit,
12 px apart from (50, 60), dark when not in stock) and the percent (at least 1 once started, no cap)
come from the pure function `trainingView`; "units inside" is the occupant count. The dark look is
the `dark` button flag (`hud.ts`, `lookOf` in `src/client/ui-tint.ts`): the dim look of 3.1 (half
brightness), hover first, still clickable. The material icons are pictures (no hover look).
- Separator at (-3,145). Grid (10, 155, 2 columns, 50): trainable units. Item: portrait button
  (click = command "train unit of this type"); states 2 disabled + T131, 3/6 "off" tint (cannot
  afford), 5 disabled + T202 "Max. Städteanzahl erreicht!" (founder). Tooltip = unit name.
  Cost column at x+40: `GOLD` icon with tooltip T141 "Kosten" and the price (record +0xD4) as a
  label to its right, then one bubble icon + amount per required good, 15 px apart, "off"
  tinted when the town lacks it.

#### Class 9: inhabitants (logical 6; `0041c080`, items `0041be90`)

- Header `BEWOHNER`; title T39 "Stadtbewohner" (town) or T38 "Im Gebäude" (building).
- Town mode: T40 "Bewohner:" at (8,40) with the count at (65,40); T307 "Freie
  Träger:" at (95,40) with the count at (155,40). Both counts are `%5d` point labels with align
  "right" (C, `0041c080`), so they start at x 66 and 156 and the padding spaces (4 px each) line
  the digits up (3.2).
- Grid (10, y0, 3 columns, 50); items: unit-type portrait button with the count `%d` at
  (x+40, y+35). One item per unit type whose count is not 0 (`0041be70`), in the order of the
  race's unit list slots (record +0x124).
  - Town mode: tooltip T250 "Gehe zu %s"; left click = centre camera on the next unit of that
    type and select it, right click = cycle the other way without selecting *(direction
    uncertain)*. Both are command 0x43 (unit type, flag 1 = left / 0 = right; `00452160`).
  - Building mode (C, `0041be90`, page data `00457900`, command `004520e0`):
    - **Counts**: every unit in the building's **occupant list** (building +0x58), counted by
      its type. Who is in that list (and who is "inside" without being in it, such as a
      delivering porter) is in `docs/game/units-and-jobs.md` 4.11. A unit of another race is
      counted under the same unit type of the viewer's race.
    - **Tooltip**: T249 "%s aus Gebäude schicken" with the unit name; for unit type 13
      (diplomat) T312 "Diplomatische Beziehungen abbrechen" instead. The test is on the type
      only, not on the building, but a diplomat is only ever listed in an embassy in practice.
      Items are never disabled.
    - **Left click** (on left-up, generic rule 3.1) sends **command 0x3A "send out"** with one
      parameter, the unit type (32-bit). The building is not in the command: it is the first
      object of the sending player's selection when the command is executed. The command
      ejects the **first** occupant of that type in occupant-list order, which is the order
      of entering (the one that has been inside longest). One click = one unit. Refused, with
      no feedback: type 12 (criminal) in any building, and type 10 (founder) in a town hall.
      Full rule and what the unit does afterwards: `units-and-jobs.md` 4.11.
    - **Right click, double click**: nothing (no second or third command is set on the item).
    - **Training buildings**: the items are the pupils by unit type: porters called by orders and
      any other unit ordered in (a builder waiting to be re-trained shows as a builder item with
      its count). Sending one out is the only way to get an untrained pupil back
      (`units-and-jobs.md` 9.1); the training page's slot looks follow the count at once.
    - **Outposts**: the items are the garrison by unit type (at most the four class-2 types,
      `docs/game/combat.md` 9.1). Sending one out is the player's only way to take a garrison
      unit off a tower: garrison units cannot be clicked (`docs/rendering/objects.md` 13.3).
      The unit stays drawn on the tower until it appears at the door. The info page's
      "Belegt" count can exceed the capacity when several units were queued at the door
      (`combat.md` 9.1). *Quirk (C by reading):* when a garrison unit enters a selected
      outpost, the outpost is deselected (objects.md 13.1), so its panel page closes.
    - **Sound**: only the generic UI click `sfx_042` on left button down (3.1). The command
      itself plays nothing; the door opens 10 ticks later and the unit appears 20..35 ticks
      later (`units-and-jobs.md` 4.10).
    - The page is refreshed for the sender as soon as the command has run: the unit leaves the
      occupant list at once (before it is put on the map), so the count drops by 1 and the
      item disappears at 0.
    - Sending out a unit of the building's **operator type** (same race) deactivates the
      building when it is put outside, as `DEAKTIVIEREN` does. For an embassy this is the
      T312 effect (relations reset when it was the player's last active embassy,
      `docs/game/ai-diplomacy-trade.md` 3.3).
    - *Our build* (`src/client/hud-pages.ts` `inhabitantsPage`): items from the engine's
      occupant list (`logistics.occupants`), one per unit type in race slot order, portrait of
      the viewer's race; left click sends `{ type: 'sendOut', player, building, unit }` (the
      building is carried in the command, `units-and-jobs.md` 4.11 "Our build"); the UI click
      `Sfx_042` plays on left button down for every panel button.

#### Class 18: buildings list (logical 14; `0041c390`, items `0041c260`)

- Header `GEBAEUDEINFO`, title T41 "Gebäude". T42 "Gebäude:" at (8,40), count at (55,40);
  T43 "Baustellen:" at (100,40), count at (155,40). Both counts are `%5d` point labels with align
  "right" (C, `0041c390`): they start at x 56 and 156 (3.2).
- Grid (10, 55, 3 columns, 50): one item per building type present in the town: portrait button
  (tooltip = type name) and count `%d` at (x+45, y+35). Left click: centre camera on the next
  building of that type and select it; right click: centre without selecting.

### 5.4 Town pages

#### Class 3: finances (logical 1; `00419a90`, ctor `00419440`)

Header `STADTSTATISTIK`, T10 "Finanzen". Rows in `dv7pts2`, captions at x = 5, values `%5d` at
x = 150 and the bracketed amounts at x = 110, all point labels with align "right" (C,
`00419d8b` and the like; 3.2): they **start** at x 151 and 111, and the format's padding (4 px
per space in `dv7pts2`) lines the digits up roughly; nothing ends at x 150. *(Until December
2026 our build drew the values right-aligned ending at x 150 and the bracketed amounts ending at
x 110.)*

| y | caption | value |
|---|---|---|
| 50 | T12 "Einnahmen:" | income |
| 65 | T13 "- Motivationsgelder:" | motivation spending M; if it is **not being spent** (below), `(%5d)` of M at x 110 and 0 as value |
| 80 | T14 "- Forschungsgelder:" | research spending R, same rule |
| 95 | T15 "- Laufende Kosten:" | upkeep of all buildings |
| 110 | T16 "= Bilanz:" | income - the spending values shown in the value column - upkeep, in the format **`%+5d`** (always with its sign: `+273`, `+0`, `-45`; C, format string at `0x4af644`, `0x419fe0`); red if negative, green otherwise. If a row is not being spent, the would-be balance with the full M and R, `(%+5d)`, at x 110 |

The `(%5d)` of a row that is not being spent is drawn only when its amount is not 0 (an
amount of 0 shows just the 0 in the value column); the would-be balance is drawn whenever one of
the two rows is not being spent (C, `0x419e7e`..`0x419fb6`).

**Where the numbers come from** (C, message built by `00455fd0`, drawn by `00419a90`). Each
refresh (every 10 ticks while the page is open, `0046ed90` → `0044fc20`, and right after a
research start or stop, a selection change or a page button) recomputes the town's figures with
the settlement formula (`docs/game/economy.md` 4.2 to 4.6, `0045a130`) from the **current**
population: income, M = motivation% x income / 100 and R = research% x income / 100 (both 0
when the income is 0), and the current upkeep. These are the slider amounts, **not money already
charged**: nothing on the page reads the research accumulator, the laboratory or the treasury.
The page data is sent to the panel only when it differs from the last page data (`0044fc20`
compares the two messages byte by byte), so the figures change on screen when the population,
the sliders, the upkeep or the flags below change, at most 10 ticks late; a slider move has no
refresh of its own and shows at the next 10-tick refresh.

**"Not being spent"** is decided per row by two flags, not by the money available:

- motivation is spent when the motivation slider is 0, or the town's last happiness update used
  the motivation bonus (town +0x78 = 1, i.e. the town is not fully happy). Otherwise the row
  shows `(M)` and 0;
- research is spent when the research slider is 0, or **a research project is selected**
  (town +0x58 != -1; C at instruction level, `0x456025`..`0x456040`). With no project (never
  started, stopped, or just finished) and a non-zero slider the row shows `(R)` in parentheses
  and **0** as the value, and R is left out of the balance.

So before research starts and after it ends, the research line reads 0 and the balance does not
include research; while a project is selected it shows R and the balance includes it. The
parentheses only remind the player of the slider amount. (Money actually charged per round is
`4 x` the research accumulator, about R; see economy.md 4.4.1.)

**A selected project that makes no progress still shows R** (C, the flag tests only the
project): with the town's laboratory inactive (no scholar), with too little money for a step,
or after the toggle quirk of economy.md 4.4.1 (project kept, no job), the research row shows the
full R = research% x income / 100 and the balance subtracts it, although no research step runs
and **nothing is charged** (economy.md 4.4.1 table). Example from a play-tester's save: an
unstaffed laboratory, a project selected, the slider at 100 %: the treasury did not change, and
the page showed a research expense of 273 (the town's income). That display is the original's.
*Our build shows the same (`Economy.financeView`).*

Then separator (-3,130), `KOSTEN` icon at (2,135), T128 "Investitionen" in (35,135)-(192,165)
`dv10pt`. Two sliders, each a `SLIDERHANDEL` bar (113x28) with a `RING` handle whose track is
(10,5)-(101,36) inside the bar, range 0..100 %:

| slider | caption (centre / top) | bar at | value label (left / top) |
|---|---|---|---|
| motivation | T11 "Motivation" in (5,170)-(192,185) | (20,185) | `%d%%` in (150,185)-(192,195) |
| research | T17 "Forschung" in (5,210)-(192,225) | (20,225) | `%d%%` in (150,225)-(192,235) |

Alignment (C, `00419a90`): the captions are rect-form statics in `dv7pts2`, white, h-align
centre, v-align top (`00419ce1`, `00419d1e`). The value labels are `DVStatic`s in `dv7pts2`,
white, h-align left, v-align top (`00419bd7`, `00419c7f`), rebuilt only when the percentage
changes. **Quirk:** each value box is 11 rows high (y1..y2 inclusive) and is clipped without its
last row (os-dvf-tdb.md "Clipping"), so only rows y1..y2-1 show. The digits and `%` of `dv7pts2`
have ink on glyph rows 2..10, so the original cuts off their bottom pixel row. Copy it.

Moving a slider sends the new percentage as a command.

*Our build* (`hud-pages.ts` `financePage`, figures from `Economy.financeView`): as above. The
figures are recomputed at every redraw instead of at the 10-tick refresh (display only). The
balance has carried its sign (`%+5d`) since December 2026; before, a positive balance was shown
without the `+`. *(Until December 2026 our build drew the research caption at y 215, its bar at
y 230 and the two `%d%%` values as point labels at (150,190) and (150,235).)*

#### Class 8: needs / motivation (logical 7; `0041ae60`)

Header `MOTIVATION`, T27 "Bedürfnisse".

- Summary sentence in (5,40)-(190,80): T29..T34 chosen by motivation (100 -> T29 "Deinem Volk
  geht es gut" ... 0 -> T34 "Dein Volk rebelliert", index 34 - motivation/20), green when all is
  fine, red otherwise.
- Three indicator blocks, icon at x 5, followed by a wrapped explanation.
  - The explanations are wrapped texts (`DVText`, os-dvf-tdb.md "Word wrap": wrap width 151,
    14-px pitch, left / top, white) in (40,70)-(190,110), (40,112)-(190,152) and
    (40,169)-(190,209) (C, `0041affe..0041b058`, `0041b13a..0041b196`, `0041b311..0041b371`).
    That is 15 px below the crime and condition captions and 15 px below T193.
  - Caption and value are **two separate point labels** (C, `0041afb2` / `0041afd5`, `0041b238`
    / `0041b279`, `0041b2a7` / `0041b2e8`): caption at (40, y), value at (140, y), both in
    `dv7pts2`, pale yellow (255,255,150), left / top.
  - The value string starts with its own colon, so a short caption is followed by a gap
    ("Kriminalität" .. ": 0%"). A caption reaching x 140 runs into it: "Zustand der Häuser: 100%"
    reads as one string. For T193, which has its own colon, the value's colon (ink at x 145)
    lands on the last column of the caption's "n", so only the caption's colon (x 148) shows.
    Just draw both labels.

  | y | icon | caption | value | explanation strings (economy.md 5.7) |
  |---|---|---|---|---|
  | 55 | `BEWOHNER` | T206 "Kriminalität" | `: %d%%` of crime% (record +0x0F = town +0x4A4) | T209..T211 by happiness, with the original's swap |
  | 97 | `GEBAEUDEINFO` | T207 "Zustand der Häuser" | `: %d%%` of condition% (town +0x4B0) | T212..T214 by happiness, with the swap |
  | 139 | food icon `RS\MI\NAHRUNG\MS0` | T28 "Nahrungsverbrauch" | `: %5.1f` of **population x 0.2** (f32, town +0x44 x 0.2 at `00456d74..00456d8a`; e.g. 4 inhabitants -> "  0.8") | T215 / T216 by food%, T217 never |
  | 154 | (same block) | T193 "Nahrungsproduktion:" | `: %5.1f` of the food production per round (town +0x70, economy.md) | |

  *Checked against the running original (December 2026): "Kriminalität" and ": 0%" stand apart,
  "Nahrungsverbrauch" shows ": 0.8" with 4 inhabitants. Until then our build joined caption and
  value into one string and showed the food supply percent as the T28 value.*
  - The explanation thresholds are economy.md 5.7: **Classic copies the original's swapped
    labels** (happiness < 50 -> T210, 50..79 -> T211; < 30 -> T213, 30..49 -> T214; food% < 100 ->
    T216, never T217). The **Enhanced Edition** shows them in their meaningful order (our fix,
    display only): < 50 -> T211, 50..79 -> T210; < 30 -> T214, 30..49 -> T213; food% < 50 -> T217,
    50..99 -> T216.

- T35 "Sonstige Bedürfnisse:" is a point label at (5,196) in `dv7pts2`, white, h-align left,
  v-align middle (`0041b3fb`). For a point label middle means an offset of 0, so the text's top
  is at y 196.
- Wish icons (C, `0041b40e`..`0041b4dd`): one row, no wrap.
  - Eight wish slots in order. Slots 0..3 are the bytes at +0x27..+0x2A of the page's needs
    record, slots 4..7 the bytes at +0x23..+0x26. 0xFF = empty: skipped without advancing.
  - The pen starts at x 5 and advances 45 per drawn icon.
  - A wanted building (the type's +0xA4 field is 1) shows its building picture at (x, 206).
  - Anything else (a luxury good) shows its goods icon at (x + 7, 213).
  - Tooltip = name.
  - At most four wishes are ever drawn, the first four of the open set in ascending key order,
    luxuries first (`economy.md` 5.7: the message fills slots 4..7 and pads the rest; slots 0..3
    stay empty with the shipped data). A fifth icon at x 185 never occurs.
- No icon drawn (the pen still at 5): `FESTABHALTEN` at (5,206), and T136 "Keine Wünsche offen" in
  (45,206)-(190,236), `dv7pts2`, white, h-align left, v-align middle (`0041b554`).
- *Our build* (`hud-pages.ts` `needsPage`): *(until December 2026 T35 was drawn at y 200,
  `FESTABHALTEN` and T136's box 10 px lower at y 216, and T193 at y 153; the wish icons stood in
  rows of four, 47 px apart, from y 216; the summary sentence was clipped to (5,40)-(190,55) and
  the explanations wrapped across x 40..185.)* The wish icons are `needWishes`: the first four
  entries of `Town.open` sorted by the original's key (a luxury by its good id 6..8, a building by
  its type), so the luxuries come first, in both editions. `Town.open` itself keeps luxuries last
  (stored as 1000 + good); the panel sorts a copy. *(Until December 2026 every open wish was drawn
  in `Town.open`'s order, buildings first, with a fifth icon partly visible at x 185; `economy.md`
  5.7, item 8 of section 12.)*
  Caption and value are two point labels as above (since December 2026); `f51` formats `%5.1f`,
  `needsExplanations` picks the explanation texts per edition (Classic swapped, Enhanced D1).
  The explanations are wrapped in the three rects above (`wrapped`, rect (40,ey)-(190,ey+40)).
  Compared with a screenshot of the original (Pimmons mission 1, 4 inhabitants, 800x600): the
  four caption / value rows and the explanation lines land on the same columns and rows.
  *(Until December 2026 the explanations started at y 69, 111 and 167, one or two rows too high,
  in rects 28 px tall.)*

#### Class 10: raw material stock (logical 5; `0041b920`, ctor `0041b5a0`)

- Header `ROHSTOFFE`, T37 "Rohstofflager"; T130 "Lagerkapazität: %d / Typ" at (5,45).
- 3x3 goods grid by list slot s (record +0x124): icon (30x30) at (5 + 60*(s div 3),
  65 + 30*(s mod 3)), amount `%d` in (icon x + 35, y)-(icon x + 50, y + 30) bottom-left. Tooltip =
  good name; good 0 uses the race's raw material name T220+race ("Kakao", "Pilze", "Maden").
- Separator (-3,160). Conversion row: "1x" in (5,200)-(35,230), raw material icon at (35,200),
  "=2x" in (65,200)-(95,230), food icon at (95,200). Both texts are rect-form statics in `dv7pts2`,
  white, **centre / middle** (C, `0041bb2d`, `0041bb97`; strings `0x4af70c`, `0x4af708`); question text T223+race (e.g. "Wieviel
  Kakao soll in Nahrung umgewandelt werden?") wrapped in (5,170)-(185,200); `SLIDERHANDEL` at
  (5,225) with a 0..100 `RING` slider; percentage `%3d%%` (format at `0x4af700`, so padded to three
  characters with spaces) as a `DVStatic` in (110,227)-(140,242), `dv7pts2`, white, h-align
  right, v-align top (C, `0041bd37`), rebuilt only when the share changes; `UMWANDELN` button at
  (145,215) (C, `0041bd7a`), tooltip T182+race ("Kakaobestand jetzt umwandeln"). **The button is
  never shown disabled**, not even with no raw material in stock (checked against the running
  original, December 2026). *(Until December 2026 our build drew the bar at (5,230), the
  percentage as a point label at (118,236) and the button at (150,225), with the disabled look
  while the raw material stock was 0.)*
  Moving the slider sends command 0x57 with the percentage at once (`0041b7a0`): it is the
  town's standing conversion share, applied to every later crop delivery; the button sends 0x57
  with 0xFF, "convert that share of the stock now" (`docs/game/economy.md` 7 "The conversion
  ring").
- *Our build* (`hud-pages.ts` `stockPage`): the bottom row as above since December 2026. Compared
  with a screenshot of the original (Pimmons mission 1, mushroom stock 0, share 0%): bar, ring,
  percentage, button, "1x" and "=2x" land on the same pixels. *(Until December 2026 "1x" and
  "=2x" were left-aligned in their boxes, 11 and 7 px left of the original.)*

#### Class 4: research (logical 2; `0041a420`)

C at instruction level (December 2026): page data `00456080`, dialog constructor `0041a0b0`,
update `0041a420`, row choice `0041a2b0`, button callbacks `0041a1f0` (start) and `0041a260`
(stop), list pass `00410490`; Gold `0041daf0`, `0041d980`, `0041d8c0`, `0041d930`, `00413610`,
the same. (The names the Mac matching gave `0041a0b0` and the open-table entries `00413850` /
`004138d0` are one slot off: by their code `00413850` opens the finance page, `004138d0` and
`0041a0b0` the research page.)

The page exists only for the player's own laboratory in state 2 (active; 5.1): a laboratory
without its scholar shows its info page.

**Page data** (`00456080`, built from the selected laboratory's town): the town's project
(+0x58, -1 none); its progress percent, `trunc(progress x 100 / cost)` (float32 progress, double
precision, truncated; 0 without a project); and a flag "the town's first library is active"
(the first entry of the library list in state 2, as in economy.md 4.4). Like every page it
reaches the panel only when it differs from the last page data sent (class 3, "Where the numbers
come from"): after a research start, stop or finish at once, otherwise at the next 10-tick
refresh. Each arrival runs the page's **update** (below). The dialog object lives while research
pages keep arriving, also when another laboratory (of any town of the nation) is selected; any
other page in between destroys it, and the next research page builds a new one.

**Layout**

- Header `FORSCHUNG`, T17. T18 "Aktuell" centred in (0,39)-(192,51), `dv10pt`, red.
- Current line at y 57, white:
  - no project: T22 "Keine aktuelle Erfindung" at x 10;
  - a project below 100 %: its name at x 10 and `%d%%` at x 154;
  - a project at 100 % or more (its progress has reached its cost): T21 "Forschung beendet" at
    x 5.
- `FORSCHUNGEIN` (10,79), tooltip T19 "Forschung starten"; `FORSCHUNGSTOP` (40,79), tooltip T20
  "Forschung abbrechen". Separator (-3,74).
- A `LISTBOX` sprite (191x72) at **panel** (1,441); inside it a list at (8,14)-(154,64), line
  spacing 1.0, so row height = font height + 1 = 14 (front-end.md 1.4; our build used 13 until
  December 2026); `RING` scrollbar track (158,12)-(189,70) relative to the list box.
  Rows "%s (%d)" (T23): the invention's name and its **price, 4 x cost**; with the library flag
  set, **4 x cost x 2/3, truncated** (C, `0x41a831`..`0x41a84c`, the double 2/3 at `0x4a6000`).
  The second number is a display quirk: a project costs 4 x cost in money with or without a
  library (economy.md 4.4: the library speeds the steps up and charges them 1.5 x). Example:
  Spähturm (cost 15) is listed "(60)", with an active library "(40)".
- The chosen invention's description (`DV.idb`) wrapped in (5,182)-(182,262).

**Which inventions the list shows** (`00410490` in pick mode, a full pass from entry 0, so in
table order = invention index order, 0..29, Gold add-on missions 0..32). An invention is listed
when all three hold:

1. its **"started" mark** (invention +0x3C, one per nation) is clear;
2. its progress is below its cost (not finished);
3. each of its up to three prerequisites is unused (-1) or finished; a prerequisite that is only
   started does not count.

So the list hides finished inventions (also those finished at the start by research level,
pre-researched flags or a disabled object, economy.md 4.4.2: the invention a mission's disabled
object needs is finished, so it is never offered and stands in the history list); inventions
whose prerequisites are not all finished; and **every started invention**: the town's own
project, the project of **another town of the same nation**, and an orphaned mark (selected by a
town that was later destroyed, ai-diplomacy-trade.md 1.11; or left by the stop quirk below). A
second town therefore never sees in its list what the first town is researching; only the first
town's panel shows it, in its current line. The pass also resets the race's research cursor
(ai-diplomacy-trade.md 1.11), which matters only for a race a computer plays.

**The dialog's own state**

- The **selection** S: one global of the program, initially -1. It survives page switches,
  other laboratories and other towns.
- A **rebuild flag**, set when the dialog object is built and by both button callbacks.
- The two buttons' **enabled states**: both buttons are created enabled; the update only ever
  disables them; only a row choice and the two callbacks enable one.
- The **description shown**: the last chosen invention's; it stays until another is chosen.

**Update** (each page data arrival, the first one included), in this order:

1. If there is no project, or the percent is 100 or more: disable stop. Always disable start.
2. If there is a project, S is -1 and the percent is not exactly 100: S := the project.
3. If the rebuild flag is set or there is no project: clear the flag and rebuild the list.
   Otherwise the rows of the last rebuild stay, whatever changed since.
4. If S is one of the rows: mark that row and **choose** S.

**Choose** (a click on a row, or step 4): S := that invention; if the stop button is disabled,
the start button is enabled with the order "research S"; the description of S is shown.

**Start** (a click, only while enabled): S's started mark is set at once (the panel's own race),
stop enabled, start disabled, rebuild flag set, and the order "research S" goes to the
simulation (economy.md 4.4.1 "Starting", which marks S again, except in its toggle case).

**Stop** (a click, only while enabled): **S's** started mark is cleared at once, start
enabled, stop disabled, S := -1, rebuild flag set, and the stop order goes to the simulation,
which ends the town's project and clears **the project's** mark (economy.md 4.4.1 "Stopping").
At the next update (no project) the list is rebuilt: the stopped invention is offered again (if
its prerequisites are finished), no row is marked, start stays disabled until a row is chosen,
and the stopped invention's description is still shown.

Consequences (C by consequence):

- While a project runs, start is disabled: changing projects needs a stop first; choosing another
  row only shows its description (and makes it S).
- When a project finishes (no project), the finished invention leaves the list; S still names
  it, so no row is marked and start is disabled until a row is chosen.
- "Forschung beendet" shows only while the town's project has already been finished elsewhere:
  two towns of the nation on the same invention, the other one faster (economy.md 4.4.1
  "Finishing"). Its stop is disabled; a row can be chosen and started.
- **The stop quirk.** S is global and the stop callback clears S's mark, the simulation the
  project's. Example: town A researches X (S became X). The player selects town B's laboratory,
  where B researches Y; S stays X. Stop in B's panel ends Y and clears Y's mark, and clears X's
  mark through S: X, still researched by A, is offered again in every laboratory of the nation
  and can be started in B a second time; both towns then add to the one progress value. The
  buttons are sticky and the dialog object stays when the player goes back to A's laboratory:
  stop is still disabled there, and X (A's own project, now unmarked) is listed and chosen, so
  start is enabled; pressing it orders "research X" for A, which is the toggle case of
  economy.md 4.4.1 (A's research job is cancelled, the project stays shown, nothing runs).
- With a project running, updates do not rebuild the list: an invention that another town starts
  or finishes meanwhile stays listed, and one that becomes available is missing, until the page
  is opened anew or a button is pressed. A listed invention that is already finished can be
  started: the panel then shows "Forschung beendet" and the first research step finishes it
  again (one step charged, mentor#15).

*Our build* (December 2026): `src/client/research-panel.ts` holds the dialog state above and is
fed the page data of the shown laboratory's town on every redraw (an update runs when the data
differs from the data of its last update); `hud-pages.ts` `researchPage` draws it. The marks are
simulation state (`Player.started`, economy.md 4.4.1); the stop order carries S, and the start
and stop orders apply the callbacks' mark changes in the simulation when they arrive (lockstep)
instead of at the click, which looks the same because the list is only rebuilt at the next
update. Before, the panel listed every unfinished invention whose prerequisites were finished
(started ones included), showed the plain cost, chose T21 when that list was empty, derived the
buttons from the town, and showed the research page for an unstaffed laboratory. The Enhanced
Edition fixes the stop quirk, the toggle stall, orphaned marks, the stale list and the library
price (`game/enhanced-edition.md` D2, with its own "Our build" note).

#### Class 5: research history (logical 3; `0041ab90`)

Header `HISTORY`, T24 "Geschichte"; T25 "Bisher erfunden:" at (10,44) and T26 "%d Erfindung(en)"
at (100,44). `LISTBOX` at panel (1,401) with the list of finished inventions at (8,11)-(154,59) (line spacing
1.0 at `0041acef`, so 14-px rows, front-end.md 1.4), scrollbar as above; selecting one shows its
description.

### 5.5 Building-specific pages

#### Class 16: production (logical 13; `00420450`)

Header `PRODUKTION`, T58 "Produktion" at (32,10). Separators at y 30, 85, 170. Input goods row
at y 50 (`%dx` amount + icon per input good). `RAHMEN` at (10,110) with the product icon at
(17,117); progress `%d%%` in `dv18pt` centred in (100,110)-(170,155). T59 "Lagerstand" centred in
(0,180)-(192,195), `dv10pt`; local stock of inputs and product on y 210 (icon + `%d`).

#### Classes 11 / 12: market selling / buying (logical 9 / 10; `0041ce80`, `0041de80`)

| element | position | selling | buying |
|---|---|---|---|
| header | | `VERKAUF`, T46 "Verkauf" | `EINKAUF`, T49 "Einkauf" |
| selected good icon | (5,40) | | |
| enable / disable | `HANDELSTART` (123,40), `HANDELSTOP` (153,40) | T226 "Verkauf freigeben" / T227 "Verkauf sperren" | T228 / T229 |
| slider 1 caption at (10,72), bar `SLIDERHANDEL` at (10,85) | | T44 "Mindestlagermenge" (0..storage capacity) | T47 "Maximale Lagermenge" |
| slider 2 caption at (10,112), bar at (10,125) | | T48 "Min. Verkaufspreis" (0..2 x base price) | T45 "Max. Einkaufspreis" |
| separator | (-3,152) | | |
| goods buttons | grid from (5,160), step 45 in x (4 per row: 5, 50, 95, 140), 45 in y | click selects the good | |
| stock per good | (x+30, y)-(x+60, y+30), bottom-left | | |

The stock numbers are the **market's town's** stock (not the nation's): the data message for the
page (0x33 `00456e60`, 0x34 `00456f10`, one per page) copies, from the market's town (building
+0x50), the nine market records (+0x4EC), the stock array (+0x88), the capacity (+0x54) and the
owner's race; the same for an own or a foreign market.

For a foreign market the sliders are read-only and the start/stop buttons are absent. Only one
of the two start/stop buttons is enabled at a time (the one that changes the current state).

**Which goods are listed (C, instruction level: `0041d1b1`..`0041d2a1` selling, `0041e1b1`..
`0041e2a1` buying; Gold `00420881`..`00420971`, `00421881`..`00421971`, identical).** The grid
is one loop over the goods **1..8** (counter starts at 1, runs while ≤ 8): wood, stone, iron,
food, weapons, Schokotörtchen, Pilzschnaps, Zigarillos, placed **in good-number order** (good 1
at (5,160), 2 at (50,160), 3 at (95,160), 4 at (140,160), 5 at (5,205) … 8 at (140,205)), not
in the stock page's list order (+0x124). **Good 0 (Rohstoff, shown elsewhere as the race's crop
Kakao / Pilze / Maden, T220..T222) is never listed**, on either page, for every race, own or
foreign market, and in the Gold Edition for harbours too. All three luxuries are listed for
every race (also the ones the viewer's or the market's race does not consume). Per button:

- icon: the good's interface icon (icon table indexed by good number);
- tooltip: the good's name (goods record +0x14C);
- drawn "off" (button flag 0x20) when that page's flag of the good is 0 (selling: sale enabled,
  record +0x14; buying: purchase enabled, record +0x08); it can still be clicked to select it;
- text: the town's stock of the good (`%d`, see above), at (x+30, y)-(x+60, y+30), bottom-left.

The two slider values are drawn as numbers right of the bars: (130,83)-(150,113) for the stock
setting and (130,123)-(150,153) for the price setting. The stock slider runs 0..the town's
storage capacity, the price slider 0..2 x the good's base price (record +0xD4).

**Selected good.** Each page keeps its own selected good in a client global: selling
`0x4AF490`, buying `0x4AF488`, both **initially 1 (wood)** (data section). They survive closing
the page and selecting another market (never reset; a different market only rebuilds the detail
part). A click on a grid button selects that good (`0041c700` → `0041cac0`). So good 0 can never
be selected, shown or changed from the panel. The selected good is shown only by the icon at (5,40):
its grid button gets no frame or other mark. *(Our build drew a light frame around it; that was
our own addition and is removed.)*

Read-only test: the sliders are enabled and the start/stop buttons exist only when the market's
race (data byte +0x117, the town owner's race) equals the local player's race (`0x4AF3CC`).

#### Class 13: trade route (logical 11, trader selected; `0041eba0`)

Header `HANDEL`, T50 "Handelsroute". `HANDELSTART` (10,35) T51 "Handelsroute starten",
`HANDELSTOP` (40,35) T52 "Handelsroute stoppen". T255 "Von Stadt" at (110,55) and a town list
in a `LISTBOX` at panel (1,401); T256 "Zu Stadt" at (110,155) and a second list in a `LISTBOX`
at panel (1,501) (lists at (8,11)-(154,59) inside each box, with `RING` scrollbars; line spacing
1.0 at `0041edad` / `0041ee56`, so 14-px rows, front-end.md 1.4).

**There is no row of good buttons** (C, instruction level `0041f013`..`0041f0ec`; Gold
`004226e7`..`004227b2`, identical; an earlier version of this section misread it). The row at
y = 140 is a set of **race tabs**:

- the page's data message (`00456fc0`) carries, per race 0..2, up to 10 town ids (0xFF = none):
  the trade partner list `0045de40` of the merchant's player for that race, **without** excluding
  any town (the merchant's own town is in it) and without the AI's flag test. So per race: the
  towns of the own race, or of a race at peace (3), that have an active market (Gold ships: harbours,
  `addon.md` 5.7), up to 10, in the player's town-list order;
- one image button per race whose list is not empty (first entry ≠ 0xFF), in race order, at
  x = 10 + 30 x (number of tabs before it), y = 140; sprites `AMAZONEN` / `PIMONS` / `SAJIKI`
  (table at `0x4AF4B8`), tooltips T53..T55 "Städte der Amazonen / Pimmons / Sajiki"; the shown
  race's tab is pressed;
- "Von Stadt" lists the **local race's** list (own towns with an active market); "Zu Stadt" lists
  the list of the race of the pressed tab (town names only). A tab click (`0041e720`) only
  changes which race's list "Zu Stadt" shows (client state `0x4AF4A8`); nothing is sent. When the
  page is built the shown race is taken from the data message (the merchant's race), so it
  starts at the own race;
- picking a row stores that end (0x46 command with the other end 0xFF); when both ends are set
  and differ, `HANDELSTART` is enabled.

No good is chosen by the player anywhere: the merchant picks his goods himself
(`ai-diplomacy-trade.md` 4.4).

#### Class 14: diplomacy (logical 12, embassy selected; `0041f2d0`, `0041f8f0`)

- Header `DIPLOMATIE`, T208 "Diplomatie".
- Tabs: one image toggle per other race that has an embassy, icons `AMAZONEN`/`PIMONS`/`SAJIKI`,
  at y = 40, tooltips "Beziehung zu ..." (T236..T238). If none: wrapped T309 "Kein anderes Volk
  hat eine Botschaft!".
- Separator (-3,72); T239 "Aktuell:" in (5,80)-(50,110); current relation icon at x 150:
  `KRIEG` (state 1), `WAFFENSTILLSTAND` (2), `FRIEDE` (3), tooltips T240 "Krieg", T241
  "Waffenstillstand", T242 "Frieden".
- Separator (-3,110); wrapped T173 "Welche Beziehungsangebote sollen akzeptiert werden?";
  checkboxes (`CHECKED` / `UNCHECKED`, 22x22) at (5,145) and (5,165) with captions T241
  "Waffenstillstand" in (40,145)-(192,165) and T242 "Frieden" in (40,165)-(192,195).
- Separator (-3,190); wrapped T175 "Botschafter aussenden, um eine neue diplomatische Beziehung
  anzubieten"; offer buttons at x 150 (`KRIEG`, `WAFFENSTILLSTAND`, `FRIEDE` with T176 "Krieg
  erklären", T177 "Waffenstillstand anbieten", T178 "Frieden anbieten"); a diplomat-portrait
  button at (135,195), T254 "Diplomat zurückbeordern". A status line "Den %s wird ..."
  (T230..T232 with the race name T116..T118) shows a pending offer.

## 6. Minimap

Widget `0044c8f0`, input `0044db30`, redraw `0044d230`, object plotting `0044c060`, ground
image `0044cac0`. GOG `dv.exe` and Gold `dvge.exe` (`004523e0` / `00452b50`) behave the same;
only the map object's field offsets differ.

- Rect (6,6)-(158,158) in panel coords; 152x152 px. The 152 px always show the **whole map
  exactly once**, for every map size, at 1024x768 and at 800x600 (section 9). Only the viewport
  marker depends on the resolution (6.3).
- **Orientation (transposed compared with a plain x-right / y-down plot).** A minimap
  **column** is a map **y** coordinate and a minimap **row** is a map **x** coordinate (x = the
  low bits of the cell index, see `docs/formats/terrain-gen.md`). Minimap pixel (col, row)
  therefore covers the cells around (x = row * mapsize / 152, y = col * mapsize / 152). The
  click handler uses the same mapping: the horizontal mouse offset becomes y, the vertical one
  becomes x. In the world view, screen-right is the direction (x - 1, y + 1) and screen-down is
  (x + 1, y + 1) (`docs/rendering/world-projection.md`). On the minimap those become up-right and
  down-right, so the minimap is the world view turned 45 degrees, **not mirrored**. A plot with x
  to the right and y downwards is the mirror image of the original.
- **Centred on the camera.** The camera's integer cell (cx, cy) gets a height correction
  k = (height(cx, cy) - 128) / 44, computed as signed integer division that truncates towards
  zero. Then cx + k and cy + k are each scaled to minimap pixels as trunc(152 * value /
  mapsize) and wrapped into 0..151. That pixel is drawn at the minimap centre (76,76). The image
  wraps (torus) in both directions, so the minimap scrolls with the camera in whole pixels.
- The ground image (6.1) and the per-pixel composition (6.2) are described below. The viewport
  marker is described in 6.3.

### 6.1 Ground image (built once per map)

The terrain part of the minimap is a separate 152x152 image (16-bit, display pixel format). The
original builds it in four passes:

1. **Tile colour.** Every terrain tile has a fixed colour: the plain average of its 64x64
   pixels, one per channel, truncated to an integer. It is computed when the `.os` sets are
   loaded (`0043b2c0`), so it comes from the game data and not from a table in the exe. The game
   reads each cell's **global tile index** (the cell byte that `terrain-gen.md` calls tile)
   and looks up that tile's colour. Class and path flag are never looked at. Reference values
   for the shipped sets (GOG and Gold files are identical):

   | set (classes) | first tile | range over the set's tiles |
   |---|---|---|
   | wiese (0) | (95,137,23) | (88..102, 133..139, 19..26) |
   | gelbgras (1, 8) | (203,191,29) | (197..209, 183..195, 25..36) |
   | schnee (2) | (216,214,210) | (213..248, 211..248, 206..247) |
   | rock (3) | (148,148,148) | (147..158, same, same) |
   | waldboden (4, 5, 7) | (181,144,76) | (175..195, 140..146, 71..84) |
   | gruenwald (6, 9) | (165,164,64) | (159..178, 159..167, 59..72) |
   | weg (10: lake shore, foundations, worn paths) | (142,127,69) | (139..142, 125..127, 67..69) |
   | wasser1 (11 water; add-on: 9 open sea and 10 coastal water) | (16,41,151) | (14..16, 41..42, 150..151) |

   Water cells carry a tile index from the wasser1 range, so the animation frames
   `wasser2..4` and the shoreline `transition*` pieces play no part in the minimap. In add-on
   maps the open sea (class 9, static wasser1 tiles) and the coastal ring (class 10, animated
   water) therefore get the same blue. Both are flat at height 120, so both get the flat shade.
2. **Block average and slope shade, per minimap pixel.** Let step = mapsize / 152 (integer
   division: 0 for maps of 128 or smaller, 1 for 256, 3 for 512). For pixel (col, row), let
   x0 = trunc(mapsize * row / 152) and y0 = trunc(mapsize * col / 152).
   - Colour: average the tile colours of the (step + 1) x (step + 1) cells x0..x0+step,
     y0..y0+step (wrapped), per channel, truncated. On a 256 map that is 2x2 cells, on a 512 map
     4x4 cells. Neighbouring blocks overlap slightly. On maps of 128 cells or smaller it is
     simply the nearest cell (some cells are repeated).
   - Shade: s = 192 + 8 * (height(x0, y0) - height(x0 + 1, y0 - 1)), clamped to 128..239. Only
     this one pair of cells is used, not the whole block. Cell (x0 + 1, y0 - 1) is the cell to
     the left on screen, so ground that rises towards the screen-right is brighter and ground
     that falls is darker. Flat ground gives 192. The absolute height has **no** effect. The
     cell's stored light byte (`terrain-gen.md` step 5) is **not** used.
   - Pixel = each channel of the block colour times s / 255, truncated. Flat ground is about
     0.753 of the tile colour. The brightest shade is 0.937, so no channel can overflow.
3. **Blur.** A 3x3 blur with weights 1 2 1 / 2 4 2 / 1 2 1 (sum 16), per channel, truncated.
   It wraps around the image edges. The smooth, relief-like look of the original minimap comes
   from this blur together with the slope shade.
4. Conversion to the 16-bit display format (the low bits of each channel are dropped).

**When it is built.** The ground image is built **once**: at the first minimap redraw of a game,
when no ground image exists yet. That redraw happens in the game loop, after the map, its
objects and their foundations have been set up *(uncertain: order inferred from the call
sites)*. It is also rebuilt right after a random map's terrain is generated or regenerated
(single player `00485a30`, and the network message 0xFD "generate terrain" on clients). It is
**never updated during play**. Foundations levelled while playing, and worn paths, do not
change the minimap ground. The minimap shows only the building's own marker. Weg ground that
already exists when the image is built does show, as a blurred brown-grey: lake shores, and
the foundations of buildings that already stood on a loaded mission map. A loaded save game
creates a new minimap, so its ground image is built from the saved cells. It then includes
every foundation and path made before saving *(uncertain: inferred from the save-load path
`0044e150` creating a new widget)*.

### 6.2 Per-pixel composition (every redraw)

- Per-pixel content (fog of war on): never explored = black; explored but not in sight = the
  colour at half brightness (each channel of the 16-bit value halved); in sight = full colour.
  Colour = the ground image pixel (6.1), overridden by objects:

  | object | colour |
  |---|---|
  | Amazon object (race 0) | red (255,0,0) |
  | Pimmon object (race 1) | blue (0,180,255) |
  | Sajiki object (race 2) | yellow (255,255,0) |
  | tree | 50% blend of terrain and green (90,255,60) |
  | stone | 50% blend with (239,247,255) |
  | bush, animal | 50% blend with (255,220,120) |

  Layers: buildings are plotted only when the buildings toggle is on, units only with the units
  toggle, nature objects only with the resources toggle. With "town areas" on, each terrain
  pixel inside a town's area is blended 50% with that town's race colour. "Town area" is the
  territory map of `docs/game/economy.md` 11 (town hall and outposts, first come first served);
  the exact tint rule is in `docs/rendering/territory.md` 5. The marker buffer
  bits, the plus-shaped object markers and the fog rules are in `docs/game/fog-of-war.md` 1.4
  and 5.4. The redraw recomposes all 152x152 pixels from the ground image every time. Only the
  ground image itself is never recomputed (6.1).
- Input:

  | action | effect |
  |---|---|
  | hover | minimap cursor (crosshair, [cursors.md](cursors.md) 5.2) |
  | left click (release within 500 ms and less than 5 px from the press) | camera centre jumps to the clicked cell |
  | left drag (held 500 ms or moved more than 3 px) | grab-scroll: camera = start camera - drag distance * mapsize / 152 (map follows the mouse); drag cursor (open palm, [cursors.md](cursors.md) 5.2) |
  | leaving the minimap while dragging | drag cancelled, camera restored |
  | right click while own units are selected | move command for the selection to the clicked cell; plays the **move sample `sfx_057`**, unpositioned, the same as a right-click move in the world view ([objects.md](../rendering/objects.md) 7.2, 8.1). Nothing is played when no own units are selected |
  | right button during a drag | cancels the drag |

  Click to cell (`0044db30`): let p be the image pixel under the mouse. That is the centre
  pixel from the centring rule plus the mouse offset from (76,76), with the horizontal offset
  added to the y pixel and the vertical offset added to the x pixel. Then
  cell = trunc((p * mapsize + 76) / 152), wrapped into the map, separately for x and y.

### 6.3 Viewport marker

A white (255,255,255) 1-pixel outline of a diamond. It is drawn after the pixel composition,
around the fixed centre c = 76 and not wrapped. Its four corners are (c, c - R) top,
(c + R, c) right, (c, c + R) bottom and (c - R, c) left. Each edge is a 45-degree pixel staircase
of R pixels: (c - R + i, c - i), (c + R - i, c + i), (c + R - 1 - i, c - 1 - i) and
(c - R + 1 + i, c + 1 + i), for i = 0..R-1. The diamond is always square. Only the view
**width** sets its size; the view height plays no part.

R is recomputed whenever the zoom changes (`00422fe0`; the minimap is redrawn when R changes) and
is set at creation (`0044c8f0`). All divisions truncate:

- w = width of the world view in pixels = screen width - 192 (832 at 1024x768, 608 at 800x600).
- cellW = 80 - v (zoom slider value v, section 7); a = trunc(cellW * 100 / 64);
  t = trunc(a * 0.45254834) (the factor is 0.32 * sqrt 2).
- n = trunc(w * 1.41421356 / t), roughly the number of cells across the view.
- R = 2 + trunc(trunc(n * 152 / mapsize) / 2).

At creation the game uses t = 45, which is the same value the formula gives for the default
zoom (v = 16). Resulting R:

| view | zoom v | map 128 | map 256 | map 512 |
|---|---|---|---|---|
| 1024x768 (w 832) | 16 (default) | 17 | 9 | 5 |
| 1024x768 | 40 | 26 | 14 | 8 |
| 1024x768 | 64 (farthest) | 64 | 33 | 17 |
| 800x600 (w 608) | 16 | 13 | 7 | 4 |
| 800x600 | 40 | 19 | 10 | 6 |
| 800x600 | 64 | 48 | 25 | 13 |

## 7. Zoom slider

- Horizontal slider `00425ca0`: track (54,165)-(162,196); `RING` handle (21x21) centred vertically
  (top y = 170); handle travel 87 px; value range 16..64; handle x = 54 + 87 * (v - 16) / 48.
  Dragging converts the handle offset back with rounding: v = 16 + round(48 * offset / 87).
- Value v sets the **cell width to (80 - v) px** and the cell height to (80 - v) * 44 / 64 px
  (`00422fe0`). Left end (v = 16) = 64x44, the normal 1:1 zoom and the default; right end
  (v = 64) = 16x11, the farthest zoom-out. Changing it also resizes the minimap viewport marker.
- Mouse wheel over the world view: one step per 30 wheel units, clamped to 16..64; Page Up = 64,
  Page Down = 16.

## 8. Commands and sounds triggered from the panel (summary)

| button | game command |
|---|---|
| function bar icons | "show page N" (player UI state; also remembered per object type) |
| town list row (left / right) | set current town / jump camera to town |
| `MOVEHOME` | unit: go home |
| `PATROL` | unit: patrol (target picked on the map) |
| `GRUENDEN` | start placement of a town hall; the click sends "found town" (command 19, `004509d0`) |
| `WEGWERFEN` | unit: drop carried goods |
| `ABREISSEN` | building or site: demolish |
| `REPAIR` | building: repair |
| `BAUSTOP` / `BAUWEITER` | site: pause / resume construction |
| `DEAKTIVIEREN` | building: stop operation (operator leaves); command 8, no parameter (`00450860`, see `units-and-jobs.md` 4.11) |
| `RENAME` | town hall: rename town (opens an input dialog) |
| build menu item | start placement of that building type |
| training item / queue slot | queue unit / cancel queued unit |
| inhabitants / buildings list item (town mode) | select + centre on the next object of that type (inhabitants: command 0x43) |
| inhabitants item (building mode) | command 0x3A "send out" (unit type): eject the first occupant of that type (`units-and-jobs.md` 4.11) |
| finance sliders | set motivation % / research % |
| `UMWANDELN` | convert raw material to food |
| research start / stop | start invention (command 9 with the panel's selection) / abort research (command 0x0B); both buttons also set / clear the started mark of the panel's selection at the click (5.4 class 4). Ours: the `research` command, `invention` -1 = stop, carrying the selection as `selected` |
| market buttons, sliders | enable/disable trade per good, set limits |
| trade route start / stop, lists | set route towns and good, start/stop |
| diplomacy buttons, checkboxes | offer war / ceasefire / peace, accepted offers, recall diplomat |

Every button press plays the UI click sample on mouse down. Sounds of clicks in the world view
(selection `sfx_043`, move `sfx_057`, order on target `sfx_058`, groups `sfx_068`/`sfx_069`):
`docs/rendering/objects.md` 7.2.

## 9. 800x600 mode

- Panel sprite `INTERFACE800` (192x600) at (608,0); world view (0,0)-(608,600).
- All fixed elements (minimap, toggles, zoom, town list, money, function bar) use the **same
  panel coordinates**; the top 335 px of both backgrounds are the same art.
- Page area origin is still (4,335) but only 265 px high: grid pages show fewer rows (build
  menu: 4 rows = 8 items), and the grid scroll arrows sit at the bottom of the 600 px panel.
- The modal message box keeps its fixed (200,190) position.

## 10. HD art (our addition)

Not in the original. Setting Einstellungen → Grafik → **HD-Grafik**, one click to the next level
(`settings.ts` `hd`, default "Alle"; older builds stored on/off: on = "Alle", off = "Aus"):

| level | menus, panel art, goods icons | building and ship pictures | unit portraits |
|---|---|---|---|
| **Alle** | HD pack (menus Real-ESRGAN, small icons xBR) | every one rendered from its world sprite (finished building at frame 0, ships facing direction 5) at the panel's device resolution: the measured placement where the picture is an exact shrunk world sprite, otherwise (22 Sajiki buildings drawn from another camera, or a picture of another data set) the scale and offset that match the original picture best (`fitIcon`; mean error 14..35 for the Sajiki ones), so they keep the original's size and framing but a few look slightly different | the player's own picture, smoothed |
| **Teilweise** | HD pack | rendered only where the measured placement reproduces the original exactly (mean error <= 10), the others stay original | the player's own picture, smoothed |
| **Aus** | originals | originals | originals |

Building, ship and unit portraits are never taken from the pack (its xBR portraits are unused;
maintainer decisions 2026-11-23): buildings are rendered from their big sprites, units keep the
player's own small drawing.

- **HD pack check** (`hd/manifest.json` "hash", written by `tools/hdpack/hashes.ts`): every pack
  image carries the pixel checksum (`gd.ts` `pixelHash`) of the picture it was made from. The
  client uses a pack image only for a picture with exactly those pixels, under any stored variant
  of the entry, so no edition ever gets another edition's picture. A pack without checksums (an
  older `--hd` folder) is matched by key as before.
- **Pack keys and variants:** `<archive>|<entry>|<frame>|<stored length>`; the length tells most
  edition variants apart (the English menu pictures with text, the Gold variants of some menu
  pictures). Where two editions store **different pictures with the same length**, the second one
  is a tagged variant with a fifth field, `...|<length>|<tag>`, and its file carries the tag
  (`<entry>.f<frame>.<length>.<tag>.webp`): the English lollipop icon (`en`, 3 entries) and 23
  resource icons the Gold Edition redrew (`gold`). `pickPackKey` groups every key of a picture by
  its first three fields and takes the one whose checksum matches.
- **Coverage (December 2026):** every menu and side-panel picture of the German, English and
  French GOG editions and of the German Gold Edition has a pack image. The French edition uses
  the English pictures for its menu texts (identical pixels), so it shares their images. The
  only pictures without one are the pack's unused portraits of the dressed English / French
  Amazons. Editions not available when the pack was built (an English or French Gold Edition)
  keep their own pictures wherever they differ. Adding an edition: `tools/hdpack/missing.ts`
  (lists the uncovered pictures as a job list, assigns plain or tagged keys), `build_hdpack.py
  --jobs`, then `hashes.ts` with the same `--game <tag>=<Data>` list (a tagged key is hashed from
  the game with its tag).
- **Loose pictures** (`icon-fit.ts` `LOOSE`): a picture whose placement on the world sprite is
  known but whose drawing differs from every frame of the sprite counts as not exact, whatever
  its mean error: "Alle" shows the world sprite at rest (every layer at frame 0) at the measured
  placement, "Teilweise" keeps the original. Only the Pimmon watchtower: its picture has no
  telescope, while every frame of the tower's random layer RA0 (the scout with his telescope)
  shows one. The telescope is a small area, so the mean error cannot tell (7.4 at rest, 6.1 at
  frame 7, where the telescope is pulled in; correct pictures reach 8.8). Until December 2026 the
  picture was taken as an exact render at RA0 frame 7, so both levels showed a pulled-in
  telescope that neither the original picture nor the resting tower shows. The Amazon
  watchtower's picture is the tower at rest exactly (error 2.2).
- **HD fonts (December 2026):** the four uncial fonts (`dv18pt`, `dv14pt`, `dv10pt`, `dv8pt`; the
  menus' and panels' lettering) have HD atlases in the pack, made by `tools/hdpack/fonts.py`:
  Real-ESRGAN x4plus anime 6B for the letters, Real-ESRGAN x4plus for punctuation and other marks
  (anime 6B erases 1-px marks at the small sizes), traced into vector outlines (potrace) and filled
  at 4x; a glyph whose outline lost more than a fifth of its ink (an underscore) keeps the raster.
  Chosen by the maintainer from ten variants. Each atlas has exactly the client's glyph layout
  at 4x (`atlasLayout` in `formats/dvf.ts`: **every glyph record in file order, duplicate codes
  included**, each followed by a 1-px gap), so it links to the font's own atlas like a pack picture
  and every tinted copy derives its HD version (`fontAtlas`, `requestFontHd`, `tintAtlas`,
  `deriveHd`); glyph widths and every layout stay the same. Each code is drawn from the position
  of its last record, the copy the game shows ([os-dvf-tdb.md](../formats/os-dvf-tdb.md)
  "duplicate codes"). *(Until December 2026 the client laid its atlas out over one entry per code,
  so for the English / French fonts, which store eight codes more than once, its atlas was
  narrower than the pack's and its glyph positions differed: the pack atlas, scaled to the client
  atlas's size like any pack picture, put the wrong pictures under the glyphs and the HD text was
  scrambled.)* Key
  `font|<file>.dvf|0|<file length>[|<tag>]`, checksum `fontHash` (`formats/dvf.ts`: height, then
  code, width and coverage of every glyph record in file order; for fonts without duplicate codes
  the same value as the earlier one-entry-per-code checksum). The English
  fonts are a different, larger set of the same design (222 glyphs; the French edition has the
  same files), so the pack holds seven atlases: four German (Gold the same), three English (its
  `dv8pt` is the German file). Shown at both HD levels, never with "Aus".
- **The small menu font `dv7pts2`** (lists, briefings, message boxes, labels; December 2026) is a
  1-bit pixel font with a grey 1-px halo added around every glyph: the coverage levels 44, 89,
  135 are halo, 181, 225, 255 the pixels (English file 46 .. 255 likewise). Upscaling it smears,
  and none of the rebuilds from open fonts fitted, so it is rebuilt from its own pixels (method
  N3, the maintainer's choice after comparing the candidates at game size): the 1-px pixels above
  160 at 4x plus a soft edge (Gaussian blur 1.6 at 4x) whose strength is chosen per font file so
  that the glyphs hold exactly the original's ink (German 1.033, English 1.178). The letters keep
  the original's shapes, weight and colour, without its blocky grey squares. *(The first rebuild,
  K3 = 1.5-px solid strokes widened to the right, had the same ink but read as bolder and made
  some letters lopsided.)* It fits in the original glyph boxes, since the halo left a free column; two
  atlases (German 86 glyphs, English 222; Gold and French share them). The other small fonts
  (`dv7pts`, `dv8ptc`, `dv8pta`, `8x8`) are halo-free pixel fonts already and stay as they are;
  `dv10pta` (an antialiased bold Arial-like capital font; only the money counter of 3.6 uses it, so
  only its digits are seen) is not in the pack.
- **Missing originals:** a building or ship portrait that cannot be found or decoded is logged in
  the browser console (object, name, reason) and generated from the world sprite while HD art is
  on (measured placement, else the box 3..42 x 3..43); with "Aus" the slot stays empty.
- **Unit portraits** are separate small drawings, not shrunk world sprites: every level shows the
  player's own picture, drawn smoothed (the pack's xBR versions looked worse than plain
  smoothing), which also keeps them right for every edition (dressed English and French Amazons).
- Code: `ui-assets.ts` (`setHdMode`, `hdFor`, `pickPackKey` in `hd-pack.ts`), `hd-icons.ts`,
  `icon-fit.ts` (`FITS`, `boxFit`); tests `test/hd-modes.test.ts`, `test/icon-fit.test.ts`.
- **Edition art** (Enhanced Edition only, docs/roadmap.md "Enhanced Edition"): pictures drawn
  instead of the original in the Enhanced Edition, whatever the HD level ("Aus" included);
  Classic and the edition screen (front-end.md 3.14) never use them. An optional `"enhanced"`
  map in `hd/manifest.json`, independent of the pack's `items`:
  `"enhanced": { "mainmenu.gd|MAINMENU|0": { "de": "mainmenu-de.webp", "en": "mainmenu-en.webp",
  "fr": "mainmenu-fr.webp", "*": "mainmenu.webp" } }`. The key is `<archive>|<entry>|<frame>`
  (the archive as the pack names it: `mainmenu.gd`, `pimons/interface.gd`; no stored length and
  no checksum, so it applies to every edition's version of that picture). The value names a
  file under `hd/enhanced/` per language of the player's game data (`de`, `en`, `fr`, as
  `i18n.ts` `detectLang` finds it), `*` for any language; the language's own entry wins over
  `*`; no matching entry = the original (or the pack image) stays. File names are plain
  relative paths (no `..`, no leading `/`). The server sends `hd/` files with a one-day cache
  time (the manifest itself is checked on every visit), so a changed picture must get a new file
  name: the shipped files carry the first 8 hex digits of their SHA-256 (`mainmenu-de.<hash>.webp`).
  The image is drawn into the picture's logical
  rectangle like pack art (scaled once to the shown resolution), so any pixel size works; 4x
  (3200 x 2400 for an 800 x 600 menu picture) matches the pack. It is linked when the picture is
  first decoded in the Enhanced Edition (or when the edition switches to it) and dropped from
  drawing as soon as the edition is Classic again. `MAINMENU` is the background of most menu
  screens (front-end.md 3), so its edition picture shows behind all of them; tinted hover
  copies (sprite buttons, race figures) keep the original. Code: `pickEditionArt` in
  `src/client/edition.ts` (test `test/edition.test.ts`), loading and drawing in `ui-assets.ts`.
  The pack tools (`tools/hdpack`) do not write this map: keep it when the manifest is rebuilt.
- **Overlays** (every edition, every HD level, the edition screen included; our addition): small
  pictures drawn **on top of** a menu picture, whatever is drawn for it (the original pixels, the
  pack image or the edition art). An optional `"overlays"` map in `hd/manifest.json`, key
  `<archive>|<entry>|<frame>` as above, value a list of
  `{ "file": "<name>", "x": <x>, "y": <y>, "w": <w>, "h": <h> }`: a file under `hd/overlays/`
  (plain relative path, content hash in the name) and its rectangle in the picture's own
  (logical) pixels, e.g. 0..799 x 0..599 for `MAINMENU`. Wherever the picture is drawn (whole,
  scaled or a part of it), each overlay is drawn into the same mapping of its rectangle, clipped
  to the drawn part, smoothly resampled; overlays are drawn in list order; entries with a bad
  file name or a rectangle that is not four finite numbers with w, h > 0 are skipped. The files
  have an alpha channel (shadows as translucent dark pixels). They are loaded when the picture
  is first decoded. Code: `pickOverlays` in `src/client/edition.ts`, loading and drawing in
  `ui-assets.ts`; the pack tools do not write this map either.
- **Shipped edition art:** `MAINMENU` frame 0, two additions to the original board.
  - Right under the title, a plank with the words "Enhanced Edition" (the same in every language,
    maintainer's choice). Its wood and riveted strips are cut from the board itself, and the
    lettering is the HD title font (`dv18pt`), gold with a dark rim.
  - `hd/enhanced/mainmenu-de.<hash>.webp` is drawn on the German "Die Völker" picture (`de`),
    `mainmenu-en.<hash>.webp` on the "Alien Nations" picture (`en`, `fr`, `*`). Both are
    3200 x 2400.
- **Shipped overlay** (both editions, maintainer's choice December 2026): `MAINMENU` frame 0, at
  the board's top left, a torn scrap of the menu's own parchment with the word "Open", in the
  menu's dark brown and the title font, fixed with two nails and tilted a little. With the title
  it reads "Open Alien Nations", the project's name (on the German board "Open" stands next to
  "Die Völker"). `hd/overlays/open.<hash>.webp`, 380 x 200 at 4x, rectangle (260,95) 95 x 50, the
  same for every language. It is a menu decoration naming the project, not a rule, so Classic
  shows it too.
- The edition art and the overlay were made with local tooling (not in the repo). Like `hd/`,
  they are derived from the original art (NOTICE).
  - *Considered and put aside (December 2026):* a sharper title (the original letters sharpened
    in place, keeping shapes, bevel and glow). It looked crisper, but the maintainer kept the
    original for its nostalgia.

## 11. Open points

- The original redraw rate (and so the money counter's real speed); see 3.6 "rate".
- The research status icon: whether page 2 really opens for the selected laboratory in every
  case (3.5, inferred from the command order).
- Which explanation strings belong to which threshold on the needs page (approximate above).
- Right-click direction in the inhabitants and buildings lists (next vs previous object).
- *(Settled December 2026.)* Finance page (5.4 class 3): the bracketed amount of a row that is
  not being spent overlapped the caption "- Forschungsgelder:" in our rendering, which ended it
  at x 110. Alignment value 2 of a point label means "start at x + 1" (3.2), so the original
  draws `(%5d)` from x 111 on, clear of the caption.
