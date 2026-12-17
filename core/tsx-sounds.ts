// Read literal audio elements and video elements' own sound from the same TSX tree the stage is about to draw.
// No evaluation of expressions, imports, repeats or changes of speed: if a placement or level is uncertain,
// leave it silent. In particular never consult the current composition when looking at a version.
import type { Sound } from './types.ts';
import type { TsxEl, TsxTree } from './tsx-tree.ts';
import { valueOf } from './tsx-values.ts';

function number(el: TsxEl, key: string, fallback = 0) {
  const src = el.attrs[key];
  if (src === undefined) return fallback;
  const v = valueOf(src);
  return v.kind === 'number' ? v.n : NaN;
}

const on = (el: TsxEl, key: string) => el.attrs[key] !== undefined && el.attrs[key] !== '{false}';
const solo = (el: TsxEl): boolean => on(el, 'solo') || el.children.some(solo);

export function tsxSounds(tree: TsxTree): Sound[] {
  const list: Sound[] = [];
  const root = tree.root[0];
  if (!root || root.tag !== 'Composition') return list;
  const anySolo = solo(root);
  function visit(el: TsxEl, start: number, end: number, parentSolo: boolean) {
    if (on(el, 'muted') || on(el, 'off') || el.attrs.when !== undefined) return;
    const inside = parentSolo || el.attrs.solo === '{true}';
    const at = start + number(el, 'start');
    if (!Number.isFinite(at) || at < start || at >= end) return;
    if (el.tag === 'Composition' || el.tag === 'Group' || el.tag === 'Layer' || el.tag === 'Track') {
      const until = Math.min(end, at + number(el, 'duration', Infinity));
      if (number(el, 'speed', 1) !== 1 || number(el, 'offset') !== 0 || el.attrs.time !== undefined || !(until > at)) return;
      for (const child of el.children) visit(child, at, until, inside);
      return;
    }
    if ((anySolo && !inside) || (el.tag !== 'Audio' && el.tag !== 'Video') || number(el, 'speed', 1) !== 1) return;
    const src = valueOf(el.attrs.src ?? '');
    if (src.kind !== 'text' || !/^\/?media\//.test(src.text) || src.text.split('/').includes('..')) return;
    const offset = number(el, 'offset');
    const volume = number(el, 'volume', 1);
    const fadeIn = number(el, 'fadeIn');
    const fadeOut = number(el, 'fadeOut');
    if (!(volume > 0) || ![end, offset, volume, fadeIn, fadeOut].every(Number.isFinite)) return;
    list.push({ id: el.id, src: src.text, ...(el.tag === 'Video' ? { video: true } : {}), at, dur: end - at, in: offset, volume, fadeIn, fadeOut });
  }
  visit(root, 0, Infinity, false);
  return list;
}
