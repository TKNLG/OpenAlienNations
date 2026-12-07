// Side-panel pages (the dark lower area). Spec: docs/ui/side-panel.md section 5.
// All positions are page coordinates (origin = panel (4, 335)).

import type { Hud, HudHost } from './hud.ts';
import { lookOf, type Tint, type LookFlags } from './ui-tint.ts';
import { CONVERT_NOW, type World, type Entity, type Edition } from '../engine/world.ts';
import { cropFood, type Town } from '../engine/economy.ts';
import type { ObjectRule } from '../formats/odb.ts';
import { LJ, HG, HV, HuntChild } from '../engine/logistics.ts';
import { marketPage, tradeRoutePage, diplomacyPage, marketPagesAllowed } from './hud-pages-trade.ts';
import type { BitmapFont, FontName } from './ui-assets.ts';
import { listLineHeight, placeInBox, type HAlign, type VAlign } from '../formats/text-layout.ts';
import { NJ } from '../engine/naval.ts';
import { TradeJob } from '../engine/trade.ts';
import { CJ, GD } from '../engine/combat.ts';
import { MJ } from '../engine/motion.ts';
import { isShip, isTransport, isTrader, hasHome, canPatrol, passengerTypes } from './addon-ui.ts';
import { t } from './i18n.ts';
import { ringColour } from './selection-rings.ts';
import { autoScouting, AUTO_SCOUT, EXPLORE_JOB, SCOUT } from '../engine/auto-scout.ts';
import { researchDialogFor, researchRows, researchPrice, researchLine, type ResearchPageData, type ResearchSelection } from './research-panel.ts';

export interface PageCtx {
  hud: Hud;
  host: HudHost;
  world: World;
  sel: Entity[];
  x0: number; y0: number; h: number;
}

const KIND_UNIT = 0, KIND_BUILDING = 1;
/** the library's type number (economy.md 4.4: the first library of a town speeds research up) */
const LIBRARY = 47;
const GOODS_GROUP = 6;
const WHITE = '#ffffff', YELLOW = '#ffff96', RED = '#ff0000', GREEN = '#00ff00';

/**
 * The look of a button (side-panel.md 3.1): hover first (never for a disabled button or a
 * picture), then dim (0x08 or 0x20: half brightness), then 0x10 "off".
 */
export function buttonTint(b: LookFlags, hover: boolean): Tint { return lookOf(b, hover); }

// ---------------------------------------------------------------- choosing the page (5.1)

/** what the page choice knows about a selected object: its kind (1 = building) and type number */
export interface PageObj { kind: number; type: number }

/** the record fields a type page default is taken from (product, class, flags) */
export interface TypePageRecord { product: number; cls: number; flags: number }

const TRANSPORT_SHIP = 67;

/**
 * Default type page of an object type (side-panel.md 5.1 "Type page defaults"): `rec` is the
 * local player's own race record of that type, if any.
 */
export function defaultTypePage(type: number, rec: TypePageRecord | undefined): number {
  if (type === 46) return 2;
  if (type === 48) return 9;
  if (type < 37 || !rec) return 0;
  if (rec.product !== -1) return 13;
  if (rec.cls === 5) return 4;
  return rec.flags & 0x20 ? 9 : 0;
}

/**
 * The player's page state (side-panel.md 5.1): the town page (nothing selected), the selection
 * page, and one remembered page per object type.
 */
export class PanelPages {
  /** page while nothing is selected */
  town = 8;
  /** page last requested while something was selected; 2 = "use the type page" at game start */
  selection = 2;
  private byType = new Map<number, number>();
  private defaults: (type: number) => number;

  constructor(defaults: (type: number) => number) { this.defaults = defaults; }

  typePage(type: number): number {
    let p = this.byType.get(type);
    if (p === undefined) { p = this.defaults(type); this.byType.set(type, p); }
    return p;
  }

  /** the logical page for this selection (the getter) */
  current(sel: readonly PageObj[]): number {
    if (!sel.length) return this.town;
    if (sel.length > 1) return this.selection === 8 ? 8 : 0;
    const o = sel[0], s = this.selection;
    if (o.kind === 1) return s === 0 || s === 6 || s === 8 ? s : this.typePage(o.type);
    if (s === 0 || s === 8) return s;
    if (s === 6 && o.type === TRANSPORT_SHIP) return 6;
    return this.typePage(o.type);
  }

  /** "show page n" (a function bar button, the town list's research and needs icons) */
  request(n: number, sel: readonly PageObj[]): void {
    if (!sel.length) { this.town = n; return; }
    this.selection = n;
    if (sel.length === 1 && n !== 0 && n !== 6 && n !== 8) this.byType.set(sel[0].type, n);
  }

  /** the player changed the selection: a non-empty selection leaves the build menu for INFO */
  selected(sel: readonly PageObj[]): void {
    if (sel.length && this.current(sel) === 8) this.request(0, sel);
  }
}

export function pageObj(e: Entity): PageObj { return { kind: e.kind, type: e.oid & 0xffff }; }

export function pageFor(hud: Hud, host: HudHost, sel: Entity[]): number {
  const w = host.world!;
  const town = w.economy.town(host.currentTown);
  let p = hud.currentPage(sel);
  // the build menu needs a current town with a finished town hall, selection or not
  if (p === 8) { const hall = town ? w.get(town.hall) : undefined; return hall?.complete ? 8 : -1; }
  if (!sel.length) {
    if (!town) return -1;
    return [1, 5, 6, 7, 14].includes(p) ? p : -2;
  }
  if (sel.length > 1) return 0;
  const e = sel[0];
  if (p === 9 || p === 10) return marketPagesAllowed(w, host.player, e) ? p : 0;
  if (p === 11 && !isTrader(w, e)) p = 0;
  // page 6 of a unit: only a transport ship has one (its passengers, addon.md 5.6)
  if (p === 6 && e.kind === KIND_UNIT && !isTransport(w, e)) p = 0;
  if (p === 12 && !(e.kind === KIND_BUILDING && (e.oid & 0xffff) === 42)) p = 0;
  // a building's page needs it active (state 2, side-panel.md 5.1 "Validation"): a site or a
  // building waiting for its operator shows the info page
  if (p !== 0 && (e.owner !== host.player || (p !== 6 && e.kind === KIND_BUILDING && !e.active))) p = 0;
  return p;
}

// ---------------------------------------------------------------- advisor line 12 (1.1.5)

/** mentor line 12 "Dem Gebäude fehlt ein Betreiber!" */
export const MENTOR_NO_OPERATOR = 12;

/** what the finished-building info page (display class 1) knows about its building */
export interface OperatorCheck {
  id: number;
  /** the building's race is the local player's */
  own: boolean;
  /** record upkeep (+0xD4) */
  upkeep: number;
  /** the building is active (display +0x1FD; state 2) */
  active: boolean;
}

/**
 * The info page's trigger of mentor#12 (side-panel.md 1.1.5). Call `build` every time the panel
 * builds its page: `cls1` = the page is the finished-building info page, `b` its building. A
 * class-1 page "object" lives while class 1 stays shown; it starts with its "not yet said" flag
 * set, which a change of the shown building sets again. An own inactive building with upkeep
 * clears it and returns true: say line 12 (unqueued, client only, no interval).
 */
export class MissingOperatorLine {
  /** the class-1 page is the page built last */
  private open = false;
  /** the class-1 page's "not yet said" flag (page +0x30) */
  private armed = false;
  /** the building the class-1 page was last built for; outlives the page (process-wide) */
  private last = -1;

  build(cls1: boolean, b: OperatorCheck | null): boolean {
    if (!cls1 || !b) { this.open = false; return false; }
    if (!this.open) { this.open = true; this.armed = true; }   // a new page object
    if (b.id !== this.last) { this.last = b.id; this.armed = true; }
    if (!b.own || b.upkeep === 0 || b.active || !this.armed) return false;
    this.armed = false;
    return true;
  }
}

/** the page about to be drawn is the finished-building info page (class 1); its building */
export function infoBuilding(page: number, sel: Entity[]): Entity | null {
  const e = sel.length === 1 ? sel[0] : undefined;
  return page === 0 && e && e.kind === KIND_BUILDING && e.complete ? e : null;
}

export function drawPage(pc: PageCtx, page: number): void {
  switch (page) {
    case 0: return infoPage(pc);
    case 1: return financePage(pc);
    case 2: return researchPage(pc);
    case 3: return historyPage(pc);
    case 4: return trainingPage(pc);
    case 5: return stockPage(pc);
    case 6: return inhabitantsPage(pc);
    case 7: return needsPage(pc);
    case 8: return buildPage(pc);
    case 13: return productionPage(pc);
    case 14: return buildingsPage(pc);
    case 9: return marketPage(pc, true);
    case 10: return marketPage(pc, false);
    case 11: return tradeRoutePage(pc);
    case 12: return diplomacyPage(pc);
    default: return;
  }
}

// ---------------------------------------------------------------- drawing helpers

function f(pc: PageCtx, n: FontName): BitmapFont { return pc.hud.font(n); }

