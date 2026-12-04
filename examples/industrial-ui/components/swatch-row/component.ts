// <swatch-row>: a row of colour swatches filling up from the bottom one after another, each a square with a corner cut
// and its name under it (names from the kit: yellow, lime, ice, amber, or any hex). The current one (keyframe `active`)
// has an ink bar under it. Use one swatch beside a preset's name, or several to show a set. Fills its box.
import {
  ACCENTS,
  baseCss,
  cut,
  decode,
  exitStyle,
  h,
  MECH,
  palette,
  rows,
  set,
  step,
  text,
  useFont,
  themeOf,
  type Ctx,
  type Look,
  typeSize,
  weightVars,
} from './kit.ts';

type Props = Look & { swatches: string; active: number; names: boolean };

export default class SwatchRow extends HTMLElement {
  private root?: HTMLElement;

  renderAt(t: number, p: Props, ctx: Ctx) {
    weightVars(this, ctx);
    if (!this.root) {
      this.root = h('div', 'root');
      this.replaceChildren(
        h(
          'style',
          '',
          baseCss('swatch-row') +
            ` swatch-row .root { position: absolute; inset: 0; display: flex; align-items: flex-start; }
              swatch-row .sw { position: relative; }
              swatch-row .sw .chip { position: absolute; left: 0; top: 0; right: 0; transform-origin: 0 100%; }
              swatch-row .sw .bar { position: absolute; left: 0; right: 0; transform-origin: 0 0; }
              swatch-row .sw .name { position: absolute; left: 0; }`,
        ),
        this.root,
      );
    }
    useFont(ctx);
    const c = palette(themeOf(p, ctx), p.accent, p.paper);
    const list = rows(p.swatches ?? '')
      .flat()
      .flatMap((x) => x.split(','))
      .map((x) => x.trim())
      .filter(Boolean);
    const n = Math.max(1, list.length);
    const W = ctx.width || 600,
      H = ctx.height || 160;
    const names = p.names !== false;
    const side = Math.min(H - (names ? 40 : 0), (W - (n - 1) * 20) / n);
    const gap = n > 1 ? Math.min(28, (W - side * n) / (n - 1)) : 0;
    set(this.root, 'gap', `${gap}px`);
    if (this.root.childElementCount !== list.length)
      this.root.replaceChildren(...list.map(() => h('div', 'sw', h('i', 'chip'), h('i', 'bar'), h('div', 'eyebrow name'))));
    list.forEach((name, i) => {
      const e = this.root!.children[i] as HTMLElement;
      const [chip, bar, label] = [...e.children] as HTMLElement[];
      set(e, 'width', `${side}px`);
      set(e, 'height', `${H}px`);
      const k = step(t, i * 0.1, 0.45, MECH);
      set(chip!, 'height', `${side}px`);
      set(chip!, 'background', ACCENTS[name] ?? name);
      set(chip!, 'clipPath', cut(side, side, { br: side * 0.14 }));
      set(chip!, 'transform', `scaleY(${k.toFixed(4)})`);
      set(bar!, 'top', `${side + 8}px`);
      set(bar!, 'height', '4px');
      set(bar!, 'background', c.trace);
      set(bar!, 'transform', `scaleX(${Math.round(p.active ?? -1) === i ? step(t, 0.5, 0.3, MECH).toFixed(4) : 0})`);
      set(label!, 'display', names ? 'block' : 'none');
      set(label!, 'top', `${side + 18}px`);
      set(label!, 'fontSize', `${Math.max(typeSize(ctx, 'micro'), side * 0.11).toFixed(1)}px`);
      set(label!, 'color', c.ink2);
      text(
        label!,
        decode(
          name,
          step(t, i * 0.1 + 0.2, 0.36, (x) => x),
          ctx.frame,
          5 + i,
        ),
      );
    });
    exitStyle(this.root, t, ctx, p.exit);
  }
}
