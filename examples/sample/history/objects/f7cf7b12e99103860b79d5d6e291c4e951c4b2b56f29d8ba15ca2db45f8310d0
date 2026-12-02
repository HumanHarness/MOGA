// <m3e-text-field>: filled and outlined text fields. `typed` (0 → 1) types the value in, `focused` (0 → 1) floats the
// label and colours the outline, and the caret blinks on `phase` (seconds) while it has focus.
import { clamp, el, icon, lerp, mix, role, show, font } from './m3e.ts';

type Props = { variant: string; label: string; value: string; typed: number; focused: number; phase: number; supporting: string; icon: string; width: number };

export default class M3eTextField extends HTMLElement {
  renderAt(_t: number, p: Props) {
    const f = clamp(p.focused);
    const chars = [...p.value];
    const shown = chars.slice(0, Math.round(clamp(p.typed) * chars.length)).join('');
    const up = clamp(Math.max(f, +(shown.length > 0)));
    const labelColor = mix(role('on-surface-variant'), role('primary'), f);
    const caret = f > 0.5 && Math.floor(p.phase * 2) % 2 === 0;
    const filled = p.variant === 'filled';
    const left = p.icon ? 52 : 16;
    show(
      this,
      el(
        'div',
        { style: `display:flex;flex-direction:column;box-sizing:border-box;font-family:var(--md-sys-typeface-plain);width:${p.width}px;gap:4px;` },
        el(
          'div',
          {
            style: {
              position: 'relative',
              height: 56,
              borderRadius: filled ? '4px 4px 0 0' : 4,
              background: filled ? role('surface-container-highest') : 'transparent',
              boxShadow: filled
                ? `inset 0 ${-lerp(1, 2, f)}px 0 ${mix(role('on-surface-variant'), role('primary'), f)}`
                : `inset 0 0 0 ${lerp(1, 2, f)}px ${mix(role('outline'), role('primary'), f)}`,
            },
          },
          p.icon && icon(p.icon, 24, role('on-surface-variant'), { position: 'absolute', left: 12, top: 16 }),
          el(
            'div',
            {
              style: {
                position: 'absolute',
                left: left - (filled ? 0 : 4 * up),
                top: filled ? lerp(16, 8, up) : lerp(16, -9, up),
                paddingInline: filled ? 0 : 4 * up,
                background: filled ? 'transparent' : up > 0 ? role('surface') : 'transparent',
                font: font(up > 0.5 ? 'body-small' : 'body-large'),
                fontSize: lerp(16, 12, up),
                color: labelColor,
              },
            },
            p.label,
          ),
          el(
            'div',
            {
              style: {
                position: 'absolute',
                left,
                top: filled ? 24 : 16,
                font: font('body-large'),
                color: role('on-surface'),
                display: 'flex',
                alignItems: 'center',
                height: 24,
              },
            },
            shown,
            el('span', { style: { width: 2, height: 20, marginLeft: 1, background: caret ? role('primary') : 'transparent' } }),
          ),
        ),
        p.supporting && el('div', { style: { font: font('body-small'), color: role('on-surface-variant'), paddingInline: 16 } }, p.supporting),
      ),
    );
  }
}