/**
 * A panel label (side-panel.md 3.2): with `w` / `h` the rect label (x, y)-(x + w, y + h) (the
 * original's rect, so w = x2 - x1), without them a label at the point (x, y), whose box is the
 * measured text (right / bottom alignment then start it 1 px further). align 0 left / 1 centre /
 * 2 right; valign 3 top / 4 centre / 5 bottom. Box rule, centring truncated, clipped to the box
 * without its last column and row, drawn once without a shadow (os-dvf-tdb.md "Text layout").
 */
export function text(pc: PageCtx, s: string, x: number, y: number, opts: { font?: FontName; color?: string; w?: number; h?: number; align?: number; valign?: number } = {}): void {
  const font = f(pc, opts.font ?? 'dv7pts2');
  const m = font.size(s);
  const x1 = pc.x0 + x, y1 = pc.y0 + y;
  const p = placeInBox(m, x1, y1, x1 + (opts.w ?? m.w), y1 + (opts.h ?? m.h), (opts.align ?? 0) as HAlign, (opts.valign ?? 3) as VAlign);
  font.draw(pc.hud.g, s, p.x, p.y, opts.color ?? WHITE, p.clip);
}

/**
 * Wrapped text (side-panel.md 3.2, the original's DVText) in the rect (x, y)-(x + w, y + h), w and
 * h as in `text`: wrapped to the width x2 - x1 + 1, lines left-aligned, font height + 1 apart,
 * clipped to the whole rect (os-dvf-tdb.md "Word wrap", "Clipping").
 */
export function wrapped(pc: PageCtx, s: string, x: number, y: number, w: number, h: number, color = WHITE, font: FontName = 'dv7pts2'): void {
  const fo = f(pc, font);
  const clip = { x: pc.x0 + x, y: pc.y0 + y, w: w + 1, h: h + 1 };
  let yy = y;
  for (const line of fo.wrap(s, w + 1)) {
    if (yy > y + h) break;
    fo.draw(pc.hud.g, line, pc.x0 + x, pc.y0 + yy, color, clip);
    yy += fo.height + 1;
  }
}

/** C's `%5d` (`%+5d` with `sign`): the number padded with spaces to 5 characters */
function d5(n: number, sign = false): string { return `${sign && n >= 0 ? '+' : ''}${n}`.padStart(5); }

function sep(pc: PageCtx, y: number): void {
  const img = pc.hud.ui!.get('LEISTE');
  if (img) pc.hud.g.drawImage(img, pc.x0 - 3, pc.y0 + y);
}

function header(pc: PageCtx, sprite: string, title: string): void {
  const img = pc.hud.ui!.get(sprite);
  if (img) pc.hud.g.drawImage(img, pc.x0 + 2, pc.y0);
  text(pc, title, 35, 10, { font: 'dv10pt' });
  sep(pc, 30);
}

/** a frame of 2 px around a widget, in a colour (0..1 per channel; our marking of an active toggle button) */
function frame(pc: PageCtx, x: number, y: number, w: number, h: number, rgb: readonly [number, number, number]): void {
  const g = pc.hud.g, c = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255);
  g.save();
  g.strokeStyle = `rgb(${c(rgb[0])},${c(rgb[1])},${c(rgb[2])})`;
  g.lineWidth = 2;
  g.strokeRect(pc.x0 + x - 1, pc.y0 + y - 1, w + 2, h + 2);
  g.restore();
}

function img(pc: PageCtx, c: HTMLCanvasElement | undefined, x: number, y: number, w?: number, h?: number): void {
  if (c) pc.hud.g.drawImage(c, pc.x0 + x, pc.y0 + y, w ?? c.width, h ?? c.height);
}

function button(pc: PageCtx, sprite: string | HTMLCanvasElement | undefined, x: number, y: number,
                b: { id: string; tip: string; disabled?: boolean; dark?: boolean; off?: boolean; picture?: boolean; onClick?: () => void; onRight?: () => void; w?: number; h?: number }): void {
  const c = typeof sprite === 'string' ? pc.hud.ui!.get(sprite) : sprite;
  pc.hud.imageButton(c, pc.x0 + x, pc.y0 + y, { ...b, w: b.w ?? c?.width ?? 45, h: b.h ?? c?.height ?? 45 });
}

/** a picture widget (3.1): its tooltip, the dim / off look, but no hover look and no click */
function picture(pc: PageCtx, c: HTMLCanvasElement | undefined, x: number, y: number,
                 b: { id: string; tip: string; dark?: boolean; off?: boolean; w?: number; h?: number }): void {
  button(pc, c, x, y, { ...b, picture: true });
}

const goodName = (pc: PageCtx, g: number, race: number) =>
  g === 0 ? pc.hud.str(220 + race) : pc.world.rules.get(((GOODS_GROUP << 16) | g) >>> 0)?.name ?? '';
const goodIcon = (pc: PageCtx, g: number) => pc.hud.uiIcon(((GOODS_GROUP << 16) | g) >>> 0);
function bubble(pc: PageCtx, g: number): HTMLCanvasElement | undefined {
  const d = pc.hud.uiOd.get(((GOODS_GROUP << 16) | g) >>> 0);
  const name = d?.slots.find(s => s);
  return name ? pc.hud.ui!.get(name.replace(/^RS\\/, 'BUBBLE\\')) : undefined;
}

function hpColor(cur: number, max: number): string {
  return cur > max * 0.9 ? '#00dc00' : cur <= max * 0.3 ? RED : '#dcdc00';
}

/** grid of items with scroll arrows at the bottom of the page (5.3) */
function grid<T>(pc: PageCtx, items: T[], x0: number, y0: number, cols: number, rowH: number, draw: (it: T, x: number, y: number) => void): void {
  const rows = Math.max(1, Math.floor((pc.h - y0 - 16) / rowH));
  const total = Math.ceil(items.length / cols);
  const maxScroll = Math.max(0, total - rows);
  if (pc.hud.scroll > maxScroll) pc.hud.scroll = maxScroll;
  const first = pc.hud.scroll * cols;
  for (let i = 0; i < rows * cols && first + i < items.length; i++) {
    draw(items[first + i], x0 + (i % cols) * Math.floor(172 / cols), y0 + Math.floor(i / cols) * rowH);
  }
  const bottom = pc.h;
  if (pc.hud.scroll > 0) button(pc, 'PFEILRECHTS', 101, bottom - 14, { id: 'grid:up', tip: '', onClick: () => { pc.hud.scroll--; } });
  if (pc.hud.scroll < maxScroll) button(pc, 'PFEILLINKS', 20, bottom - 13, { id: 'grid:down', tip: '', onClick: () => { pc.hud.scroll++; } });
}

/** horizontal 0..100 slider in a SLIDERHANDEL bar; calls set(value) while dragging */
function slider(pc: PageCtx, id: string, x: number, y: number, value: number, set: (v: number) => void, readOnly = false): void {
  const bar = pc.hud.ui!.get('SLIDERHANDEL'), ring = pc.hud.ui!.get('RING');
  img(pc, bar, x, y);
  const travel = 91 - 21;
  const hx = x + 10 + (travel * Math.max(0, Math.min(100, value))) / 100;
  img(pc, ring ? pc.hud.tint(ring, pc.hud.isHover(id) ? 'hover' : 'normal') : undefined, hx, y + 4);
  if (readOnly) return;
  pc.hud.addButton({ x: pc.x0 + x, y: pc.y0 + y, w: 113, h: 28, id, tip: '',
    onDrag: px => { set(Math.max(0, Math.min(100, Math.round(((px - pc.x0 - x - 10 - 10) * 100) / travel)))); } });
}

function townOf(pc: PageCtx): Town | undefined {
  const e = pc.sel[0];
  if (e) return pc.world.economy.town(e.town);
  return pc.world.economy.town(pc.host.currentTown);
}

function ruleOf(pc: PageCtx, e: Entity) { return pc.world.rules.get(e.oid); }

// ---------------------------------------------------------------- info pages (5.2)

function infoPage(pc: PageCtx): void {
  const sel = pc.sel;
  if (sel.length > 1) return groupPage(pc);
  const e = sel[0];
  if (!e) return;
  if (e.kind === KIND_UNIT) return unitInfo(pc, e);
  if (e.kind === KIND_BUILDING) return e.complete ? buildingInfo(pc, e) : siteInfo(pc, e);
  return natureInfo(pc, e);
}

function nameTownHp(pc: PageCtx, e: Entity): void {
  const r = ruleOf(pc, e);
  text(pc, r?.name ?? '', 0, 93, { w: 192, h: 27, align: 1, valign: 4 });
  if (e.town >= 0) text(pc, pc.hud.describeTown(e.town), 0, 108, { w: 192, h: 27, align: 1, valign: 4 });
  if (r?.hp) {
    const hp = `${e.hp}/${r.hp}`, wide = f(pc, 'dv7pts2').measure(hp) > 65;
    text(pc, hp, wide ? 100 : 118, 50, { w: wide ? 84 : 65, h: 45, valign: 5, align: wide ? 2 : 0, color: hpColor(e.hp, r.hp) });
  }
}

