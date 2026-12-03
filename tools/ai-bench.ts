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
//     --peace 0            Enhanced worlds: peace time in ticks (enhanced-edition.md R1), e.g. the
//                          whole run to measure the economy without wars; Classic ignores it
//     --difficulty 1       Enhanced worlds: the computer players' difficulty (enhanced-edition.md
//                          2.12): 0 Leicht, 1 Normal (default), 2 Schwer; Classic ignores it
// Economy columns (enhanced-edition.md 2.5..2.7): area = cells of the blocks the nation's towns
// own (counted, not the AI's inflated block count), wh = completed warehouses, iron = iron in the
// stores of the nation's towns, mines = completed mines, and the stall flags
// split by cause: W wood at 0 for 5,000 ticks, B no new building for 20,000 ticks although the town
// wanted one in the last 2,000 ticks (its build queue, or the Enhanced planner's wants, not empty),
// counted as X instead of B (and not as a stall) once the map has no stone left (stones never come
// back, units-and-jobs.md 7.5), and the trees and stones left on the map per report.
// Military lines (enhanced-edition.md 2.9): defenders (defence group 52 and outpost garrisons),
// armies launched (won / retreated), raids (raiders lost), fighters / other units lost, towns lost,
// the tick a nation lost its last town, and relation changes per run. Demolitions: houses (or other
// buildings) a computer town tore down to make room for an outpost (enhanced-edition.md 2.6 "Making
// room"), counted from the planner's `razed` tick; full towns: towns that had no site left for a
// house (the Enhanced site finder, checked every 3,000 ticks), and the checks that found none.
// First army / first raid: the tick of the nation's first army launch and first raid (Enhanced).
import { readFileSync } from 'node:fs';
import { parseMdb, type Mission } from '../src/formats/mission.ts';
import { parseOs } from '../src/formats/os.ts';
import { parseIdb } from '../src/formats/idb.ts';
import { CLASS_TILESET } from '../src/world/terrain.ts';
import { World, type WorldSetup, type Entity } from '../src/engine/world.ts';
import { buildGeneratedWorld } from '../src/world/free-play.ts';
import { applyFreePlay, spDefaults } from '../src/client/frontend/freeplay.ts';
import { rulesOf, DATA } from '../test/helpers/mission.ts';
import { findSite } from '../src/engine/ai-plus/sites.ts';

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
const SOLDIER = (t: number) => t >= 29 && t <= 36, HUNTER = 17, OUTPOST = (t: number) => t === 52 || t === 53, MINE = 50, IRON = 3;

function world(seed: number, edition: string): World {
  const m0 = applyFreePlay(base, params, seed);
  const m: Mission = mode === 'ai3'
    ? { ...m0, races: m0.races.map(r => ({ ...r, present: true, computer: true })) }
    : { ...m0, races: m0.races.map(r => ({ ...r, present: true, computer: r.race !== humanRace })) };
  const g = buildGeneratedWorld(m, { player: mode === 'idle' ? humanRace : 0, hallOf, pick });
  const setup = {
    races: m.races, costs: idb.map(l => l.map(i => i.cost)), prerequisites: idb.map(l => l.map(i => i.prerequisites)),
    goals: m.goals, weapons: rules.weapons, orders: [], lists: g.result.lists, edition, peaceEnd: Number(arg('peace', '0')),
    difficulty: Number(arg('difficulty', '1')),
  } as WorldSetup;
  return new World(g.terrain, g.result.objects, rules.rules, setup);
}

interface Sample { towns: number; bld: number; sites: number; pop: number; area: number; outposts: number; units: number; fighters: number; research: number; money: number; stalls: number; def: number; mil: Mil; wh: number; wstall: number; bstall: number; xstall: number; iron: number; mines: number }
/** military metrics per nation (enhanced-edition.md 2.9): armies and raids launched, units lost, towns lost, tick the nation died (-1 alive) */
interface Mil { armies: number; raids: number; wins: number; retreats: number; raidLost: number; fLost: number; cLost: number; townsLost: number; dead: number; enh: number; razes: number; firstArmy: number; firstRaid: number; fullTowns: number; fullChecks: number }
const newMil = (): Mil => ({ armies: 0, raids: 0, wins: 0, retreats: 0, raidLost: 0, fLost: 0, cLost: 0, townsLost: 0, dead: -1, enh: 0, razes: 0, firstArmy: -1, firstRaid: -1, fullTowns: 0, fullChecks: 0 });
/** towns that had no house site left at a check (every 3,000 ticks) */
const fullSeen = new Set<number>();
function roomCheck(w: World): void {
  for (const t of w.economy.towns) {
    if (!t || !t.alive || !w.economy.players[t.race]?.computer) continue;
    if (findSite(w.ai, t, 37, null)) continue;
    const m = mils.get(t.race);
    if (!m) continue;
    m.fullChecks++;
    if (!fullSeen.has(t.id)) { fullSeen.add(t.id); m.fullTowns++; }
  }
}
interface Watch { lastBuild: number; woodZeroSince: number; stalled: boolean; wood: boolean; build: boolean; wantSeen: number; gone: boolean; razed: number }

