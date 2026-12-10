import type { paintedView } from './host-view.ts';
import type { Box } from './region.ts';

/** Whether a nested composition shows nothing at the time shown: past its end (no loop or hold) its box stays laid out
 * but its picture is gone (runtime.ts hides its `.precomp`), so picking, nearby and outlines never find it there. */
function ended(l: HTMLElement) {
  if (!l.classList.contains('composition')) return false;
  const inner = l.querySelector<HTMLElement>(':scope > .precomp');
  return !inner || inner.style.display === 'none';
}
export const visible = (l: HTMLElement) => {
  if (ended(l)) return false;
  const b = l.getBoundingClientRect();
  return b.width > 0 && b.height > 0 && getComputedStyle(l).opacity !== '0' && getComputedStyle(l).visibility !== 'hidden';
};
/** Past this many parts, a component's drawing is not walked: its box stands for it. */
const INK_PARTS = 400;
const SHAPES = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'image', 'use']);
/** What a component or a nested composition draws inside its box (screen pixels): the union of its parts that paint
 * (a fill, a border, a shadow, a picture, a shape, words), into its shadow root too. A chart's bar that grows inside a
 * box that stays put, or a card that scales inside it, is framed as drawn. Null when nothing shows or it is too big
 * to walk. */
function ink(root: HTMLElement) {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity,
    seen = 0;
  const add = (r: DOMRect) => {
    if (r.width < 0.5 && r.height < 0.5) return;
    x0 = Math.min(x0, r.left);
    y0 = Math.min(y0, r.top);
    x1 = Math.max(x1, r.right);
    y1 = Math.max(y1, r.bottom);
  };
  const walk = (n: Element): boolean => {
    if (++seen > INK_PARTS) return false;
    const tag = n.tagName.toLowerCase();
    if (tag === 'style' || tag === 'script' || tag === 'template') return true;
    const cs = getComputedStyle(n);
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) return true;
    if (n instanceof SVGElement) {
      if (SHAPES.has(tag)) return (add(n.getBoundingClientRect()), true);
    } else if (
      tag === 'img' ||
      tag === 'video' ||
      tag === 'canvas' ||
      tag === 'iframe' ||
      !/^(transparent|rgba\(.*,\s*0\))$/.test(cs.backgroundColor) ||
      cs.backgroundImage !== 'none' ||
      cs.boxShadow !== 'none' ||
      parseFloat(cs.borderTopWidth) + parseFloat(cs.borderRightWidth) + parseFloat(cs.borderBottomWidth) + parseFloat(cs.borderLeftWidth) > 0
    )
      add(n.getBoundingClientRect());
    for (const c of n.childNodes)
      if (c.nodeType === Node.TEXT_NODE && c.textContent?.trim()) {
        const range = document.createRange();
        range.selectNodeContents(c);
        add(range.getBoundingClientRect());
      }
    for (const c of [...n.children, ...(n.shadowRoot ? n.shadowRoot.children : [])]) if (!walk(c)) return false;
    return true;
  };
  for (const c of [...root.children, ...(root.shadowRoot ? root.shadowRoot.children : [])]) if (!walk(c)) return null;
  return x1 > x0 && y1 > y0 ? { L: x0, T: y0, R: x1, B: y1 } : null;
}

/**
 * Where a layer is drawn on the frame shown, in composition pixels: its box as moved, scaled and turned, narrowed to
 * what shows of it (its own clip, as a bar grows by its clip; a clipping box around it), and for a component or a
 * nested composition what it draws in that box. So an outline frames the element itself as it changes, not only as
 * it moves. Null when nothing of it shows.
 */
export function drawnBox(l: HTMLElement, view: ReturnType<typeof paintedView>, selectable: ReadonlySet<string> | null): Box | null {
  if (ended(l)) return null;
  const r = l.getBoundingClientRect();
  let L = r.left,
    T = r.top,
    R = r.right,
    B = r.bottom;
  if (l.classList.contains('component') || (l.classList.contains('composition') && !selectable?.has(l.dataset.layer ?? ''))) {
    const d = ink(l);
    // a nested composition shows nothing outside its box (it hides what a crop or cover leaves out)
    const own = l.classList.contains('composition');
    const c = d && own ? { L: Math.max(d.L, L), T: Math.max(d.T, T), R: Math.min(d.R, R), B: Math.min(d.B, B) } : d;
    if (c && c.R > c.L && c.B > c.T) ({ L, T, R, B } = c);
  }
  // its clip: inset(top right bottom left) in its own pixels, scaled as the layer is
  const clip = /^inset\(([^)]*?)(?:\s+round[^)]*)?\)$/.exec(l.style.clipPath || '');
  if (clip && l.offsetWidth && l.offsetHeight) {
    const v = clip[1]!.trim().split(/\s+/).map(parseFloat);
    const [ct, cr, cb, cl] = [v[0] ?? 0, v[1] ?? v[0] ?? 0, v[2] ?? v[0] ?? 0, v[3] ?? v[1] ?? v[0] ?? 0];
    const sx = r.width / l.offsetWidth,
      sy = r.height / l.offsetHeight;
    L = Math.max(L, r.left + cl * sx);
    T = Math.max(T, r.top + ct * sy);
    R = Math.min(R, r.right - cr * sx);
    B = Math.min(B, r.bottom - cb * sy);
  }
  // a clipping box around it (a nested composition's frame, a group's) cuts away what it does not show
  for (let n = l.parentElement; n && n.id !== 'stage'; n = n.parentElement) {
    if (getComputedStyle(n).overflow === 'visible') continue;
    const c = n.getBoundingClientRect();
    L = Math.max(L, c.left);
    T = Math.max(T, c.top);
    R = Math.min(R, c.right);
    B = Math.min(B, c.bottom);
  }
  if (R - L < 0.5 || B - T < 0.5) return null;
  const k = view.scale;
  return { x: (L - view.x) / k, y: (T - view.y) / k, w: (R - L) / k, h: (B - T) / k };
}
