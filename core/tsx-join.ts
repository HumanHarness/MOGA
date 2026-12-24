// Groups in groups that each do one thing to the only thing they hold, joined (issue #1847): what the outer one says goes
// to the one it holds, where that says the same picture, so a scene written as `<Group opacity><Group x y><Card/>`
// (as the converter from JSON writes each) is one placed element, not a file for each group. A group that holds
// several things is left whole: it is what moves them as one. Every element keeps its place in the tree. Pure.

import { importedTags, type TsxEl, type TsxTree } from './tsx-tree.ts';
import { earlier } from './tsx-retime.ts';
import { beyondFolder } from './tsx-folders.ts';
import { sourceOf, valueOf } from './tsx-values.ts';

/** Where an element is, turned and sized. */
const GEOMETRY = ['x', 'y', 'rotate', 'scale', 'scaleX', 'scaleY'];
/** What ties an element to more than its container's plane, or reads how it moves: it is left as it is. */
const TIED = ['position', 'parent', 'fixed', 'threeD', 'front', 'z', 'rotateX', 'rotateY', 'perspective', 'motionPath', 'motionBlur', 'matte'];
/** What cuts or softens the picture where it is. */
const BOX = ['clip', 'w', 'h', 'mask'];

const has = (el: TsxEl, keys: string[]) => keys.some((k) => el.attrs[k] !== undefined);
const under = (els: TsxEl[]): TsxEl[] => els.flatMap((e) => [e, ...under(e.children)]);

/** A number as written, 0 when it is not; null when it is worked out. */
function numberOf(el: TsxEl, k: string): number | null {
  if (el.attrs[k] === undefined) return 0;
  const v = valueOf(el.attrs[k]);
  return v.kind === 'number' ? v.n : null;
}

const without = (el: TsxEl, keys: string[]) => Object.fromEntries(Object.entries(el.attrs).filter(([k]) => !keys.includes(k)));

/** The outer's place said by the inner: both added up, where one of the two is a plain number on each axis. */
function shifted(outer: TsxEl, inner: TsxEl): [TsxEl, TsxEl] {
  const start = numberOf(inner, 'start');
  if (!has(outer, ['x', 'y']) || has(outer, [...GEOMETRY.slice(2), ...BOX, ...TIED]) || has(inner, TIED) || start === null) return [outer, inner];
  const place: Record<string, string> = {};
  for (const k of ['x', 'y']) {
    const [a, b] = [numberOf(outer, k), numberOf(inner, k)];
    let src: string | null = null;
    if (a !== null) src = further(inner.attrs[k], a);
    else if (b !== null && !paced(outer)) {
      const r = earlier(outer.attrs[k]!, start);
      src = 'why' in r ? null : further(r.src, b);
    }
    if (src === null) return [outer, inner];
    if (src !== '{0}') place[k] = src;
  }
  return [
    { ...outer, attrs: without(outer, ['x', 'y']) },
    { ...inner, attrs: { ...without(inner, ['x', 'y']), ...place } },
  ];
}

/** A clock of its own making (held, sped up, further in): what the group says is not on the clock of what it holds. */
const paced = (el: TsxEl) => has(el, ['time', 'speed', 'fps']) || numberOf(el, 'offset') !== 0;

/** `keys` of the outer said by the inner instead, on its own clock, where it says none of `unless`. */
function given(outer: TsxEl, inner: TsxEl, keys: string[], unless: string[]): [TsxEl, TsxEl] {
  const said = keys.filter((k) => outer.attrs[k] !== undefined);
  const start = numberOf(inner, 'start');
  if (!said.length || has(inner, unless) || has(outer, TIED) || start === null || paced(outer)) return [outer, inner];
  const attrs = { ...inner.attrs };
  for (const k of said) {
    const r = earlier(outer.attrs[k]!, start);
    if ('why' in r) return [outer, inner];
    attrs[k] = r.src;
  }
  return [
    { ...outer, attrs: without(outer, said) },
    { ...inner, attrs },
  ];
}

