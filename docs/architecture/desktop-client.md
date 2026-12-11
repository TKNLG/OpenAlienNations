# Standalone desktop client

**Status: plan of 2026-12-10, being implemented on the branch `desktop-client` (not published).
The decisions are in section 1, the progress in "Status" under section 8.** The browser, server
and Docker modes stay as they are; everything below is an extra way to run the same client.

Related: [multiplayer.md](multiplayer.md) (lobby and lockstep today), [simulation.md](simulation.md),
[../server.md](../server.md), [../release.md](../release.md), `docs/ui/front-end.md` 3.13 (the
original's multiplayer screens).

## 1. Goal

A desktop client that "just works":

- one download; unpack it into the game folder (or anywhere) and double-click;
- its own window, with no browser UI, no console window, and no port or URL to know;
- no administrator rights, also when the game folder is read-only (`Program Files`);
- saves and settings stored as files that survive restarts and can be copied;
- multiplayer on a LAN and over the internet, with friends and in public sessions with
  strangers, without port forwarding wherever possible;
- small and light, and it ends cleanly when the window closes.

"Without a browser" can mean two things: (a) no browser UI and no dependence on the browser the
player has installed, or (b) no web engine at all. Section 3 says which option meets which.

## 2. What the code and the measurements say

### 2.1 What ties the client to a browser and a server

| Area | Today | Bound to |
|---|---|---|
| World view | WebGL2 (`main.ts`, `gl.ts`, terrain/sprite renderers) | any current web engine |
| Side panel, menus, minimap, overlay | Canvas 2D (`hud.ts`, `frontend/layer.ts`, `minimap.ts`, `overlay.ts`) | any web engine |
| Sound | WebAudio for effects, `Audio` elements for music (`.ogg`), voices, clicks | any web engine |
| Game files | `fetch('/game/...')` with HTTP range requests (`data.ts`, `cursors.ts`) | the server, same origin |
| Saves | IndexedDB (`saves.ts`); export/import via `CompressionStream` | the page's origin |
| Settings, campaign progress, name, UI scale | `localStorage` (6 files) | the page's origin |
| Multiplayer | `WebSocket` to `location.host/ws` (`net.ts`) | the server that served the page |
| Input | DOM events, a hidden text input, CSS cursors read from the game's exe | any web engine |

Nothing needs a particular browser. What ties the client to today's setup are same-origin game
files and multiplayer, and storage scoped to an origin.

### 2.2 Measurements (2026-12-10, this machine, no GPU)

**Simulation cost.** One hour of game time (36,000 ticks; free-play map at the menu defaults;
three computer players), run headless with `tools/ai-bench.ts --mode ai3`, takes 2.3 s in
Classic and 3.6 s in the Enhanced Edition, plus 0.2 s of start-up. That is about 0.06 to 0.1 ms
per tick on average; even at 4x speed (40 ticks per second) the simulation uses under 1 % of one
core. The JavaScript engine is not the bottleneck. Rendering and the web engine's memory are.
Two consequences: a native port would not make the game meaningfully faster, and catching up
by replaying a whole game's commands from the start is cheap (used for reconnects, 5.6).

**Size of today's release (0.6.1).** The Windows `.exe` is 141 MB, of which the embedded files
are 47 MB (HD pack 45 MB, client 1.9 MB) and the rest is the Node runtime. Zipped (deflate,
level 9) the exe is 80 MB, so a download is mostly the HD pack (which hardly compresses) and
about 33 MB of Node runtime; the game itself is the 1.9 MB client. The Linux `.tar.gz` is 89 MB. The server process uses 74 MB of resident memory at idle and 91 MB after serving
large files (Linux build). The web engine's memory was not measured here (no Windows, no GPU);
phase 1 measures it (section 7).

**Data compatibility between installs.** The same multiplayer start message was built into a
world from the German, English and French GOG data and from the Gold Edition data (one human
founder with a scripted order, two computer players, base game, both editions, two seeds). The
world hashes were identical on all four after 20,000 ticks. The parsed rule tables, weapons,
inventions, every `.mdb` record (texts left out) and the terrain tables are identical across the
three GOG languages. Gold differs only in add-on flag bits: 0x10, 0x40 and 0x80 on 45 records,
and 0x20 on the three market places. Base games do not read the first three. Bit 0x20
("market-like") is read in every Enhanced world, by the sight code behind auto-scout and the
computer player's vision rule. That code already counts a market place as market-like by its
type, though, so the missing bit changes nothing. `Infinite.mdb` record 0 differs in `sizeBits` (9 against 7), but the host
always sends the size. Add-on sessions need the Gold add-on files on every peer. So mixed
installs can play base games together today. A data check is still needed (5.5): rules may
start reading those bits, and other editions and modified files exist.

### 2.3 What a standalone client breaks

- **Joiners load everything from the host today.** The client and the game files come from the
  host's server, so every peer has the same build and the same data. That is why the protocol
  has no version number and no data check, and why `NetClient` connects to `location.host`.
  With a standalone client, each player runs their own build with their own files. A version
  check, a data check (including "has the add-on data") and an explicit target address are
  therefore needed in the first multiplayer release, not later.
- **One port serves `/game/` and `/ws` to everyone** (default `0.0.0.0`). A desktop client
  reachable from the internet would publish the player's game files (ground rule 2). This must
  be split (5.4).
- **Saves live in IndexedDB per origin, and a busy port moves to the next one**, so saves can
  "vanish" (`docs/faq.md`). Standalone needs file saves, and it cannot assume a writable game
  folder.
- **The server only answers GET.** File saves are its first write endpoints, so they need a
  Host check, an Origin check and a per-launch token (4.3).
- **`lobby.ts` assumes friends:** anyone may create rooms; messages may be 16 MB; the per-tick
  hash map grows when a peer stops reporting; a stalled peer freezes everyone and nobody can
  drop it; there is no reconnect and no rate limit (5.6). The lobby hands the host role to the
  next member, but the relay runs in the host's process, so the game ends when that process
  stops.
- **The input delay is 3 ticks**: 300 ms at normal speed (`TICK_MS` 100) but 75 ms at 4x, and the host can change the speed in a network game. Over the
  internet that causes stalls (5.6).

## 3. Options for the window

| | Option | (a) no browser UI / no installed-browser dependence | (b) no web engine | Download | Work |
|---|---|---|---|---|---|
| A | Today: console window and the player's browser | no / no | no | 141 MB | none |
| B | Today's exe opens installed Edge or Chrome in app mode (`--app=<url>`, own profile folder) | yes / **no** | no | 141 MB | days, no native code |
| C | Small native window host with the system web view (WebView2, WebKitGTK, WKWebView); today's server runs hidden as its backend | yes / yes (Windows) | no | about 145 MB unpacked, about 82 MB zipped (host estimated at a few MB) | weeks |
| D | Like C, but the native host also does the backend's work (files, saves, lobby); no Node | yes / yes | no | about 50 MB (HD pack 45 MB) | C plus a rewrite of the file server, launcher and storage |
| E | Electron | yes / yes | no | larger than C (bundles its own Chromium on top of Node) | weeks |
| F | Native client: renderer, UI, sound and input rewritten on SDL/OpenGL/wgpu, engine in an embedded JS engine or ported | yes / yes | **yes** | small | months; two clients to keep in step |

**Recommendation: C now, with D as a later slimming step decided by measurement; B only as the
fallback inside C when no web view is available. Not E, not F.**

- C keeps the client and the server code exactly as tested, removes the console and the browser,
  and runs at the browser's speed. Everything hard in this proposal (storage, the folder
  rule, multiplayer, the compatibility checks) is the same work for C and D.
- D saves about 90 MB of download and the Node process (74 to 91 MB measured). It costs a
  second implementation of the file server, the launcher and the storage in the host's
  language. The lobby must then either be ported, kept in step by shared contract tests, or run
  in the host's page (the lobby only needs an object to send, receive and close with) while the
  native host bridges the sockets. Worth it once the backend API has settled.
- **Keeping D open costs little now:** the lobby, hole punching, the reliable channel and the
  master client are written in TypeScript against a small socket interface (send, receive,
  close) instead of calling `node:dgram` and `node:net` directly. Node provides that interface
  in the server and in C; in D the page runs the same modules and the native host provides only
  the sockets, files and the window. D then needs no second copy of the networking. It would
  also make a true single exe possible (about 50 MB with the HD pack, no child process).
