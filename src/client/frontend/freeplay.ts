// Free-play ("Endlosspiel" / "Erschaffe eine Welt") parameters and their mapping onto the
// Infinite.mdb record. Spec: docs/ui/front-end.md 6.

import type { Mission } from '../../formats/mission.ts';
import type { GameSetup, Seat } from '../../net/protocol.ts';
import type { Campaign } from '../data.ts';
import { mapTypeOf } from '../../world/map-types.ts';
import { difficultyOf, DIFFICULTY_NORMAL } from '../../engine/world.ts';

/** Infinite.mdb (mode 4): record 0..2 = free play with race 0..2 as the human, 3 = multiplayer */
export const FREEPLAY_CAMPAIGN: Campaign = { id: 'infinite', label: 'Endlosspiel', mdb: 'Infinite.mdb', mapPrefix: '' };

export interface FreePlayParams {
  /** 0 Klein, 1 Mittel, 2 Groß */
  size: number;
  /** 0 Wenig, 1 Mittel, 2 Viel (object density for the world populator) */
  resources: number;
  /** 0 Niedrig, 1 Mittel, 2 Hoch */
  development: number;
  /** 0 Niedrig, 1 Mittel, 2 Hoch */
  stock: number;
  /** multiplayer only: 2..3 */
  players: number;
  /** Gold Edition: island free play (InfiniteAO.mdb, docs/formats/addon.md 11.4) */
  addon?: boolean;
  /** Enhanced Edition: peace time in minutes, one of PEACE_MINUTES (docs/game/enhanced-edition.md
   *  R1, our addition); 0 = Aus, the default */
  peace?: number;
  /** Enhanced Edition: map type ("Kartentyp", docs/game/enhanced-edition.md R2, our addition;
   *  world/map-types.ts MapType); 0 = Klassisch, the default */
  mapType?: number;
  /** Enhanced Edition with Gold data: the "Seefahrt" row (our addition, docs/ui/front-end.md 3.7):
   *  a map type other than Klassisch plays with the add-on rules (harbours, ships). A menu value
   *  only: the record carries it as `addon` + `mapType` (worldChoice); default false (Nein) */
  seafaring?: boolean;
  /** Enhanced Edition: the computer players' difficulty ("Schwierigkeit", docs/game/enhanced-edition.md
   *  2.12, our addition): 0 Leicht, 1 Normal (the default), 2 Schwer */
  difficulty?: number;
}

/**
 * What the world-parameter rows choose (docs/ui/front-end.md 3.7): whether the free-play records
 * of the add-on (InfiniteAO.mdb) are used, and the record's map type. "Addon: Ja" is the original
 * island free play: map type Klassisch whatever the hidden Kartentyp row last held. "Addon: Nein"
 * plays the Kartentyp row's map type (Enhanced Edition only), with the add-on rules when the install
 * has the Gold data and "Seefahrt: Ja" (only offered for a map type other than Klassisch). Classic
 * has no map type and no Seefahrt row. `gold`: the install has the Gold Edition data.
 */
export function worldChoice(p: FreePlayParams, enhanced: boolean, gold: boolean): { addon: boolean; mapType: number } {
  if (p.addon && gold) return { addon: true, mapType: 0 };
  const mapType = enhanced ? mapTypeOf(p.mapType) : 0;
  return { addon: gold && mapType > 0 && !!p.seafaring, mapType };
}

/** the peace-time settings in minutes, 0 = Aus (Enhanced Edition, docs/game/enhanced-edition.md R1) */
export const PEACE_MINUTES: readonly number[] = [0, 5, 15, 30, 60];

/** 6.1 defaults (peace time: Aus; map type: Klassisch; Seefahrt: Nein; difficulty: Normal) */
export const spDefaults = (): FreePlayParams => ({ size: 1, resources: 2, development: 0, stock: 0, players: 2, peace: 0, mapType: 0, seafaring: false, difficulty: DIFFICULTY_NORMAL });
export const mpDefaults = (): FreePlayParams => ({ size: 1, resources: 2, development: 2, stock: 2, players: 2, peace: 0, mapType: 0, seafaring: false, difficulty: DIFFICULTY_NORMAL });

