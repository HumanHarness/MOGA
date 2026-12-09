// <m3e-shape>: any of the M3 Expressive shapes, morphing from one to another (morph 0 → 1, springs overshoot), turned
// `rotation` degrees, with an optional Lucide icon in the middle. Filled, outlined (strokeWidth, with fillOpacity 0 a
// ring), or both; stretch "ends" grows it into a bar that keeps its ends round.
// Drawn every frame, often by the thousand in one poster: the face is built once and kept, and each frame sets only what
// changed (a new path only when its shape, size or turn did), so a still shape costs next to nothing.
import { icon, show, tokenCss } from './m3e.ts';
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

const NS = 'http://www.w3.org/2000/svg';

/** Sets an attribute only when it changes (or removes it for null), so an unchanged frame touches nothing. */
function attr(e: Element, k: string, v: string | null) {
  if (v === null) {
    if (e.hasAttribute(k)) e.removeAttribute(k);
  } else if (e.getAttribute(k) !== v) e.setAttribute(k, v);
}

export default class M3eShape extends HTMLElement {
  #box?: HTMLDivElement;
  #svg?: SVGSVGElement;
  #path?: SVGPathElement;
  #icon?: HTMLDivElement;
  #iconKey = '';
  #pathKey = '';

  renderAt(_t: number, p: Props) {
    if (!this.#box) {
      this.#box = document.createElement('div');
      this.#box.style.position = 'relative';
      this.#svg = document.createElementNS(NS, 'svg');
      this.#svg.style.display = 'block';
      this.#svg.style.overflow = 'visible';
      this.#path = document.createElementNS(NS, 'path');
      this.#svg.appendChild(this.#path);
      this.#box.appendChild(this.#svg);
      show(this, this.#box);
    }
    const box = this.#box,
      svg = this.#svg!,
      path = this.#path!;
    const w = `${p.width}px`,
      h = `${p.height}px`;
    if (box.style.width !== w) box.style.width = w;
    if (box.style.height !== h) box.style.height = h;
    attr(svg, 'width', String(p.width));
    attr(svg, 'height', String(p.height));
    // an outline sits inside the box: the shape is drawn smaller by half the stroke on every side
    const sw = Math.max(0, Number(p.strokeWidth) || 0),
      inset = Math.min(sw / 2, Math.min(p.width, p.height) / 2);
    const key = `${p.from} ${p.to} ${p.morph} ${p.width} ${p.height} ${inset} ${p.rotation} ${p.stretch}`;
    if (key !== this.#pathKey) {
      this.#pathKey = key;
      path.setAttribute('d', shapePath(p.from, p.to, p.morph, p.width - inset * 2, p.height - inset * 2, p.rotation, p.stretch));
    }
    attr(path, 'transform', inset ? `translate(${inset} ${inset})` : null);
    attr(path, 'fill', tokenCss(p.color));
    attr(path, 'fill-opacity', String(Math.max(0, Math.min(1, p.fillOpacity ?? 1))));
    // draw: how much of the outline shows, from the top going clockwise (1 the whole of it)
    const draw = Math.max(0, Math.min(1, p.draw ?? 1));
    attr(path, 'stroke', sw ? tokenCss(p.strokeColor || p.color) : null);
    attr(path, 'stroke-width', sw ? String(sw) : null);
    attr(path, 'stroke-linejoin', sw ? 'round' : null);
    attr(path, 'stroke-linecap', sw ? 'round' : null);
    attr(path, 'pathLength', sw && draw < 1 ? '1' : null);
    attr(path, 'stroke-dasharray', sw && draw < 1 ? `${draw} 2` : null);
    const iconKey = p.icon ? `${p.icon} ${Math.min(p.width, p.height) * 0.4} ${p.iconColor}` : '';
    if (iconKey !== this.#iconKey) {
      this.#iconKey = iconKey;
      this.#icon?.remove();
      this.#icon = undefined;
      const glyph = p.icon && icon(p.icon, Math.min(p.width, p.height) * 0.4, p.iconColor);
      if (glyph) {
        this.#icon = document.createElement('div');
        this.#icon.style.cssText = 'display:flex;align-items:center;justify-content:center;position:absolute;inset:0';
        this.#icon.appendChild(glyph);
        box.appendChild(this.#icon);
      }
    }
  }
}