function unitInfo(pc: PageCtx, u: Entity): void {
  header(pc, 'INFO', pc.hud.str(2));
  const race = u.oid >>> 16, type = u.oid & 0xffff;
  img(pc, pc.hud.portrait(race, type), 73, 50);
  nameTownHp(pc, u);
  // ships never gain rank (addon.md 4.1): no experience badge
  if (u.rank > 0 && !isShip(pc.world, u)) img(pc, pc.hud.ui!.get(`ERFAHRUNG${4 - u.rank}`), 118, 75);
  if (u.owner !== pc.host.player || type === 12) return;
  sep(pc, 130);
  const noTown = !pc.world.economy.towns.some(t => t.race === pc.host.player && t.alive);
  const off = noTown || u.inside >= 0;
  const send = (action: 'home' | 'drop') => pc.host.command(action === 'home'
    ? { type: 'unit', player: pc.host.player, ids: pc.sel.map(s => s.id), action, town: pc.host.currentTown }
    : { type: 'unit', player: pc.host.player, ids: pc.sel.map(s => s.id), action });
  // ships have no home: no MOVEHOME, their buttons start in the first slot
  let x = 10;
  if (hasHome(pc.world, u)) {
    button(pc, 'MOVEHOME', 10, 135, { id: 'u:home', tip: pc.hud.str(3), disabled: off, onClick: () => send('home') });
    x = 40;
  }
  if (type === SCOUT && pc.world.edition === 'enhanced') {
    // Enhanced Edition R8: the auto-scout button, the nation's scout portrait at button size; framed in
    // the nation's colour while the scout explores, when a click stops it (enhanced-edition.md R8)
    const on = autoScouting(pc.world, u);
    button(pc, pc.hud.portrait(race, SCOUT), x, 135, { id: 'u:explore', tip: on ? t('Erkunden beenden') : t('Automatisch erkunden'),
      disabled: u.inside >= 0, w: 30, h: 30,
      onClick: () => pc.host.command({ type: 'unit', player: pc.host.player, ids: pc.sel.map(s => s.id), action: on ? 'stopExplore' : 'explore' }) });
    if (on) frame(pc, x, 135, 30, 30, ringColour(race));
    x += 30;
  }
  if (isTransport(pc.world, u)) {
    // AUSSTEIGEN (tooltip T330 "Ausladen"): send every passenger out; disabled while empty (addon.md 5.6)
    button(pc, 'AUSSTEIGEN', x, 135, { id: 'u:unload', tip: pc.hud.str(330), disabled: u.passengers.length === 0 || pc.sel.length !== 1,
      onClick: () => pc.host.command({ type: 'unload', player: pc.host.player, ship: u.id }), w: 30, h: 30 });
    x += 30;
  }
  if (canPatrol(pc.world, u)) {
    button(pc, 'PATROL', x, 135, { id: 'u:patrol', tip: pc.hud.str(5), disabled: off || pc.sel.length !== 1, onClick: () => pc.host.startPatrol(u.id) });
    x += 30;
  }
  if (type === 10) {
    // 11.1: disabled inside a building, and at 10 entries of the nation's town list (tooltip T172);
    // the list still holds destroyed towns that are not freed yet (combat.md 10.4 "Lifetime")
    const towns = pc.world.economy.players[pc.host.player]?.towns.length ?? 0;
    button(pc, 'GRUENDEN', 40, 135, { id: 'u:found', tip: pc.hud.str(towns >= 10 ? 172 : 6), disabled: u.inside >= 0 || towns >= 10 || pc.sel.length !== 1,
      onClick: () => pc.host.startFounding(u.id) });
    x = 70;
  }
  if (u.carryAmount > 0) button(pc, 'WEGWERFEN', x, 135, { id: 'u:drop', tip: pc.hud.str(140), onClick: () => send('drop') });
  sep(pc, 163);
  wrapped(pc, jobText(pc, u), 10, 172, 175, 30);
  // a transport ship's passengers: count / capacity next to the portrait
  if (isTransport(pc.world, u)) text(pc, `${pc.hud.str(329)}: ${u.passengers.length}/${Math.max(0, ruleOf(pc, u)?.garrison ?? 0)}`, 10, 237);
  if (u.carryAmount > 0) {
    text(pc, pc.hud.str(7), 35, 200, { w: 85, h: 30, valign: 4 });
    const ic = goodIcon(pc, u.carryGood);
    picture(pc, ic, 100, 200, { id: 'u:carry', tip: goodName(pc, u.carryGood, race), w: 30, h: 30 });
    text(pc, String(u.carryAmount), 130, 200, { w: 30, h: 30, valign: 5 });
  }
}

/** the unit's current activity in words (T262..T281): the top-level job's text (unit-motion.md 6) */
function jobText(pc: PageCtx, u: Entity): string {
  const w = pc.world, hud = pc.hud, race = u.oid >>> 16;
  const name = (id: number) => { const e = w.get(id); return e ? (w.rules.get(e.oid)?.name ?? '') : ''; };
  // inside a building or a ship: T280 with the building's / the ship type's name (addon.md 4.1)
  if (u.inside >= 0) return hud.str(280, name(u.inside));
  const j = u.job ? w.sched.get(u.job) : undefined;
  if (!j) return u.path ? hud.str(308) : hud.str(278);
  const d = j.data;
  if (isShip(w, u)) {
    // fishing boats (addon.md 6.2): T327 on the way, T328 fishing, then carrying the catch to the harbour
    const phase = w.naval.fishingPhase(u);
    if (phase === 0) return hud.str(327);
    if (phase === 1) return hud.str(328);
    if (phase === 2) { const h = w.naval.harbourOf(u); return hud.str(272, goodName(pc, u.carryGood >= 0 ? u.carryGood : 4, race), h ? name(h.id) : ''); }
  }
  const townName = (id: number) => pc.hud.describeTown(id);
  switch (j.kind) {
    case NJ.Board: return hud.str(269, name(d[0]));
    case TradeJob.Route: return d[1] >= 0 && d[2] >= 0 ? hud.str(305, townName(d[1]), townName(d[2])) : hud.str(308);
    case LJ.Transport: return u.carryAmount > 0 ? hud.str(272, goodName(pc, u.carryGood, race), name(d[1])) : hud.str(269, name(d[2] >= 0 ? d[2] : d[1]));
    // harvesting; phase 7 is a hunter's chase (attack child): T268 "Jagt %s"
    case LJ.Harvest: return d[HV.Phase] === 7 ? hud.str(268, name(d[HV.Target])) : hud.str(263, goodName(pc, w.get(d[HV.Target])?.yieldGood ?? 4, race));
    // the hunting ground (units-and-jobs.md 7.3.6): waiting T267, walking back T279, else the harvest child's text
    case LJ.Hunt: {
      if (d[HG.Child] === HuntChild.None) return hud.str(267);
      if (d[HG.Child] === HuntChild.Walk) return hud.str(279);
      const h = HG.Harvest, target = d[h + HV.Target];
      return d[h + HV.Phase] === 7 ? hud.str(268, name(target)) : hud.str(263, goodName(pc, w.get(target)?.yieldGood ?? 4, race));
    }
    case LJ.Builder: { const b = w.get(d[1]); return b?.complete ? hud.str(310, name(d[1])) : hud.str(264, name(d[1])); }
    case LJ.Plant: return hud.str(275, w.rules.get(((GOODS_GROUP << 16) | d[4]) >>> 0)?.name ?? '');
    case LJ.Answer: return hud.str(269, name(d[1]));
    case LJ.Found: return hud.str(266);
    // the news round, walking home included (units-and-jobs.md 8.6)
    case LJ.News: return hud.str(270);
    // the arrest job reads "Jagt Kriminellen" throughout: choosing, chasing, beating, walking back
    case CJ.Arrest: return hud.str(271);
    case CJ.Attack: return hud.str(262, name(d[0]));
    case CJ.Flee: return hud.str(274, name(d[0]));
    // while it fights, the guard shows its attack child's text (`00480d40`)
    case CJ.Guard: return d[GD.Attacking] ? hud.str(262, name(d[GD.Attack])) : hud.str(276);
    // a priest without a patient: an empty line (`00481380`)
    case CJ.Heal: return d[1] ? hud.str(277, name(d[2])) : '';
    case MJ.TurnIdle: return hud.str(278);
    // the scout job: an empty line (unit-motion.md 6); the player's auto-scout (Enhanced R8) says what it does
    case EXPLORE_JOB: return d[4] === AUTO_SCOUT ? t('Erkundet die Gegend') : '';
    // step aside, criminal, escort, garrison fire: an empty line
    case MJ.StepAside: case CJ.Criminal: case CJ.Escort: case CJ.GarrisonFire: return '';
    default: return hud.str(308);
  }
}