function sample(w: World, race: number, watch: Map<number, Watch>): Sample {
  const eco = w.economy, p = eco.players[race];
  const s: Sample = { towns: 0, bld: 0, sites: 0, pop: 0, area: 0, outposts: 0, units: 0, fighters: 0, research: 0, money: p?.money ?? 0, stalls: 0, def: 0, mil: { ...(mils.get(race) ?? newMil()) }, wh: 0, wstall: 0, bstall: 0, xstall: 0, iron: 0, mines: 0 };
  if (!p) return s;
  for (const t of eco.towns) {
    if (!t || t.race !== race || !t.alive) continue;
    s.towns++; s.pop += t.population; s.iron += t.stock[IRON];
    const wt = watch.get(t.id);
    if (wt?.stalled) s.stalls++;
    if (wt?.wood) s.wstall++;
    if (wt?.build) s.bstall++;
    if (wt?.gone) s.xstall++;
  }
  // the cells of the blocks the nation's living towns own (the AI's own count is inflated, economy.md 11.5)
  const own = new Set(eco.towns.filter(t => t && t.alive && t.race === race).map(t => t.id));
  for (const o of w.territory.owner) if (own.has(o)) s.area += 4;
  for (const e of w.entities) {
    if (!e.alive || (e.oid >>> 16) !== race) continue;
    const ty = e.oid & 0xffff;
    if (e.kind === KIND_BUILDING) { if (e.complete) { s.bld++; if (OUTPOST(ty)) s.outposts++; if (ty === 41) s.wh++; if (ty === MINE) s.mines++; } else s.sites++; }
    else if (e.kind === KIND_UNIT) {
      s.units++;
      if (SOLDIER(ty) || ty === HUNTER) s.fighters++;
      // defenders: the defence group (52) outside and garrisons inside outposts
      if ((SOLDIER(ty) || ty === HUNTER) && (e.group === 52 || (e.inside >= 0 && OUTPOST((w.get(e.inside)?.oid ?? 0) & 0xffff)))) s.def++;
    }
  }
  for (let i = 0; i < p.costs.length; i++) if (eco.researched(p, i)) s.research++;
  return s;
}

const WOOD = 1;
/** stall flags per town (enhanced-edition.md 4): wood 0 for 5,000 ticks, or no new building for 20,000 ticks */
/** trees and stones (with rubble) left on the map; recounted every 1,000 ticks */
const nature = { tick: -1, trees: 0, stones: 0 };
function natureLeft(w: World): typeof nature {
  if (nature.tick >= 0 && w.tick - nature.tick < 1000 && w.tick >= nature.tick) return nature;
  nature.tick = w.tick; nature.trees = 0; nature.stones = 0;
  for (const e of w.entities) {
    if (e.kind !== 2 || !e.alive) continue;
    const cls = w.rules.get(e.oid)?.cls ?? -1;
    if (cls === 8) nature.trees++; else if (cls === 13 || (e.oid & 0xffff) === 38) nature.stones++;
  }
  return nature;
}
function track(w: World, watch: Map<number, Watch>, seen: Set<number>): void {
  const stoneGone = natureLeft(w).stones === 0;
  for (const e of w.entities) {
    if (e.kind !== KIND_BUILDING || seen.has(e.id)) continue;
    seen.add(e.id);
    const wt = watch.get(e.town);
    if (wt) wt.lastBuild = w.tick;
  }
  for (const t of w.economy.towns) {
    if (!t || !t.alive || !w.economy.players[t.race]?.computer) continue;
    let wt = watch.get(t.id);
    const razed = (w.ai.plus.state.towns[t.id]?.plan as { razed?: number } | undefined)?.razed ?? -1;
    if (!wt) watch.set(t.id, wt = { lastBuild: w.tick, woodZeroSince: -1, stalled: false, wood: false, build: false, wantSeen: -1, gone: false, razed });
    // a building torn down to make room (the planner's `razed` tick moved)
    if (razed !== wt.razed) { if (razed > wt.razed) { const m = mils.get(t.race); if (m) m.razes++; } wt.razed = razed; }
    if ((w.ai.towns[t.id]?.build.length ?? 0) > 0 || ((w.ai.plus.state.towns[t.id]?.plan as { wants?: number } | undefined)?.wants ?? 0) > 0) wt.wantSeen = w.tick;
    if (t.stock[WOOD] > 0) wt.woodZeroSince = -1; else if (wt.woodZeroSince < 0) wt.woodZeroSince = w.tick;
    wt.wood = wt.woodZeroSince >= 0 && w.tick - wt.woodZeroSince >= 5000;
    const idle = w.tick - wt.lastBuild >= 20000 && wt.wantSeen >= 0 && w.tick - wt.wantSeen <= 2000;
    wt.build = idle && !stoneGone;
    wt.gone = idle && stoneGone;
    wt.stalled = wt.wood || wt.build;
  }
}

