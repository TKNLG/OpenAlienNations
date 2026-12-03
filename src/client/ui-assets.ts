// Interface art (per race interface.gd) and bitmap fonts (*.dvf) for the HUD.
// Each race's interface archive is ~2 MB and fetched once; sprites are decoded on first use.

import { parseGdIndex, decodeGdFrames, pixelHash, type GdEntry } from '../formats/gd.ts';
import { parseDvf, fontHash, atlasLayout, type Font } from '../formats/dvf.ts';
import { layoutText, measureText, spacingOf, wrapText, type Spacing } from '../formats/text-layout.ts';
import { fetchBytes } from './data.ts';
import { pickPackKey, type HdManifest } from './hd-pack.ts';
import { edition, onEditionChange, pickEditionArt, pickOverlays, type EditionArtManifest, type Overlay } from './edition.ts';
import { lang } from './i18n.ts';

export const RACE_UI_DIR = ['AMAZONS', 'PIMONS', 'SAJIKI'];

// ------------------------------------------------------------------ HD UI pack
//
// Optional upscaled versions of the menu and side-panel art (tools/hdpack, served under /hd/).
// The 1x canvases stay the layout truth (sizes, hit tests); an HD image is linked to a canvas and
// used whenever that canvas is drawn. drawImage is wrapped once so that every existing call site
// picks the HD image up without knowing about it. Setting "HD-Grafik" (docs/ui/side-panel.md
// "HD art"): "all" = pack images plus every building and ship picture rendered from its world
// sprite, "partly" = the same but only the pictures that are exact shrunk world sprites are
// rendered (the others stay original), "off" = originals.

type HdImage = ImageBitmap | HTMLCanvasElement;
export type HdMode = 'all' | 'partly' | 'off';
/** pack image or verified render (the "partly" level) */
const hdMap = new WeakMap<object, HdImage>();
/** renders of pictures that are not exact shrunk world sprites (placed by box): "all" only */
const hdLoose = new WeakMap<object, HdImage>();
/** derivations (tints) to rebuild whenever a canvas gets its HD image */
const hdDerived = new WeakMap<object, (() => void)[]>();
/** sources with derivations, to rebuild them when the mode changes */
const derivedSources = new Set<object>();
/** canvases whose HD image is rendered from the world sprites (the pack must not replace it) */
const hdRendered = new WeakSet<object>();
let mode: HdMode = 'all';
let hdOn = true;
let hdManifest: Promise<HdManifest | null> | null = null;

/** set the HD level (takes effect on the next frame) */
export function setHdMode(m: HdMode): void {
  const was = hdOn;
  mode = m;
  hdOn = m !== 'off';
  for (const src of derivedSources) for (const f of hdDerived.get(src) ?? []) f();
  for (const f of hdListeners) f();
  if (hdOn && !was) for (const ui of allUi) ui.loadMissingHd();   // frames decoded while it was off
}
const allUi = new Set<UiImages>();
export function hdEnabled(): boolean { return hdOn; }
export function hdMode(): HdMode { return mode; }

/** the HD image a canvas is drawn with in the current mode, if any */
function hdFor(c: object): HdImage | undefined {
  if (!hdOn) return undefined;
  return (mode === 'all' ? hdLoose.get(c) : undefined) ?? hdMap.get(c);
}
/** the HD image linked to a canvas, if any */
export function hdOf(c: object): HdImage | undefined { return hdFor(c); }

/** called whenever HD art arrives (screens that paint on demand repaint) */
export const hdListeners = new Set<() => void>();
let hdNotify = 0;

function changed(c: object): void {
  if (!hdNotify) hdNotify = requestAnimationFrame(() => { hdNotify = 0; for (const f of hdListeners) f(); });
  for (const f of hdDerived.get(c) ?? []) f();
}
function linkHd(c: object, hd: HdImage): void { hdMap.set(c, hd); changed(c); }

/**
 * Link an HD image rendered here (hd-icons.ts: panel pictures from the world sprites). It takes
 * precedence over the pack's image for the same canvas, whichever arrives first.
 */
