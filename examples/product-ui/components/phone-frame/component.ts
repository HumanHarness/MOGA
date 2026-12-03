// <phone-frame>: a realistic phone, drawn (no photo, no maker's artwork): a metal band in the chosen finish with light
// running along its edges, a black glass bezel, side buttons, a camera island (or punch hole), and a screen that shows
// a screenshot (`src`, scrolled by `scroll`) or lets the layers under it show through (`screen: transparent`). It can
// lean in perspective (tiltX, tiltY) and rises into place on its own.
import { ENTER, baseCss, clamp, finishOf, h, mix, screen, set, type Ctx } from './ui.ts';

type Props = {
  src: string;
  scroll: number;
  screen: string;
  model: 'island' | 'punch';
  finish: string;
  tiltX: number;
  tiltY: number;
  glare: number;
  shadow: boolean;
  enter: 'none' | 'rise' | 'scale';
};

/** The phone's outline inside a w × h box: 9 : 19.5, as large as fits, centred. Its screen is inset by `inset` of the
 * phone's width on every side, so a layer meant for the screen goes at that rectangle. */
export function phoneBox(w: number, h: number) {
  const pw = Math.min(w, h * (9 / 19.5));
  const ph = pw * (19.5 / 9);
  const band = pw * 0.012;
  const bezel = pw * 0.034;
  const inset = band + bezel;
  return {
    x: (w - pw) / 2,
    y: (h - ph) / 2,
    w: pw,
    h: ph,
    r: pw * 0.16,
    band,
    bezel,
    inset,
    screen: { x: (w - pw) / 2 + inset, y: (h - ph) / 2 + inset, w: pw - 2 * inset, h: ph - 2 * inset },
  };
}

export default class PhoneFrame extends HTMLElement {
  private p?: {
    device: HTMLElement;
    band: HTMLElement;
    glass: HTMLElement;
    scr: ReturnType<typeof screen>;
    island: HTMLElement;
    glare: HTMLElement;
    btns: HTMLElement[];
    stage: HTMLElement;
  };

