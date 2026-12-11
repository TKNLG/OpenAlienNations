// Multiplayer setup screens (docs/ui/front-end.md 3.13) on top of our own lobby protocol
// (docs/architecture/multiplayer.md): player name -> session list (-> password) -> new session
// (-> password) -> race selection -> chat lobby -> start. In the browser build the connection
// screen (3.13.2) is skipped: there is only one way to connect, the page's own server. The
// desktop build shows it (docs/architecture/desktop-client.md 5.4a, 5.9): "Lokales Netzwerk" lists
// the sessions the LAN's hosts announce (its own backend asks), "Direkte Verbindung" one host's
// sessions from an address; joining goes through the page's own backend (`/ws?to=`), hosting
// stays on it.
//
// The server keeps the race each member has claimed and the host's choice for the races nobody
// claims (computer player or nobody); the start message carries one seat per race, from which
// every client builds the identical free-play record (freeplay.ts mpMission). Our extensions
// beyond the original: computer players, starting before the session is full, passwords, and
// sessions per edition (a client lists and joins only sessions of the edition in use; the host's
// edition travels in the setup, so every peer builds a world of that edition).

import type { DataPrints, GameSetup, LanHost, NetHostInfo, RoomInfo, Seat, ServerMsg } from '../../net/protocol.ts';
import { GAME_PORT, RACES } from '../../net/protocol.ts';
import type { Panel } from './layer.ts';
import { NetClient, LOST_HOST, LOST_SERVER, dataBlock, hostTarget, lanSessions, normalizeTarget, versionText, type Blocked } from '../net.ts';
import { format } from '../../formats/tdb.ts';
import type { Mission } from '../../formats/mission.ts';
import { FREEPLAY_AO, type Campaign } from '../data.ts';
import { C, Label, ListBox, R, SpriteButton, TextEdit, type ListLine, type Widget } from './widgets.ts';
import { mpDefaults, mpMission, randomSeed, slotRaces, SIZE_BITS, FREEPLAY_CAMPAIGN, type FreePlayParams } from './freeplay.ts';
import { errText, type FrontEndApp, type GameHost } from './app.ts';
import { t } from '../i18n.ts';
import { edition, editionOf } from '../edition.ts';
import { difficultyOf, DIFFICULTY_NORMAL } from '../../engine/world.ts';
import { store } from '../storage.ts';
import { download, packGzip } from '../saves.ts';
import { BUILD_VERSION } from '../../net/version.ts';
import type { ReportMeta } from '../../net/desync-report.ts';

type View = 'name' | 'connection' | 'address' | 'sessions' | 'join-password' | 'new' | 'new-password' | 'race' | 'chat' | null;

/** where the session list comes from: the page's own server (browser build), the LAN's hosts or
 *  one host the player typed in (desktop build) */
type Mode = 'server' | 'lan' | 'direct';

/** a line of the session list: the session, its host (LAN list) and why it cannot be joined */
/** a box over the running game: a player left, the session ended, the states differ (`save`:
 *  with "Bericht speichern", the desync report) */
interface Notice { text: string; then?: () => void; save?: boolean }

/** "Bericht speichern" waits this long at most for the report's agreed snapshot (about 10 s
 *  after the desync at normal speed); then it takes one of the current tick */
const REPORT_WAIT_MS = 30_000;

/** the waiting box shows after this long without all players' commands (desktop-client.md 5.6) */
const STALL_BOX_MS = 3000;
/** "Entfernen" shows after this long (a little longer than the server's limits, LOBBY_LIMITS),
 *  `DROP_FIRST_MS` while a missing player has sent nothing yet */
const DROP_MS = 10_000;
const DROP_FIRST_MS = 45_000;
/** a resync's hold shows its box after this long (most take a fraction of a second) */
const RESYNC_BOX_MS = 1000;

interface SessionEntry { room: RoomInfo; host: LanHost | null; blocked: Blocked }

/** what the page knows for multiplayer (`/api/info`): its data fingerprints, sent with `hello`
 *  and compared with the sessions', and the desktop build's game port (absent in the browser
 *  build, which keeps the flow without the connection screen) */
export interface MpOptions { data?: DataPrints | null; net?: { port: number } | null }

/** most hosts' addresses the host's lobby line names */
const HOST_LINE_ADDRESSES = 4;

