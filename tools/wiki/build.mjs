// Builds the player wiki as a static site (zero dependencies, no game files needed):
//
//   node tools/wiki/build.mjs [output folder]      default: out/wiki
//
// Reads wiki/ (facts, texts, pages, pictures, theme) and takes the other pictures it uses from hd/.
// One tree per language (en/, de/, fr/) with the same file names, so changing the language only
// changes the folder. All links are relative: the site works under any path (GitHub Pages serves
// it below /OpenAlienNations/). Missing texts in any language stop the build.

import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync, rmSync, readdirSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
// the computer players' numbers come from the engine itself, so a retune shows up with the next build
import { PROFILES } from '../../src/engine/ai.ts';
import { GANG_FACTOR } from '../../src/engine/ai-town.ts';
import { PERSONA, DIFFICULTY, withLevel, minArmy } from '../../src/engine/ai-plus/military.ts';
import { opinionTarget, desiredState, MIN_CHANGE, MIN_PEACE } from '../../src/engine/ai-plus/diplomacy.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = process.argv[2] ?? join(root, 'out/wiki');
const read = f => readFileSync(join(root, f), 'utf8');
const rules = JSON.parse(read('wiki/data/rules.json'));
const REPO = 'https://github.com/TKNLG/OpenAlienNations';
const LANGS = ['en', 'de', 'fr'];
const TEXT = Object.fromEntries(LANGS.map(l => [l, JSON.parse(read(`wiki/i18n/${l}.json`))]));

// every language must have the same keys (lists may differ in length only by mistake: checked too)
const shape = (v, p = '') => Array.isArray(v) ? [`${p}[${v.length}]`] : v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => shape(x, `${p}/${k}`)) : [p];
for (const l of LANGS) {
  const a = new Set(shape(TEXT.en)), b = new Set(shape(TEXT[l]));
  const diff = [...a].filter(k => !b.has(k)).concat([...b].filter(k => !a.has(k)));
  if (diff.length) throw new Error(`texts ${l}: ${diff.join(', ')}`);
}
const mdFiles = l => readdirSync(join(root, 'wiki/pages', l)).filter(n => n.endsWith('.md')).sort().join();
for (const l of LANGS) if (mdFiles(l) !== mdFiles('en')) throw new Error(`pages of ${l} differ: ${mdFiles(l)}`);

const NATIONS = [{ key: 'amazons', hd: 'amazons' }, { key: 'pimmons', hd: 'pimons' }, { key: 'sajiki', hd: 'sajiki' }];
// wherever the nations stand side by side: Pimmons, Amazons, Sajiki (NATIONS itself is in the game's race order)
const RACES = [1, 0, 2];
const SIDE_BY_SIDE = RACES.map(x => [NATIONS[x], x]);
const GOOD_SPRITE = ['GRUND', 'HOLZ', 'STEIN', 'EISEN', 'NAHRUNG', 'WAFFEN', 'SCHOKO', 'SCHNAPS', 'MADEN'];

// ---- one page per role: units and buildings share a page only when they have the same number
// AND the same place of training (the crossbow woman has no counterpart in other nations)
const PRICE = 4; // gold per point of an invention's cost (docs/game/economy.md 4.4): the price the game shows
const SLUG = {
  9: 'transporter', 10: 'founder', 11: 'builder', 12: 'criminal', 13: 'diplomat', 14: 'grower', 15: 'entertainer', 16: 'luxury-maker', 17: 'hunter', 18: 'keeper', 19: 'woodcutter',
  20: 'news-seller', 21: 'police-officer', 22: 'priest', 23: 'scholar', 24: 'scout', 25: 'armorer', 26: 'saboteur', 27: 'stonecutter', 28: 'merchant', 29: 'archer', 30: 'elite-fighter',
  31: 'fighter', 32: 'second-magic-unit', 33: 'first-magic-unit', 34: 'first-heavy-unit', 35: 'second-heavy-unit', '36@39': 'crossbow-woman', '36@43': 'living-bomb',
  37: 'small-house', 38: 'large-house', 39: 'barracks', 40: 'town-hall', 41: 'storehouse', 42: 'embassy', 43: 'heavy-unit-building', 44: 'luxury-building', 45: 'farm', 46: 'laboratory',
  47: 'library', 48: 'market', 49: 'bank', 50: 'mine', 51: 'news-building', 52: 'small-out-post', 53: 'large-out-post', 54: 'police-building', 55: 'school', 56: 'magic-building',
  57: 'entertainment-building', 58: 'tavern', 59: 'temple', 60: 'look-out-tower', 61: 'weapon-smith',
};
const obj = new Map(rules.objects.map(o => [`${o.race}:${o.type}`, o]));
const of = (race, type) => obj.get(`${race}:${type}`);
const pages0 = new Map();
for (const o of rules.objects) {
  const madeAt = o.kind === 'unit' ? o.madeAt : 0;
  const k = `${o.type}@${madeAt}`;
  const split = new Set(RACES.map(r => of(r, o.type)?.madeAt).filter(x => x !== undefined)).size > 1 && o.kind === 'unit';
  const id = split ? k : String(o.type);
  if (!pages0.has(id)) pages0.set(id, { id, kind: o.kind, type: o.type, races: [], split });
  pages0.get(id).races.push(o.race);
}
for (const p of pages0.values()) p.races.sort((a, b) => RACES.indexOf(a) - RACES.indexOf(b));
const roleOf = (race, type) => {
  const o = of(race, type);
  return pages0.get(o.kind === 'unit' && pages0.has(`${type}@${o.madeAt}`) ? `${type}@${o.madeAt}` : String(type));
};
for (const p of pages0.values()) if (!SLUG[p.id]) throw new Error(`no page name for ${p.id}`);

const GROUPS = {
  buildings: [['homes', [37, 38, 40, 41]], ['work', [45, 44, 50, 61, 48, 49]], ['learn', [55, 46, 47, 39, 56, 43]], ['wish', [58, 51, 54, 59, 57]], ['land', [52, 53, 60, 42]]],
  units: [['town', [9, 10, 11, 12]], ['gather', [19, 27, 17, 14, 16, 25, 28]], ['service', [23, 24, 13, 18, 20, 21, 22, 15]], ['fight', [29, 31, 30, '36@39', 33, 32, 34, 35, '36@43', 26]]],
};

