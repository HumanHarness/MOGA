// <laptop-frame>: a realistic laptop seen from the front, drawn (no photo, no maker's artwork): a thin black bezel with
// a camera, an aluminium lid edge, and a slim base with a thumb scoop, in the chosen finish. Its lid opens on a hinge in
// perspective (`open`, keyable, and on its own when it enters), and its screen shows a screenshot (`src`, scrolled by
// `scroll`) or lets the layers under it show through (`screen: transparent`).
import { ENTER, baseCss, clamp, finishOf, h, mix, screen, set, type Ctx } from './ui.ts';

type Props = { src: string; scroll: number; screen: string; finish: string; open: number; tiltX: number; shadow: boolean; enter: 'open' | 'rise' | 'none' };

/** The laptop inside a w × h box: the lid's screen is 16 : 10, the base a little wider than the lid. Returns the lid,
 * its screen and the base, in the box's pixels, so a layer meant for the screen can be placed on it. */
export function laptopBox(w: number, h: number) {
  // the whole laptop is about 1 : 0.66 (lid plus base)
  const lw = Math.min(w, h / 0.66);
  const lid = { w: lw * 0.8, h: lw * 0.8 * 0.655 };
  const base = { w: lw, h: lw * 0.028 };
  const x = (w - lw) / 2;
  const y = (h - (lid.h + base.h)) / 2;
  const side = lid.w * 0.018;
  const top = lid.w * 0.026;
  const bottom = lid.w * 0.03;
  return {
    lid: { x: x + (lw - lid.w) / 2, y, w: lid.w, h: lid.h, r: lid.w * 0.026 },
    screen: { x: x + (lw - lid.w) / 2 + side, y: y + top, w: lid.w - 2 * side, h: lid.h - top - bottom },
    base: { x, y: y + lid.h, w: base.w, h: base.h },
    inset: { side, top, bottom },
  };
}

export default class LaptopFrame extends HTMLElement {
  private p?: {
    lid: HTMLElement;
    bezel: HTMLElement;
    cam: HTMLElement;
    scr: ReturnType<typeof screen>;
    glare: HTMLElement;
    base: HTMLElement;
    scoop: HTMLElement;
    shade: HTMLElement;
    floor: HTMLElement;
    rig: HTMLElement;
  };