export class Multiplayer {
  private app: FrontEndApp;
  private opts: MpOptions;
  private net: NetClient | null = null;
  private name = '';
  private mode: Mode = 'server';
  /** the LAN list's sessions (GET /api/net/lan), joinable ones first */
  private lan: SessionEntry[] = [];
  /** the newest LAN request; older answers are dropped */
  private lanAsk = 0;
  /** the session list's lines as last drawn (a click picks one of them) */
  private entries: SessionEntry[] = [];
  /** the address of "Direkte Verbindung" as typed (kept in an.directAddress) */
  private address = '';
  /** a game of this lobby is running: who left, a lost connection and a desync are shown over it */
  private playing = false;
  /** the running game's players by slot */
  private slotNames = new Map<number, string>();
  private desyncShown = false;
  /** the resyncs of the running game already noticed, and the tick of the last desync */
  private resyncsSeen = 0;
  private desyncTick = 0;
  /** notices waiting for the box in front of them to be closed */
  private notices: Notice[] = [];
  /** the notice whose box is shown */
  private shown: Notice | null = null;
  private noticeRetry: ReturnType<typeof setTimeout> | null = null;
  /** the running game: this player's slot, the waiting box and the timer that watches for it */
  private mySlot = -1;
  private stallBox: Panel | null = null;
  /** the waiting box's buttons: Spiel beenden alone, or Entfernen as well */
  private stallDrop = false;
  private stallTimer: ReturnType<typeof setInterval> | null = null;
  /** what a desync report adds about this machine and the start (no player names) */
  private reportMeta: Omit<ReportMeta, 'slot' | 'edition'> | null = null;
  private saving = false;
  private params: FreePlayParams = mpDefaults();
  private sessionName = '';
  private password = '';
  private rooms: RoomInfo[] = [];
  private room: RoomInfo | null = null;
  private you = -1;
  private announced = new Set<string>();
  private chat: ListLine[] = [];
  private draft = '';
  private view: View = null;
  private refresh = 0;
  private lastWaiting = -1;
  /** the free-play records (Infinite.mdb / InfiniteAO.mdb), loaded while the lobby is open so
   *  the start message can be answered at once */
  private bases = new Map<string, Mission[]>();

  constructor(app: FrontEndApp, opts: MpOptions = {}) {
    this.app = app;
    this.opts = opts;
    try { this.name = store.getItem('an.name') ?? ''; } catch { /* storage unavailable */ }
    try { this.address = store.getItem('an.directAddress') ?? ''; } catch { /* storage unavailable */ }
  }

  /** the desktop build: the connection screen, LAN and direct play */
  private get desktop(): boolean { return !!this.opts.net; }

  private get s() { return (id: number) => this.app.s(id); }

  /** "Mehrspielermodus": multiplayer defaults (6.1), then the name screen */
  start(): void {
    this.params = mpDefaults();
    this.sessionName = this.s(107);
    this.password = '';
    this.rooms = [];   // the edition may have changed since the last list
    this.lan = [];
    this.mode = 'server';
    // the stored name again: an import (Export all) may have brought another one
    try { this.name = store.getItem('an.name') ?? this.name; } catch { /* storage unavailable */ }

    this.nameScreen();
  }

  /** leave the session (main menu, Zurück in the lobby, end of game) */
  leave(): void {
    this.playing = false;
    this.notices = [];
    this.shown = null;
    if (this.noticeRetry) { clearTimeout(this.noticeRetry); this.noticeRetry = null; }
    if (this.stallTimer) { clearInterval(this.stallTimer); this.stallTimer = null; }
    this.stallBox?.close();
    this.stallBox = null;
    if (this.room) this.net?.send({ t: 'leave' });
    this.resetRoom();
    this.setView(null);
  }

  private resetRoom(): void {
    this.room = null; this.you = -1;
    this.announced.clear(); this.chat = []; this.lastWaiting = -1;
  }

  private setView(v: View): void {
    this.view = v;
    clearInterval(this.refresh);
    // 3.13.3; the LAN list asks the player's own backend instead of a lobby
    if (v === 'sessions') this.refresh = window.setInterval(() => { if (this.mode === 'lan') void this.askLan(false); else this.list(); }, 7000);
  }

  /** ask for the open sessions of the edition in use */
  private list(): void { this.net?.send({ t: 'list', edition: edition() }); }

  /** my claimed race in the room, -1 = none */
  private get myRace(): number { return this.room?.players.find(p => p.slot === this.you)?.race ?? -1; }
  private get isHost(): boolean { return this.you === 0; }

  // ---------------------------------------------------------------- 3.13.1 player name

  private nameScreen(): void {
    this.setView('name');
    const app = this.app;
    const go = () => {
      const name = edit.value.trim() || this.s(72);
      if (this.desktop) { this.setName(name); this.connectionScreen(); } else void this.connect(name);
    };
    const edit: TextEdit = new TextEdit(227, 350, app.fe, this.name, 20, C.black, go);
    app.show([
      app.title(this.s(91)),
      edit,
      app.back(R(260, 420, 370, 470), () => app.mainMenu()),
      app.button(R(410, 420, 550, 470), this.s(92), go),
    ], () => app.mainMenu());
  }

  private setName(name: string): void {
    this.name = name;
    try { store.setItem('an.name', name); } catch { /* storage unavailable */ }
  }

  /** browser build: the page's own server, then its session list */
  private async connect(name: string): Promise<void> {
    this.setName(name);
    if (await this.open('')) this.sessions();
  }

  /**
   * Connects to the page's own server ('') or, through it, to a host (`?to=` target) and
   * introduces the player. False when that failed: a socket error shows #99, a host that cannot be
   * reached or runs another build reports through onMessage.
   */
  private async open(to: string): Promise<boolean> {
    try {
      if (!this.net) { this.net = new NetClient(this.opts.data ?? null); this.net.on(m => this.onMessage(m)); }
      if (!await this.net.connect(this.name, to)) return false;
      this.net.hello(this.name); // also when the socket was already open (new name)
    } catch {
      this.app.fe.message(this.s(99));
      return false;
    }
    return true;
  }

  // ---------------------------------------------------------------- 3.13.2 connection (desktop build)

