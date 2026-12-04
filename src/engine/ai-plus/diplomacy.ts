// Enhanced diplomacy (docs/game/enhanced-edition.md 2.10): every computer nation keeps an opinion
// of every other nation, moved every think (150 ticks) toward a value made of power, borders,
// attacks, crowding, the time a relation has lasted, a common enemy and the personality; offers
// follow the opinion with hysteresis and minimum durations and go out through the diplomat as in
// the original (ADT 3.4); the acceptance flags are the opinion's thresholds.
//
// Opinions are kept in tenths (-1000..1000 = -100..100). State: integers only (`DipNation`).

import type { AiPlayer } from '../ai.ts';
import type { Town } from '../economy.ts';
import { B } from '../ai-defs.ts';
import type { AiPlus } from './index.ts';
import { mixValue } from './mix.ts';
import { milNation, fighting, standDown, levelOf } from './military.ts';

/** per-nation diplomacy state (integers only) */
export interface DipNation {
  v: number;
  /** opinion of each race in tenths (-1000..1000) */
  op: number[];
  /** relation seen at the last think, tick of its last change, tick the current relation began */
  rel: number[]; chg: number[]; since: number[];
  /** tick of the last offer to each race */
  offer: number[];
  /** offers sent (all races) */
  sent: number;
  /** the relation the opinion asks for, per race (the military attacks only where it is war) */
  want: number[];
}

export const newDipNation = (): DipNation => ({ v: 1, op: [0, 0, 0], rel: [-9, -9, -9], chg: [0, 0, 0], since: [0, 0, 0], offer: [-100000, -100000, -100000], sent: 0, want: [1, 1, 1] });
export function digestDipNation(s: DipNation, mix: (n: number) => void): void { mixValue(s, mix); }

function dipNation(plus: AiPlus, race: number): DipNation {
  const n = plus.nation(race);
  const s = n.dip as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(newDipNation())) if (s[k] === undefined || s[k] === null) s[k] = v;
  return n.dip;
}

/** the personality's tendency (tenths): aggressive, opportunist, cautious, raider, builder, escalating */
const BIAS = [-350, -150, 50, -300, 300, -250];
/** hysteresis around the thresholds (tenths) */
const H = 100;
/** at least this long between two changes of a pair; a peace is kept at least this long; retry after a refusal */
export const MIN_CHANGE = 6000, MIN_PEACE = 12000, RETRY = 3000;

/** what moves an opinion (2.10 table) */
export interface Factors {
  profile: number;
  /** fight power of every armed unit of the nation and of the other (ADT 2.1 army power) */
  mine: number; theirs: number;
  /** nearest distance between the two nations' town halls (Infinity: no towns) */
  border: number;
  /** recent attacks by the other (the military's grudge / 16) */
  grudge: number;
  /** the relation and how long it has lasted (ticks) */
  rel: number; lasted: number;
  /** both at war with the same third nation */
  common: boolean;
  /** the nation is more crowded than the other (residents per territory cell) and their borders are near */
  crowded: boolean;
  /** our army took a town of theirs in the last 12,000 ticks / theirs took one of ours */
  victory?: boolean; defeat?: boolean;
  /** the difficulty's addition to the personality's tendency (tenths, military.ts `DIFFICULTY`; 0 on Normal) */
  bias?: number;
}

/** the calm personalities (cautious, builder): long ceasefires and peaces bring them closer */
const CALM = [false, false, true, false, true, false];
/** the restless ones (aggressive, raider, escalating): a long peace or ceasefire makes them restless */
const RESTLESS = [true, false, false, true, false, true];

/**
 * The value an opinion moves toward (tenths): the personality; greed when much stronger (the
 * opportunist more), fear when much weaker; borders within reach; recent attacks (a lot,
 * decaying with the grudge); crowding near a border; how long the relation has lasted: a war
 * beyond 12,000 ticks makes everybody weary (up); a peace brings everybody closer at first, the
 * calm ones for good, while the restless ones grow restless after 24,000 ticks and the opportunist
 * stops gaining; a ceasefire is a truce that does not last: beyond 6,000 ticks it drifts toward
 * peace for the calm, toward war for the restless, and for the opportunist toward war when it is
 * the stronger, toward peace when it is the weaker; a common enemy. The difficulty adds to the
 * personality's tendency (2.12: Leicht more peaceful, Schwer more warlike).
 */