  build() {
    const scr = screen('screen');
    const island = h('div', 'island');
    const glare = h('div', 'glare');
    const band = h('div', 'band');
    const glass = h('div', 'glass');
    const btns = [h('i', 'btn'), h('i', 'btn'), h('i', 'btn'), h('i', 'btn')];
    const device = h('div', 'device', ...btns, band, glass, scr.el, island, glare);
    const stage = h('div', 'stage', device);
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('phone-frame') +
          `
        phone-frame .stage { position: absolute; inset: 0; perspective: 2400px; }
        phone-frame .device { position: absolute; transform-style: preserve-3d; will-change: transform; }
        phone-frame .band, phone-frame .glass, phone-frame .screen, phone-frame .glare { position: absolute; }
        phone-frame .screen { overflow: hidden; }
        phone-frame .island { position: absolute; background: #000; border-radius: 999px; }
        phone-frame .glare { pointer-events: none; mix-blend-mode: screen; }
        phone-frame .btn { position: absolute; border-radius: 2px; }
      `,
      ),
      stage,
    );
    this.p = { device, band, glass, scr, island, glare, btns, stage };
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (!this.p) this.build();
    const { device, band, glass, scr, island, glare, btns } = this.p!;
    const W = ctx.width || 400;
    const H = ctx.height || 820;
    const b = phoneBox(W, H);
    const f = finishOf(p.finish);
    set(device, 'left', `${b.x.toFixed(2)}px`);
    set(device, 'top', `${b.y.toFixed(2)}px`);
    set(device, 'width', `${b.w.toFixed(2)}px`);
    set(device, 'height', `${b.h.toFixed(2)}px`);
    // the band: brushed metal, its light running along both long edges, a hairline highlight inside
    set(band, 'inset', '0');
    set(band, 'borderRadius', `${b.r.toFixed(2)}px`);
    set(band, 'background', `linear-gradient(90deg, ${f.lo} 0%, ${f.hi} 2.2%, ${f.mid} 6%, ${f.mid} 94%, ${f.hi} 97.8%, ${f.lo} 100%)`);
    set(
      band,
      'boxShadow',
      p.shadow === false
        ? `inset 0 0 0 ${(b.band * 0.35).toFixed(2)}px rgba(255,255,255,.18)`
        : `inset 0 0 0 ${(b.band * 0.35).toFixed(2)}px rgba(255,255,255,.18), 0 ${(b.w * 0.05).toFixed(1)}px ${(b.w * 0.14).toFixed(1)}px rgba(0,0,0,${ctx.theme === 'dark' ? 0.55 : 0.28}), 0 ${(b.w * 0.012).toFixed(1)}px ${(b.w * 0.025).toFixed(1)}px rgba(0,0,0,.25)`,
    );
    set(glass, 'inset', `${b.band.toFixed(2)}px`);
    set(glass, 'borderRadius', `${(b.r - b.band).toFixed(2)}px`);
    set(glass, 'background', f.bezel);
    set(scr.el, 'inset', `${b.inset.toFixed(2)}px`);
    set(scr.el, 'borderRadius', `${(b.r - b.inset * 0.75).toFixed(2)}px`);
    const fill = p.screen === 'transparent' ? 'transparent' : p.screen ? p.screen : 'var(--md-sys-color-surface)';
    // a transparent screen lets the layers under the phone show through it: cut the glass there too
    set(glass, 'clipPath', fill === 'transparent' ? `path(evenodd, '${ring(b)}')` : '');
    scr.draw(p.src || '', p.scroll || 0, ctx, fill);
    // the camera: a pill (island) or a hole, black glass with a faint lens
    const island_ = p.model !== 'punch';
    const iw = island_ ? b.w * 0.29 : b.w * 0.062;
    const ih = island_ ? b.w * 0.088 : b.w * 0.062;
    set(island, 'width', `${iw.toFixed(2)}px`);
    set(island, 'height', `${ih.toFixed(2)}px`);
    set(island, 'left', `${((b.w - iw) / 2).toFixed(2)}px`);
    set(island, 'top', `${(b.inset + b.w * 0.028).toFixed(2)}px`);
    set(
      island,
      'background',
      `radial-gradient(circle at ${island_ ? '78%' : '50%'} 50%, #1b2440 0, #0a0d16 ${(ih * 0.18).toFixed(1)}px, #000 ${(ih * 0.3).toFixed(1)}px)`,
    );
    // side buttons: action and two volume on the left, power on the right
    const bt = b.band * 1.6;
    const btn = (e: HTMLElement, left: boolean, y: number, len: number) => {
      set(e, 'width', `${bt.toFixed(2)}px`);
      set(e, 'height', `${(b.h * len).toFixed(2)}px`);
      set(e, 'top', `${(b.h * y).toFixed(2)}px`);
      set(e, 'left', left ? `${(-bt * 0.7).toFixed(2)}px` : `${(b.w - bt * 0.3).toFixed(2)}px`);
      set(e, 'background', `linear-gradient(90deg, ${left ? f.lo : f.mid}, ${f.hi}, ${left ? f.mid : f.lo})`);
    };
    btn(btns[0]!, true, 0.17, 0.045);
    btn(btns[1]!, true, 0.245, 0.075);
    btn(btns[2]!, true, 0.335, 0.075);
    btn(btns[3]!, false, 0.27, 0.11);
    // glass glare: a soft diagonal sheen over the screen, stronger as the phone leans toward the light
    const g = clamp((p.glare ?? 0.6) * (1 + (p.tiltY || 0) / 40));
    set(glare, 'inset', `${b.inset.toFixed(2)}px`);
    set(glare, 'borderRadius', `${(b.r - b.inset * 0.75).toFixed(2)}px`);
    set(
      glare,
      'background',
      `linear-gradient(118deg, rgba(255,255,255,${(0.22 * g).toFixed(3)}) 0%, rgba(255,255,255,${(0.06 * g).toFixed(3)}) 28%, transparent 42%)`,
    );
    // entrance and lean
    const k = p.enter === 'none' ? 1 : ctx.ease(ENTER, clamp(t / 0.9), 1);
    const rise = p.enter === 'rise' ? (1 - k) * b.h * 0.18 : 0;
    const sc = p.enter === 'scale' ? mix(0.86, 1, k) : 1;
    set(device, 'opacity', p.enter === 'none' ? '1' : clamp(k * 1.6).toFixed(3));
    set(
      device,
      'transform',
      `translateY(${rise.toFixed(2)}px) rotateX(${(p.tiltX || 0).toFixed(2)}deg) rotateY(${(p.tiltY || 0).toFixed(2)}deg) scale(${sc.toFixed(4)})`,
    );
  }
}

/** The glass ring between the band and the screen, as an even-odd path: the outer rounded rect minus the screen's. */
function ring(b: ReturnType<typeof phoneBox>): string {
  const rr = (x: number, y: number, w: number, hh: number, r: number) =>
    `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + hh - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + hh}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + hh - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
  const gw = b.w - 2 * b.band;
  const gh = b.h - 2 * b.band;
  const s = b.inset - b.band;
  return rr(0, 0, gw, gh, b.r - b.band) + rr(s, s, gw - 2 * s, gh - 2 * s, b.r - b.inset * 0.75);
}
