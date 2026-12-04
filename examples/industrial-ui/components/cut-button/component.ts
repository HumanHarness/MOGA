// <cut-button>: why a cut corner means "press me", shown side by side. On the left a square card that only shows a
// state; on the right a card with two corners cut off, an action. A pointer glides in and presses it at `pressAt`: the
// accent wipes across it from the left, the card dips, and its result line decodes in. A caption under both.
// Fills its box (about 640 × 300 reads well).
import {
  baseCss,
  CJK,
  clamp,
  cut,
  decode,
  exitStyle,
  h,
  MECH,
  mix,
  palette,
  s,
  set,
  SNAP,
  step,
  text,
  useFont,
  themeOf,
  type Ctx,
  type Look,
  font,
  weightVars,
  weightCss,
  weight,
} from './kit.ts';

type Props = Look & {
  stateLabel: string;
  stateTitle: string;
  stateNote: string;
  actLabel: string;
  actTitle: string;
  actDone: string;
  caption: string;
  pressAt: number;
  pointer: boolean;
};

export default class CutButton extends HTMLElement {
  private p?: Record<string, HTMLElement>;

  build() {
    const card = () => h('div', 'card', h('i', 'fill'), h('div', 'eyebrow lab'), h('div', 'title cjk'), h('div', 'note cjk'));
    const state = card();
    const act = card();
    act.classList.add('act');
    const caption = h('div', 'caption cjk');
    const ptr = h('div', 'ptr');
    ptr.append(
      s(
        'svg',
        { viewBox: '0 0 24 24', width: '100%', height: '100%' },
        s('path', { d: 'M3 2 L3 20 L8 15.5 L11.5 22 L14.5 20.6 L11 14.2 L18 14.2 Z', 'stroke-linejoin': 'round' }),
      ) as unknown as Node,
    );
    const root = h('div', 'root', state, act, caption, ptr);
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('cut-button') +
          `
        cut-button .root { position: absolute; inset: 0; }
        cut-button .card { position: absolute; overflow: hidden; }
        cut-button .card .fill { position: absolute; inset: 0; transform-origin: 0 0; }
        cut-button .card .lab, cut-button .card .title, cut-button .card .note { position: absolute; left: 7%; }
        cut-button .card .title { font-weight: ${weightCss('black')}; white-space: nowrap; }
        cut-button .card .note { white-space: nowrap; }
        cut-button .caption { position: absolute; left: 0; white-space: nowrap; font-weight: ${weightCss('bold')}; }
        cut-button .ptr { position: absolute; }
      `,
      ),
      root,
    );
    this.p = { root, state, act, caption, ptr };
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    weightVars(this, ctx);
    if (!this.p) this.build();
    useFont(ctx);
    const q = this.p!;
    const c = palette(themeOf(p, ctx), p.accent, p.paper);
    const W = ctx.width || 640,
      H = ctx.height || 300;
    const u = W / 640;
    const px = (v: number) => `${(v * u).toFixed(2)}px`;
    const f = ctx.frame;
    const cw = 270 * u,
      ch = 200 * u;
    const press = p.pressAt ?? 1.4;

    const lay = (e: HTMLElement, x: number, kin: number) => {
      set(e, 'left', `${x}px`);
      set(e, 'top', '0px');
      set(e, 'width', `${cw}px`);
      set(e, 'height', `${ch}px`);
      set(e, 'opacity', clamp(kin * 1.6).toFixed(3));
      const [, lab, title, note] = [...e.children] as HTMLElement[];
      set(lab!, 'top', px(22));
      set(lab!, 'fontSize', font(ctx, 'micro', u));
      set(title!, 'top', px(56));
      set(title!, 'fontSize', font(ctx, 'lead', u));
      set(title!, 'fontFamily', CJK);
      set(note!, 'top', px(146));
      set(note!, 'fontSize', font(ctx, 'label', u));
    };
    // the state card: square, a hairline round it
    const ks = step(t, 0, 0.32, SNAP);
    lay(q.state!, 0, ks);
    set(q.state!, 'background', c.panel);
    set(q.state!, 'boxShadow', `inset 0 0 0 ${Math.max(1, u).toFixed(2)}px ${c.ink}`);
    set(q.state!, 'transform', `translateY(${((1 - ks) * 10 * u).toFixed(2)}px)`);
    const [sf, sl, st, sn] = [...q.state!.children] as HTMLElement[];
    set(sf!, 'display', 'none');
    text(
      sl!,
      decode(
        p.stateLabel ?? '',
        step(t, 0.05, 0.36, (x) => x),
        f,
        3,
      ),
    );
    set(sl!, 'color', c.ink2);
    text(st!, p.stateTitle ?? '');
    text(sn!, p.stateNote ?? '');
    set(sn!, 'color', c.ink2);

    // the action card: cut at two corners, pressed by the pointer
    const ka = step(t, 0.1, 0.32, SNAP);
    const x2 = W - cw;
    lay(q.act!, x2, ka);
    const kp = step(t, press, 0.28, MECH);
    const dip = t >= press && t < press + 0.1 ? 1 : 0;
    set(q.act!, 'background', c.chip);
    set(q.act!, 'clipPath', cut(cw, ch, { tr: 30 * u, bl: 0 }));
    set(q.act!, 'transform', `translateY(${((1 - ka) * 10 * u + dip * 3 * u).toFixed(2)}px)`);
    const [af, al, at, an] = [...q.act!.children] as HTMLElement[];
    set(af!, 'background', c.signal);
    set(af!, 'transform', `scaleX(${kp.toFixed(4)})`);
    text(
      al!,
      decode(
        p.actLabel ?? '',
        step(t, 0.15, 0.36, (x) => x),
        f,
        5,
      ),
    );
    set(al!, 'color', kp > 0.3 ? c.onSignal : c.ink2);
    text(at!, p.actTitle ?? '');
    set(at!, 'color', kp > 0.4 ? c.onSignal : c.ink);
    text(
      an!,
      t < press + 0.18
        ? ''
        : decode(
            p.actDone ?? '',
            step(t, press + 0.18, 0.36, (x) => x),
            f,
            7,
          ),
    );
    set(an!, 'color', c.onSignal);
    set(an!, 'fontWeight', String(weight(ctx, 'bold')));

    // the caption
    text(q.caption!, p.caption ?? '');
    set(q.caption!, 'top', `${ch + 34 * u}px`);
    set(q.caption!, 'fontSize', font(ctx, 'label', u));
    set(q.caption!, 'fontFamily', CJK);
    set(q.caption!, 'color', c.ink);
    set(q.caption!, 'opacity', step(t, 0.3, 0.4).toFixed(3));

    // the pointer: glides from below right to the card's middle, presses, rests
    const show = p.pointer !== false;
    set(q.ptr!, 'display', show ? 'block' : 'none');
    if (show) {
      const kg = step(t, press - 0.7, 0.62, MECH);
      const tx = mix(W + 30 * u, x2 + cw * 0.55, kg),
        ty = mix(H + 20 * u, ch * 0.62, kg);
      const sz = 34 * u * (dip ? 0.88 : 1);
      set(q.ptr!, 'left', `${tx}px`);
      set(q.ptr!, 'top', `${ty}px`);
      set(q.ptr!, 'width', `${sz}px`);
      set(q.ptr!, 'height', `${sz}px`);
      set(q.ptr!, 'opacity', clamp(kg * 3).toFixed(3));
      const path = q.ptr!.querySelector('path')!;
      path.setAttribute('fill', c.ink);
      path.setAttribute('stroke', c.panel);
      path.setAttribute('stroke-width', '1.4');
    }
    exitStyle(q.root!, t, ctx, p.exit);
  }
}
