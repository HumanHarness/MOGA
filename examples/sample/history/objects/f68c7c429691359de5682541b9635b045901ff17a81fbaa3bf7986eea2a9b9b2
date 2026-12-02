// <m3e-shape>: any of the M3 Expressive shapes, morphing from one to another (morph 0 → 1, springs overshoot), turned
// `rotation` degrees, with an optional Lucide icon in the middle.
import { el, icon, show, tokenCss } from './m3e.ts';
import { shapePath } from './shapes.ts';

type Props = { from: string; to: string; morph: number; rotation: number; width: number; height: number; color: string; icon: string; iconColor: string };

export default class M3eShape extends HTMLElement {
  renderAt(_t: number, p: Props) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('width', String(p.width));
    svg.setAttribute('height', String(p.height));
    svg.style.display = 'block';
    svg.style.overflow = 'visible';
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', shapePath(p.from, p.to, p.morph, p.width, p.height, p.rotation));
    path.setAttribute('fill', tokenCss(p.color));
    svg.appendChild(path);
    show(
      this,
      el(
        'div',
        { style: { position: 'relative', width: p.width, height: p.height } },
        svg,
        p.icon &&
          el(
            'div',
            { style: 'display:flex;align-items:center;justify-content:center;position:absolute;inset:0' },
            icon(p.icon, Math.min(p.width, p.height) * 0.4, p.iconColor),
          ),
      ),
    );
  }
}
