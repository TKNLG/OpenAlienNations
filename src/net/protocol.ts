// Messages between browser clients and the server (JSON over WebSocket).
// Lockstep model: see docs/architecture/simulation.md and docs/architecture/multiplayer.md.

import type { Command, Edition } from '../engine/world.ts';

/** commands each client issues are executed this many ticks later (hides network latency) */
export const INPUT_DELAY_TICKS = 3;
/** clients report a state hash every this many ticks */
export const HASH_INTERVAL = 40;
/** races of a free-play session (Amazonen, Pimmons, Sajikis) */
export const RACES = 3;

export interface RoomInfo {
  id: string;
  name: string;
  host: string;
  /** `race`: the race the member has claimed in the lobby, -1 = none yet */
  players: { slot: number; name: string; race: number }[];
  /** most people that can join (the "Anzahl der Spieler" of the new-session screen) */
  maxPlayers: number;
  started: boolean;
  /** joining needs a password (the password itself never leaves the server) */
  locked: boolean;
  /** per race 0..2: what plays the race if no member claims it, chosen by the host:
   *  true = a computer player, false = nobody (our extension, docs/architecture/multiplayer.md) */
  computer: boolean[];
  /** what will be played: campaign mission or random map */
  setup: GameSetup;
  /** the host's data fingerprint for this session's mode (the add-on one for add-on island free
   *  play, else the base one; formats/fingerprint.ts); absent when the host sent none */
  data?: string | null;
}

/** a page's data fingerprints (`/api/info` field `data`; null = no such data) */
export interface DataPrints { base: string | null; addon: string | null }

/** the desktop build's game port: game listener (TCP) and LAN discovery (UDP)
 *  (docs/architecture/desktop-client.md 5.4a) */
export const GAME_PORT = 41999;

/** one host of the LAN list (`GET /api/net/lan`): `address` is where its answer came from,
 *  `port` its game listener */
export interface LanHost { address: string; port: number; version: string; proto: number; rooms: RoomInfo[] }

/** `GET /api/net/host`: the game listener's port (null while closed) and this PC's addresses
 *  others can reach it under (IPv4 first) */
export interface NetHostInfo { port: number | null; addresses: string[] }

export interface GameSetup {
  /** 'mission': a campaign map; 'random': generated map with seed */
  mode: 'mission' | 'random';
  campaign?: string;
  mission?: number;
  seed?: number;
  sizeBits?: number;
  /** free-play world parameters 0..2 (docs/ui/front-end.md 6): object density, research, stock */
  resources?: number;
  development?: number;
  stock?: number;
  /** Gold Edition island free play (InfiniteAO.mdb, docs/formats/addon.md 11.5: the AO flag of
   *  the original's start message) */
  addon?: boolean;
  /** the host's edition (docs/roadmap.md "Enhanced Edition"); every peer builds its world with
   *  it. Absent = classic; the server fills it in when a session is created */
  edition?: Edition;
  /** Enhanced Edition: the peace time in minutes (docs/game/enhanced-edition.md R1); absent or
   *  0 = none. Every peer builds the same end tick from it (World.peaceEnd) */
  peace?: number;
  /** Enhanced Edition: the map type ("Kartentyp", docs/game/enhanced-edition.md R2); absent or 0 =
   *  Klassisch. Every peer builds the same terrain from it (world/free-play.ts) */
  mapType?: number;
  /** Enhanced Edition: the computer players' difficulty ("Schwierigkeit", docs/game/enhanced-edition.md
   *  2.12): 0 Leicht, 2 Schwer; absent = Normal (1). Never sent by a Classic host; every peer builds
   *  its world with it (World.difficulty) */
  difficulty?: number;
}

/** who plays a race in a started game. Humans carry their lockstep slot; computer players run
 *  inside every client's world (deterministic AI), so they need no slot and send nothing */
export type Seat =
  | { race: number; kind: 'human'; slot: number; name: string }
  | { race: number; kind: 'computer' }
  | { race: number; kind: 'empty' };

export type ClientMsg =
  /** first message: `version` and `proto` (net/version.ts) must match the server's, or it
   *  refuses with an `error` of code 'version' and closes the connection; `data`: the page's
   *  data fingerprints, checked when joining a session whose host sent its own */
  | { t: 'hello'; name: string; version?: string; proto?: number; data?: DataPrints }
  /** open sessions of the client's edition (absent = classic) */
  | { t: 'list'; edition?: Edition }
  /** `password`: empty or absent = open session; the session's edition is `setup.edition` */
  | { t: 'create'; name: string; maxPlayers: number; setup: GameSetup; password?: string }
  /** `edition`: the client's (absent = classic); a session of the other edition refuses it */
  | { t: 'join'; room: string; password?: string; edition?: Edition }
  | { t: 'leave' }
  /** claim a race in the lobby (-1 = give it back); refused if another member holds it */
  | { t: 'race'; race: number }
  /** host: computer player (true) or nobody (false) for each race no member claims */
  | { t: 'seats'; computer: boolean[] }
  | { t: 'start' }
  /** this player's commands for one tick (possibly empty) */
  | { t: 'cmds'; tick: number; cmds: Command[] }
  | { t: 'hash'; tick: number; hash: number }
  | { t: 'chat'; text: string }
  /** a running game waits for this player: drop it (the server decides, lobby.ts `drop`) */
  | { t: 'drop'; slot: number }
  /** a resync's source: one part of its packed world (net/state-pack.ts), in order; the server
   *  relays it to the other players */
  | { t: 'state'; id: number; part: number; parts: number; data: string };

/** machine-readable reason of an `error` the client reacts to. 'data': the joiner's data
 *  fingerprint differs from the host's (or the add-on data is missing); 'connect': the player's
 *  own backend cannot reach the host it was asked to dial (desktop build) */
export type ErrorCode = 'room' | 'full' | 'password' | 'race' | 'start' | 'version' | 'data' | 'connect';

export type ServerMsg =
  /** `version`, `proto`: the server's build (net/version.ts); older servers send neither */
  | { t: 'welcome'; id: string; version?: string; proto?: number }
  | { t: 'rooms'; rooms: RoomInfo[] }
  | { t: 'room'; room: RoomInfo; you: number }
  | { t: 'left' }
  /** game starts: everyone uses the same setup; `players` = number of human slots, `you` = own
   *  slot; `seats` = one entry per race (random maps; mission games leave it empty) */
  | { t: 'start'; setup: GameSetup; players: number; you: number; seats: Seat[] }
  /** one player's commands for a tick, relayed to everyone (including the sender) */
  | { t: 'cmds'; slot: number; tick: number; cmds: Command[] }
  /** the players' state hashes for `tick` differ. `resync`: 'now' = a `resync` follows; 'later' =
   *  one follows at a later checkpoint (the last was too recent); absent = none will (the game's
   *  resyncs are used up): the players are warned */
  | { t: 'desync'; tick: number; hashes: Record<number, number>; resync?: 'now' | 'later' }
  /** after a desync every player stops after tick `tick`; slot `from` sends its world of that
   *  tick (`state`), everyone (`from` too) rebuilds the world from it and the game goes on.
   *  `from` -1: this resync (`id`) is called off, every player goes on with its own world */
  | { t: 'resync'; id: number; tick: number; from: number }
  /** a part of the resync source's world, relayed */
  | { t: 'state'; id: number; part: number; parts: number; data: string }
  | { t: 'gone'; slot: number }
  | { t: 'chat'; slot: number; name: string; text: string }
  /** `version`: with code 'version', the server's build version */
  | { t: 'error'; message: string; code?: ErrorCode; version?: string };
