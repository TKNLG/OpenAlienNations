# World objects on screen: animation slots, layers, doors, random animations, placement preview, selection

Status: behaviour spec from AN.exe (GOG) with Gold (`dvge.exe`) differences noted. Addresses are
evidence only. Legend: **C** = confirmed by reading the code, **I** = inferred, **D** = checked
against the shipped data files, *(uncertain)* = not settled.

This document describes the **display side**: what the original draws for units, buildings and
nature objects, and when it changes. The simulation only sends messages (section 9). The display
decides frames, timing and the random "life" of the picture.

Related: `docs/formats/od-odb.md` (dv.OD container), `docs/formats/gd.md` (sprite pixels),
`docs/game/units-and-jobs.md` 4.4 (door queue), 9 (training), 8 (production), 10 (unit action
timing), `docs/game/fog-of-war.md` 5 and 6 (what is drawn and clickable), `docs/game/addon.md` 6.1
(fish). Border stones (town territory marks) are not objects; they are drawn as ground decals
between the terrain and the object list: see [territory.md](territory.md).
Garrison units drawn on top of outposts: section 13 (simulation side: `docs/game/combat.md` 9).

---

## 0. Summary (one mechanism behind items 1-4 and 6)

1. Every world object has a **display object**. The display object holds an **animation set**,
   one entry per slot (`action × 8 + direction`), built from `dv.OD`. Each entry is a list of
   **layers**. A layer is a sprite (`dv.gd` entry) plus a small **player**: base frame, speed in
   frames per second, mode bits, start time and a running flag (section 2).
2. Units and nature objects have one layer per slot. **Finished buildings have several layers.**
   Layer 0 is the building (`MS0`). The extra layers are patches that sit in **transparent holes
   of `MS0`**: the door (`DO0` or `DO`), "work" parts (`PE0`, clocks, wheels, cauldrons) and
   "random" parts (`RA0..RA3`, flags, laundry, smoke). Each layer carries a role flag in `dv.OD`
   (section 1).
3. **Every layer is always drawn.** A layer that is not running shows its current base frame. That
   is frame 0 until the layer has run once. A layer that ran and was stopped keeps the frame it
   had. Nothing is ever hidden: a missing layer leaves a visible hole in the building (section 3).
4. Layers start only when something tells them to (section 4):
   - **door**: when a unit goes in or comes out;
   - **work layers**: while the building is working. For training buildings this means while a
     unit is being trained. For production buildings it means while a production run is in
     progress. Service buildings run them from activation on;
   - **random layers**: one random layer plays once now and then (5 to 30 s apart, on screen
     only, active buildings only).
5. Layer timing is **real time** (milliseconds, fixed fps from `dv.OD`), not simulation ticks.
   The random choices use the C runtime `rand()`. That is the **same generator the simulation
   uses** (section 5.4).
6. The **placement preview** is a separate composite of the finished slot, with all layers at
   frame 0. It is not animated. It is recoloured to a single green (allowed) or red (forbidden)
   channel (section 6).
7. **Selection** draws no ring. The selected object's composite gets a **blue boost**. Clicking
   plays one global sample, `sfx_043.wav`. There are no per-unit voices (section 7). The
   Enhanced Edition's optional selection rings are our addition (7.3).
8. Only drawn, living objects can be clicked, pixel-accurately. Gold excludes **fish** (group 6,
   types 41..45) from click and box selection. A fish rests as a dot and **leaps once** now and
   then (sections 8, 5.3).
9. **Draw order** is painter's order by anchor cell: rows of x + y from far to near, left to
   right within a row, no height term. Objects directly in front of a building's front face are
   drawn right after that building, so a unit at a door is always in front of it (section 12).
10. **Farm crops** do not show their growth: a growing crop stays on the first frame of its
   growth sprite. When it ripens, the growth sprite plays **once**, all frames, then the ripe
   sprite is shown. The Sajiki's ripe sprite **keeps moving** (maggots, 7 fps) until the crop is
   picked, because it is the only base picture in the data with its own speed (sections 2.3, 14).

---

## 1. `dv.OD` animation descriptors, fully decoded (C, loader `0043c5b0`, `0043c2d0`)

An object record's slot value `s` points to a descriptor at `anim_base + s`
(`docs/formats/od-odb.md`). A descriptor has a 32-byte header followed by **layer records of 32
bytes**. The first layer record is the main sprite:

| offset | size | meaning |
|---|---|---|
| +0x00 | i32 × 4 | union rectangle of all layers (left, top, right, bottom), sprite canvas coordinates |
| +0x10 | u32 | **layer count** (1 for every unit, nature object, effect and construction sprite; 1..6 for finished buildings) |
| +0x14 | u32 × 3 | 0 |
| +0x20 + 32k | | layer record k (k = 0 .. count-1) |

Layer record:

| offset | size | meaning |
|---|---|---|
| +0x00 | i32 × 4 | layer rectangle (= the `dv.gd` entry rectangle) |
| +0x10 | i32 | **speed in frames per second**; -1 = default (7). Extra building layers: 7. Gold fish `ID0`: 5 |
| +0x14 | u32 | **flags** (below); 0 on the main layer |
| +0x18 | u32 | frame count |
| +0x1C | u32 | name number (the sprite's name in `dv.gd`) |

So the "name at descriptor +0x3C" of the old notes is the main layer's name. The speed at
descriptor +0x30 is the main layer's speed, which is -1 in almost every descriptor. This settles
`units-and-jobs.md` open point 2. The loader copies speed and flags into the runtime sprite entry
(sprite +0x18 and +0x1C), so they belong to the sprite, not to the object.

Layer flags (+0x14). The low bits double as playback mode (section 2):

| bit | meaning |
|---|---|
| 0x01 | ping-pong (forward, then back) |
| 0x02 | play once and hold the end frame |
| 0x04 | reverse |
| 0x08 | (runtime only: call back at the end; not set in the data) |
| 0x10 | **door** layer |
| 0x20 | **work** layer |
| 0x40 | **random** layer |

Values in the shipped data (GOG `dv.OD`, all races):

| value | bits | role | names | count |
|---|---|---|---|---|
| 18 | door + once | door | `DO0`, and **`DO` on the Amazon small and large house** | 67 |
| 32 | work | work layer, loops | `PE0` | 33 |
| 98 | work + random + once | work layer, plays once and holds (the work bit wins, see 4.2) | Amazon armoury `RA0` | 1 |
| 66 | random + once | random layer, plays once and holds the last frame | `RA0..RA2` | 11 |
| 67 | random + ping-pong + once | random layer, plays forward and back once and ends on frame 0 | `RA0..RA3` | 7 |

Layers appear in the record in this order: main, door, then the others (as stored). Layer order
is drawing order.

Object records of groups 3, 4 and 5 in `dv.OD` are the HUD mini icons (`BIAZ\MI\...`,
`BIPI\MI\...`, `BISA\MI\...`, one 45×45 sprite each), not colour variants.

### 1.1 Slots per kind (C, `00434450`)

The display object keeps a 40-entry table, index = `action × 8 + direction`:

- **OD kind 0** (units, nature, effects): the 40 slots as stored (5 actions × 8 directions).
- **OD kind 1** (buildings): slot 0 (`BU0`, construction) goes to index 0 (action 0). Slot 1
  (`MS0`, finished) goes to index 8 (action 1). Finished therefore means **action 1**. While the
  table is built, every layer of the building is sorted by its flags into three groups:
  - the door: one layer, the last one with 0x10;
  - the work list: all layers with 0x20;
  - the random list: all layers with 0x40 but not 0x20.
- **OD kind 2**: one slot.

The shown entry is `table[direction + action × 8]` (`00435030`). If that entry is empty, direction
0 of the same action is used. The action field is display object +0xE0 and the direction or stage
field is +0xDC.

Initial action of a new display object (`00433e10`), from the record's product (+0x11C):

| product | initial action | examples |
|---|---|---|
| 0 (raw material) | 1 (`ST`) | crops: `ST0` frame 0 for the whole growth (section 14) |
| 1 (wood) | 4 (`CA`) | trees: standing tree |
| anything else, -1 | 0 (`MS`) | buildings (construction), stones, bushes, rubble, fish |

The messages in section 9 change the action and frame later.

**Trees: the felling sound.** A felled tree plays its fall animation (`WO`, work row) once
(`units-and-jobs.md` 7.1, phase 5). Its record sound (59 or 60 in the base game, 59 for the
add-on palms) has sound action 2 (the work row) and sound frame 0, so by the event rule of
`unit-motion.md` 3 it sounds once as the fall begins. *Our build* (`looks.ts` `fallSound`): once
per fall, when the fall animation reaches the sound frame; a fall that is already over when the
tree comes into view stays silent. (Missing until 0.5.0: the felling itself had no sound.)

---

## 2. The layer player (C, `004394f0`, `004395a0`, `004395c0`, `004395e0`)

Each layer of each slot has its own player:

| field | meaning |
|---|---|
| base frame | frame shown while not running; frame the run starts from |
| speed | frames per second |
| mode | bits 0x01 / 0x02 / 0x04 / 0x08 of section 1 |
| start time | wall clock in ms (`GetTickCount`) |
| running | flag |

A new player is **not running, base frame 0, speed 0, mode 0**.

**Start** (from frame b): base = b, running, start time = now. The caller sets speed and mode
first.

**Stop**: base = the frame currently shown, not running. The picture freezes where it is. It does
**not** reset to frame 0.

**Current frame** while running, with n = the sprite's frame count:

1. t = now - start time in ms; f = floor(t × speed / 1000) + base.
2. Ping-pong: the cycle length is L = 2n, otherwise L = n.
3. Not "once", or f < L: f = f mod L.
4. "Once" and f >= L: f = L - 1. If the callback bit is set, the callback runs once.
5. Reverse: f = L - 1 - f.
6. Ping-pong: if f >= n, then f = 2n - 1 - f.

Consequences:

- A "once" layer (random 66, door) **holds its last frame** after playing. The next start begins
  at its base frame again.
- A "ping-pong once" layer (random 67) plays 0 → n-1 → 0 and rests on frame 0.
- Speed 0 with "running" set shows the base frame forever. The main layer of every slot works
  this way, so the stage or frame is just the base frame. The one exception is a main sprite
  with its own speed in `dv.OD` after an action has ended on it (2.3).
- **Timing is wall clock.** It does not follow game speed. Whether it continues while the game is
  paused is *(uncertain)*, but nothing in the player looks at the pause state.

### 2.1 Composition and redraw (C, `004391a0`, `00438f40`, `00435850`, `004421b0`)

- A display object owns a private picture of its current slot. It is rebuilt (`00435850`) when
  any layer's current frame differs from the frame drawn last time, or when the selection flag
  changed (`004421b0`). This check runs every frame for every **drawn** object.
- Multi-layer composition: the main layer first, then each further layer in record order. **Each
  layer's whole rectangle is copied over what is below it**, including its transparent pixels.
  It is a copy, not a blend.
  - The artwork is built for this. `MS0` has transparent **holes** exactly under its layers'
    rectangles. The layer patches contain the building's own pixels around the moving part.
  - Example: `AZ\BU\WOHN\MS0` lacks the door area and the roof area that `DO` and `RA0` cover.
    `PI\BU\SCHULE\MS0` lacks the clock area of `PE0`. `SA\BU\VERPUPPUNGSSTAETTE\MS0` (Sajiki
    school) is an almost empty 9-pixel stub, and the whole building is its work layer `PE0`.
  - Drawing the layers with normal alpha blending gives the same picture **as long as every
    layer is drawn**.
- The picture is then scaled to the zoom, given its brightness (section 2.2: in practice full or,
  in the fog, half; the terrain light does **not** shade sprites) and, if selected, tinted
  (section 7.1). It is blitted with the normal sprite blend (section 6.2).

### 2.2 Brightness: light and fog (C, confirmed at instruction level; AN.exe `00435850`, `00438f40`, `004391a0`; Gold `00439830`, `0043cf50`, `0043d1b0`, identical)

**Brightness value.** Whenever an object's picture is (re)built, the game computes a brightness
B from the **light byte of the object's current cell** (display +0x78, +0x7C; terrain-gen.md step
5):