- **Notes for D later** (discussion of 2026-12-10, when C was chosen to ship first):
  - Today's server does four jobs: the page and the HD pack, the game files, the game folder
    search, and the lobby when hosting. The plan adds saves as files, the fingerprint, the
    master client, punching, the reliable channel, UPnP and LAN discovery. D's cost lies in
    where those go, not in replacing today's 1,400 lines.
  - Every piece of logic exists once, in TypeScript: in the page under D, in Node on servers.
    Rust does only the window, files, sockets, dialogs and storage. No Rust copy of the lobby
    or the punching.
  - The page talks to the Rust host over loopback HTTP and WebSocket, as it does to Node
    today, so the browser fallback and the browser-players switch keep working.
  - Node stays for Docker, NAS and headless hosting. Under D, Windows gets two downloads
    again (the desktop exe without a server mode, and today's exe), and the `--server` start
    mode leaves the desktop exe.
  - Hosting then runs in the page: measure in a prototype how the lobby and the network timers
    (keepalives, resends) behave in a minimised window.
  - With the page as the network endpoint, WebRTC against own UDP is open again (WebKitGTK
    often lacks WebRTC, and it cannot talk to Node hosts).
  - The size of D is an estimate; the memory saving was measured for the Node process on
    Linux, and the web view's memory is not measured yet.
  - Order: window, files, game folder and saves (singleplayer), then LAN with the lobby in the
    page, then internet play.
- E brings nothing C lacks here and is heavier.
- F is the only option for reading (b). It means rewriting the 12,000-line client (WebGL2
  renderer, Canvas 2D UI, sound, input, text entry, cursors) and keeping it identical to the
  browser client, which Docker and NAS users still need. It would save memory but not
  simulation time (2.2). Not worth it unless C's measured footprint proves unacceptable.

**Platform facts this depends on:**

- Windows 11 includes the WebView2 runtime. Windows 10 received it through Windows Update on
  most devices but not all, and Microsoft recommends checking for it and offering its small
  bootstrapper installer ([distribution](https://learn.microsoft.com/microsoft-edge/webview2/concepts/distribution),
  [Windows 10 rollout](https://blogs.windows.com/msedgedev/2022/06/27/delivering-the-microsoft-edge-webview2-runtime-to-windows-10-consumers/)).
  The host checks at start and, if WebView2 is missing, offers the Microsoft installer or play in
  the browser (B, then A).
- Linux WebKitGTK uses ANGLE for WebGL2 since the 2.40 series
  ([2.39.1](https://webkitgtk.org/2022/11/11/webkitgtk2.39.1-released.html),
  [2.40.0](https://webkitgtk.org/2023/03/17/webkitgtk2.40.0-released.html)). WebRTC is
  missing in many distribution builds ([bug 274711](https://bugs.webkit.org/show_bug.cgi?id=274711)).
  **Not tested here:** this machine has no WebKit engine. Until the client is tried on a few
  distributions, the Linux window is experimental, the browser stays the Linux default or
  fallback, and nothing may depend on WebRTC.
- A Node single executable is always a Windows console program; Node has no option for a windowed
  program ([SEA docs](https://nodejs.org/api/single-executable-applications.html)).
  So the native host must be the parent process and start the backend without a console.
- macOS is not built today. WKWebView would serve C and D, but releases need signing and
  notarisation, so macOS comes later.

## 4. Desktop architecture (option C)

### 4.1 Files and processes

```
OpenAlienNations.exe           native window host (a windowed program, no console)
OpenAlienNations/
  backend.exe                  today's server executable (client and HD pack inside)
  LICENSE.txt  NOTICE.txt  THIRD-PARTY.txt
```

The player unpacks this into the game folder (or anywhere else). Linux uses the same layout plus
a small launcher script: it starts the window host and falls back to the backend's browser mode
when the host cannot start (for example, WebKitGTK is missing).

Start:

1. The host starts. If an instance is already running it brings that window to the front
   (`--multi` allows a second instance, for local multiplayer tests).
2. The host starts `backend.exe --desktop` with no console, inside a Windows job object, so the
   backend ends with the host even after a crash. On Linux the backend ends when its parent
   goes away.
3. The backend finds the game folder, in this order. **New:** the host's own folder, or its
   parent when the host sits in `Bin/`. Then, as `launcher.ts` does today: the saved config
   and the detected installs. The music lookup runs in every case, because Gold installs have
   no music folder (`findMusic`).
   **The native host shows all dialogs.** The backend has no console, so today's PowerShell,
   zenity and terminal prompts and `waitForEnter` cannot work there. When no folder is found,
   the backend reports that in a line on its output; the host shows a native folder picker and
   passes the choice back. Fatal errors also arrive as a line, and the host shows them in a
   message box.
4. The backend listens on loopback only (random port) and prints one line,
   `OAN_READY` with a one-time launch URL (4.5). The host opens its window at that URL; the
   token in it stays in memory and is never written to a file.
5. Closing the window ends the backend. If the backend dies, the host shows the error and a
   button that opens the log folder.

Failures: no WebView2 → install link or browser (3); no game folder → folder picker; no WebGL2 →
the client's own error plus a hint to update the graphics driver.

**Start modes (recommended).** One program, no question at start:

- **Default: the window.** A double-click always opens the game; there is no chooser at first
  start, which would ask newcomers something they cannot answer yet.
- **Friends' browsers while the window runs:** the "browser players on my network" switch of
  5.4, in the game's own settings. Off by default and remembered once switched on. It is not on
  by default because it would open a fixed port to the network, show the game files to anyone
  on it (public Wi-Fi included), touch the firewall and fail when the port is taken, all
  without the player asking for it.
- **Browser instead of the window on this PC:** a "start in the browser" setting, remembered,
  for players whose web view misbehaves. The same happens on its own when no web view can
  start (above).
- **Undoing a remembered choice:** holding Shift while starting shows a small start dialog
  (window, browser, server; game folder), so a choice can be undone even when the game no
  longer opens. Windows only; on Linux the launcher script takes the same choices as options.
- **Flags for shortcuts and scripts:** `--browser`, and `--server` for today's console mode on
  all addresses (headless machines). Starting `backend.exe` directly gives today's behaviour
  too, with all its flags.
- **A true single file** (no `OpenAlienNations/` folder) would mean either unpacking the
  backend to the user's folder on first start (a 140 MB copy per version, and antivirus tools
  distrust an unsigned exe that writes and starts another exe) or option D, where the host does
  the backend's work itself. So the folder stays until D; the player still starts only one file.

### 4.2 Window behaviour

- WebView2's profile goes to the per-user local app-data folder, never next to the exe (the game
  folder may be read-only).
- Off in release builds: browser shortcuts (reload, find, print, zoom, Ctrl + wheel), the context
  menu, developer tools, the status bar and swipe navigation. The mouse's back and forward
  buttons never navigate. Navigation away from the app is blocked, and external links (the
  wiki) open in the system browser.
- Sound may start without a click (autoplay allowed), so the menu music plays at once.
- The client's fullscreen toggle (`requestFullscreen`) becomes borderless fullscreen; Alt+Enter
  and F11 toggle it.
- The window's size, position and maximised state are remembered.
- Closing during a game asks first: the client tells the host when there is unsaved progress.
- Window title and icon are our own; game art in the icon only if the maintainer decides so
  (`NOTICE`).

### 4.3 Storage

- Per-user folder: `%APPDATA%\OpenAlienNations` on Windows (where `config.json` already lives),
  the XDG config folder on Linux. It holds:
  - `saves/*.ansave`, one file per save in today's export format (gzip JSON), so saves can be
    copied;
  - `settings.json`, today's `localStorage` keys, including campaign progress, player name, UI
    scale and music;
  - `config.json`.
- Portable mode: a writable `OpenAlienNations/portable` marker file puts all of this under
  `OpenAlienNations/data/` instead.
- The client gets one storage interface. The browser build keeps IndexedDB and `localStorage`;
  the desktop build uses backend endpoints (`/api/saves`, `/api/settings`). Settings are read
  synchronously today, so the desktop build loads them once at start and writes them through.
- Migration: the browser build gets **Export all** (saves, progress and settings in one file),
  and the desktop build's **Import** accepts that file as well as `.ansave` files. Done
  (`src/client/backup.ts`), the same in both builds:
  - "Alles exportieren" sits on the load menu's export list (`docs/ui/front-end.md` 3.10) and
    downloads `OpenAlienNations-<date>-<time>.anbackup`: gzip JSON `{magic: "an-rebuild-backup",
    v: 1, exportedAt, version, settings, saves}`, with every save of both editions and every
    stored key of the game (the `an.` keys; other keys of the browser origin stay out). `v` goes
    up only for a change older builds cannot read; they refuse such a file with a message.
  - "Importieren" takes `.ansave` and `.anbackup` in one picker. From a backup, saves are only
    added: one already there (same id and time, or same time, name, mission and edition) is
    skipped, so a repeated import adds nothing; a save whose id is taken by another save (an
    autosave or quicksave slot in use) gets a new id and becomes an ordinary save. Settings:
    the imported value wins, except campaign progress, which only grows, and the options object,
    merged field by field. The page applies the options, the UI scale and the player name
    at once.
- Security of the loopback listener:
  - the Host header must be `127.0.0.1:<port>`, which stops DNS rebinding;
  - the page's `/ws` must come from the app's own origin, so other local web pages cannot use it;
  - write endpoints need the per-launch token;
  - no endpoint takes a file path from the client, only save ids.

### 4.5 Contract between host, backend and page

The three parts talk only through what this section lists. It is the reference for the code and
the tests.

**Host → backend.** The host starts `OpenAlienNations/backend.exe --desktop --near <host folder>`
with no console and pipes on stdin and stdout. Further flags: `--game <folder>` (skip the
lookup), `--multi` (passed through for local tests).

**Backend → host: one event per line on stdout**, `OAN_<KIND> <json>`. Every other line is log
output, which the host appends to its log.

- `OAN_READY {"url":"http://127.0.0.1:<port>/launch?t=<token>","version":"x.y.z","texts":{...}}`:
  the server listens; the host opens the URL. `texts` holds the host's own dialog texts in the
  player's language: `title`, `closeInGame` (closing during a game), `webview2Missing`,
  `backendFailed` (`{0}` = log folder), `openLogFolder`. The host never writes this line to its
  log, because it carries the token. Before `OAN_READY` arrives the host uses English fallbacks.
- `OAN_NEED_GAME {"detected":[...],"invalid":"<folder>","texts":{...}}`: no game folder was
  found (`invalid`: the folder just tried, when there was one). Texts: `title`, `useFolder`
  (`{0}` = folder), `pickFolder`, `invalidFolder` (`{0}` = folder). With `detected` entries the
  host asks `useFolder` for the first one; otherwise, or on "No", it shows `pickFolder` and a
  native folder picker. Cancelling the picker answers `{"quit":true}`.
- `OAN_FATAL {"message":"..."}`: the host shows the message; the backend exits non-zero.

**Host → backend: JSON lines on stdin.** `{"game":"<folder>"}` answers `OAN_NEED_GAME`;
`{"quit":true}` ends the backend. End of stdin means the host is gone: the backend exits.

**Folder lookup in desktop mode:** `--game`; the `--near` folder, or its parent when it is a
`Bin` folder; the saved config; then `OAN_NEED_GAME`. A folder picked there is saved as today.

**Loopback listener (desktop mode only):**

- bound to `127.0.0.1` on a random port; the Host header must be `127.0.0.1:<port>` or
  `localhost:<port>`;
- `GET /launch?t=<token>` sets the cookie `oan_<port>=<token>` (`HttpOnly`, `SameSite=Strict`,
  `Path=/`) and redirects to `/client/`. The port in the name keeps instances apart: cookies
  ignore ports, and all instances share one web view profile;
- every other request needs the cookie (403 without it); `/ws` also needs
  `Origin: http://127.0.0.1:<port>`;
- `GET /api/info` adds `"desktop": true`;
- `GET` and `PUT /api/settings`: one JSON object of string keys and values, today's
  `localStorage` entries;
- `GET /api/saves` (the list), `GET`, `PUT` and `DELETE /api/saves/<id>` (`id`: up to 64
  letters, digits, `-` and `.`, no `..` and no Windows device name; the body is the save as
  JSON). Each save is stored as `saves/<id>.ansave` in the export format of `saves.ts`.

**Storage folder:** `%APPDATA%\OpenAlienNations` on Windows, `$XDG_CONFIG_HOME/openaliennations`
(else `~/.config/openaliennations`) on Linux, as `config.json` today. With a `portable` file
next to `backend.exe`: the folder `data` next to it. The host keeps `window.json` (window mode,
size, position) in the same folder. Logs and the web view profile go to the local app data
folder (`%LOCALAPPDATA%\OpenAlienNations`), never next to the exe.

**Page ↔ host.** Before the page's scripts run, the host defines
`window.__oanDesktop = { display: "<mode>" }`. Its presence is how the page knows it runs in
the window. The page sends JSON with `window.ipc.postMessage`:

- `{"t":"display","mode":"maximized"|"window"|"fullscreen"}`: change and remember the mode;
- `{"t":"toggleFullscreen"}`: F11 and Alt+Enter;
- `{"t":"inGame","on":true|false}`: the host asks before closing while a game runs;
- `{"t":"quit"}`: the game's own quit button;
- `{"t":"open","url":"https://..."}`: open a link in the system browser.

The host updates `window.__oanDesktop.display` when the mode changes by key.

**Window modes:** `maximized` (a framed window, maximised), `window` (framed, size and
position remembered) and `fullscreen` (borderless, covering the monitor; a web view has no
exclusive fullscreen). The default is one constant in the host. The maintainer asked for a
full window by default and a borderless option in the settings (2026-12-10).

**Instances:** one by default; a second start brings the first window to the front. `--multi`
allows more (each gets its own port, cookie and log).

### 4.4 Efficiency in the window

- The menus redraw only when something changes. A frame cap option (30, 60 or the display's
  rate). Rendering stops when the window is minimised or hidden (the host reports visibility).
- Phase 1 measures, against the same game in a browser: memory of the web view plus the backend,
  and CPU at idle in the menu and in a late three-player game. The results go into this file.

## 5. Multiplayer

**Maintainer's constraint (2026-12-10):** no server beyond the PHP web space that already exists.
Online play must keep working on that alone for years.

### 5.1 Is a PHP master server a good idea?

**Yes, for the directory and for bringing players together. No, for the game traffic.**

- A PHP master **can**:
  - list public sessions, keep them alive by heartbeat and drop dead ones;
  - filter sessions by version, edition and add-on;
  - hand out invite codes for private sessions and tell clients the latest version;
  - check from outside whether a host can be reached, if the web space allows outgoing
    connections.

  It never needs a password: the host's server keeps checking passwords as it does today.
- A PHP master **cannot**:
  - **carry the per-tick traffic.** Every player sends a batch every tick (10 per second at
    normal speed, 40 at 4x). PHP requests are short-lived, shared plans limit concurrent workers
    and request rates, and most shared plans allow no WebSockets and no long-running processes
    (check what yours allows);
  - **see a player's UDP port.** It only receives HTTP requests, so it learns the public address
    but not the port a NAT gives to the game's UDP socket. With a STUN server's help (5.3a) the
    master can still be the go-between for NAT hole punching.
- "Ensures people can connect" therefore needs a ladder of ways to reach a host (5.3). Hole
  punching connects most pairs of players without a relay. Pairs where both NATs are "hard"
  still need a relay; how large that share is among our players cannot be said without data
  from real players (published measurements: 5.3a).
- LAN and direct play must keep working when the master is down.

### 5.2 Topology and where networking lives

- **Keep the star through the host's relay, as today.** With at most three human players, only
  the host must be reachable. The relay is today's lobby. It runs either in the hosting desktop
  client's backend (direct), or on a relay server (today's server or Docker image in a relay
  mode, 5.8) when the host cannot be reached.
- **Networking lives in the local backend.** The page only talks to its own backend over `/ws`,
  so `NetClient` stays unchanged and same-origin. When hosting, the backend runs the lobby as
  today. When joining, it connects to the target (the host's game listener, a relay or a LAN
  host) and passes the lobby protocol through both ways, reconnects included. Reasons:
  - all transports sit in one place;
  - the page stays on `http://127.0.0.1`, so there are no mixed-content problems;
  - no WebRTC is needed (unreliable in WebKitGTK, 3);
  - the browser mode runs the same page code.

  LAN discovery, port mapping, hole punching and master requests also run in the backend; a
  page cannot send raw UDP anyway.

### 5.3 How players reach a host

1. **LAN:** discovery by UDP broadcast (`node:dgram`, no dependency). Sessions appear in the LAN
   list without the internet. Without the internet, a Windows host needs a firewall rule (5.4);
   with it, LAN players also find each other through the master's mailbox and need none.
2. **IPv6 directly**, when both sides have it (common on DS-Lite lines and mobile networks).
   Both sides still send first (5.3a): home routers block unsolicited IPv6 packets by default.
3. **IPv4 directly**, with automatic port mapping (UPnP-IGD, NAT-PMP/PCP) or a manual forward of
   the fixed game port.
4. **UDP hole punching** through the master (5.3a): both sides send first, so both NATs let the
   other side in. Needs no open port and no router setting.
5. **Relay** over `wss`. Every player connects outward only, which works through carrier-grade
   NAT and firewalls.

When a public session registers, the master tests rungs 2 and 3 and tells the host which one
works; it can test rung 2 only if the web space has IPv6 (the tested one has IPv4 only, 2026-12-10).
Without that, IPv6 addresses still travel as punching candidates (5.3a), since each player knows
its own IPv6 addresses without asking anyone. For every joiner, the client then tries on its own: direct if the host can be reached,
else hole punching, else a relay if one is configured, else it says that this pair can only
play over LAN, VPN or a direct address.

### 5.3a UDP hole punching through the master

**How it works.** A NAT lets in UDP packets from an address and port that its own machine has
just sent packets to. It checks only addresses and ports, never the contents. So if two players
send to each other at about the same time, each NAT sees its own outgoing packet first and lets
the answer in. This is the technique behind WebRTC (ICE), Tailscale and most game networking
libraries ([Ford, Srisuresh, Kegel 2005](https://www.usenix.org/legacy/event/usenix05/tech/general/full_papers/ford/ford_html/index.html),
[RFC 5128](https://www.rfc-editor.org/rfc/rfc5128)). Each side must know the other's public
address **and the public port its NAT gave to the game's UDP socket**.

**What the master needs help with.** Through HTTP alone, PHP cannot see that port. Something
has to receive one UDP packet from the game socket and report the address and port it came
from. There are two ways:

- **The web space itself, if it lets UDP in.** PHP can receive and send UDP with its core
  stream functions (`stream_socket_server('udp://...')`, `stream_socket_recvfrom`, no
  extension). A probe script listens during one HTTP request: the client picks a port from a
  fixed range, the script listens there for up to 3 s, the client sends UDP packets to it
  meanwhile, and the HTTP answer carries the address and port the script saw. The script can
  also send a UDP packet back. Tested 2026-12-10 against PHP 8.4 on loopback: it works,
  including the reply. On a shared plan it works only if the host lets inbound UDP reach PHP
  on those ports. Many plans block everything but TCP 80/443, or put a proxy or load balancer
  in front of PHP that does not pass UDP on. Many also disable the socket functions.
  **Tested on the maintainer's web space (2026-12-10, PHP 8.4):** inbound UDP reached the script
  on every port tried in the 40000..40099 range, with no proxy in front. The script saw the same
  public port as Google's STUN server, and its UDP reply arrived. Each probe took 100 to 300 ms;
  three probes at once all worked, and two probes on one port at once survived as well. The test
  ran from one network only. That is enough for the web-space side, which is what was tested;
  players' NATs are a separate question (above). The test kit (a probe script and a Node
  client) lives outside the repo.
- **Public STUN servers** (for example Google's and Cloudflare's): free, operated for WebRTC
  worldwide, used by every browser video call. The master hands out the current list
  (`GET /v1/config`), so a server that shuts down over the years is replaced on the web space
  without a client release. They are the fallback: if the master later moves to a host that
  blocks UDP, `GET /v1/config` reports the probe as unavailable and clients use the list.

Tested 2026-12-10: a STUN client with `node:dgram` and no dependency is under 40 lines. Asking
two servers at different addresses from the same socket (the web space's probe and one public
STUN server) also tells the NAT's class: the same public port for both means an "easy" NAT
(punchable), different ports a "hard" NAT. Two ports at one address are not enough, because
they miss NATs whose mapping depends only on the destination address.

**Flow:**

1. **Host:** the backend opens the game's UDP socket, asks two STUN servers, and registers its
   candidates with the session: LAN addresses, the STUN-mapped IPv4 address, IPv6 addresses
   (each with the port), and its NAT class.
2. **Joiner:** the backend does the same with its own socket and sends its candidates to the
   master (`POST /v1/sessions/{id}/punch`). It gets the host's candidates and a one-time token
   back.
3. **Host:** while the session waits for players, the backend asks the master every 1 to 2 s
   for new joiners (`GET /v1/sessions/{id}/punch`), so it learns the joiner's candidates within
   about 2 s.
4. **Both:** send small punch packets carrying the token to every candidate of the other side,
   every 100 to 200 ms for up to 10 s. The first packet that arrives with the right token fixes
   the path; LAN wins over IPv6, IPv6 over IPv4. A packet with the right token also adds its
   real source address as a candidate. Packets without the token are dropped, and once the path
   is fixed only that address and port are accepted.
   **Short-lived packets first:** the host sends with a low TTL for its first 300 ms; the
   joiner, which usually starts first, does so until it hears the host (at most 3 s). These
   packets open the sender's own NAT but expire before they reach the other router. Without
   this, a router that accepts unsolicited packets remembers an early packet from the other
   side and gives its own player a different public port (lab test below).
5. A keepalive every 15 s stops the NAT from forgetting the mapping.
6. No path after 10 s: relay (5.8), or the message that this pair cannot connect directly.

**What it does not solve:**

- **Two hard NATs** (or a hard NAT against a strict one) usually defeat punching; port-guessing
  tricks exist but are unreliable. Those pairs need the relay. Published success rates: about
  82 % of the NATs tested supported UDP hole punching in Ford et al. (2005); a large 2025
  campaign on the live IPFS network measured 70 % ± 7.1 % for the hole-punching step
  ([Trautwein et al.](https://arxiv.org/abs/2510.27500)). Punching removes most relay traffic,
  not the need for a relay.
- **The star needs every joiner to reach the host.** The lobby therefore shows each member's
  NAT class and suggests that the member with the easiest connection hosts. Moving the host
  role before the start could come later.
- **Two players behind the same router** connect through their LAN candidates.

**Lab test (2026-12-10).** The setup:

- two test clients, each behind its own Linux NAT router, plus a "public" segment holding the
  mailbox and probe script (`php -S`), all in unprivileged network namespaces on one machine;
- "easy" routers keep the port (`masquerade`); "hard" ones take a new port per destination
  (`masquerade fully-random`);
- each router once with a firewall that drops unsolicited packets from outside (as home routers
  do) and once without;
- the host starting 0, 1 or 2 s after the joiner.

Results:

- The NAT class came out right in every run (two probes at two addresses).
- **Easy–easy with a firewall:** connected at every delay; 200 of 200 test packets arrived
  each way.
- **Every pair with a hard side:** no connection, reported within 10 s.
- **Easy–easy without a firewall:** failed at every delay until the short-lived packets of
  step 4 were added. The joiner's early packets reached the host's router first; that router
  kept a connection entry for them and gave the host's own packets a different public port, so
  each side kept sending to a port the other no longer used. With step 4, easy–easy connected
  in all six cases (with and without a firewall, every delay), 200 of 200 packets. Hard pairs
  were unchanged, and the host took 0.4 s instead of 0.1 s.

What this means:

- It shows that the flow works against Linux connection tracking. It is not a success rate.
- NATs that hand out ports in sequence, which tools can sometimes predict, were not modelled.
- In the lab the short TTL is 2: the other router is two hops away. On real lines the player's
  own NAT layers can be several hops deep (carrier-grade NAT, a virtual machine's NAT), so the
  value needs field tests. When the short packets do not open an outer NAT, the joiner falls
  back to normal packets after 3 s, which is the plain behaviour that works through routers
  with a firewall.
- The lab scripts live outside the repo.

**Windows test (2026-12-10).** The setup:

- host: a Go port of the test client (one 6 MB exe, same packets) on a Windows PC;
- joiner: the Node test client on a Linux virtual machine running on that PC, behind the PC's
  own NAT;
- both used the real web space's script for the probe and the mailbox.

Results:

- Three runs, one of them with Windows Defender Firewall on. Every run connected within 0.1 to
  0.2 s, and 200 of 200 test packets arrived each way.
- **The firewall did not stop punching.** No rule for the exe existed and no prompt appeared,
  yet the other side's packets arrived on every address the exe had sent to. Like a router, the
  firewall lets in replies from an address and port the program has sent to.
- **No firewall prompt appeared** for the UDP socket. The cause is not known yet (notifications
  may be off on that PC), so the game must never depend on the prompt.
- The exe also accepted packets from addresses it had not sent to. These were the PC's own
  addresses: the virtual machine's packets reach the PC through the PC's own NAT, and the firewall
  does not filter local traffic. So the test does not show what Windows does with truly
  unsolicited packets; blocking them is the documented default.
- The PC offered five addresses (virtual switch, LAN, WSL, VPN, public). The cap of 8 candidates
  is about right. VPN addresses in 100.64.0.0/10 (the carrier-grade NAT range, used by some
  VPNs) must count as local when choosing the path.
- Both sides sat behind the same home router, so this is not a test across the internet. The
  router also sent packets addressed to its own public address back inside ("hairpinning"),
  which helps two players behind one router.

**Internet test (2026-12-10).** The setup:

- host: the same Windows exe on a second person's PC, on another internet line, with default
  settings;
- joiner: the Linux virtual machine from the Windows test, behind two NATs (the PC's own NAT
  and the home router);
- the real web space's script for the probe and the mailbox.

Results:

- **Connected in 0.4 to 0.5 s** across the internet. The round trip was 28 to 29 ms. 198 and 200
  of 200 test packets arrived (1 % loss), which confirms that the reliable channel below is
  needed.
- **Both routers were the easy kind.** The host's router changed the port number on the way out,
  but kept the same outside port for every destination (web space, STUN, peer). The master
  hands out the real outside address, so the port change does no harm.
- **The short-lived packets worked as designed.** The joiner's short packets opened its own NATs
  without reaching the host's side. The host's first normal packets, sent 300 ms after its own
  short ones, got in, and the joiner's answer completed the path.
- **Filter test: no packet from an unknown port got in.** After connecting, the joiner sent
  packets from a second port the host had never contacted, and none arrived. Either the host's
  router or the Windows firewall dropped them; this run cannot tell which. For a real player
  the result is the same: a Windows host with default settings only takes packets from
  addresses it has sent to. A joiner behind a hard NAT, whose port changes per destination,
  therefore needs a relay, unless the host has a firewall rule and a router that does not
  filter by port.

**Browser test on mobile data (2026-12-10).** Browsers cannot send plain UDP, but WebRTC makes
the same STUN requests and punches holes the same way, so a test page stood in for the client on
a phone. The setup:

- host: an iPhone in Safari on mobile data (Wi-Fi, VPN and the system's private relay off);
- joiner: Chrome on the Windows PC from the Windows test, behind the home router;
- no relay (TURN) server configured, so a connection always means a direct path;
- first run: the page offered only public IPv4 addresses, as the game client would; second
  run: all addresses, IPv6 included;
- NAT class from two public STUN servers at different addresses.

Results:

- **Connected in 0.3 to 0.4 s**, round trip 45 ms, 20 of 20 test messages answered, over public
  IPv4 on both sides.
- **The mobile network's NAT was the easy kind:** both STUN servers saw the same outside port.
  The phone had a public IPv4 address through the carrier's NAT (the browser hides the phone's
  own address, so the number of NAT layers is unknown) and an IPv6 address as well.
- The home router was easy as before and kept the port.
- **With all addresses, the browsers chose IPv6 and connected** in 0.3 to 0.7 s, round trip 45
  to 49 ms, 20 of 20 answered. On both sides the STUN servers saw the same IPv6 port the
  browser had opened (browsers hide their own addresses, so only the ports could be compared).

What this means:

- This was the browser's connection logic, not ours: both sides send checks at once and keep
  retrying. How a NAT maps and filters belongs to the network, not the program, so the main
  result carries over: this carrier's NAT does not stop punching to an easy home line.
- It is one carrier at one moment; other carriers may use the hard kind. A laptop on a phone's
  hotspot adds the phone's own NAT, which was not tested.
- **IPv6 works between a mobile network and a home line, but as punching, not as an open
  door.** Both sides sent at once, so the run does not show whether either firewall would have
  let in a packet nobody asked for; home routers block those by default. IPv6 addresses
  therefore stay punching candidates that both sides send to first, as step 4 already says.
  The round trip was the same as over IPv4, so preferring IPv6 costs nothing.
- The test page lives outside the repo, like the lab scripts.

What follows for the design:

- **The host always sends first, in every mode.** Even when the host can be reached directly
  (forwarded port, UPnP, IPv6), it sends to each joiner's addresses from the mailbox before
  expecting packets. The Windows firewall then lets the joiner in without a rule.
- **LAN games without the internet need a firewall rule on a Windows host.** A joiner's
  broadcast query is unsolicited for the host, so the firewall drops it by default (expected,
  not yet tested). The host screen for LAN games therefore offers "Allow LAN games in the
  Windows firewall". It adds one inbound rule for the backend program behind a single UAC
  prompt (`netsh advfirewall firewall add rule`). The joiner needs no rule: Windows lets
  unicast answers to a broadcast in for a few seconds.

**What it costs in our code:**

- UDP loses, duplicates and reorders packets, and lockstep needs every batch, in order. The
  backend needs a small reliable channel: sequence numbers, acknowledgements, resends,
  datagrams under about 1,200 bytes, and splitting of larger lobby messages. Lockstep makes
  this easy (small, regular messages, and each datagram can repeat the batches not yet
  acknowledged). Estimated at a few hundred lines, tested under `node --test` with simulated
  loss, duplication and reordering.
- The pass-through of 5.2 then carries the unchanged lobby protocol over this channel instead
  of a WebSocket. The page sees no difference.
- **Privacy:** a STUN server's operator sees the player's address whenever the player uses
  online play. The STUN servers are configurable.

TCP hole punching stays out: it needs a connect and a listen on the same local port at the same
moment, which depends on fragile, system-specific socket options. UDP is the standard way.

### 5.4 Two listeners

- **Loopback listener:** serves the client, the HD pack, the game files, the saves API and the
  page's `/ws`. In desktop mode it is never bound to a LAN or public address.
- **Game listener:** open only while hosting, on all addresses with a fixed, configurable
  default port. It accepts only the WebSocket upgrade on `/ws` and speaks only the lobby
  protocol; every plain HTTP request gets a 404. Strangers may only join the host's own session,
  never create rooms, and the 5.6 limits apply. A UDP socket on the same port number serves hole
  punching and the reliable channel (5.3a), under the same rules.
- **Optional "browser players on my network" switch:** today's feature (friends play in their
  browser from the host's files), restricted to private address ranges. Off by default.
- The loopback listener never touches the Windows firewall. The game listener's UDP socket did
  not trigger a firewall prompt in the Windows test (5.3a), so nothing may depend on the prompt:
  online play works without a rule because the host sends first, and LAN play without the
  internet uses the explicit "Allow LAN games" rule. Direct joins over the TCP WebSocket (the
  browser-players switch, or a joiner whose UDP is blocked) need the same rule on the host,
  because sending first opens the firewall only for UDP; without the rule such joiners cannot
  connect until relays exist (5.8), where every side connects outward.

### 5.4a Contract for direct and LAN play (P2)

Everything here exists only in desktop mode (`--desktop`). Without it nothing changes: `/api/info`
has no `net` field, `/ws` takes no `to`, and `/api/net/...` answers 404. One intended exception:
pages send their data fingerprints in `hello` in every mode, so the join check also runs on
today's server. There every page reads the server's files, so it always matches.

**Ports.** The default game port is 41999; `--game-port <n>` changes it. The game listener
(TCP) and the LAN discovery socket (UDP) use it; hole punching (5.3a) will use it as well. When
the TCP port is taken (a second instance on the same PC), the listener tries up to 20 ports
above it, and the LAN answer reports the port in use. Discovery stays on the default port so
that others can always find the host.

**The page and its own backend.**

- `/api/info` gains `net: { port: number }` in desktop mode (the default game port). A page that
  sees `net` shows the connection screen (5.9); without it the page keeps today's flow.
- **Hosting** stays the same for the page: `create` on its own `/ws`. While a session created
  over the loopback listener exists, the backend runs the game listener (5.4).
  `GET /api/net/host` returns `{ port: number | null, addresses: string[] }`: the port the game
  listener uses (null while it is closed) and the addresses others can reach this PC under
  (IPv4 first, no loopback, no link-local IPv6), for the page to show to the host.
- **Joining** a host: the page opens `/ws?to=<target>` on its own backend. `target` is `host`,
  `host:port`, `[v6]` or `[v6]:port`: no scheme and no path; the port defaults to the game port.
  The backend dials `ws://<target>/ws` with a 5 s timeout, then passes every message through
  unchanged in both directions; when one side closes, it closes the other. A failed dial gives
  the page `{ t: 'error', code: 'connect', message }` (a German `t()` key, like the lobby's
  texts), then the socket closes. After the dial the page speaks the lobby protocol as usual:
  `hello`, `list`, `join` and so on.
- **The LAN list:** `GET /api/net/lan` asks the network for about 0.7 s and returns
  `{ hosts: LanHost[] }` with `LanHost = { address, port, version, proto, rooms: RoomInfo[] }`.
  The session list (3.13.3) asks again every 7 s. Joining a LAN session means opening
  `/ws?to=<address>:<port>`, then `hello`, then `join`.

**The lobby protocol** (`src/net/protocol.ts`):

- `hello.data?: { base: string | null; addon: string | null }` carries the page's `/api/info`
  data (2.2).
- `RoomInfo.data?: string | null` is the host's fingerprint for the session's mode (`addon`
  for add-on island free play, `base` otherwise). It is absent when the host sent none. The
  session list fades out sessions whose `data` differs from the player's own, with the reason
  (5.9), as it does for other versions.
- `ErrorCode` gains `'data'` (the joiner's fingerprint for the session's mode differs from the
  host's, or the joiner has no add-on data for an add-on session) and `'connect'` (from the
  player's own backend: the target cannot be reached).
- The host checks the fingerprint on `join` whenever the host sent one in its `hello`. Pages of
  the same build always send it, so in practice every join is checked.
- Connections that arrive through the game listener have the role *remote*. `create` is
  refused for them with code `'room'`, so every session was created over the loopback listener,
  and remote players can only list and join those.
- A session whose local host leaves before the start ends for everyone: each member gets an
  error with code `'room'`, then `left`. After the start, the remaining players play on as
  today.
- The game listener refuses an upgrade that carries an `Origin` header. Browsers always send
  one; Node's WebSocket client, which the joining backend uses, sends none. The optional
  browser-players switch (5.4) would lift this for private addresses.

**LAN discovery** (UDP, one JSON object per datagram, on the default game port):

- **Query** `{"oan":"lan?","proto":1}`, sent by the joining backend from a socket on any free
  port to:
  - 255.255.255.255;
  - each IPv4 interface's broadcast address;
  - 127.0.0.1, for another instance on the same PC.
- **Answer**, sent to the query's source address and port:
  `{"oan":"lan","id":"<random>","proto":1,"version":"<build>","port":<game listener port>,"rooms":[RoomInfo, ...]}`.
  It lists only sessions that have not started (all were created over the loopback listener).
  It stays under 1200 bytes; rooms that do not fit are left out. `id` is random per backend
  run: a host that the query reaches under several addresses (this PC's loopback and its LAN
  address, or two networks) answers once per address, and the joiner keeps one entry per `id`,
  preferring 127.0.0.1.
- The joiner takes the host's address from the answer's source address, never from a field.
- Hosts listen while the game listener is open, with address reuse, so that two instances on
  one PC both hear the queries.
- IPv6 discovery (link-local multicast) comes later.

### 5.5 Compatibility checks (first multiplayer release)

- **Versions:** `hello` carries the protocol version and the build version. A mismatch is refused
  with a clear message ("needs version X"). The master lists the sessions of every version, each
  with its version, so the list can show the others greyed out (5.9); it also says when a newer
  version exists.
- **Data fingerprint:** the backend computes it from the game folder at start. It is a hash of
  what the world is built from in the session's mode: the rule tables without names and texts,
  weapons, inventions, the `.mdb` record fields, the terrain tables, and the campaign maps for
  mission rooms. There is one fingerprint for base games and one for add-on games. Sessions
  carry it, and a joiner with a different fingerprint, or without add-on data, sees the
  session greyed out with the reason.
- **What the fingerprint covers:** the fields the mode actually reads. By 2.2, that gives the
  three GOG languages and Gold the same base fingerprint.
- **Implemented** (`src/formats/fingerprint.ts`, `/api/info` field `data: {base, addon}`, worked
  out on first use in about 20 ms): in base games it leaves out the flag bits 0x10 and 0x80,
  which only add-on worlds read, bit 0x40 on the trader and bit 0x20 on the market places,
  which those types count as by themselves, and the free-play record's map size (2.2). A
  20,000-tick run (free play, both editions, two seeds, up to 150 units and 90 buildings) gave
  identical worlds from the four installs. The
  tutorials are left out too: the Gold Edition moved a few objects in the second tutorial map,
  and the lobby refuses tutorial rooms. `test/data-fingerprint.test.ts` checks the four
  installs, a GOG install with the Gold add-on files (Gold's add-on fingerprint) and that the
  same start builds the same world from each. Sessions do not carry it yet: today every player
  of a session loads the host's files; it matters once players bring their own (P2).
- **Test:** builds the same start message from every available install and compares the world
  hashes (the 2.2 method). It catches a later rule change that starts reading a field the
  fingerprint leaves out.
- Editions are already checked (multiplayer.md "Editions").
- **The version comes from the page.** Today `hello` carries only the name, and only the server
  knows the version (`build.mjs` reads it from `package.json`). The build also compiles it into
  the client, so a page an old build left in a browser cache is refused too, not only an old
  backend.
- **What does not count:** pictures, sounds, music, the HD pack, the language and the UI scale.
  A player with changed art can still join. This holds only while the simulation reads nothing
  from those files; the fingerprint test above checks that.
- **Changed code with the same version number** (a self-built or edited client): the check
  trusts what the client reports, so it catches accidents, not intent. A difference then shows
  up as the desync message the game already has (the lobby compares per-tick state hashes).
  Deliberate cheating cannot be prevented in lockstep (section 8).
- **Later, optional:** compare a simulation hash from the build (every source file the
  simulation imports, plus the protocol constants) instead of the version, so releases that
  change only the interface stay compatible. The plain version is simpler and enough for the
  first release (recommended).

### 5.6 Making `lobby.ts` safe for strangers

First multiplayer release:

- Limits on message size (for example 64 KB; a selection of 100 units fits), messages per
  second, connections per address, and idle and handshake time. *Done (multiplayer.md
  "Limits").*
- The per-tick hash map drops entries older than a few hash intervals, so it cannot grow when a
  peer stops reporting. *Done.*
- **Stalled player:** after a few seconds without a batch, everyone sees "waiting for <name>"
  with a timer, and the host can drop that player (then handled like `gone`). *Done
  (multiplayer.md "Leaving, lost connections, desyncs"), with one change: any waiting player
  may ask to drop, and the server drops only the player the game waits for, after 8 s of
  silence (40 s before its first batch). A page cannot know who holds the host role after the
  server handed it on. A desktop host is not offered: dropping it ends the session anyway.*
- **Adaptive input delay:**
  - the start message carries the delay in ticks;
  - the host chooses it from the round trips measured in the lobby, and chooses again when the
    game speed changes;
  - changing it in a running game needs a protocol step (filling the implicit empty batches),
    so the protocol defines that step now.
- **Who may create rooms:** on a desktop host, only the host's own session; on a relay, a capped
  number of rooms per address.
- **Host leaving:** in a direct game it ends the game (documented). On a relay the host is just
  a member, so the lobby's existing hand-over to the next member applies.
- **Desync:** a message plus "save a desync report" (start message, command log, hashes) for bug
  reports. *Done (multiplayer.md "Leaving, lost connections, desyncs"), with a world snapshot
  at a tick agreed by all players and the hash's parts at every checkpoint;
  `tools/desync-diff.ts` compares two reports.* Beyond the plan, asked for after the
  report: *the server repairs a desync with a resync (multiplayer.md "Resync"): every player
  stops at one tick and takes the world of the player most others agree with; the report keeps
  each world from just before it.*

Later:

- **Reconnect:** the relay keeps the command log. A returning player rebuilds the world from the
  start message, replays the log (an hour of play replays in seconds, 2.2) and takes back their
  slot.
- Host hand-over for direct games, the original's network pause, and saving network games
  (start message plus command log; multiplayer.md "Later").
- Kicking, banning and muting chat.

### 5.7 Master server sketch (PHP)

- PHP 8 with PDO SQLite (or MySQL): one table of sessions and one of rate limits, JSON over
  HTTPS.
- `POST /v1/sessions` (from the host's backend) registers a session. It sends the name, edition,
  add-on flag, world parameters, player count and maximum, the password flag (never the
  password), version, data fingerprint, language, and the ways to connect (public addresses and
  port, or relay and room). It returns an id, a secret, an invite code and the reachability
  result.
- `PUT /v1/sessions/{id}`: heartbeat every 20 s with the secret (player count, started). A session
  expires 60 s after its last heartbeat. `DELETE` when the session closes.
- `GET /v1/sessions?edition=`: the public list of one edition, every version included. Each
  session carries its version, data fingerprint and add-on flag, never addresses.
- `POST /v1/sessions/{id}/join` returns where to connect, which makes scraping addresses
  harder. `GET /v1/invite/{code}` does the same for private sessions.
- `POST /v1/sessions/{id}/punch` (joiner: its candidates; answer: the host's candidates and a
  one-time token) and `GET /v1/sessions/{id}/punch` (host, with the secret: the joiners waiting,
  with their candidates). This is the go-between of 5.3a; entries expire after a minute.
- `GET /v1/relays`: relays register like sessions, volunteer relays included (5.8).
- `GET /v1/config`: the STUN server list, the latest version and the master's capabilities
  (whether its UDP probe works), so they can change without a client release.
- `GET /v1/probe` (only if the web space passes the UDP test): the STUN replacement of 5.3a.
  The client picks a random port in a fixed range and tries another on failure. The server
  listens at most 3 s, keeps to a limit of probes per address and of probes at once (each one
  holds a PHP worker for its duration), and sends its UDP reply only to the address a packet
  with the nonce came from. The reply is no larger than that packet, so the probe cannot be
  used to amplify traffic.
- IP addresses and punch candidates are stored only while a session lives; nothing is logged
  beyond that.
- **Punch candidates cannot aim at strangers.** The master fills in the public IPv4 candidate
  itself from the address it sees. It accepts other candidates only from private and link-local
  ranges, plus IPv6 (which an IPv4-only master cannot check), at most 8 per side. A client
  sends punch packets for at most 10 s, so a forged session or join can point only a few KB at
  a third party.
- **Open code, private settings.** The master's code is public like the client's. That gives
  nothing away: every client contains the protocol, and anyone can watch its requests. The
  protection is the checks above (secrets, limits, validation, no addresses in the list), not
  secrecy. Only the deployed settings stay out of the repo, in a git-ignored config file: the
  salt for the rate-limit table, the contact address, and block lists.
- Clients ask only while the internet list is open (the original refreshes every 7 s,
  front-end.md 3.13.3), with ETags. No master is contacted unless the player opens the internet
  list or hosts a public session. The master address can be changed (`config.json`,
  `--master`).
- A public service in Germany that stores IP addresses needs a privacy notice (GDPR) and
  probably an Impressum. This is not legal advice; check before going live.
- The code lives in the repo (for example `master/`, GPL), with a contract test under
  `node --test` that runs against `php -S` when PHP is installed.

### 5.8 Relay mode

**Later, not part of the first internet release** (maintainer decision, 2026-12-10). The client
must be complete without any relay, and no relay may depend on a server the maintainer has to
keep running for years. Until relays exist, a pair that cannot connect directly gets the
message of 5.3 with its alternatives.

`OpenAlienNations --relay` (in Docker, an environment variable) serves no client and no game
files: only `/ws` on one port, with the 5.6 limits. It registers at the master. The traffic is
small: an empty batch is about 40 bytes, so a three-player game is roughly 4 KB/s outgoing at
normal speed and 15 KB/s at 4x (estimate; measure in phase 3). It runs on any small VPS or NAS,
and community relays are possible.

**Relays without a rented server** (the maintainer's constraint, top of section 5):

- **Volunteer relays:** a desktop client whose connection can be reached (public IPv4, a
  port opened by UPnP, or IPv6) may offer, opt-in and off by default, to relay for others. It
  is the same relay code. It registers at the master like a relay, and the master hands it to
  pairs that cannot punch. Cost to the volunteer: the few KB/s above per game.
- **Host choice first:** in most failed pairs one side is easy. The lobby suggests that side as
  host (5.3a), so many games never need a relay.
- **A machine the maintainer already runs at home** (a NAS or Raspberry Pi with the Docker
  image in relay mode) works too, if that line can be reached.
- **Not planned: relaying through the PHP web space** by HTTP polling. Lockstep needs 10 to 40
  batches per second per player. Even bundled, that is several requests per second per player
  for hours, against the shared plan's process and request limits. It would put at risk the
  web space that the master and everything else depend on.
- **Honest limit:** without a relay online, a pair of two hard NATs cannot play each other
  over the internet. Either player can still join a session hosted by someone else.

### 5.9 Menus

Today the client skips the original's connection screen (front-end.md 3.13.2, three lines:
"TCP/IP", "IPX", "Serielle Verbindung"). The desktop build brings it back in the same layout,
with three lines:

- "Internet"
- "Lokales Netzwerk"
- "Direkte Verbindung" (address or invite code)

These are new texts through `t()`. The session list follows 3.13.3 with a state per line
("Passwort", players):

- Sessions the player can join look as in the original and come first.
- A session of another version shows that version after its name, in a faded colour, below
  the joinable ones. Clicking it says why it cannot be joined: "needs version 1.5.0, please
  update", or "the host runs an older version (1.4.2)".
- A data mismatch or missing add-on data looks the same, with its own reason.
- When the master reports a newer version than the player's, the screen says so once.

The new-session screen gets
"Öffentlich" (listed at the master) versus private (invite code). Classic keeps the look of the
original otherwise.

## 6. Packaging and release

- A new CI job builds the window host and packs the zip; the backend is today's single-executable
  build, unchanged. The host is written in Rust with `wry`/`tao`, MIT or Apache licensed, so the
  Rust toolchain is needed in CI only; `THIRD-PARTY.txt` lists the licences.
- **One Windows download (recommended):** the desktop `...-windows-x64.zip` replaces today's
  exe. Its `backend.exe` is today's exe, so the browser and server modes stay in the same
  download (start modes, 4.1). The Linux archive gets the launcher script; the Docker image is
  unchanged.
- The release is unsigned, so SmartScreen warns as it does today. Signing needs a certificate
  (decision 7).
- **Updates:** at first only "new version available" (from the master or GitHub's latest
  release, and only when the player uses an online feature), with a link. Self-update later; the
  game folder may be read-only.
- The release check keeps refusing game files; the zip contains no game data.

## 7. Phases

Smallest step first. Each phase has an exit test.

**Status (2026-12-10, branch `desktop-client`):**
- Done: the backend's desktop mode (4.5: events, stdin answers, folder lookup, loopback gate,
  file storage), the page's storage interface and window integration, the window host for
  Windows (`desktop/`), and a cross-build of the Windows backend (`build-sea.mjs --node`).
  Tested: the backend under `node --test` and in headless Chromium posing as the window; the
  host's logic under `cargo test`, its dialogs and backend handling under Wine. On Windows 10
  (WebView2 158) with the game under `Program Files`, test build 2: start, the folder lookup
  next to the exe, the window, the page's in-game report, the window modes, saving and loading
  across a restart, Export all and Import, and closing (the window and the game's own quit both
  end the backend with code 0) confirmed. A start without the music search: the backend is
  ready 70 ms after it starts and the window open 0.45 s after the double-click. Open from the
  P1 exit list: Windows 11, the WebView2-missing dialog on real Windows (checked under Wine),
  the measurements of 4.4. Confirmed later on Windows 10: the folder picker when unpacked
  outside the game folder, and music in the window from a Gold install with a `Bin\music`
  folder. A folder saved in `config.json` comes before the picker. The window saves one only when the
  picker chose it, but the browser build's launcher writes the same file, so to see the picker
  on such a PC: move the file away, or start `OpenAlienNations.exe -- --game <a folder that is no
  install>` (the host passes what follows `--` to the backend).
- Done in P0 since: the versions in `hello` and `welcome` (`src/net/version.ts`), the data
  fingerprint and the cross-install sync test, the lobby limits of 5.6 (sizes, rates,
  connections per address, handshake and idle times, the hash table; multiplayer.md "Limits"),
  and Export all and Import (4.3). P0 is complete.
- Found in the Windows test: a game folder without its own music (a CD or Gold install) made
  every start search the registry and the drives for another install's music, about 1.3 s
  before the window appeared. The search now runs once per game folder and `config.json`
  remembers its result (`musicSearched`, `music`).
- Open from 5.6 for the first internet release: the adaptive input delay. The desync report
  is done (the box's "Bericht speichern", `tools/desync-diff.ts`), and a desync is repaired by
  a resync (multiplayer.md "Resync"; through the menus with two desktop backends, also with one
  page without frames, and with three players in the browser build). The stalled player screen is done: a box names who the game waits for, and after
  10 s any waiting player can remove them. Checked with two desktop backends through the menus
  (`tools/mp_direct_browser_test.py`, the `stall...` scenarios), once with three players in the
  browser build (a scratch script: the two left kept identical hashes), and on a dead line in
  the two-namespace lab: with the joiner's link down, the host dropped it at once (the close
  does not wait for the peer), and the joiner learned that the session ended within a second
  of the link coming back; with the link staying down it waits until "Spiel beenden" (TCP
  gives up only after many minutes). A network game also keeps running without frames (a
  worker's timer), checked by switching the page's frame callback off; that a hidden tab or a
  minimised WebView2 window really stops the frames, and that the worker keeps its pace there,
  is for the Windows test. It matters for the released browser build too: before, one player
  looking at another tab would have made the others wait. Players already see a desync, a player who left and a session
  that ended, in the original's message box (multiplayer.md "Leaving, lost connections,
  desyncs"); a desktop host leaving a running game ends it for the others. Found in the third
  Windows test: before that, a joiner whose host closed the window got no message, and the
  desync warning was only in the hidden developer bar.
- P1: the release workflow's `desktop` job ran in a dry run on 2026-12-10 (workflow_dispatch on
  `desktop-client`, nothing published): the MSVC host imports only system DLLs (no
  `WebView2Loader.dll`), its 42 tests pass, the backend reports the package version,
  `THIRD-PARTY.txt` lists 75 crates, and the zip is 76 MB. The suite passed on Node 24
  (`test/direct-play.test.ts` included, so Node 24's WebSocket client behaves as 22's). On
  Windows 10 the maintainer reported that zip working with no `WebView2Loader.dll` in the folder
  (test build 4's checks, the in-game multiplayer notices), and the firewall did not ask again
  for the new `backend.exe` (its rule follows the program's path). Open: the measurements of 4.4.
- P2 (backend, 5.4a): the lobby's local and remote players, the fingerprint check on `join`,
  the game listener (`src/server/direct.ts`, open while a session is hosted, `--game-port`),
  the `/ws?to=` pass-through with a 5 s dial timeout, LAN discovery and `/api/net/lan`,
  `/api/net/host`. Tested under `node --test` (`test/direct-play.test.ts`) and with three
  desktop backends on one machine in headless Chromium: a Gold host, a German GOG joiner found
  through the LAN list and admitted, a patched data folder refused with code `data`, the start
  and command batches relayed both ways, a closed port reported as `connect`, and a web page
  refused by the game listener. LAN discovery and joining also work between two network
  namespaces joined by a virtual cable (two PCs on one subnet), through 255.255.255.255 as well
  as the subnet's broadcast address.
- P2 (page, 5.9): the connection screen (Internet faded until the master exists, Lokales
  Netzwerk, Direkte Verbindung), the LAN list with sessions of other versions or other data
  faded and explained on a click, the address screen, the host's address line in the lobby, and
  a message when a joined host goes away. That message needs the connection to close: when the
  host's game or PC ends, or its backend dies. A silent loss (a pulled cable, a PC going to
  sleep) is noticed only by the stalled-player screen of 5.6, which is still open. `tools/mp_direct_browser_test.py` plays through the
  real menus with two desktop backends on one machine. It passed four ways, with every hash
  checkpoint identical and no desync:
  - a Gold host and a German GOG joiner through the LAN list (15 of 15 checkpoints), after
    the GOG side saw the host's add-on session faded with the reason;
  - the same pair through a typed address (22 of 22);
  - an add-on island game between two Gold installs (22 of 22);
  - the host's backend ended in the lobby, with the joiner told and back in the list.
  The browser build's flow is unchanged (`tools/mp_lobby_browser_test.py`). Open: a test
  across two real machines, and the Windows firewall: inbound connections and broadcast
  queries reach the host only with a rule (the first listen may ask, 5.4). In the third
  Windows test (two windows on one PC, `--multi`, a few minutes, in sync) the firewall asked
  once, on the host, when the game listener opened. Loopback traffic passes the firewall
  untouched, so whether the rule that prompt creates lets LAN joiners and broadcast queries in
  belongs to the two-machine test; so does a prompt answered with Cancel, or a network marked
  public while the prompt allowed only private ones.

**P0: groundwork in today's server.** No window yet; most of it also helps the browser mode.
- Split the loopback and game listeners; a `--desktop` flag; the ready line; the backend ends
  when its parent goes away.
- Storage API and the client's storage interface; Export all and Import.
- The own-folder rule for finding the game folder.
- Protocol version in `hello`; data fingerprint in `/api/info`.
- The first-release lobby hardening (5.6).
- A cross-install sync test in `test/` (the 2.2 method).

*Exit:*
- the full suite is green;
- in desktop mode, a request from a non-loopback address to `/game/` is refused;
- saves survive a restart on another port;
- a `hello` with a wrong version is refused;
- the de, en, fr and Gold base fingerprints are equal, and the add-on fingerprint is Gold only.

**P1: Windows window (option C).**

*Exit, on clean Windows 10 and 11 machines:*
- as a standard user, unzip into a game folder under `Program Files` and double-click: the menu
  appears in a window, music plays, and no console shows;
- saves land in `%APPDATA%`;
- closing the window ends both processes;
- unpacked outside the game folder, the folder picker appears and the game then starts;
- a missing WebView2 runtime leads to the install dialog;
- memory and CPU against the browser are recorded here (4.4).

**P2: LAN and direct multiplayer between desktop clients.**
- LAN discovery, joining by address, the connection screen, the backend pass-through, the game
  listener, and the "Allow LAN games" firewall rule (5.3a, 5.4).

*Exit:*
- two desktop clients on two LAN machines play 30 minutes with a computer player without desync;
- the browser lobby test (`tools/mp_lobby_browser_test.py`) passes in a two-backend variant.

**P3: internet play.**
- The PHP master and its contract test; registration, the list, invite codes and the
  reachability test; UPnP and NAT-PMP; STUN, hole punching and the reliable UDP channel; the
  client tries direct, then punching. No relay yet (5.8).

*Exit:*
- three players on three home lines (one behind carrier-grade NAT or DS-Lite) find a public
  session and play;
- two players behind NATs with no open ports connect by hole punching, without the relay;
- a pair that cannot punch is told so within about 10 s, with the alternatives (another
  player hosts, an open port, a VPN, a shared server);
- with the master down, LAN and direct play still work.

**P4: robustness with strangers.** Reconnect by replaying the log, the stalled-player screen,
desync reports, and tuning the input delay.

**P5: later.** The relay mode and volunteer relays (5.8); the Linux window after tests on a few
distributions; option D (slimming); macOS.

## 8. Risks

| Risk | Answer |
|---|---|
| WebView2 missing on some Windows 10 machines | install dialog, else browser (3) |
| WebKitGTK quality differs by distribution | Linux window stays experimental; browser fallback |
| Antivirus distrusts an unsigned exe that starts another exe | signing (decision 7); clear release notes |
| A host's line cannot be reached and there is no relay | joining still works; hosting only on LAN, VPN or by direct address |
| Duties of running a public master (privacy notice, Impressum) | settle before going live (5.7) |
| Different builds or data in one session | version and fingerprint checks (5.5) |
| The reliable UDP channel is new networking code | tests with simulated loss and reordering; the WebSocket paths (LAN, direct, relay) stay as fallback |
| Cheating in public games (every client holds the full world, so fog of war can be lifted) | not preventable in lockstep, same as the original; not a goal |
| A changed client as a resync's source (multiplayer.md "Resync": everyone takes the source's world) | the source is the lowest slot of the largest group of equal hashes, so one changed client among honest ones never gives its world; with two players a tie goes to slot 0 (the host in direct and LAN play); not more than a changed client can already do |

## 9. Decisions for the maintainer

Each decision has a recommendation.

1. **Window:** **Decided (2026-12-10):** option C first, to get the client out and see how it
   works for players. D stays the planned later step (notes in 3). The alternatives were D at
   once (smaller, more work up front) and B (no native code, depends on Edge or Chrome).
2. **Native host language:** Rust with `wry`/`tao` (recommended): one code base for WebView2,
   WebKitGTK and WKWebView, permissive licences, toolchain in CI only. Alternative: the
   C/C++ `webview` library (smaller, fewer window controls).
3. **Master server on the existing PHP web space:** yes, as directory, invite codes and
   reachability test (recommended). To settle: the domain, and who covers the privacy duties.
4. **Relay:** no rented server (maintainer's constraint, 2026-12-10). **Decided (2026-12-10):**
   the relay comes later as a fallback, not in the first internet release, and nothing may
   depend on a server the maintainer must keep running. For later: volunteer relays built into
   the desktop client (opt-in), the same program in relay mode on anyone's server, and host
   choice by NAT class from the start. Without any relay online, a pair that cannot punch plays
   only when someone else hosts or a port is open.
5. **Saves location:** per-user folder with a portable switch (recommended), instead of inside
   the game folder.
6. **Mixed installs in one session:** allowed when the fingerprints match; today that covers
   the GOG languages and Gold in base games (recommended).
7. **Code signing certificate:** optional; it reduces SmartScreen and antivirus warnings.
8. **STUN:** the web space's own UDP probe, which passed the test on 2026-12-10 (5.3a), with
   public STUN servers from the master's list as the fallback (recommended). Players' addresses
   then reach third parties only when the fallback is used.
9. **Start mode and downloads:** the window by default with no question; browser players by a
   switch in the settings; the browser on this PC by a setting, by flags, or by holding Shift
   at start; one Windows download for all modes (recommended, 4.1). Alternative: a chooser
   window on first start with "remember this choice".
