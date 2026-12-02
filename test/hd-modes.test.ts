// HD art levels and the HD pack's content check (docs/ui/side-panel.md "HD art"): pack images are
// used only for pictures with the pixels they were made from (other language editions change some
// pictures under the same names, docs/game/editions.md); the setting has three levels and older
// boolean settings migrate; generated pictures are placed by their opaque box.
// The data-driven parts need AN_DATA (German GOG install); AN_DATA_EN (an English GOG install)
// additionally checks that its dressed Amazon portraits get no German pack image.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { DATA } from './helpers/mission.ts';
import { parseGdIndex, decodeGdFrames, pixelHash } from '../src/formats/gd.ts';
import { parseDvf, fontHash } from '../src/formats/dvf.ts';
import { pickPackKey, type HdManifest } from '../src/client/hd-pack.ts';
import { migrate, type Settings } from '../src/client/frontend/settings.ts';
import { boxFit, worldSlot } from '../src/client/icon-fit.ts';

const MANIFEST = JSON.parse(readFileSync(new URL('../hd/manifest.json', import.meta.url), 'utf8')) as HdManifest;
const skip = !existsSync(`${DATA}/dv.gd`) && 'AN_DATA not set';
const EN = process.env.AN_DATA_EN;
const skipEn = !(EN && existsSync(`${EN}/dv.gd`)) && 'AN_DATA_EN not set';

test('pack lookup: the checksum decides, under any stored variant', {}, () => {
  const m: HdManifest = {
    scale: 4,
    items: { 'dv.gd|A|0|100': 'a100.webp', 'dv.gd|A|0|200': 'a200.webp', 'dv.gd|B|0|50': 'b.webp' },
    hash: { 'dv.gd|A|0|100': 'h1', 'dv.gd|A|0|200': 'h2', 'dv.gd|B|0|50': 'h3' },
  };
  assert.equal(pickPackKey(m, 'dv.gd', 'A', 0, 100, 'h1'), 'dv.gd|A|0|100');
  // same name and length, other pixels (an edition changed the picture): no pack image
  assert.equal(pickPackKey(m, 'dv.gd', 'B', 0, 50, 'other'), undefined);
  // stored with another length but the same pixels: the matching variant
  assert.equal(pickPackKey(m, 'dv.gd', 'A', 0, 999, 'h2'), 'dv.gd|A|0|200');
  assert.equal(pickPackKey(m, 'dv.gd', 'A', 1, 100, 'h1'), undefined);
  // a tagged variant: same name, frame and length, other pixels (Gold icons, English lollipop)
  const v: HdManifest = {
    scale: 4,
    items: { 'x.gd|I|0|64': 'i.webp', 'x.gd|I|0|64|gold': 'i-gold.webp' },
    hash: { 'x.gd|I|0|64': 'de', 'x.gd|I|0|64|gold': 'go' },
  };
  assert.equal(pickPackKey(v, 'x.gd', 'I', 0, 64, 'de'), 'x.gd|I|0|64');
  assert.equal(pickPackKey(v, 'x.gd', 'I', 0, 64, 'go'), 'x.gd|I|0|64|gold');
  assert.equal(pickPackKey(v, 'x.gd', 'I', 0, 64, 'en'), undefined);
  assert.equal(pickPackKey(v, 'x.gd', 'I', 1, 64, 'go'), undefined);
  // a font key: archive "font", the .dvf file name, frame 0, the file length
  const f: HdManifest = { scale: 4, items: { 'font|dv18pt.dvf|0|100': 'f.webp' }, hash: { 'font|dv18pt.dvf|0|100': 'fh' } };
  assert.equal(pickPackKey(f, 'font', 'dv18pt.dvf', 0, 100, 'fh'), 'font|dv18pt.dvf|0|100');
  assert.equal(pickPackKey(f, 'font', 'dv18pt.dvf', 0, 100, 'other font'), undefined);
  // a checksum without an image is never picked
  const h: HdManifest = { scale: 4, items: {}, hash: { 'x.gd|J|0|8': 'j' } };
  assert.equal(pickPackKey(h, 'x.gd', 'J', 0, 8, 'j'), undefined);
  // a pack without checksums (older --hd folder): by key as before
  const old: HdManifest = { scale: 4, items: { 'dv.gd|A|0|100': 'a.webp' } };
  assert.equal(pickPackKey(old, 'dv.gd', 'A', 0, 100, 'anything'), 'dv.gd|A|0|100');
  assert.equal(pickPackKey(old, 'dv.gd', 'A', 0, 101, 'anything'), undefined);
});

test('pixelHash tells pictures apart and is stable', {}, () => {
  const a = new Uint8Array(45 * 45 * 4).fill(7), b = a.slice();
  b[1234] = 8;
  assert.equal(pixelHash(a), pixelHash(a.slice()));
  assert.ok(pixelHash(a) !== pixelHash(b));
  assert.ok(/^[0-9a-f]{16}$/.test(pixelHash(a)));
});

/** the portrait keys of the manifest and the decoded pictures of one install's dv.gd */
function portraits(dir: string) {
  const buf = readFileSync(`${dir}/dv.gd`);
  const idx = parseGdIndex(buf, statSync(`${dir}/dv.gd`).size);
  return Object.keys(MANIFEST.items).filter(k => k.startsWith('dv.gd|')).flatMap(k => {
    const [, name, frame] = k.split('|');
    const e = idx.byName.get(name);
    if (!e) return [];
    const px = decodeGdFrames(e, buf.subarray(e.dataOffset, e.dataOffset + e.dataLength))[+frame];
    return [{ key: k, name, frame: +frame, len: e.dataLength, hash: pixelHash(px) }];
  });
}