- B = 64 + L, capped at 255 (the 64 is a constant global, AN.exe `0x4AFA9C`, Gold `0x4BCB38`,
  never written).
- B is halved (B >> 1) when **all** of: fog is on (option bit 0x08), the object does not have the
  never-dim flag (+0xA8, set only by the projectile/effect constructor `00436970`), and the cell's
  viewer counter is 0 (not currently visible).

Which cell: a building's or nature object's anchor cell; a unit's current cell, which while
walking is the **destination** of the current step from the start of the step (step handler
`00455720` writes +0x78/+0x7C); a garrison unit keeps the cell it stood on before entering
(`004351d0` does not change it).

**How B is applied.** B is only ever tested through **bit 7**. The compositor's final copy of the
picture (the zoom-scaled copy in `00438f40` for a single-layer picture; for a multi-layer picture
the layers are first copied raw at 1:1 and then the final scaled copy in `004391a0` does this
step) writes every 16-bit pixel as:

- the pixel with the **lowest bit of each colour channel cleared** (5-6-5: red keeps 4 of 5
  bits, green 5 of 6, blue 4 of 5), then
- shifted right by one (each channel exactly halved) **if B < 128**, unchanged if B ≥ 128.

The 8-bit alpha plane is copied unchanged. Colour is premultiplied (gd.md), so a halved pixel is
simply drawn at half colour with its original opacity.

**Consequence.** Ground light is 128..239, so B = 192..255 when not halved (bit 7 always set) and
96..127 when halved (bit 7 always clear). The light value never changes a sprite's colour:

| sprite brightness | factor on the sprite colour |
|---|---|
| on a visible cell, or fog off, or never-dim object | **1** (each channel's lowest bit cleared: ≤ 1/16 darker for red/blue, ≤ 1/32 for green; negligible) |
| fog on, cell not visible, normal object | **1/2** (after the same bit clearing) |

There is no per-sprite colour multiply, no slope shading, no shade lookup table, and nothing
depends on the terrain renderer: sprites are composed in software in both the software and the
Direct3D mode, and Base and Gold are identical. (The "+64" exists only to keep bit 7 set.)

**Per object kind**

| kind | brightness source | can be halved | as seen in play |
|---|---|---|---|
| units, animals, ships | own cell | yes, but they are never drawn on a cell that is not visible (`fog-of-war.md` 5.2) | always full |
| buildings, construction sites, trees, stones, bushes, crops, rubble | anchor cell | yes | full in sight, **half** when drawn in explored fog |
| garrison units on an outpost (section 13) | the unit's own last cell | yes | in practice with their building: full / half |
| projectiles, impacts, death effects (group 7, `00436970`) | own cell | **no** (never-dim) | always full |
| border stones (`territory.md`; picture class `00432b60`, compose `00432e20`) | none: fixed B = 255 | no | always full (and only drawn on visible cells) |
| placement ghost (section 6; `00433160`) | none: fixed B = 255 | no | full, then the green/red recolour of 6.2 |

**Order.** Brightness (halving) first, then the selection tint (7.1), which uses the undimmed
alpha; then the normal blit (6.2).

**Refresh.** B is baked into the cached picture, so it changes only when the picture is rebuilt:
frame change, selection change, zoom change, coming on screen, and when the frame builder finds
the object's cell marked dirty (flags bit 0x40, `00445e40`), which the vision update sets on
every cell whose viewer counter changes between 0 and non-zero (`0044a250`, `0044a6e0`). So the
dimming follows visibility on the next frame; a rebuild need not model the cache.

**Our build (October 2026).** Sprites ignore the terrain light (correct). Static objects in
explored fog get a 0.5 tint on premultiplied colour (`main.ts`, `drawState` 1): correct, the
original's extra channel-bit clearing is not reproduced (negligible). Selection boost after the
tint (correct). Garrison units take their building's dim (original: their own last cell;
practically the same). Effects, border stones and the ghost are never dimmed (correct).

### 2.3 The end of an action: a main sprite with its own speed loops (C, `004425c0`; Gold `004466a0`)