// the numbers that stand in running text (facts the sentences rely on): stop if the data changes
const need = (cond, what) => { if (!cond) throw new Error('text no longer true: ' + what); };
need(of(0, 17).weapon.range === 5 && of(0, 17).weapon.hit === 70 && of(1, 17).weapon.hit === 100, 'huntress');
need([34, 35].every(t => of(0, t).weapon.range === 8 && of(0, t).weapon.kind === 2) && of(1, 35).weapon.kind === 1 && of(2, 35).weapon.kind === 1, 'second heavy unit');
need([1, 2].every(r => of(r, 36).weapon.kind === 4 && of(r, 36).madeAt === 43) && of(0, 36).madeAt === 39 && of(0, 36).weapon.range === 8, 'crossbow woman');
need(RACES.every(r => of(r, 29).weapon.range === 6), 'archer range');
// docs/game/combat.md 6.1: the Sajiki casters have the two Pimmon spells crossed over
const spell = o => `${o.weapon.min}-${o.weapon.max}/${o.weapon.cooldown}`;
need(RACES.every(r => of(r, 33).invention === 23 && of(r, 32).invention === 27) && rules.inventions[2][27].needs.includes(23)
  && [0, 1].every(r => of(r, 32).weapon.max > of(r, 33).weapon.max)
  && spell(of(2, 33)) === spell(of(1, 32)) && spell(of(2, 32)) === spell(of(1, 33))
  && of(2, 32).money > of(2, 33).money && of(2, 32).hp > of(2, 33).hp, 'Sajiki casters: the second one has the weak spell');
const unitsOf = rules.objects.filter(o => o.kind === 'unit'), buildingsOf = rules.objects.filter(o => o.kind === 'building');
need(unitsOf.every(o => o.type === 24 || o.sight < of(0, 24).sight), 'scout sees further than anyone');
need(RACES.every(r => of(r, 30).weapon.kind === 1 && of(r, 31).weapon.kind === 1 && of(r, 30).hp > of(r, 31).hp && of(r, 30).weapon.max > of(r, 31).weapon.max), 'stronger melee fighter of the barracks');
need(RACES.every(r => buildingsOf.filter(o => o.race === r).every(o => o.money <= of(r, 57).money)), 'no building costs more to run');
const same = (type, f, v) => RACES.every(r => of(r, type) && f(of(r, type)) === v);
need(same(29, o => o.hp, 100) && same(31, o => o.hp, 150) && same(12, o => o.hp, 50), 'experience: archer, sword fighter, criminal');
need(RACES.every(r => unitsOf.filter(o => o.race === r && [39, 43, 56].includes(o.madeAt)).every(o => o.type === 26 || (o.type >= 29 && o.type <= 36))), 'experience: the soldiers are the units of the barracks, the magic and the heavy-unit building, but for the saboteur');
need(same(37, o => `${o.money}/${o.residents}`, '5/3') && same(38, o => `${o.money}/${o.residents}`, '7/9') && same(49, o => o.money, 50) && same(40, o => o.money, 7), 'finances: houses, bank, town hall');
need(RACES.every(r => rules.inventions[r][0].cost === 15 && rules.inventions[r][3].cost === 20 && rules.inventions[r].reduce((a, i) => a + PRICE * i.cost, 0) === 10428), 'research: look-out tower, farming, everything');
need(rules.inventions[1][13].needs.includes(10) === false && rules.inventions[0][13].needs.includes(10), 'law for the temple');
// computer players (docs/game/ai-diplomacy-trade.md 1.2, 2.4; enhanced-edition.md 2.9, 2.10, 2.12)
need(PROFILES.map(p => `${p.foundPop}/${p.maxTowns}`).join() === '20/4,10/8,30/5,30/5,30/5,30/5', 'computer players: founding');
need(GANG_FACTOR.join() === '4,2,2,4,3,3', 'computer players: woodcutters and stonecutters');
need(same(26, o => o.weapon.max, 600) && same(29, o => o.weapon.max, 20), 'computer players: a saboteur counts as much as 30 archers');
const opinion = f => opinionTarget({ profile: 2, mine: 100, theirs: 100, border: Infinity, grudge: 0, rel: -1, lasted: 0, common: false, crowded: false, ...f }) / 10;
const moves = (f, v, what) => need(opinion(f) - opinion({ profile: f.profile ?? 2 }) === v, 'opinion: ' + what);
moves({ theirs: 49 }, -25, 'half as strong'); moves({ theirs: 79 }, -10, 'a little weaker'); moves({ theirs: 49, profile: 1 }, -40, 'half as strong, opportunist'); moves({ theirs: 201 }, 30, 'twice as strong'); moves({ theirs: 126 }, 15, 'a quarter stronger');
moves({ border: 59 }, -15, 'near'); moves({ border: 79 }, -8, 'fairly near'); moves({ grudge: 1 }, -4, 'attack'); moves({ grudge: 99 }, -60, 'attacks at most'); moves({ grudge: 1, theirs: 126 }, 15 - 2, 'attack by a stronger one'); moves({ crowded: true }, -8, 'crowded'); moves({ common: true }, 15, 'common enemy');
moves({ victory: true }, 30, 'a town taken'); moves({ defeat: true, theirs: 126 }, 35, 'a town lost to a stronger one');
moves({ rel: 1, lasted: 12600 }, 1, 'weary of war'); moves({ rel: 1, lasted: 99999 }, 40, 'weary of war at most'); moves({ rel: 3, lasted: 600 }, 1, 'peace'); moves({ rel: 3, lasted: 99999 }, 25, 'peace at most');
need([-301, -299, 301].map(v => desiredState(v, 1)).join() === '1,2,3' && [-501, 301].map(v => desiredState(v, 2)).join() === '1,3' && [99, -501].map(v => desiredState(v, 3)).join() === '2,1' && MIN_CHANGE === 6000 && MIN_PEACE === 12000, 'opinion: thresholds');

// ---- pictures: copied from hd/ when first used --------------------------------------------------
const used = new Map();
const pic = (rel, as = basename(rel), dir = 'hd') => {
  if (!existsSync(join(root, dir, rel))) throw new Error(`no picture ${dir}/${rel}`);
  used.set(as, join(root, dir, rel));
  return 'art/' + as;
};
const find = (folder, prefix) => {
  const hit = readdirSync(join(root, 'hd/ui', folder)).sort().find(n => n.startsWith(prefix + '.f0.') && !/\.(gold|en)\.webp$/.test(n));
  if (!hit) throw new Error(`no picture ${folder}/${prefix}`);
  return `ui/${folder}/${hit}`;
};
const objPic = o => o.kind === 'building' ? pic(`b-${o.race}-${o.type}.webp`, undefined, 'wiki/art')
  : pic(o.icon);