test('the shipped pack: every German portrait finds its own image (client and pack tool agree)', { skip }, () => {
  assert.ok(MANIFEST.hash, 'the manifest carries checksums');
  const list = portraits(DATA).filter(p => MANIFEST.items[`dv.gd|${p.name}|${p.frame}|${p.len}`]);
  assert.ok(list.length > 150);
  for (const p of list) assert.equal(pickPackKey(MANIFEST, 'dv.gd', p.name, p.frame, p.len, p.hash), `dv.gd|${p.name}|${p.frame}|${p.len}`, p.name);
});

test('English edition: the dressed Amazon portraits keep their own pictures', { skip: skipEn }, () => {
  const list = portraits(EN!);
  const used = list.filter(p => pickPackKey(MANIFEST, 'dv.gd', p.name, p.frame, p.len, p.hash));
  const refused = list.filter(p => !pickPackKey(MANIFEST, 'dv.gd', p.name, p.frame, p.len, p.hash)).map(p => p.name);
  assert.equal(refused.length, 14, refused.join(', '));
  assert.ok(refused.every(n => n.startsWith('BIAZ\\MI\\')));
  assert.ok(used.length > 140, 'unchanged pictures keep their HD image');
});

/** case-insensitive file of a Data folder */
function findIn(dir: string, rel: string): string | undefined {
  let cur = dir;
  for (const part of rel.split('/')) {
    let hit: string | undefined;
    try { hit = readdirSync(cur).find(n => n.toLowerCase() === part.toLowerCase()); } catch { return undefined; }
    if (!hit) return undefined;
    cur = `${cur}/${hit}`;
  }
  return cur;
}

const MENU_OPAQUE = new Set(['MAINMENU', 'RASSENWAHL', 'BRIEFINGSCREEN', 'LOADING']);
/** every menu and side-panel picture of an install without a pack image (decoded like the client) */
function uncovered(dir: string): string[] {
  const out: string[] = [];
  for (const arc of ['mainmenu.gd', 'amazons/interface.gd', 'pimons/interface.gd', 'sajiki/interface.gd']) {
    const p = findIn(dir, arc);
    if (!p) continue;
    const buf = readFileSync(p);
    for (const [name, e] of parseGdIndex(buf, statSync(p).size).byName) {
      let frames: Uint8Array[];
      try { frames = decodeGdFrames(e, buf.subarray(e.dataOffset, e.dataOffset + e.dataLength), e.frames - 1, MENU_OPAQUE.has(name), true); } catch { continue; }
      for (let f = 0; f < e.frames; f++) {
        if (frames[f] && !pickPackKey(MANIFEST, arc, name, f, e.dataLength, pixelHash(frames[f]))) out.push(`${arc}|${name}|${f}`);
      }
    }
  }
  return out;
}

// every menu and panel picture of each edition at hand has its HD image (side-panel.md 10 "Coverage");
// AN_DATA_EN / AN_DATA_FR: the Data folders of an English / French GOG install
for (const [label, dir] of [['German', DATA], ['Gold', process.env.AN_GOLD ?? ''], ['English', EN ?? ''], ['French', process.env.AN_DATA_FR ?? '']]) {
  test(`the shipped pack covers every menu and panel picture of the ${label} edition`, { skip: !(dir && existsSync(`${dir}/dv.gd`)) && `no ${label} data` }, () => {
    assert.deepEqual(uncovered(dir), []);
  });
  test(`the shipped pack has the HD atlas of every uncial font and of dv7pts2 of the ${label} edition`, { skip: !(dir && existsSync(`${dir}/dv.gd`)) && `no ${label} data` }, () => {
    for (const n of ['dv18pt', 'dv14pt', 'dv10pt', 'dv8pt', 'dv7pts2']) {
      const p = findIn(dir, `${n}.dvf`);
      assert.ok(p, `${n}.dvf in the install`);
      const b = readFileSync(p!);
      assert.ok(pickPackKey(MANIFEST, 'font', `${n}.dvf`, 0, b.length, fontHash(parseDvf(b))), `${n}: an HD atlas whose checksum matches`);
    }
  });
}

test('settings: the HD level and older boolean settings', {}, () => {
  const base = { hd: 'all' } as Settings;
  assert.equal(migrate({ ...base, hd: true as unknown as Settings['hd'] }).hd, 'all');
  assert.equal(migrate({ ...base, hd: false as unknown as Settings['hd'] }).hd, 'off');
  assert.equal(migrate({ ...base, hd: 'partly' }).hd, 'partly');
  assert.equal(migrate({ ...base, hd: 'nonsense' as unknown as Settings['hd'] }).hd, 'all');
});

test('box placement: largest fit, centred, standing on the bottom edge', {}, () => {
  // a 100 x 50 sprite box into a 40 x 40 picture box at (2, 3): width limits, s = 0.4
  const f = boxFit([2, 3, 42, 43], [10, 20, 110, 70]);
  assert.ok(Math.abs(f.s - 0.4) < 1e-9);
  assert.ok(Math.abs(f.s * 10 + f.ox - 2) < 1e-9, 'left edge');
  assert.ok(Math.abs(f.s * 110 + f.ox - 42) < 1e-9, 'right edge');
  assert.ok(Math.abs(f.s * 70 + f.oy - 43) < 1e-9, 'bottom edge');
  assert.equal(worldSlot(40), 1);
  assert.equal(worldSlot(65), 5);
  assert.equal(worldSlot(9), undefined);
});