export function opinionTarget(f: Factors): number {
  let v = (BIAS[f.profile] ?? 0) + (f.bias ?? 0);
  if (f.theirs * 2 < f.mine) v -= f.profile === 1 ? 400 : 250;
  else if (f.theirs * 3 < f.mine * 2) v -= 150;
  else if (f.theirs * 5 < f.mine * 4) v -= 100;
  if (f.theirs > f.mine * 2) v += 300;
  else if (f.theirs * 4 > f.mine * 5) v += 150;
  if (f.border < 60) v -= 150;
  else if (f.border < 80) v -= 80;
  // attacks: a lot, unless the attacker is much stronger: then they make the nation seek peace
  // (half the anger, and a town lost to the stronger one counts for peace)
  const stronger = f.theirs * 4 > f.mine * 5;
  v -= Math.min(600, f.grudge * 40) >> (stronger ? 1 : 0);
  if (f.defeat && stronger) v += 200;
  // a town taken satisfies (the war reached its goal)
  if (f.victory) v += 300;
  if (f.crowded) v -= 80;
  const steps = (from: number) => Math.max(0, Math.trunc((f.lasted - from) / 600));
  if (f.rel === 3) {
    if (CALM[f.profile]) v += Math.min(250, steps(0) * 10);
    else if (RESTLESS[f.profile]) v += Math.min(150, steps(0) * 10) - Math.min(300, steps(24000) * 10);
    else v += Math.min(100, steps(0) * 10);
  } else if (f.rel === 2) {
    const drift = Math.min(500, steps(MIN_CHANGE) * 15);
    if (CALM[f.profile]) v += drift;
    else if (RESTLESS[f.profile]) v -= drift;
    else v += f.mine > f.theirs ? -drift : drift;
  } else if (f.rel === 1) v += Math.min(400, steps(MIN_PEACE) * 10);
  if (f.common) v += 150;
  return Math.max(-1000, Math.min(1000, v));
}

/** fight power of a nation: every armed unit alive, inside buildings too (ADT 2.1 army power) */
export function nationPower(plus: AiPlus, race: number): number {
  const ai = plus.ai;
  let s = 0;
  for (const e of ai.w.entities) if (e.kind === 0 && e.alive && e.owner === race && (e.oid >>> 16) === race) s += ai.power(e);
  return s;
}

/**
 * The relation an opinion asks for (2.10): war below -40, ceasefire between -40 and 20, peace above
 * 20; leaving the current relation needs 10 points beyond the threshold (hysteresis). No contact
 * (0) counts as war.
 */
export function desiredState(op: number, cur: number): number {
  if (cur === 3) return op < -400 - H ? 1 : op < 200 - H ? 2 : 3;
  if (cur === 2) return op < -400 - H ? 1 : op > 200 + H ? 3 : 2;
  return op > 200 + H ? 3 : op > -400 + H ? 2 : 1;
}

/** an offer may go out now: the state differs, contact exists, the pair's last change is 6,000 ticks old, a peace is 12,000 ticks old, no offer in the last 3,000 */
export function mayOffer(d: DipNation, r: number, cur: number, want: number, tick: number): boolean {
  if (want === cur || cur <= 0) return false;
  if (tick - d.chg[r] < MIN_CHANGE || tick - d.offer[r] < RETRY) return false;
  if (cur === 3 && tick - d.since[r] < MIN_PEACE) return false;
  return true;
}

