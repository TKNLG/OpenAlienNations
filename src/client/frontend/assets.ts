// Front-end assets: mainmenu.gd sprites, the four menu fonts, DV.tdb strings and the button
// click sound. Spec: docs/ui/front-end.md 1.1-1.3, 7.

import { parseDvf, type Font } from '../../formats/dvf.ts';
import { parseTdb } from '../../formats/tdb.ts';
import { layoutText, measureText, spacingOf, wrapText, type Spacing } from '../../formats/text-layout.ts';
import { fetchBytes } from '../data.ts';
import { UiImages, deriveHd, fontAtlas, requestFontHd, tintAtlas } from '../ui-assets.ts';

/** backgrounds drawn fully opaque even where the file stores alpha 0 (1.1) */
const OPAQUE_BACKGROUNDS = ['MAINMENU', 'RASSENWAHL', 'BRIEFINGSCREEN', 'LOADING'];

export type MenuFontName = 'dv7pts2' | 'dv10pt' | 'dv14pt' | 'dv18pt';
const FONT_NAMES: MenuFontName[] = ['dv7pts2', 'dv10pt', 'dv14pt', 'dv18pt'];

/** a clip rectangle: only x .. x + w - 1, y .. y + h - 1 is drawn */
export interface ClipRect { x: number; y: number; w: number; h: number; }

/**
 * A .dvf font drawn and measured by the original's rules (docs/formats/os-dvf-tdb.md, through
 * formats/text-layout.ts): the glyph fallback (' and ` use ´, ä ö ü use Ä Ö Ü, a..z use A..Z), the
 * font's letter spacing, space width and fixed advance (dv7pts2: spacing 0, space 4), a measured
 * width that keeps the last letter spacing, and the original's word wrap.
 */
export class MenuFont {
  readonly height: number;
  readonly baseline: number;
  readonly font: Font;
  /** the font's spacing fields (os-dvf-tdb.md "Per-font spacing fields") */
  readonly sp: Spacing;
  private atlas: HTMLCanvasElement;
  private pos: Map<number, number>;
  private tints = new Map<string, HTMLCanvasElement>();

  /** `name`: the font file's name (its spacing fields); `file` / `fileLength`: the .dvf file, for
   *  the HD pack's atlas of this font */
  constructor(font: Font, name: string, file?: string, fileLength?: number) {
    this.font = font;
    this.height = font.height;
    this.baseline = font.baseline;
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
    let t = this.tints.get(color);
    if (!t) {
      t = tintAtlas(this.atlas, this.atlas.width, this.atlas.height, color);
      deriveHd(this.atlas, t, (s, w, h) => tintAtlas(s, w, h, color));
      this.tints.set(color, t);
    }
    return t;
  }

  /** draw with the top-left of the glyph box at (x, y), by the drawing rule; `clip`: only that
   *  rectangle is drawn (os-dvf-tdb.md "Clipping") */
  draw(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, clip?: ClipRect): void {
    if (clip && (clip.w <= 0 || clip.h <= 0)) return;
    const src = this.tint(color);
    const cx = Math.round(x), cy = Math.round(y);
    if (clip) { ctx.save(); ctx.beginPath(); ctx.rect(clip.x, clip.y, clip.w, clip.h); ctx.clip(); }
    for (const { glyph: g, x: gx } of layoutText(this.font, this.sp, text).glyphs) {
      // the code's last record is the copy the game shows (os-dvf-tdb.md "Loading")
      ctx.drawImage(src, this.pos.get(g.code)!, 0, g.width, this.height, cx + gx, cy, g.width, this.height);
    }
    if (clip) ctx.restore();
  }

  /** the original's word wrap to `width` px (os-dvf-tdb.md "Word wrap"); lines keep their
   *  trailing space */
  wrap(text: string, width: number): string[] { return wrapText(this.font, this.sp, text, width); }
}

/** everything the menus draw with */
export class MenuAssets {
  readonly images: UiImages;
  private fonts: Map<MenuFontName, MenuFont>;
  private strings: Map<number, string>;
  private tinted = new Map<string, HTMLCanvasElement>();
  private clickEl: HTMLAudioElement | null = null;
  /** effect volume 0..1 and master switch, set from the settings */
  effectVolume = 1;
  soundOn = true;

  private constructor(images: UiImages, fonts: Map<MenuFontName, MenuFont>, strings: Map<number, string>) {
    this.images = images; this.fonts = fonts; this.strings = strings;
  }

  static async load(): Promise<MenuAssets> {
    const [images, fonts, strings] = await Promise.all([
      UiImages.loadPath('Data/mainmenu.gd'),
      Promise.all(FONT_NAMES.map(async n => { const b = await fetchBytes(`Data/${n}.dvf`); return [n, new MenuFont(parseDvf(b), n, `${n}.dvf`, b.length)] as const; })),
      fetchBytes('Data/DV.tdb').then(parseTdb).then(async st => {
        // Gold Edition: Addon.tdb adds ids 325..330 ("Addon:", "Addon Kampagnen", ...)
        try { for (const [k, v] of parseTdb(await fetchBytes('Data/Addon.tdb'))) if (!st.has(k)) st.set(k, v); } catch { /* base install */ }
        return st;
      }),
    ]);
    images.setOpaque(OPAQUE_BACKGROUNDS);
    return new MenuAssets(images, new Map(fonts), strings);
  }

  font(n: MenuFontName): MenuFont { return this.fonts.get(n)!; }

  /** DV.tdb string by id */
  s(id: number): string { return this.strings.get(id) ?? `#${id}`; }

  img(name: string, frame = 0): HTMLCanvasElement | undefined { return this.images.get(name, frame); }

  /** a sprite frame with a colour laid over its opaque pixels (hover / disabled look, 8) */
  tintedImg(name: string, frame: number, color: string, strength: number): HTMLCanvasElement | undefined {
    const key = `${name}#${frame}#${color}#${strength}`;
    let t = this.tinted.get(key);
    if (!t) {
      const src = this.img(name, frame);
      if (!src) return undefined;
      const make = (s: CanvasImageSource, w: number, h: number) => {
        const out = document.createElement('canvas');
        out.width = w; out.height = h;
        const c = out.getContext('2d')!;
        c.drawImage(s, 0, 0, w, h);
        c.globalCompositeOperation = 'source-atop';
        c.globalAlpha = strength;
        c.fillStyle = color;
        c.fillRect(0, 0, w, h);
        return out;
      };
      t = make(src, src.width, src.height);
      deriveHd(src, t, make);
      this.tinted.set(key, t);
    }
    return t;
  }

  /** button press sound: effect 42 = Data/SOUND/Sfx_042.wav (1.2, 7) */
  click(): void {
    if (!this.soundOn || this.effectVolume <= 0) return;
    this.clickEl ??= new Audio('/game/Data/SOUND/Sfx_042.wav');
    const a = this.clickEl.cloneNode() as HTMLAudioElement;
    a.volume = this.effectVolume;
    a.play().catch(() => { /* blocked or missing: silent */ });
  }
}