function buildingInfo(pc: PageCtx, b: Entity): void {
  header(pc, 'INFO', pc.hud.str(2));
  const race = b.oid >>> 16, type = b.oid & 0xffff, r = ruleOf(pc, b);
  img(pc, pc.hud.portrait(race, type), 68, 50);
  nameTownHp(pc, b);
  if (b.owner !== pc.host.player || !r) return;
  sep(pc, 130);
  const act = (action: 'demolish' | 'repair' | 'deactivate') => pc.host.command({ type: 'building', player: pc.host.player, id: b.id, action });
  button(pc, 'ABREISSEN', 10, 135, { id: 'b:demolish', tip: pc.hud.str(8), onClick: () => act('demolish') });
  button(pc, 'REPAIR', 40, 135, { id: 'b:repair', tip: pc.hud.str(4), disabled: b.hp >= r.hp, onClick: () => act('repair') });
  if (r.operator >= 0) {
    // "present" (`00455e90`): a stored operator, also while he is out on the building's own duty
    // (units-and-jobs.md 8.5); without one, any occupant (residents for houses) counts
    const present = b.operatorId >= 0 || (r.residents > 0 ? b.occupancy : pc.world.logistics.occupants(b).length) > 0;
    button(pc, 'DEAKTIVIEREN', 70, 135, { id: 'b:deact', tip: pc.hud.str(type === 42 ? 312 : 311), disabled: !present || type === 40, onClick: () => act('deactivate') });
    text(pc, pc.hud.str(present ? 174 : 9), 130, 172, { w: 50, h: 13, align: 1 });
    const op = pc.hud.portrait(race, r.operator);
    button(pc, op, 130, 190, { id: 'b:op', tip: pc.world.rules.get(((race << 16) | r.operator) >>> 0)?.name ?? '', w: 45, h: 45, disabled: !present });
  }
  if (type === 40) button(pc, 'RENAME', 100, 135, { id: 'b:rename', tip: pc.hud.str(180), onClick: () => pc.host.renameTown?.() });
  const cap = type === 37 || type === 38 ? r.residents : type === 52 || type === 53 ? r.garrison : 0;
  if (cap > 0) {
    const occ = type === 37 || type === 38 ? b.occupancy : pc.world.logistics.occupants(b).length;   // a unit sent out leaves the list at once (4.11)
    text(pc, pc.hud.str(129), 130, 172, { w: 50, h: 13, align: 1 });
    img(pc, pc.hud.portrait(race, type === 37 || type === 38 ? 9 : 29), 130, 190);
    text(pc, `${occ}/${cap}`, 100, 190, { w: 28, h: 45, valign: 4, align: 2 });
  }
  sep(pc, 163);
  if (r.money > 0) {
    text(pc, pc.hud.str(133), 5, 172);
    const k = pc.hud.ui!.get('KOSTEN');
    picture(pc, k, 5, 197, { id: 'b:upkeep', tip: '', dark: !b.active });
    text(pc, String(r.money), 45, 190, { w: 105, h: 45, valign: 4 });
  }
}

function siteInfo(pc: PageCtx, b: Entity): void {
  header(pc, 'INFO', pc.hud.str(2));
  const race = b.oid >>> 16, type = b.oid & 0xffff, r = ruleOf(pc, b);
  img(pc, pc.hud.portrait(race, type), 48, 50);
  const v = siteView(b);
  text(pc, `${v.percent}%`, 100, 50, { font: 'dv18pt', w: 50, h: 45, align: 1, valign: 4 });
  text(pc, b.paused ? pc.hud.str(248) : pc.hud.str(56, r?.name ?? ''), 0, 93, { w: 192, h: 27, align: 1, valign: 4 });
  if (r) text(pc, `${b.hp}/${r.hp}`, 0, 108, { font: 'dv10pt', w: 192, h: 27, align: 1, valign: 4, color: hpColor(b.hp, r.hp) });
  if (b.owner !== pc.host.player || !r) return;
  sep(pc, 130);
  const act = (action: 'demolish' | 'pause' | 'resume') => pc.host.command({ type: 'building', player: pc.host.player, id: b.id, action });
  button(pc, 'ABREISSEN', 10, 135, { id: 's:demolish', tip: pc.hud.str(8), onClick: () => act('demolish') });
  if (b.paused) button(pc, 'BAUWEITER', 40, 135, { id: 's:resume', tip: pc.hud.str(192), onClick: () => act('resume') });
  else button(pc, 'BAUSTOP', 40, 135, { id: 's:pause', tip: pc.hud.str(191), onClick: () => act('pause') });
  sep(pc, 164);
  text(pc, pc.hud.str(57), 0, 175, { font: 'dv10pt', w: 192, align: 1 });
  // one entry per good still to consume, at most three: icon, then local stock / still to consume
  v.materials.forEach((m, i) => {
    picture(pc, goodIcon(pc, m.good), 2 + 60 * i, 195, { id: `s:g${m.good}`, tip: goodName(pc, m.good, race), w: 30, h: 30 });
    text(pc, `${m.local}/${m.left}`, 32 + 60 * i, 195, { w: 30, h: 30, align: 0, valign: 5 });
  });
}

export interface SiteView {
  /** construction progress (vtable[6], units-and-jobs.md 6.3); 0 before the first construction call */
  percent: number;
  /** the order's still-to-consume list in list order, at most three (6.9) */
  materials: { good: number; local: number; left: number }[];
}

/**
 * The construction-site page's data (message `00456af0`, units-and-jobs.md 6.9, side-panel.md 5.2
 * class 15): per good still listed in the order, the site's local stock and the amount still to
 * consume. Goods on the way are not counted; a consumed good has no entry.
 */
export function siteView(b: Entity): SiteView {
  const o = b.order && b.order.kind === 'build' ? b.order : null;
  if (!o) return { percent: b.complete ? 100 : 0, materials: [] };
  const percent = o.started && o.N ? Math.max(0, Math.min(100, Math.trunc(((o.N - (o.counter - o.E)) * 100) / o.N))) : 0;
  return { percent, materials: o.list.slice(0, 3).map(([good, left]) => ({ good, local: b.local[good], left })) };
}

/** the nature info picture (side-panel.md class 17): trees and palms a panel icon, animals (and
 *  fish) their own panel icon, stones STEIN1, everything else its own world sprite, 1:1 */
function natureIcon(pc: PageCtx, n: Entity, r: ObjectRule | undefined): HTMLCanvasElement | undefined {
  const t = n.oid & 0xffff, c = r?.cls ?? -1;
  const ui = (name: string | null | undefined) => (name ? pc.hud.uiSprite(name) : undefined);
  if (t >= 9 && t <= 12) return ui('RS\\MI\\BAUM\\MS0');
  if (t >= 46 && t <= 49) return ui('RS\\MI\\PALME1\\MS0');
  if (c === 7 || c === 15) return pc.hud.uiIcon(n.oid);
  const name = c === 13 ? 'RS\\VE\\STEIN1\\MS0' : pc.host.data.objects.get(n.oid)?.slots.find(s => s);
  return name ? (ui(name) ?? pc.hud.worldSprite(name)) : undefined;
}

function natureInfo(pc: PageCtx, n: Entity): void {
  header(pc, 'INFO', pc.hud.str(2));
  const r = ruleOf(pc, n);
  img(pc, natureIcon(pc, n, r), 73, 50);
  text(pc, r?.name ?? '', 0, 93, { w: 192, h: 27, align: 1, valign: 4 });
  if (r && r.cls >= 10 && r.cls <= 12) text(pc, pc.hud.str(220 + r.cls - 10), 50, 130, { w: 70, h: 30, valign: 4 });
  if (n.yieldGood >= 0 && n.full > 0) {
    if (n.yieldGood > 0) img(pc, goodIcon(pc, n.yieldGood), 65, 130, 30, 30);   // crops (good 0) show the caption instead
    text(pc, `${n.amount}/${n.full}`, 95, 130, { font: 'dv10pt', w: 85, h: 30, valign: 4 });
  }
}

/** group page grid (5.2 class 2): three columns from y = 50, rows of 45 px */
const GROUP_Y = 50, GROUP_ROW = 45;
/** Enhanced scrolled group page (enhanced-edition.md R4): columns 54 px apart, so the iron track
 *  (`SLIDERFORSCHUNG`, 21 px wide, with the `RING` handle) fits at the right edge */
const GROUP_SCROLLED_COL = 54, GROUP_TRACK_X = 167;