/** military tracking (every 50 ticks): unit deaths by nation, towns lost, armies and raids launched, relation changes */
const mils = new Map<number, Mil>();
/**
 * relation changes: all (polled every 50 ticks), per 30,000-tick window; every change as it happens
 * (`World.onRelation`) by cause: accepted offers, embassy contact or closure, impacts on a ceasefire or
 * peace partner (war again); the shortest time between two changes of one pair
 */
interface MilWatch { units: Map<number, [number, boolean]>; towns: Set<number>; armyIds: Set<number>; rel: number[]; relChanges: number; windows: number[]; offers: number; hits: number; contact: number; last: number[]; gap: number }
function newMilWatch(w: World): MilWatch {
  mils.clear();
  for (const p of w.economy.players) if (p) mils.set(p.race, newMil());
  const mw: MilWatch = { units: new Map(), towns: new Set(), armyIds: new Set(), rel: [w.diplomacy.relation(0, 1), w.diplomacy.relation(0, 2), w.diplomacy.relation(1, 2)], relChanges: 0, windows: [], offers: 0, hits: 0, contact: 0, last: [-1, -1, -1], gap: Infinity };
  // count what changes the relations (a measuring tool: the world's own methods wrapped)
  const dip = w.diplomacy;
  let cause = '';
  const decide = dip.decide.bind(dip), act = dip.embassyActivated.bind(dip), deact = dip.embassyDeactivated.bind(dip);
  dip.decide = (a: number, b: number, st: number) => { cause = 'offer'; try { return decide(a, b, st); } finally { cause = ''; } };
  dip.embassyActivated = (b: Entity) => { cause = 'contact'; try { act(b); } finally { cause = ''; } };
  dip.embassyDeactivated = (b: Entity) => { cause = 'contact'; try { deact(b); } finally { cause = ''; } };
  const prev = w.onRelation;
  w.onRelation = (a: number, b: number, state: number) => {
    prev?.(a, b, state);
    if (cause === 'offer') mw.offers++; else if (cause === 'contact') mw.contact++; else mw.hits++;
    const k = a + b - 1;   // pairs 0-1, 0-2, 1-2
    if (mw.last[k] >= 0) mw.gap = Math.min(mw.gap, w.tick - mw.last[k]);
    mw.last[k] = w.tick;
  };
  return mw;
}
function trackMil(w: World, mw: MilWatch): void {
  const seen = new Set<number>();
  for (const e of w.entities) {
    if (e.kind !== KIND_UNIT || !e.alive || e.owner < 0 || e.owner > 2) continue;
    const ty = e.oid & 0xffff;
    seen.add(e.id);
    // units are retyped in place (training), so the kind seen last counts
    mw.units.set(e.id, [e.owner, SOLDIER(ty) || ty === HUNTER]);
  }
  for (const [id, [race, fighter]] of mw.units) {
    if (seen.has(id)) continue;
    mw.units.delete(id);
    const m = mils.get(race);
    if (m) { if (fighter) m.fLost++; else m.cLost++; }
  }
  for (const t of w.economy.towns) {
    if (!t) continue;
    if (t.alive) mw.towns.add(t.id);
    else if (mw.towns.delete(t.id)) { const m = mils.get(t.race); if (m) m.townsLost++; }
  }
  for (const p of w.economy.players) {
    if (!p) continue;
    const m = mils.get(p.race)!;
    if (m.dead < 0 && w.tick > 1000 && !p.towns.some(id => w.economy.towns[id]?.alive)) m.dead = w.tick;
    // armies and raids: the Enhanced military's counters (ai-plus/military.ts `st`), else the Classic army job ids
    const ms = w.ai.plus.state.nations[p.race]?.mil as { st?: number[]; job?: number } | undefined;
    const st = ms?.job ? ms.st : undefined;
    if (st) {
      m.enh = 1; m.armies = st[0] ?? 0; m.raids = st[1] ?? 0; m.wins = st[2] ?? 0; m.retreats = st[3] ?? 0; m.raidLost = st[4] ?? 0;
      if (m.firstArmy < 0 && m.armies > 0) m.firstArmy = w.tick;
      if (m.firstRaid < 0 && m.raids > 0) m.firstRaid = w.tick;
    }
    else { const a = w.ai.players[p.race]?.army ?? 0; if (a && !mw.armyIds.has(a)) { mw.armyIds.add(a); m.armies++; } }
  }
  const rel = [w.diplomacy.relation(0, 1), w.diplomacy.relation(0, 2), w.diplomacy.relation(1, 2)];
  for (let k = 0; k < 3; k++) if (rel[k] !== mw.rel[k]) {
    mw.relChanges++; mw.rel[k] = rel[k];
    const win = Math.trunc((w.tick - 1) / 30000);
    while (mw.windows.length <= win) mw.windows.push(0);
    mw.windows[win]++;
  }
}

