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
//     --maptype 0          Enhanced worlds: the map type of R2 (0 Klassisch, 1 Seen, 2 Binnenmeer,
//                          3 Küsten; free-play menu "Kartentyp"); without --seafaring the base rules
//                          and no ships
//     --seafaring          with --maptype: the map type with ships ("Seefahrt: Ja": the add-on record
//                          InfiniteAO.mdb with the merged add-on rules; needs AN_GOLD)
//     --addon              the Gold Edition's island free play ("Addon: Ja": InfiniteAO.mdb, the
//                          island generator, the merged add-on rules; needs AN_GOLD; no map type)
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
//
// Human rules (enhanced-edition.md 2.13, the measuring switches; Enhanced worlds only, Classic
// ignores them):
//     --rules happiness,food,imports,hauling   give the computer towns these human rules (also
//                          `all`, `none`; default none): happiness = the human happiness formula and
//                          criminal divisor 9 / 18 (births, criminals and decay follow happiness);
//                          food = no +2 food gift; imports = computer buyers pay for imports from
//                          other races; hauling = every free porter hauls (not only the porter gang)
//                          and idle porters go on leisure visits (the Enhanced computer player then
//                          keeps no porter gang, 2.13 "Step 2, round 2"). With happiness on, the
//                          Enhanced computer player also looks after food, need buildings, its own
//                          luxury, crop pickers and police (2.13 "Step 2", rounds 1 and 2,
//                          ai-plus/needs.ts) and repairs (round 3). The foreign-luxury variants of
//                          round 3, for every town: foreignluxone = the open foreign luxuries count
//                          as one need in needs% (since December 2026 the Enhanced rule R7, so this
//                          bit changes nothing), foreignluxnone = not at all (not part of `all`)
//     --json               also print one machine-readable line per nation and report (prefix
//                          `JSON `), one per computer town at the end of a run and one per run
// Needs columns (read-only, also with every switch off): h = the towns' happiness as the world
// keeps it (100 for computer towns without the happiness switch), hf = what the human formula of
// economy.md 5.5 gives on the same towns (`happinessFormula`, with the town's own motivation
// spending, i.e. none for a computer town): mean, towns below 80 and below 50; open needs per kind
// (towns with that need open: tavern 58, news 51, police 54, temple 59, culture 57, the luxuries
// 6..8, own one marked *); food% (economy.md 5.5) mean and towns below one round's food; birth
// attempts (completions and house-job runs of non-full houses, economy.md 3.2), failed by
// happiness, births, criminals born, criminals alive; decay (5.8): hit points lost and building
// hits; need buildings completed / staffed (active) per kind; merchant imports from other races
// (goods, of them luxuries, gold paid and gold not paid by the buyer); the motivation that would
// lift every town to 80 (sum of max(0, 80 - hf) x income / 100 per round) against the income;
// porters in the porter gang (group 50) and outside it; luxury works and farms completed / active,
// houses, stone in the stores, stones left on the map and porters of group 51 (bush porters, crop
// pickers) (JSON only); repairs (round 3, JSON only, read-only): hit points builders gave back to
// completed buildings (the rise between two 50-tick samples plus the decay in between), builder
// samples on a repair (a builder job on a completed building), the mean condition of the towns
// (economy.md 5.8: hit points in percent of the maximum, a site 100), completed buildings below half
// their hit points, and the mean condition of the towers, outposts and town halls; the ticks the
// luxury works' and the barracks' inventions were complete (JSON only). By town size (under 45, 45..74, 75 and
// more people; the foreign luxuries open from 45 and 75): the 50-tick town samples from tick
// 20,000 on, their mean h and hf, the shares below 80 / 50 and below one round's food, and the
// share with each need open (summary line; `bands` in the JSON needs counters).
// Money (2.13 "Step 2, round 5", read-only, also with every switch off): per nation since the start, the settlements'
// income, upkeep, research charged and motivation set and paid (economy.md 4.1..4.6), the training orders of the military
// (fighters, priests, saboteurs) and the others with their gold (4.7), orders refused for want of gold and soldier types
// left out of the wants for it, the 50-tick samples with the money at 0 (every building decays, 4.8) and below 100
// (`g` in the JSON needs counters); the upkeep of the active buildings now by kind (need buildings, farms, luxury works,
// outposts and watchtowers, houses, the rest), the towns' happiness without the motivation bonus (hb), the sliders; per
// size band also hb, the slider and the samples the bonus lifts to 80. "Motivation to 80" is reckoned from hb. The
// full-town check keeps the world's random state (round 5), so the benchmark's worlds are the plain games.
// Vision (2.13 "Step 2, round 4"; `--rules ...,vision` gives the computer players the knowledge):
// read-only columns from an observer with the same rules (ai-plus/sight.ts) for every nation, also
// without the switch: the explored share of the map, first contact with each nation (tick), the known
// living foreign towns of all living foreign towns, the tick a computer nation first knew a living
// foreign town on the landmass of one of its own living towns (a reachable one; never: -1), its scouts
// exploring (explore job) and alive; per run the first contact per pair of nations (the earlier of
// the two; with the idle human the computer nation's). For maps with water (--maptype, --addon,
// --seafaring): the tick a nation first knew a living foreign town reachable by 2.9's rule ("reach2":
// on the landmass of one of its towns, in add-on worlds on the island of one of them or anywhere while
// the nation has a transport ship), the known living foreign towns on no landmass / island of its own
// towns at the end ("across"), the first tick one of those had a look at its town hall in the knowledge
// ("look across", the record's look; with the switch the nation's own knowledge acts on it), the
// ticks the rally faced a town across the water and of them those with a look at it in the last 6,000
// ticks (the launch's freshness), the nation's ships and transports, and the armies launched at a town
// on no landmass / island of the rally's home town (count, first tick, and those that set a member down
// on the target's landmass / island).
// Round 6 (2.13 "Step 2, round 6", read-only, also without the switch; `r6` in the JSON lines): how the
// nation's armies ended (town taken, retreat, the march limit, the attack limit, other), all and those
// across the water; the observer's fresh looks across the water (a look at the town hall of a known town
// on no island of the nation's towns whose previous look was more than 6,000 ticks before or never),
// all, those with a ship of the nation that had the town hall in its sight disc at that update and those
// with a scout of the nation doing so; the scouts of the nation that stood on an island without a living
// town of the nation (carried over); the 50-tick samples with a fresh look at any known town across the
// water (in ticks); the ship trips toward such a look (a ship of the nation whose path ends within its sight of the town hall of a known town
// across the water, counted once per ship and town); the nation's warships and transports lost; the
// ceiling of a look by ship: samples with a known hostile town across the water whose town hall lies
// within a transport's sight (12) of a cell a ship may use, and the rally facing such a town (with a
// fresh look); its fighters outside on an island without a living town of the nation at each report.
import { readFileSync } from 'node:fs';
import { parseMdb, type Mission } from '../src/formats/mission.ts';
import { parseOs } from '../src/formats/os.ts';
import { parseIdb } from '../src/formats/idb.ts';
import { CLASS_TILESET } from '../src/world/terrain.ts';
import { World, humanRulesOf, SUB, type WorldSetup, type Entity } from '../src/engine/world.ts';
import { happinessFormula, HUMAN_RULE_NAMES, HUMAN_RULES_ALL, type Town } from '../src/engine/economy.ts';
import { buildGeneratedWorld } from '../src/world/free-play.ts';
import { applyFreePlay, spDefaults } from '../src/client/frontend/freeplay.ts';
import { rulesOf, dataReader, DATA, GOLD } from '../test/helpers/mission.ts';
import { findSite } from '../src/engine/ai-plus/sites.ts';
import { Sight, SIGHT_EVERY, DEF_FRESH } from '../src/engine/ai-plus/sight.ts';
import { aoPickTables } from '../src/world/addon-terrain.ts';
import { animalTypeCount } from '../src/formats/addon.ts';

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
const mapType = Number(arg('maptype', '0'));
const params = { ...spDefaults(), resources: Number(arg('res', '2')), development: Number(arg('dev', '0')), stock: Number(arg('stock', '0')), size: Number(arg('size', '1')), mapType };
// the Gold Edition's add-on worlds: island free play, or a map type with ships (enhanced-edition.md R2)
const goldWorld = flag('addon') || (flag('seafaring') && mapType > 0);
if (goldWorld && !GOLD) { console.error('--addon / --seafaring need AN_GOLD (the Gold Edition\'s data folder)'); process.exit(1); }
if (flag('addon') && mapType) { console.error('--addon is the island free play, which has no map type (use --maptype with --seafaring)'); process.exit(1); }
const goldRead = goldWorld ? dataReader(GOLD) : null;
/** a map with water between the nations' lands possible: the water columns are printed */
const water = mapType > 0 || goldWorld;
const quiet = flag('quiet');
const json = flag('json');
const ruleArg = arg('rules', 'none');
// `all`: the four human rules of 2.13 (not the foreign-luxury variants of round 3)
const humanRules = humanRulesOf(ruleArg === 'all' ? HUMAN_RULE_NAMES.filter((_, i) => HUMAN_RULES_ALL & (1 << i)) : ruleArg === 'none' ? [] : ruleArg.split(','));
if (ruleArg !== 'none' && ruleArg !== 'all' && ruleArg.split(',').some(n => !(HUMAN_RULE_NAMES as readonly string[]).includes(n))) { console.error(`--rules: unknown name in ${ruleArg} (${HUMAN_RULE_NAMES.join(', ')})`); process.exit(1); }
const ruleText = HUMAN_RULE_NAMES.filter((_, i) => humanRules & (1 << i)).join(',') || 'none';

