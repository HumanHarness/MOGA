// <m3e-shape>: any of the M3 Expressive shapes, morphing from one to another (morph 0 → 1, springs overshoot), turned
// `rotation` degrees, with an optional Lucide icon in the middle. Filled, outlined (strokeWidth, with fillOpacity 0 a
// ring), or both; stretch "ends" grows it into a bar that keeps its ends round.
// Drawn every frame, often by the thousand in one poster: the face is built once and kept, and each frame sets only what
// changed (a new path only when its shape, size or turn did), so a still shape costs next to nothing. While the preview
// plays, a host may instead hand it a canvas shared by many shapes (`paint`), which costs far less than a thousand SVGs.
import { icon, show, tokenCss } from './m3e.ts';
import { shapePath, shapePoints, type Stretch } from './shapes.ts';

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

/** A colour as a canvas takes it: a token read in the theme shown; null for a CSS variable or mix the canvas cannot read. */
function canvasColour(v: string, ctx: { token: (name: string) => unknown }): string | null {
  const c = /^\{[a-z0-9.-]+\}$/i.test(v) ? String(ctx.token(v) ?? '') : v;
  return !c || /var\(|color-mix/.test(c) ? null : c;
}

/** The outline shapePath draws, as a canvas path (no SVG string to build and parse again). */
function outline(points: [number, number][], w: number, h: number, rotate: number, stretch: Stretch): Path2D {
  const a = (rotate * Math.PI) / 180,
    cos = Math.cos(a),
    sin = Math.sin(a);
  const r = Math.min(w, h) / 2,
    ends = stretch === 'ends' && w !== h,
    gapX = ends ? Math.max(0, w / 2 - r) : 0,
    gapY = ends ? Math.max(0, h / 2 - r) : 0;
  const side = (v: number) => Math.max(-1, Math.min(1, v / 0.02));
  const path = new Path2D();
  points.forEach(([x, y], i) => {
    const tx = x * cos - y * sin,
      ty = x * sin + y * cos;
    const X = ends ? tx * r + side(tx) * gapX + w / 2 : tx * (w / 2) + w / 2,
      Y = ends ? ty * r + side(ty) * gapY + h / 2 : ty * (h / 2) + h / 2;
    if (i) path.lineTo(X, Y);
    else path.moveTo(X, Y);
  });
  path.closePath();
  return path;
}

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

  #outline?: Path2D;
  #outlineKey = '';

  /** Draws the shape into a canvas placed at its box (0,0 to width,height); false where only the SVG can (an icon, a
   * partly drawn outline, a colour the canvas cannot read). */
  paint(g: CanvasRenderingContext2D, _t: number, p: Props, ctx: { token: (name: string) => unknown }) {
    const sw = Math.max(0, Number(p.strokeWidth) || 0);
    if (p.icon || (sw && Math.max(0, Math.min(1, p.draw ?? 1)) < 1)) return false;
    const fill = canvasColour(p.color, ctx),
      stroke = sw ? canvasColour(p.strokeColor || p.color, ctx) : '';
    if (fill === null || stroke === null) return false;
    const inset = Math.min(sw / 2, Math.min(p.width, p.height) / 2);
    const key = `${p.from} ${p.to} ${p.morph} ${p.width} ${p.height} ${inset} ${p.rotation} ${p.stretch}`;
    if (key !== this.#outlineKey) {
      this.#outlineKey = key;
      this.#outline = outline(shapePoints(p.from, p.to, p.morph), p.width - inset * 2, p.height - inset * 2, p.rotation, p.stretch);
    }
    // as the SVG: width × height from the box's top left, an outline inset by half its stroke
    g.translate(inset, inset);
    const a = g.globalAlpha;
    g.globalAlpha = a * Math.max(0, Math.min(1, p.fillOpacity ?? 1));
    g.fillStyle = fill;
    g.fill(this.#outline!);
    g.globalAlpha = a;
    if (sw) {
      g.lineWidth = sw;
      g.lineJoin = 'round';
      g.lineCap = 'round';
      g.strokeStyle = stroke;
      g.stroke(this.#outline!);
    }
  }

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
