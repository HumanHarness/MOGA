// <m3e-shape>: any of the M3 Expressive shapes, morphing from one to another (morph 0 → 1, springs overshoot), turned
// `rotation` degrees, with an optional Lucide icon in the middle. Filled, outlined (strokeWidth, with fillOpacity 0 a
// ring), or both; stretch "ends" grows it into a bar that keeps its ends round.
import { el, icon, show, tokenCss } from './m3e.ts';
import { shapePath, type Stretch } from './shapes.ts';

type Props = {
  from: string;
  to: string;
  morph: number;
  rotation: number;
  width: number;
  height: number;
  stretch: Stretch;
  color: string;
  fillOpacity: number;
  strokeWidth: number;
  strokeColor: string;
  draw: number;
  icon: string;
  iconColor: string;
};

export default class M3eShape extends HTMLElement {
  renderAt(_t: number, p: Props) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('width', String(p.width));
    svg.setAttribute('height', String(p.height));
    svg.style.display = 'block';
    svg.style.overflow = 'visible';
    const path = document.createElementNS(NS, 'path');
    // an outline sits inside the box: the shape is drawn smaller by half the stroke on every side
    const sw = Math.max(0, Number(p.strokeWidth) || 0),
      inset = Math.min(sw / 2, Math.min(p.width, p.height) / 2);
    const d = shapePath(p.from, p.to, p.morph, p.width - inset * 2, p.height - inset * 2, p.rotation, p.stretch);
    path.setAttribute('d', d);
    if (inset) path.setAttribute('transform', `translate(${inset} ${inset})`);
    path.setAttribute('fill', tokenCss(p.color));
    path.setAttribute('fill-opacity', String(Math.max(0, Math.min(1, p.fillOpacity ?? 1))));
    if (sw) {
      path.setAttribute('stroke', tokenCss(p.strokeColor || p.color));
      path.setAttribute('stroke-width', String(sw));
      path.setAttribute('stroke-linejoin', 'round');
      path.setAttribute('stroke-linecap', 'round');
      // draw: how much of the outline shows, from the top going clockwise (1 the whole of it)
      const draw = Math.max(0, Math.min(1, p.draw ?? 1));
      if (draw < 1) {
        path.setAttribute('pathLength', '1');
        path.setAttribute('stroke-dasharray', `${draw} 2`);
      }
    }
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