function groupPage(pc: PageCtx): void {
  header(pc, 'INFO', pc.hud.str(2));
  const cell = (u: Entity, x: number, y: number) => {
    const r = ruleOf(pc, u);
    button(pc, pc.hud.portrait(u.oid >>> 16, u.oid & 0xffff), x, y, { id: `grp:${u.id}`, tip: r?.name ?? '', w: 45, h: 45, onClick: () => pc.host.select([u.id]) });
    if (r?.hp) text(pc, String(u.hp), x + 35, y, { w: 30, h: 45, align: 1, valign: 5, color: hpColor(u.hp, r.hp) });
  };
  // Classic: the 12 portraits of the original (a selection never holds more)
  if (pc.world.edition !== 'enhanced') {
    pc.sel.slice(0, 12).forEach((u, i) => cell(u, (i % 3) * 60, GROUP_Y + Math.floor(i / 3) * GROUP_ROW));
    return;
  }
  // Enhanced (R4): every selected unit; the rows that fit are shown as in the original, more rows
  // scroll by whole rows with the iron scrollbar at the right edge and the mouse wheel
  const vis = Math.max(1, Math.floor((pc.h - GROUP_Y) / GROUP_ROW));
  const rows = Math.ceil(pc.sel.length / 3), maxScroll = Math.max(0, rows - vis);
  const hud = pc.hud;
  hud.groupScroll = Math.max(0, Math.min(hud.groupScroll, maxScroll));
  if (!maxScroll) {
    pc.sel.forEach((u, i) => cell(u, (i % 3) * 60, GROUP_Y + Math.floor(i / 3) * GROUP_ROW));
    return;
  }
  const first = hud.groupScroll * 3;
  for (let i = 0; i < vis * 3 && first + i < pc.sel.length; i++) {
    cell(pc.sel[first + i], (i % 3) * GROUP_SCROLLED_COL, GROUP_Y + Math.floor(i / 3) * GROUP_ROW);
  }
  groupScrollbar(pc, GROUP_Y, vis * GROUP_ROW, maxScroll);
}

/**
 * The scrolled group page's scrollbar (enhanced-edition.md R4): the base game's iron rod
 * (`SLIDERFORSCHUNG`, its two ends kept, the rod stretched to the track's height) with the `RING`
 * handle; dragging or clicking the track scrolls by whole rows, the wheel steps one row.
 */
function groupScrollbar(pc: PageCtx, top: number, height: number, maxScroll: number): void {
  const hud = pc.hud, ui = hud.ui!, g = hud.g;
  const rod = ui.get('SLIDERFORSCHUNG'), ring = ui.get('RING');
  const x = pc.x0 + GROUP_TRACK_X, y0 = pc.y0 + top;
  if (rod) {
    const cap = Math.min(24, rod.height >> 1), mid = rod.height - 2 * cap;
    g.drawImage(rod, 0, 0, rod.width, cap, x, y0, rod.width, cap);
    g.drawImage(rod, 0, cap, rod.width, mid, x, y0 + cap, rod.width, Math.max(0, height - 2 * cap));
    g.drawImage(rod, 0, rod.height - cap, rod.width, cap, x, y0 + height - cap, rod.width, cap);
  }
  const rs = ring?.height ?? 21, travel = Math.max(1, height - rs);
  const ry = y0 + Math.round((travel * hud.groupScroll) / maxScroll);
  const id = 'grp:scroll';
  if (ring) g.drawImage(hud.tint(ring, hud.isHover(id) ? 'hover' : 'normal'), x, ry);
  hud.addButton({ x, y: y0, w: rod?.width ?? 21, h: height, id, tip: '',
    onDrag: (_px, py) => { hud.groupScroll = Math.max(0, Math.min(maxScroll, Math.round(((py - y0 - rs / 2) * maxScroll) / travel))); } });
  hud.pageWheel = d => { hud.groupScroll = Math.max(0, Math.min(maxScroll, hud.groupScroll + d)); };
}

// ---------------------------------------------------------------- grid pages (5.3)

function buildPage(pc: PageCtx): void {
  header(pc, 'GEBAEUDEBAUEN', pc.hud.str(1));
  const t = pc.world.economy.town(pc.host.currentTown);
  if (!t) return;
  const race = t.race;
  [1, 2, 3].forEach((g, k) => {
    picture(pc, bubble(pc, g), 25 + 50 * k, 35, { id: `bs:${g}`, tip: goodName(pc, g, race), w: 15, h: 15 });
    text(pc, String(t.stock[g]), 40 + 50 * k, 35, { w: 25, h: 15, valign: 4 });
  });
  const items = [...pc.world.rules.values()]
    .filter(r => r.group === race && r.kind === KIND_BUILDING && pc.world.logistics.menuState(t, r.type) >= 0)
    .sort((a, b) => a.slot - b.slot || a.type - b.type);
  grid(pc, items, 10, 55, 2, 50, (r, x, y) => {
    const st = pc.world.logistics.menuState(t, r.type);
    const tip = st === 2 ? pc.hud.str(131) : st === 4 ? pc.hud.str(132) : r.type === 50 ? pc.hud.str(315) : r.name;
    const id = `build:${r.type}`;
    button(pc, pc.hud.portrait(race, r.type), x, y, { id, tip, w: 45, h: 45, disabled: st === 2 || st === 4, off: st === 3,
      onClick: () => pc.host.startPlacing(r.type) });
    if (st === 2) return;
    let k = 0;
    for (let g = 0; g <= 4; g++) {
      if (!r.cost[g]) continue;
      picture(pc, bubble(pc, g), x + 50, y + 15 * k, { id: `bc:${r.type}:${g}`, tip: goodName(pc, g, race), w: 15, h: 15, off: t.stock[g] < r.cost[g] });
      text(pc, String(r.cost[g]), x + 70, y + 15 * k + 1);
      k++;
    }
  });
}

/** what the training page shows for the queue (side-panel.md class 7); a pure function of the page data */
export interface TrainingView {
  /** one entry per queued order: dark (the 0x20 look, still clickable) while no pupil is inside for it */
  slots: { type: number; dark: boolean }[];
  /** slot 0 status: T139 empty, T138 waiting for a pupil, T252 waiting for material, T137 training */
  status: 'empty' | 'pupil' | 'material' | 'training';
  /** T252: one bubble per unit of every required good, in goods order; dark when the stock does not cover it */
  icons: { good: number; dark: boolean }[];
  /** T137: progress x 100 / target, at least 1 once started; 0 before the start */
  percent: number;
}

/**
 * The training page's queue part from its page data (`00456130`): the queued types, the number of
 * units inside the building, whether the first order has started with its progress and target
 * (the new type's HP), the first type's goods and the building's stock.
 */
export function trainingView(queue: readonly number[], inside: number, started: boolean, progress: number, target: number,
  cost: readonly number[], stock: readonly number[]): TrainingView {
  const slots = queue.slice(0, 5).map((type, i) => ({ type, dark: i >= inside }));
  const percent = started ? Math.max(1, Math.trunc((progress * 100) / Math.max(1, target))) : 0;
  const v: TrainingView = { slots, status: 'empty', icons: [], percent };
  if (!queue.length) return v;
  if (inside <= 0) { v.status = 'pupil'; return v; }
  const needs = cost.some(n => n > 0);
  if (!started && needs) {
    v.status = 'material';
    cost.forEach((n, g) => { for (let k = 0; k < n; k++) v.icons.push({ good: g, dark: k >= (stock[g] ?? 0) }); });
    return v;
  }
  v.status = 'training';
  return v;
}

function trainingPage(pc: PageCtx): void {
  const b = pc.sel[0];
  if (!b) return;
  const type = b.oid & 0xffff, race = b.oid >>> 16;
  header(pc, type === 55 ? 'EINHEITENBAUEN' : 'KAEMPFERBAUEN', pc.hud.str(0));
  const t = pc.world.economy.town(b.town);
  const frame = pc.hud.ui!.get('RAHMEN');
  const first = b.queue.length ? pc.world.rules.get(((race << 16) | b.queue[0]) >>> 0) : undefined;
  const stock = Array.from({ length: 9 }, (_, g) => pc.world.logistics.stockOf(b, g));
  const v = trainingView(b.queue, pc.world.logistics.occupants(b).length, !!b.trainStarted, b.trainProgress, first?.hp ?? 1,
    first?.cost ?? [], stock);
  const slots: [number, number][] = [[2, 45], [2, 90], [47, 90], [92, 90], [137, 90]];
  slots.forEach(([x, y], i) => {
    img(pc, frame, x, y);
    const q = v.slots[i];
    if (q) {
      // the portrait and its frame as one command button; a dark slot still cancels on a click (3.1)
      button(pc, pc.hud.portrait(race, q.type), x, y, { id: `tq:${i}`, tip: pc.world.rules.get(((race << 16) | q.type) >>> 0)?.name ?? '', w: 45, h: 45,
        dark: q.dark, onClick: () => pc.host.command({ type: 'untrain', player: pc.host.player, building: b.id, index: i }) });
    }
  });
  if (v.status === 'empty') text(pc, pc.hud.str(139), 50, 45);
  else if (v.status === 'pupil') text(pc, pc.hud.str(138), 50, 45);
  else if (v.status === 'material') {
    text(pc, pc.hud.str(252), 50, 45);
    v.icons.forEach((ic, k) => {
      const bi = bubble(pc, ic.good);
      picture(pc, bi, 50 + 12 * k, 60, { id: `tm:${k}`, tip: goodName(pc, ic.good, race), w: 15, h: 15, dark: ic.dark });
    });
  } else {
    text(pc, pc.hud.str(137), 50, 45);
    text(pc, first?.name ?? '', 50, 65);
    text(pc, `${v.percent}%`, 130, 45, { font: 'dv18pt', w: 62, h: 45, align: 1, valign: 4 });
  }
  sep(pc, 145);
  if (!t) return;
  const units = [...pc.world.rules.values()].filter(r => r.group === race && r.kind === KIND_UNIT && r.madeAt === type)
    .filter(r => !pc.world.economy.players[race]?.disabled.includes(r.type))
    .sort((a, c) => a.slot - c.slot || a.type - c.type);
  grid(pc, units, 10, 155, 2, 50, (r, x, y) => {
    const st = pc.world.logistics.trainState(t, b, r.type);
    const tip = st === 2 ? pc.hud.str(131) : st === 5 ? pc.hud.str(202) : r.name;
    button(pc, pc.hud.portrait(race, r.type), x, y, { id: `train:${r.type}`, tip, w: 45, h: 45, disabled: st === 2 || st === 5 || st < 0,
      off: st === 3 || st === 6, onClick: () => pc.host.command({ type: 'train', player: pc.host.player, building: b.id, unit: r.type }) });
    if (st === 2) return;
    const gold = pc.hud.ui!.get('GOLD');
    picture(pc, gold, x + 45, y, { id: `tc:${r.type}`, tip: pc.hud.str(141), w: 15, h: 13 });
    text(pc, String(r.money), x + 62, y);
    let k = 1;
    r.cost.forEach((n, g) => {
      if (!n) return;
      picture(pc, bubble(pc, g), x + 45, y + 15 * k, { id: `tg:${r.type}:${g}`, tip: goodName(pc, g, race), w: 15, h: 15, off: t.stock[g] < n });
      text(pc, String(n), x + 62, y + 15 * k + 1);
      k++;
    });
  });
}