const artPic = n => pic(n, undefined, 'wiki/art');
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const slug = s => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const STAR = ['', 'ERFAHRUNG3', 'ERFAHRUNG2', 'ERFAHRUNG1']; // bronze, silver, gold
const starPic = n => pic(find('pimons', STAR[n]), `star-${n}.webp`);
// docs/game/combat.md 5.2, 5.3: who earns experience, thresholds in own hit points, damage per star
const EARNS = ['17', '21', '29', '31', '30', '36@39', '33', '32', '34', '35'];
const XP = [0, 2, 6, 18], starred = (d, n) => Math.trunc(d * [100, 125, 150, 200][n] / 100);
// the guides, in this order, with their picture
const GUIDES = [['happiness', 'MOTIVATION'], ['finances', 'KOSTEN'], ['researching', 'FORSCHUNG'], ['experience', 'ERFAHRUNG1'], ['computer-classic', 'KRIEG'], ['computer-enhanced', 'DIPLOMATIE']];
const KIND_W = { 1: 'melee', 2: 'ranged', 3: 'healing', 4: 'bomb' };
const secs = t => (t * 0.1).toFixed(1); // 100 ms per tick at normal speed (docs/game/economy.md 1.2)

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'art'), { recursive: true });
const count = {};

for (const lang of LANGS) {
  const T = TEXT[lang], U = T.ui;
  const fmt = (s, ...a) => s.replace(/\{(\d)\}/g, (_, i) => a[+i]);
  const N = r => T.nations[NATIONS[r].key].name;
  const num = s => lang === 'en' ? s : String(s).replace(/(\d)\.(\d)/g, '$1,$2');
  const name = o => o.names[lang];
  const good = g => rules.goods[g].names[lang];
  // the English game draws the Sajiki luxury good as a lollipop, the German and French ones as a cigar (docs/game/editions.md)
  const goodIcon = (g, race = 1) => g === 8 && lang === 'en'
    ? pic(`ui/pimons/${readdirSync(join(root, 'hd/ui/pimons')).find(n => n.startsWith('RS_MI_MADEN') && n.endsWith('.en.webp'))}`, 'good-8-lollipop.webp')
    : pic(find(NATIONS[g === 0 ? race : 1].hd, `RS_MI_${GOOD_SPRITE[g]}_MS0`), `good-${g}${g === 0 ? '-' + NATIONS[race].key : g === 8 ? '-cigar' : ''}.webp`);
  const search = [], pages = [];
  const pageOf = p => `${p.kind === 'unit' ? 'units' : 'buildings'}/${SLUG[p.id]}.html`;
  const img = (up, src, alt = '', cls = '') => `<img src="${up}../${src}" alt="${esc(alt)}"${cls ? ` class="${cls}"` : ''} loading="lazy">`;
  /** the same thing in all nations; CSS shows the chosen one */
  const perNation = (f, races = RACES) => races.map(r => `<span class="n n-${NATIONS[r].key}">${f(r)}</span>`).join('');
  const goods = (up, list, race) => list.map((v, g) => v ? `<span class="good" title="${esc(good(g))}">${img(up, goodIcon(g, race), good(g))}${v}</span>` : '').join('') || '–';
  const gold = (up, v) => v ? `<span class="good" title="${esc(U.gold)}">${img(up, pic(find('pimons', 'GOLD'), 'gold.webp'), U.gold)}${v}</span>` : '–';
  const link = (up, type, race) => `<a href="${up}${pageOf(roleOf(race, type))}">${esc(name(of(race, type)))}</a>`;
  const linkAll = (up, type) => {
    const races = RACES.filter(r => of(r, type));
    const same = new Set(races.map(r => pageOf(roleOf(r, type)))).size === 1;
    return same ? `<a href="${up}${pageOf(roleOf(races[0], type))}">${perNation(r => esc(name(of(r, type))))}</a>` : perNation(r => link(up, type, r));
  };
  const inv = (up, race, i) => i < 0 ? U.fromStart : `<a href="${up}research.html#${NATIONS[race].key}-${i}">${esc(rules.inventions[race][i].names[lang])}</a>`;
  const invName = (race, i) => esc(rules.inventions[race][i].names[lang]);

  // [[building:58]] (chosen nation) and [[unit:34:0]] (that nation)
  const refs = (s, up) => s.replace(/\[\[star:(\d)\]\]/g, (_, n) => star(up, +n)).replace(/\[\[slider:(\d+)\]\]/g, (_, v) => slider(up, +v)).replace(/\[\[(?:building|unit):(\d+)(?::(\d))?\]\]/g, (_, t, r) => r === undefined ? linkAll(up, +t) : link(up, +t, +r));
  // [[star:1]] bronze .. [[star:3]] gold, [[slider:20]] the finance page's slider at 20 %
  const star = (up, n, text = true) => `<span class="star">${img(up, starPic(n), text ? '' : U['star' + n])}${text ? ` ${esc(U['star' + n])}` : ''}</span>`;
  const slider = (up, v) => `<span class="slider" role="img" aria-label="${v} %"><span class="rail">${perNation(r => img(up, pic(find(NATIONS[r].hd, 'SLIDERHANDEL'), `slider-${NATIONS[r].key}.webp`)))}<span class="ring" style="left:${(8.85 + 62 * v / 100).toFixed(1)}%">${perNation(r => img(up, pic(find(NATIONS[r].hd, 'RING'), `ring-${NATIONS[r].key}.webp`)))}</span></span><b>${v} %</b></span>`;
  const inline = (s, up) => refs(esc(s), up).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
  const A = T.ai, minutes = t => fmt(A.minutes, t / 600), signed = v => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v)}`;
  const grid = (head, rows) => `<div class="scroll"><table><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  // {{name}} alone in a paragraph: a table made from the data
  const TABLES = {
    ranks: up => RACES.map(r => `<div class="n n-${NATIONS[r].key}"><div class="scroll"><table class="ranks"><thead><tr><th>${esc(U.kUnit)}</th><th>${esc(U.noStar)}</th>${[1, 2, 3].map(n => `<th>${star(up, n)}</th>`).join('')}</tr></thead><tbody>${EARNS.map(id => pages0.get(id)).filter(p => p.races.includes(r)).map(p => {
      const o = of(r, p.type), w = o.weapon;
      return `<tr><td>${img(up, objPic(o), '', 'g')} ${link(up, p.type, r)}</td>${[0, 1, 2, 3].map(n => `<td>${starred(w.min, n)}–${starred(w.max, n)}${n ? `<small>&gt; ${XP[n] * o.hp}</small>` : ''}</td>`).join('')}</tr>`;
    }).join('')}</tbody></table></div></div>`).join(''),
    upkeep: up => {
      const all = [...pages0.values()].filter(p => p.kind === 'building');
      for (const p of all) if (new Set(p.races.map(r => of(r, p.type).money)).size > 1) throw new Error('upkeep differs between nations: ' + p.id);
      const cost = p => of(p.races[0], p.type).money;
      return `<div class="scroll"><table><thead><tr><th>${esc(U.upkeep)}</th><th>${esc(U.buildings)}</th></tr></thead><tbody>${[...new Set(all.map(cost))].sort((a, b) => a - b).map(v =>
        `<tr><td>${gold(up, v)}</td><td>${all.filter(p => cost(p) === v).map(p => linkAll(up, p.type)).join(', ')}</td></tr>`).join('')}</tbody></table></div>`;
    },
    // what each fighter adds to the strength the Classic computer players see
    strength: up => RACES.map(r => {
      const all = [...pages0.values()].filter(p => p.kind === 'unit' && p.races.includes(r) && (p.type === 17 || p.type === 26 || (p.type >= 29 && p.type <= 36)));
      const max = p => of(r, p.type).weapon.max;
      return `<div class="n n-${NATIONS[r].key}">${grid([A.adds, U.units], [...new Set(all.map(max))].sort((a, b) => a - b).map(v => [`<b>+ ${v}</b>`, all.filter(p => max(p) === v).map(p => link(up, p.type, r)).join(', ')]))}</div>`;
    }).join(''),
    // from which share of its own strength a Classic computer player wants peace or war (1.2 weights x nation factor)
    peace: () => {
      const share = (w, r) => `${Math.round(w / 10 * [10 / 13, 2 / 3, 1][r])} %`;
      const rows = [[0], [1], [2, 3, 5], [4]];
      for (const g of rows) need(g.every(i => PROFILES[i].w1 === PROFILES[g[0]].w1 && PROFILES[i].w2 === PROFILES[g[0]].w2), 'computer players: weights');
      return grid([A.character, ...RACES.map(N)], rows.map(g => [esc(g.map(i => A.names[i]).join(', ')), ...RACES.map(r => PROFILES[g[0]].w1 === 0 ? esc(A.always) : `${esc(fmt(A.peaceFrom, share(PROFILES[g[0]].w1, r)))}<br>${esc(fmt(A.warBelow, share(PROFILES[g[0]].w2, r)))}`)]));
    },
    missions: () => {
      const cell = (i, isGold) => ['Tutorials', 'Pimmons', 'Amazons', 'Sajikis'].map(c => {
        const list = rules.missions.filter(m => m.campaign === c && m.gold === isGold).map(m => [m, m.computers.filter(([, p]) => p === i).map(([r]) => N(r))]).filter(([, n]) => n.length);
        const campaign = c === 'Tutorials' ? A.tutorials : N(['Amazons', 'Pimmons', 'Sajikis'].indexOf(c));
        return list.length ? `<b>${esc(campaign)}</b> ${list.map(([m, n]) => esc(`${m.number}${m.names[lang] ? ` ${m.names[lang]}` : ''} (${n.join(', ')})`)).join(', ')}` : '';
      }).filter(Boolean).join('<br>') || '–';
      return grid([A.character, A.baseGame, A.goldEdition], [-1, 0, 1, 2, 3, 4, 5].map(i => [esc(i < 0 ? A.random : A.names[i]), cell(i, false), cell(i, true)]).filter(r => r[1] !== '–' || r[2] !== '–'));
    },
    // the Enhanced personalities at difficulty Normal
    personalities: () => grid([A.character, A.superiority, A.minArmy, A.raidEvery, A.defence, A.leaning], PERSONA.map((p, i) => [esc(A.names[i]), `${p.sup} %`,
      esc(i === 5 ? fmt(A.growing, p.min, minArmy(5, 1e9)) : String(p.min)), p.raid ? esc(minutes(p.raid)) : esc(A.never), `${p.def} %`, signed(opinion({ profile: i }))])),
    difficulty: () => {
      // the difficulty is only set where the first three characters play (free play, multiplayer)
      const FREE = [0, 1, 2], L = DIFFICULTY, R = f => L.map(l => span(FREE.map(i => f(withLevel(PERSONA[i], l)))));
      const span = a => num(Math.min(...a) === Math.max(...a) ? `${a[0]}` : fmt(U.toRange, Math.min(...a), Math.max(...a)));
      const r = (label, cells) => [esc(label), ...cells.map(c => esc(String(c)))];
      return grid(['', A.easy, A.normal, A.hard], [
        r(A.firstArmy, L.map(l => l.firstArmy ? fmt(A.notBefore, minutes(l.firstArmy)) : A.noLimit)),
        r(A.firstRaid, L.map(l => l.firstRaid ? fmt(A.notBefore, minutes(l.firstRaid)) : A.noLimit)),
        r(A.superiority, R(p => p.sup).map(x => `${x} %`)),
        r(A.minArmy, L.map(l => span(FREE.map(i => minArmy(i, 0, l.min))))),
        r(A.raidEvery, R(p => p.raid / 600).map(x => fmt(A.minutes, x))),
        r(A.parties, L.map(l => l.parties)),
        r(A.trains, R(p => p.div).map((d, k) => fmt(A.perSoldier, d, R(p => p.base)[k]))),
        r(A.goldSoldiers, L.map(l => l.gold ? fmt(A.perGold, l.gold, l.goldMax) : A.no)),
        r(A.defence, R(p => p.def).map(x => `${x} %`)),
        r(A.leaning, L.map(l => signed(l.bias / 10))),
        r(A.townEvery, L.map(l => minutes(l.foundGap))),
        r(A.townFrom, L.map(l => fmt(A.more, l.found))),
        r(A.townMax, L.map(l => l.maxTowns)),
        r(A.perOutpost, L.map(l => fmt(A.residents, l.perOutpost)))]);
    },
  };
  const markdown = (src, up) => src.trim().split(/\n{2,}/).map(b => {
    const h = /^(#{1,3}) (.*)$/.exec(b);
    if (/^\{\{\w+\}\}$/.test(b)) { const f = TABLES[b.slice(2, -2)]; if (!f) throw new Error('no table ' + b); return f(up); }
    if (h) return `<h${h[1].length} id="${slug(h[2])}">${inline(h[2], up)}</h${h[1].length}>`;
    if (b.startsWith('- ')) return `<ul>${b.split(/\n- /).map(l => `<li>${inline(l.replace(/^- /, ''), up)}</li>`).join('')}</ul>`;
    if (b.startsWith('|')) {
      const rows = b.split('\n').filter((_, i) => i !== 1).map(l => l.slice(1, -1).split('|').map(c => inline(c.trim(), up)));
      return `<div class="scroll"><table><thead><tr>${rows[0].map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows.slice(1).map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    }
    return `<p>${inline(b.replace(/\n/g, ' '), up)}</p>`;
  }).join('\n');

  // ---- page frame
  const mdTitle = f => /^# (.*)$/m.exec(read(`wiki/pages/${lang}/${f}`))[1];
  const NAV = [['nations/index.html', U.nations, 'PORTRAIT'], ['buildings/index.html', U.buildings, 'GEBAEUDEINFO'], ['units/index.html', U.units, 'BEWOHNER'],
    ['goods.html', U.goods, 'ROHSTOFFE'], ['research.html', U.research, 'FORSCHUNGEIN'], ['guides.html', U.guides, '']];
  function frame(path, title, body, { home = false, guide = false } = {}) {
    const up = '../'.repeat(path.split('/').length - 1);
    const site = up + '../';
    const icons = NAV.slice(1, 5).map(([href, label, sprite]) =>
      `<a href="${up}${href}" title="${esc(label)}">${perNation(r => img(up, pic(find(NATIONS[r].hd, sprite), `nav-${sprite}-${NATIONS[r].key}.webp`), label))}</a>`).join('');
    const section = guide ? 'guides.html' : path.split('/')[0];
    const langs = LANGS.map(l => `<a href="${site}${l}/${path}" hreflang="${l}" lang="${l}" data-lang="${l}" title="${TEXT[l].ui.name}"${l === lang ? ' aria-current="true"' : ''}><img src="${site}flag-${l}.svg" alt="${TEXT[l].ui.name}" width="42" height="28"></a>`).join('');
    pages.push([path, `<!doctype html>
<html lang="${lang}" data-nation="pimmons">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}${home ? '' : ` – ${esc(U.site)}`}</title>
${LANGS.filter(l => l !== lang).map(l => `<link rel="alternate" hreflang="${l}" href="${site}${l}/${path}">`).join('')}
<link rel="icon" type="image/webp" href="${site}${pic(find('pimons', 'PIMONS'), 'nation-pimmons.webp')}">
<link rel="stylesheet" href="${site}theme.css">
<script>try{var n=localStorage.getItem('nation');if(/^(amazons|pimmons|sajiki)$/.test(n))document.documentElement.dataset.nation=n}catch(e){}</script>
</head>
<body class="${home ? 'home' : guide ? 'guide' : ''}">
<svg class="vh" aria-hidden="true"><filter id="lit" color-interpolation-filters="sRGB"><feColorMatrix values=".5 0 0 0 .294 0 .5 0 0 .294 0 0 .5 0 .5 0 0 0 1 0"/></filter></svg>
<a class="skip" href="#main">${esc(U.skip)}</a>
<aside class="hud" aria-label="${esc(U.panel)}">
  <a class="portrait" href="${up}index.html" title="${esc(U.start)}">${perNation(r => img(up, artPic(`portrait-${NATIONS[r].key}.webp`), U.start))}</a>
  <div class="slots">${icons}</div>
  <div class="nations" role="group" aria-label="${esc(U.nation)}">${SIDE_BY_SIDE.map(([n, r]) => `<button type="button" data-set="${n.key}" title="${esc(N(r))}">${img(up, pic(find('pimons', ['AMAZONEN', 'PIMONS', 'SAJIKI'][r]), `nation-${n.key}.webp`), N(r))}</button>`).join('')}</div>
  <form class="search" role="search"><input type="search" placeholder="${esc(U.search)}" aria-label="${esc(U.searchAria)}" autocomplete="off"></form>
  <p class="plank">OpenAlienNations</p>
  <div class="langs" role="group" aria-label="${esc(U.language)}">${langs}</div>
  <nav>${NAV.map(([href, label]) => `<a href="${up}${href}"${href.split('/')[0] === section ? ' aria-current="page"' : ''}>${esc(label)}</a>`).join('')}<a class="out" href="${REPO}">${esc(U.github)}</a></nav>
</aside>
<main id="main">
${home ? body : `<article class="parchment">${body}</article>`}
<footer>${esc(U.footer)}</footer>
</main>
<div class="results parchment" hidden></div>
<script>window.UP=${JSON.stringify(up)};window.SITE=${JSON.stringify(site)};window.NONE=${JSON.stringify(U.none)}</script><script src="${site}wiki.js" defer></script>
</body>
</html>`]);
  }
  const addSearch = (code, title, path, kind, words, icon, also) => search.push({ c: code, t: title, p: path, k: kind, w: words.join(' '), i: icon, n: also });

  // ---- buildings and units
  const roles = kind => [...pages0.values()].filter(p => p.kind === kind);
  const tile = (up, p, has = () => true) => p.races.map(r => has(r) ? `<a class="tile n n-${NATIONS[r].key}" href="${up}${pageOf(p)}">${img(up, objPic(of(r, p.type)), '')}<span>${esc(name(of(r, p.type)))}</span></a>` : '').join('');
  function detail(p) {
    const { kind, type, races } = p, path = pageOf(p), up = '../', O = Object.fromEntries(races.map(r => [r, of(r, type)]));
    const part = races.length < 3;
    const text = T[kind === 'unit' ? 'units' : 'buildings'][p.id];
    if (!text) throw new Error(`${lang}: no text for ${p.id}`);
    const uniq = key => [...new Set(races.map(r => O[r].names[key]))];
    const runs = [...pages0.values()].filter(b => b.kind === 'building' && races.some(r => of(r, b.type)?.operator === type));
    const row = (label, f, test = () => true) => races.some(test)
      ? `<tr><th scope="row">${esc(label)}</th>${races.map(r => `<td class="c-${NATIONS[r].key}">${test(r) ? f(r) : '–'}</td>`).join('')}</tr>` : '';
    const w = r => O[r].weapon;
    const other = r => LANGS.filter(l => l !== lang).map(l => esc(O[r].names[l])).join('<br>');
    const head = `<thead><tr><td></td>${races.map(r => `<th scope="col" class="c-${NATIONS[r].key}">${img(up, objPic(O[r]), name(O[r]), 'big')}<b>${esc(name(O[r]))}</b><small>${other(r)}</small></th>`).join('')}</tr></thead>`;
    const rows = kind === 'building' ? [
      row(U.buildCost, r => goods(up, O[r].cost, r), r => O[r].cost.some(v => v)),
      row(U.upkeep, r => gold(up, O[r].money)),
      row(U.hp, r => O[r].hp),
      row(U.ground, r => O[r].size.join(' × ')),
      row(U.runBy, r => link(up, O[r].operator, r), r => O[r].operator >= 0),
      row(U.residents, r => O[r].residents, r => O[r].residents),
      row(U.storage, r => fmt(U.ofEach, O[r].store), r => O[r].store),
      row(U.makes, r => `${goods(up, rules.goods[O[r].product].inputs, r)} → ${img(up, goodIcon(O[r].product), good(O[r].product), 'g')} ${esc(good(O[r].product))}`, r => O[r].product >= 0),
      row(U.view, r => fmt(U.fields, O[r].sight), r => O[r].sight && ![40, 52, 53].includes(type)),
      row(U.land, r => fmt(U.radius, O[r].sight), r => [40, 52, 53].includes(type)),
      row(U.fighters, r => O[r].garrison, r => [52, 53].includes(type)),
      row(U.askedAt, r => fmt(U.nResidents, O[r].needPop), r => O[r].needPop),
      row(U.needsResearch, r => inv(up, r, O[r].invention)),
    ] : [
      row(U.price, r => gold(up, O[r].money), r => O[r].money),
      row(U.goodsCost, r => goods(up, O[r].cost, r), r => O[r].cost.some(v => v)),
      row(U.trainedAt, r => link(up, O[r].madeAt, r), r => O[r].madeAt >= 37),
      row(U.hp, r => O[r].hp),
      row(U.sight, r => fmt(U.fields, O[r].sight)),
      row(U.needsResearch, r => inv(up, r, O[r].invention), r => O[r].madeAt >= 37),
      row(U.attack, r => esc(U[KIND_W[w(r).kind]]), r => w(r)),
      row(w(races[0])?.kind === 3 ? U.heals : U.damage, r => fmt(U.toRange, w(r).min, w(r).max), r => w(r)),
      row(U.hit, r => `${w(r).hit} %`, r => w(r) && w(r).kind < 3),
      row(U.range, r => w(r).range ? fmt(U.straight, w(r).range) : U.adjacent, r => w(r)),
      row(U.pace, r => num(fmt(U.seconds, secs(w(r).cooldown + 1), secs(w(r).cooldown + 1 + Math.floor(w(r).cooldown / 2)))), r => w(r) && w(r).kind < 4),
      row(U.experience, () => `<a href="${up}experience.html">${esc(U.earnsStars)}</a>`, () => EARNS.includes(p.id)),
    ];
    const trains = kind === 'building' ? roles('unit').map(u => [u, u.races.filter(r => of(r, u.type).madeAt === type)]).filter(x => x[1].length) : [];
    const here = trains.map(([u, rs]) => tile(up, u, r => rs.includes(r))).join('');
    // a page that lacks the chosen nation shows the names it has
    const title = part ? uniq(lang).join(' / ') : '';
    frame(path, uniq(lang).join(' / '), `<h1>${part ? esc(title) : perNation(r => esc(name(O[r])))}</h1>
<p class="lead">${inline(text, up)}</p>
${part ? `<p><strong>${esc(fmt(U.only, races.map(N).join(', ')))}</strong></p>` : ''}
${runs.length ? `<p>${esc(U.runs)}${lang === 'fr' ? ' ' : ''}: ${runs.map(b => linkAll(up, b.type)).join(', ')}.</p>` : ''}
<div class="scroll"><table class="compare${part ? ' part' : ''}">${head}<tbody>${rows.join('')}</tbody></table></div>
${here ? `<h2>${esc(U.trains)}</h2><div class="tiles">${here}</div>` : ''}`);
    const t = name(of(races.includes(1) ? 1 : races[0], type));
    addSearch(kind === 'unit' ? 'u' : 'b', t, path, kind === 'unit' ? U.kUnit : U.kBuilding, [...new Set(races.flatMap(r => Object.values(O[r].names)))].concat(text.replace(/\[\[.*?\]\]/g, '')),
      objPic(O[races.includes(1) ? 1 : races[0]]), uniq(lang).filter(x => x !== t).join(', ') || undefined);
  }
  for (const [kind, title] of [['buildings', U.buildings], ['units', U.units]]) {
    const all = roles(kind.slice(0, -1)), listed = GROUPS[kind].flatMap(g => g[1]).map(String);
    const lost = all.filter(p => !listed.includes(p.id));
    if (lost.length) throw new Error(`${kind} without a group: ${lost.map(p => p.id)}`);
    all.forEach(detail);
    frame(`${kind}/index.html`, title, `<h1>${esc(title)}</h1>${GROUPS[kind].map(([h, ids]) => `<h2>${esc(T.groups[h])}</h2><div class="tiles">${ids.map(i => tile('../', pages0.get(String(i)))).join('')}</div>`).join('')}`);
    addSearch('p', title, `${kind}/index.html`, U.kPage, [], null);
  }

  // ---- nations
  const bl = r => rules.objects.filter(o => o.race === r && o.kind === 'building');
  const sum = (r, f) => bl(r).reduce((a, o) => a + f(o), 0);
  const vars = {};
  for (const r of RACES) {
    vars[`wood${r}`] = sum(r, o => o.cost[1]); vars[`stone${r}`] = sum(r, o => o.cost[2]); vars[`land${r}`] = sum(r, o => o.size[0] * o.size[1]);
    vars[`small${r}`] = of(r, 52).hp; vars[`large${r}`] = of(r, 53).hp; vars[`largeGround${r}`] = of(r, 53).size.join(' × ');
    vars[`price36_${r}`] = of(r, 36).money; vars[`hp36_${r}`] = of(r, 36).hp;
    for (const t of [32, 33, 36]) vars[`dmg${t}_${r}`] = `${of(r, t).weapon.min}–${of(r, t).weapon.max}`;
  }
  vars.priceDiff = of(1, 36).money - of(2, 36).money;
  vars.law = invName(1, 10); vars.magic = invName(1, 23);
  const fill = (s, up) => refs(esc(s).replace(/\{(\w+)\}/g, (m, k) => { if (!(k in vars)) throw new Error('no value ' + m); return vars[k]; }), up);
  const gather = (r, known) => [19, 27].filter(t => (of(r, t).invention < 0) === known).map(t => link('../', t, r)).join(', ') || '–';
  const cell = f => `${RACES.map(r => `<td class="c-${NATIONS[r].key}">${f(r)}</td>`).join('')}`;
  const cRow = (label, f) => `<tr><th scope="row">${esc(label)}</th>${cell(f)}</tr>`;
  frame('nations/index.html', U.nations, `<h1>${esc(U.nations)}</h1><p class="lead">${esc(U.nationsLead)}</p>
<h2>${esc(U.compare)}</h2><div class="scroll"><table class="compare all"><thead><tr><td></td>${RACES.map(r => `<th scope="col" class="c-${NATIONS[r].key}">${img('../', artPic(`portrait-${NATIONS[r].key}.webp`), N(r), 'big portrait-s')}<b><a href="${NATIONS[r].key}.html">${esc(N(r))}</a></b></th>`).join('')}</tr></thead><tbody>
${cRow(U.cWood, r => vars[`wood${r}`])}${cRow(U.cStone, r => vars[`stone${r}`])}${cRow(U.cLand, r => fmt(U.fields, vars[`land${r}`]))}
${cRow(U.cKnown, r => gather(r, true))}${cRow(U.cLearn, r => gather(r, false))}
${cRow(U.cHunter, r => `${link('../', 17, r)}<br>${esc(U[KIND_W[of(r, 17).weapon.kind]])}, ${of(r, 17).weapon.hit} %`)}
${cRow(U.cPosts, r => `${of(r, 52).hp} / ${of(r, 53).hp}`)}
${cRow(U.cTemple, r => rules.inventions[r][13].needs.map(i => inv('../', r, i)).join(', '))}
${cRow(U.cLuxury, r => `${img('../', goodIcon(of(r, 44).product), '', 'g')} ${esc(good(of(r, 44).product))}`)}
${cRow(U.cCross, r => of(r, 36).madeAt === 39 ? link('../', 36, r) : '–')}
${cRow(U.cBomb, r => of(r, 36).weapon.kind === 4 ? `${link('../', 36, r)}, ${link('../', of(r, 36).madeAt, r)}` : '–')}
</tbody></table></div>`);
  addSearch('p', U.nations, 'nations/index.html', U.kPage, RACES.flatMap(r => LANGS.map(l => TEXT[l].nations[NATIONS[r].key].name)), null);
  for (const r of RACES) {
    const n = T.nations[NATIONS[r].key], li = xs => `<ul>${xs.map(x => `<li>${fill(x, '../')}</li>`).join('')}</ul>`;
    const special = roles('unit').filter(p => p.races.includes(r) && [39, 43, 56].includes(of(r, p.type).madeAt) && p.type >= 29);
    frame(`nations/${NATIONS[r].key}.html`, n.name, `<img class="town" src="../../${artPic(`town-${NATIONS[r].key}.webp`)}" alt="${esc(n.name)}" width="1144" height="560">
<h1>${esc(n.name)}</h1><p class="lead">${esc(n.lead)}</p>
<div class="two"><section><h2>${esc(U.pros)}</h2>${li(n.pros)}</section><section><h2>${esc(U.cons)}</h2>${li(n.cons)}</section></div>
<h2>${esc(T.groups.fight)}</h2><div class="tiles">${special.map(p => `<a class="tile" style="display:flex" href="../${pageOf(p)}">${img('../', objPic(of(r, p.type)), '')}<span>${esc(name(of(r, p.type)))}</span></a>`).join('')}</div>
<h2>${esc(U.atSea)}</h2>${li(n.sea)}
<p><a href="index.html">${esc(U.compare)}</a></p>`);
    addSearch('p', n.name, `nations/${NATIONS[r].key}.html`, U.kPage, LANGS.map(l => TEXT[l].nations[NATIONS[r].key].name).concat(r === 2 ? ['Sajkhi Sajiki Sajikis'] : []), `art/nation-${NATIONS[r].key}.webp`);
  }

  // ---- goods, research, text pages
  frame('goods.html', U.goods, `<h1>${esc(U.goods)}</h1>
<p class="lead">${esc(U.goodsLead)}</p>
<div class="scroll"><table><thead><tr><th>${esc(U.good)}</th><th>${esc(U.madeFrom)}</th><th>${esc(U.comesFrom)}</th><th>${esc(U.basePrice)}</th></tr></thead><tbody>
${[0, 1, 2, 3, 4, 5, ...RACES.map(r => of(r, 44).product)].map(t => rules.goods[t]).map(g => {
    const makers = roles('building').filter(b => b.races.some(r => of(r, b.type).product === g.type));
    const from = { 0: linkAll('', 45), 1: linkAll('', 19), 2: linkAll('', 27), 4: `${linkAll('', 17)}, ${linkAll('', 9)}, ${esc(U.crops)}` }[g.type]
      ?? makers.map(b => b.races.filter(r => of(r, b.type).product === g.type).length === 3 ? linkAll('', b.type) : link('', b.type, b.races.find(r => of(r, b.type).product === g.type))).join(', ');
    addSearch('g', g.names[lang], `goods.html#good-${g.type}`, U.kGood, Object.values(g.names), goodIcon(g.type));
    return `<tr id="good-${g.type}"><td>${g.type === 0 ? perNation(r => img('', goodIcon(0, r), '', 'g')) : img('', goodIcon(g.type), '', 'g')} ${g.type === 0 ? `${esc(U.crop)} (${perNation(r => esc(U['crop' + r]))})` : esc(g.names[lang])}</td><td>${goods('', g.inputs, Math.max(0, g.type - 6) % 3)}</td><td>${from}</td><td>${gold('', g.price)}</td></tr>`;
  }).join('')}</tbody></table></div>`);
  addSearch('p', U.goods, 'goods.html', U.kPage, [], null);

  const depth = (race, i, seen = {}) => seen[i] ??= rules.inventions[race][i].needs.length ? 1 + Math.max(...rules.inventions[race][i].needs.map(n => depth(race, n, seen))) : 0;
  const tokens = { lab: linkAll('', 46), scholar: linkAll('', 23), library: linkAll('', 47), finances: `<a href="finances.html">${esc(mdTitle('finances.md'))}</a>`, how: `<a href="researching.html">${esc(mdTitle('researching.md'))}</a>` };
  frame('research.html', U.research, `<h1>${esc(U.research)}</h1>
<p class="lead">${esc(U.researchLead).replace(/\{(\w+)\}/g, (_, k) => tokens[k])}</p>
${SIDE_BY_SIDE.map(([n, r]) => {
    const list = rules.inventions[r], max = Math.max(...list.map(i => depth(r, i.index)));
    return `<div class="n-block n n-${n.key}">${Array.from({ length: max + 1 }, (_, d) => `<h2>${esc(d === 0 ? U.openStart : d === 1 ? U.afterOne : fmt(U.afterN, d))}</h2><div class="inv">${list.filter(i => depth(r, i.index) === d).map(i => {
      const gives = rules.objects.filter(o => o.race === r && o.invention === i.index && o.madeAt >= 37);
      addSearch('r', i.names[lang], `research.html#${n.key}-${i.index}`, `${U.kResearch}, ${N(r)}`, Object.values(i.names), gives[0] ? objPic(gives[0]) : null);
      return `<section id="${n.key}-${i.index}"><h3>${esc(i.names[lang])}</h3>
<p>${gold('', PRICE * i.cost)}</p>
<p class="gives">${gives.map(o => `<a href="${pageOf(roleOf(r, o.type))}" title="${esc(name(o))}">${img('', objPic(o), name(o))}</a>`).join('') || esc(U.opensOnly)}</p>
${i.needs.length ? `<p>${esc(U.needs)}${lang === 'fr' ? ' ' : ''}: ${i.needs.map(x => `<a href="#${n.key}-${x}">${esc(list[x].names[lang])}</a>`).join(', ')}</p>` : ''}</section>`;
    }).join('')}</div>`).join('')}</div>`;
  }).join('')}`);
  addSearch('p', U.research, 'research.html', U.kPage, [], null);

  const guidePic = sprite => pic(find('pimons', sprite), `guide-${sprite}.webp`);
  const guideList = list => `<ul class="guides">${list.map(([g, sprite]) => `<li>${img('', guidePic(sprite))}<div><a href="${g}.html">${esc(mdTitle(`${g}.md`))}</a><span>${esc(T.guides[g])}</span></div></li>`).join('')}</ul>`;
  if (GUIDES.map(([g]) => `${g}.md`).sort().join() !== mdFiles(lang)) throw new Error(`guides: ${mdFiles(lang)}`);
  for (const [g, sprite] of GUIDES) {
    const src = read(`wiki/pages/${lang}/${g}.md`), title = mdTitle(`${g}.md`);
    frame(`${g}.html`, title, `${markdown(src, '')}<h2>${esc(U.guides)}</h2>${guideList(GUIDES.filter(x => x[0] !== g))}`, { guide: true });
    addSearch('h', title, `${g}.html`, U.kGuide, [src.replace(/\[\[.*?\]\]|\{\{.*?\}\}|[#|*\-]/g, ' ').replace(/\s+/g, ' ')], guidePic(sprite));
  }
  frame('guides.html', U.guides, `<h1>${esc(U.guides)}</h1><p class="lead">${esc(U.guidesLead)}</p>${guideList(GUIDES)}`, { guide: true });
  addSearch('p', U.guides, 'guides.html', U.kPage, [], null);

  // ---- start page
  frame('index.html', U.site, `<header class="gate"><h1 class="vh">${esc(U.site)}</h1></header>
<div class="choose parchment"><h2>${esc(U.choose)}</h2><div class="three">${SIDE_BY_SIDE.map(([n, r]) => `<button type="button" data-set="${n.key}" data-go="nations/${n.key}.html">${img('', pic(find('mainmenu.gd', ['AZ', 'PI', 'SA_B'][r]), `stand-${n.key}.webp`), '', 'stand')}<b>${esc(N(r))}</b></button>`).join('')}</div>
<p>${esc(U.intro)}</p>
<h2>${esc(U.startHere)}</h2><ul class="start"><li><a href="nations/index.html">${esc(U.nations)}</a>: ${esc(U.startNations)}</li><li><a href="guides.html">${esc(U.guides)}</a>: ${esc(U.startGuides)}</li><li><a href="goods.html">${esc(U.goods)}</a>: ${esc(U.startGoods)}</li><li><a href="research.html">${esc(U.research)}</a>: ${esc(U.startResearch)}</li></ul></div>`.replace(/<\/a>: /g, lang === 'fr' ? '</a> : ' : '</a>: '), { home: true });
  addSearch('p', U.start, 'index.html', U.kPage, RACES.map(r => N(r)), null);

  for (const [p, html] of pages) { const f = join(out, lang, p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, html); }
  writeFileSync(join(out, lang, 'search.json'), JSON.stringify(search));
  count[lang] = [pages.length, search.length];
}

// ---- language choice at the site root
const root_ = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>OpenAlienNations wiki</title>
<script>var k=['en','de','fr'],l;try{l=localStorage.getItem('lang')}catch(e){}if(k.indexOf(l)<0)l=(navigator.languages||[navigator.language]).map(function(x){return(x||'').slice(0,2)}).find(function(x){return k.indexOf(x)>=0})||'en';location.replace(l+'/index.html')</script></head>
<body><p><a href="en/index.html">English</a> <a href="de/index.html">Deutsch</a> <a href="fr/index.html">Français</a></p></body></html>`;
writeFileSync(join(out, 'index.html'), root_);

// ---- theme and pictures
for (const [as, rel] of [['menu.webp', find('mainmenu.gd', 'MAINMENU').replace('1819760', '1820868')], ['village.webp', 'ui/mainmenu.gd/LOADING.f0.1000136.webp'],
  ['frame.webp', find('mainmenu.gd', 'MESSAGEBOX2')], ...NATIONS.map(n => [`panel-${n.key}.webp`, find(n.hd, 'INTERFACE1024')])]) pic(rel, as);
for (const [as, file] of used) cpSync(file, join(out, 'art', as));
cpSync(join(root, 'wiki/theme'), out, { recursive: true });
writeFileSync(join(out, '.nojekyll'), '');
console.log(Object.entries(count).map(([l, c]) => `${l}: ${c[0]} pages, ${c[1]} search entries`).join(' | '), `| ${used.size} pictures -> ${out}`);