const RACE_DIRS = ['AMAZONS', 'PIMONS', 'SAJIKI'];
const NAMES = ['Amazons', 'Pimmons', 'Sajiki'];
const rules = goldRead ? rulesOf(GOLD, true) : rulesOf(DATA, false);
const pickOf = (name: string) => parseOs(goldRead ? goldRead(`${name}.os`)! : readFileSync(`${DATA}/${name}.os`)).pick;
const pick = CLASS_TILESET.map(pickOf);
// research costs and prerequisites: the races' DV.idb (base), the merged trees (add-on)
const costs = goldRead ? rules.inventions.map(l => l.map(i => i.cost)) : RACE_DIRS.map(d => parseIdb(readFileSync(`${DATA}/${d}/DV.idb`)).map(i => i.cost));
const prereqs = goldRead ? rules.inventions.map(l => l.map(i => i.prerequisites)) : RACE_DIRS.map(d => parseIdb(readFileSync(`${DATA}/${d}/DV.idb`)).map(i => i.prerequisites));
const hallOf = (race: number) => { const r = rules.rules.get(((race << 16) | 40) >>> 0); return r ? { sizeX: r.sizeX, sizeY: r.sizeY, radius: r.radius || 25 } : undefined; };
const base = parseMdb(goldRead ? goldRead('InfiniteAO.mdb')! : readFileSync(`${DATA}/Infinite.mdb`))[mode === 'idle' ? humanRace : 0];
const goldOpts = goldRead ? { aoPick: aoPickTables(pickOf), animalTypes: animalTypeCount(rules.rules) } : {};

const KIND_UNIT = 0, KIND_BUILDING = 1;
const SOLDIER = (t: number) => t >= 29 && t <= 36, HUNTER = 17, OUTPOST = (t: number) => t === 52 || t === 53, MINE = 50, IRON = 3;

function world(seed: number, edition: string): World {
  const m0 = applyFreePlay(base, params, seed);
  const m: Mission = mode === 'ai3'
    ? { ...m0, races: m0.races.map(r => ({ ...r, present: true, computer: true })) }
    : { ...m0, races: m0.races.map(r => ({ ...r, present: true, computer: r.race !== humanRace })) };
  const g = buildGeneratedWorld(m, { player: mode === 'idle' ? humanRace : 0, hallOf, pick, ...goldOpts });
  const setup = {
    races: m.races, costs, prerequisites: prereqs,
    goals: m.goals, weapons: rules.weapons, orders: [], lists: g.result.lists, edition, peaceEnd: Number(arg('peace', '0')),
    difficulty: Number(arg('difficulty', '1')), humanRules,
  } as WorldSetup;
  return new World(g.terrain, g.result.objects, rules.rules, setup);
}

interface Sample { towns: number; bld: number; sites: number; pop: number; area: number; outposts: number; units: number; fighters: number; research: number; money: number; stalls: number; def: number; mil: Mil; wh: number; wstall: number; bstall: number; xstall: number; iron: number; mines: number }
/** military metrics per nation (enhanced-edition.md 2.9): armies and raids launched, units lost, towns lost, tick the nation died (-1 alive) */
interface Mil { armies: number; raids: number; wins: number; retreats: number; raidLost: number; fLost: number; cLost: number; townsLost: number; dead: number; enh: number; razes: number; firstArmy: number; firstRaid: number; fullTowns: number; fullChecks: number; armiesX: number; firstArmyX: number; armiesX2: number; xArmy: number;
  /** round 6: army ends by cause (ARMY_ENDS), all and across the water; warships and transports lost */
  ends: number[]; endsX: number[]; shipsLost: number[] }
const newMil = (): Mil => ({ armies: 0, raids: 0, wins: 0, retreats: 0, raidLost: 0, fLost: 0, cLost: 0, townsLost: 0, dead: -1, enh: 0, razes: 0, firstArmy: -1, firstRaid: -1, fullTowns: 0, fullChecks: 0, armiesX: 0, firstArmyX: -1, armiesX2: 0, xArmy: -1, ends: [0, 0, 0, 0, 0], endsX: [0, 0, 0, 0, 0], shipsLost: [0, 0] });
/** round 6: the causes of an army's end: town taken, retreat, the march limit, the attack limit (9,000 ticks each, ai-plus/military.ts), other */
const ARMY_ENDS = ['taken', 'retreat', 'march limit', 'attack limit', 'other'];
const MARCH_MAX = 9000, ATTACK_MAX = 9000;
/** round 6: per nation the army as the last 50-tick sample saw it (counters, phase, its start ticks, target, across the water) */
const lastArmy = new Map<number, { st: number[]; ph: number; t0: number; leg: number; across: boolean }>();
/** the two cells lie on one landmass (add-on worlds: one island), the reach of an army that walks (2.9) */
const sameArea = (w: World, ax: number, ay: number, bx: number, by: number) => (w.addon ? w.islandAt(ax, ay) === w.islandAt(bx, by) : w.sameLand(ax, ay, bx, by));
/** towns that had no house site left at a check (every 3,000 ticks) */
const fullSeen = new Set<number>();
/**
 * The site finder's question for a house, asked without leaving a trace: `findSite` draws its padding
 * from the world's generator (enhanced-edition.md 2.6), so its state is kept around the call and the
 * benchmark's worlds stay the plain games (enhanced-edition.md 4, 2.13 "Step 2, round 5").
 */
