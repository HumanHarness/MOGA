// <m3e-icon-button>: an icon-only button in five sizes and three widths. A toggle morphs round ↔ square and changes
// colour as `selected` goes 0 → 1; `pressed` squishes its corners and lays the state layer over it.
import { BUTTON_CSS, SIZES, buttonColors, buttonCorner, el, icon, show, stateLayer, type Size } from './m3e.ts';

type Props = { icon: string; variant: string; size: Size; width: string; shape: string; toggle: boolean; selected: number; pressed: number };

export default class M3eIconButton extends HTMLElement {
  renderAt(_t: number, p: Props) {
    const s = SIZES[p.size] ?? SIZES.s;
    const c = buttonColors(p.variant === 'standard' ? 'standard' : p.variant, p.selected, p.toggle);
    const r = buttonCorner(p.size, p.shape, p.selected, p.toggle, p.pressed);
    const w = p.width === 'narrow' ? s.narrow : p.width === 'wide' ? s.wide : s.h;
    show(
      this,
      el(
        'button',
        {
          type: 'button',
          'aria-label': p.icon,
          'aria-pressed': p.toggle ? String(p.selected >= 0.5) : undefined,
          style:
            BUTTON_CSS +
            `width:${w}px;height:${s.h}px;border-radius:${r}px;color:${c.fg};background:${stateLayer(c.bg, c.fg, p.pressed * 0.1)};box-shadow:${
              c.border === 'transparent' ? 'none' : `inset 0 0 0 ${s.outline}px ${c.border}`
            };`,
        },
        icon(p.icon, s.icon),
      ),
    );
  }
}