/** select the next object of a type (cycling) and centre on it */
function cycle(pc: PageCtx, key: string, list: Entity[], selectIt: boolean): void {
  if (!list.length) return;
  const i = ((pc.hud.pageState[key] ?? -1) + 1) % list.length;
  pc.hud.pageState[key] = i;
  const e = list[i];
  pc.host.centerOn(Math.floor(e.x / 256), Math.floor(e.y / 256));
  if (selectIt) pc.host.select([e.id]);
}

/** a transport ship's passengers (BEWOHNER, T329 "An Bord"; addon.md 5.6): click = send that type out */
function passengersPage(pc: PageCtx, ship: Entity): void {
  header(pc, 'BEWOHNER', pc.hud.str(329));
  const w = pc.world, cap = Math.max(0, ruleOf(pc, ship)?.garrison ?? 0);
  text(pc, `${ship.passengers.length}/${cap}`, 150, 10, { font: 'dv10pt', w: 35, align: 2 });
  grid(pc, passengerTypes(w, ship), 10, 45, 3, 50, ({ oid, count }, x, y) => {
    const name = w.rules.get(oid)?.name ?? '';
    button(pc, pc.hud.portrait(oid >>> 16, oid & 0xffff), x, y, { id: `aboard:${oid}`, tip: pc.hud.str(249, name), w: 45, h: 45,
      onClick: () => pc.host.command({ type: 'unload', player: pc.host.player, ship: ship.id, unit: oid & 0xffff }) });
    text(pc, String(count), x + 40, y + 35);
  });
}

function inhabitantsPage(pc: PageCtx): void {
  if (pc.sel.length === 1 && isTransport(pc.world, pc.sel[0])) return passengersPage(pc, pc.sel[0]);
  const b = pc.sel.length === 1 && pc.sel[0].kind === KIND_BUILDING ? pc.sel[0] : null;
  header(pc, 'BEWOHNER', pc.hud.str(b ? 38 : 39));
  const w = pc.world;
  if (b) {
    // the building's occupant list, counted by unit type; a unit of another race counts under the
    // viewer's race's type (side-panel.md class 9, building mode). Left click = command 0x3A
    // "send out" that type (units-and-jobs.md 4.11); right / double click: nothing.
    const race = pc.host.player;
    const inside = w.logistics.occupants(b);
    const oidOf = (type: number) => ((race << 16) | type) >>> 0;
    const types = [...new Set(inside.map(u => u.oid & 0xffff))]
      .sort((a, c) => (w.rules.get(oidOf(a))?.slot ?? 0) - (w.rules.get(oidOf(c))?.slot ?? 0));
    grid(pc, types, 10, 45, 3, 50, (type, x, y) => {
      const oid = oidOf(type);
      const name = w.rules.get(oid)?.name ?? '';
      // T312 "Diplomatische Beziehungen abbrechen" for the diplomat (type 13), else T249 "%s aus Gebäude schicken"
      const tip = type === 13 ? pc.hud.str(312) : pc.hud.str(249, name);
      button(pc, pc.hud.portrait(race, type), x, y, { id: `in:${oid}`, tip, w: 45, h: 45,
        onClick: () => pc.host.command({ type: 'sendOut', player: pc.host.player, building: b.id, unit: type }) });
      text(pc, String(inside.filter(u => (u.oid & 0xffff) === type).length), x + 40, y + 35);
    });
    return;
  }
  const t = w.economy.town(pc.host.currentTown);
  if (!t) return;
  const units = w.entities.filter(u => u.kind === KIND_UNIT && u.town === t.id);
  const free = units.filter(u => (u.oid & 0xffff) === 9 && !u.job && u.inside < 0).length;
  // the counts are `%5d` labels at a point with align right: they start 1 px after x (5.3 class 9)
  text(pc, pc.hud.str(40), 8, 40); text(pc, d5(t.population), 65, 40, { align: 2 });
  text(pc, pc.hud.str(307), 95, 40); text(pc, d5(free), 155, 40, { align: 2 });
  const types = [...new Set(units.map(u => u.oid))].sort((a, c) => (w.rules.get(a)?.slot ?? 0) - (w.rules.get(c)?.slot ?? 0));
  grid(pc, types, 10, 60, 3, 50, (oid, x, y) => {
    const of = units.filter(u => u.oid === oid);
    const name = w.rules.get(oid)?.name ?? '';
    button(pc, pc.hud.portrait(oid >>> 16, oid & 0xffff), x, y, { id: `ty:${oid}`, tip: pc.hud.str(250, name), w: 45, h: 45,
      onClick: () => cycle(pc, `u${oid}`, of.filter(u => u.inside < 0), true), onRight: () => cycle(pc, `u${oid}`, of.filter(u => u.inside < 0), false) });
    text(pc, String(of.length), x + 40, y + 35);
  });
}

function buildingsPage(pc: PageCtx): void {
  header(pc, 'GEBAEUDEINFO', pc.hud.str(41));
  const w = pc.world, t = w.economy.town(pc.host.currentTown);
  if (!t) return;
  const bs = w.entities.filter(e => e.kind === KIND_BUILDING && e.town === t.id);
  // `%5d` point labels with align right, as on the inhabitants page (5.3 class 18)
  text(pc, pc.hud.str(42), 8, 40); text(pc, d5(bs.filter(b => b.complete).length), 55, 40, { align: 2 });
  text(pc, pc.hud.str(43), 100, 40); text(pc, d5(bs.filter(b => !b.complete).length), 155, 40, { align: 2 });
  const types = [...new Set(bs.map(b => b.oid))].sort((a, c) => (w.rules.get(a)?.slot ?? 0) - (w.rules.get(c)?.slot ?? 0));
  grid(pc, types, 10, 55, 3, 50, (oid, x, y) => {
    const of = bs.filter(b => b.oid === oid);
    button(pc, pc.hud.portrait(oid >>> 16, oid & 0xffff), x, y, { id: `bt:${oid}`, tip: w.rules.get(oid)?.name ?? '', w: 45, h: 45,
      onClick: () => cycle(pc, `b${oid}`, of, true), onRight: () => cycle(pc, `b${oid}`, of, false) });
    text(pc, String(of.length), x + 45, y + 35);
  });
}

// ---------------------------------------------------------------- town pages (5.4)