const fmtMil = (s: Sample) => `def ${String(s.def).padStart(3)} armies ${s.mil.armies} ${s.mil.enh ? `(won ${s.mil.wins}, back ${s.mil.retreats}) raids ${s.mil.raids} (lost ${s.mil.raidLost})` : '(Classic: won/back n/a)'} lost ${s.mil.fLost}f/${s.mil.cLost}c towns lost ${s.mil.townsLost}${s.mil.dead >= 0 ? ` DEAD@${s.mil.dead}` : ''}${s.mil.razes ? ` razed ${s.mil.razes}` : ''}${s.mil.fullTowns ? ` full towns ${s.mil.fullTowns} (${s.mil.fullChecks} checks)` : ''}${s.mil.firstArmy >= 0 ? ` first army ${s.mil.firstArmy}` : ''}${s.mil.firstRaid >= 0 ? ` first raid ${s.mil.firstRaid}` : ''}`;

const fmt = (s: Sample) => `towns ${s.towns} bld ${String(s.bld).padStart(3)}${s.sites ? '+' + s.sites : ''} pop ${String(s.pop).padStart(3)} area ${String(s.area).padStart(5)} outp ${s.outposts} units ${String(s.units).padStart(3)} fight ${String(s.fighters).padStart(3)} res ${String(s.research).padStart(2)} money ${String(s.money).padStart(6)} wh ${s.wh} iron ${s.iron} mines ${s.mines}${s.stalls ? ` STALLED ${s.stalls} (W${s.wstall} B${s.bstall})` : ''}${s.xstall ? ` X${s.xstall}` : ''}`;

