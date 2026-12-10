// Game data fingerprint (docs/architecture/desktop-client.md 5.5): a short hash of what a
// multiplayer world is built from, so that players whose files would build different worlds
// find out in the lobby instead of in a desync. One fingerprint for base games and one for
// add-on games (Gold Edition).
//
// It covers the rule tables, weapons and inventions without names and texts, the mission
// records of the campaign files without titles and briefings, the campaign maps, and the
// terrain tile tables. Pictures, sounds, music, texts and the HD pack do not count. Tutorials
// are not multiplayer missions (the lobby refuses them), so their maps do not count either: the
// Gold Edition moved a few objects in the second one.
//
// Known differences between editions that the simulation does not see are left out, so the
// German, English and French GOG data and the Gold Edition give the same base fingerprint
// (desktop-client.md 2.2; formats/addon.ts goldBaseFlags): the flag bits 0x10 (adds capacity)
// and 0x80 (wears paths), which only add-on worlds read; bit 0x40 (trader) on the trader, which
// counts as one by its type anyway (naval.ts isTrader); bit 0x20 ("market-like") on the market
// places, which count as market-like by their type anyway (ai-plus/sight.ts); and the map size
// of the free-play record, which the host always sends. On any other record those two bits
// still count, so a changed file that sets them there gets another fingerprint.
// test/data-fingerprint.test.ts checks that equal fingerprints build equal worlds.

import { loadRules, type ReadFile } from './addon.ts';
import { parseMdb } from './mission.ts';
import { parseOs } from './os.ts';
import { CLASS_TILESET } from '../world/terrain.ts';
import { AO_CLASS_TILESET } from '../world/addon-terrain.ts';

/** the campaign files multiplayer can play in each mode (src/client/data.ts: FREEPLAY and
 *  CAMPAIGNS without the tutorials; FREEPLAY_AO, CAMPAIGNS_AO) */
export const BASE_CAMPAIGN_FILES = ['Infinite.mdb', 'Pimmons.mdb', 'Amazons.mdb', 'Sajikis.mdb'];
export const ADDON_CAMPAIGN_FILES = ['InfiniteAO.mdb', 'AmazonsAO.mdb', 'PimmonsAO.mdb', 'SajikisAO.mdb'];

/** record flags base worlds never read (economy.ts reads 0x10, World.wearPath 0x80 only with
 *  the add-on's rules) */
const ADDON_ONLY_FLAGS = 0x10 | 0x80;
/** bits that a type counts as by itself: the trader (naval.ts isTrader), the market place
 *  (ai-plus/sight.ts) */
const TRADER = 0x40, TRADER_TYPE = 28, MARKET_LIKE = 0x20, MARKET = 48;

/** keys holding names and texts, which differ between languages and never reach the simulation */
const TEXT_KEYS = new Set(['name', 'description', 'title', 'briefing']);

/** The fingerprint of the data `read` gives, for base games or add-on games; null when the files
 *  for that mode are missing (no add-on data). */
export function dataFingerprint(read: ReadFile, addon: boolean): string | null {
  let rules;
  try { rules = loadRules(read, addon, { objects: false }); } catch { return null; }
  const h = new Hasher();
  h.json({
    addon, tableWidth: rules.tableWidth,
    rules: [...rules.rules.values()].sort((a, b) => a.id - b.id).map(r => {
      let flags = r.flags;
      if (!addon) {
        flags &= ~ADDON_ONLY_FLAGS;
        if (r.type === TRADER_TYPE) flags &= ~TRADER;
        if (r.type === MARKET) flags &= ~MARKET_LIKE;
      }
      return { ...r, flags };
    }),
    weapons: rules.weapons,
    inventions: rules.inventions,
  });
  for (const file of addon ? ADDON_CAMPAIGN_FILES : BASE_CAMPAIGN_FILES) {
    const bytes = read(file);
    h.json(file);
    if (!bytes) { h.json(null); continue; }
    for (const m of parseMdb(bytes).sort((a, b) => a.order - b.order)) {
      const free = /^infinite/i.test(file);
      h.json({ ...m, sizeBits: free ? undefined : m.sizeBits });
      // the map: objects, orders and lists (and the stored terrain of add-on maps)
      const map = m.mapFile ? read(m.mapFile.replace(/\\/g, '/')) : null;
      h.json(m.mapFile ? map?.length ?? -1 : 0);
      if (map) h.bytes(map);
    }
  }
  for (const set of addon ? AO_CLASS_TILESET : CLASS_TILESET) {
    const os = read(`${set}.os`);
    h.json(set);
    if (os) h.bytes(parseOs(os).pick); else h.json(null);
  }
  return h.hex();
}

/** Two independent 32-bit FNV-1a lanes: 64 bits are plenty to tell files apart by accident (this
 *  is no protection against intent, desktop-client.md 5.5). */
class Hasher {
  private a = 0x811c9dc5;
  private b = 0x050c5d1f;

  bytes(data: Uint8Array): void {
    let a = this.a, b = this.b;
    for (let i = 0; i < data.length; i++) {
      a = Math.imul(a ^ data[i], 0x01000193);
      b = Math.imul(b ^ data[i], 0x01000193) ^ (b >>> 15);
    }
    this.a = a; this.b = b;
  }

  /** a value as canonical JSON: keys sorted, texts left out, maps and typed arrays as arrays */
  json(v: unknown): void { this.bytes(new TextEncoder().encode(JSON.stringify(canonical(v)) ?? 'undefined')); }

  hex(): string {
    return (this.a >>> 0).toString(16).padStart(8, '0') + (this.b >>> 0).toString(16).padStart(8, '0');
  }
}

function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical);
  if (ArrayBuffer.isView(v)) return Array.from(v as unknown as ArrayLike<number>);
  if (v instanceof Map) return [...v.entries()].sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0)).map(([k, x]) => [k, canonical(x)]);
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v).sort()) if (!TEXT_KEYS.has(k)) out[k] = canonical((v as Record<string, unknown>)[k]);
    return out;
  }
  return v;
}