export function linkRenderedHd(c: object, hd: HdImage): void {
  hdRendered.add(c);
  linkHd(c, hd);
}

/** an HD image rendered from a world sprite that is not an exact match (placed by its box): "all" only */
export function linkLooseHd(c: object, hd: HdImage): void {
  hdLoose.set(c, hd);
  changed(c);
}

/**
 * A canvas derived from another (tinted copy, ...): build the same derivation from the source's
 * HD image too, now and whenever the source's HD image arrives, is replaced or the mode changes.
 * `make` gets the source and its pixel size.
 */
export function deriveHd(src: object, dst: object, make: (s: CanvasImageSource, w: number, h: number) => HTMLCanvasElement): void {
  const go = () => {
    const h = (mode === 'all' ? hdLoose.get(src) : undefined) ?? hdMap.get(src);
    if (h) hdMap.set(dst, make(h, h.width, h.height)); else hdMap.delete(dst);
    changed(dst);
  };
  const l = hdDerived.get(src) ?? [];
  l.push(go);
  hdDerived.set(src, l);
  derivedSources.add(src);
  if (hdMap.has(src) || hdLoose.has(src)) go();
}

function manifest() {
  hdManifest ??= fetch('/hd/manifest.json').then(r => (r.ok ? r.json() : null)).catch(() => null);
  return hdManifest;
}