const finals = new Map<string, Sample[]>();   // edition -> final samples of every computer nation
const relChanges = new Map<string, number>();  // edition -> relation changes summed over the runs
const dipWatch = new Map<string, { offers: number; hits: number; contact: number; gap: number; windows: number[] }>();
for (const edition of editions) {
  for (const seed of seeds) {
    const w = world(seed, edition);
    const watch = new Map<number, Watch>(), seen = new Set<number>(w.entities.filter(e => e.kind === KIND_BUILDING).map(e => e.id));
    const comp = w.economy.players.filter(p => p && p.computer).map(p => p!.race);
    const mw = newMilWatch(w);
    fullSeen.clear();
    if (!quiet) console.log(`\n== ${edition}, seed ${seed}, ${mode}${mode === 'idle' ? ` (human ${NAMES[humanRace]})` : ''}, profiles ${JSON.stringify(w.ai.players.map(p => p ? p.profile : null))}`);
    const t0 = Date.now();
    for (let i = 1; i <= TICKS; i++) {
      w.step();
      if (i % 50 === 0) { track(w, watch, seen); trackMil(w, mw); }
      if (i % 3000 === 0) roomCheck(w);
      if (!quiet && i % EVERY === 0) {
        for (const race of comp) { const sm = sample(w, race, watch); console.log(`t${String(w.tick).padStart(6)} ${NAMES[race].padEnd(8)} ${fmt(sm)}\n        ${''.padEnd(8)} ${fmtMil(sm)}`); }
        const rel = [[0, 1], [0, 2], [1, 2]].map(([a, b]) => `${a}-${b}:${w.diplomacy.relation(a, b)}`).join(' ');
        const nl = natureLeft(w);
        console.log(`        relations ${rel} (changes so far ${mw.relChanges}: offers ${mw.offers}, contact/closure ${mw.contact}, impacts ${mw.hits}, shortest gap ${mw.gap}); trees ${nl.trees} stones ${nl.stones} left`);
      }
    }
    const list = finals.get(edition) ?? [];
    for (const race of comp) list.push(sample(w, race, watch));
    finals.set(edition, list);
    relChanges.set(edition, (relChanges.get(edition) ?? 0) + mw.relChanges);
    const dw = dipWatch.get(edition) ?? { offers: 0, hits: 0, contact: 0, gap: Infinity, windows: [] as number[] };
    dw.offers += mw.offers; dw.hits += mw.hits; dw.contact += mw.contact; dw.gap = Math.min(dw.gap, mw.gap);
    mw.windows.forEach((c, k) => { while (dw.windows.length <= k) dw.windows.push(0); dw.windows[k] += c; });
    dipWatch.set(edition, dw);
    if (!quiet) console.log(`        relation changes per 30,000 ticks ${mw.windows.join(' / ')}`);
    if (!quiet) console.log(`   (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  }
}

/** the median of the values >= 0 ('-' for none) */
function med(l: number[]): string {
  const v = l.filter(x => x >= 0).sort((a, b) => a - b);
  return v.length ? String(v[Math.floor((v.length - 1) / 2)]) : '-';
}
console.log(`\nsummary after ${TICKS} ticks, mean per computer nation over ${seeds.length} seed(s), mode ${mode}${arg('difficulty', '1') !== '1' ? `, difficulty ${arg('difficulty', '1')}` : ''}:`);
for (const [edition, list] of finals) {
  const n = list.length || 1;
  const mean = (k: Exclude<keyof Sample, 'mil'>) => (list.reduce((a, s) => a + s[k], 0) / n).toFixed(1);
  const stalled = list.filter(s => s.stalls > 0).length;
  console.log(`  ${edition.padEnd(9)} towns ${mean('towns')} bld ${mean('bld')} pop ${mean('pop')} area ${mean('area')} outposts ${mean('outposts')} wh ${mean('wh')} iron ${mean('iron')} mines ${mean('mines')} fighters ${mean('fighters')} research ${mean('research')} money ${mean('money')}; nations with a stalled town ${stalled}/${list.length} (wood ${list.filter(s => s.wstall > 0).length}, no building ${list.filter(s => s.bstall > 0).length}; idle with the stone gone ${list.filter(s => s.xstall > 0).length}); dead nations ${list.filter(s => s.towns === 0).length}`);
  const mm = (k: keyof Mil) => (list.reduce((a, s) => a + (s.mil[k] as number), 0) / n).toFixed(1);
  const deaths = list.map(s => s.mil.dead).filter(d => d >= 0).sort((a, b) => a - b);
  const enh = list.some(s => s.mil.enh);
  console.log(`  ${''.padEnd(9)} military: defenders ${mean('def')} armies ${mm('armies')} ${enh ? `(won ${mm('wins')}, retreated ${mm('retreats')}) raids ${mm('raids')} (raiders lost ${mm('raidLost')})` : '(won, retreated, raids: n/a in Classic)'} fighters lost ${mm('fLost')} others lost ${mm('cLost')} towns lost ${mm('townsLost')} demolitions for room ${mm('razes')} (total ${list.reduce((a, s) => a + s.mil.razes, 0)}), towns without a house site ${list.reduce((a, s) => a + s.mil.fullTowns, 0)} (checks ${list.reduce((a, s) => a + s.mil.fullChecks, 0)}); first army at ${med(list.map(s => s.mil.firstArmy))}, first raid at ${med(list.map(s => s.mil.firstRaid))} (median; never ${list.filter(s => s.mil.firstArmy < 0).length} / ${list.filter(s => s.mil.firstRaid < 0).length}); nations without defenders ${list.filter(s => s.towns > 0 && s.def === 0).length}; deaths at ${deaths.length ? deaths.join(', ') : '-'}; relation changes per run ${((relChanges.get(edition) ?? 0) / seeds.length).toFixed(1)}`);
  const dw = dipWatch.get(edition);
  if (dw) console.log(`  ${''.padEnd(9)} diplomacy per run: accepted offers ${(dw.offers / seeds.length).toFixed(1)}, contact or closure ${(dw.contact / seeds.length).toFixed(1)}, war again by impacts ${(dw.hits / seeds.length).toFixed(1)}, shortest gap between two changes of a pair ${dw.gap}, relation changes per 30,000-tick window ${dw.windows.map(c => (c / seeds.length).toFixed(1)).join(' / ')}`);
}