  /** the original's layout with our three ways (desktop-client.md 5.9); "Internet" waits for the
   *  master server (5.7) and is shown faded */
  private connectionScreen(): void {
    this.setView('connection');
    this.net?.close(); // each way opens its own connection
    const app = this.app;
    const list = new ListBox(R(250, 320, 550, 409), { font: 'dv14pt', color: C.black, onPick: v => this.pickConnection(v) }).layout(app.a);
    list.setLines([
      { text: t('Internet'), value: 0, faded: true },
      { text: t('Lokales Netzwerk'), value: 1 },
      { text: t('Direkte Verbindung'), value: 2 },
    ]);
    const back = () => this.nameScreen();
    app.show([app.title(this.s(94)), list, app.back(R(340, 420, 460, 470), back)], back);
  }

  private pickConnection(v: number): void {
    if (v === 0) this.app.fe.message(t('Internet-Spiele kommen in einer späteren Version.'));
    else if (v === 1) { this.mode = 'lan'; this.lan = []; this.sessions(); }
    else this.addressScreen();
  }

  /** "Direkte Verbindung": the host's address in the name-screen layout (3.13.1) */
  private addressScreen(): void {
    this.setView('address');
    this.net?.close();
    const app = this.app;
    const go = () => {
      const target = normalizeTarget(edit.value);
      if (!target) { app.fe.message(t('Ungültige Adresse')); return; }
      this.address = edit.value.trim();
      try { store.setItem('an.directAddress', this.address); } catch { /* storage unavailable */ }
      void this.direct(target);
    };
    const edit: TextEdit = new TextEdit(227, 350, app.fe, this.address, 60, C.black, go);
    const back = () => { this.address = edit.value.trim(); this.connectionScreen(); };
    app.show([
      // a wider box than the other titles' (the German one is 349 px), still centred
      app.title(t('Adresse des Gastgebers'), R(200, 270, 595, 299)),
      app.label(R(195, 305, 605, 335), t('IP-Adresse oder Rechnername, wahlweise mit :Port'), 'C', 'dv7pts2'),
      edit,
      app.back(R(260, 420, 370, 470), back),
      app.button(R(410, 420, 550, 470), t('Verbinden'), go),
    ], back);
  }

  /** connect to the typed host, then its session list */
  private async direct(target: string): Promise<void> {
    this.mode = 'direct';
    this.rooms = [];
    if (await this.open(target) && this.view === 'address' && this.mode === 'direct') this.sessions();
  }

  /** where the player chose the host: the address screen (direct) or the LAN list */
  private chooseAgain(): void { if (this.mode === 'direct') this.addressScreen(); else this.sessions(); }

  // ---------------------------------------------------------------- 3.13.3 session list

  private sessions(): void {
    this.setView('sessions');
    if (this.mode === 'lan') void this.askLan(true); else this.list();
    this.drawSessions();
  }