  build() {
    const scr = screen('screen');
    const cam = h('i', 'cam');
    const glare = h('div', 'glare');
    const bezel = h('div', 'bezel');
    const lid = h('div', 'lid', bezel, scr.el, cam, glare);
    const scoop = h('i', 'scoop');
    const base = h('div', 'base', scoop);
    const shade = h('div', 'shade');
    const floor = h('div', 'floor');
    const rig = h('div', 'rig', floor, lid, base, shade);
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('laptop-frame') +
          `
        laptop-frame .rig { position: absolute; inset: 0; perspective: 2600px; will-change: transform; }
        laptop-frame .lid { position: absolute; transform-origin: 50% 100%; backface-visibility: hidden; }
        laptop-frame .bezel, laptop-frame .glare { position: absolute; inset: 0; border-radius: inherit; }
        laptop-frame .screen { position: absolute; overflow: hidden; }
        laptop-frame .cam { position: absolute; border-radius: 50%; background: radial-gradient(circle, #1d2a44 0 30%, #050608 60%); }
        laptop-frame .base { position: absolute; }
        laptop-frame .scoop { position: absolute; top: 0; left: 50%; }
        laptop-frame .shade { position: absolute; pointer-events: none; }
        laptop-frame .floor { position: absolute; border-radius: 50%; filter: blur(18px); }
      `,
      ),
      rig,
    );
    this.p = { lid, bezel, cam, scr, glare, base, scoop, shade, floor, rig };
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (!this.p) this.build();
    const { lid, bezel, cam, scr, glare, base, scoop, shade, floor, rig } = this.p!;
    const W = ctx.width || 1200;
    const H = ctx.height || 800;
    const b = laptopBox(W, H);
    const f = finishOf(p.finish || 'silver');
    const px = (v: number) => `${v.toFixed(2)}px`;
    // the lid
    set(lid, 'left', px(b.lid.x));
    set(lid, 'top', px(b.lid.y));
    set(lid, 'width', px(b.lid.w));
    set(lid, 'height', px(b.lid.h));
    set(lid, 'borderRadius', `${px(b.lid.r)} ${px(b.lid.r)} ${px(b.lid.r * 0.25)} ${px(b.lid.r * 0.25)}`);
    set(lid, 'background', `linear-gradient(180deg, ${f.hi}, ${f.mid})`);
    set(lid, 'padding', '0');
    set(bezel, 'inset', px(Math.max(1, b.lid.w * 0.0025)));
    set(bezel, 'background', f.bezel);
    const sx = b.screen.x - b.lid.x;
    const sy = b.screen.y - b.lid.y;
    set(scr.el, 'left', px(sx));
    set(scr.el, 'top', px(sy));
    set(scr.el, 'width', px(b.screen.w));
    set(scr.el, 'height', px(b.screen.h));
    set(scr.el, 'borderRadius', px(b.lid.r * 0.25));
    const fill = p.screen === 'transparent' ? 'transparent' : p.screen ? p.screen : 'var(--md-sys-color-surface)';
    scr.draw(p.src || '', p.scroll || 0, ctx, fill);
    const cs = b.lid.w * 0.0075;
    set(cam, 'width', px(cs));
    set(cam, 'height', px(cs));
    set(cam, 'left', px((b.lid.w - cs) / 2));
    set(cam, 'top', px((sy - cs) / 2));
    // the base: a slab a little wider than the lid, lit from above, with a scoop to lift the lid
    set(base, 'left', px(b.base.x));
    set(base, 'top', px(b.base.y));
    set(base, 'width', px(b.base.w));
    set(base, 'height', px(b.base.h));
    set(
      base,
      'borderRadius',
      `${px(b.base.h * 0.15)} ${px(b.base.h * 0.15)} ${px(b.base.h * 1.6)} ${px(b.base.h * 1.6)} / ${px(b.base.h * 0.15)} ${px(b.base.h * 0.15)} ${px(b.base.h)} ${px(b.base.h)}`,
    );
    set(base, 'background', `linear-gradient(180deg, ${f.hi} 0%, ${f.mid} 35%, ${f.lo} 100%)`);
    set(scoop, 'width', px(b.base.w * 0.14));
    set(scoop, 'height', px(b.base.h * 0.38));
    set(scoop, 'marginLeft', px(-b.base.w * 0.07));
    set(scoop, 'borderRadius', `0 0 ${px(b.base.h)} ${px(b.base.h)}`);
    set(scoop, 'background', `linear-gradient(180deg, ${f.lo}, ${f.mid})`);
    // a shadow on the floor under the base
    set(floor, 'left', px(b.base.x + b.base.w * 0.06));
    set(floor, 'width', px(b.base.w * 0.88));
    set(floor, 'top', px(b.base.y + b.base.h * 0.6));
    set(floor, 'height', px(b.base.h * 1.4));
    set(floor, 'background', p.shadow === false ? 'transparent' : `rgba(0,0,0,${ctx.theme === 'dark' ? 0.6 : 0.3})`);
    // opening: the lid turns up on its hinge from lying flat; closed, its back (the finish) faces the viewer
    const k = p.enter === 'open' ? ctx.ease(ENTER, clamp((t - 0.1) / 1.3), 1) : 1;
    const open = clamp((p.open ?? 1) * k);
    const deg = mix(-92, 0, open);
    set(lid, 'transform', `rotateX(${deg.toFixed(3)}deg)`);
    // the screen lights as the lid comes up; the glass catches a sheen that slides with the angle
    set(scr.el, 'opacity', clamp((open - 0.35) / 0.4).toFixed(3));
    set(
      glare,
      'background',
      `linear-gradient(${(160 - open * 20).toFixed(1)}deg, rgba(255,255,255,${(0.1 + 0.06 * (1 - open)).toFixed(3)}) 0%, transparent 38%)`,
    );
    // shade under the hinge while the lid is low, so the base reads as lit from above
    set(shade, 'left', px(b.lid.x));
    set(shade, 'width', px(b.lid.w));
    set(shade, 'top', px(b.base.y - b.base.h * 0.4));
    set(shade, 'height', px(b.base.h * 0.4));
    set(shade, 'background', `linear-gradient(0deg, rgba(0,0,0,${(0.25 * (1 - open)).toFixed(3)}), transparent)`);
    // the whole laptop: rise in, or lean back
    const r = p.enter === 'rise' ? ctx.ease(ENTER, clamp(t / 0.9), 1) : 1;
    set(rig, 'opacity', p.enter === 'none' ? '1' : clamp((p.enter === 'rise' ? r : k + 0.4) * 1.6).toFixed(3));
    set(rig, 'transform', `translateY(${((1 - r) * b.lid.h * 0.15).toFixed(2)}px) rotateX(${(p.tiltX || 0).toFixed(2)}deg)`);
  }
}