function financePage(pc: PageCtx): void {
  header(pc, 'STADTSTATISTIK', pc.hud.str(10));
  const t = townOf(pc);
  if (!t) return;
  // fresh figures; a spending row that is not being spent (research: no project running) shows
  // the slider amount in parentheses and 0, and stays out of the balance (side-panel.md 5.4)
  const f = pc.world.economy.financeView(t);
  const rows: [number, number, number, boolean][] = [
    [50, 12, f.income, true], [65, 13, f.motivation, f.motivationSpent], [80, 14, f.research, f.researchSpent], [95, 15, f.overheads, true],
  ];
  // values `%5d` at x 150 and bracketed amounts at x 110, labels at a point with align right: they
  // start 1 px after x and the padding lines the digits up (side-panel.md 5.4 class 3)
  for (const [y, s, v, spent] of rows) {
    text(pc, pc.hud.str(s), 5, y);
    if (!spent && v !== 0) text(pc, `(${d5(v)})`, 110, y, { align: 2 });
    text(pc, d5(spent ? v : 0), 150, y, { align: 2 });
  }
  const bal = f.income - (f.motivationSpent ? f.motivation : 0) - (f.researchSpent ? f.research : 0) - f.overheads;
  text(pc, pc.hud.str(16), 5, 110);
  if (!f.motivationSpent || !f.researchSpent) {
    const full = f.income - f.motivation - f.research - f.overheads;
    text(pc, `(${d5(full, true)})`, 110, 110, { align: 2 });
  }
  // `%+5d`: the balance always carries its sign (side-panel.md 5.4 class 3)
  text(pc, d5(bal, true), 150, 110, { align: 2, color: bal < 0 ? RED : GREEN });
  sep(pc, 130);
  img(pc, pc.hud.ui!.get('KOSTEN'), 2, 135);
  text(pc, pc.hud.str(128), 35, 135, { font: 'dv10pt', w: 157, h: 30, valign: 4 });
  const send = (m: number, r: number) => {
    if (m + r > 100) { if (m !== t.motivationPct) r = 100 - m; else m = 100 - r; }
    if (m !== t.motivationPct || r !== t.researchPct) pc.host.command({ type: 'sliders', player: pc.host.player, town: t.id, motivation: m, research: r });
  };
  // captions centred in (5,170)-(192,185) / (5,210)-(192,225), bars at (20,185) / (20,225), the
  // `%d%%` values in (150,185)-(192,195) / (150,225)-(192,235) (side-panel.md 5.4 class 3).
  // Captions centre / top, values left / top; quirk: the 11-row value box clips without its last
  // row, so the digits lose their bottom pixel row, as in the original.
  text(pc, pc.hud.str(11), 5, 170, { w: 187, h: 15, align: 1 });
  slider(pc, 'fin:mot', 20, 185, t.motivationPct, v => send(v, t.researchPct));
  text(pc, `${t.motivationPct}%`, 150, 185, { w: 42, h: 10 });
  text(pc, pc.hud.str(17), 5, 210, { w: 187, h: 15, align: 1 });
  slider(pc, 'fin:res', 20, 225, t.researchPct, v => send(t.motivationPct, v));
  text(pc, `${t.researchPct}%`, 150, 225, { w: 42, h: 10 });
}

/**
 * C's `%5.1f` of a non-negative value: one decimal, padded with spaces to 5 characters (wider
 * values keep all their digits). The needs page's values are never an exact tie at the second
 * decimal (population x 0.2, and halves of whole numbers), so the tie rule does not matter here.
 */
export function f51(v: number): string { return v.toFixed(1).padStart(5); }

/**
 * The needs page's three explanation texts as tdb numbers (side-panel.md class 8, economy.md 5.7):
 * the growth line and the condition line, both chosen by happiness, and the food line by food%.
 * Classic copies the original's swapped labels (h < 50 -> T210, 50..79 -> T211; h < 30 -> T213,
 * 30..49 -> T214; food% below 100 -> T216, T217 never); the Enhanced Edition shows them in their
 * meaningful order (enhanced-edition.md D1; display only).
 */
export function needsExplanations(happiness: number, foodPct: number, edition: Edition | undefined): [number, number, number] {
  const h = happiness;
  if (edition === 'enhanced') {
    return [h >= 80 ? 209 : h < 50 ? 211 : 210, h >= 50 ? 212 : h < 30 ? 214 : 213, foodPct >= 100 ? 215 : foodPct >= 50 ? 216 : 217];
  }
  return [h >= 80 ? 209 : h < 50 ? 210 : 211, h >= 50 ? 212 : h < 30 ? 213 : 214, foodPct >= 100 ? 215 : 216];
}

/**
 * The wish icons of the needs page (economy.md 5.7, side-panel.md class 8): the original walks its
 * open-needs set in ascending number order, a luxury numbered by its good id 6..8 and a building
 * need by its type 37..61, so the luxuries come first; only the first four get an icon. `Town.open`
 * stores a luxury as 1000 + good (luxuries last), so the panel sorts a copy by the original's key.
 */
export function needWishes(open: readonly number[]): number[] {
  const key = (o: number) => (o >= 1000 ? o - 1000 : o);
  return [...open].sort((a, b) => key(a) - key(b)).slice(0, 4);
}

function needsPage(pc: PageCtx): void {
  header(pc, 'MOTIVATION', pc.hud.str(27));
  const t = townOf(pc);
  if (!t) return;
  const h = t.happiness;
  // summary sentence in (5,40)-(190,80), explanations wrapped across x 40..190 (side-panel.md 5.4 class 8)
  wrapped(pc, pc.hud.str(34 - Math.trunc(h / 20)), 5, 40, 185, 40, h >= 100 ? GREEN : RED);
  // caption and value are two point labels, caption at (40,y), value at (140,y), pale yellow,
  // left / top; the value brings its own colon. A long caption runs into the value and they are
  // simply drawn over each other, as in the original.
  const pair = (y: number, cap: string, value: string) => {
    text(pc, cap, 40, y, { color: YELLOW });
    text(pc, value, 140, y, { color: YELLOW });
  };
  // the explanation: wrapped white text in (40,ey)-(190,ey+40), 15 px below its block's last
  // caption: (40,70)-(190,110), (40,112)-(190,152), (40,169)-(190,209)
  const block = (y: number, icon: HTMLCanvasElement | undefined, cap: string, value: string, expl: string, ey: number) => {
    img(pc, icon, 5, y, 30, 30);
    pair(y, cap, value);
    wrapped(pc, expl, 40, ey, 150, 40);
  };
  const [growth, condition, food] = needsExplanations(h, t.foodPct, pc.world.edition);
  block(55, pc.hud.ui!.get('BEWOHNER'), pc.hud.str(206), `: ${t.crime}%`, pc.hud.str(growth), 70);
  block(97, pc.hud.ui!.get('GEBAEUDEINFO'), pc.hud.str(207), `: ${t.condition}%`, pc.hud.str(condition), 112);
  // T28 "Nahrungsverbrauch": population x 0.2 (f32), the food eaten per round; T193 the food
  // produced per round (town +0x70, our `foodRate`)
  block(139, goodIcon(pc, 4), pc.hud.str(28), `: ${f51(Math.fround(t.population * Math.fround(0.2)))}`, pc.hud.str(food), 169);
  pair(154, pc.hud.str(193), `: ${f51(t.foodRate)}`);
  // T35 a point label at (5,196), left / middle (middle = offset 0 for a point label)
  text(pc, pc.hud.str(35), 5, 196, { valign: 4 });
  // the wishes in one row without wrap, at most four (`needWishes`): the pen starts at x 5 and
  // moves 45 per icon; a building's picture at (x,206), a good's icon at (x+7,213)
  let x = 5;
  for (const need of needWishes(t.open)) {
    if (need >= 1000) button(pc, goodIcon(pc, need - 1000), x + 7, 213, { id: `need:${need}`, tip: goodName(pc, need - 1000, t.race), w: 30, h: 30 });
    else button(pc, pc.hud.portrait(t.race, need), x, 206, { id: `need:${need}`, tip: pc.world.rules.get(((t.race << 16) | need) >>> 0)?.name ?? '', w: 45, h: 45 });
    x += 45;
  }
  // no icon drawn: `FESTABHALTEN` at (5,206) and T136 in (45,206)-(190,236), left / middle
  if (x === 5) {
    img(pc, pc.hud.ui!.get('FESTABHALTEN'), 5, 206);
    text(pc, pc.hud.str(136), 45, 206, { w: 145, h: 30, valign: 4 });
  }
}

function stockPage(pc: PageCtx): void {
  header(pc, 'ROHSTOFFE', pc.hud.str(37));
  const t = townOf(pc);
  if (!t) return;
  text(pc, pc.hud.str(130, t.capacity), 5, 45);
  for (let g = 0; g < 9; g++) {
    const s = pc.world.rules.get(((GOODS_GROUP << 16) | g) >>> 0)?.slot ?? g;
    const x = 5 + 60 * Math.floor(s / 3), y = 65 + 30 * (s % 3);
    button(pc, goodIcon(pc, g), x, y, { id: `stock:${g}`, tip: goodName(pc, g, t.race), w: 30, h: 30 });
    text(pc, String(t.stock[g]), x + 35, y, { h: 30, valign: 5 });
  }
  sep(pc, 160);
  wrapped(pc, pc.hud.str(223 + t.race), 5, 170, 180, 30);   // in (5,170)-(185,200) (5.4 class 10)
  // "1x" and "=2x" are rect statics in (5,200)-(35,230) and (65,200)-(95,230), centre / middle
  text(pc, '1x', 5, 200, { w: 30, h: 30, align: 1, valign: 4 });
  img(pc, goodIcon(pc, 0), 35, 200, 30, 30);
  text(pc, `=${cropFood(pc.world.edition)}x`, 65, 200, { w: 30, h: 30, align: 1, valign: 4 });   // Enhanced: =4x in the same box (enhanced-edition.md R3)
  img(pc, goodIcon(pc, 4), 95, 200, 30, 30);
  // the ring is the town's standing conversion share (economy.md 7): moving it sends the new value
  // at once (`0041b7a0`), and every later crop delivery is converted by it; UMWANDELN converts that
  // share of the stock now (command value 0xFF). Bar at (5,225); the share `%3d%%` in the box
  // (110,227)-(140,242), right / top; the button at (145,215), never shown disabled, not even with
  // no raw material in stock (side-panel.md class 10)
  const pct = t.cropPct ?? 0;
  slider(pc, 'conv', 5, 225, pct, v => { if (v !== t.cropPct) pc.host.command({ type: 'convert', player: pc.host.player, town: t.id, percent: v }); });
  text(pc, `${String(pct).padStart(3)}%`, 110, 227, { w: 30, h: 15, align: 2 });
  button(pc, 'UMWANDELN', 145, 215, { id: 'convert', tip: pc.hud.str(182 + t.race),
    onClick: () => pc.host.command({ type: 'convert', player: pc.host.player, town: t.id, percent: CONVERT_NOW }) });
}

