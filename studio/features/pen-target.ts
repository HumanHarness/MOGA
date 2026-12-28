import { between, mixPaint } from './tsx-sample.ts';
import { blendOutline, readOutline, sameStructure, writeOutline, type Outline } from '../../core/pen-edit.ts';
import { invert, multiply, type Mat, type PreviewBox } from '../../core/preview-boxes.ts';
import { windowOf } from '../../core/tsx-time.ts';
import { formatOf, type TsxEl, type TsxTree } from '../../core/tsx-tree.ts';
import { valueOf, sourceOf, textSource } from '../../core/tsx-values.ts';
import type { Tokens } from '../../core/types.ts';
import { keyEdit } from './tsx-keys.ts';
import type { TsxPick } from './tsx-pick.ts';

function placement(el: TsxEl, t: number, fps: number, tokens: () => Tokens): Mat | null {
  if (['position', 'parent', 'rotateX', 'rotateY', 'anchorX', 'anchorY', 'z'].some((k) => k in el.attrs)) return null;
  const num = (attr: string, fallback = 0) => {
    const src = el.attrs[attr];
    if (!src) return fallback;
    const v = valueOf(src, fps);
    if (v.kind === 'number') return v.n;
    if (v.kind !== 'keys' || !v.numeric || !v.stops.length) return NaN;
    const { a, b, u } = between(v.stops, t, tokens);
    return Number(a.value) + (Number(b.value) - Number(a.value)) * u;
  };
  const angle = (num('rotate') * Math.PI) / 180,
    c = Math.cos(angle),
    s = Math.sin(angle);
  const x = num('scale', 1) * num('scaleX', 1),
    y = num('scale', 1) * num('scaleY', 1);
  const m: Mat = [x * c, x * s, -y * s, y * c, num('x'), num('y')];
  return m.every(Number.isFinite) ? m : null;
}

export function pickedPath(tree: TsxTree, pick: TsxPick, includeShapes = false) {
  const matches = (c: TsxEl) => c.tag === 'Path' || (includeShapes && ['Rect', 'Ellipse', 'Polygon', 'Star'].includes(c.tag));
  if (pick.kind !== 'layer' && pick.kind !== 'node') return null;
  const root = tree.root[0]!,
    layer = root.children.find((c) => c.id === pick.layer);
  if (!layer) return null;
  const paths = layer.children.filter(matches);
  const node =
    pick.kind === 'node' ? paths.find((c) => c.id === pick.node) : matches(layer) ? layer : layer.tag === 'Layer' && paths.length === 1 ? paths[0] : null;
  return node ? { root, layer, node } : null;
}

export function penClock(tree: TsxTree, { root, layer, node }: NonNullable<ReturnType<typeof pickedPath>>, time: number) {
  const fps = formatOf(tree)?.fps || 30;
  const at = Math.round(time * fps) / fps;
  const span = windowOf(tree, [root.id, layer.id]);
  if ('why' in span || at < span.start || at >= span.end || 'speed' in layer.attrs || ('offset' in layer.attrs && layer !== node)) return null;
  return { fps, at, offset: span.start };
}

/** An outline's source not in the tree yet, by its layer ('' for a path that is one itself) and node. */
export type WrittenPath = { layer: string; node: string; src: string };

