// Lists the menu and side-panel pictures of the given installs that no HD pack image was made from
// (no manifest key of that picture carries the picture's checksum) and writes them as a job list
// for build_hdpack.py --jobs. Each job gets the plain key `<archive>|<entry>|<frame>|<length>`,
// or, when that key is already used by another edition's different picture (same stored length,
// other pixels: Gold resource icons, the English lollipop), the variant key with the game's tag as
// a fifth field. Pictures of several editions with identical pixels get one job (the first game).
// Portraits (dv.gd) are left out: the client never takes them from the pack.
//   node --experimental-strip-types tools/hdpack/missing.ts --game de=<Data> --game gold=<Data> --game en=<Data> --game fr=<Data> [--manifest hd/manifest.json] [--out jobs.json]
// Then: build_hdpack.py --jobs jobs.json --out hd, and hashes.ts with the same --game list.
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseGdIndex, decodeGdFrames, pixelHash } from '../../src/formats/gd.ts';

const OPAQUE = new Set(['MAINMENU', 'RASSENWAHL', 'BRIEFINGSCREEN', 'LOADING']);
const ARCHIVES = ['mainmenu.gd', 'amazons/interface.gd', 'pimons/interface.gd', 'sajiki/interface.gd'];
const args = process.argv.slice(2);
const games: { tag: string; dir: string }[] = [];
let manPath = 'hd/manifest.json', out = 'jobs.json';
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--game') {
    const v = args[++i], eq = v.indexOf('=');
    if (eq <= 0) { console.error('--game needs <tag>=<Data folder>'); process.exit(1); }
    games.push({ tag: v.slice(0, eq).toLowerCase(), dir: v.slice(eq + 1) });
  } else if (args[i] === '--manifest') manPath = args[++i];
  else if (args[i] === '--out') out = args[++i];
}
if (!games.length) { console.error('usage: missing.ts --game <tag>=<Data folder> [--game ...] [--out jobs.json]'); process.exit(1); }

function find(dir: string, rel: string): string | undefined {
  let cur = dir;
  for (const part of rel.split('/')) {
    let hit: string | undefined;
    try { hit = readdirSync(cur).find(n => n.toLowerCase() === part.toLowerCase()); } catch { return undefined; }
    if (!hit) return undefined;
    cur = join(cur, hit);
  }
  return cur;
}

const man = JSON.parse(readFileSync(manPath, 'utf8')) as { items: Record<string, string>; hash?: Record<string, string> };
const hashes = man.hash ?? {};
/** picture (archive|entry|frame) -> checksums already covered */
const covered = new Map<string, Set<string>>();
const cover = (pic: string, h: string) => { const s = covered.get(pic) ?? new Set<string>(); s.add(h); covered.set(pic, s); };
for (const k of Object.keys(man.items)) if (hashes[k]) cover(k.split('|', 3).join('|'), hashes[k]);
const taken = new Set(Object.keys(man.items));
const jobs: { key: string; tag: string; dir: string; arc: string; name: string; frame: number; len: number; hash: string }[] = [];
for (const g of games) for (const arc of ARCHIVES) {
  const p = find(g.dir, arc);
  if (!p) continue;
  const buf = readFileSync(p);
  const idx = parseGdIndex(buf, statSync(p).size);
  for (const [name, e] of idx.byName) {
    let frames: Uint8Array[];
    try { frames = decodeGdFrames(e, buf.subarray(e.dataOffset, e.dataOffset + e.dataLength), e.frames - 1, OPAQUE.has(name), true); } catch { continue; }
    for (let f = 0; f < e.frames; f++) {
      if (!frames[f]) continue;
      const pic = `${arc}|${name}|${f}`, h = pixelHash(frames[f]);
      if (covered.get(pic)?.has(h)) continue;
      let key = `${pic}|${e.dataLength}`;
      if (taken.has(key)) key += `|${g.tag}`;
      if (taken.has(key)) { console.warn('key taken twice, skipped:', key); continue; }
      taken.add(key);
      cover(pic, h);
      jobs.push({ key, tag: g.tag, dir: g.dir, arc, name, frame: f, len: e.dataLength, hash: h });
    }
  }
}
writeFileSync(out, JSON.stringify(jobs, null, 1));
const per = new Map<string, number>();
for (const j of jobs) per.set(`${j.tag} ${j.arc}`, (per.get(`${j.tag} ${j.arc}`) ?? 0) + 1);
console.log(`${jobs.length} pictures without a pack image (${jobs.filter(j => j.key.split('|').length > 4).length} as tagged variants) -> ${out}`);
for (const [k, n] of per) console.log(`  ${k}: ${n}`);
