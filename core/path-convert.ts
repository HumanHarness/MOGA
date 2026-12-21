import { findElement, swapAt } from './tsx-attr.ts';
import { refused } from './error-code.ts';
import type { TsxTree } from './tsx-tree.ts';
import { valueOf } from './tsx-values.ts';

const pair = (x: number, y: number) => `${+x.toFixed(8)} ${+y.toFixed(8)}`;

/** Match format.rs build: clockwise from the top for regular shapes. */
function ring(count: number, radius: number, inner?: number) {
  const n = inner === undefined ? count : count * 2;
  return (
    Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      const r = radius * (i % 2 ? (inner ?? 1) : 1);
      return (i ? 'L' : 'M') + pair(r * Math.cos(a), r * Math.sin(a));
    }).join(' ') + ' Z'
  );
}

/** Kurbo's arc subdivision at the engine's 0.05 px tolerance. */
function arc(x: number, y: number, rx: number, ry: number, start: number, sweep: number) {
  const n = Math.ceil((Math.max(3.999999, ((1.1163 * Math.max(rx, ry)) / 0.05) ** (1 / 6)) * sweep) / (2 * Math.PI));
  const step = sweep / n,
    arm = (4 / 3) * Math.tan(step / 4);
  const at = (a: number, h = 0) => pair(x + rx * (Math.cos(a) - h * Math.sin(a)), y + ry * (Math.sin(a) + h * Math.cos(a)));
  let d = '';
  for (let i = 0; i < n; i++) {
    const a = start + i * step,
      b = a + step;
    d += ' C' + at(a, arm) + ' ' + at(b, -arm) + ' ' + at(b);
  }
  return d;
}

export function convertPath(tree: TsxTree, element: string): TsxTree {
  const found = findElement(tree, element);
  if ('why' in found) throw refused(found);
  const { el } = found;
  const attrs = { ...el.attrs };
  function take(key: string, fallback: number) {
    if (attrs[key] === undefined) return fallback;
    const value = valueOf(attrs[key]);
    if (value.kind !== 'number' || !Number.isFinite(value.n)) throw new Error(`${element}.${key} must be a constant number to convert to a path`);
    delete attrs[key];
    return value.n;
  }
  function outline() {
    if (el.tag === 'Polygon') return ring(Math.min(256, Math.max(3, Math.round(take('sides', 6)))), take('radius', 50));
    if (el.tag === 'Star') return ring(Math.min(256, Math.max(2, Math.round(take('points', 5)))), take('radius', 50), take('inner', 0.5));
    if (el.tag !== 'Rect' && el.tag !== 'Ellipse') throw new Error('Expected a Rect, Ellipse, Polygon or Star');
    const w = take('w', 100) / 2,
      h = take('h', 100) / 2;
    if (el.tag === 'Ellipse') return 'M' + pair(w, 0) + arc(0, 0, w, h, 0, 2 * Math.PI) + ' Z';
    const radius = take('radius', 0);
    const corner = (name: string) => Math.max(0, Math.min(w, h, take('radius' + name, radius)));
    const tl = corner('TopLeft'),
      tr = corner('TopRight'),
      br = corner('BottomRight'),
      bl = corner('BottomLeft');
    const turn = (x: number, y: number, r: number, i: number) => (r ? arc(x, y, r, r, (i * Math.PI) / 2, Math.PI / 2) : '');
    return (
      'M' +
      pair(-w, -h + tl) +
      turn(-w + tl, -h + tl, tl, 2) +
      ' L' +
      pair(w - tr, -h) +
      turn(w - tr, -h + tr, tr, 3) +
      ' L' +
      pair(w, h - br) +
      turn(w - br, h - br, br, 0) +
      ' L' +
      pair(-w + bl, h) +
      turn(-w + bl, h - bl, bl, 1) +
      ' Z'
    );
  }
  attrs.d = JSON.stringify(outline());
  return { ...tree, root: swapAt(tree.root, found.path, (e) => ({ ...e, tag: 'Path', attrs })) };
}