export function penTarget(tree: TsxTree, pick: TsxPick, time: number, box?: PreviewBox, tokens: () => Tokens = () => ({}), written?: WrittenPath | null) {
  const path = pickedPath(tree, pick);
  if (!path || (box && !box.flat)) return null;
  const { layer, node } = path;
  const owner = node === layer ? '' : layer.id;
  const src = written?.layer === owner && written.node === node.id ? written.src : node.attrs.d;
  if (!src) return null;
  const clock = penClock(tree, path, time);
  if (!clock) return null;
  const { fps, at, offset } = clock;
  const t = at - offset;
  const value = valueOf(src, fps);
  let contour: Outline | null = null;
  if (value.kind === 'text') contour = readOutline(value.text);
  else if (value.kind === 'keys' && value.stops.length) {
    const stops = [...value.stops].sort((a, b) => a.at - b.at);
    const here = stops.find((s) => Math.round((s.at + offset) * fps) === Math.round(at * fps));
    const { a, b, u } = here ? { a: here, b: here, u: 0 } : between(stops, t, tokens);
    if (!Number.isFinite(u)) return null;
    const left = readOutline(String(a.value)),
      right = readOutline(String(b.value));
    if (left && right) contour = u === 0 ? left : blendOutline(left, right, u);
  }
  if (!contour) return null;
  const outer = box ? multiply(box.matrix, [1, 0, 0, 1, box.anchorX, box.anchorY]) : placement(layer, t, fps, tokens);
  const inner: Mat | null = node === layer ? [1, 0, 0, 1, 0, 0] : placement(node, t, fps, tokens);
  if (!outer || !inner) return null;
  const matrix = multiply(outer, inner),
    inverse = invert(matrix);
  if (!inverse) return null;
  const keyed = value.kind === 'keys';
  // An anchor's index means the same thing on every key. A topology edit rewrites the whole attribute once.
  const reshape = (change: (o: Outline) => Outline) => {
    const next = change(contour);
    if (next.points.length < 2) return null;
    const d = writeOutline(next);
    if (!keyed) return { d, src: JSON.stringify(d) };
    const stops = [];
    for (const s of value.stops) {
      const o = readOutline(String(s.value));
      if (!o || !sameStructure(contour, o)) return null;
      const result = writeOutline(change(o));
      const parsed = readOutline(result);
      if (!parsed || !sameStructure(next, parsed)) return null;
      stops.push({ ...s, value: result });
    }
    return { d, src: sourceOf({ ...value, stops }) };
  };
  const source = (d: unknown) => {
    if (!keyed) return JSON.stringify(d);
    let base = src;
    // Giving either end of an implicit Z a handle needs a closing segment in every key.
    const edited = contour.implicit && typeof d === 'string' ? readOutline(d) : null;
    if (edited && !edited.implicit && edited.points.length === contour.points.length) {
      const explicit = reshape((o) => ({ ...o, implicit: false, points: o.points.map((p, i) => (i === o.points.length - 1 ? { ...p, line: true } : p)) }));
      if (!explicit) return src;
      base = explicit.src;
    }
    const result = keyEdit(base, { t: at, value: d }, fps, offset);
    return 'src' in result ? result.src : src;
  };
  return { contour, matrix, inverse, keyed, src, fps, at, layer: owner, node: node.id, source, reshape };
}

export type PenTarget = NonNullable<ReturnType<typeof penTarget>>;

export function paintTrack(src: string | undefined, clock: ReturnType<typeof penClock>, tokens: () => Tokens, resolve: (s: string) => string) {
  const v = src ? valueOf(src, clock?.fps ?? 30) : undefined;
  const keyed = v?.kind === 'keys';
  const stops = keyed ? [...v.stops].sort((a, b) => a.at - b.at) : [];
  const t = clock ? clock.at - clock.offset : 0;
  const here = clock && stops.find((s) => Math.round((s.at + clock.offset) * clock.fps) === Math.round(clock.at * clock.fps));
  function sample() {
    if (!v) return undefined;
    if (v.kind === 'number') return v.n;
    if (v.kind === 'text') return v.text;
    if (v.kind === 'color') return v.color;
    if (!clock || !stops.length) return null;
    const { a, b, u } = here ? { a: here, b: here, u: 0 } : between(stops, t, tokens);
    if (!Number.isFinite(u)) return null;
    if (typeof a.value === 'number' && typeof b.value === 'number') return a.value + (b.value - a.value) * u;
    if (typeof a.value === 'string' && typeof b.value === 'string') return mixPaint(a.value, b.value, u, resolve);
    return null;
  }
  const value = sample();
  function edit(next: unknown, remove = false) {
    if (!clock || !src || value == null) return src;
    const result = keyEdit(src, remove ? { t: clock.at, remove: true } : { t: clock.at, value: next }, clock.fps, clock.offset);
    return 'src' in result ? result.src : src;
  }
  return {
    value,
    keyed,
    here: !!here,
    source: (next: unknown) => (keyed ? edit(next)! : typeof next === 'number' ? '{' + next + '}' : textSource(String(next))),
    toggle: () => {
      if (!clock || value == null) return;
      return keyed ? edit(value, !!here) : sourceOf({ kind: 'keys', numeric: typeof value === 'number', stops: [{ at: +t.toFixed(6), value }] });
    },
  };
}