An action animation (message 0x19, `unit-motion.md` 3) ends on the first redraw after its last
frame was shown and its repeat count is used up. The display then returns to the **base action**
(display +0x84: 0, or 4 after message 7 with value 4), reselects the slot (`00435030`, which
starts the slot's main layer at frame 0 with the speed it already has: 0 for a fresh layer) and
then makes one more test (instruction level `0x4427d7`..`0x44280f`; the Mac build calls this step
`FinishAction` → `PlayAnimation`):

- if the new slot's main sprite has a frame count other than 0 **and** a layer speed other than
  −1 in `dv.OD` (section 1, layer record +0x10, copied to the sprite by the loader),
- its main layer gets **mode 0 (loop)** and **that speed** (frames per second) and is started from
  frame 0.

From then on the layer player of section 2 shows frame floor(t × speed / 1000) mod n, t = wall
clock ms since that start. Nothing stops it: it runs until the object is removed or another
action takes the slot. A later frame message (0x26) restarts it at the given frame and keeps the
speed. The loop is wall clock (the layer player's rule), not game time, and it also runs while the
object is off screen.

Which sprites this affects (D, every main layer of GOG `dv.OD`, Gold `dv.OD` and `Addon.od`): the
only main sprites with a speed other than −1 are the tree growth rows `BAUM1..4\ST0` and the fall
rows `BAUM1\WO0`, `BAUM3\WO0`, `BAUM4\WO0` (7), the Gold palm fall rows `PALME1..4\WO0` (6), the Gold fish `ID0` (5), the Gold fisherman's
`WO6` and the warship 2's `ST0` (5), the explosions `EXPLOSION1..3\MS0` (10) and the **Sajiki crops
`FLEISCH1..4\MS0`** (7). Of these only the Sajiki crops end an action on a slot with such a
sprite (their base slot `MS0`, section 14); the others are action rows or effects that are removed
at the end of their action (`projectiles.md` 5). So in the shipped data the rule shows only on the
Sajiki crops.

---

## 3. Which picture a building shows (C)

| building state | slot shown | door layer | work layers | random layers |
|---|---|---|---|---|
| construction site | `BU0` (action 0), frame = stage | - (`BU0` has no layers) | - | - |
| site completed by its builder (normal play) | **`MS0` at once**, no replay (message 7 sets action 1) | | | |
| town hall completed by its founder (job 0x0E) | on screen: `BU0` plays frames 0 → 9 once at 5 fps (2 s), then `MS0`; off screen: `MS0` at once (message 0x30) | | | |
| finished, not active (no operator yet, deactivated) | `MS0` | frame 0 (closed) unless a unit passes | frozen (frame 0 if never run) | none |
| active service building (class ≠ 5 and no product) | `MS0` | as 4.1 | **loop from activation** | 4.3 |
| active training building (class 5: school, barracks, mage tower, beast building) | `MS0` | as 4.1 | run **only while a unit is being trained** | 4.3 |
| active production building (product ≠ -1: farms, mine, armoury, luxury works) | `MS0` | as 4.1 | run **only during a production run** | 4.3 |
| destroyed | removed (death effect, `combat.md`) | | | |

There is **no damaged picture**: hit points do not change the sprite.

**Construction stage**: the site starts at `BU0` frame 0. Each display message 6 advances the
stage by one frame, wrapping modulo the frame count (`00455bb0`; sent by the builder,
`units-and-jobs.md` 6). The stage is a base frame with speed 0.

**Normal completion** (C, `004602d0`):
- When the builder finishes the last work tick, the simulation sets the building's base action
  to 1 and sends **message 7 "set action" with value 1** (`004125c0`).
- The display handler (`00455c90`) only sets the action and reselects the slot. The player sees
  the last construction stage replaced by the finished `MS0` in the same frame, with all layers
  at frame 0. There is no replay of the stages.
- Message 0x30 is **not** sent on this path. In GOG its only sender is the founding job
  (`00479380`), and `004602d0` skips the message-7 step for town halls.
- Advisor mentor#1 "Ein Gebäude ist fertig." is queued from the builder's step (`00475480`),
  see `docs/ui/side-panel.md` 1.1.

**Town hall founded by a founder** (message 0x30, `00456a40`, C):
- The town hall site is created instantly and never receives stage messages, so it stands at
  `BU0` frame 0 until the founder arrives (`units-and-jobs.md` 11). Then:
  - **if drawn**: an end callback is armed on `BU0`'s main layer, and the layer is started from
    frame 0 at 5 fps, mode "once + callback". The town hall "builds itself up" through its 10
    stages in 2 s of real time. At the end the callback switches to action 1 (`MS0`). If it
    leaves the screen first, the callback fires at once (`00445550`);
  - **not drawn**: action 1 at once.
- This is the only stage replay in the game.

---

## 4. Layer triggers

### 4.1 Doors (C)

Simulation side (building +0xAC = door counter):

- **Entering** (`units-and-jobs.md` 4.4): when the head of the door queue is admitted, the counter
  goes up by 1. When it goes **0 → 1**, message **0x2B "door open"** is sent (`00460e10`). This
  does not happen at construction sites or for builders, which do not enter.
  - When the unit has entered (`00460ed0`), the counter goes down by 1, and message **5
    "unit entered"** is sent with the unit.
  - If the enter job is destroyed while it held the door open, the counter goes down. At 0,
    message **0x2C "door close"** is sent (`00479f40`).
- **Leaving** (job 0x0D, first run 10 ticks after the eject): the counter goes up by 1 and on
  0 → 1 message 0x2B "door open" is sent (`0047a530`/`0047a980`; correction: an earlier version
  of this text said the counter was not touched). The unit is put outside 10, 15, 20 or 25 ticks
  later (message 0x64; `units-and-jobs.md` 4.10), and then the counter goes down by 1
  (`004613f0`).
- **Timing on entry**: the door-open message goes out when the unit is admitted; the unit
  disappears (message 5) **5 ticks later** if it already stands on the entrance, later if it
  still has to step onto it (`units-and-jobs.md` 4.10). So the door is about 5/7 open when the
  unit vanishes, and then closes from the fully open frame.

Display side. The door layer runs at its descriptor speed (7 fps):

| event | door layer |
|---|---|
| 0x2B open (`00436890`) | start from frame 0, mode "once": frames 0 → n-1, then **stays open** |
| 5 unit entered (`004351d0`) | **close**: start from frame 0 with mode "once + reverse": frames n-1 → 0, then stays closed |
| 0x64 unit placed outside (`00435410`) | close, same as above, on the building the unit left |
| 0x2C close (`004368c0`) | close, same as above |

- A close always starts from the **fully open** frame, even if the door had not finished
  opening.
- With 5-frame doors (most; Sajiki 3..4, a few 6 or 8), opening takes about 0.7 s of real time.
  The door then stays open until the unit is inside or outside. For a unit leaving, that is
  10 ticks, or more while the entrance is taken.
- Several units leaving one after another (births, collapse): the door opens once (counter
  0 → n), and **every** placement sends 0x64, so the door closes at the first placement and then
  jumps back to fully open and closes again at each further one, about every 5 ticks (quirk).
- Units inside a building are not drawn, so they cannot be clicked (section 8).

### 4.2 Work layers (C)

| message | handler | effect |
|---|---|---|
| 0x2D "work on" | `004368f0` | start every work layer from frame 0 with speed = layer speed (7) and mode = layer flags (32: loop; 98: once and hold) |
| 0x40 "work off" | `00436940` | stop every work layer (freeze) |
| 0x2E "activated" | `004366b0` | set the display's **active** flag (+0x1FD, also used for building vision, `fog-of-war.md`); **if** the building is not a training building (class ≠ 5) **and** has no product (+0x11C = -1), start every work layer as for 0x2D |
| 0x2F "deactivated" | `004367c0` | clear the active flag; stop every work layer |

Who sends 0x2D and 0x40:

- **Training** (`units-and-jobs.md` 9): 0x2D when a training run starts, which needs a unit
  inside and all goods present. 0x40 when the trained unit is finished, or when the training
  order job ends (`00475bb0`). So the school clock, the barracks flag and so on move **only
  while somebody is being trained**. Between runs they stay frozen.
- **Production** (`units-and-jobs.md` 8): 0x2D when the inputs are complete and consumed. 0x40
  when the unit is delivered (`00476380`), or when the order ends. Re-activation of a building
  whose production job still exists sends 0x2D at once (`0045fa40`).
- Service buildings (tavern, police, embassy, ...): their `PE0` loops for as long as the building
  is active.

### 4.3 Random layers (C, `00436260`)

See 5.1 for the timer. When it fires for a building:

1. Nothing happens unless the building is **active** (display +0x1FD).
2. If the building has random layers, one is chosen uniformly: `rand() mod count`.
3. The chosen layer starts from frame 0 with speed = layer speed (7) and mode = layer flags (66
   or 67).
4. If the building record has a sound (+0x08 ≠ 0), that sample (`sfx_<sound>.wav`) plays once,
   positioned in 3-D from the object's screen position (x and y relative to the view centre
   × 0.5, depth from zoom). Only if the object is drawn.

This is the **only** way a building plays its record sound: Amazon/Pimmon temple 28, Pimmon
mage tower 30. The record's sound frame (+0x04) is not used for buildings.
- *(I)*: the Amazon armoury's sound 19 never plays, because its only `RA0` is a work layer
  (flags 98), so its random list is empty.
- Buildings with random layers: Amazon alchemist hut (`RA0`, `RA1`), cocoa plantation, temple,
  confectionery, laboratory, watchtower, small house (laundry); Pimmon temple, mage tower,
  watchtower, distillery (`RA0..RA3`); Sajiki bank, laboratory, police station.

So an Amazon small house waves its laundry once on average every 17.5 s, only while on screen
and active. A temple rings at the same rate.

---

## 5. The display's own idle driver (C, `00436260`, called from `00445550`)

### 5.1 Timer

Every display object has an interval and a timer start:

- **Interval** = 5000 + `rand()` mod 25000 ms (5.0 .. 29.999 s, uniform). It is drawn when the
  display object is created (`00433e10`), after every firing, whenever the object leaves the
  screen, and whenever the timer is reset.
- **Timer start** = "not started" (-1) initially.

Once per redraw, for **every object in the drawn list** (on screen and visible under fog):

1. If the object is moving (screen offset not zero) or playing an action animation (+0x1F1):
   reset the timer (new interval, "not started").
2. Else, if not started: start = now.
3. Else, if now - start <= interval: nothing.
4. Else **fire**: draw a new interval, reset the timer (it restarts on the next redraw), and act
   by record kind:
   - kind 1 (building) and other kind-2 objects: 4.3;
   - kind 0 (unit): 5.2;
   - Gold, kind 2 types 41..45 (fish): 5.3.

Objects off screen never fire. Their timer is reset when they leave the drawn list. There is no
per-object phase beyond this random interval and the moment the object came into view.

### 5.2 Unit idle fidgets (C; answers `units-and-jobs.md` open point 7)

When a unit's timer fires:

1. Draw `rand()` mod 2. On 0: if the unit has an idle sprite `ID3`, use "idle facing 3". Else, if
   it has `ID5`, use "idle facing 5".
2. Otherwise (1, or no such sprite): "turn to direction `rand()` mod 8", no idle animation.
3. The choice is sent as **command 0x2A** through the client's outgoing command queue, the same
   queue as player orders.
4. The simulation runs it (`00452000`) only if the unit has no job. If the unit carries goods
   (+0x3C > 0), the idle animation part is dropped. The command creates job 0x1F (turn, then
   optionally action 3) with first run after 1 tick.

Gold excludes ship types 64..67 from fidgets.

### 5.3 Gold: fish leap (C, `dvge.exe` `0043a210`)

- A fish (group 6, types 41..45, `Addon.od` `RS\VE\FISHn`) rests on slot 0 `MS0`, a 3×3 sprite
  of 9 pixels: practically invisible.
- When its timer fires (5.1, on screen only), it plays its `ID0` row (action 3) **once** as an
  action animation:
  - start frame 0, no repeat;
  - duration = frames × tick_ms × 10 / speed, with speed = the `ID0` descriptor speed **5**. That
    is 2 ticks per frame: 12 ticks for the 6-frame fish 1..3, 18 for the 9-frame fish 4;
  - sound frame = record +0x04 (0). The fish records have no sound.
- At the end it returns to its base action 0 (`MS0`). The timer is held while the leap plays, so
  the next interval starts after the leap.
- A caught fish (`addon.md` 6.2) looks the same until it is removed.

### 5.4 Which random generator (C)

Every draw above, including the interval, the layer choice, the fidget choice and the direction,
uses the C runtime `rand()` (`004936b9`). That is the **one global generator the simulation also
uses** (`economy.md` 3.2). In the original, display randomness therefore perturbs the simulation
stream. It depends on what is on screen and on wall-clock time.

**Rebuild rule:** use a separate, non-deterministic **display RNG** for all of section 5 and for
4.3. The fidget (5.2) is a simulation effect. If we keep it, it must travel as a normal lockstep
command carrying its already-chosen parameters, so that every peer applies the same thing.

---

## 6. Placement preview ("ghost") (C, `00441c40`, class `00433020`, `00433160`, `00433330`)

### 6.1 Content

- When placement starts, a separate picture object is built from the **finished slot** (OD slot
  1, `MS0` with all its layers) of the chosen building type, using a **new set of layer
  players**.
- Those players are never started, so **every layer shows frame 0**: door closed, clock, wheel,
  flags, Sajiki pupation body and so on, all at their first frame. The parts that fill `MS0`'s
  holes are therefore **present**, but **not animated**.
- The picture is rebuilt only when the allowed/forbidden state flips or the zoom changes. There
  is no per-frame update for the ghost.
- *Note on the observation "the original animates the moving parts in the preview": not supported
  by the code (GOG and Gold are identical here). The visible difference to our build is that ours
  draws only `MS0`, so the preview has holes where the parts belong.*

### 6.2 Colour and blending

After composition, every pixel keeps only the **top 5 bits of its green channel**
(16-bit 5-6-5 framebuffer):

- **allowed**: those bits stay in green; red = blue = 0. The result is a green monochrome image
  of the building with its shading.
- **forbidden**: the same 5 bits move into **red**; green = blue = 0. The result is a red
  monochrome image.

8-bit equivalent: allowed (0, G, 0), forbidden (G, 0, 0), where G = the sprite's green value
rounded down to 5 bits. Alpha is unchanged.

The ghost uses the **normal sprite blit** (`00433330`):

- premultiplied colour;
- alpha quantised to 16 steps: alpha >= 240 is drawn opaque, alpha <= 15 is skipped;
- otherwise dest = dest × (256 - alpha)/256 (in 1/16 steps) + colour.

There is **no extra transparency**. Opaque parts of the building are opaque green or red; only
soft edges and the drop shadow are see-through. *(The impression of transparency comes from the
monochrome dark-green rendering. I)*

- Position: anchored like the real building at the hovered cell. Scale = current zoom.
- Validity: `fog-of-war.md` 6 (footprint grown by one cell, all cells currently visible, plus
  the type's placement mask).

---

## 7. Selection feedback

### 7.1 Highlight (C, `00435850`; Gold identical)

- **No ring, no box, no flashing.** A selected object has its flag +0x118 set. Its composite
  picture is recomputed (2.1) with a **blue boost** applied to every pixel whose alpha > 31:
  - blue₅' = ((alpha × 31 / 256, lowest bit cleared) + (blue₅, lowest bit cleared)) / 2
  - red and green are unchanged.

  In 8-bit terms this is B' ≈ (B + alpha) / 2 on premultiplied colour. An opaque pixel moves
  halfway to full blue in its blue channel only. Light and fog brightness are applied first.
- The tint is applied to **every selected object of every kind**: own units, a foreign unit,
  a building, a nature object. It is steady for as long as the object stays selected.
  Deselecting rebuilds the plain picture.

### 7.2 Sounds (C; samples indexed from the `sfx_%03d.wav` table, entry i = file i+1, `00486cc0`)

| action | sample | code |
|---|---|---|
| click, box or double-click that leaves a **non-empty** selection | `sfx_043.wav` | `004404a0`, `00440e40` |
| right-click on the ground with own units selected (move) | `sfx_057.wav` | `00441440` |
| right-click on the **minimap** with own units selected (move) | `sfx_057.wav`, the same sample, unpositioned | `0044db30` |
| right-click on an object with own units selected (order on target) | `sfx_058.wav` | `00441440` |
| recall a stored group (number key) | `sfx_068.wav` | `004418c0` |
| store a group (number key with modifier) | `sfx_069.wav` | `004418c0` |
| UI buttons (panel, menus) | `sfx_042.wav` on mouse down | `side-panel.md` 3.1 |

- The selection sound is the same for every object type and race. There are **no
  acknowledgement voices** per unit or per race.
- The Gold table is laid out the same way (Gold selection sample = entry 42 → `sfx_043`).
- `sfx_065..069` ship with the Gold data. Whether the GOG install has them was not checked
  *(uncertain)*. A missing file just stays silent.

### 7.3 Enhanced Edition: selection rings (our addition, not in the original)

Comfort option "Auswahlringe" (setting `selectionRings`, Einstellungen → Erweitert; off by
default). Enhanced Edition only: in Classic `comfortOn` counts it as off whatever is stored, so
Classic never draws a ring and keeps 7.1 exactly. Display only; the selection rules (section 8)
are unchanged.

**What.** Every selected object that is drawn in this frame gets a thin ellipse on the ground
under it, in the colour of its nation. While the option is on, the ring **replaces** the blue
boost of 7.1 (decision below).

**Where: the footprint as drawn.**

- A sprite's OD anchor is put on the screen point of the simulation cell's centre
  (x + 0.5, y + 0.5) at the cell's height; a walker's is its destination minus the drawn step
  offset, with the height between the two cells (`unit-motion.md` 2.3). But a cell is drawn
  centred on its **grid vertex**: tile and height of cell (x, y) belong to vertex (x, y)
  (`terrain-drawing.md` "Tiles belong to vertices"). The pictures are drawn to match: every
  object stands on the footprint diamond whose **front (bottom) corner is the anchor point**,
  i.e. x + 0.5 − sizeX .. x + 0.5 by y + 0.5 − sizeY .. y + 0.5.
- Checked against the data (D, GOG and Gold `dv.OD` / `dv.gd`, the lowest pixel with alpha > 192
  in the first frame of the slot shown): the 75 walkers of the three nations (types 9..33, walk
  row, direction 3) end a median 17 px above the anchor point (quartiles 13 and 18, all of them
  −2..20: tools, legs and long bodies reach lower), the standing trees (`CA0`) 17..20 px, the
  animals 9..22 px. That is about half a cell (22 px), their feet being their lowest pixels. The
  finished buildings' front corners end a median 6 px above it (quartiles 2 and 14). Objects
  that fill most of their cell reach down to the anchor point itself: stones (−9..6), bushes
  (4..8), mounts (types 34, 35: −6..10), ships (−44..10, hull and oars), the add-on palms' root
  stocks (0..8); the larger radii below cover them. *(I)* The same half cell is the +22 of the
  garrison feet (13.2).
- So the ring's centre is the **centre of that footprint**: the anchor point moved by
  (−sizeX / 2, −sizeY / 2) cells at the same height, which is
  ((sizeX − sizeY) × 16, −(sizeX + sizeY) × 11) px at zoom 1 (times the zoom). Units, animals,
  ships and every nature object count as 1 × 1: their ring is centred 22 px above the anchor
  point, on the grid vertex of their cell. Buildings and construction sites use the record
  footprint (+sizeX, +sizeY: 1 × 1 watchtowers up to 4 × 4).
- The ring is derived from the same anchor point as the sprite, so it follows a walker mid-step
  in both movement modes (the original's whole-pixel step drawing and smooth movement), the
  height between cells, every zoom and every camera position. It is a flat ellipse at the
  object's drawn height, not bent over the terrain (building footprints are levelled, the other
  rings are small).

**Size.** A circle of radius r cells on the ground, drawn as an upright ellipse with semi-axes
r × 32√2 and r × 22√2 px at zoom 1 (the projection's 64 : 44 proportions):

| object | r (cells) |
|---|---|
| building, construction site | half the footprint's diagonal × 1.12: the circle through the four corners, a little wider so that its front arc shows in front of the walls |
| unit | 0.45 |
| mount (types 34, 35) | 0.6 |
| ship: fishing boat 64, light warship 65 | 1.15 |
| ship: heavy warship 66, transport 67 | 1.3 |
| animal (class 7) | 0.4 |
| tree (class 8) | 0.5; the add-on palms (types 46..49) 0.75 |
| other nature (bushes, stones, crops, rubble, meat) | 0.65 |

**Look.** An anti-aliased analytic ellipse, so the line keeps its width at every zoom: the
coloured line is 1 + 0.6 × zoom device px wide, clamped to 1.3..2.6 (times the device pixel
ratio), at 95 % opacity, with a dark rim of the same hue (the colour × 0.22, 60 % opacity) 1 px
wide on both sides. An object drawn dimmed by the fog (explored, not in sight) gets its ring at
half brightness.

**Colours**, by the object's owner race:

| owner | colour (RGB) |
|---|---|
| Amazons | red (255, 61, 51) |
| Pimmons | blue (64, 173, 255) |
| Sajiki | gold (255, 204, 41) |
| no nation: animals, trees, stones, bushes, crops | off-white (237, 235, 219) |

Near the minimap's nation colours (`ui/side-panel.md` 6.2), a little lighter and warmer so they
read on meadow, dry grass, orange earth, snow and water; the dark rim carries them on snow and
pale ground. Checked in screenshots: all three and the neutral colour on meadow and earth, all
three on snow and on dry grass, blue and gold on water.

**Order.** Ground decals, like the border stones (`territory.md`): all rings are drawn after the
terrain and the stones and before every object. Anything standing in front of a ring covers it,
the part of a building's ring behind the building is hidden by the building itself, and a unit
standing behind a building or a tree may show no ring at all.

**No blue tint with rings** (decision, December 2026, from side-by-side screenshots): with both,
the tint turns Amazons and Pimmons purple and contradicts the nation colour of their ring; the
ring alone reads clearly. Option off: the blue boost of 7.1 as in the original.

*Our build:* `src/client/selection-rings.ts` (footprint centre, radius, colours, stroke;
`test/selection-rings.test.ts`), `src/client/ring-renderer.ts` (the decal pass), collected in
`main.ts sprites()`. Before December 2026 the ring was a fixed 40 × 22 px picture (130 × 66 for
ships) in one pale yellow, centred on the anchor point itself: half a cell below every unit's
feet, and on a building's front corner (small and mostly hidden) instead of around its
footprint; the blue boost stayed on, and the ring was drawn just before its object in the depth
order, over the objects behind it.

---

## 8. What can be clicked (C, `004404a0` single click and box, `00440e40` double click)

Candidates:

- only objects in this frame's **drawn list** (on screen; fog rules of `fog-of-war.md` 5.2);
- only objects whose "alive/selectable" flag (+0x1FC) is set. It is set at creation and cleared
  when the object dies or is removed (`00434840`).

Units inside buildings are not drawn, so they cannot be clicked. Garrison units on an outpost
are drawn, but only as part of their building's entry (section 13); they are not entries of the
drawn list themselves, so they cannot be clicked or boxed either (C).

**Hit test**: a mouse-up whose drag rectangle is at most 3 px in both directions is a **click**.
A larger one is a **box**.

- Click: the rectangle is grown by 2 px on every side. An object is hit if any pixel of its
  current composite picture inside that rectangle has **alpha > 192**.
- Box: every object with such a pixel inside the box is hit.
- Pixel accuracy means the transparent holes and shadows of sprites do not count.

**Categories**, by record kind (+0xA4):

| category | members | max |
|---|---|---|
| own units | kind 0, owner = local player, not a criminal (type 12) | 12 |
| other units | kind 0, foreign, or own criminals (inspect only) | 1 |
| nature, not trees | kind 2 except class 8 (bushes, stones, crops, rubble, animals) | 1 |
| own building | kind 1, own | 1 |
| foreign building | kind 1, foreign | 1 |
| trees | kind 2, class 8 | 1 |

*Enhanced Edition (our addition, `docs/game/enhanced-edition.md` R4):* the "own units" maximum is
**100** instead of 12, for the box, Shift / Ctrl and the double click (`client/picking.ts`
`ownUnitsMax`); every rule below stays, with that number in place of 12. Classic keeps 12.

- **Order on overlap (C, `004404a0`, `00440e40`; Gold the same):**
  - The world frame draws the drawn list from head to tail, painter's style (`00443a10`). Each
    object is followed directly by its garrison units, and the placement ghost comes last. The
    list is built back to front by the depth sort in `00445e40` (rules in section 12). The **tail is the frontmost
    object**.
  - The click and box test walk the same list in **reverse**, from the tail to the head, so
    **front to back**.
  - **Within a category the frontmost hit wins.** On a click only the first hit per category
    counts. A porter standing in front of another unit is the one selected. In a box with more
    than 12 own units, the 12 frontmost are kept.
  - The double click also takes the frontmost unit under the cursor.
- **Across categories depth does not matter.** The priority below decides. An own unit standing
  behind a foreign unit or a building still wins. (The Enhanced Edition's silhouettes, section 15,
  show such a hidden unit; the rule stays as it is.)
- The new selection is the **first non-empty category in this priority**: own units, other
  units, nature (not trees), own building, foreign building, trees. A box over units and a
  building therefore selects the units.
- Shift or Ctrl keep the current selection of the same category and add to it. Ctrl on an object
  that is already selected removes it.
- **Double click** (within the system double-click time of the previous mouse-up): selects every
  own unit of the clicked unit's type (not criminals) within **radius 5 cells** of it that is
  drawn, up to 12. In detail (C, `00440e40`):
  - The second mouse-up runs this routine **instead of** the click routine. Without Shift/Ctrl
    it first empties every category (the first click's selection is dropped).
  - It walks the drawn list front to back and stops at the **first unit** (kind 0, any owner)
    whose picture is hit; buildings and nature in front of it are passed over. That unit U is
    added to "own units" only if it is own and not a criminal.
  - Then every drawn unit within 5 cells of U whose record **type number** equals U's, that is
    own and is not a criminal, is added (up to 12). The race is not compared, so a double click
    on a foreign porter selects the own porters standing around it (quirk).
  - A double click whose frontmost unit is a **criminal** therefore adds nothing: without
    Shift/Ctrl the selection ends **empty** (no click sound, empty side panel); with Shift/Ctrl
    the previous selection stays.
  - (I) When no unit is hit at all, the routine still compares types with the last object it
    looked at, which almost never matches, so a double click on a building or a tree normally
    also ends with an empty selection. *Our build keeps the single-click result in that case.*
- **Criminals** (type 12) of the local player are never commandable: inspect only, see
  `docs/game/combat.md` 12.6 for the full list (box, panel, right click, cursor, fog).
- **Gold:** kind 2 types **41..45 (fish)** are skipped in click and box selection
  (`dvge.exe` `004449e6` area). Fish can never be selected or inspected. Everything else is as in
  GOG.
- Right-click target search (`00441440`): section 8.1.

### 8.1 Right-click target (C, `00441440`; Gold the same)

A right-button release in the world view, while the current selection is a non-empty set of
own units (the "own units" category of section 8), picks a target as follows.

- **Only a click counts.** The press-to-release rectangle must be under 10 px in both
  directions; a larger right-drag issues nothing.
- **Same hit test as a left click**: candidates are the objects of this frame's drawn list
  whose alive flag (+0x1FC) is set. The press point's rectangle is grown by 2 px on every side,
  and an object is hit if any pixel of its **current composite picture** (all layers: body,
  roof, door, work and random layers alike, section 2.1) inside the rectangle has alpha > 192.
  There is **no footprint or ground-cell test** and no distance tolerance. A building is
  therefore hit anywhere on its visible sprite (walls, roof, chimney, door), and not on
  transparent gaps or on ground cells of its footprint that the sprite does not cover.
- **The door is not special.** The door is just a layer of the building's own picture, so a
  click on it hits the building exactly like a click on the wall.
- **Depth inside a category**: the drawn list is walked from head (back) to tail (front), and a
  later hit replaces an earlier one, so the **frontmost** hit of each category is kept.
- **Categories and priority** (record kind +0xA4; "own" = record race +0xA0 equal to the
  local player's race, i.e. own objects in practice):

  | priority | category |
  |---|---|
  | 1 | foreign unit (kind 0, other race) |
  | 2 | own unit (kind 0) |
  | 3 | nature, not a tree (kind 2, class ≠ 8: bushes, stones, crops, rubble, animals) |
  | 4 | foreign building (kind 1) |
  | 5 | own building (kind 1) |
  | 6 | tree (kind 2, class 8) |

  The first non-empty category gives the target. As with selection, depth across categories
  does not matter: a unit standing in front of or behind a building wins over it.
- **Result**:
  - a target was found → "order on target" command (0x15) with the target and a flag "target
    is own" (1 for own units and own buildings, else 0), sample `sfx_058` (7.2);
  - nothing was hit → "move" command (0x14) to the ground cell under the press point,
    sample `sfx_057`.
  Both samples play unpositioned (centre, full volume), once per command, not per unit.
- Whether the order is valid (enter which building, harvest, attack, …) is decided by the
  simulation, not here (`docs/game/units-and-jobs.md`, `combat.md` 2).

**Ours (deviation, kept on purpose):** a selected unit itself is not a candidate, so a
right-click on a building with a selected unit standing in front of its door still targets
the building. In the original that click would target the own unit.

**Minimap right-click** (`0044db30`): with own units selected, a right click on the minimap
issues the same "move" command (0x14) to the clicked cell and plays the same `sfx_057`
unpositioned, exactly like a move by right-click in the world view. It never targets an
object (`docs/ui/side-panel.md` 6.2).

---

## 9. Simulation → display messages used here (C, id table at `0x4AFCDC`)

| id | meaning on the display | handler |
|---|---|---|
| 5 | unit entered building: the unit is no longer drawn; the building's door closes; a garrison unit (flag 4) is attached to the building's garrison list instead (13.1) | `00455ad0` → `004351d0` |
| 6 | construction stage + 1 | `00455bb0` |
| 7 | set action (value): reselect the slot. Values 0 and 4 also become the base action. Building completion sends 1 | `00455c90` |
| 0x19 | start action animation (action, sound frame, repeat); also sets the remaining step offset to 0, so the object is drawn on its cell at once (`unit-motion.md` 3). At its end the object returns to its base action, where a main sprite with its own speed starts looping (2.3). A ripening crop gets action 1, sound frame 0, repeat 0 (section 14) | `00456490` |
| 0x26 | set the frame of the current slot (a planted tree's growth step, depletion stage); ignored while an action plays. A growing crop gets none (section 14) | `004567d0` |
| 0x27 | stop action animation | `00456390` |
| 0x2A | (client → simulation) idle fidget command, 5.2 | `00452000` |
| 0x2B / 0x2C | door open / close | `004568a0` / `004568e0` |
| 0x2D / 0x40 | work layers on / off | `00456920` / `00456960` |
| 0x2E / 0x2F | building activated / deactivated | `004569a0` / `004569e0` |
| 0x30 | founded town hall finished: stage replay, section 3 (only the founding job sends it) | `00456a40` |
| 0x64 | unit placed on a cell (left a building); the door of the building it left closes; with flag 4 the unit is first removed from that building's garrison list (13.1) | `00455b30` → `00435410` |
| 0x1E | object died: removed from its cells and the drawn list; a unit spawns its death effect, a building nothing (`combat.md` 10.3) | `00456770` → `00434840` |
| 0x49 | building collapse starts: show `BU0` at stage k, and play `Sfx_053.wav` if drawn (`combat.md` 10.3) | `00457aa0` |
| 0x4A | collapse step: `BU0` stage − 1 | `00457c90` |

**Unit and nature pictures**, briefly (details in `units-and-jobs.md` 3.3, 7.4, 10):

- Walking units advance one frame of their walk row each time their on-screen offset changes by
  more than 3 px (`00442390`), so the walk cycle follows the distance moved.
- Action animations (0x19) are time-based: frames × tick_ms × 10 / speed.
- Nature stages are set by 0x26 (depletion, a planted tree's growth). Crops are the exception:
  no frame message while growing, one action animation when ripe (section 14).

---

## 10. Differences to our current client (for the implementer, not code)

1. `looks.ts` loops `PE0`/`RA*` layers permanently and in phase for all buildings. It should:
   - keep them at frame 0, or frozen;
   - run work layers only per 4.2;
   - fire random layers per 4.3/5.1, with a display RNG, on screen only.
2. Layers must come from the OD layer list (section 1), not from name guessing.
   - The Amazon houses' door is named `AZ\BU\WOHN\DO` / `WOHNGROSS\DO`. Our name guess finds no
     door there, so a transparent hole is left where the door belongs.
   - Doors should follow 4.1 (open on 0x2B-equivalent events, close when the unit is in or out),
     at 7 fps real time.
3. Every layer must always be drawn. A layer that is missing or skipped shows as a hole. Example:
   the Sajiki school is entirely its `PE0`.
4. The preview should compose `MS0` with all layers at frame 0 and recolour as in 6.2. The
   original does not animate the preview.
5. Selection:
   - drop the ring and use the blue boost of 7.1;
   - play `sfx_043` on a non-empty selection, and `sfx_057`/`sfx_058` on orders;
   - use pixel-accurate picking with the category priority of section 8;
   - fish are not clickable.
6. Fish rest on `MS0` and leap once per random interval (5.3); they do not loop `ID0`.
7. Building sounds: play the record sound when a random layer fires (4.3), not on a frame of a
   loop.
8. *(Done October 2026.)* Doors (4.1, `units-and-jobs.md` 4.10): driven by the simulation's
   door-open / door-close ticks (`unit-motion.md` 7.4).
9. *(Done October 2026.)* Draw order: section 12.6.
10. *(Done October 2026.)* Collapse: `Sfx_053.wav` once when the collapse starts (`combat.md` 10.3.1).
11. *(Done December 2026, 14.4.)* Crops (section 14): `ST0` frame 0 while growing (our client
    advanced the growth frames with time), the `ST0` row once at ripening (our client switched
    straight to `MS0`), and the Sajiki `MS0` loop at 7 fps until removal (our client showed `MS0`
    frame 0).

---

## 11. Open points

- Whether layer animations and the idle timer run while the game is paused (real-time timers;
  the redraw loop was not traced against the pause flag).
- *(Resolved: section 13.)* Garrison units on outposts: the k-th unit's ground point is drawn at
  building-canvas pixel (points[k].x, points[k].y + 22), i.e. 22 px **below** the stored point;
  the sign is confirmed against the outpost sprites (13.2).
- The initial construction stage of sites created by map load with partial progress.
- Whether projectiles and effects can ever be clicked. They are kind 2 group 7 objects. They do
  enter the drawn list through the per-cell effect table (section 12.1, 12.4; *I* that this is
  the same list the click test walks); whether their selectable flag is set was not checked.

---

## 12. Draw order of world objects (C, frame builder `00445e40`, helpers `00445d60`, `00446c20`; frame `00443a10`)

Display only. Nothing here touches the simulation. Rules for units, buildings, construction
sites, nature objects (trees, bushes, stones, crops, rubble, animals) and effects.

### 12.1 Which objects take part, and at which cell

- The frame builder walks a screen-aligned grid of map cells that covers the view plus a margin.
  For every cell it reads the cell's **object index** (`fog-of-war.md` 1.1). An object is taken
  only at the cell that is its **anchor**, which is the cell whose flag 0x80 is set:
  - a unit: its cell. For a **walking** unit that is the **destination cell** of the current
    step, because the index moves at the start of the step (`unit-motion.md` 2.2). The unit is
    still drawn at its interpolated position;
  - a nature object: its cell;
  - a building or construction site: the footprint's **max corner**, its front corner on screen.
    Its other footprint cells hold its index too, but are never a draw position.
- A cell holds one index, so **only the object whose index is on a cell is drawn**. Units inside
  buildings (index removed on entry) and units born inside (never put on a cell) are not drawn
  (`units-and-jobs.md` 4.10).
- Fog decides per anchor whether the object is drawn (`fog-of-war.md` 5.2).
- **Effects** (projectiles, impacts, death animations) have no index. They are kept in a per-cell
  side table (cell flag 0x20, `00449550`/`00449710`) and are put into the list at their cell
  (12.4).

### 12.2 Base order

1. **Rows**: all cells with the same x + y form one row; on flat ground that is one screen line.
   Rows go from the smallest x + y (far, top of the screen) to the largest (near, bottom).
2. **Within a row**: left to right on screen, i.e. increasing y − x.
3. Earlier is drawn first (behind). Height, sprite size and object kind are **not** part of the
   key. No two objects share an anchor cell, so there are no ties.

### 12.3 Exception: objects in front of a building's face

For an object anchored at (x, y), the builder looks at the two cells directly behind it:
(x − 1, y) (screen up-right) and (x, y − 1) (screen up-left). A neighbour **counts** if it holds the
index of another object and is **not** that object's anchor. Only a building's (or site's)
footprint cells other than the front corner can count.

- Neither counts: base order.
- One counts: the object is **deferred and drawn right after that building** (after its
  garrison), whatever its row. Several objects deferred to one building keep their base order.
- Both count, for two different buildings: it goes with the building whose anchor has the larger
  x + y (the one drawn later); on equal sums, with the building at (x, y − 1).
- Exception: the (x, y − 1) neighbour is ignored when its building is the object drawn last in
  base order. That is the case for the cell right after the front corner in the same row. Such
  an object is drawn right after the building anyway.

For a building with anchor (X, Y) and footprint X − sx + 1 .. X by Y − sy + 1 .. Y this gives:

| cells | screen | drawn |
|---|---|---|
| (X + 1, y) for Y − sy + 1 ≤ y ≤ Y − 1 | in front of the +x face (bottom-left side) | **after** the building (deferred) |
| (x, Y + 1) for X − sx + 1 ≤ x ≤ X − 1 | in front of the +y face (bottom-right side) | **after** the building (deferred, or base order for x = X − 1) |
| (X + 1, Y), (X, Y + 1), (X + 1, Y + 1) and every later row | in front of the corner | after (base order) |
| cells beside the back faces, earlier rows | up-left / up-right of the building | **before** the building; its sprite may cover them |

So any unit on the ring cells along the two front faces is always drawn over the building. Every
**entrance cell** of the base game lies there (door offsets (−1, +1), (+1, −1), (−2, +1),
(+1, −2); `units-and-jobs.md` 4.10), so a unit at a door is always in front of the door
picture. The only exception is the watchtower (door (0, −1)): its entrance is behind the 1×1
tower, and a unit there is drawn before it.

Buildings never depend on anything (the cells behind their anchor are their own), so buildings
are ordered among themselves only by anchor row and column.

*(I by reading)* A deferred object is drawn only when its building is appended. If the
building's anchor is outside the scanned grid or not drawn, the deferred object is not drawn in
that frame either.

### 12.4 What a frame draws, in order (`00443a10`)

1. terrain;
2. town-border markers;
3. the object list of 12.2/12.3. Each building is followed at once by its garrison units
   (section 13). Effects are inserted in base order at their cell, after the object anchored on
   that cell, and are **never** deferred (an impact on a cell behind a building's front face is
   drawn before the building). An effect's cell is fixed when it is created: for a projectile
   and its impact explosion it is the **aim cell** (`projectiles.md` 1.1, 5.1), also while the
   projectile is still in the air. Aimed at a building's front corner (the usual case), both are
   drawn over the building;
4. the placement ghost (section 6).

The click and box tests walk the same list from the end (section 8).

### 12.5 Example: founding

The founder stands on the entrance (X − 1, Y + 1) of a Pimmon town hall (3×2, door (−1, +1)):
the same row as the hall's front corner, right after it. He is drawn after the site, and after
the finished hall. No part of the building is ever drawn over him. A porter waiting at
(X + 1, Y − 1), in front of the +x face, is scanned before the corner, deferred, and also drawn
after the hall.

### 12.6 Our build (implemented October 2026)

`src/client/draw-order.ts drawOrder` (pure, tested in `test/doors.test.ts`), used by
`src/client/main.ts sprites()`: anchor cells relative to the camera (no torus reordering), rows by
x + y, columns by y - x, the face exception, effects after the object on their cell. The
Enhanced Edition's selection rings are not in this order: they are ground decals drawn before
every object (7.3). The Enhanced Edition's rule D3 leaves static objects under black ground in
front of them out of the list (`fog-of-war.md` 5.2, `game/enhanced-edition.md` D3). Remaining
difference: an object deferred to a building that is not in this frame's list (off the scanned
area or fogged) is drawn in base order instead of not at all.

Former deviation, for reference: the client sorted by the drawn screen y plus a tiny id term; the
fix computes (row, column) from the simulation cell (destination for walkers), relative
to the camera so that the torus wrap does not reorder rows. Order by row, then column, then move
every object that meets 12.3 to directly after its building. No height term.

---

## 13. Garrison units on outposts (C, `004351d0`, `00435410`, `00435380`, `00445160`, `00443a10`; Gold identical)

Display only. The simulation side (who enters, targets, firing, leaving) is `docs/game/combat.md`
9; the per-slot points are odb +0x54.. (`docs/formats/odb.md`).

### 13.1 The garrison list

- Every building display object keeps a **garrison list** (display +0xAC, count +0xB4). A unit
  display object in it records its building (+0x200) and its **slot** (+0x204).
- Message 5 ("unit entered") with **flag 4**, which the simulation sends only for a class-2 unit
  entering an outpost (combat.md 9.2), appends the unit to the end of the list; its slot is the
  new list length − 1. The unit's index is taken off its cell as for any entering unit, so it
  leaves the drawn list (12.1). A unit already in another building's list is removed from that one
  first.
- **Quirk** (C by reading): if the outpost is **selected** when a garrison unit enters, it is
  removed from the current selection (its selected flag +0x118 is cleared). An open panel page of
  that outpost therefore loses its object. Not checked in game.
- Message 0x64 ("unit placed") with flag 4 removes the unit from its building's list and
  **renumbers** the remaining units 0, 1, 2... in list order.
- The eject itself sends nothing to the display. A unit that is sent out, or ejected by a collapse,
  stays drawn on the tower in its slot for the 20..35 ticks of its leave job and vanishes from the
  tower in the frame it appears at the door. Slots close up only then.
- So the slot order is the order of entering, as the simulation's occupant list, except that a
  unit on its way out still holds its slot here.

### 13.2 Where and how a garrison unit is drawn

Every frame, for each building in the drawn list, right after the building's own sprite (and its
layers) and before anything deferred to that building (12.3), each unit of its garrison list is
drawn in list order (slot 0 first):

- **Position**: the unit's sprite anchor (its feet) is put on the building's **sprite-canvas
  pixel (points[k].x, points[k].y + 22)**, k = slot. The building canvas is placed as always: its
  OD anchor on the screen point of the building's anchor cell. Both offsets are scaled by the
  zoom. Put differently, the feet are at screen point + (points[k].x − anchor.x,
  points[k].y + 22 − anchor.y) × zoom. The unit's own step offset and its stored cell play no
  part.
- **Sign, resolved** (D): composing each outpost's `MS0` with an archer whose feet sit 22 px
  below the point puts every archer on the platform or parapet floor of the tower; with 22 px
  above it they would float about 44 px over it. The +22 is therefore "lower on screen".
- **Picture**: the unit's normal display state. Its **direction** is its simulation facing: on
  entry the go-to facing (6, 2 or 3 by door, combat.md 9.2) or, for a map-load garrison, random;
  before each shot the strike turns it toward the target in 45° steps (combat.md 9.7), each step
  sending the facing message. Its **action**: the standing pose (base action walk, frame 0) while
  idle; the strike row `ST` once per shot (from the projectile message), then the standing pose
  again (`unit-motion.md` 3). The record sound plays at the sound frame as for any shooter.
- **Visibility**: the garrison's on-screen test uses the building's rectangle, and the units are
  drawn whenever their building is drawn. They have no fog test of their own (I: by the drawing
  path; the building is drawn under the fog rules of `fog-of-war.md` 5.2).
- **No idle fidgets**: the display's idle timer walks the drawn list (`00445550`), which holds the
  building, not its garrison (I by reading). Garrison units therefore only turn when they shoot.

Points (odb +0x54.., sprite-canvas pixels), the OD anchor, and the resulting feet position
relative to the anchor cell's ground point (x right, y up):

| outpost | OD anchor | slot 0 | slot 1 | slot 2 | further points |
|---|---|---|---|---|---|
| Amazon small (52) | 172, 207 | 155, 87: −17, 98 up | 201, 88: +29, 97 up | none | |
| Amazon large (53) | 173, 207 | 153, 35: −20, 150 up | 159, 60: −14, 125 up | 179, 67: +6, 118 up | |
| Pimmon small (52) | 177, 204 | 151, 97: −26, 85 up | 178, 114: +1, 68 up | 164, 118: −13, 64 up | 147, 98 and 199, 90 |
| Pimmon large (53) | 176, 205 | 216, 57: +40, 126 up | 137, 73: −39, 110 up | 151, 50: −25, 133 up | |
| Sajiki small (52) | 177, 206 | 176, 103: −1, 81 up | 152, 95: −25, 89 up | 174, 106: −3, 78 up | |
| Sajiki large (53) | 148, 214 | 176, 86: +28, 106 up | 147, 113: −1, 79 up | 208, 72: +60, 120 up | |

A slot without a stored point reads (0, 0): a unit there (an outpost filled beyond its capacity,
combat.md 9.1) is drawn with its feet at canvas pixel (0, 22), far up and left of the tower
(C by reading; not seen in game). The small Pimmon and Sajiki outposts have spare points for that
case, the Amazon small outpost has none.

### 13.3 Clicking

Garrison units cannot be clicked, boxed or double-clicked: the click and box tests walk only the
drawn list (section 8), and a garrison unit is not an entry of it (C). A click on the tower picks
the building. The player reaches the garrison only through the outpost's inhabitants page
(`docs/ui/side-panel.md` class 9).

### 13.4 Projectiles from the tower

The projectile starts at the outpost's cell with the launch offset outpost anchor − point[slot] +
shooter anchor − shooter point[d] (`docs/rendering/projectiles.md` 2.6). That offset lacks the
+22 of 13.2, so the shot leaves **22 px (× zoom) above** the drawn bow, hand or crossbow
(C by reading; a quirk of the original, barely visible).

### 13.5 Our client (implemented October 2026)

`src/client/garrison.ts` (`garrisonList`, `garrisonSlot`, `garrisonFeet`, `garrisonLaunch`),
`main.ts` (`sprites` → `garrison`), `effects.ts` (`launchOffset`); tests in
`test/garrison.test.ts`.

1. The garrison list is derived from the simulation: the class-2 units still inside the outpost
   (a unit on its way out stays inside until it is placed), in entry order. That is the list of
   13.1, slots closing up at placement. Each unit is drawn right after the building's own
   sprites in slot order (same draw-order group, before objects deferred to it), feet at canvas
   pixel (points[k].x, points[k].y + 22), with its own facing and action (`UnitDisplay`: standing
   pose, the strike row once per shot), dimmed with the building in explored fog. Garrison units
   are not in the drawn list: never clicked, boxed or double-clicked, and they get no idle
   fidgets.
2. The launch offset uses that slot; the 22 px launch quirk of 13.4 is kept.
3. The deselect quirk of 13.1 is not reproduced (not needed for play).


---

## 14. Farm crops (C; AN.exe `004638d0`, `00481e90`, `004020a0`, `00401fd0`, `004636b0`, display `00433e10`, `00456490`, `004425c0`; Gold `00469d50`, `0048d120`, `004023b0`, `004466a0`, identical)

The crops are the nature objects of classes 10..12 that farmers plant (`units-and-jobs.md` 7.6):
types 17..20 cocoa (Amazon), 21..24 mushrooms (Pimmon), 25..28 maggots (Sajiki). Each has two
slots in `dv.OD`: slot 0 `MS0` (the ripe picture) and slot 8 `ST0` (the growth row). Base game and
Gold have the same descriptors and records; `Addon.od` adds no crops.

### 14.1 What the display shows, from planting to pickup

| moment | simulation (`units-and-jobs.md` 7.5) | on screen |
|---|---|---|
| planted | the crop object is created: amount 0, stage 1, growth job (0x1D) with first run after **599 ticks**. Apart from the creation no message is sent | the display object starts on action 1 (`ST`, from product 0, 1.1), frame 0, main layer speed 0: **`ST0` frame 0, unchanged for the whole growth**. No frame or stage message reaches a growing crop |
| ripe (planting + 599 ticks) | `004020a0` (original name `DVResource::MadenGrow`): amount 1, removed when empty; **message 7 with value 0** (sent because the stage was 1), then **message 0x19: action 1, event frame 0, repeat count 0** | message 7: action 0 (`MS0` frame 0) and base action 0. Message 0x19 then plays the **`ST0` row once** as an action animation (`unit-motion.md` 3): duration T = F × tick_ms × 10 / 7 ms, that is F × 10/7 ticks (`ST0` speed −1 = 7); frame shown = floor((F − 1) × elapsed / T), so frames 0 .. F − 2 last T / (F − 1) each and the last frame is shown for one redraw only. Then the base action: **`MS0` frame 0**. For the Sajiki crops `MS0` has its own speed, so it starts looping (2.3) |
| waiting, a porter working on it (100 ticks), an animal eating it | reservation only | nothing changes. Cocoa and mushrooms are still pictures; the Sajiki `MS0` keeps looping |
| picked (porter, harvest job phase 2) or eaten (animal bite, 7.7.1) | remaining 1 → 0; the depletion update sends message 0x26 with frame (1 − 0) × F / 1 = F (F = `MS0` frames, not reduced: the crop is removed when empty), then the object dies (message 0x1E) in the same tick | the frame F wraps to 0 (the Sajiki loop restarts at frame 0, keeping its speed), then the crop is removed: in practice it simply disappears |
| a saved game is loaded | `00401fd0`: every crop without a growth job (= every ripe crop) runs `004020a0` again; amount and flags stay as they were, message 7 is not sent (stage already 0), **message 0x19 is sent again** | the ripening animation **plays once more**, then `MS0` (and the Sajiki loop, which a loaded display object would not have otherwise: loading re-creates the layer players at speed 0) *(I for the combined result; each step C)* |

The ripening event (frame 0) has no effect: crop records have no sound (+0x08 = 0) and the display
idle driver does nothing for nature objects (5.1, they are never active).

### 14.2 Per type (D, GOG and Gold `dv.OD` / `dv.gd` / `dv.odb`)

| types | race | `ST0` frames | ripening animation (seconds at a 100 ms tick) | `MS0` frames, speed | ripe picture |
|---|---|---|---|---|---|
| 17..20 cocoa `RS\VE\KAKO1..4` | Amazon | 8 | 80/7 ≈ 11.4 ticks, 1.14 s | 1, −1 | still |
| 21..24 mushrooms `RS\VE\PILZ1..4` | Pimmon | 4 | 40/7 ≈ 5.7 ticks, 0.57 s | 1, −1 | still |
| 25..28 maggots `RS\VE\FLEISCH1..4` | Sajiki | 6 | 60/7 ≈ 8.6 ticks, 0.86 s | **5, 7** | **loops, 7 frames per second** (one cycle 714 ms), wall clock |

All twelve records hold amount 1 (one raw material per crop). The pictures: cocoa `ST0` grows from
a sprout of a few pixels to the full bush, so a growing cocoa crop is practically invisible for its
599 ticks; mushrooms show 1, 2, 3, 4 caps and the ripe cluster; the Sajiki meats (25 ham,
26 chicken, 27 steak, 28 fish) gather maggots over `ST0`, and `MS0` shows the maggots moving. The
steak's `ST0` art runs the other way (many maggots at frame 0, few at frame 5), a quirk of the
data that the original shows as it is.

### 14.3 Timing details

- The ripening animation follows the game speed (tick_ms); the Sajiki loop does not (frames per
  second of wall clock, 2.3).
- The action update runs only for objects in the drawn list (`004421b0`; *I*: the list it walks is
  the one the frame builder fills and draws from, read from its users). A crop that ripens off
  screen keeps its animation pending; when it is first drawn its time is over, so it shows the
  last `ST0` frame for one redraw and then `MS0`, and the Sajiki loop starts at that moment. Once
  started, the loop keeps its phase while the crop is off screen.
- A crop that was ripe for a while does not replay when it scrolls into view; only a load replays
  it (14.1).

### 14.4 Our build (implemented December 2026)

`src/client/display.ts` `cropFrame` (state in `ObjDisplay`: the start tick, the phase, the ripe
loop as a `LayerPlayer`), `src/client/looks.ts` `cropRipeAt`, `isCrop` and the crop branch of
`Looks.view`, `main.ts` (`looks.restoredAt`); tests in `test/crop-display.test.ts`.

1. Growing (amount 0 with a growth job): `ST0` frame 0.
2. The ripening tick is derived on the client as planting tick + 599 (the crop's `actionTick`,
   set when the farmer makes it, plus the growth job's delay; the test checks that the simulation
   ripens it exactly then). The simulation is unchanged (no new field, same hash).
3. From that tick the `ST0` row plays once by simulation time (T = frames × 10 / 7 ticks, frame
   floor((frames − 1) × elapsed / T)); the first redraw after T shows the last frame, the next one
   switches to `MS0`. A crop not drawn meanwhile does the same when it is next drawn (14.3).
4. `MS0` with a speed other than −1 in `dv.OD` (the Sajiki crops) gets its own loop from that
   redraw on, at that speed in wall-clock milliseconds; it keeps running while the game is paused
   and while the crop is off screen. Other crops show `MS0` frame 0.
5. After a saved game is loaded, the ripening start is the load tick for every crop that was
   already ripe, so it replays once (14.1).
6. Not modelled: the frame message just before removal (invisible).
7. **Crops placed on a map** (for example the first Amazon mission, the fifth tutorial): settled
   December 2026 (`units-and-jobs.md` 7.5.3, C at instruction level). The original's map loader
   creates them like planted crops: `ST0` frame 0 until their 599-tick growth job, made at the
   load, runs on the 600th tick of the game, then the ripening animation and `MS0`. Ours does the
   same since then: a map crop's `actionTick` is 1 (the first tick after the load), so the client's
   ripening tick `actionTick` + 599 is tick 600, the tick the simulation ripens it. Before, our
   loader made them ripe at once and the client showed `MS0` from the start.

---

## 15. Enhanced Edition: unit silhouettes behind buildings and trees (our addition, not in the original)

Comfort option "Silhouetten" (setting `silhouettes`, Einstellungen → Erweitert; off by default;
English "Silhouettes", French "Silhouettes"). Enhanced Edition only: in Classic `comfortOn` counts
it as off whatever is stored, so Classic runs none of this and keeps its picture and its clicks
exactly. Display only: the simulation, the draw order (12) and the click rules (8) are unchanged.

**Why.** In the original a unit that walks behind a building or into a forest disappears: the
building or tree is drawn over it (12). Players lose workers that way and cannot see the enemy
soldier standing behind a house. With the option on, the hidden part of every such unit shows
through what hides it.

**What is shown.**

- Every **living unit** drawn in this frame, of any nation, ships included, gets a silhouette
  where an **occluder** drawn in front of it (later in the draw order of section 12) covers it:
  a building or construction site, or a nature object other than an animal or a Gold fish
  shoal (trees, the add-on palms, bushes, stones, crops, rubble; the same objects as the
  Enhanced rule D3 hides, `client/fog-occlusion.ts occludable`).
- Only the **covered pixels** show the silhouette. The pixels of a unit that are visible look
  exactly as without the option; a unit standing in the open changes in no pixel.
- **Not by other units.** Where the frontmost picture over a pixel is a unit, nothing shows, so
  units in a crowd never ghost through each other, and a unit standing in front of a building
  covers the silhouettes of the units behind that building like it covers the building.
- **Not by animals, effects, projectiles or the placement ghost.** They hide no unit, and where one
  of them is in front of the occluder it covers the silhouette like it covers the occluder.
- Not for dying units (they can no longer be clicked), not for the garrison soldiers drawn on an
  outpost (13: they belong to the building's picture and hide units behind it like the building),
  not for units inside buildings (not drawn).
- **Shadows** neither hide a unit nor become a silhouette. Every sprite stores its drop shadow as
  black pixels with partial alpha (`formats/gd.md` "Pixel values"): about 110 for buildings, about
  127 (some 155) for units, 130..183 for trees, almost never above 192 (D: GOG `dv.gd`, Gold
  `Addon.gd`; ship wakes are partial alpha too). So a picture covers a pixel only where its alpha
  is **above 192**, the same cut as the click test (8): a building's or tree's shadow falling on a
  unit does not count as covering it, a unit's own shadow is never drawn as a silhouette, and
  every silhouette pixel is a pixel that picks its unit. *(Our build has no "alpha shadows"
  switch in the renderer: the graphics menu stores the setting, but every sprite is always drawn
  with its shadow, so the cut does not depend on it.)*
- When several hidden units overlap behind one occluder, the frontmost of them shows at each
  pixel (one silhouette per pixel, so they do not add up to an opaque patch).

**Look.** The unit's shape in its nation colour, the colours of the selection rings (7.3: Amazons
red, Pimmons blue, Sajiki gold), at **50 %** opacity, shaded a little by the sprite's own
brightness (colour × (0.7 + 0.5 × brightness)) so arms, tools and bodies stay apart, with a
**darker rim** of the same hue (colour × 0.3, 75 % opacity) on the figure's outline (its texels
next to one at or below the cut). The rim was added after screenshots: a red Amazon silhouette on
a red roof was hard to read without it; with it, that one and gold Sajiki silhouettes on the
Pimmon hall's gold roof read by their outline. The rim is one sprite texel wide, so it scales
with the zoom.

**How (our build, on the GPU each frame; no extra pictures are made or stored).** After the frame's
objects are drawn, from the same atlas pages and composed building pictures:

1. *Depth pass*, colour writes off: the occluders, the units and the other pictures that matter
   are drawn again with a depth from their draw rank (later = nearer) and a stencil value for their
   role (occluder 1, unit 2, other 3), skipping texels with alpha ≤ 192. Afterwards every pixel
   holds the depth and role of its frontmost covering picture.
2. *Silhouette pass*: each unit is drawn again in its colour where its texel is above the cut, the
   depth test says something is in front of it, and the stencil says that frontmost thing is an
   occluder; no depth is written. The stencil is raised on every pixel drawn, and the units go
   front to back, so the frontmost hidden unit owns a pixel.

Only pictures that can change a pixel take part (by their rectangles on screen): an occluder only
if it overlaps a unit behind it; besides it, the units that overlap such an occluder and the
other pictures in front of one. With no unit behind an occluder nothing runs. With the option off
nothing extra runs at all (the context has depth and stencil buffers in both editions, unused
then). Measured in headless Chromium with software rendering (SwiftShader, so the GPU work runs
on the CPU and costs far more than on a graphics card), 1,500 units on a 1600 × 1000 view, three
runs: the median frame stayed at the 60 fps limit (16.7 ms) with the option off and on, the
average frame time was 21.8..23.4 ms off and 25.3..26.4 ms on, and preparing and sending the
passes took about 0.55 ms per frame (the timing probably leaves out the software rasteriser's own
work). With 400 units the frame stayed at the 60 fps limit either way. Before the rectangle test
above, the passes drew every occluder and unit: about 34 ms on average in the same scene.

**Clicking.** The click, box and right-click rules of section 8 and 8.1 need no change for this:
across categories depth does not matter there, and units come before nature, buildings and trees
in both orders. So a click or a box on a silhouette selects the hidden unit, a double click takes
it as the frontmost unit, and a right-click on an enemy's silhouette attacks it (the cursor hint,
`ui/cursors.md` 7.1, uses the same rule). This holds with the option on or off, as in the
original, where that hidden unit could already be clicked, only not seen. As in 8.1, a selected unit is no
right-click target, so a right-click on the silhouette of one's own selected unit goes to the
building in front.

*Our build:* `src/client/silhouettes.ts` (roles, depth, colour, which pictures take part, the
per-pixel rule as a reference; `test/silhouettes.test.ts`, which also checks the cut against the
sprites' shadows and the click rules on a hidden unit), `src/client/silhouette-renderer.ts` (the
two passes), collected in `main.ts sprites()`, drawn in `Game.frame()` after the objects.