/** What stands where its `x` and `y` say. */
const STANDS = new Set('Rect Ellipse Polygon Star Path Text Image Video Html Group Layer Row Column Union Subtract Intersect Xor'.split(' '));
/** What is nowhere in the picture. */
const NOWHERE = new Set(['Audio', 'Note', 'Section', 'Marker']);

/** A value that much further: a number, keyframes of numbers or a function of time; null for any other. */
function further(src: string | undefined, by: number): string | null {
  const v = src === undefined ? { kind: 'number' as const, n: 0 } : valueOf(src);
  const r = (n: number) => +(n + by).toFixed(6);
  if (v.kind === 'number') return `{${r(v.n)}}`;
  if (v.kind === 'keys' && v.numeric) return sourceOf({ ...v, stops: v.stops.map((s) => ({ ...s, value: r(s.value as number) })) }, true);
  const worked = /^\{\(t\) => (?!\s*[{[])([\s\S]+)\}$/.exec(src!)?.[1];
  return worked ? `{(t) => (${worked}) ${by < 0 ? '-' : '+'} ${Math.abs(by)}}` : null;
}

/** A group that is only somewhere, the one thing another holds, as a folder: each element it holds stands that much
 * further itself. Null where one cannot. */
function spread(el: TsxEl, x: number, y: number, placed: Set<string | undefined>): TsxEl[] | null {
  const out: TsxEl[] = [];
  for (const c of el.children) {
    if (NOWHERE.has(c.tag)) {
      out.push(c);
      continue;
    }
    if ((!STANDS.has(c.tag) && !placed.has(c.tag)) || has(c, TIED)) return null;
    if (c.tag === 'Group' && !beyondFolder(c).length) {
      const children = spread(c, x, y, placed);
      if (!children) return null;
      out.push({ ...c, children });
      continue;
    }
    const at = [further(c.attrs.x, x), further(c.attrs.y, y)];
    if (at.includes(null)) return null;
    const place = Object.fromEntries((['x', 'y'] as const).map((k, i) => [k, at[i]!]).filter(([, v]) => v !== '{0}'));
    out.push({ ...c, attrs: { ...without(c, ['x', 'y']), ...place } });
  }
  return out;
}

/** The file with each group's say on the only group or component it holds, where the picture is the same. */
export function joinGroups(tree: TsxTree): TsxTree {
  const all = under(tree.root);
  const src = [...all.flatMap((e) => Object.values(e.attrs)), ...(tree.lets ?? [])].join('\n');
  // where an element is in its container is read, or told by its depth
  if (/(?<![\w$.])(positionOf|depthOf|prop)\s*\(/.test(src) || all.some((e) => e.tag === 'Camera' || has(e, TIED.slice(0, 9)))) return tree;
  const placed = importedTags(tree);
  const join = (el: TsxEl): TsxEl => {
    if (el.tag !== 'Group' && el.tag !== 'Composition') return el;
    if (el.tag === 'Group' && el.children.length === 1) {
      let [outer, inner] = [el, el.children[0]!];
      // `duration` and `t` in a component are its own, and its size may be a parameter of it
      if (inner.tag === 'Group' || placed.has(inner.tag)) {
        [outer, inner] = shifted(outer, inner);
        const said = beyondFolder(inner);
        const [x, y] = [numberOf(inner, 'x'), numberOf(inner, 'y')];
        if (beyondFolder(outer).length && said.length && said.every((k) => k === 'x' || k === 'y') && x !== null && y !== null) {
          const children = spread(inner, x, y, placed);
          if (children) inner = { ...inner, attrs: without(inner, ['x', 'y']), children };
        }
        // what is cut or softened is put together first: inside it there is nothing to blend with
        [outer, inner] = given(outer, inner, has(outer, [...BOX, 'blur']) ? ['opacity'] : ['opacity', 'blend'], ['opacity', 'blend', ...TIED]);
        if (!has(outer, BOX)) [outer, inner] = given(outer, inner, GEOMETRY, [...GEOMETRY, ...BOX, ...TIED]);
        el = { ...outer, children: [inner] };
      }
    }
    return { ...el, children: el.children.map(join) };
  };
  return { ...tree, root: tree.root.map(join) };
}
