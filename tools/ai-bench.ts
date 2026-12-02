// Computer-player benchmark (docs/game/enhanced-edition.md 4): plays free-play worlds headless for
// a list of seeds, in one or both editions, and prints per nation how it grows and whether it
// stalls. A measuring tool, not a test. Needs the game data (AN_DATA = the base game's Data folder).
//
//   AN_DATA=<Data> node --experimental-strip-types --no-warnings tools/ai-bench.ts [options]
//     --seeds 1,2,3        terrain seeds (default 1,2,3)
//     --ticks 120000       ticks per run (default 120000, about 3 h 20 min at normal speed)
//     --every 20000        report interval
//     --mode idle|ai3      idle: race --race is a human who never acts (free-play start: a lone
//                          founder); ai3: all three races are computer players (default idle)
//     --race 0             the idle human's race
//     --edition classic|enhanced|both   (default both)
//     --res 2 --dev 0 --stock 0 --size 1   free-play menu settings (front-end.md 6), menu defaults
//     --quiet              only the final summary
import { readFileSync } from 'node:fs';
import { parseMdb, type Mission } from '../src/formats/mission.ts';
import { parseOs } from '../src/formats/os.ts';
import { parseIdb } from '../src/formats/idb.ts';
import { CLASS_TILESET } from '../src/world/terrain.ts';
import { World, type WorldSetup } from '../src/engine/world.ts';
import { buildGeneratedWorld } from '../src/world/free-play.ts';
import { applyFreePlay, spDefaults } from '../src/client/frontend/freeplay.ts';
import { rulesOf, DATA } from '../test/helpers/mission.ts';

const arg = (name: string, def: string): string => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && i + 1 < process.argv.length ? process.argv[i + 1] : def;
};
const flag = (name: string) => process.argv.includes(`--${name}`);
if (!DATA) { console.error('AN_DATA is not set'); process.exit(1); }

const seeds = arg('seeds', '1,2,3').split(',').map(Number);
const TICKS = Number(arg('ticks', '120000')), EVERY = Number(arg('every', '20000'));
const mode = arg('mode', 'idle'), humanRace = Number(arg('race', '0'));
const editions = arg('edition', 'both') === 'both' ? ['classic', 'enhanced'] : [arg('edition', 'classic')];
const params = { ...spDefaults(), resources: Number(arg('res', '2')), development: Number(arg('dev', '0')), stock: Number(arg('stock', '0')), size: Number(arg('size', '1')) };
const quiet = flag('quiet');

const RACE_DIRS = ['AMAZONS', 'PIMONS', 'SAJIKI'];
const NAMES = ['Amazons', 'Pimmons', 'Sajiki'];
const rules = rulesOf(DATA, false);
const pick = CLASS_TILESET.map(name => parseOs(readFileSync(`${DATA}/${name}.os`)).pick);
const idb = RACE_DIRS.map(d => parseIdb(readFileSync(`${DATA}/${d}/DV.idb`)));
const hallOf = (race: number) => { const r = rules.rules.get(((race << 16) | 40) >>> 0); return r ? { sizeX: r.sizeX, sizeY: r.sizeY, radius: r.radius || 25 } : undefined; };
const base = parseMdb(readFileSync(`${DATA}/Infinite.mdb`))[mode === 'idle' ? humanRace : 0];

const KIND_UNIT = 0, KIND_BUILDING = 1;
const SOLDIER = (t: number) => t >= 29 && t <= 36, HUNTER = 17, OUTPOST = (t: number) => t === 52 || t === 53;

function world(seed: number, edition: string): World {
  const m0 = applyFreePlay(base, params, seed);
  const m: Mission = mode === 'ai3'
    ? { ...m0, races: m0.races.map(r => ({ ...r, present: true, computer: true })) }
    : { ...m0, races: m0.races.map(r => ({ ...r, present: true, computer: r.race !== humanRace })) };
  const g = buildGeneratedWorld(m, { player: mode === 'idle' ? humanRace : 0, hallOf, pick });
  const setup = {
    races: m.races, costs: idb.map(l => l.map(i => i.cost)), prerequisites: idb.map(l => l.map(i => i.prerequisites)),
    goals: m.goals, weapons: rules.weapons, orders: [], lists: g.result.lists, edition,
  } as WorldSetup;
  return new World(g.terrain, g.result.objects, rules.rules, setup);
}

interface Sample { towns: number; bld: number; sites: number; pop: number; area: number; outposts: number; units: number; fighters: number; research: number; money: number; stalls: number }
interface Watch { lastBuild: number; woodZeroSince: number; stalled: boolean }

