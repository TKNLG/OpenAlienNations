# Multiplayer (our design)

Deterministic lockstep over WebSocket. The server relays; it never simulates. The menus follow
the original's screens ([front-end.md](../ui/front-end.md) 3.13); computer players, starting
before the session is full and passwords are our extensions (roadmap "Decided").

Code: `src/net/protocol.ts` (messages), `src/server/lobby.ts` (rooms, relay, resync),
`src/client/net.ts` (socket), `src/client/frontend/multiplayer.ts` (screens),
`src/client/frontend/freeplay.ts` `mpMission` (the record every client builds),
`src/net/lockstep.ts` (lockstep driver), `src/net/state-pack.ts` (a resync's world on the wire),
`Game.startLockstep` in `src/client/main.ts`.

## Flow

1. The browser opens `ws://<server>/ws` and sends `hello` with a display name, its build version
   and the protocol version (`src/net/version.ts`; `build.mjs` writes `package.json`'s version
   there, run from the sources it is `dev`). The server answers with `welcome`, which names its
   own versions. A server refuses a `hello` of another build, or one without versions, with
   `error` code `version` and closes the connection; the message is in the server's language,
   because pages from before the check show it as it is. A page refuses a `welcome` of another
   build the same way. Nothing else is handled before a compatible `hello`.
2. **Lobby:** `list` returns open rooms. `create` opens a room (name, max players, setup,
   optional password), and `join` enters one. Every member gets a `room` update whenever the
   room changes (members, races, computer choices).
3. **Races:** each member claims a race with `race` (0 Amazonen, 1 Pimmons, 2 Sajikis). The server
   refuses a race another member holds (`error`, code `race`), so two players never share one.
   The race screen opens the chat lobby once the server's `room` update confirms the claim
   (3.13.5: "on confirmation the chat lobby opens").
4. **Computer seats:** the host decides for every race nobody claims whether a computer player
   takes it or it stays empty (`seats`, one flag per race; default: empty, like the original).
   The chat lobby shows one row per race under a shortened chat log: race name, then the
   player's name, or "Computer" / "Leer" (a toggle for the host, value-button style of 3.7).
5. **Start:** the host sends `start`. The server accepts it when every present member has claimed
   a race and at least two races play (humans plus computers); the room need not be full, so
   1 human + 1..2 computers, 2 humans (+ 0..1 computer) and 3 humans all work. The server
   assigns slots 0..n-1 in join order and sends everyone `start` with the setup, the number of
   human slots, their own slot and the **seats**: one entry per race,
   `{ race, kind: 'human', slot, name }`, `{ race, kind: 'computer' }` or `{ race, kind: 'empty' }`.
6. **World:** every client builds the same record from the start message alone (`mpMission`):
   record 0 of `Infinite.mdb` (or `InfiniteAO.mdb` when `setup.addon`), the host's world
   parameters (front-end.md 6.2), no goals (the last survivor wins: mdb.md "Goals", network game), each race block present
   unless its seat is empty, the computer flag set exactly for computer seats. `Game.startLockstep`
   loads it with the human races as `humans`; the populator gives every human a lone founder
   (network game, world-populate.md 9.4) and every computer player the single-player start (a
   finished town hall with builder and porters). Town-hall footprints are taken per race, never
   from the local player's race, so the populated map does not depend on which race a client
   plays (main.ts `hallOf(race)` for multiplayer; single player keeps its old behaviour).
   Every lockstep game is a **network game** for the simulation (`WorldSetup.network`, kept in
   the economy snapshot): the goal job ignores mission goals and sends "won" to a nation once
   every other nation is dead (mdb.md "Goals"), also when the game was started from a campaign
   record (`startMultiplayer` with `setup.mission`, whose record keeps its goals).
7. **Computer players** run inside every client's World (`WorldSetup.ai`, engine/ai.ts) from the
   world's own random stream; they need no slot and send no commands, so they are part of the
   deterministic state like everything else.
8. **Lockstep** (`src/net/lockstep.ts`):
   - Commands the player issues during tick T are sent as one batch for tick
     `T + INPUT_DELAY_TICKS` (3 ticks = 300 ms at normal speed). Every tick produces a batch,
     empty or not.
   - The server forwards each batch to all room members, sender included, in arrival order.
   - A client simulates tick T only once it holds a batch from every human slot for T. It then
     applies them in slot order and steps the world. If a batch is missing, it waits: the game
     briefly pauses for everyone rather than diverging.
   - Every `HASH_INTERVAL` ticks (40 = 4 s at normal speed) each client sends its state hash. If
     hashes for a tick differ, the server broadcasts `desync` and repairs it ("Resync" below).
   - Messages that arrive while a client is still loading the map are kept and handed to the
     lockstep driver first.
9. **Leaving:** if a player disconnects, the others get `gone` and treat that slot's missing
   batches as empty from then on.

## Passwords

`create` may carry a password (empty = open session). `RoomInfo.locked` marks protected rooms;
the session list appends " - Passwort". Clicking a protected room opens a password screen (the
name-screen layout, masked edit); `join` sends the password and the server compares it
(`error`, code `password`, on a mismatch: "Falsches Passwort!"). The password is kept only in the
server's room record: it is never part of a message to any client and never logged. The host
enters it on an extra screen after "Neue Session" (title "Passwort (optional)", empty = open).

## Limits

The lobby may face strangers (docs/architecture/desktop-client.md 5.6), so it limits
(`LOBBY_LIMITS` in `src/server/lobby.ts`, the size in `src/server/ws.ts`):

- **Message size:** 64 KB, whole or in pieces; a bigger one ends the connection (code 1009).
- **Messages per second:** 120 sustained per connection with a burst of 600. A game at the
  fastest speed sends about 45 (a batch per tick, the hashes, chat), and the client never runs
  more than 250 ms of ticks per frame, so the limit is only reached on purpose (code 1008).
  Tests that step lockstep without the game's pacing turn it off.
- **Connections per address:** 16. The limits hold in every mode, also for today's server
  (`--host 0.0.0.0`, Docker). Behind a reverse proxy every player comes from the proxy's address,
  so there the 16 are the total.
- **Handshake:** a compatible `hello` within 10 s, otherwise the connection ends.
- **Dead connections:** every connection is pinged every 30 s; one that sends nothing for 90 s,
  not even the browser's automatic pong, is closed, which frees its seat as a leave would.
- **State hashes:** entries more than 10 hash intervals behind the newest are dropped, so a
  player who stops reporting does not make the table grow; a hash for a tick far ahead of the
  others, or for no valid tick, is ignored.
- **Tutorials** are not offered as multiplayer missions: their maps differ between editions.

## Leaving, lost connections, desyncs

What the players see during a game (`src/client/frontend/multiplayer.ts`), in the original's
message box over the running game, which goes on behind it:
- **A player leaves** (the game menu's "Spiel beenden", or a closed browser tab): the server
  sends `gone`, the others get `#194 "Spieler %s hat das Spiel verlassen!"` and play on; the
  departed nation stays in the world without orders.
- **The session ends:** the connection to the server closes (the server stopped, the network
  is gone) or, in the desktop build, the host's window closed or the host left the running game.
  The original ends the session for everyone when its host quits (rules-from-manual.md 1.4);
  the players get `#195 "Der Server hat die Session beendet!"`, and OK leads to the main menu.
  On today's server the player who created the session is one player among others: when that
  player leaves, the rest play on.
- **The states differ** (`desync`): the server resyncs the game ("Resync" below). While it
  holds the game for longer than a second, a box says "Spielstände werden abgeglichen ..." with
  the time and "Spiel beenden". After the game's first resync every player is told once: "Die
  Spielstände wichen ab und wurden abgeglichen." The box asks the players to save
  a report ("Bericht speichern", a `.json.gz` download; `src/net/desync-report.ts`). Only when
  no resync will come (the game's resyncs are used up) or one was called off do the players
  get the plain warning "Achtung: Spielstände weichen ab (Tick n)" instead, once per game, with
  the same report button; the game then goes on with each world as it is.
  The report: lockstep records every batch with commands as it applies it, and at each hash
  checkpoint the hash and its parts (`World.digests`: random state, objects, scheduler,
  economy, trade, diplomacy, computer players, ships, territory, ground). After the server's
  first desync message every player takes a world snapshot at the same agreed tick: the first
  resync's stop tick, before the world is replaced (without a resync, 100 ticks after the
  diverging checkpoint; "Bericht speichern" then waits for it, about 10 s at normal speed, at
  most 30 s, else it takes the current tick and says so). The report names no players (slots
  and races only) and adds the build, the data fingerprints, the browser engine and the
  resyncs. `tools/desync-diff.ts A B` compares two reports: the machines, the first command
  that differs, the first checkpoint whose hash differs with the parts behind it, and the
  snapshot fields. A real divergence spreads quickly (a shifted random number gave 1,674
  differing fields 100 ticks later, about 850 three ticks later), so the checkpoint parts and
  "commands identical" are the main pointers; replaying the start and the command log on two
  installs, tick by tick, is the step after that.
- **Waiting for someone:** after 3 s without every player's commands for the next tick, a box
  names who is missing and counts the time ("Warte auf Bert (0:12)"), with the original's
  "Spiel beenden" (#69, behind the question #203). It closes when the game goes on, and gives
  way to the boxes above, which take turns and never replace another box (the waiting box
  comes back if the wait goes on). Missing own commands mean that this page's connection
  stalls, because the server echoes every batch: "Warte auf den Server", or "... den
  Gastgeber" when a desktop host is the server. This covers a connection that stays open but
  carries nothing (a pulled cable, a PC asleep, a frozen page).
- **Removing someone:** after 10 s of waiting the box also offers "Entfernen" (45 s while the
  missing player has sent no batch yet: a slow PC may still be loading). Any waiting player may
  press it; it sends `drop` with the slot, and the server decides (`lobby.ts`): it drops only
  the player furthest behind (the last tick up to which its batches arrived without a gap),
  behind the asker, and silent for 8 s (40 s before its first batch). Made-up ticks neither put
  others behind nor count as a sign of life. The dropped player then leaves as with `gone`
  (the others see #194 and play on; a dropped desktop host ends the session), and its
  connection is closed, so if its page still runs it shows #195. A page only knows whether it
  created the session, and the server hands that role on silently in the server modes, so the
  server's check replaces a host-only button. The server closes a connection
  silent for 90 s (pings every 30 s), which then counts as leaving; a frozen page whose
  browser still answers the pings is not caught that way.

**A hidden page keeps playing.** The simulation runs in the page's frame callback, and browsers
give a hidden tab, a minimised window or (Chrome, Edge) a fully covered one no frames. In a
network game the others would then wait for that player's batches. When no frame came for
300 ms, a worker's timer (50 ms, not throttled like the page's own timers) and every message
from the server run the simulation instead (`Game.pump` in `src/client/main.ts`); visual
effects of that time are dropped, and advisor lines older than 5 s too, so they do not replay
in a burst. A single-player game still stands still in a hidden page.
`tools/mp_direct_browser_test.py ... hidden` takes one page's frames away for 20 s: without
the fallback that page stops and the other waits, with it both keep the full pace and every
hash checkpoint agrees. (Headless Chromium here never hides a page, so the real trigger, a
hidden tab or a minimised window, is checked on Windows.)

## Resync

A desync means the players' worlds have parted (a determinism bug, a changed client; a slow or
interrupted connection only makes the game wait, because every batch arrives, in order). Lockstep
cannot undo that by itself, so the server makes every player take one world:

1. **Stop.** When the hashes of a checkpoint differ, the server broadcasts `desync` (with
   `resync: 'now'`) and `resync { id, tick, from }`. The stop tick is the newest batch any
   player has sent. No player can be past the oldest (simulating a tick needs every player's
   batch for it), and none stops before the stop tick, so every player reaches it and stops
   after it. Hashes up to the stop tick are no longer compared.
2. **Source.** The lowest slot of the largest group of equal hashes; with two players (a tie)
   slot 0. Whose world is "right" does not matter, only that everyone ends up with the same.
3. **Send.** At the stop tick the source turns its world (the save snapshot plus the game speed)
   into JSON, packs it (gzip, base64, parts of 48 KiB so each fits a lobby message: the server and
   the desktop relay refuse messages over 64 KiB) and sends the parts as `state`. The server
   relays them, in order and only from the source, to the others. A mission with about 520
   objects packed to about 24 KB (the same at the start and 20 minutes in); a big late game
   may take a few parts.
4. **Rebuild.** Every player rebuilds the world from that JSON, the source too, so all worlds come
   out of the same rebuild (`World.restore`, the savegame path, whose restored worlds run on
   identically: `test/save-roundtrip.test.ts`). The world stands on a copy of the terrain as it
   was before the world changed it (`Game.pristine`): the replaced world's worn paths and
   levelled sites must not stay under the new one. Batches already received, the player's queued
   commands, fog of war, camera and selection stay; the network host's race and the speed are
   set again (they are not in the snapshot). Then the game goes on.

Limits and failures (`LOBBY_LIMITS`): at most 10 resyncs per game, the next no sooner than 300
ticks after the last stop tick (checkpoints inside that gap get `resync: 'later'`; a cause that
stays would otherwise stop the game every few seconds); past the limit `desync` comes without
`resync` and the players are warned. If the source's world has not arrived after 30 s, or its
parts break the rules, the server calls the resync off (`resync` with `from` -1): everyone goes on
with their own world. If the source leaves first, the next player (all are still stopped at the
tick) sends its world instead. A player held at the stop tick cannot be removed (one stalled
before it can, and if it was the source the next player takes over), and the hold does not count
as silence afterwards. A checkpoint is compared once every player still in the game has reported
it; a player who left does not count. A page whose world cannot be rebuilt from the text goes on
with its own world, and the next checkpoint finds the difference again.
`PROTOCOL_VERSION` 2: builds with and without resync do not play together.

## Direct and LAN play (desktop build)

In the desktop build every player loads their own game files, and the lobby runs in the hosting
player's backend (desktop-client.md 5.4a):
- connections over the game listener are *remote*: they cannot create sessions, only list and
  join those of the host;
- `hello.data` carries the page's data fingerprints; when the host sent its own, `join` refuses
  a joiner whose fingerprint for the session's mode differs (code `data`), and `RoomInfo.data`
  shows the host's fingerprint in the lists;
- a host leaving the lobby before the start ends the session for the remote players (code
  `room`, then `left`).
The server modes have only local connections. Their pages send fingerprints too, but every page
reads the server's files, so the check always passes there.

## Add-on (Gold Edition)

The "Addon:" row of the world parameters (addon.md 11.4) exists in the multiplayer variant too.
`setup.addon` is the original start message's AO flag (addon.md 11.5); with it every client
loads `InfiniteAO.mdb`, the merged rules and the island generator, which re-rolls deterministically
from the host's seed (addon.md 9.5; a cycle of failing seeds continues from a deterministic escape
seed, integration-addon.md 7), so all clients agree without the host sending a final seed.
The race screen uses `RASSENWAHLAO` and the loading screen `LOADING_B`.

## Editions

Sessions belong to an edition (docs/roadmap.md "Enhanced Edition"). The host's edition is
`setup.edition`; on `create` the server always states it (absent = `'classic'`), so the room
info and the `start` message carry it and every client builds its world with it
(`Game.startLockstep` / `startMultiplayer` pass it to `loadMission`, `WorldSetup.edition`), not
with its own. `list` carries the client's edition and the server answers only with sessions of
that edition; `join` carries it too, and a session of the other edition is refused like a
missing one (`error`, code `room`). Absent fields mean Classic, so an older client sees only
Classic sessions; the developer lobby (`main.ts`) sends the edition in use (Classic unless
`?edition=enhanced`). The client also filters the list itself. The protocol has no version
number.

The Enhanced Edition's peace time (enhanced-edition.md R1) travels in the setup as
`setup.peace`, in minutes (absent or 0 = none; a Classic host never sends it). `mpMission` copies
it into the record (`Mission.peace`) and `loadMission` gives every World the same end tick,
`WorldSetup.peaceEnd = minutes x 600` (`peaceTicks`); a Classic world ignores it. The server
passes the setup through unchanged. Commands with unit ids (`move`, `order`, `unit`) have no
length limit in the protocol or the server (one WebSocket message may hold 16 MB), so the
Enhanced selections of up to 100 units (R4) go through as they are.

The Enhanced map type (enhanced-edition.md R2) travels as `setup.mapType` (1 Seen, 2 Binnenmeer,
3 Küsten; absent or 0 = Klassisch; a Classic host never sends it, and a Classic world ignores it).
`mpMission` copies it into the record (`Mission.mapType`); every peer runs the same
`buildGeneratedWorld` (`world/free-play.ts`): the original generator, the map type's pass from the
seed and the populator, so all peers get the same terrain and objects without any terrain data in
the messages. With `setup.addon` the seas carry ships (the add-on record and rules): the host's
world parameters send it for "Seefahrt: Ja" with a map type, and for "Addon: Ja" (island free
play, no map type; `docs/ui/front-end.md` 3.7).

The Enhanced computer players' difficulty (enhanced-edition.md 2.12) travels as
`setup.difficulty` (0 Leicht, 2 Schwer; absent = Normal, the "Mittel" of the world parameters; a
Classic host never sends it, and a Classic world ignores it). `mpMission` copies it into the record
(`Mission.difficulty`) and `loadMission` gives every World the same level (`WorldSetup.difficulty`,
saved and hashed only when not Normal), so the computer players, which run inside every peer's
world, decide the same everywhere.

## Why this model

- Traffic is tiny: a few bytes per player per tick, so it works over any home network or the
  internet.
- Same code path for single player (local commands applied with no delay).
- The NAS server stays trivial and cheap: no game logic, no game state.

## Tested

`test/multiplayer.test.ts` runs the real server with real WebSocket clients:

- two clients issue different commands at different ticks and are identical after 900 ticks;
- lobby: password refused when missing or wrong, accepted when right, never sent to a client;
  races claimed once; only the host sets computer seats; start refused until every member has a
  race and two races play; start with 2 members in a 3-player room carries the right seats;
- 2 humans + 1 computer player on a generated 256 map for 3000 ticks: identical hashes, no desync,
  the computer player builds, both founders moved by lockstep orders (needs `AN_DATA`);
- island free play (needs `AN_GOLD`): the start world is identical whichever race the client
  plays, and two clients stay in sync with a computer player.

`test/resync.test.ts` runs real lockstep clients through the real lobby: two players part and agree
again after the resync; a worn path of the replaced world is gone; of three players the two that
agree give the world; a world in several parts; the source leaving, a source that sends nothing
(called off, the held player not dropped meanwhile), a player stalled before the stop tick (it
can be dropped), a checkpoint that waited only for a player who left, the gap and the limit, and
parts from the wrong player or out of order. `tools/mp_direct_browser_test.py ... desync`,
`... resynchidden` (one page without frames) and `... resyncslow` (the source's world held back
4 s: the box with the time and only "Spiel beenden") play it through the menus of two desktop
backends and compare the two reports; a scratch script did the same with three players in the
browser build (one parted, the other two gave the world).

`tools/mp_lobby_browser_test.py <url> <out-prefix> [seconds] [addon]` plays the whole menu flow in
two headless browsers (password create, wrong and right password, races, a computer seat, start,
play) and compares state hashes at common ticks. `tools/mp_browser_test.py` drives the developer
lobby (`?dev`, campaign-mission rooms through `Game.startMultiplayer`).

## Later

- Reconnect/resume: a world from another player plus the commands since (the resync's transfer
  is the base).
- Pause, game speed votes. The original has a network pause: the local pause command (message
  type 0x36, `004528b0`) makes the host broadcast "set paused" (0x50, `00457db0`) to every
  connection (fidelity audit T19). Not done here: our lockstep driver ties every batch to a world
  tick, so a pause needs batches that do not step the world (a separate frame counter in
  `src/net/lockstep.ts` and the protocol), not just a command.
- Saving a multiplayer game (host snapshot, see the saves plan in README; addon.md 11.5).
- Kicking a member, changing the world parameters after the session exists.