  /** the LAN list (desktop-client.md 5.4a): the player's own backend asks the network; `report`:
   *  a failure says so (#102) on entry and "Suchen", not on the automatic refresh */
  private async askLan(report: boolean): Promise<void> {
    const ask = ++this.lanAsk;
    const current = () => ask === this.lanAsk && this.view === 'sessions' && this.mode === 'lan';
    let hosts: LanHost[];
    try {
      const r = await fetch('/api/net/lan', { cache: 'no-store' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      hosts = (await r.json() as { hosts?: LanHost[] }).hosts ?? [];
    } catch {
      if (report && current()) this.app.fe.message(this.s(102), () => { if (this.view === 'sessions') this.drawSessions(); });
      return;
    }
    if (!current()) return;
    this.lan = lanSessions(hosts, edition(), this.opts.data);
    if (!this.app.fe.boxOpen) this.drawSessions(); // a refresh must not close a message box (its OK draws the list)
  }

  /** the lines: the LAN's sessions, or the lobby's (a direct host's faded when its data differs);
   *  sessions that cannot be joined come last */
  private sessionEntries(): SessionEntry[] {
    if (this.mode === 'lan') return this.lan;
    const all = this.rooms.map((room): SessionEntry => ({ room, host: null, blocked: this.mode === 'direct' ? dataBlock(room, this.opts.data) : null }));
    return [...all.filter(e => !e.blocked), ...all.filter(e => e.blocked)];
  }

  private drawSessions(): void {
    const app = this.app;
    const list = new ListBox(R(250, 320, 550, 400), { color: C.black, onPick: i => this.pick(i) }).layout(app.a);
    this.entries = this.sessionEntries();
    // protected sessions are marked (our addition); sessions that cannot be joined are faded, a
    // host of another build with its version (desktop-client.md 5.9)
    list.setLines(this.entries.map(({ room: r, host, blocked }, i) => ({
      text: `${r.name} (${r.players.length}/${r.maxPlayers})${blocked === 'version' && host ? ` - ${host.version}` : r.locked ? ` - ${t('Passwort')}` : ''}`,
      value: i, faded: blocked !== null,
    })));
    const back = () => { if (this.mode === 'lan') this.connectionScreen(); else if (this.mode === 'direct') this.addressScreen(); else this.nameScreen(); };
    const w: Widget[] = [app.title(this.s(100)), list];
    // a direct host's lobby lets others only join (5.4a)
    if (this.mode !== 'direct') w.push(app.button(R(250, 420, 340, 470), this.s(74), () => { if (this.mode === 'lan') void this.hostLan(); else this.newSession(); }));
    w.push(
      app.button(R(410, 420, 600, 470), this.s(101), () => { if (this.mode === 'lan') void this.askLan(true); else this.list(); }),
      app.back(R(340, 450, 460, 500), back),
    );
    app.show(w, back);
  }

  /** a click on a line: join, or say why not */
  private pick(i: number): void {
    const e = this.entries[i];
    if (!e) return;
    if (e.blocked) {
      const why = e.blocked === 'version' ? versionText(e.host?.version)
        : e.blocked === 'addon' ? t('Für diese Sitzung fehlen dir die Daten des Add-ons')
        : t('Deine Spieldaten unterscheiden sich von denen des Gastgebers');
      this.app.fe.message(why, () => { if (this.view === 'sessions') this.drawSessions(); });
    } else if (this.mode === 'lan' && e.host) void this.joinLan(e.host, e.room);
    else this.join(e.room);
  }

  /** a LAN session: connect to its host through the own backend, then join */
  private async joinLan(host: LanHost, room: RoomInfo): Promise<void> {
    if (await this.open(hostTarget(host.address, host.port)) && this.view === 'sessions' && this.mode === 'lan') this.join(room);
  }

  /** "Neu" in the LAN list: the session is hosted on the player's own backend */
  private async hostLan(): Promise<void> {
    if (await this.open('') && this.view === 'sessions' && this.mode === 'lan') this.newSession();
  }

  private join(r: RoomInfo): void {
    if (r.locked) this.joinPassword(r);
    else this.net?.send({ t: 'join', room: r.id, edition: edition() });
  }

  /** password of a protected session: the name-screen layout (3.13.1) with a masked edit */
  private joinPassword(r: RoomInfo): void {
    this.setView('join-password');
    const app = this.app;
    const go = () => this.net?.send({ t: 'join', room: r.id, password: edit.value, edition: edition() });
    const edit: TextEdit = new TextEdit(227, 350, app.fe, '', 20, C.black, go);
    edit.mask = true;
    const back = () => this.sessions();
    app.show([
      app.title(t('Passwort')),
      app.label(R(220, 305, 580, 335), r.name, 'C'),
      edit,
      app.back(R(260, 420, 370, 470), back),
      app.button(R(410, 420, 550, 470), this.s(92), go),
    ], back);
  }

  // ---------------------------------------------------------------- 3.13.4 new session

  private newSession(): void {
    this.setView('new');
    const app = this.app, p = this.params;
    const edit: TextEdit = new TextEdit(227, 315, app.fe, this.sessionName, 15, C.black, () => { this.sessionName = edit.value; }, true);
    const keep = () => { this.sessionName = edit.value || this.s(107); };
    const players = (d: number) => { keep(); p.players = Math.max(2, Math.min(3, p.players + d)); this.newSession(); };
    const back = () => this.sessions();
    app.show([
      app.title(this.s(108), R(230, 240, 565, 270)),
      app.label(R(220, 285, 565, 315), this.s(109), 'C'),
      edit,
      app.label(R(220, 382, 565, 412), this.s(110), 'C'),
      new SpriteButton('PFEIL-LINKS', 310, 410, app.fe, () => players(-1)),
      new Label(R(380, 425, 400, 445), String(p.players), 'dv18pt', C.brown),
      new SpriteButton('PFEIL-RECHTS', 430, 410, app.fe, () => players(1)),
      app.button(R(220, 475, 565, 490), this.s(293), () => { keep(); app.worldParams('mp', p, () => this.newSession()); }),
      app.back(R(260, 500, 370, 530), back),
      app.button(R(410, 500, 550, 530), this.s(92), () => { keep(); this.newPassword(); }),
    ], back);
  }

  /** optional session password (our addition): the name-screen layout; empty = open session */
  private newPassword(): void {
    this.setView('new-password');
    const app = this.app;
    const go = () => { this.password = edit.value; this.create(); };
    const edit: TextEdit = new TextEdit(227, 350, app.fe, this.password, 20, C.black, go);
    edit.mask = true;
    const back = () => { this.password = edit.value; this.newSession(); };
    app.show([
      app.title(t('Passwort (optional)')),
      app.label(R(195, 305, 605, 335), t('Leer lassen für ein offenes Spiel'), 'C'),
      edit,
      app.back(R(260, 420, 370, 470), back),
      app.button(R(410, 420, 550, 470), this.s(92), go),
    ], back);
  }

  /** create the session; the host draws the terrain seed here (3.13.4) and sends all four
   *  world parameters and the add-on flag (the original sent size, seed and the AO flag, 8,
   *  addon.md 11.5), and the edition in use (ours) */
  private create(): void {
    const p = this.params;
    // the rows' choice (front-end.md 3.7): island free play ("Addon: Ja"), or a map type with the
    // add-on rules ("Seefahrt: Ja") or without them; sent as the add-on flag and the map type
    const k = this.app.worldOf(p);
    this.net?.send({
      t: 'create', name: this.sessionName || this.s(107), maxPlayers: p.players, password: this.password,
      setup: { mode: 'random', seed: randomSeed(), sizeBits: SIZE_BITS[p.size], resources: p.resources, development: p.development, stock: p.stock, addon: k.addon, edition: edition(),
        // the Enhanced peace time (our addition, enhanced-edition.md R1); never in a Classic session
        ...(edition() === 'enhanced' && p.peace ? { peace: p.peace } : {}),
        // the Enhanced map type (our addition, enhanced-edition.md R2); never in a Classic session
        ...(edition() === 'enhanced' && k.mapType ? { mapType: k.mapType } : {}),
        // the Enhanced difficulty (our addition, enhanced-edition.md 2.12); only when not Normal, never in a Classic session
        ...(edition() === 'enhanced' && difficultyOf(p.difficulty) !== DIFFICULTY_NORMAL ? { difficulty: difficultyOf(p.difficulty) } : {}) },
    });
  }

  // ---------------------------------------------------------------- 3.13.5 race selection

  /** clicking a free race sends the claim; the chat lobby opens when the server confirms it */
  private raceScreen(): void {
    this.setView('race');
    const taken = new Set<number>();
    for (const p of this.room?.players ?? []) if (p.slot !== this.you && p.race >= 0) taken.add(p.race);
    const back = () => { this.leave(); this.sessions(); };
    const pick = (race: number) => this.net?.send({ t: 'race', race });
    this.app.show(this.app.raceWidgets(227, pick, back, taken), back, this.room?.setup.addon ? 'RASSENWAHLAO' : 'RASSENWAHL');
  }

  // ---------------------------------------------------------------- 3.13.6 chat lobby

  private chatScreen(): void {
    this.setView('chat');
    const app = this.app;
    // the log shows 6 of its 14-px lines, 5 fewer than the original's (250,260)-(550,420): the
    // seat rows below it (our addition) start at y 360
    const log = new ListBox(R(250, 260, 550, 356), { onPick: null, color: C.black, align: 'L', spacing: 1.0 }).layout(app.a);
    const f = app.a.font('dv7pts2');
    const lines: ListLine[] = [];
    for (const l of this.chat) for (const t of f.wrap(l.text, 300 - 18)) lines.push({ text: t, value: 0, marked: l.marked });
    log.setLines(lines);
    log.scrollTo(log.maxTop);
    const send = () => {
      const line = edit.value.trim();
      if (line) this.net?.send({ t: 'chat', text: line });
      this.draft = edit.value = '';
      app.fe.redraw();
    };
    const edit: TextEdit = new TextEdit(227, 430, app.fe, this.draft, 30, C.black, send);
    const back = () => { this.leave(); this.sessions(); };
    const start = app.button(R(400, 500, 580, 520), this.s(115), () => this.net?.send({ t: 'start' }));
    start.visible = this.isHost && this.startable(); // host only (3.13.6), once everybody present has a race
    app.show([
      app.title(this.s(121), R(230, 240, 565, 259)),
      log, ...this.seatRows(), edit,
      app.back(R(260, 500, 370, 520), back),
      start,
    ], back, 'MAINMENU', () => { this.draft = edit.value; });
  }

  /** one row per race (our addition): race name, then the player who claimed it, or what plays it
   *  otherwise: "Computer" / "Leer", a toggle for the host (value-button style of 3.7) */
  private seatRows(): Widget[] {
    const app = this.app, room = this.room;
    if (!room) return [];
    const rows: Widget[] = [];
    for (let race = 0; race < RACES; race++) {
      const y = 360 + race * 20, p = room.players.find(q => q.race === race);
      rows.push(app.label(R(250, y, 400, y + 20), this.s(116 + race), 'L', 'dv14pt'));
      const text = p ? p.name : room.computer[race] ? t('Computer') : t('Leer');
      if (!p && this.isHost) {
        rows.push(app.value(R(400, y, 550, y + 20), text, () => {
          const computer = [...room.computer];
          computer[race] = !computer[race];
          this.net?.send({ t: 'seats', computer });
        }));
      } else {
        rows.push(new Label(R(400, y, 550, y + 20), text, 'dv14pt', p ? C.brown : C.black, 'R'));
      }
    }
    return rows;
  }

  /** every member has a race and at least two races play */
  private startable(): boolean {
    const r = this.room;
    if (!r || r.players.some(p => p.race < 0)) return false;
    let n = 0;
    for (let race = 0; race < RACES; race++) if (r.players.some(p => p.race === race) || r.computer[race]) n++;
    return n >= 2;
  }

  /**
   * The host's lobby in the desktop build: one marked system line with the addresses others
   * connect to (GET /api/net/host). The game listener opens with the session, so a closed one is
   * asked again a few times; nothing is shown while it stays closed.
   */
  private async hostLine(room: string, tries = 3): Promise<void> {
    let info: NetHostInfo | null = null;
    try {
      const r = await fetch('/api/net/host', { cache: 'no-store' });
      if (r.ok) info = await r.json() as NetHostInfo;
    } catch { /* no line */ }
    if (!info || this.room?.id !== room) return;
    const port = info.port;
    if (port === null) { if (tries > 1) setTimeout(() => void this.hostLine(room, tries - 1), 1000); return; }
    // dv7pts2 has no brackets: an IPv6 address is shown bare, which the address screen takes
    // with the default port, and left out when the listener runs on another port
    const where = (info.addresses ?? []).filter(a => !a.includes(':') || port === GAME_PORT)
      .slice(0, HOST_LINE_ADDRESSES).map(a => (a.includes(':') ? a : hostTarget(a, port))).join(', ');
    if (!where) return;
    this.say(t('Andere Spieler verbinden sich mit {0}', where), true);
    if (this.view === 'chat') this.chatScreen();
  }

  private say(text: string, marked = false): void { this.chat.push({ text, value: 0, marked }); if (this.chat.length > 200) this.chat.shift(); }

  private playerName(slot: number): string { return this.room?.players.find(p => p.slot === slot)?.name ?? '?'; }

  /** "Warte auf %d Spieler" / "Alle Spieler komplett!" when the count changes */
  private waitLine(): void {
    const r = this.room;
    if (!r) return;
    const missing = r.maxPlayers - r.players.length;
    if (missing === this.lastWaiting) return;
    this.lastWaiting = missing;
    this.say(missing > 0 ? format(this.s(123), missing) : this.s(124));
  }

  // ---------------------------------------------------------------- messages

  /** a box over the running game (the game goes on behind it); one at a time, in order */
  private notice(text: string, then?: () => void, save = false): void {
    this.notices.push({ text, then, save });
    this.nextNotice();
  }

  private nextNotice(): void {
    if (this.shown || this.noticeRetry) return;
    const n = this.notices[0];
    if (!n) return;
    // the waiting box gives way (it comes back if the wait goes on); any other box, such as the
    // game menu's question, is answered first
    this.stallBox?.close();
    if (this.app.fe.boxOpen) { this.noticeRetry = setTimeout(() => { this.noticeRetry = null; this.nextNotice(); }, 300); return; }
    this.shown = n;
    const done = () => {
      this.shown = null;
      this.notices = this.notices.filter(x => x !== n);
      n.then?.();
      this.nextNotice();
    };
    if (!n.save) { this.app.fe.message(n.text, done); return; }
    const box: Panel = this.app.fe.panel(n.text, [
      { label: t('Bericht speichern'), run: () => this.saveReport(box, n.text) },
      { label: this.s(181), run: () => { box.close(); done(); } },
    ]);
  }

  /** "Bericht speichern": the desync report as a download, once its agreed snapshot exists */
  private saveReport(box: Panel, text: string): void {
    const g = this.app.hostNow();
    if (this.saving || !g || !this.reportMeta) return;
    this.saving = true;
    const since = Date.now(), meta = this.reportMeta;
    const write = () => {
      this.saving = false;
      const r = g.desyncReport({ ...meta, created: new Date().toISOString() });
      if (!r) { box.setText(`${text}\n${t('Kein Bericht: das Spiel ist schon beendet')}`); return; }
      const name = `oan-desync-tick${r.desync?.tick ?? r.snapshot?.tick ?? 0}-slot${r.slot}.json.gz`;
      void packGzip([JSON.stringify(r)]).then(b => { download(b, name); box.setText(`${text}\n${t('Gespeichert: {0}', name)}`); });
    };
    const wait = () => {
      if (g.desyncReady || !this.playing || Date.now() - since > REPORT_WAIT_MS) { write(); return; }
      box.setText(`${text}\n${t('Der Bericht wird erstellt …')}`);
      setTimeout(wait, 250);
    };
    wait();
  }

  /**
   * The waiting box (desktop-client.md 5.6): after 3 s without the commands of every player for
   * the next tick, who is missing and for how long, with "Spiel beenden"; after 10 s (45 s for a
   * player who has sent nothing yet, perhaps still loading) also "Entfernen", which asks the
   * server to drop them (it decides, lobby.ts `drop`; they then leave as with `gone`). It closes
   * when the game goes on; notices come first. Missing own commands mean that the connection to
   * the server (or the desktop host) stalls: the server echoes every batch, and nobody can be
   * removed from here.
   */
  private checkStall(): void {
    // a notice's box replaced without its OK: show it again
    if (this.shown && !this.app.fe.boxOpen) { this.shown = null; this.nextNotice(); }
    const g = this.playing ? this.app.hostNow() : null;
    // the first resync of a game is told once (the states differed, now they are the same again),
    // with the report button: the report holds every player's world from just before it
    if (g && g.resyncs > this.resyncsSeen) {
      const first = this.resyncsSeen === 0;
      this.resyncsSeen = g.resyncs;
      if (first && !this.desyncShown) {
        this.desyncShown = true;
        this.notice(`${t('Die Spielstände wichen voneinander ab und wurden abgeglichen.')}\n${t('Bitte speichert beide einen Bericht.')}`, undefined, true);
      }
    }
    // this page could not use a resync's world: the states still differ, as without a resync
    if (g && g.resyncFailed > 0 && !this.desyncShown) {
      this.desyncShown = true;
      this.notice(`${t('Achtung: Spielstände weichen ab (Tick {0})', this.desyncTick)}\n${t('Bitte speichert beide einen Bericht.')}`, undefined, true);
    }
    const clock = (ms: number) => { const sec = Math.floor(ms / 1000); return `(${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')})`; };
    // stopped for a resync (the source's world on its way): the same box, without Entfernen
    const held = g?.resyncWait() ?? null;
    const s = g && held === null ? g.stall() : null;
    if (held === null ? !s || s.ms < STALL_BOX_MS || s.slots.length === 0 : held < RESYNC_BOX_MS) { this.stallBox?.close(); this.stallBox = null; return; }
    if (this.shown || this.notices.length) return;
    let text: string, drop = false;
    if (held !== null || !s) text = `${t('Spielstände werden abgeglichen …')} ${clock(held ?? 0)}`;
    else {
      const own = s.slots.includes(this.mySlot);
      const who = own ? (this.mode === 'server' ? t('Warte auf den Server') : t('Warte auf den Gastgeber'))
        : t('Warte auf {0}', s.slots.map(x => this.slotNames.get(x) ?? '?').join(', '));
      text = `${who} ${clock(s.ms)}`;
      // a desktop host (slot 0 in the LAN and direct modes: remote players never create sessions,
      // and a desktop host's session ends with it) is not offered: dropping it would end the
      // session for everyone, which "Spiel beenden" already does for this player
      const hostMissing = this.mode !== 'server' && s.slots.includes(0);
      drop = !own && !hostMissing && s.ms >= (s.unheard.length ? DROP_FIRST_MS : DROP_MS);
    }
    if (this.stallBox?.open && this.stallDrop === drop) { this.stallBox.setText(text); return; }
    if (!this.stallBox?.open && this.app.fe.boxOpen) return;
    this.stallBox?.close();
    const end = { label: this.s(69), run: () => this.app.fe.ask(this.s(203), () => this.app.endMultiplayerGame()) };
    const remove = {
      label: t('Entfernen'),
      run: () => { for (const x of this.app.hostNow()?.stall()?.slots ?? []) if (x !== this.mySlot) this.net?.send({ t: 'drop', slot: x }); },
    };
    this.stallBox = this.app.fe.panel(text, drop ? [remove, end] : [end]);
    this.stallDrop = drop;
  }

  /**
   * During a game: another player left (the original's #194, the game goes on without them), the
   * connection to the host or server is gone (#195, the session is over: back to the main menu;
   * the original ends the session for everyone when its host quits), the players' states differ
   * (once). True when the message was handled here.
   */
  private inGame(m: ServerMsg): boolean {
    if (!this.playing) return false;
    if (m.t === 'gone') { this.notice(format(this.s(194), this.slotNames.get(m.slot) ?? '?')); return true; }
    // the states differ: a resync repairs it (now or at a later checkpoint, checkStall tells of
    // it); the players are warned only when no resync will come, or one was called off
    if (m.t === 'desync') this.desyncTick = m.tick;
    if ((m.t === 'desync' && !m.resync) || (m.t === 'resync' && m.from < 0)) {
      if (!this.desyncShown) {
        this.desyncShown = true;
        this.notice(`${t('Achtung: Spielstände weichen ab (Tick {0})', m.tick)}\n${t('Bitte speichert beide einen Bericht.')}`, undefined, true);
      }
      return true;
    }
    if (m.t === 'desync' || m.t === 'resync' || m.t === 'state') return true;
    if (m.t === 'error' && m.code === 'connect' && (m.message === LOST_HOST || m.message === LOST_SERVER)) {
      // the session is over: only the box already shown stays in front of it
      this.notices = this.shown ? [this.shown] : [];
      this.notice(this.s(195), () => this.app.endMultiplayerGame());
      this.playing = false;
      return true;
    }
    return false;
  }

  private onMessage(m: ServerMsg): void {
    if (this.inGame(m)) return;
    switch (m.t) {
      case 'rooms':
        if (this.mode === 'lan') break; // the LAN list comes from the own backend
        // the server lists only our edition's sessions; an older server may send them all
        this.rooms = m.rooms.filter(r => editionOf(r.setup) === edition());
        // a refresh must not close a message box (the boxes of this screen draw the list on OK)
        if (this.view === 'sessions' && !this.app.fe.boxOpen) this.drawSessions();
        break;
      case 'room': {
        const before = this.room?.players ?? [];
        const first = !this.room;
        this.room = m.room; this.you = m.you;
        if (first) {
          this.chat = []; this.announced.clear(); this.lastWaiting = -1; this.say(this.s(122));
          this.preload(m.room.setup);
          if (this.desktop && m.you === 0 && this.net && !this.net.remote) void this.hostLine(m.room.id);
        }
        for (const p of before) if (!m.room.players.some(q => q.name === p.name)) this.say(format(this.s(120), p.name));
        for (const p of m.room.players) {
          const key = `${p.name}|${p.race}`;
          if (p.race >= 0 && !this.announced.has(key)) { this.announced.add(key); this.say(format(this.s(119), p.name, this.s(116 + p.race))); }
        }
        this.waitLine();
        if (this.myRace < 0) { if (first || this.view === 'race' || this.view === 'chat' || this.view === 'join-password' || this.view === 'new-password') this.raceScreen(); }
        else if (this.view === 'race' || this.view === 'chat') this.chatScreen();
        break;
      }
      case 'left':
        this.resetRoom();
        break;
      case 'chat':
        this.say(`${m.name}: ${m.text}`);
        if (this.view === 'chat') this.chatScreen();
        break;
      case 'error':
        if (!this.view) break;
        // a host of another build (desktop build): back to where the host was chosen
        if (m.code === 'version') this.app.fe.message(versionText(m.version), () => { if (this.mode === 'server') this.app.mainMenu(); else this.chooseAgain(); });
        else if (m.code === 'password') this.app.fe.message(t('Falsches Passwort!'));
        // the backend's and the host's German texts are keys
        else if (m.code === 'connect') {
          // also a host or the own server lost later (net.ts)
          const lostHost = m.message === LOST_HOST, lostServer = m.message === LOST_SERVER;
          if (lostHost || lostServer) { this.resetRoom(); this.rooms = []; this.lan = []; }
          const text = lostHost ? t('Die Verbindung zum Gastgeber wurde getrennt') : lostServer ? t('Die Verbindung zum Server wurde getrennt')
            : m.message ? t(m.message) : t('Der Gastgeber ist nicht erreichbar');
          this.app.fe.message(text, () => { if (this.mode === 'server') this.nameScreen(); else this.chooseAgain(); });
        }
        else if (m.code === 'data') this.app.fe.message(m.message ? t(m.message) : t('Deine Spieldaten unterscheiden sich von denen des Gastgebers'), () => this.sessions());
        else if (m.code === 'room' && m.message === 'Der Gastgeber hat die Sitzung beendet') { this.resetRoom(); this.app.fe.message(t('Der Gastgeber hat die Sitzung beendet'), () => this.sessions()); }
        else if (m.code === 'room' || m.code === 'full') this.app.fe.message(this.s(103), () => this.sessions());
        else if (m.code === 'race') { if (this.view === 'race') this.raceScreen(); this.app.fe.message(this.s(114)); }
        else this.app.fe.message(m.message ? t(m.message) : this.s(103)); // the lobby's German texts (lobby.ts) are keys
        break;
      case 'start':
        this.startGame(m.setup, m.players, m.you, m.seats ?? []);
        break;
      case 'gone':
        if (this.room) this.say(format(this.s(194), this.playerName(m.slot)));
        break;
    }
  }

  private campaignOf(setup: GameSetup): Campaign { return setup.addon ? FREEPLAY_AO : FREEPLAY_CAMPAIGN; }

  /** load the free-play records while the players are still in the lobby */
  private preload(setup: GameSetup): void {
    if (setup.mode !== 'random') return;
    const c = this.campaignOf(setup);
    if (!this.bases.has(c.id)) void this.app.missions(c).then(ms => { this.bases.set(c.id, ms); }).catch(() => { /* reported at the start */ });
  }

  /**
   * Everybody goes to the loading screen; the game listens to the net from the first moment
   * (messages arriving while the records load are kept and handed over first). Every client
   * builds the same record from the start message alone: setup + seats (freeplay.ts mpMission).
   */
  private startGame(setup: GameSetup, players: number, you: number, seats: Seat[]): void {
    const app = this.app, net = this.net!;
    const early: ServerMsg[] = [];
    const stopEarly = net.on(m => early.push(m));
    const relay = {
      send: net.send.bind(net),
      on: (l: (m: ServerMsg) => void) => { stopEarly(); for (const m of early.splice(0)) l(m); return net.on(l); },
    };
    const random = setup.mode === 'random' && seats.length > 0;
    const c = this.campaignOf(setup);
    // the players by their game slot: the seats' humans, or the room's members in order
    this.slotNames = new Map(random
      ? seats.flatMap(s => (s.kind === 'human' ? [[s.slot, s.name] as [number, string]] : []))
      : (this.room?.players ?? []).map((p, i) => [i, p.name] as [number, string]));
    this.playing = true;
    this.desyncShown = false;
    this.resyncsSeen = 0;
    this.desyncTick = 0;
    this.saving = false;
    this.reportMeta = {
      build: BUILD_VERSION, data: this.opts.data ?? null, engine: navigator.userAgent, created: '', slotRaces: slotRaces(seats),
      start: { setup, seats: seats.map(x => ({ race: x.race, kind: x.kind, ...(x.kind === 'human' ? { slot: x.slot } : {}) })) },
    };
    this.notices = [];
    this.shown = null;
    this.mySlot = you;
    if (this.stallTimer) clearInterval(this.stallTimer);
    this.stallTimer = setInterval(() => this.checkStall(), 250);
    this.setView(null);
    app.loadingScreen(random && !!setup.addon);
    const run = async (g: GameHost) => {
      if (random) {
        const base = (this.bases.get(c.id) ?? await app.missions(c))[0];
        await g.startLockstep(c, mpMission(base, setup, seats), slotRaces(seats), you, relay, editionOf(setup));
      } else {
        // a campaign-mission room (developer lobby in main.ts): the old path
        stopEarly();
        await g.startMultiplayer(setup, players, you, net);
      }
    };
    const go = (g: GameHost) => run(g)
      .then(() => app.enterMultiplayerGame(random ? c : undefined))
      .catch(err => { stopEarly(); console.error(err); app.fe.message(t('Fehler: {0}', errText(err)), () => app.mainMenu()); });
    const now = app.hostNow();
    if (now) { now.endGame(); now.hidden = true; void go(now); } else void app.game().then(g => go(g));
  }
}