function sample(w: World, race: number, watch: Map<number, Watch>): Sample {
  const eco = w.economy, p = eco.players[race];
  const s: Sample = { towns: 0, bld: 0, sites: 0, pop: 0, area: 0, outposts: 0, units: 0, fighters: 0, research: 0, money: p?.money ?? 0, stalls: 0 };
  if (!p) return s;
  for (const t of eco.towns) {
    if (!t || t.race !== race || !t.alive) continue;
    s.towns++; s.pop += t.population; s.area += w.territory.area(t.id);
    if (watch.get(t.id)?.stalled) s.stalls++;
  }
  for (const e of w.entities) {
    if (!e.alive || (e.oid >>> 16) !== race) continue;
    const ty = e.oid & 0xffff;
    if (e.kind === KIND_BUILDING) { if (e.complete) { s.bld++; if (OUTPOST(ty)) s.outposts++; } else s.sites++; }
    else if (e.kind === KIND_UNIT) { s.units++; if (SOLDIER(ty) || ty === HUNTER) s.fighters++; }
  }
  for (let i = 0; i < p.costs.length; i++) if (eco.researched(p, i)) s.research++;
  return s;
}

const WOOD = 1;
/** stall flags per town (enhanced-edition.md 4): wood 0 for 5,000 ticks, or no new building for 20,000 ticks */
function track(w: World, watch: Map<number, Watch>, seen: Set<number>): void {
  for (const e of w.entities) {
    if (e.kind !== KIND_BUILDING || seen.has(e.id)) continue;
    seen.add(e.id);
    const wt = watch.get(e.town);
    if (wt) wt.lastBuild = w.tick;
  }
  for (const t of w.economy.towns) {
    if (!t || !t.alive || !w.economy.players[t.race]?.computer) continue;
    let wt = watch.get(t.id);
    if (!wt) watch.set(t.id, wt = { lastBuild: w.tick, woodZeroSince: -1, stalled: false });
    if (t.stock[WOOD] > 0) wt.woodZeroSince = -1; else if (wt.woodZeroSince < 0) wt.woodZeroSince = w.tick;
    wt.stalled = (wt.woodZeroSince >= 0 && w.tick - wt.woodZeroSince >= 5000) || w.tick - wt.lastBuild >= 20000;
  }
}

const fmt = (s: Sample) => `towns ${s.towns} bld ${String(s.bld).padStart(3)}${s.sites ? '+' + s.sites : ''} pop ${String(s.pop).padStart(3)} area ${String(s.area).padStart(5)} outp ${s.outposts} units ${String(s.units).padStart(3)} fight ${String(s.fighters).padStart(3)} res ${String(s.research).padStart(2)} money ${String(s.money).padStart(6)}${s.stalls ? ` STALLED ${s.stalls}` : ''}`;

const finals = new Map<string, Sample[]>();   // edition -> final samples of every computer nation
for (const edition of editions) {
  for (const seed of seeds) {
    const w = world(seed, edition);
    const watch = new Map<number, Watch>(), seen = new Set<number>(w.entities.filter(e => e.kind === KIND_BUILDING).map(e => e.id));
    const comp = w.economy.players.filter(p => p && p.computer).map(p => p!.race);
    if (!quiet) console.log(`\n== ${edition}, seed ${seed}, ${mode}${mode === 'idle' ? ` (human ${NAMES[humanRace]})` : ''}, profiles ${JSON.stringify(w.ai.players.map(p => p ? p.profile : null))}`);
    const t0 = Date.now();
    for (let i = 1; i <= TICKS; i++) {
      w.step();
      if (i % 50 === 0) track(w, watch, seen);
      if (!quiet && i % EVERY === 0) {
        for (const race of comp) console.log(`t${String(w.tick).padStart(6)} ${NAMES[race].padEnd(8)} ${fmt(sample(w, race, watch))}`);
        const rel = [[0, 1], [0, 2], [1, 2]].map(([a, b]) => `${a}-${b}:${w.diplomacy.relation(a, b)}`).join(' ');
        console.log(`        relations ${rel}`);
      }
    }
    const list = finals.get(edition) ?? [];
    for (const race of comp) list.push(sample(w, race, watch));
    finals.set(edition, list);
    if (!quiet) console.log(`   (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  }
}

console.log(`\nsummary after ${TICKS} ticks, mean per computer nation over ${seeds.length} seed(s), mode ${mode}:`);
for (const [edition, list] of finals) {
  const n = list.length || 1;
  const mean = (k: keyof Sample) => (list.reduce((a, s) => a + s[k], 0) / n).toFixed(1);
  const stalled = list.filter(s => s.stalls > 0).length;
  console.log(`  ${edition.padEnd(9)} towns ${mean('towns')} bld ${mean('bld')} pop ${mean('pop')} area ${mean('area')} outposts ${mean('outposts')} fighters ${mean('fighters')} research ${mean('research')}; nations with a stalled town ${stalled}/${list.length}; dead nations ${list.filter(s => s.towns === 0).length}`);
}
