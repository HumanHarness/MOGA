// <m3e-button>: the common button in five sizes and five colour styles. A toggle morphs round ↔ square as `selected`
// goes 0 → 1; `pressed` squishes its corners and `hovered` / `pressed` lay the state layer over it.
import { BUTTON_CSS, SIZES, buttonColors, buttonCorner, el, icon, show, stateLayer, font, type Size } from './m3e.ts';

type Props = { label: string; icon: string; variant: string; size: Size; shape: string; toggle: boolean; selected: number; pressed: number; hovered: number };

export default class M3eButton extends HTMLElement {
  renderAt(_t: number, p: Props) {
    const s = SIZES[p.size] ?? SIZES.s;
    const c = buttonColors(p.variant, p.selected, p.toggle);
    const r = buttonCorner(p.size, p.shape, p.selected, p.toggle, p.pressed);
    const layer = p.hovered * 0.08 + p.pressed * 0.1;
    const shadow =
      [c.border === 'transparent' ? '' : `inset 0 0 0 ${s.outline}px ${c.border}`, c.shadow ? 'var(--md-sys-elevation-level1)' : '']
        .filter(Boolean)
        .join(', ') || 'none';
    show(
      this,
      el(
        'button',
        {
          type: 'button',
          'aria-pressed': p.toggle ? String(p.selected >= 0.5) : undefined,
          style:
            BUTTON_CSS +
            `height:${s.h}px;padding-inline:${s.pad}px;gap:${s.gap}px;border-radius:${r}px;background:${stateLayer(c.bg === 'transparent' ? 'transparent' : c.bg, c.fg, layer)};color:${c.fg};font:${font(
              s.type,
            )};letter-spacing:var(--md-sys-typescale-${s.type}-tracking);box-shadow:${shadow};`,
        },
        icon(p.icon, s.icon),
        p.label,
      ),
    );
  }
}