/**
 * The research page (side-panel.md 5.4 class 4): the dialog state of research-panel.ts, fed with
 * the page data of the shown laboratory's town at every redraw. The selection S is the program-wide
 * `pageState.inv`; the dialog object lives in `Hud.researchDialog` while research pages follow.
 * Enhanced Edition (enhanced-edition.md D2): a fresh dialog for each change of the town
 * (`Hud.researchTown`), a list that follows the nation's state, the real price.
 */
function researchPage(pc: PageCtx): void {
  header(pc, 'FORSCHUNG', pc.hud.str(17));
  const t = townOf(pc);
  if (!t) return;
  const w = pc.world, p = w.economy.players[t.race];
  const inv = pc.host.data.inventions[t.race] ?? [];
  if (!p) return;
  const data: ResearchPageData = {
    project: t.research,
    percent: t.research >= 0 ? Math.trunc((p.progress[t.research] * 100) / Math.max(1, p.costs[t.research])) : 0,
    library: w.economy.firstActive(t, LIBRARY),
  };
  const sel: ResearchSelection = {
    get value() { return pc.hud.pageState.inv ?? -1; },
    set value(v: number) { pc.hud.pageState.inv = v; },
  };
  const dlg = pc.hud.researchDialog = researchDialogFor(pc.hud.researchDialog, t.id, pc.hud.researchTown, sel, w.edition);
  pc.hud.researchTown = t.id;
  const prereq = p.costs.map((_, i) => inv[i]?.prerequisites ?? []);
  dlg.feed(data, sel, () => researchRows(p.costs, p.progress, p.started, prereq));
  if (dlg.rebuilt) { dlg.rebuilt = false; pc.hud.pageState['inv:scroll'] = 0; }
  text(pc, pc.hud.str(18), 0, 39, { font: 'dv10pt', w: 192, align: 1, color: RED });
  const line = researchLine(data);
  if (line === 'running') {
    text(pc, inv[data.project]?.name ?? '', 10, 57);
    text(pc, `${data.percent}%`, 154, 57);
  } else if (line === 'finished') text(pc, pc.hud.str(21), 5, 57);
  else text(pc, pc.hud.str(22), 10, 57);
  sep(pc, 74);
  button(pc, 'FORSCHUNGEIN', 10, 79, { id: 'r:start', tip: pc.hud.str(19), disabled: !dlg.startEnabled,
    onClick: () => {
      const i = dlg.start();
      if (i !== null && i >= 0) pc.host.command({ type: 'research', player: pc.host.player, town: t.id, invention: i });
    } });
  button(pc, 'FORSCHUNGSTOP', 40, 79, { id: 'r:stop', tip: pc.hud.str(20), disabled: !dlg.stopEnabled,
    onClick: () => {
      const s = dlg.stop(sel);
      if (s !== null) pc.host.command({ type: 'research', player: pc.host.player, town: t.id, invention: -1, selected: s });
    } });
  listBox(pc, 441 - pc.y0 + 0, dlg.rows.map(i => ({ key: i, text: pc.hud.str(23, inv[i]?.name ?? '', researchPrice(p.costs[i], data.library, w.edition)) })), 'inv',
    { marked: dlg.marked, onPick: key => dlg.choose(key, sel) });
  const d = inv[dlg.shown];
  if (d) wrapped(pc, d.description, 5, 182, 177, 80);
}

function historyPage(pc: PageCtx): void {
  header(pc, 'HISTORY', pc.hud.str(24));
  const t = townOf(pc);
  if (!t) return;
  const w = pc.world, p = w.economy.players[t.race];
  const inv = pc.host.data.inventions[t.race] ?? [];
  if (!p) return;
  const done = inv.filter(i => w.economy.researched(p, i.index));
  text(pc, pc.hud.str(25), 10, 44);
  text(pc, pc.hud.str(26, done.length), 100, 44);
  listBox(pc, 401 - pc.y0, done.map(i => ({ key: i.index, text: i.name })), 'hist');
  const d = inv[pc.hud.pageState.hist ?? -1];
  if (d) wrapped(pc, d.description, 5, 145, 177, 110);
}

/**
 * LISTBOX sprite with selectable rows (research lists) at page y. The marked row is
 * `pageState[stateKey]` and a click stores the row there, unless `opts` gives the marked row and
 * the click's own handler (the research dialog keeps both itself).
 */
function listBox(pc: PageCtx, y: number, rows: { key: number; text: string }[], stateKey: string,
  opts: { marked?: number; onPick?: (key: number) => void } = {}): void {
  const marked = opts.onPick ? opts.marked ?? -1 : pc.hud.pageState[stateKey];
  const pick = opts.onPick ?? ((key: number) => { pc.hud.pageState[stateKey] = key; });
  const box = pc.hud.ui!.get('LISTBOX');
  img(pc, box, -3, y);
  const fo = f(pc, 'dv7pts2');
  // line spacing 1.0: 14-px rows, 3 visible (5.4 classes 4 and 5, front-end.md 1.4)
  const lh = listLineHeight(fo.height, 1.0);
  const visible = 3;
  const scrollKey = stateKey + ':scroll';
  const sc = Math.max(0, Math.min(pc.hud.pageState[scrollKey] ?? 0, rows.length - visible));
  for (let i = 0; i < visible && sc + i < rows.length; i++) {
    const r = rows[sc + i];
    const ry = y + 14 + i * lh;
    const id = `${stateKey}:${r.key}`;
    const color = marked === r.key ? '#ffff00' : pc.hud.isHover(id) ? RED : WHITE;
    let s = r.text;
    while (fo.measure(s) > 146 && s.length > 3) s = s.slice(0, -2) + '.';
    fo.draw(pc.hud.g, s, pc.x0 + 5, pc.y0 + ry, color);
    pc.hud.addButton({ x: pc.x0 + 5, y: pc.y0 + ry, w: 146, h: lh, id, tip: r.text, onClick: () => pick(r.key) });
  }
  if (sc > 0) button(pc, 'SIDE_PFEILOBEN', 160, y + 10, { id: `${stateKey}:up`, tip: '', onClick: () => { pc.hud.pageState[scrollKey] = sc - 1; } });
  if (sc + visible < rows.length) button(pc, 'SIDE_PFEILUNTEN', 160, y + 52, { id: `${stateKey}:down`, tip: '', onClick: () => { pc.hud.pageState[scrollKey] = sc + 1; } });
}

// ---------------------------------------------------------------- building pages (5.5)

function productionPage(pc: PageCtx): void {
  const b = pc.sel[0];
  if (!b) return;
  header(pc, 'PRODUKTION', pc.hud.str(58));
  const r = ruleOf(pc, b), race = b.oid >>> 16;
  if (!r || r.product < 0) return;
  const inputs = pc.world.rules.get(((GOODS_GROUP << 16) | r.product) >>> 0)?.cost ?? [];
  let x = 10;
  inputs.forEach((n, g) => {
    if (!n) return;
    text(pc, `${n}x`, x, 50, { h: 30, valign: 4 });
    button(pc, goodIcon(pc, g), x + 20, 50, { id: `pi:${g}`, tip: goodName(pc, g, race), w: 30, h: 30 });
    x += 60;
  });
  sep(pc, 85);
  img(pc, pc.hud.ui!.get('RAHMEN'), 10, 110);
  img(pc, goodIcon(pc, r.product), 17, 117, 30, 30);
  const o = b.order;
  const pct = o && o.counter > 0 ? (10 - o.counter) * 10 : 0;
  text(pc, `${pct}%`, 100, 110, { font: 'dv18pt', w: 70, h: 45, align: 1, valign: 4 });
  sep(pc, 170);
  text(pc, pc.hud.str(59), 0, 180, { font: 'dv10pt', w: 192, align: 1 });
  x = 10;
  const shown = [...inputs.map((n, g) => (n ? g : -1)).filter(g => g >= 0), r.product];
  for (const g of shown) {
    button(pc, goodIcon(pc, g), x, 205, { id: `ps:${g}`, tip: goodName(pc, g, race), w: 30, h: 30 });
    text(pc, String(b.local[g]), x + 32, 205, { h: 30, valign: 4 });
    x += 55;
  }
}