/** size bits per world size: 128, 256, 512 cells (6.2) */
export const SIZE_BITS = [7, 8, 9];
const STOCK_GOLD = [300, 3000, 10000], STOCK_GOODS = [15, 20, 25];
const RESEARCH_LEVEL = [0, 12, 20];

/** a fresh terrain seed. The original draws 0..32767; we use 31 bits from the browser's CSPRNG */
export function randomSeed(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] & 0x7fffffff;
}

/**
 * The free-play record with the menu overrides applied (6.2): size bits, seed, stock (start gold
 * and goods 0..5 of the first town-hall column in all three race blocks) and development
 * (research level 12 / 20 for every player, in addition to the record's own level; the levels
 * are a union, so the larger one stands for both). In an add-on record the economy adds the
 * add-on inventions 30..32 of that level (docs/game/economy.md 4.4.2).
 */
export function applyFreePlay(base: Mission, p: FreePlayParams, seed: number): Mission {
  return {
    ...base,
    seed,
    resources: p.resources,
    // Enhanced peace time (R1): only when set, so a Classic record stays as it was
    ...(p.peace ? { peace: p.peace } : {}),
    // Enhanced map type (R2): likewise only when not Klassisch
    ...(p.mapType ? { mapType: p.mapType } : {}),
    // Enhanced difficulty (2.12): likewise only when not Normal (0 is Leicht, so not a plain truth test)
    ...(difficultyOf(p.difficulty) !== DIFFICULTY_NORMAL ? { difficulty: difficultyOf(p.difficulty) } : {}),
    sizeBits: SIZE_BITS[p.size] ?? 8,
    races: base.races.map(r => ({
      ...r,
      gold: STOCK_GOLD[p.stock],
      startGoods: r.startGoods.map((g, i) => (i <= 5 ? [STOCK_GOODS[p.stock], g[1]] : [g[0], g[1]]) as [number, number]),
      researchLevel: Math.max(r.researchLevel, RESEARCH_LEVEL[p.development]),
    })),
  };
}

/**
 * The record of a multiplayer free-play game, built by every client from the start message alone
 * (docs/architecture/multiplayer.md "Start"): record 0 of Infinite.mdb / InfiniteAO.mdb (`base`)
 * with the host's world parameters (6.2), no mission goals (the last survivor wins), and the race
 * blocks set from the seats: a human or computer seat is present (computer flag set for computer
 * seats), an empty seat is absent. The record's own human/computer flags are ignored, so all
 * clients build the identical World whatever race they play.
 */
export function mpMission(base: Mission, setup: GameSetup, seats: Seat[]): Mission {
  const p: FreePlayParams = { size: 1, resources: setup.resources ?? 2, development: setup.development ?? 2, stock: setup.stock ?? 2, players: 0, peace: setup.peace ?? 0, mapType: setup.mapType ?? 0, difficulty: difficultyOf(setup.difficulty) };
  const fp = applyFreePlay(base, p, setup.seed ?? 1);
  const kind = (race: number) => seats.find(s => s.race === race)?.kind ?? 'empty';
  const humans = slotRaces(seats);
  return {
    ...fp,
    sizeBits: setup.sizeBits ?? fp.sizeBits,
    goals: [],
    humanRace: humans[0] ?? -1,
    races: fp.races.map(r => ({ ...r, present: kind(r.race) !== 'empty', computer: kind(r.race) === 'computer' })),
  };
}

/** race of each human lockstep slot (slot order) */
export function slotRaces(seats: Seat[]): number[] {
  const humans = seats.filter((s): s is Extract<Seat, { kind: 'human' }> => s.kind === 'human').sort((a, b) => a.slot - b.slot);
  return humans.map(s => s.race);
}