/** the diplomacy part of the nation's think; true: handled (the Classic evaluation does not run) */
export function diplomacyThink(plus: AiPlus, ps: AiPlayer): boolean {
  const ai = plus.ai, w = ai.w, eco = w.economy, dip = w.diplomacy, tick = w.tick, me = ps.race;
  const p = eco.players[me];
  if (!p) return true;
  const d = dipNation(plus, me);
  const m = milNation(plus, me);
  const myTowns = p.towns.map(id => eco.towns[id]).filter((t): t is Town => !!t && t.alive);
  const power = [0, 1, 2].map(r => nationPower(plus, r));
  const S = power[me];
  const crowd = (towns: Town[]) => {
    let pop = 0, area = 0;
    for (const t of towns) { pop += t.population; area += w.territory.area(t.id); }
    return area > 0 ? Math.trunc((pop * 10000) / area) : 0;
  };
  const myCrowd = crowd(myTowns);
  // one offer per embassy and think: a second would recall the diplomat and cancel the first errand
  const used = new Set<number>();
  for (let i = 0; i < 3; i++) {
    const other = eco.players[i];
    if (i === me || !other || other.defeated) continue;
    const cur = ai.relation(me, i);
    if (cur !== d.rel[i]) {
      if (d.rel[i] !== -9) d.chg[i] = tick;
      d.rel[i] = cur; d.since[i] = tick;
    }
    let theirTowns = other.towns.map(id => eco.towns[id]).filter((t): t is Town => !!t && t.alive);
    let border = Infinity;
    const sight = plus.sight;
    if (sight) {
      // the vision switch (2.13 round 4): the border and the crowding only from the towns the nation
      // knows (their recorded positions); a nation not met yet counts as equally strong
      const known = sight.records(me).filter(r => r.race === i);
      theirTowns = theirTowns.filter(t => known.some(r => r.id === t.id));
      for (const a of myTowns) for (const r of known) border = Math.min(border, ai.dist(a.x, a.y, r.x, r.y));
    } else for (const a of myTowns) for (const b of theirTowns) border = Math.min(border, ai.dist(a.x, a.y, b.x, b.y));
    const met = !sight || sight.met(me, i) || cur !== 0;
    const k = 3 - me - i;
    const common = k >= 0 && k < 3 && !!eco.players[k] && !eco.players[k]!.defeated && ai.relation(me, k) === 1 && ai.relation(i, k) === 1;
    const target = opinionTarget({
      profile: ps.profile, mine: S, theirs: met ? power[i] : S, border, grudge: m.grudge[i] >> 4, rel: cur, lasted: tick - d.since[i],
      common, crowded: border < 80 && myCrowd > crowd(theirTowns),
      victory: m.won[i] >= 0 && tick - m.won[i] < MIN_PEACE,
      defeat: (plus.state.nations[i]?.mil?.won?.[me] ?? -1) >= 0 && tick - (plus.state.nations[i]?.mil?.won?.[me] ?? 0) < MIN_PEACE,
      bias: levelOf(ai).bias,
    });
    // an eighth of the way, at least one tenth, so the opinion reaches its target
    const dlt = target - d.op[i];
    d.op[i] += dlt > 0 ? Math.ceil(dlt / 8) : -Math.ceil(-dlt / 8);
    // a truce only when no fight is under way between the two (the next impact would break it): the
    // acceptance flags are the opinion's thresholds (with the hysteresis margin in their favour)
    const fight = cur <= 1 && fighting(ai, me, i);
    dip.setAccept(me, i, 'peace', d.op[i] > 200 - H && !fight);
    dip.setAccept(me, i, 'ceasefire', d.op[i] > -400 - H && !fight);
    const want = desiredState(d.op[i], cur);
    // without contact (0) no truce can be offered, so the military acts on hostility alone; at war
    // it attacks only where the opinion asks for war
    d.want[i] = cur === 0 ? 1 : want;
    // wanting a truce, the nation stops its own attacks on them first and offers once the fight is over
    if (cur === 1 && want >= 2) { standDown(plus, me, i); if (fight) continue; }
    if (!mayOffer(d, i, cur, want, tick)) continue;
    // any town's first embassy, active, with its diplomat inside
    for (const t of myTowns) {
      const emb = ai.list(t, B.Embassy)[0];
      const dipl = emb && emb.active ? w.get(emb.operatorId) : undefined;
      if (!emb || !dipl || dipl.inside !== emb.id || used.has(emb.id)) continue;
      if (dip.offer(emb, i, want)) { d.offer[i] = tick; d.sent++; used.add(emb.id); }
      break;
    }
  }
  embassyWant(plus, myTowns);
  return true;
}

/**
 * The embassy is wanted from population 16 (as the original, in the first town); when the first
 * town is smaller and the nation has no embassy at all, the largest town above 15 wants one
 * (C[42], which the planner adds to its building targets).
 */
function embassyWant(plus: AiPlus, towns: Town[]): void {
  const ai = plus.ai;
  for (const t of towns) { const s = ai.town(t.id); if (s) s.C[B.Embassy] = 0; }
  if (!towns.length || towns.some(t => ai.list(t, B.Embassy).length)) return;
  if (towns[0].population > 15) return;
  let best: Town | undefined;
  for (const t of towns) if (t.population > 15 && (!best || t.population > best.population)) best = t;
  const s = best ? ai.town(best.id) : null;
  if (s) s.C[B.Embassy] = 1;
}