function houseSite(w: World, t: Town): boolean {
  const state = w.rand.state;
  try { return !!findSite(w.ai, t, 37, null); } finally { w.rand.state = state; }
}
function roomCheck(w: World): void {
  for (const t of w.economy.towns) {
    if (!t || !t.alive || !w.economy.players[t.race]?.computer) continue;
    if (houseSite(w, t)) continue;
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
interface MilWatch { units: Map<number, [number, boolean]>; towns: Set<number>; armyIds: Set<number>; rel: number[]; relChanges: number; windows: number[]; offers: number; hits: number; contact: number; last: number[]; gap: number;
  /** round 6: ships of the computer nations seen at the last sample: id -> [owner, 0 warship / 1 transport] */
  ships: Map<number, [number, number]> }
function newMilWatch(w: World): MilWatch {
  mils.clear();
  lastArmy.clear();
  for (const p of w.economy.players) if (p) mils.set(p.race, newMil());
  const mw: MilWatch = { units: new Map(), towns: new Set(), armyIds: new Set(), rel: [w.diplomacy.relation(0, 1), w.diplomacy.relation(0, 2), w.diplomacy.relation(1, 2)], relChanges: 0, windows: [], offers: 0, hits: 0, contact: 0, last: [-1, -1, -1], gap: Infinity, ships: new Map() };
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
  // round 6: warships (light, heavy: 65, 66) and transports (67) of the nations lost since the last sample
  for (const e of w.entities) {
    const ty = e.oid & 0xffff;
    if (e.kind === KIND_UNIT && e.alive && e.owner >= 0 && e.owner <= 2 && ty >= 65 && ty <= TRANSPORT) mw.ships.set(e.id, [e.owner, ty === TRANSPORT ? 1 : 0]);
  }
  for (const [id, [race, k]] of mw.ships) {
    if (seen.has(id)) continue;
    mw.ships.delete(id);
    const m = mils.get(race);
    if (m) m.shipsLost[k]++;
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
    const ms = w.ai.plus.state.nations[p.race]?.mil as { st?: number[]; job?: number; ph?: number; tgt?: number; home?: number; mem?: number[]; t0?: number; leg?: number } | undefined;
    const st = ms?.job ? ms.st : undefined;
    // round 6: an army ended (or another started) since the last sample: its cause, from the counters and the
    // time limits as the last sample saw the army (at most 50 ticks before the end)
    const la = lastArmy.get(p.race);
    if (la && ms?.st && (ms.st[0] !== la.st[0] || !ms.ph)) {
      const k = ms.st[2] > la.st[2] ? 0 : ms.st[3] > la.st[3] ? 1 : la.ph === 1 && w.tick - la.t0 > MARCH_MAX ? 2 : la.ph === 2 && w.tick - la.leg > ATTACK_MAX ? 3 : 4;
      m.ends[k]++;
      if (la.across) m.endsX[k]++;
      lastArmy.delete(p.race);
    }
    if (ms?.st && ms.ph) {
      const tt = w.economy.towns[ms.tgt ?? -1], home = w.economy.towns[ms.home ?? -1];
      const prev = lastArmy.get(p.race);
      lastArmy.set(p.race, { st: [...ms.st], ph: ms.ph, t0: ms.t0 ?? 0, leg: ms.leg ?? 0, across: prev ? prev.across : !!tt && !!home && !sameArea(w, home.x, home.y, tt.x, tt.y) });
    }
    if (st) {
      // a launch since the last sample at a town on no landmass / island of the rally's home town (an army that sails)
      if ((st[0] ?? 0) > m.armies && ms?.ph) {
        const tt = w.economy.towns[ms.tgt ?? -1], home = w.economy.towns[ms.home ?? -1];
        if (tt && home && !sameArea(w, home.x, home.y, tt.x, tt.y)) { m.armiesX += (st[0] ?? 0) - m.armies; if (m.firstArmyX < 0) m.firstArmyX = w.tick; m.xArmy = st[0] ?? 0; }
      }
      // that army crossed: one of its members stands on the target's landmass / island (outside a ship)
      if (m.xArmy >= 0 && m.xArmy === (st[0] ?? 0) && ms?.ph) {
        const tt = w.economy.towns[ms.tgt ?? -1];
        const over = !!tt && (ms.mem ?? []).some(id => { const e = w.get(id); return !!e && e.alive && e.inside < 0 && sameArea(w, Math.floor(e.x / SUB), Math.floor(e.y / SUB), tt.x, tt.y); });
        if (over) { m.armiesX2++; m.xArmy = -1; }
      }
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


// ---------------------------------------------------------------- needs and happiness (human rules, enhanced-edition.md 2.13)

/** need building types (economy.md 5.3; the same ids for every race): tavern-like, news, police, temple, culture */
const NEED_TYPES = [58, 51, 54, 59, 57];
const NEED_NAMES = ['tav', 'news', 'pol', 'tem', 'cul'];
const CRIMINAL = 12, PORTER = 9, FOOD = 4, LUX_WORKS = 44, FARM = 45, BUILDER = 11, BARRACKS = 39;
/** towers, outposts, town halls (the defence of the repair columns) */
const DEFENCE = (t: number) => t === 60 || t === 52 || t === 53 || t === 40;
/** bit of a town's open set: the need building kinds 0..4, then the luxuries 6..8 as bits 5..7 */
const openMask = (t: Town) => t.open.reduce((m, o) => m | (o >= 1000 ? 1 << (5 + o - 1006) : NEED_TYPES.indexOf(o) >= 0 ? 1 << NEED_TYPES.indexOf(o) : 0), 0);
/** town size bands of the needs columns: under 45, 45..74, 75 and more people (the foreign luxuries open from 45 and 75) */
const BANDS = [45, 75];
/** the size-band samples start at this tick (the early game is left out, as in section 4) */
const BAND_FROM = 20000;
/**
 * one size band: 50-tick town samples, sums of h and hf, samples with h below 80 / 50, with food below one round, then per
 * open-set bit (openMask) the samples with it open; then (round 5) the sum of hb (the human formula without the motivation
 * bonus), samples with hb below 80, samples with the motivation slider above 0, the sum of the slider, and samples lifted to
 * 80 or more by the bonus (hb below 80, h at 80 or more)
 */
const BAND_FIELDS = 6 + 8 + 5;
/** per nation: counters since the run started (wrapped world methods, a measuring tool) and 50-tick samples */
interface NeedCount {
  tries: number; fails: number; births: number; crimBorn: number; decayHp: number; decayHits: number;
  imports: number; luxImports: number; paid: number; unpaid: number;
  samples: number; foodShort: number; h80: number; h50: number; hf80: number; hf50: number;
  /** per size band (BANDS) from tick BAND_FROM on: BAND_FIELDS numbers */
  bands: number[][];
  /**
   * money (round 5, economy.md 4): at the settlements income, upkeep, research charged (4 x accumulator), motivation set
   * (the stored slider amount M) and paid; training orders placed by the military (fighters, priests, saboteurs) and the
   * others, count and gold; training orders refused for want of gold (`trainState` 6 outside `Ai.trainable`) and soldier
   * types left out of the wants for it (`Ai.trainable` false with the price above the money); 50-tick samples with the
   * money at 0 and below 100
   */
  g: { inc: number; upk: number; res: number; motSet: number; motPaid: number; trMil: number; nMil: number; trCiv: number; nCiv: number; noGold: number; wantNoGold: number; zero: number; low: number };
}
const newNeedCount = (): NeedCount => ({ tries: 0, fails: 0, births: 0, crimBorn: 0, decayHp: 0, decayHits: 0, imports: 0, luxImports: 0, paid: 0, unpaid: 0, samples: 0, foodShort: 0, h80: 0, h50: 0, hf80: 0, hf50: 0, bands: [0, 1, 2].map(() => new Array<number>(BAND_FIELDS).fill(0)),
  g: { inc: 0, upk: 0, res: 0, motSet: 0, motPaid: 0, trMil: 0, nMil: 0, trCiv: 0, nCiv: 0, noGold: 0, wantNoGold: 0, zero: 0, low: 0 } });
/** the training orders of the military (enhanced-edition.md 2.9): fighters (hunters and soldiers), priests, saboteurs */
const MILITARY_UNIT = (t: number) => t === HUNTER || t === 22 || t === 26 || SOLDIER(t);
const needs = new Map<number, NeedCount>();
/** repairs (round 3): per building its hit points and completion at the last 50-tick sample, the decay since then */
const lastHp = new Map<number, number>();
const decayLost = new Map<number, number>();
/** per nation: hit points repaired, builder samples on a repair, luxury works' / barracks' invention complete (tick, -1 not yet) */
const repairs = new Map<number, { hp: number; bs: number; luxInv: number; barInv: number }>();
const repOf = (race: number) => { let r = repairs.get(race); if (!r) repairs.set(race, r = { hp: 0, bs: 0, luxInv: -1, barInv: -1 }); return r; };
const needOf = (race: number) => { let n = needs.get(race); if (!n) needs.set(race, n = newNeedCount()); return n; };
/** per computer town: when it appeared, first tick below 80 / 50 (stored happiness h and the human formula hf), with its population and open set then */
interface TownWatch { id: number; race: number; born: number; start: boolean; died: number; maxPop: number; h80: number[]; h50: number[]; hf80: number[]; hf50: number[]; below80: number; samples: number; foodShort: number }
const townWatch = new Map<number, TownWatch>();
/** relation pairs 0-1, 0-2, 1-2: 50-tick samples at peace (3), the only relation that allows trade with another race (ADT 4.3) */
const peaceSamples = [0, 0, 0];
let relSamples = 0;

/** the human formula of economy.md 5.5 on a town as it stands (with the town's own motivation spending); 100
 *  like the rule for a town without people or whose town hall is not active (a town being founded) */
function humanH(w: World, t: Town, criminals: number, motivation = t.motivationSpent): number {
  if (t.population <= 0 || !w.get(t.hall)?.active) return 100;
  return happinessFormula(criminals, t.population, t.stock[FOOD], w.economy.openNeedsCounted(t), motivation, t.income).h;
}
/** the same without the motivation bonus (round 5: what the town's needs, food and crime give by themselves) */
const baseH = (w: World, t: Town, criminals: number) => humanH(w, t, criminals, 0);
const foodPctOf = (t: Town) => Math.min(100, Math.trunc((t.stock[FOOD] * 100) / Math.max(1, Math.trunc(t.population / 5))));

/** wrap the economy's birth roll, birth and decay and the merchant's exchange to count (no state of their own, the world runs as before) */
function instrument(w: World): void {
  needs.clear(); townWatch.clear(); peaceSamples.fill(0); relSamples = 0;
  lastHp.clear(); decayLost.clear(); repairs.clear();
  const eco = w.economy as unknown as {
    birthRoll: (t: Town) => boolean; birth: (b: Entity, type: number, rolled: boolean) => Entity | null; decay: (t: Town) => void;
    removeGood: (t: Town, good: number, n: number) => void;
  };
  const isComp = (race: number) => !!w.economy.players[race]?.computer;
  const roll = eco.birthRoll.bind(w.economy);
  eco.birthRoll = (t: Town) => { const ok = roll(t); if (isComp(t.race)) { const n = needOf(t.race); n.tries++; if (!ok) n.fails++; } return ok; };
  const birth = eco.birth.bind(w.economy);
  eco.birth = (b: Entity, type: number, rolled: boolean) => {
    const u = birth(b, type, rolled);
    const t = w.economy.towns[b.town];
    if (u && t && isComp(t.race)) { const n = needOf(t.race); n.births++; if ((u.oid & 0xffff) === CRIMINAL) n.crimBorn++; }
    return u;
  };
  const decay = eco.decay.bind(w.economy);
  eco.decay = (t: Town) => {
    if (!isComp(t.race)) { decay(t); return; }
    const before = new Map<number, number>();
    for (const e of w.entities) if (e.kind === KIND_BUILDING && e.town === t.id) before.set(e.id, e.hp);
    decay(t);
    const n = needOf(t.race);
    for (const [id, hp] of before) { const e = w.get(id); const lost = hp - (e && e.alive ? e.hp : 0); if (lost > 0) { n.decayHp += lost; n.decayHits++; decayLost.set(id, (decayLost.get(id) ?? 0) + lost); } }
  };
  const ex = w.trade.exchange.bind(w.trade);
  w.trade.exchange = (u: Entity, m: Town, d: Town, atOrigin: boolean, bld?: Entity) => {
    if (m.race === d.race || !isComp(d.race)) return ex(u, m, d, atOrigin, bld);
    const rm = eco.removeGood;
    let good = -1, amount = 0;
    eco.removeGood = (t: Town, g: number, n: number) => { if (t === m) { good = g; amount += n; } rm.call(w.economy, t, g, n); };
    const seller = w.economy.players[m.race], buyer = w.economy.players[d.race];
    const s0 = seller?.money ?? 0, b0 = buyer?.money ?? 0;
    try { return ex(u, m, d, atOrigin, bld); }
    finally {
      eco.removeGood = rm;
      if (amount > 0) {
        const n = needOf(d.race);
        n.imports += amount; if (good >= 6) n.luxImports += amount;
        const paid = b0 - (buyer?.money ?? 0);
        if (paid > 0) n.paid += paid; else n.unpaid += Math.max(0, (seller?.money ?? 0) - s0);
      }
    }
  };
  // money (round 5): the settlement of each town (economy.md 4.1..4.6) and the training orders (4.7)
  const fin = w.economy as unknown as { townNet: (t: Town, money: number) => number };
  const townNet = fin.townNet.bind(w.economy);
  fin.townNet = (t: Town, money: number) => {
    const research = 4 * t.researchAcc;
    const net = townNet(t, money);
    if (isComp(t.race)) {
      const g = needOf(t.race).g;
      g.inc += t.income; g.upk += t.overheads; g.res += research; g.motSet += t.motivationSpent;
      // paid as the settlement decides it (4.3): income positive, the town not fully happy or the bonus used, M below the money
      if (t.income > 0 && (t.happiness < 100 || t.bonus) && t.motivationSpent < money) g.motPaid += t.motivationSpent;
    }
    return net;
  };
  const lg = w.logistics as unknown as { train: (b: Entity, type: number) => boolean; trainState: (t: Town, b: Entity, type: number) => number };
  const train = lg.train.bind(w.logistics), trainState = lg.trainState.bind(w.logistics);
  lg.train = (b: Entity, type: number) => {
    const t = w.economy.towns[b.town], p = t ? w.economy.players[t.race] : undefined, m0 = p?.money ?? 0;
    const ok = train(b, type);
    if (ok && t && p && isComp(t.race)) {
      const g = needOf(t.race).g, paid = m0 - p.money;
      if (MILITARY_UNIT(type)) { g.trMil += paid; g.nMil++; } else { g.trCiv += paid; g.nCiv++; }
    }
    return ok;
  };
  const ai = w.ai as unknown as { trainable: (t: Town, type: number) => boolean };
  const trainable = ai.trainable.bind(w.ai);
  let wants = false;
  ai.trainable = (t: Town, type: number) => { wants = true; try { return trainable(t, type); } finally { wants = false; } };
  lg.trainState = (t: Town, b: Entity, type: number) => {
    const st = trainState(t, b, type);
    if (st === 6 && isComp(t.race)) { const g = needOf(t.race).g; if (wants) g.wantNoGold++; else g.noGold++; }
    return st;
  };
}

/** every 50 ticks: per computer town its happiness and the human formula's value, food below one round, first ticks below 80 / 50 */
function trackNeeds(w: World): void {
  const crim = new Map<number, number>();
  for (const e of w.entities) if (e.kind === KIND_UNIT && e.alive && (e.oid & 0xffff) === CRIMINAL && e.town >= 0) crim.set(e.town, (crim.get(e.town) ?? 0) + 1);
  for (const t of w.economy.towns) {
    if (!t || !w.economy.players[t.race]?.computer) continue;
    let tw = townWatch.get(t.id);
    if (!t.alive) { if (tw && tw.died < 0) tw.died = w.tick; continue; }
    if (!tw) townWatch.set(t.id, tw = { id: t.id, race: t.race, born: w.tick, start: w.tick <= 50, died: -1, maxPop: 0, h80: [], h50: [], hf80: [], hf50: [], below80: 0, samples: 0, foodShort: 0 });
    // the formula is computed only for towns with people and an active town hall (economy.md 5.5)
    if (t.population <= 0 || !w.get(t.hall)?.active) continue;
    const n = needOf(t.race);
    const hf = humanH(w, t, crim.get(t.id) ?? 0), h = t.happiness, short = foodPctOf(t) < 100;
    n.samples++; tw.samples++;
    if (short) { n.foodShort++; tw.foodShort++; }
    if (h < 80) { n.h80++; tw.below80++; } if (h < 50) n.h50++;
    if (hf < 80) n.hf80++; if (hf < 50) n.hf50++;
    tw.maxPop = Math.max(tw.maxPop, t.population);
    if (w.tick >= BAND_FROM) {
      const b = n.bands[t.population < BANDS[0] ? 0 : t.population < BANDS[1] ? 1 : 2], m = openMask(t);
      b[0]++; b[1] += h; b[2] += hf; if (h < 80) b[3]++; if (h < 50) b[4]++; if (short) b[5]++;
      for (let k = 0; k < 8; k++) if (m & (1 << k)) b[6 + k]++;
      // round 5: the happiness without the motivation bonus, the slider, and the samples the bonus lifts to 80
      const hb = baseH(w, t, crim.get(t.id) ?? 0);
      b[14] += hb; if (hb < 80) b[15]++;
      if (t.motivationPct > 0) { b[16]++; b[17] += t.motivationPct; }
      if (hb < 80 && h >= 80) b[18]++;
    }
    const at = () => [w.tick, t.population, openMask(t), w.tick - tw.born];
    if (h < 80 && !tw.h80.length) tw.h80 = at();
    if (h < 50 && !tw.h50.length) tw.h50 = at();
    if (hf < 80 && !tw.hf80.length) tw.hf80 = at();
    if (hf < 50 && !tw.hf50.length) tw.hf50 = at();
  }
  // round 5: a computer nation's money at 0 (every building decays, economy.md 4.8) and below 100
  for (const p of w.economy.players) {
    if (!p || !p.computer || !p.towns.some(id => w.economy.towns[id]?.alive)) continue;
    const g = needOf(p.race).g;
    if (p.money === 0) g.zero++;
    if (p.money < 100) g.low++;
  }
  relSamples++;
  [[0, 1], [0, 2], [1, 2]].forEach(([a, b], k) => { if (w.diplomacy.relation(a, b) === 3) peaceSamples[k]++; });
  trackRepairs(w);
}

/** every 50 ticks (read-only): hit points given back to completed buildings of computer nations, builders on a repair, the inventions of the luxury works and the barracks */
function trackRepairs(w: World): void {
  const seen = new Set<number>();
  for (const e of w.entities) {
    if (!e.alive) continue;
    const race = e.oid >>> 16;
    if (race > 2 || !w.economy.players[race]?.computer) continue;
    if (e.kind === KIND_BUILDING) {
      if (!e.complete) continue;
      seen.add(e.id);
      const prev = lastHp.get(e.id);
      if (prev !== undefined) { const up = e.hp - prev + (decayLost.get(e.id) ?? 0); if (up > 0) repOf(race).hp += up; }
      lastHp.set(e.id, e.hp);
    } else if (e.kind === KIND_UNIT && (e.oid & 0xffff) === BUILDER && e.job) {
      const j = w.sched.get(e.job);
      const b = j && !j.cancelled && j.kind === 0x0c ? w.get(j.data[1]) : undefined;
      if (b && b.alive && b.complete) repOf(race).bs++;
    }
  }
  for (const id of [...lastHp.keys()]) if (!seen.has(id)) lastHp.delete(id);
  decayLost.clear();
  for (const p of w.economy.players) {
    if (!p || !p.computer) continue;
    const r = repOf(p.race);
    const inv = (ty: number) => w.rules.get(((p.race << 16) | ty) >>> 0)?.invention ?? -1;
    if (r.luxInv < 0 && inv(LUX_WORKS) >= 0 && w.economy.researched(p, inv(LUX_WORKS))) r.luxInv = w.tick;
    if (r.barInv < 0 && inv(BARRACKS) >= 0 && w.economy.researched(p, inv(BARRACKS))) r.barInv = w.tick;
  }
}

interface NeedSample {
  towns: number; h: number; hf: number; h80: number; h50: number; hf80: number; hf50: number;
  open: number[]; food: number; foodShort: number; crim: number; built: number[]; staffed: number[];
  motCost: number; income: number; gang: number; loose: number; lux: number[]; list: number[][]; c: NeedCount;
  /** luxury works (44) and farms (45) completed / active, houses (37, 38) completed, stone in the stores, trees and stones left on the map */
  lw: number[]; farms: number[]; houses: number; stone: number; mapStones: number;
  /** porters of the economy group 51 (bush porters, crop pickers) */
  eco: number;
  /** repairs (round 3): hit points repaired and builder samples on a repair since the start; mean town condition %, completed buildings below half their hit points, mean condition % of the towers, outposts and town halls; the luxury works' and barracks' inventions (tick) */
  rep: { hp: number; bs: number; cond: number; low: number; defCond: number; luxInv: number; barInv: number };
  /**
   * money (round 5): the upkeep of the active buildings now (economy.md 4.5) by kind: the need buildings, farms, luxury
   * works (the kinds the planner's budget gates), outposts and watchtowers, houses, the rest; the mean happiness of the
   * towns without the motivation bonus (hb); the motivation sliders (towns above 0, their sum) and the stored amounts M
   */
  upk: number[]; hb: number; motTowns: number; motPct: number; motM: number;
}
/** the needs columns of a nation now */
function needSample(w: World, race: number): NeedSample {
  const r0 = repOf(race);
  const s: NeedSample = { towns: 0, h: 0, hf: 0, h80: 0, h50: 0, hf80: 0, hf50: 0, open: new Array(8).fill(0), food: 0, foodShort: 0, crim: 0, built: [0, 0, 0, 0, 0], staffed: [0, 0, 0, 0, 0], motCost: 0, income: 0, gang: 0, loose: 0, lux: [0, 0, 0], list: [], c: { ...needOf(race), g: { ...needOf(race).g } }, lw: [0, 0], farms: [0, 0], houses: 0, stone: 0, mapStones: natureLeft(w).stones, eco: 0,
    rep: { hp: r0.hp, bs: r0.bs, cond: 0, low: 0, defCond: 0, luxInv: r0.luxInv, barInv: r0.barInv }, upk: [0, 0, 0, 0, 0, 0], hb: 0, motTowns: 0, motPct: 0, motM: 0 };
  // condition per town (economy.md 5.8: a site counts 100) and of the defence buildings
  const condSum = new Map<number, [number, number]>();
  let defSum = 0, defN = 0;
  const crim = new Map<number, number>();
  for (const e of w.entities) {
    if (!e.alive || (e.oid >>> 16) !== race) continue;
    const ty = e.oid & 0xffff;
    if (e.kind === KIND_UNIT) {
      if (ty === CRIMINAL) { s.crim++; crim.set(e.town, (crim.get(e.town) ?? 0) + 1); }
      else if (ty === PORTER) { if (e.group === 50) s.gang++; else if (e.group === 0) s.loose++; else if (e.group === 51) s.eco++; }
    }
    if (e.kind === KIND_BUILDING) {
      const max = w.rules.get(e.oid)?.hp ?? 0;
      const pc = !e.complete || max <= 0 ? 100 : Math.trunc((e.hp * 100) / max);
      const cs = condSum.get(e.town) ?? [0, 0];
      cs[0] += pc; cs[1]++; condSum.set(e.town, cs);
      if (e.complete && pc < 50) s.rep.low++;
      if (e.complete && DEFENCE(ty)) { defSum += pc; defN++; }
    }
    if (e.kind === KIND_BUILDING && e.complete) {
      const k = NEED_TYPES.indexOf(ty);
      if (k >= 0) { s.built[k]++; if (e.active) s.staffed[k]++; }
      if (ty === LUX_WORKS) { s.lw[0]++; if (e.active) s.lw[1]++; }
      else if (ty === FARM) { s.farms[0]++; if (e.active) s.farms[1]++; }
      else if (ty === 37 || ty === 38) s.houses++;
    }
    // the upkeep of the active buildings (economy.md 4.5) by kind
    if (e.kind === KIND_BUILDING && e.active && e.town >= 0) {
      const cost = w.rules.get(e.oid)?.money ?? 0;
      s.upk[NEED_TYPES.includes(ty) ? 0 : ty === FARM ? 1 : ty === LUX_WORKS ? 2 : OUTPOST(ty) || ty === 60 ? 3 : ty === 37 || ty === 38 ? 4 : 5] += cost;
    }
  }
  for (const t of w.economy.towns) {
    if (!t || !t.alive || t.race !== race) continue;
    s.towns++;
    const hf = humanH(w, t, crim.get(t.id) ?? 0), fp = t.population > 0 && w.get(t.hall)?.active ? foodPctOf(t) : 100;
    s.h += t.happiness; s.hf += hf; s.food += fp;
    if (t.happiness < 80) s.h80++; if (t.happiness < 50) s.h50++;
    if (hf < 80) s.hf80++; if (hf < 50) s.hf50++;
    if (fp < 100) s.foodShort++;
    const m = openMask(t);
    for (let k = 0; k < 8; k++) if (m & (1 << k)) s.open[k]++;
    for (let g = 0; g < 3; g++) s.lux[g] += t.stock[6 + g];
    s.stone += t.stock[2];
    s.income += t.income;
    // the motivation that would lift the town to 80, from its happiness without the bonus (round 5; with no slider set, hf)
    const hb = baseH(w, t, crim.get(t.id) ?? 0);
    s.hb += hb;
    if (t.income > 0) s.motCost += Math.trunc((Math.max(0, 80 - hb) * t.income) / 100);
    if (t.motivationPct > 0) { s.motTowns++; s.motPct += t.motivationPct; }
    s.motM += t.motivationSpent;
    s.list.push([t.id, t.population, t.happiness, hf, fp, m, w.tick - (townWatch.get(t.id)?.born ?? 0), crim.get(t.id) ?? 0, hb, t.motivationPct]);
  }
  if (s.towns) { s.h = Math.round(s.h / s.towns); s.hf = Math.round(s.hf / s.towns); s.food = Math.round(s.food / s.towns); s.hb = Math.round(s.hb / s.towns); }
  let cT = 0, cN = 0;
  for (const t of w.economy.towns) { if (!t || !t.alive || t.race !== race) continue; const cs = condSum.get(t.id); cT += cs && cs[1] ? cs[0] / cs[1] : 100; cN++; }
  s.rep.cond = cN ? Math.round(cT / cN) : 100;
  s.rep.defCond = defN ? Math.round(defSum / defN) : 100;
  return s;
}

const fmtNeeds = (n: NeedSample, race: number) => {
  const open = [...NEED_NAMES.map((nm, k) => `${nm} ${n.open[k]}`), ...[0, 1, 2].map(g => `lux${6 + g}${g === race ? '*' : ''} ${n.open[5 + g]}`)].join(' ');
  const bs = NEED_NAMES.map((nm, k) => `${nm} ${n.built[k]}/${n.staffed[k]}`).join(' ');
  const c = n.c;
  return `h ${n.h} (<80 ${n.h80}, <50 ${n.h50}) hf ${n.hf} (<80 ${n.hf80}, <50 ${n.hf50}) food% ${n.food} short ${n.foodShort}; open: ${open}\n` +
    `                 births ${c.births} (tries ${c.tries}, failed ${c.fails}) criminals born ${c.crimBorn} alive ${n.crim}; decay ${c.decayHp} hp (${c.decayHits} hits); need bld built/staffed ${bs}; ` +
    `imports ${c.imports} (lux ${c.luxImports}, paid ${c.paid}, unpaid ${c.unpaid}); motivation to 80 ${n.motCost}/round of income ${n.income}; porters gang ${n.gang} outside ${n.loose}\n` +
    `                 gold since the start: income ${c.g.inc} upkeep ${c.g.upk} research ${Math.round(c.g.res)} motivation ${c.g.motPaid} paid of ${c.g.motSet} set; training military ${c.g.nMil} (${c.g.trMil} gold) other ${c.g.nCiv} (${c.g.trCiv} gold), refused for gold ${c.g.noGold}; money 0 in ${c.g.zero} samples; ` +
    `upkeep now need ${n.upk[0]} farm ${n.upk[1]} lux ${n.upk[2]} outposts ${n.upk[3]} houses ${n.upk[4]} rest ${n.upk[5]}; hb ${n.hb}; motivation in ${n.motTowns} towns`;
};

// ---------------------------------------------------------------- vision (2.13 round 4, read-only)

/** the observer's knowledge (every nation) and, per nation, the tick it first knew a reachable living foreign town (-1 never) */
let observer: Sight | null = null;
const reachFirst = [-1, -1, -1];
/** per nation: the first tick it knew a town reachable by 2.9's rule, and the first look at a known town on no landmass / island of its own towns (-1 never) */
const reach2First = [-1, -1, -1], lookXFirst = [-1, -1, -1];
/** per nation: 50-tick samples with the rally facing a town across the water, and of them with a look at it in the last 6,000 ticks (the launch's freshness, DEF_FRESH) */
const aimX = [0, 0, 0], aimXFresh = [0, 0, 0];
const SCOUT = 24, EXPLORE_JOB = 0x28, TRANSPORT = 67;
/**
 * round 6, per nation: fresh looks across the water (all, with a ship of the nation seeing the town hall), 50-tick samples
 * with a fresh look at any known town across the water, ship trips toward a look; the previous look per known town, the
 * ship trips already counted (ship id x 4096 + town id)
 */
interface R6 { looksX: number; shipLooksX: number; scoutLooksX: number; freshX: number; trips: number; lookableX: number; aimXShip: number; aimXShipFresh: number; prevLook: Map<number, number>; tripSeen: Set<number>; overSeen: Set<number> }
const r6: R6[] = [0, 1, 2].map(() => ({ looksX: 0, shipLooksX: 0, scoutLooksX: 0, freshX: 0, trips: 0, lookableX: 0, aimXShip: 0, aimXShipFresh: 0, prevLook: new Map(), tripSeen: new Set(), overSeen: new Set() }));
/** the cell lies within the sight disc of radius r around (x, y) (dx^2 + dy^2 < r^2 on the torus, fog-of-war.md 2) */
const inDisc = (w: World, x: number, y: number, cx: number, cy: number, r: number) => { const n = w.size, wr = (d: number) => ((d % n) + n + n / 2) % n - n / 2; const dx = wr(x - cx), dy = wr(y - cy); return dx * dx + dy * dy < r * r; };
/** a transport's sight (the largest of the add-on ships', `odb.md`): a town hall within it of a cell a ship may use can be looked at from the sea */
const SHIP_SIGHT = 12;
/** per town: its town hall can be seen from a cell a ship may use, with a transport's sight (terrain and objects when first asked) */
const lookable = new Map<number, boolean>();
function shipLookable(w: World, t: Town): boolean {
  let v = lookable.get(t.id);
  if (v === undefined) {
    v = false;
    const m = w.size - 1;
    for (let dy = -SHIP_SIGHT + 1; dy < SHIP_SIGHT && !v; dy++) for (let dx = -SHIP_SIGHT + 1; dx < SHIP_SIGHT; dx++) {
      if (dx * dx + dy * dy >= SHIP_SIGHT * SHIP_SIGHT) continue;
      if (w.shipBlocked[(((t.y + dy) & m) << w.bits) | ((t.x + dx) & m)] === 0) { v = true; break; }
    }
    lookable.set(t.id, v);
  }
  return v;
}
/** round 6 (read-only): the looks across the water and the ship trips toward them, at every observer update */
function trackR6(w: World, race: number, mine: Town[], aim: Town | undefined, aimFresh: boolean): void {
  const R = r6[race];
  const ships = w.entities.filter(e => e.alive && e.kind === KIND_UNIT && e.owner === race && (e.oid >>> 16) === race && w.isShip(e));
  const scouts = w.entities.filter(e => e.alive && e.kind === KIND_UNIT && e.owner === race && (e.oid >>> 16) === race && (e.oid & 0xffff) === SCOUT && e.inside < 0);
  // scouts that stood on an island without a living town of the nation (carried over)
  if (w.addon && mine.length) {
    const own = new Set(mine.map(t => w.islandAt(t.x, t.y)));
    for (const e of scouts) if (!own.has(w.islandAt(Math.floor(e.x / SUB), Math.floor(e.y / SUB)))) R.overSeen.add(e.id);
  }
  if (aim && shipLookable(w, aim)) { R.aimXShip++; if (aimFresh) R.aimXShipFresh++; }
  let fresh = false, canShip = false;
  for (const k of observer!.records(race)) {
    const t = w.economy.towns[k.id];
    if (!t?.alive || !mine.length || local(w, mine, t)) continue;
    if (k.look >= 0 && w.tick - k.look <= DEF_FRESH) fresh = true;
    if (w.diplomacy.hostile(race, t.race) && shipLookable(w, t)) canShip = true;
    const prev = R.prevLook.get(k.id) ?? -1;
    if (k.look === w.tick && (prev < 0 || w.tick - prev > DEF_FRESH)) {
      R.looksX++;
      if (ships.some(s => inDisc(w, k.x, k.y, Math.floor(s.x / SUB), Math.floor(s.y / SUB), w.rules.get(s.oid)?.radius ?? 0))) R.shipLooksX++;
      if (scouts.some(s => inDisc(w, k.x, k.y, Math.floor(s.x / SUB), Math.floor(s.y / SUB), w.rules.get(s.oid)?.radius ?? 0))) R.scoutLooksX++;
    }
    if (k.look >= 0) R.prevLook.set(k.id, k.look);
    for (const s of ships) {
      const r = w.rules.get(s.oid)?.radius ?? 0;
      if (!s.path || !inDisc(w, k.x, k.y, s.goalX, s.goalY, r)) continue;
      const key = s.id * 4096 + k.id;
      if (!R.tripSeen.has(key)) { R.tripSeen.add(key); R.trips++; }
    }
  }
  if (fresh) R.freshX++;
  if (canShip) R.lookableX++;
}
/**
 * round 6 columns of a nation now (the army ends and ships lost are in its military columns), in ticks for the samples;
 * stranded: its fighters outside on an island without a living town of the nation (add-on worlds)
 */
function r6Sample(w: World, race: number) {
  const R = r6[race];
  let stranded = 0;
  if (w.addon) {
    const isl = new Set(w.economy.towns.filter(t => t && t.alive && t.race === race).map(t => w.islandAt(t!.x, t!.y)));
    for (const e of w.entities) {
      const ty = e.oid & 0xffff;
      if (e.kind === KIND_UNIT && e.alive && e.owner === race && e.inside < 0 && (SOLDIER(ty) || ty === HUNTER) && !isl.has(w.islandAt(Math.floor(e.x / SUB), Math.floor(e.y / SUB)))) stranded++;
    }
  }
  return { looksX: R.looksX, shipLooksX: R.shipLooksX, scoutLooksX: R.scoutLooksX, scoutsOver: R.overSeen.size, freshX: R.freshX * SIGHT_EVERY, trips: R.trips, lookableX: R.lookableX * SIGHT_EVERY, aimXShip: R.aimXShip * SIGHT_EVERY, aimXShipFresh: R.aimXShipFresh * SIGHT_EVERY, stranded };
}
function resetR6(): void { lookable.clear(); for (const R of r6) { R.looksX = 0; R.shipLooksX = 0; R.scoutLooksX = 0; R.overSeen.clear(); R.freshX = 0; R.trips = 0; R.lookableX = 0; R.aimXShip = 0; R.aimXShipFresh = 0; R.prevLook.clear(); R.tripSeen.clear(); } }
/** the nation has a transport ship (2.9 "Reach" in add-on worlds) */
const sails = (w: World, race: number) => w.entities.some(e => e.alive && e.kind === KIND_UNIT && e.owner === race && (e.oid >>> 16) === race && (e.oid & 0xffff) === TRANSPORT);
/** the town lies on the landmass (add-on: island) of one of the towns */
const local = (w: World, mine: Town[], t: Town) => mine.some(o => sameArea(w, o.x, o.y, t.x, t.y));
/** every SIGHT_EVERY ticks (after the world's own update of that tick): the reach columns */
function trackSight(w: World): void {
  if (!observer) return;
  observer.update();
  for (let race = 0; race < 3; race++) {
    if (!observer.nation(race) || !w.economy.players[race]?.computer) continue;
    if (water) {
      const ms = w.ai.plus.state.nations[race]?.mil as { aim?: number; home?: number } | undefined;
      const aim = w.economy.towns[ms?.aim ?? -1], home = w.economy.towns[ms?.home ?? -1];
      let aimAcross: Town | undefined, aimFresh = false;
      if (aim && aim.alive && home && !sameArea(w, home.x, home.y, aim.x, aim.y)) {
        aimX[race]++;
        const k = observer.record(race, aim.id);
        if (k && k.look >= 0 && w.tick - k.look <= DEF_FRESH) { aimXFresh[race]++; aimFresh = true; }
        aimAcross = aim;
      }
      trackR6(w, race, w.economy.towns.filter((t): t is Town => !!t && t.alive && t.race === race), aimAcross, aimFresh);
    }
    if (reachFirst[race] >= 0 && reach2First[race] >= 0 && lookXFirst[race] >= 0) continue;
    const mine = w.economy.towns.filter(t => t && t.alive && t.race === race);
    const known = observer.records(race).map(k => ({ k, t: w.economy.towns[k.id] })).filter(x => !!x.t && x.t.alive);
    if (reachFirst[race] < 0 && known.some(x => w.addon || local(w, mine, x.t))) reachFirst[race] = w.tick;
    if (reach2First[race] < 0 && (known.some(x => local(w, mine, x.t)) || (w.addon && known.length > 0 && sails(w, race)))) reach2First[race] = w.tick;
    if (lookXFirst[race] < 0 && mine.length) for (const x of known) if (x.k.look >= 0 && !local(w, mine, x.t)) { lookXFirst[race] = x.k.look; break; }
  }
}
interface VisSample { exp: number; met: number[]; known: number; foreign: number; reach: number; scouts: number; explorers: number; reach2: number; across: number; lookX: number; ships: number; transports: number; aimX: number; aimXFresh: number }
function visSample(w: World, race: number): VisSample {
  const n = observer?.nation(race);
  const v: VisSample = { exp: 0, met: [-1, -1, -1], known: 0, foreign: 0, reach: reachFirst[race], scouts: 0, explorers: 0, reach2: reach2First[race], across: 0, lookX: lookXFirst[race], ships: 0, transports: 0, aimX: aimX[race] * SIGHT_EVERY, aimXFresh: aimXFresh[race] * SIGHT_EVERY };
  if (n) {
    let c = 0;
    for (let i = 0; i < n.explored.length; i++) c += n.explored[i];
    v.exp = Math.round((c * 1000) / n.explored.length);
    v.met = [...n.met];
    const mine = w.economy.towns.filter(t => t && t.alive && t.race === race);
    for (const k of observer!.records(race)) {
      const t = w.economy.towns[k.id];
      if (!t?.alive) continue;
      v.known++;
      if (mine.length && !local(w, mine, t)) v.across++;
    }
  }
  for (const t of w.economy.towns) if (t && t.alive && t.race !== race) v.foreign++;
  for (const e of w.entities) {
    if (e.kind !== KIND_UNIT || !e.alive || (e.oid >>> 16) !== race) continue;
    // add-on ships (fishing, light and heavy warship, transport: 64..67)
    if ((e.oid & 0xffff) >= 64 && (e.oid & 0xffff) <= TRANSPORT && e.owner === race) { v.ships++; if ((e.oid & 0xffff) === TRANSPORT) v.transports++; }
    if ((e.oid & 0xffff) !== SCOUT) continue;
    v.scouts++;
    const j = e.job ? w.sched.get(e.job) : undefined;
    if (j && !j.cancelled && j.kind === EXPLORE_JOB) v.explorers++;
  }
  return v;
}
/** first contact per pair 0-1, 0-2, 1-2: the earlier of the two computer nations' (a human's knowledge does not count) */
function pairContact(w: World): number[] {
  return [[0, 1], [0, 2], [1, 2]].map(([a, b]) => {
    const t: number[] = [];
    if (w.economy.players[a]?.computer) t.push(observer?.nation(a)?.met[b] ?? -1);
    if (w.economy.players[b]?.computer) t.push(observer?.nation(b)?.met[a] ?? -1);
    const ok = t.filter(x => x >= 0);
    return ok.length ? Math.min(...ok) : -1;
  });
}
const fmtVis = (v: VisSample) => `sight: explored ${(v.exp / 10).toFixed(1)} % met ${v.met.map(x => (x < 0 ? '-' : x)).join('/')} known towns ${v.known}/${v.foreign} reachable from ${v.reach < 0 ? '-' : v.reach} scouts ${v.explorers}/${v.scouts}` +
  (water ? ` reach (2.9) from ${v.reach2 < 0 ? '-' : v.reach2} across the water ${v.across} first look across ${v.lookX < 0 ? '-' : v.lookX} ships ${v.ships} (transports ${v.transports})` : '');

const fmtMil = (s: Sample) => `def ${String(s.def).padStart(3)} armies ${s.mil.armies} ${s.mil.enh ? `(won ${s.mil.wins}, back ${s.mil.retreats}) raids ${s.mil.raids} (lost ${s.mil.raidLost})` : '(Classic: won/back n/a)'} lost ${s.mil.fLost}f/${s.mil.cLost}c towns lost ${s.mil.townsLost}${s.mil.dead >= 0 ? ` DEAD@${s.mil.dead}` : ''}${s.mil.razes ? ` razed ${s.mil.razes}` : ''}${s.mil.fullTowns ? ` full towns ${s.mil.fullTowns} (${s.mil.fullChecks} checks)` : ''}${s.mil.firstArmy >= 0 ? ` first army ${s.mil.firstArmy}` : ''}${s.mil.firstRaid >= 0 ? ` first raid ${s.mil.firstRaid}` : ''}${water ? ` armies across the water ${s.mil.armiesX}${s.mil.firstArmyX >= 0 ? ` (first ${s.mil.firstArmyX}, ${s.mil.armiesX2} landed)` : ''}` : ''}`;

const fmt = (s: Sample) => `towns ${s.towns} bld ${String(s.bld).padStart(3)}${s.sites ? '+' + s.sites : ''} pop ${String(s.pop).padStart(3)} area ${String(s.area).padStart(5)} outp ${s.outposts} units ${String(s.units).padStart(3)} fight ${String(s.fighters).padStart(3)} res ${String(s.research).padStart(2)} money ${String(s.money).padStart(6)} wh ${s.wh} iron ${s.iron} mines ${s.mines}${s.stalls ? ` STALLED ${s.stalls} (W${s.wstall} B${s.bstall})` : ''}${s.xstall ? ` X${s.xstall}` : ''}`;

const finals = new Map<string, Sample[]>();   // edition -> final samples of every computer nation
const needFinals = new Map<string, { race: number; n: NeedSample }[]>();   // edition -> final needs columns of every computer nation
const relChanges = new Map<string, number>();  // edition -> relation changes summed over the runs
const dipWatch = new Map<string, { offers: number; hits: number; contact: number; gap: number; windows: number[] }>();
const visFinals = new Map<string, VisSample[]>();   // edition -> final vision columns of every computer nation
const visPairs = new Map<string, number[]>();   // edition -> first contact of every pair of every run
const r6Finals = new Map<string, ReturnType<typeof r6Sample>[]>();   // edition -> final round-6 columns of every computer nation
for (const edition of editions) {
  for (const seed of seeds) {
    const w = world(seed, edition);
    const watch = new Map<number, Watch>(), seen = new Set<number>(w.entities.filter(e => e.kind === KIND_BUILDING).map(e => e.id));
    const comp = w.economy.players.filter(p => p && p.computer).map(p => p!.race);
    const mw = newMilWatch(w);
    instrument(w);
    fullSeen.clear();
    observer = new Sight(w, w.economy.players.filter(p => !!p).map(p => p!.race));
    observer.update();
    reachFirst.fill(-1); reach2First.fill(-1); lookXFirst.fill(-1); aimX.fill(0); aimXFresh.fill(0); resetR6();
    if (!quiet) console.log(`\n== ${edition}, seed ${seed}, ${mode}${mode === 'idle' ? ` (human ${NAMES[humanRace]})` : ''}, profiles ${JSON.stringify(w.ai.players.map(p => p ? p.profile : null))}`);
    const t0 = Date.now();
    for (let i = 1; i <= TICKS; i++) {
      w.step();
      if (i % 50 === 0) { track(w, watch, seen); trackMil(w, mw); trackNeeds(w); }
      if (i % SIGHT_EVERY === 0) trackSight(w);
      if (i % 3000 === 0) roomCheck(w);
      if (json && i % EVERY === 0) {
        const hash = w.hash();
        for (const race of comp) console.log(`JSON ${JSON.stringify({ k: 's', ed: edition, seed, mode, rules: ruleText, diff: Number(arg('difficulty', '1')), peace: Number(arg('peace', '0')), t: w.tick, race, hash, ...sample(w, race, watch), n: needSample(w, race), v: visSample(w, race), r6: r6Sample(w, race) })}`);
      }
      if (!quiet && i % EVERY === 0) {
        for (const race of comp) { const sm = sample(w, race, watch); console.log(`t${String(w.tick).padStart(6)} ${NAMES[race].padEnd(8)} ${fmt(sm)}\n        ${''.padEnd(8)} ${fmtMil(sm)}\n        ${''.padEnd(8)} ${fmtNeeds(needSample(w, race), race)}\n        ${''.padEnd(8)} ${fmtVis(visSample(w, race))}`); }
        const rel = [[0, 1], [0, 2], [1, 2]].map(([a, b]) => `${a}-${b}:${w.diplomacy.relation(a, b)}`).join(' ');
        const nl = natureLeft(w);
        console.log(`        relations ${rel} (changes so far ${mw.relChanges}: offers ${mw.offers}, contact/closure ${mw.contact}, impacts ${mw.hits}, shortest gap ${mw.gap}); trees ${nl.trees} stones ${nl.stones} left`);
      }
    }
    const list = finals.get(edition) ?? [];
    for (const race of comp) list.push(sample(w, race, watch));
    finals.set(edition, list);
    const vl = visFinals.get(edition) ?? [];
    for (const race of comp) vl.push(visSample(w, race));
    visFinals.set(edition, vl);
    const rl = r6Finals.get(edition) ?? [];
    for (const race of comp) rl.push(r6Sample(w, race));
    r6Finals.set(edition, rl);
    const pc = visPairs.get(edition) ?? [];
    pc.push(...pairContact(w));
    visPairs.set(edition, pc);
    const nl = needFinals.get(edition) ?? [];
    for (const race of comp) nl.push({ race, n: needSample(w, race) });
    needFinals.set(edition, nl);
    if (json) {
      for (const tw of townWatch.values()) console.log(`JSON ${JSON.stringify({ k: 'town', ed: edition, seed, mode, rules: ruleText, ...tw })}`);
      console.log(`JSON ${JSON.stringify({ k: 'run', ed: edition, seed, mode, rules: ruleText, diff: Number(arg('difficulty', '1')), peace: Number(arg('peace', '0')), ticks: TICKS, peaceShare: peaceSamples.map(v => relSamples ? v / relSamples : 0), hash: w.hash(), contact: pairContact(w) })}`);
    }
    relChanges.set(edition, (relChanges.get(edition) ?? 0) + mw.relChanges);
    const dw = dipWatch.get(edition) ?? { offers: 0, hits: 0, contact: 0, gap: Infinity, windows: [] as number[] };
    dw.offers += mw.offers; dw.hits += mw.hits; dw.contact += mw.contact; dw.gap = Math.min(dw.gap, mw.gap);
    mw.windows.forEach((c, k) => { while (dw.windows.length <= k) dw.windows.push(0); dw.windows[k] += c; });
    dipWatch.set(edition, dw);
    if (!quiet) console.log(`        relation changes per 30,000 ticks ${mw.windows.join(' / ')}`);
    if (!quiet) console.log(`   (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  }
}

/** the mean of a number over the samples, one decimal */
const mm2 = <T>(l: T[], f: (s: T) => number) => (l.reduce((a, s) => a + f(s), 0) / (l.length || 1)).toFixed(1);
/** the median of the values >= 0 ('-' for none) */
function med(l: number[]): string {
  const v = l.filter(x => x >= 0).sort((a, b) => a - b);
  return v.length ? String(v[Math.floor((v.length - 1) / 2)]) : '-';
}
console.log(`\nsummary after ${TICKS} ticks, mean per computer nation over ${seeds.length} seed(s), mode ${mode}${mapType ? `, map type ${mapType}${goldWorld ? ' with ships' : ''}` : ''}${flag('addon') ? ', island free play' : ''}${arg('difficulty', '1') !== '1' ? `, difficulty ${arg('difficulty', '1')}` : ''}${humanRules ? `, human rules ${ruleText}` : ''}:`);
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
  // nations without a town left count in the needs means as nothing (their happiness and food are not 0)
  const nf = (needFinals.get(edition) ?? []).filter(x => x.n.towns > 0);
  if (nf.length) {
    const m = (f: (n: NeedSample) => number) => (nf.reduce((a, x) => a + f(x.n), 0) / nf.length).toFixed(1);
    console.log(`  ${''.padEnd(9)} needs (${nf.length} nations with towns): h ${m(n => n.h)} hf ${m(n => n.hf)}; towns h<80 ${m(n => n.h80)} h<50 ${m(n => n.h50)} hf<80 ${m(n => n.hf80)} hf<50 ${m(n => n.hf50)}; open ${NEED_NAMES.map((nm, k) => `${nm} ${m(n => n.open[k])}`).join(' ')} own lux ${(nf.reduce((a, x) => a + x.n.open[5 + x.race], 0) / nf.length).toFixed(1)} foreign lux ${(nf.reduce((a, x) => a + x.n.open[5] + x.n.open[6] + x.n.open[7] - x.n.open[5 + x.race], 0) / nf.length).toFixed(1)}; food% ${m(n => n.food)} short ${m(n => n.foodShort)}; births ${m(n => n.c.births)} failed ${m(n => n.c.fails)} of ${m(n => n.c.tries)}; criminals born ${m(n => n.c.crimBorn)} alive ${m(n => n.crim)}; decay ${m(n => n.c.decayHp)} hp; need bld built ${m(n => n.built.reduce((a, b) => a + b, 0))} staffed ${m(n => n.staffed.reduce((a, b) => a + b, 0))}; imports ${m(n => n.c.imports)} (paid ${m(n => n.c.paid)}, unpaid ${m(n => n.c.unpaid)})`);
    console.log(`  ${''.padEnd(9)} gold over the run: income ${m(n => n.c.g.inc)} upkeep ${m(n => n.c.g.upk)} research ${m(n => n.c.g.res)} motivation paid ${m(n => n.c.g.motPaid)} of ${m(n => n.c.g.motSet)} set; training military ${m(n => n.c.g.nMil)} orders (${m(n => n.c.g.trMil)} gold) other ${m(n => n.c.g.nCiv)} (${m(n => n.c.g.trCiv)} gold), refused for gold ${m(n => n.c.g.noGold)}; samples at money 0 ${m(n => n.c.g.zero)} below 100 ${m(n => n.c.g.low)}; hb ${m(n => n.hb)}`);
  }
  if (nf.length) {
    // the size bands, all nations' 50-tick town samples from BAND_FROM on together
    const band = (k: number) => {
      const b = new Array<number>(BAND_FIELDS).fill(0);
      for (const x of nf) x.n.c.bands[k].forEach((v, i) => { b[i] += v; });
      const pc = (v: number) => (b[0] ? Math.round((v * 100) / b[0]) : 0);
      const lux = [0, 1, 2].map(g => `lux${6 + g} ${pc(b[11 + g])}%`).join(' ');
      return `${['under 45', '45..74', '75+'][k]}: ${b[0]} samples h ${b[0] ? (b[1] / b[0]).toFixed(0) : '-'} hf ${b[0] ? (b[2] / b[0]).toFixed(0) : '-'} <80 ${pc(b[3])}% <50 ${pc(b[4])}% food short ${pc(b[5])}%; open ${NEED_NAMES.map((nm, i) => `${nm} ${pc(b[6 + i])}%`).join(' ')} ${lux}`;
    };
    console.log(`  ${''.padEnd(9)} by town size (town samples from tick ${BAND_FROM}):\n${[0, 1, 2].map(k => `  ${''.padEnd(11)}${band(k)}`).join('\n')}`);
  }
  if (enh) {
    const ends = (f: (s: Sample) => number[]) => ARMY_ENDS.map((nm, k) => `${nm} ${(list.reduce((a, s) => a + f(s)[k], 0) / n).toFixed(1)}`).join(', ');
    console.log(`  ${''.padEnd(9)} army ends per nation: ${ends(s => s.mil.ends)}${water ? `; across the water: ${ends(s => s.mil.endsX)}; warships / transports lost ${mm2(list, s => s.mil.shipsLost[0])} / ${mm2(list, s => s.mil.shipsLost[1])}` : ''}`);
  }
  const vf = visFinals.get(edition) ?? [], vp = (visPairs.get(edition) ?? []).filter(x => x >= -1);
  if (vf.length) {
    const vm = (f: (v: VisSample) => number) => (vf.reduce((a, v) => a + f(v), 0) / vf.length).toFixed(1);
    console.log(`  ${''.padEnd(9)} vision: explored ${vm(v => v.exp / 10)} % of the map; known foreign towns ${vm(v => v.known)} of ${vm(v => v.foreign)}; first contact per pair at ${med(vp)} (median; never ${vp.filter(x => x < 0).length} of ${vp.length}); first reachable foreign town at ${med(vf.map(v => v.reach))} (median), never found one ${vf.filter(v => v.reach < 0).length} of ${vf.length} nations; scouts exploring ${vm(v => v.explorers)}, alive ${vm(v => v.scouts)}`);
    if (water) console.log(`  ${''.padEnd(9)} water: reachable by 2.9 at ${med(vf.map(v => v.reach2))} (median), never ${vf.filter(v => v.reach2 < 0).length} of ${vf.length} nations; known foreign towns across the water at the end ${vm(v => v.across)}; a look across the water at ${med(vf.map(v => v.lookX))} (median), never ${vf.filter(v => v.lookX < 0).length}; ships at the end ${vm(v => v.ships)} (transports ${vm(v => v.transports)}); armies across the water ${(list.reduce((a, s) => a + s.mil.armiesX, 0) / n).toFixed(1)} per nation, first at ${med(list.map(s => s.mil.firstArmyX))} (median; nations with one ${list.filter(s => s.mil.armiesX > 0).length}), with a member landed at the target ${(list.reduce((a, s) => a + s.mil.armiesX2, 0) / n).toFixed(1)}; rally facing a town across the water ${vm(v => v.aimX)} ticks per nation, of them with a look in the last 6,000 ticks ${vm(v => v.aimXFresh)}`);
    const rf = r6Finals.get(edition) ?? [];
    if (water) console.log(`  ${''.padEnd(9)} looks across the water (round 6): fresh looks ${mm2(rf, r => r.looksX)} per nation, with a ship seeing the town hall ${mm2(rf, r => r.shipLooksX)}, with a scout ${mm2(rf, r => r.scoutLooksX)}; scouts that stood on an island without an own town ${mm2(rf, r => r.scoutsOver)}; ticks with a fresh look at a town across the water ${mm2(rf, r => r.freshX)}; ship trips toward a look ${mm2(rf, r => r.trips)}; ticks with a hostile known town across the water whose town hall a ship can see ${mm2(rf, r => r.lookableX)}; rally facing such a town ${mm2(rf, r => r.aimXShip)} ticks, of them with a fresh look ${mm2(rf, r => r.aimXShipFresh)}; fighters on islands without an own town at the end ${mm2(rf, r => r.stranded)}`);
  }
  if (dw) console.log(`  ${''.padEnd(9)} diplomacy per run: accepted offers ${(dw.offers / seeds.length).toFixed(1)}, contact or closure ${(dw.contact / seeds.length).toFixed(1)}, war again by impacts ${(dw.hits / seeds.length).toFixed(1)}, shortest gap between two changes of a pair ${dw.gap}, relation changes per 30,000-tick window ${dw.windows.map(c => (c / seeds.length).toFixed(1)).join(' / ')}`);
}
