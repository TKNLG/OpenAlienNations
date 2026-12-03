# Preloading the game data on a startup screen: measurements and proposal

**Status: proposal, not built.** Maintainer decision (2026-12-03): no preloading for now. Today's lazy
loading is fast on a LAN and acceptable over the internet, and 150-200 MB up front would be too much over the
internet. Kept for later: the startup screen with bar design **A** (section 5), and the smaller idea of a
background prefetch after the mission start (section 6). Measured on 2026-12-03 with server 0.5.2 (commit
`a5c8814`), headless Chromium 156, the Gold Edition (German) as `--game`, HD pack from `hd/`. The measuring scripts,
raw logs and the mockups stay outside the repository (the mockups show extracted art).

## 1. Measurements

### 1.1 Setup

A fresh browser profile, every request logged through the DevTools protocol (URL, Range header, raw status,
bytes on the wire, timing, cache flags). The page was loaded through the LAN address
(`http://<LAN-IP>:8181/`, the machine's own address from `hostname -I`), not `127.0.0.1`. The path: cold start, edition screen, Klassisch, Einspielermodus,
Kampagnen, Pimmons, mission 1 "Die Taverne", briefing, OK, then 45 s of play (edge scrolling all around, zoom
steps, clicks). Then F5 in the same profile and the same path again, then a browser restart with the same
profile and the same path again. Extra runs: network throttled to 30 Mbit/s with 10 ms latency and to 8 Mbit/s with
40 ms latency, CPU slowed 4x, HD off, and an add-on campaign mission.

### 1.2 Cold start (Gold, HD "all", Pimmons mission 1 + 45 s)

**Total: 363 requests (310 distinct paths), 52.35 MB on the wire.**

| step (requests issued from ... until the next step) | requests | MB | what |
|---|---:|---:|---|
| page load | 97 | 1.55 | client modules |
| start, edition screen and its HD art | 43 | 24.49 | `mainmenu.gd` read whole (19.48), terrain `.os` (3.03, `data.load` runs in parallel), menu fonts and their HD atlases, `MAINMENU` HD (1.22), `dv.gd` index (3 range reads), cursors (2 range reads into the exe), HD manifest |
| click Klassisch | 50 | 0.46 | the first pointer press triggers `sfx.preload` of every record sound (48 files) |
| menus to the briefing | 85 | 14.28 | 83 HD files, mostly the race-selection screen's animation frames (`PI` / `AZ` / `SA_B`, about 20 frames each) |
| briefing | 2 | 0.52 | `LOADING` HD; the briefing speech is a 404 (the Gold data has no `Sound/mission`) |
| OK until in game | 73 | 9.55 | `PIMONS/interface.gd` read whole (2.02), 22 range reads into `dv.gd`, 33 HD side-panel files, tables |
| 45 s of play | 13 | 1.50 | 13 range reads into `dv.gd`, see 1.4 |

Range requests: **45**. Of these, **38 go into `dv.gd`**, 2 into the exe (cursors), 2 are the `<audio>` element for
`Sfx_042` (`Range: bytes=0-`), 2 are music and 1 is briefing speech (both 404 here). **`mainmenu.gd`: 0** (read
whole). **`Addon.gd`: 0** (a base mission never opens it). Distinct `dv.gd` bytes read: 8.84 MB of 97.58 MB (9 %).

By kind: `mainmenu.gd` 19.48 MB, HD menu art 15.97 MB, `dv.gd` 8.85 MB, terrain 3.03 MB, `interface.gd` 2.02 MB,
code 1.55 MB, sfx 0.46 MB, tables, fonts and maps 0.46 MB, HD side-panel art 0.42 MB.

Other runs:

| run | requests | MB | `dv.gd` | `Addon.gd` | mission load |
|---|---:|---:|---|---|---:|
| as above, HD "all" | 363 | 52.35 | 38 ranges, 8.85 MB | none | 0.68 s |
| HD off | 236 | 34.52 | 24 ranges, 7.27 MB | none | 0.29 s |
| add-on campaign, Pimmons mission 1 | 392 | 62.65 | 52 ranges, 18.25 MB | 3 ranges, 0.03 MB (index only) | 1.04 s |

Even with HD off, 9 requests (0.12 MB) go to `/hd/`: the manifest and the font atlases are requested whatever the HD
level (`requestFontHd` calls `loadHd` without checking it). Minor.

### 1.3 Reload and browser restart (same profile)

**A reload does not re-download: 363 requests again, 0.06 MB on the wire.** The 236 `/game/` and client
requests come back as `304` (the server sends `Cache-Control: no-cache` plus an ETag of size, mtime and a path hash,
so the browser revalidates every file). That includes the 38 `dv.gd` range requests: Chromium revalidates its
sparse cache entries and our server answers `If-None-Match` with a 304 before it looks at the Range header. The 122
`/hd/` files come from the disk cache without asking the server (`max-age=86400`). A browser restart with the same
profile gave the same result. The cost of a revisit is therefore round trips (236 of them), not bytes.

Server headers (`src/server/main.ts` `sendFile`): `ETag`, `Cache-Control`, `Accept-Ranges: bytes`, no `Last-Modified`.
`/game/*` and client files use `no-cache`. `/hd/*` uses `public, max-age=86400`, except `manifest.json` (`no-cache`).
HTTP/1.1 only (Node `http`), so the browser opens at most 6 connections to the server.

**Already a problem today:** with `max-age=86400`, a changed `hd/enhanced/mainmenu-*.webp` under the same name stays
stale for up to a day for anyone who loaded it, preload or not (122 HD files were served from the cache without
revalidation in the reload run).

### 1.4 What streams in during play

Nothing streams in while scrolling: every object type on the map is loaded at the mission start
(`looks.ensure`). The camera moved from (27.5, 28.5) to (8.3, 9.3) in the HD-off run, and that run made **no request
at all** during 30 s of play. The 13 reads during play with HD "all" are 13 Pimmon building types (`PI\BU\LABOR`,
`SCHULE`, `KASERNE`, ...): the side panel's building page renders its pictures from the world sprites at that HD level
(`hd-icons.ts`). Types that first appear later (new buildings, units, effects) also load on demand. That case was not
triggered within 45 s.

Not exercised, so not measured: music (404, the Gold folder has no `Bin/music` and no `--music` was given; it
streams through `<audio>`, 10 tracks, 30 MB in the GOG install), advisor speech (no line played within 45 s; 81
files, 7.75 MB, played through `<audio>`), videos (never played, see 2).

### 1.5 Network or CPU

| condition | to the edition screen | race screen until briefing ready ¹ | mission load (OK until in game) | long tasks within the mission load |
|---|---:|---:|---:|---:|
| no throttling | 0.2–0.3 s | 4.5 s | 0.68 s | 350 ms |
| CPU 4x slower | 0.7 s | 5.2 s | 1.00 s | 484 ms |
| 30 Mbit/s, 10 ms | **7.1 s** | 6.7 s | **3.31 s** | ~0 |
| 8 Mbit/s, 40 ms | **24.9 s** | 16.3 s | **10.15 s** | 57 ms |

¹ includes about 4.4 s of scripted waits (click pauses and a 1.5 s idle wait), so the unthrottled 4.5 s is almost
all script.

- The mission start is network-bound as soon as the network is slower than loopback. It moves 9.5 MB, which matches
  3.3 s at 30 Mbit/s and 10.2 s at 8 Mbit/s. The CPU part (decoding, atlas, terrain, world) is about 0.3–0.5 s
  (long tasks without throttling, 1.0 s total with the CPU 4x slower). The long-task total drops to ~0 under
  throttling because decoding then runs in small pieces between arrivals.
- The edition screen waits for `mainmenu.gd` in full (19.5 MB Gold, 13.4 MB GOG). **Until then the page is black
  without any text or bar.** That is 7 s at 30 Mbit/s and 25 s at 8 Mbit/s.
- The connection limit matters at 8 Mbit/s. The race screen's 83 HD files (14 MB) were queued first, so the
  request for the mission list (`Pimmons.mdb`, 38 kB) started with 77 HD requests in flight and **waited 11.8 s for
  a free connection** (DevTools timing `sendStart`). It finished after 12.0 s. The first measurement script timed
  out there.

### 1.6 Secure context and storage at a LAN address

At `http://<LAN-IP>:8181/`: `window.isSecureContext === false`, `'caches' in window === false`, `navigator.storage`
is **undefined** (no `estimate()`, no `persist()`), `indexedDB` exists. At `http://127.0.0.1:8180/`: secure,
`caches` exists. (The packaged .exe opens `http://localhost:…`, which is a secure context. Friends on the LAN and
NAS / Docker setups are not.)

### 1.7 Does the HTTP cache keep whole archives?

The test fetched the four archives in a fresh profile, restarted the browser with the same profile and fetched again
(`scripts/cachetest.py`). Only Chromium was tested, on this machine's profile volume (tmpfs, about 3.4 GB free).

| method | second visit |
|---|---|
| whole files (`fetch('/game/Data/dv.gd')`) | `Addon.gd` 32 MB, `mainmenu.gd`, `interface.gd`: 304. **`dv.gd` 97.6 MB: 200, downloaded again in full** |
| 4 MB Range requests on the same URL | `dv.gd`: all 25 chunks downloaded again (206), the others 304 |
| 4 MB Range requests, **one URL per chunk** (`?part=n`) | **all 42 chunks 304**, 0.01 MB on the wire, 151 MB read from the cache in ~0.5 s |

Chromium limits a single cache entry to a fraction of its disk-cache size (and the cache size depends on free disk
space), and range pieces of one URL count as one entry. Firefox has a fixed per-entry limit too (50 MB by default;
not tested).
**Large single entries are not reliably kept.** A naive whole-file preload would download `dv.gd` (~100 MB) on
every visit, which is worse than today. Distinct chunk URLs were all kept.

Cold full read over loopback: 151 MB in 0.3 s (whole files) or 0.6 s (4 MB chunks), so for the local .exe case
a full preload is about one second.

## 2. Inventory: what the client fetches

| fetch site | what | how | needed by |
|---|---|---|---|
| `data.ts` `fetchBytes` | tables `dv.OD/odb/wdb`, `DV.tdb`, `Mentor.tdb`, `Addon.tdb`, `*.idb`, `*.mdb`, `CDAudio.ini`, terrain `*.os` (15), maps `*.dvm` | whole file | menus: `DV.tdb`, `Addon.tdb`, `*.mdb`, `CDAudio.ini`; `data.load` (started at boot): terrain, `dv.OD/odb/wdb`, `DV.idb`; mission: map, `Mentor.tdb`, `interface.OD` |
| `data.ts` `SpriteArchive` | `dv.gd`, `Addon.gd` | Range: size (0-0), header, index, then merged blocks (256 kB gap) | mission (`looks.ensure`, `hd-icons`, `hud` portraits); `Addon.gd` only in add-on missions |
| `ui-assets.ts` `UiImages.loadPath` | `mainmenu.gd`, `<RACE>/interface.gd` | whole file | menus (`mainmenu.gd`, before the edition screen); mission (the player's race's `interface.gd`) |
| `ui-assets.ts` `loadFonts` / `assets.ts` | 10 / 4 `.dvf` fonts | whole file | menus (4), side panel (10) |
| `ui-assets.ts` `manifest`, `loadHd` | `/hd/manifest.json`, `/hd/ui/...webp` | whole file, on first decode of a frame | HD levels "all" / "partly" |
| `ui-assets.ts` `loadEditionArt` | `/hd/enhanced/mainmenu-<lang>.webp` | whole file | Enhanced Edition main menu |
| `sfx.ts` | `Data/SOUND/Sfx_nnn.wav` | `fetch`, then `decodeAudioData` | world sounds (all record sounds preloaded on the first pointer press) |
| `assets.ts` `click()` | `Sfx_042.wav` | `new Audio()` | menu button sound |
| `cursors.ts` | `Bin/AN.exe` or `bin/dvge.exe` | 2 range reads (4 kB header, resource section), ~10 kB | boot |
| `audio.ts` | `Bin/music/TrackNN.ogg` (or `--music`) | `<audio>` streaming | menus and game |
| `overlay.ts` | `Data/SOUND/mentor/NNN.wav` | `new Audio()` | advisor lines |
| `app.ts` `playSpeech` | `Data/SOUND/mission/<map>.wav` | `new Audio()` | briefing (not shipped with GOG or Gold) |
| videos | `intro.avi`, `outro-*.avi`, `Intro2.avi` | never fetched (AVI is not played) | none |

Sizes per install (`scripts/inventory.ts`; HD = pack items whose key `archive|name|frame|dataLength` matches this
install's archives, one language's edition art added):

| | Gold DE | GOG DE | GOG EN | GOG FR |
|---|---:|---:|---:|---:|
| `dv.gd` | 97.58 | 97.58 | 97.46 | 97.46 |
| `Addon.gd` | 31.87 | none | none | none |
| `mainmenu.gd` | 19.48 | 13.43 | 12.52 | 13.38 |
| `interface.gd` x3 | 6.26 | 6.19 | 6.19 | 6.19 |
| terrain `.os` | 3.02 | 3.02 | 3.02 | 3.02 |
| maps `.dvm` | 9.44 (67) | 1.17 (35) | 1.17 | 1.17 |
| tables, fonts, mission lists | 0.76 | 0.58 | 0.67 | 0.64 |
| sfx | 0.68 | 0.68 | 0.68 | 0.68 |
| HD for this install | 29.57 | 26.23 | 24.90 | 26.28 |
| edition art (one language) | 1.04 | 1.04 | 1.06 | 1.06 |
| **preload set, HD on** | **199.8** | **150.0** | **147.7** | **149.9** |
| preload set, HD off | 169.1 | 122.7 | 121.7 | 122.5 |
| not preloaded: advisor speech | 7.75 | 7.75 | 9.95 | 3.32 |
| not preloaded: videos | 35.88 | 133.67 | 128.59 | 129.63 |
| not preloaded: music | (CD, `--music`) | 30.4 | | |

(MB. The whole HD pack is 42.8 MB. It holds variants for several editions, so an install needs only 25–30 MB of it.)

Transfer time of the payload alone:

| | 8 Mbit/s | 30 Mbit/s | 100 Mbit/s | 1 Gbit/s / localhost |
|---|---:|---:|---:|---:|
| Gold + HD (200 MB) | 200 s | 53 s | 16 s | 1.6 s |
| GOG + HD (150 MB) | 150 s | 40 s | 12 s | 1.2 s |
| today's first session, measured (52 MB) | 52 s | 14 s | 4 s | 0.4 s |
| menu tier only (≈42 MB Gold + HD, ≈21 MB HD off) | 42 s | 11 s | 3.4 s | 0.3 s |

## 3. Proposal

### 3.1 Where: a startup screen before the edition screen

Our own startup screen shows the original's `LOADING` picture with a bar in its black bottom strip. It comes
before the edition screen, not on the mission loading screen.

- The black wait already exists: the edition screen waits for `mainmenu.gd` in full while `data.load` fetches
  terrain and tables alongside, about 23 MB with nothing on screen (0.2 s locally, 7 s at 30 Mbit/s, 25 s at
  8 Mbit/s). A startup screen with a bar is justified by that alone.
- The mission loading screen stays as it is. Classic's has no bar, and multiplayer sends every peer there with the
  net already live. With the store full, that screen only lasts the CPU part (0.3–0.7 s).
- **Bootstrap.** `LOADING`, the bar sprites and the menu font live in `mainmenu.gd` (19.5 MB). The startup screen
  therefore first reads, by range: the `mainmenu.gd` header and index, then the `LOADING`, `SOUNDSLIDER` and
  `SCHIEBERING-SOUND0` blocks. It also reads `dv7pts2.dvf`, `dv10pt.dvf` and `DV.tdb` (the language, as
  `useGameLanguage` does today). That is about 1.1 MB. With HD on, the picture is upgraded to `LOADING` HD (0.5 MB)
  once that arrives. The startup screen thus appears earlier than today's edition screen. `UiImages.loadPath` reads
  whole files today, so the bootstrap needs its own small range path: index, then the three sprite blocks, decoded
  with the existing `decodeGdFrames`.
- The startup screen uses the front-end layer's canvas and widgets (a text button for skipping). The cursor is the
  arrow (cursors.md area `menu`), not `loading`, because the skip button must be clickable.

### 3.2 What to preload: bytes only

Decoding stays on demand, exactly as today. The store holds the following, in this order. The order matters because
the player may skip:

1. **Menu tier:** the rest of `mainmenu.gd`, the menu fonts, `Addon.tdb`, `*.mdb`, `CDAudio.ini`, sfx, the HD files
   of `mainmenu.gd` and the fonts for the current HD level, and the edition art for the current language.
2. **Mission tier:** terrain `.os`, `dv.OD/odb/wdb`, `*.idb`, `Mentor.tdb`, `interface.gd` x3 with their `.OD` and
   HD files, then `dv.gd` (index first) and its HD portraits.
3. **Rest:** maps `.dvm`; on Gold, `Addon.gd`, `Addon.od/odb/wdb`, `AO.idb` and the add-on HD files last. A base
   campaign never opens them, and an add-on mission start read only the `Addon.gd` index.

Not preloaded:

- videos: never played;
- music: `<audio>` streams it, 30 MB, and it starts after the first track's head;
- advisor and briefing speech: `<audio>`, 3–10 MB, a line is heard once;
- client code: it already loads as modules;
- the exe: the cursors need 2 reads of about 10 kB at boot, before the bar.

HD files are chosen by key from the archive indices (`archive|name|frame|dataLength`, as `inventory.ts` does). The
pixel-hash check needs a decode, so it stays where it is: a preloaded HD file whose hash does not match is simply
not used. HD level "off" preloads no HD file. "partly" and "all" preload the same files: the renders of "all" come
from the world sprites, which are preloaded anyway.

### 3.3 One byte store

A new client module, `bytes.ts`, answers `read(path, start?, end?) → Uint8Array`, `size(path)` and
`blob(path)`. The fetch sites change as follows:

- `fetchBytes` asks the store first. If the file is not (yet) in the store, it does today's network read
  unchanged.
- `SpriteArchive.open` takes the file size from the store instead of the `bytes=0-0` probe. Its range reads are
  served by slicing the stored file.
- `UiImages.loadPath`, the fonts and the tables come through `fetchBytes` already.
- `sfx.ts` and `ui-assets.ts` (`loadHd`, `loadEditionArt`, `manifest`) take a Blob from the store, otherwise
  they fetch as today.
- The `new Audio(url)` sites (menu click, advisor, briefing, music) bypass the store. If wanted, the click sound
  could use a blob URL from the store. Not needed.

Storage inside the store: each file is fetched as fixed chunks (4 MB, see 3.4). Each chunk is read as a stream
into a buffer preallocated to its known length (byte progress), then kept as a `Blob`. A range read becomes
`blob.slice(a, b).arrayBuffer()`, joining two chunk slices at a boundary. Blobs rather than ArrayBuffers, because
Chromium can page blob data out to disk when its blob memory quota is exceeded.

On-demand reads come first, which needs more than a socket limit. Two preload connections and `priority: 'low'`
only decide who gets a connection. Chunks already in flight still share the bandwidth, and the mission start's
reads run one after another. So:

- while any on-demand read is pending, the preload starts no new chunk;
- a read whose bytes are in an in-flight chunk awaits that chunk; any other read goes straight to the network;
- chunks stay small enough to finish quickly (1 MB at slow rates, or adapt the chunk size to the measured rate), or
  an in-flight chunk is aborted when an on-demand read arrives;
- the preload uses at most 2 of the 6 HTTP/1.1 connections.

Without such a pause rule, a background fill would make the mission start on a slow link *slower* than today. The
1.5 hold-up (11.8 s waiting for a connection) shows what happens otherwise.

### 3.4 Persistence across visits

- **Cache Storage:** only in secure contexts. Absent at a LAN address (1.6), so it cannot be the default.
  Localhost has it, but one code path for both is simpler.
- **IndexedDB:** works over plain HTTP, but `navigator.storage` is missing there, so no `estimate()` and no
  `persist()`. The data stays best-effort and shares the origin's quota and eviction with the saves:
  eviction takes the whole origin, saves included. 200 MB more makes the origin a heavy user for no gain the HTTP
  cache cannot give. Not recommended.
- **HTTP cache (recommended default).** No quota of ours, no secure context needed, nothing to clean up. The browser
  evicts by LRU (best effort; after a lot of other browsing the next visit downloads again, never worse than the
  first visit). It only works with **distinct, versioned chunk URLs** (1.7):
  - New server endpoint `GET /api/preload` (`no-store`): the chunk size, and per file the path, size, tag and tier.
    The tag is what the ETag already contains: size, mtime and the path hash. The listed files are game files
    (lower-case keys from `indexGameFolder`) and HD files with their sizes.
  - New server endpoint `GET /chunk/<tag>/<n>/<path>` (and `/hd/<file>?v=<tag>` for HD) answers `200` with
    `Cache-Control: public, max-age=31536000, immutable`. If the tag no longer matches the file, it answers
    `409`, and the client refetches `/api/preload`.
  - **Keys change when a file changes.** The tag changes with size or mtime, and with the path (another game
    folder). `hd/enhanced/mainmenu-de.webp` with new content under the same name gets a new mtime, hence a new tag
    and a new URL. The 24-hour staleness of 1.3 disappears for the preloaded HD files. Independent of the
    preload, giving the lazy `/hd/` fetches `no-cache` or the same `?v=` would fix it everywhere.
  - On a revisit everything comes from the disk cache without a single request to the server (immutable).
  - **Tested short of this design:** the test in 1.7 covered 151 MB of 4 MB `?part=n` Range requests with
    `no-cache` and 304 revalidation (about 0.5 s for 151 MB from the cache). Not run: the proposed `200` +
    `immutable` endpoint, the full 200 MB Gold + HD set, other browsers. Chromium's total disk-cache cap on a
    player's machine is unknown, and so is how much other browsing evicts between visits.
  - Optional later: the lazy `/game/` reads could use versioned URLs too. That would save today's 236 revalidations
    per revisit (which matter on high-latency links).

### 3.5 Progress, skipping and errors

- Totals up front come from `/api/preload`: the sum of the sizes of the files to preload. There is no
  per-request `HEAD`. The HD files are filtered by key from the six archive indices (`mainmenu.gd`, `dv.gd`,
  `Addon.gd`, three `interface.gd`; a few kB each by range). The bar starts with the game files plus all HD files
  that could match, and the total becomes final once those indices are read, within the first second.
- The bar shows the bytes received. The status line names the tier ("Grafik", "Gelände", "Klänge", "HD-Grafik",
  "Karten") and "48 / 210 MB" (texts in 3.7). Each chunk is read as a stream so the bar moves smoothly at
  8 Mbit/s too.
- **Überspringen / Skip:** a text button on the startup screen, plus Escape. Skipping opens the edition screen at
  once, and the preload carries on in the background at low priority (the on-demand rule of 3.3 keeps the game
  responsive). If it is still running at a mission start, the pause rule of 3.3 lets the mission's reads go first,
  so the start is about as fast as today.
- **Fallback:** any error leaves the affected file "not preloaded" and the preload goes on: a failed chunk, a `409`
  twice, a `404`, or a missing `/api/preload` (an older server). Readers then fetch over the network as today. If
  even the bootstrap fails, the startup screen is skipped and today's start runs unchanged.
- Recommended default: the bar blocks until 100 % (the maintainer's request), with skipping always possible. For
  the maintainer to decide: block only for the menu tier (≈42 MB with HD) and fill the rest in the background. At
  8–30 Mbit/s that is 11–42 s instead of 53–200 s on the first visit. On localhost and LAN the difference is under
  2 s either way.

### 3.6 Off switch, dev mode, tools

- **Setting:** "Vorladen: Ein / Aus" on the Graphics screen next to "HD-Grafik" (a row at y 440–469 fits above
  Zurück at 470). It applies to both editions, like the HD option, because the startup screen comes before the
  edition choice. It is stored in `an.settings` (`preload: boolean`, default on, older settings migrate to on).
  "Aus" means today's start: no startup screen, lazy reads.
- **URL:** `?preload=0` skips it and `?preload=1` forces it. `?c=` and `?dev` (developer/tool mode, which loads
  a mission directly) never preload.
- **Tools:** `tools/*_test.py` and the scratch scripts wait for `window.anMenu && anMenu.fe.current`, then click the
  edition screen at (397,324) / (397,380). `main.ts` assigns `win.anMenu` only after `startFrontEnd()` resolves.
  So `startFrontEnd` should run the startup screen *before* `editionScreen()` and resolve only after the preload
  ends or is skipped. Then those scripts keep working unchanged: they wait about 1 s longer on loopback (a fresh
  headless profile preloads everything each run), well within their 120 s timeouts. Multi-browser tests
  (`mp_*_browser_test.py`) may add `?preload=0` to save about 200 MB of memory per page.

### 3.7 Texts

All texts go through `t()` with English and French entries: "Lade Grafik ...", "Lade Gelände ...", "Lade Klänge ...",
"Lade HD-Grafik ...", "Lade Karten ...", "{0} / {1} MB" (French "Mo"), "Überspringen" (Skip / Passer) and "Vorladen:".
They are drawn in the game's fonts (status `dv7pts2`, skip `dv10pt`). These exact strings were checked against
`dv7pts2`, `dv10pt`, `dv14pt` and `dv18pt` (`scripts/glyphs.ts`), each language on the installs that show it: German
on Gold and GOG DE ("Lade Grafik / Gelände / Klänge / HD-Grafik / Karten ...", "48 / 210 MB", "Überspringen",
"Vorladen:", "Ein", "Aus"); English on GOG EN ("Loading graphics / terrain / sounds / HD graphics / maps ...", "Skip",
"Preload:", "On", "Off"); French on GOG FR ("Graphismes / Terrain / Sons / Graphismes HD / Cartes ...", "48 / 210 Mo",
"Passer", "Préchargement :", "Activé", "Désactivé"). No glyph is missing. The German Gold fonts lack `é`,
but they only ever show German texts; the French and English fonts have it. `test/text-layout.test.ts` already checks
every `DICT` entry against `dv7pts2`, `dv10pt`, `dv14pt` and `dv18pt`. **Use "..." and not "…"**: the game fonts have
no ellipsis, and the look-alike rule draws it as a single ".". The French status needs a short word ("Graphismes ...");
"Chargement des graphismes ..." does not fit before the bar in variant A.

### 3.8 Memory

Today, after a mission and 45 s of play: JS heap about 12–16 MB, ArrayBuffer backing store about 29 MB (most of it
`mainmenu.gd`'s 19.5 MB buffer kept by `UiImages`); the add-on mission about 87 MB. A full store adds 150–200 MB of
Blob data per tab. That is fine on desktops. On tablets and phones, whose browsers kill tabs at far lower memory
use than desktops (not measured here), it is a real risk. Decoded sprites and the GL atlas come on top, as today. `UiImages` keeps its own whole-file copy of
`mainmenu.gd` and of the race's `interface.gd`, which duplicates about 21 MB. These buffers could later be views
on the store. Phase 2 should measure Chromium's blob paging and offer "Vorladen: Aus" as the remedy on small
devices.

### 3.9 Gold vs base install

- Gold: plus `Addon.gd` (31.9 MB) and its tables, plus 8.3 MB of add-on maps with stored terrain, a larger
  `mainmenu.gd` (19.5 vs 13.4 MB, the `...AO` briefing art), no `Sound/mission` (briefing speech 404), only
  `Intro2.avi`. Preload set 200 MB vs 150 MB. `Addon.gd` and the add-on files go last (3.2), and a base-only
  player never needs them.
- The `Addon.odb` HEAD probe (`hasAddon`) can be answered from `/api/preload`'s file list.
- English and French GOG are as large as the German GOG. The French `LOADING` picture carries the English
  "LOADING GAME..." text.

## 4. What argues against preloading

1. **On localhost and LAN, today is already fast and cheap on revisits.** Edition screen 0.2–0.7 s, mission
   0.3–1.0 s, a reload moves 0.06 MB. Preloading moves about 4x the bytes of a first session (200 vs 52 MB) and adds
   150–200 MB of memory per tab, for a gain of about 0.3–0.5 s per mission start there.
2. **Persistence is fragile.** Chromium did not keep `dv.gd` as one entry, neither whole nor as ranges of one URL. A
   simple preload would download about 100 MB *on every visit*, a step back from today. It needs the chunked,
   versioned server endpoint, and even that is best effort (LRU eviction). Over plain HTTP on a LAN there is no
   Cache Storage and no `navigator.storage`.
3. **Most of `dv.gd` is unused per mission.** 9 % in the base mission measured, about 19 % in the add-on mission. The
   add-on mission start read only the `Addon.gd` index.
4. **Slow links.** At 8 Mbit/s the full set takes 150–200 s, so it must be skippable and continue in the background.
5. **Connection limit.** A careless preload starves on-demand reads: the race screen's own HD files already held
   back the mission list for 11.8 s at 8 Mbit/s.

**In favour:**

- a startup screen with progress replaces the black wait before the edition screen (7 s / 25 s at 30 / 8 Mbit/s);
- the mission start drops from 3.3 s / 10.2 s to its CPU part (~0.5 s), the same in multiplayer;
- no pop-in of side-panel pictures, and no stall when a new object type first appears;
- with immutable versioned chunks, a revisit needs no round trips at all.

**Bottom line:** worth doing in the chunked, HTTP-cache-backed form with skip and on-demand priority. It is not
worth doing as "fetch every file whole".

## 5. Bar mockups

The mockups are not in the repository (they show extracted art; regenerate them from the description). They were
800 x 600 with HD off and 3200 x 2400 at 4x HD, for Gold DE, GOG DE, GOG EN and GOG FR. All three are built from the
player's own sprites, drawn through the client's decoders and the HD wrapper, so HD on and off work without new art.

- **A (recommended):** the menu volume slider. `SOUNDSLIDER` (caps kept, rod stretched; tiling a piece showed seams
  in HD) with the `SCHIEBERING-SOUND0` ring as the handle and the rod's groove lit up to the ring. The status sits in
  two `dv7pts2` lines after the baked "SPIEL WIRD GELADEN..." / "LOADING GAME...", and the skip text button is on
  the right. Only `mainmenu.gd` is needed, which the startup screen has anyway.
- **B:** the side-panel slider, `SLIDERHANDEL` with `RING`. Fits the 51 px strip best, but needs a race's
  `interface.gd` (2 MB) before the bar can be drawn.
- **C:** the `INPUT1` plate, its paper field darkening to sepia with the progress and the status in black on it. 65 px
  high, so it overlaps the picture's lower edge by 14 px.

The money counter bar is not a sprite of its own (it is painted into `INTERFACE800/1024`), so it was left out.

## 6. Later idea: background prefetch against pop-ins (not built)

Over the internet (e.g. a server in another country) a building or unit type that appears for the first time in a
mission (a new building type, its construction stages, a newly trained unit type, the HD panel pictures) can show
a short gap while its sprites are fetched (section 1.4: everything on the map is loaded at the mission start,
later types on first use). A much smaller fix than preloading: after the mission has started, fetch in the
background, at low priority and behind on-demand reads, the sprites of every building and unit the player's
race can build or train in this mission (a few MB), decoding still on demand. No loading screen, no server change.