/** fetch an HD frame, scaled once (high quality) to the size it will be shown at */
function loadHd(c: HTMLCanvasElement, archive: string, name: string, frame: number, dataLength: number, target: number, hash?: string): void {
  void manifest().then(async m => {
    const key = m ? pickPackKey(m, archive, name, frame, dataLength, hash) : undefined;
    const file = key && m!.items[key];
    if (!file) return;
    const blob = await (await fetch(`/hd/${file}`)).blob();
    const s = Math.max(1, Math.min(m!.scale, target));
    const w = Math.round(c.width * s), h = Math.round(c.height * s);
    let bmp: ImageBitmap;
    try { bmp = await createImageBitmap(blob, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' }); }
    catch { bmp = await createImageBitmap(blob); }
    if (!hdRendered.has(c)) linkHd(c, bmp);
  }).catch(() => { /* no pack: the original art stays */ });
}

// ------------------------------------------------------------------ edition art
//
// Enhanced Edition only (docs/ui/side-panel.md 10 "Edition art"): a picture listed in the "enhanced"
// map of hd/manifest.json is drawn with its edition image (hd/enhanced/<file>, chosen by the
// language of the player's game data) instead of the original, whatever the HD level, scaled to
// the picture's logical size like pack art. Classic never uses it. Loaded when a frame is decoded
// in the Enhanced Edition, or when the edition switches to it.

const editionArt = new WeakMap<object, HdImage>();
let editionArtOn = edition() === 'enhanced';
onEditionChange(e => {
  editionArtOn = e === 'enhanced';
  if (editionArtOn) for (const ui of allUi) ui.loadEditionArt();
  for (const f of hdListeners) f();   // repaint with or without it
});

/** fetch the edition image of a frame, if the manifest lists one, scaled once to `target` */
function loadEditionArt(c: HTMLCanvasElement, archive: string, name: string, frame: number, target: number): void {
  if (editionArt.has(c)) return;
  void manifest().then(async m => {
    const file = pickEditionArt(m as unknown as EditionArtManifest | null, archive, name, frame, lang());
    if (!file) return;
    const r = await fetch(`/hd/enhanced/${file}`);
    if (!r.ok) return;
    const blob = await r.blob();
    const w = Math.round(c.width * target), h = Math.round(c.height * target);
    let bmp: ImageBitmap;
    try { bmp = await createImageBitmap(blob, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' }); }
    catch { bmp = await createImageBitmap(blob); }
    editionArt.set(c, bmp);
    changed(c);
  }).catch(() => { /* no pack or no such file: the original art stays */ });
}

// ------------------------------------------------------------------ overlays
//
// Every edition, every HD level (docs/ui/side-panel.md 10 "Overlays"): small pictures listed in the
// "overlays" map of hd/manifest.json (files under hd/overlays/) drawn on top of a picture, whatever
// is drawn for it, into the same mapping of their rectangle (logical picture pixels).

interface LoadedOverlay extends Overlay { img: HdImage; }
const overlayArt = new WeakMap<object, LoadedOverlay[]>();
const overlayAsked = new WeakSet<object>();

/** fetch the overlays of a frame, if the manifest lists any, each scaled once to `target` */
function loadOverlays(c: HTMLCanvasElement, archive: string, name: string, frame: number, target: number): void {
  if (overlayAsked.has(c)) return;
  overlayAsked.add(c);
  void manifest().then(async m => {
    const list = pickOverlays(m as unknown as { overlays?: Record<string, unknown> } | null, archive, name, frame);
    if (!list.length) return;
    const loaded = await Promise.all(list.map(async (v): Promise<LoadedOverlay | null> => {
      try {
        const r = await fetch(`/hd/overlays/${v.file}`);
        if (!r.ok) return null;
        const blob = await r.blob();
        const w = Math.max(1, Math.round(v.w * target)), h = Math.max(1, Math.round(v.h * target));
        let img: HdImage;
        try { img = await createImageBitmap(blob, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' }); }
        catch { img = await createImageBitmap(blob); }
        return { ...v, img };
      } catch { return null; }
    }));
    const ok = loaded.filter((v): v is LoadedOverlay => v !== null);
    if (!ok.length) return;
    overlayArt.set(c, ok);
    changed(c);
  }).catch(() => { /* no manifest: no overlays */ });
}

/**
 * Link the pack's image of a sprite of a world archive ("dv.gd", "addon.gd": the side-panel
 * portraits) to its canvas, scaled once to `target` pixels per pixel. `hash`: the player's
 * decoded picture (pixelHash). A rendered image (linkRenderedHd) wins over it.
 */
export function requestPackHd(c: HTMLCanvasElement, archive: string, name: string, frame: number, dataLength: number, target: number, hash?: string): void {
  if (!hdMap.has(c)) loadHd(c, archive, name, frame, dataLength, target, hash);
}

/**
 * Link the pack's HD atlas of a font (tools/hdpack/fonts.py: the client's glyph layout at 4x,
 * key "font|<file>|0|<file length>") to a font's coverage atlas, for a font whose glyphs match
 * (`fontHash`). Shown wherever HD art is on, like the pack's pictures.
 */
export function requestFontHd(atlas: HTMLCanvasElement, file: string, fileLength: number, font: Font): void {
  requestPackHd(atlas, 'font', file, 0, fileLength, 4, fontHash(font));
}

/**
 * A font's coverage atlas (white, coverage in alpha) in the layout the HD pack's atlases share
 * (`atlasLayout`: every glyph record in file order, 1 px apart, duplicates included) and the x of
 * the glyph each code uses (its last record, os-dvf-tdb.md "Loading").
 */
export function fontAtlas(font: Font): { atlas: HTMLCanvasElement; pos: Map<number, number> } {
  const lay = atlasLayout(font);
  const c = document.createElement('canvas');
  c.width = Math.max(1, lay.width); c.height = Math.max(1, font.height);
  const img = new ImageData(c.width, c.height);
  for (const g of font.list) {
    const x0 = lay.x[g.index];
    for (let y = 0; y < font.height; y++) for (let x = 0; x < g.width; x++) {
      const i = ((y * c.width) + x0 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = g.data[y * g.width + x];
    }
  }
  c.getContext('2d')!.putImageData(img, 0, 0);
  return { atlas: c, pos: lay.pos };
}

/** a tinted copy of a font atlas: the coverage in alpha, one colour (also used for its HD atlas) */
export function tintAtlas(s: CanvasImageSource, w: number, h: number, color: string): HTMLCanvasElement {
  const t = document.createElement('canvas');
  t.width = w; t.height = h;
  const c = t.getContext('2d')!;
  c.drawImage(s, 0, 0, w, h);
  c.globalCompositeOperation = 'source-in';
  c.fillStyle = color;
  c.fillRect(0, 0, w, h);
  return t;
}

// every drawImage of a canvas with a linked HD image draws the HD image into the same rectangle
{
  const proto = CanvasRenderingContext2D.prototype as unknown as { drawImage: (...a: unknown[]) => void; __hd?: boolean };
  if (!proto.__hd) {
    proto.__hd = true;
    const orig = proto.drawImage;
    /** the overlays of a picture, drawn into the same mapping as the picture (side-panel.md 10) */
    const drawOverlays = (ctx: CanvasRenderingContext2D, list: LoadedOverlay[], src: { width: number; height: number }, a: number[]): void => {
      // the source rectangle of the picture that was drawn, and where it went
      let sx = 0, sy = 0, sw = src.width, sh = src.height, dx: number, dy: number, dw: number, dh: number;
      if (a.length === 2) { dx = a[0]; dy = a[1]; dw = sw; dh = sh; }
      else if (a.length === 4) { dx = a[0]; dy = a[1]; dw = a[2]; dh = a[3]; }
      else { sx = a[0]; sy = a[1]; sw = a[2]; sh = a[3]; dx = a[4]; dy = a[5]; dw = a[6]; dh = a[7]; }
      if (!(sw > 0 && sh > 0)) return;
      const k = dw / sw, kh = dh / sh;
      const sm = ctx.imageSmoothingEnabled, q = ctx.imageSmoothingQuality;
      ctx.save();
      ctx.beginPath(); ctx.rect(dx, dy, dw, dh); ctx.clip();
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      try {
        for (const v of list) orig.call(ctx, v.img, dx + (v.x - sx) * k, dy + (v.y - sy) * kh, v.w * k, v.h * kh);
      } finally { ctx.restore(); ctx.imageSmoothingEnabled = sm; ctx.imageSmoothingQuality = q; }
    };
    proto.drawImage = function (this: CanvasRenderingContext2D, img: unknown, ...rest: unknown[]) {
      const a = rest as number[];
      const o = img && typeof img === 'object' ? img : undefined;
      const ov = o ? overlayArt.get(o) : undefined;
      // edition art first (Enhanced Edition, any HD level), then the HD level's image
      const hd = o ? (editionArtOn ? editionArt.get(o) : undefined) ?? (hdOn ? hdFor(o) : undefined) : undefined;
      if (!hd) {
        const r = orig.call(this, img, ...rest);
        if (ov) drawOverlays(this, ov, img as { width: number; height: number }, a);
        return r;
      }
      const src = img as { width: number; height: number };
      const k = hd.width / src.width, kh = hd.height / src.height;
      // HD art is resampled smoothly even where the original pixels are drawn crisp
      const sm = this.imageSmoothingEnabled, q = this.imageSmoothingQuality;
      this.imageSmoothingEnabled = true; this.imageSmoothingQuality = 'high';
      try {
        if (a.length === 2) orig.call(this, hd, a[0], a[1], src.width, src.height);
        else if (a.length === 4) orig.call(this, hd, a[0], a[1], a[2], a[3]);
        else orig.call(this, hd, a[0] * k, a[1] * kh, a[2] * k, a[3] * kh, a[4], a[5], a[6], a[7]);
      } finally { this.imageSmoothingEnabled = sm; this.imageSmoothingQuality = q; }
      if (ov) drawOverlays(this, ov, src, a);
    };
  }
}

export class UiImages {
  private buf: Uint8Array;
  private byName: Map<string, GdEntry>;
  private cache = new Map<string, HTMLCanvasElement[]>();
  /** pixel checksums of the decoded frames (the HD pack's match test) */
  private hashes = new Map<string, string[]>();
  /** sprites decoded fully opaque whatever their stored alpha (menu backgrounds, front-end.md 1.1) */
  private opaque = new Set<string>();

  /** archive key of the HD pack ("mainmenu.gd", "pimons/interface.gd") */
  private hdKey = '';
  /** pixels per logical pixel the art is shown at (HD frames are scaled to this once) */
  hdTarget = 2;

  private constructor(buf: Uint8Array, byName: Map<string, GdEntry>) { this.buf = buf; this.byName = byName; }

  static async load(race: number): Promise<UiImages> {
    return UiImages.loadPath(`Data/${RACE_UI_DIR[race] ?? 'PIMONS'}/interface.gd`);
  }

  /** any .gd archive read whole (interface.gd, mainmenu.gd) */
  static async loadPath(path: string): Promise<UiImages> {
    const buf = await fetchBytes(path);
    const ui = new UiImages(buf, parseGdIndex(buf, buf.length).byName);
    allUi.add(ui);
    ui.hdKey = path.toLowerCase().replace(/^data\//, '');
    // shown size: menus scale 800 x 600 to the window, the side panel 768 px of height
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const h = typeof window !== 'undefined' ? window.innerHeight : 768;
    ui.hdTarget = Math.max(1, (h * dpr) / (ui.hdKey.startsWith('mainmenu') ? 600 : 768));
    return ui;
  }

  has(name: string): boolean { return this.byName.has(name); }
  size(name: string): [number, number] | undefined {
    const e = this.byName.get(name);
    return e && [e.width, e.height];
  }
  /** decode these sprites fully opaque (call before the first get) */
  setOpaque(names: string[]): void { for (const n of names) this.opaque.add(n); }
  frameCount(name: string): number { return this.byName.get(name)?.frames ?? 0; }
  /** the sprite's stored top-left (some panel sprites carry their panel position, side-panel.md 2) */
  offset(name: string): [number, number] { const e = this.byName.get(name); return e ? [e.left, e.top] : [0, 0]; }

  private requestHd(name: string, frames: HTMLCanvasElement[]): void {
    const e = this.byName.get(name);
    if (!e) return;
    const hashes = this.hashes.get(name);
    frames.forEach((c, f) => { if (!hdMap.has(c)) loadHd(c, this.hdKey, name, f, e.dataLength, this.hdTarget, hashes?.[f]); });
  }

  loadMissingHd(): void { for (const [name, frames] of this.cache) this.requestHd(name, frames); }

  private requestEditionArt(name: string, frames: HTMLCanvasElement[]): void {
    frames.forEach((c, f) => loadEditionArt(c, this.hdKey, name, f, this.hdTarget));
  }

  /** edition art for every frame decoded so far (the edition switched to Enhanced) */
  loadEditionArt(): void { for (const [name, frames] of this.cache) this.requestEditionArt(name, frames); }

  /** decoded frame as a canvas (straight alpha), cached */
  get(name: string, frame = 0): HTMLCanvasElement | undefined {
    let frames = this.cache.get(name);
    if (!frames) {
      const e = this.byName.get(name);
      if (!e) return undefined;
      const rgba = decodeGdFrames(e, this.buf.subarray(e.dataOffset, e.dataOffset + e.dataLength), e.frames - 1, this.opaque.has(name), true);
      frames = rgba.map(px => toCanvas(px, e.width, e.height));
      this.cache.set(name, frames);
      this.hashes.set(name, rgba.map(px => pixelHash(px)));
      if (hdOn) this.requestHd(name, frames);
      if (editionArtOn) this.requestEditionArt(name, frames);
      frames.forEach((c, f) => loadOverlays(c, this.hdKey, name, f, this.hdTarget));   // every edition
    }
    return frames[Math.min(frame, frames.length - 1)];
  }
}

function toCanvas(px: Uint8Array, w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(px.buffer, px.byteOffset, px.length), w, h), 0, 0);
  return c;
}

// ------------------------------------------------------------------ fonts

/** a clip rectangle: only x .. x + w - 1, y .. y + h - 1 is drawn */
export interface TextClip { x: number; y: number; w: number; h: number; }

/**
 * A .dvf font rendered from a white coverage atlas, tinted per colour on demand; drawn and
 * measured by the original's rules (docs/formats/os-dvf-tdb.md, formats/text-layout.ts): glyph
 * fallback, the font's letter spacing, space width and fixed advance (dv7pts2: spacing 0, space 4;
 * dv10pta: 8 px per glyph), measured width with the last letter spacing, the original's word wrap.
 */
export class BitmapFont {
  readonly font: Font;
  readonly height: number;
  /** the font's spacing fields (os-dvf-tdb.md "Per-font spacing fields") */
  readonly sp: Spacing;
  private atlas: HTMLCanvasElement;
  private pos: Map<number, number>; // code -> x in atlas
  private tinted = new Map<string, HTMLCanvasElement>();

  /** `name`: the font file's name (its spacing fields); `file` / `fileLength`: the .dvf file, for
   *  the HD pack's atlas of this font */
  constructor(font: Font, name: string, file?: string, fileLength?: number) {
    this.font = font;
    this.height = font.height;
    this.sp = spacingOf(name);
    const { atlas, pos } = fontAtlas(font);
    this.atlas = atlas; this.pos = pos;
    if (file && fileLength) requestFontHd(atlas, file, fileLength, font);
  }

  /** measured width: the original's measure, the last letter spacing included */
  measure(text: string): number { return measureText(this.font, this.sp, text).w; }

  /** measured width and height (height 0 for a text with nothing measurable) */
  size(text: string): { w: number; h: number } { return measureText(this.font, this.sp, text); }

  private tint(color: string): HTMLCanvasElement {
    let t = this.tinted.get(color);
    if (!t) {
      t = tintAtlas(this.atlas, this.atlas.width, this.atlas.height, color);
      deriveHd(this.atlas, t, (s, w, h) => tintAtlas(s, w, h, color));
      this.tinted.set(color, t);
    }
    return t;
  }

  /** draw text with the top-left of its glyph boxes at (x, y) by the drawing rule; `clip`: only
   *  that rectangle is drawn (os-dvf-tdb.md "Clipping"). Returns the drawn advance (pen movement) */
  draw(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color = '#ffffff', clip?: TextClip): number {
    const lay = layoutText(this.font, this.sp, text);
    if (clip && (clip.w <= 0 || clip.h <= 0)) return lay.advance;
    const src = this.tint(color);
    const cx = Math.round(x), cy = Math.round(y);
    if (clip) { ctx.save(); ctx.beginPath(); ctx.rect(clip.x, clip.y, clip.w, clip.h); ctx.clip(); }
    // the code's last record is the copy the game shows (os-dvf-tdb.md "Loading")
    for (const { glyph: g, x: gx } of lay.glyphs) ctx.drawImage(src, this.pos.get(g.code)!, 0, g.width, this.height, cx + gx, cy, g.width, this.height);
    if (clip) ctx.restore();
    return lay.advance;
  }

  /** the original's word wrap to `width` px (os-dvf-tdb.md "Word wrap"); lines keep their
   *  trailing space */
  wrap(text: string, width: number): string[] { return wrapText(this.font, this.sp, text, width); }
}

export const FONT_FILES = ['8x8', 'dv7pts', 'dv7pts2', 'dv8pt', 'dv8pta', 'dv8ptc', 'dv10pt', 'dv10pta', 'dv14pt', 'dv18pt'] as const;
export type FontName = typeof FONT_FILES[number];

/** fonts some releases do not ship (the French GOG data has no 8x8.dvf and dv7pts.dvf): the
 *  font that stands in for them */
const FONT_STAND_IN: Partial<Record<FontName, FontName>> = { '8x8': 'dv8pt', dv7pts: 'dv7pts2' };

export async function loadFonts(): Promise<Map<FontName, BitmapFont>> {
  const out = new Map<FontName, BitmapFont>();
  await Promise.all(FONT_FILES.map(async n => {
    try { const b = await fetchBytes(`Data/${n}.dvf`); out.set(n, new BitmapFont(parseDvf(b), n, `${n}.dvf`, b.length)); }
    catch (err) { if (!FONT_STAND_IN[n]) throw err; }
  }));
  for (const n of FONT_FILES) {
    const sub = FONT_STAND_IN[n];
    if (!out.has(n) && sub && out.has(sub)) out.set(n, out.get(sub)!);
  }
  return out;
}
