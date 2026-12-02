// Terrain and start objects of a map without a map file: free play (Infinite.mdb, island free play
// InfiniteAO.mdb) and multiplayer random maps (docs/formats/world-populate.md, docs/formats/addon.md
// 9, 10). One function for starting a game and for loading a save, so both build the same terrain.
//
// The world builder re-rolls the seed until the populator succeeds (island maps almost always do).
// A save keeps the final seed in its mission record, but saves written before October 2026 kept the
// menu's start seed. Both lead to the same world: from the start seed the re-roll chain is
// deterministic and ends on the final seed, from the final seed the first try succeeds. A save is
// therefore always rebuilt through the whole chain, never from `generate(seed)` alone.
//
// Saves made before December 2026 were built with our old site-search rule (the corner of the first
// ring beyond the radius could win, world-populate.md 2.3). Where the corrected rule no longer
// accepts such a save's final seed, the chain does not stop on it; when the old rule does, the save
// is rebuilt with the old rule (`FreePlayOptions.restore`), which gives its terrain again.
//
// Enhanced Edition map types (docs/game/enhanced-edition.md R2, `Mission.mapType`): the original
// generator, then the map type's pass (map-types.ts) inside the same chain, so every try, every
// save and every multiplayer peer gets the same terrain. Start positions only on the main land
// mass; on a base install no nature off it either (nobody can reach it). With "Seefahrt: Ja" (an
// add-on record) the terrain becomes an add-on terrain (open sea, island ids) and gets fish.

import type { Mission } from '../formats/mission.ts';
import { generateTerrain, type Terrain } from './terrain.ts';
import { generateWorld, type PopulateResult } from './populate.ts';
import { generateIslandTerrain } from './island-gen.ts';
import { generateIslandWorld } from './island-populate.ts';
import { applyMapType, addonMapType, mapTypeFish, mapTypeOf, type MapTypeResult } from './map-types.ts';
import type { PopulateOptions } from './populate.ts';

export type HallSize = { sizeX: number; sizeY: number; radius: number };

export interface FreePlayOptions {
  /** the local player's race (its town hall is the populator's default footprint) */
  player: number;
  /** multiplayer: race of each human slot (every client builds the same world) */
  humans?: number[];
  /** town hall footprint and town radius of a race (rules), undefined when unknown */
  hallOf: (race: number) => HallSize | undefined;
  /** base tile lookups per class (CLASS_TILESET order) */
  pick: Uint8Array[];
  /** add-on tile lookups per add-on class (aoPickTables); needed for add-on records */
  aoPick?: Uint8Array[];
  /** behaviour-class-7 nature records of the merged rules (animalTypeCount) */
  animalTypes?: number;
  /** the record belongs to a save being restored: when the chain does not stop on its seed but
   *  the old site-search rule's chain does, the save was made with the old rule and is rebuilt
   *  with it (see the top of the file) */
  restore?: boolean;
}

/** a record whose terrain comes from the world builder (no map file, a resource setting or add-on) */
export function isGeneratedWorld(m: Mission): boolean {
  return !m.mapFile && (m.addon ? m.seed !== -2 : m.resources !== undefined);
}

/**
 * Terrain, start objects and final seed of a generated world (`isGeneratedWorld`). The mission's
 * race flags are taken as they are unless `humans` names the human races (multiplayer).
 */
export function buildGeneratedWorld(m: Mission, o: FreePlayOptions): { terrain: Terrain; result: PopulateResult; seed: number } {
  const g = build(m, o, false);
  // the island builder's success never depends on its area search, so only the base populator's
  // chain (free play, map types) can differ under the old rule; the old rule is used only when it
  // stops on the saved seed (a record holding a start seed keeps the current chain)
  if (!o.restore || g.seed === m.seed || (m.addon && !mapTypeOf(m.mapType))) return g;
  const old = build(m, o, true);
  return old.seed === m.seed ? old : g;
}

function build(m: Mission, o: FreePlayOptions, legacyCorner: boolean): { terrain: Terrain; result: PopulateResult; seed: number } {
  const races = m.races.map(r => (o.humans ? { ...r, computer: r.present && !o.humans.includes(r.race) } : r));
  const players = races.filter(r => r.present).map(r => ({ race: r.race, computer: r.computer, hall: o.humans && o.hallOf(r.race) }));
  const common = { players, network: !!o.humans, hall: o.hallOf(o.player), humanTownHall: false, legacyCorner };
  const mapType = mapTypeOf(m.mapType);
  if (mapType) {
    // the populate options follow the terrain of the current try of the re-roll chain: the
    // generator below sets them before generateWorld populates that terrain
    let pass: MapTypeResult | null = null;
    const opt: PopulateOptions = {
      ...common, resources: m.resources ?? 2,
      startOk: (x, y) => !!pass && pass.mainland[(y << m.sizeBits) | x] === 1,
    };
    const g = generateWorld(m.seed, m.sizeBits, (s, b) => {
      const t = generateTerrain(s, b, o.pick);
      pass = applyMapType(t, s, mapType, o.pick);
      if (!m.addon && pass) opt.offLimits = pass.mainland.map(v => (v ? 0 : 1));
      return t;
    }, opt);
    if (!m.addon) return { terrain: g.terrain, result: g.result, seed: g.seed };
    const terrain = addonMapType(g.terrain);
    const fish = mapTypeFish(terrain, g.seed, mapType, m.resources ?? 2, g.result.objects);
    // fish are nature: after the populator's nature, before the players' objects (as 10.2.5)
    const objects = [...g.result.objects];
    const at = objects.findIndex(x => x.cls !== 2);
    objects.splice(at < 0 ? objects.length : at, 0, ...fish);
    return { terrain, result: { ...g.result, objects }, seed: g.seed };
  }
  if (m.addon) {
    const aoPick = o.aoPick;
    if (!aoPick) throw new Error('buildGeneratedWorld: add-on tile sets missing');
    const g = generateIslandWorld(m.seed, m.sizeBits, (s, b) => generateIslandTerrain(s, b, aoPick), {
      ...common, resources: m.resources ?? 2, animalTypes: o.animalTypes,
    });
    return { terrain: g.terrain, result: g.result, seed: g.seed };
  }
  const g = generateWorld(m.seed, m.sizeBits, (s, b) => generateTerrain(s, b, o.pick), { ...common, resources: m.resources ?? 2 });
  return { terrain: g.terrain, result: g.result, seed: g.seed };
}
