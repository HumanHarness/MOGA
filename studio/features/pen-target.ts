import { bezier, easeSpec, namedEase, spring } from '../../core/core.ts';
import { blendOutline, readOutline, type Outline } from '../../core/pen-edit.ts';
import { invert, multiply, type Mat, type PreviewBox } from '../../core/preview-boxes.ts';
import { windowOf } from '../../core/tsx-time.ts';
import { formatOf, type TsxEl, type TsxTree } from '../../core/tsx-tree.ts';
import { valueOf, sourceOf, textSource, type Stop } from '../../core/tsx-values.ts';
import type { Tokens } from '../../core/types.ts';
import { keyEdit } from './tsx-keys.ts';
import type { TsxPick } from './tsx-pick.ts';

function progress(ease: Stop['ease'], u: number, tokens: () => Tokens) {
  if (!ease || ease === 'linear') return u;
  if (ease === 'smooth') return u * u * (3 - 2 * u);
  if (ease === 'hold') return 0;
  if (Array.isArray(ease)) return bezier(u, ease as [number, number, number, number]);
  const curve = namedEase(ease);
  if (curve) return curve(u);
  const spec = easeSpec({ ease, dur: 1 }, tokens());
  return spec?.kind === 'spring' ? spring(u * spec.settle, spec.k, spec.z) : NaN;
}

function between(stops: Stop[], t: number, tokens: () => Tokens) {
  const i = stops.findIndex((s) => s.at >= t);
  const b = stops[i] ?? stops.at(-1)!;
  if (i <= 0 || b.at === t) return { a: b, b, u: 0 };
  const a = stops[i - 1]!;
  return { a, b, u: progress(b.ease, (t - a.at) / (b.at - a.at), tokens) };
}

function placement(el: TsxEl, t: number, tokens: () => Tokens): Mat | null {
  if (['position', 'parent', 'rotateX', 'rotateY', 'anchorX', 'anchorY', 'z'].some((k) => k in el.attrs)) return null;
  const num = (attr: string, fallback = 0) => {
    const src = el.attrs[attr];
    if (!src) return fallback;
    const v = valueOf(src);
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

export function pickedPath(tree: TsxTree, pick: TsxPick) {
  if (pick.kind !== 'layer' && pick.kind !== 'node') return null;
  const root = tree.root[0]!,
    layer = root.children.find((c) => c.id === pick.layer);
  if (!layer) return null;
  const paths = layer.children.filter((c) => c.tag === 'Path');
  const node =
    pick.kind === 'node' ? paths.find((c) => c.id === pick.node) : layer.tag === 'Path' ? layer : layer.tag === 'Layer' && paths.length === 1 ? paths[0] : null;
  return node ? { root, layer, node } : null;
}

export function penClock(tree: TsxTree, { root, layer, node }: NonNullable<ReturnType<typeof pickedPath>>, time: number) {
  const fps = formatOf(tree)?.fps || 30;
  const at = Math.round(time * fps) / fps;
  const span = windowOf(tree, [root.id, layer.id]);
  if ('why' in span || at < span.start || at >= span.end || 'speed' in layer.attrs || ('offset' in layer.attrs && layer !== node)) return null;
  return { fps, at, offset: span.start };
}

export function penTarget(tree: TsxTree, pick: TsxPick, time: number, box?: PreviewBox, tokens: () => Tokens = () => ({})) {
  const path = pickedPath(tree, pick);
  if (!path || (box && !box.flat)) return null;
  const { layer, node } = path;
  const src = node.attrs.d;
  if (!src) return null;
  const clock = penClock(tree, path, time);
  if (!clock) return null;
  const { fps, at, offset } = clock;
  const t = at - offset;
  const value = valueOf(src);
  let contour: Outline | null = null;
  if (value.kind === 'text') contour = readOutline(value.text);
  else if (value.kind === 'keys' && value.stops.length) {
    const { a, b, u } = between(value.stops, t, tokens);
    if (!Number.isFinite(u)) return null;
    const left = readOutline(String(a.value)),
      right = readOutline(String(b.value));
    if (left && right) contour = u === 0 ? left : blendOutline(left, right, u);
  }
  if (!contour) return null;
  const outer = box ? multiply(box.matrix, [1, 0, 0, 1, box.anchorX, box.anchorY]) : placement(layer, t, tokens);
  const inner: Mat | null = node === layer ? [1, 0, 0, 1, 0, 0] : placement(node, t, tokens);
  if (!outer || !inner) return null;
  const matrix = multiply(outer, inner),
    inverse = invert(matrix);
  if (!inverse) return null;
  const keyed = value.kind === 'keys';
  const source = (d: unknown) => {
    if (!keyed) return JSON.stringify(d);
    const result = keyEdit(src, { t: at, value: d }, fps, offset);
    return 'src' in result ? result.src : src;
  };
  return { contour, matrix, inverse, keyed, src, at, layer: node === layer ? '' : layer.id, node: node.id, source };
}

export type PenTarget = NonNullable<ReturnType<typeof penTarget>>;

function rgba(css: string) {
  if (css === 'transparent' || css === 'none') return [0, 0, 0, 0];
  if (/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(css)) {
    const hex = css.length <= 5 ? css.slice(1).replace(/./g, '$&$&') : css.slice(1);
    return [0, 2, 4, 6].map((i) => parseInt(hex.slice(i, i + 2) || 'ff', 16));
  }
  const rgb = /^rgba?\((.+)\)$/i.exec(css);
  if (!rgb) return null;
  const parts = rgb[1]!.trim().split(/[,\s/]+/);
  if (parts.length !== 3 && parts.length !== 4) return null;
  const channels = parts.map((s, i) => (s.endsWith('%') ? Number(s.slice(0, -1)) * 2.55 : Number(s) * (i === 3 ? 255 : 1)));
  channels[3] ??= 255;
  return channels.every(Number.isFinite) ? channels : null;
}

// Match the engine's premultiplied interpolation. Keep the original token at a stop.
function mixPaint(left: string, right: string, u: number, resolve: (s: string) => string) {
  if (left === right || u <= 0) return left;
  if (u >= 1) return right;
  const a = rgba(resolve(left)),
    b = rgba(resolve(right));
  if (!a || !b) return null;
  const x = a[3]! * (1 - u),
    y = b[3]! * u,
    alpha = x + y;
  const channels = [0, 1, 2].map((i) => (a[i]! * x + b[i]! * y) / (alpha || 1));
  if (alpha < 255) channels.push(alpha);
  return (
    '#' +
    channels
      .map((n) =>
        Math.max(0, Math.min(255, Math.round(n)))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}

export function paintTrack(src: string | undefined, clock: ReturnType<typeof penClock>, tokens: () => Tokens, resolve: (s: string) => string) {
  const v = src ? valueOf(src) : undefined;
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
