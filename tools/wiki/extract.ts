// Wiki facts from the player's own game files: names and numbers only (no descriptions, no other
// game texts, no pictures). Run locally; the result wiki/data/rules.json is tracked, so the wiki
// build itself needs no game files.
//
//   node --experimental-strip-types tools/wiki/extract.ts en=<Data folder> de=<Data folder> [fr=<Data folder>] [gold=<Gold Edition data folder>]
//
// Formats: docs/formats/odb.md, idb-wdb.md, od-odb.md, mdb.md. The first edition gives the numbers.

import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseOdb } from '../../src/formats/odb.ts';
import { parseIdb } from '../../src/formats/idb.ts';
import { parseWdb } from '../../src/formats/wdb.ts';
import { parseOd } from '../../src/formats/od.ts';
import { parseMdb } from '../../src/formats/mission.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const RACES = ['amazons', 'pimons', 'sajiki'];

function file(folder: string, ...parts: string[]): Uint8Array {
  let p = folder;
  for (const part of parts) {
    const hit = readdirSync(p).find(n => n.toLowerCase() === part.toLowerCase());
    if (!hit) throw new Error(`${part} not found in ${p}`);
    p = join(p, hit);
  }
  return new Uint8Array(readFileSync(p));
}

const folders = process.argv.slice(2).map(a => {
  const i = a.indexOf('=');
  return { lang: a.slice(0, i), folder: a.slice(i + 1) };
});
const editions = folders.filter(f => f.lang !== 'gold'), gold = folders.find(f => f.lang === 'gold')?.folder;
if (!editions.length) throw new Error('usage: extract.ts en=<Data> de=<Data> [fr=<Data>]');

const main = editions[0].folder;
const odb = parseOdb(file(main, 'dv.odb'));
const od = parseOd(file(main, 'dv.OD'));
const wdb = parseWdb(file(main, 'dv.wdb'));
const manifest = JSON.parse(readFileSync(join(root, 'hd/manifest.json'), 'utf8')).items as Record<string, string>;

// names per language
const names = editions.map(e => ({
  lang: e.lang,
  odb: parseOdb(file(e.folder, 'dv.odb')),
  idb: RACES.map(r => parseIdb(file(e.folder, r, 'dv.idb'))),
}));
const objNames = (id: number) => Object.fromEntries(names.map(n => [n.lang, n.odb.get(id)?.name ?? '']));

/** HD panel picture of an object (dv.OD groups 3..5) */
function icon(race: number, type: number): string | null {
  const sprite = od.get((((race + 3) << 16) | type) >>> 0)?.slots.find(s => s);
  if (!sprite) return null;
  const key = Object.keys(manifest).find(k => k.startsWith(`dv.gd|${sprite}|0|`));
  return key ? manifest[key] : null;
}

const objects = [...odb.values()].filter(r => r.group <= 2 && r.kind <= 1).map(r => {
  const w = r.weapon >= 0 ? wdb[r.weapon] : null;
  const base = { race: r.group, type: r.type, names: objNames(((r.group << 16) | r.type) >>> 0), icon: icon(r.group, r.type),
    hp: r.hp, sight: r.radius, money: r.money, cost: r.cost, invention: r.invention, madeAt: r.madeAt };
  return r.kind === 0
    ? { kind: 'unit', ...base, weapon: w && { kind: w.kind, min: w.min, max: w.max, range: w.range, hit: w.hit, cooldown: w.cooldown } }
    : { kind: 'building', ...base, size: [r.sizeX, r.sizeY], residents: r.residents, flags: r.flags, operator: r.operator,
        garrison: r.garrison, product: r.product, store: r.amount, needPop: r.needPop };
});
const goods = [...odb.values()].filter(r => r.group === 6 && r.type <= 8).map(r => ({
  type: r.type, names: objNames(((6 << 16) | r.type) >>> 0), price: r.money, inputs: r.cost, needPop: r.needPop }));
const inventions = RACES.map((_, race) => names[0].idb[race].map(inv => ({
  index: inv.index, cost: inv.cost, needs: inv.prerequisites,
  names: Object.fromEntries(names.map(n => [n.lang, n.idb[race][inv.index].name])) })));

// missions with computer players: position in the campaign, title, [race, character (-1 = random)]
const missionsOf = (folder: string, f: string) => parseMdb(file(folder, `${f}.mdb`));
const computers = (m: ReturnType<typeof parseMdb>[number]) => m.races.filter(r => r.present && r.computer).map(r => [r.race, r.aiProfile]);
const campaigns = ['Pimmons', 'Amazons', 'Sajikis'];
const missions = ['Tutorials', ...campaigns].flatMap(f => missionsOf(main, f).filter(m => computers(m).length).sort((a, b) => a.order - b.order).map(m => ({
  campaign: f, gold: false, number: m.order + 1, names: Object.fromEntries(editions.map(e => [e.lang, missionsOf(e.folder, f)[m.index].title.trim()])), computers: computers(m) })));
// the Gold Edition's titles exist in one language only: number and characters
if (gold) for (const f of campaigns) for (const m of missionsOf(gold, f + 'AO').filter(x => computers(x).length).sort((a, b) => a.order - b.order)) missions.push({ campaign: f, gold: true, number: m.order + 1, names: {}, computers: computers(m) });

const outDir = join(root, 'wiki/data');
if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });
const rows = (a: unknown[]) => '[\n' + a.map(x => '  ' + JSON.stringify(x)).join(',\n') + '\n]';
writeFileSync(join(outDir, 'rules.json'),
  `{\n"objects": ${rows(objects)},\n"goods": ${rows(goods)},\n"inventions": [\n${inventions.map(rows).join(',\n')}\n],\n"missions": ${rows(missions)}\n}\n`);
const missing = objects.filter(o => !o.icon);
console.log(`${objects.length} objects, ${goods.length} goods, ${inventions.map(i => i.length).join('+')} inventions; no HD picture: ${missing.map(o => o.names[editions[0].lang]).join(', ') || 'none'}`);
