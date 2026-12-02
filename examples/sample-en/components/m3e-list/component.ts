// <m3e-list>: M3 Expressive's segmented list. Each row is "icon|headline|supporting"; a selected row (0 → 1 per row)
// rounds its corners fully and turns secondary-container, its icon tile turning primary.
import { clamp, el, icon, lerp, mix, role, show, font } from './m3e.ts';

type Props = { items: string[]; selected: number[]; width: number; segmented: boolean };

export default class M3eList extends HTMLElement {
  renderAt(_t: number, p: Props) {
    const n = p.items.length;
    const COL = 'display:flex;flex-direction:column;box-sizing:border-box;font-family:var(--md-sys-typeface-plain);';
    show(
      this,
      el(
        'div',
        { role: 'list', style: COL + `width:${p.width}px;gap:${p.segmented ? 2 : 0}px;` },
        p.items.map((item, i) => {
          const [ic, head, sub] = item.split('|');
          const s = clamp(p.selected?.[i] ?? 0);
          const top = i === 0 ? 20 : 4,
            bottom = i === n - 1 ? 20 : 4,
            r = (x: number) => lerp(x, 28, s);
          return el(
            'div',
            {
              role: 'listitem',
              style:
                'display:flex;align-items:center;box-sizing:border-box;font-family:var(--md-sys-typeface-plain);' +
                `min-height:${sub ? 72 : 56}px;padding-inline:16px;gap:16px;border-radius:${p.segmented ? `${r(top)}px ${r(top)}px ${r(bottom)}px ${r(bottom)}px` : '0'};background:${mix(
                  p.segmented ? role('surface-container') : role('surface'),
                  role('secondary-container'),
                  s,
                )};color:${role('on-surface')};`,
            },
            ic &&
              el(
                'div',
                {
                  style: `display:flex;align-items:center;justify-content:center;width:40px;height:40px;border-radius:${lerp(20, 12, s)}px;background:${mix(role('primary-container'), role('primary'), s)};flex:none;`,
                },
                icon(ic, 20, mix(role('on-primary-container'), role('on-primary'), s)),
              ),
            el(
              'div',
              { style: COL + 'flex:1;padding-block:8px;' },
              el('div', { style: { font: font('body-large') } }, head),
              sub && el('div', { style: { font: font('body-medium'), color: role('on-surface-variant') } }, sub),
            ),
          );
        }),
      ),
    );
  }
}
