// <m3e-chip>: assist, filter, input and suggestion chips. A filter chip's check grows in as `selected` goes 0 → 1; an
// input chip carries a close icon; `pressed` lays the state layer over it.
import { BUTTON_CSS, clamp, el, icon, mix, role, show, stateLayer, font } from './m3e.ts';

type Props = { kind: string; label: string; icon: string; selected: number; elevated: boolean; pressed: number };

export default class M3eChip extends HTMLElement {
  renderAt(_t: number, p: Props) {
    const k = p.kind === 'filter' || p.kind === 'input' ? clamp(p.selected) : 0;
    const base = p.elevated ? role('surface-container-low') : 'transparent';
    const bg =
      k > 0 ? mix(base === 'transparent' ? `color-mix(in srgb, ${role('secondary-container')} 0%, transparent)` : base, role('secondary-container'), k) : base;
    const fg =
      k > 0 ? mix(role('on-surface-variant'), role('on-secondary-container'), k) : p.kind === 'assist' ? role('on-surface') : role('on-surface-variant');
    const lead = p.kind === 'filter' ? 'check' : p.icon;
    const w = p.kind === 'filter' ? 18 * k : p.icon ? 18 : 0;
    show(
      this,
      el(
        'button',
        {
          type: 'button',
          'aria-pressed': String(k >= 0.5),
          style:
            BUTTON_CSS.replace('justify-content:center;', '').replace('white-space:nowrap;', '') +
            `background-color:#0000;height:32px;padding-inline:${w > 0 ? 8 : 16}px ${p.kind === 'input' ? 8 : 16}px;gap:${w > 0 ? 8 * Math.min(1, w / 18) : 0}px;border-radius:var(--md-sys-shape-corner-small);background:${stateLayer(
              bg,
              fg,
              p.pressed * 0.1,
            )};color:${fg};font:${font('label-large')};box-shadow:${p.elevated ? 'var(--md-sys-elevation-level1)' : `inset 0 0 0 1px ${mix(role('outline-variant'), 'transparent', k)}`};`,
        },
        w > 0 &&
          el('span', { style: { width: w, overflow: 'hidden', display: 'flex' } }, icon(lead, 18, p.kind === 'assist' ? role('primary') : 'currentColor')),
        p.label,
        p.kind === 'input' && icon('x', 18),
      ),
    );
  }
}
