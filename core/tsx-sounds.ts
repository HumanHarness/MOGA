// Read literal audio elements and video elements' own sound from the same TSX tree the stage is about to draw.
// No evaluation of expressions, imports, repeats or groups at another speed: if a placement or level is uncertain,
// leave it silent. A sound at a constant speed of its own plays along a straight time map (engine/src/mix.rs, its
// pitch kept unless it says `pitch="shift"`); one at 0 holds still and is silent; a keyed speed or a remapped time,
// which the engine integrates, is left silent here (docs/decisions/media.md#speed). In particular never consult the
// current composition when looking at a version.
import type { Sound } from './types.ts';
import type { TsxEl, TsxTree } from './tsx-tree.ts';
import { valueOf } from './tsx-values.ts';

function number(el: TsxEl, key: string, fallback = 0) {
  const src = el.attrs[key];
  if (src === undefined) return fallback;
  const v = valueOf(src);
  return v.kind === 'number' ? v.n : NaN;
}

function text(el: TsxEl, key: string) {
  const v = el.attrs[key] === undefined ? null : valueOf(el.attrs[key]);
  return v?.kind === 'text' ? v.text : undefined;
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
    const speed = number(el, 'speed', 1);
    if ((anySolo && !inside) || (el.tag !== 'Audio' && el.tag !== 'Video') || !(speed > 0) || el.attrs.time !== undefined) return;
    const src = valueOf(el.attrs.src ?? '');
    if (src.kind !== 'text' || !/^\/?media\//.test(src.text) || src.text.split('/').includes('..')) return;
    const offset = number(el, 'offset');
    const volume = number(el, 'volume', 1);
    const fadeIn = number(el, 'fadeIn');
    const fadeOut = number(el, 'fadeOut');
    if (!(volume > 0) || ![end, offset, volume, fadeIn, fadeOut].every(Number.isFinite)) return;
    const dur = end - at;
    const timed =
      speed === 1
        ? {}
        : !Number.isFinite(dur)
          ? null
          : {
              map: [
                [0, offset],
                [dur, offset + dur * speed],
              ] as [number, number][],
              ...(text(el, 'pitch') === 'shift' ? { pitch: 'shift' as const } : {}),
            };
    if (!timed) return;
    list.push({ id: el.id, src: src.text, ...(el.tag === 'Video' ? { video: true } : {}), at, dur, in: offset, volume, fadeIn, fadeOut, ...timed });
  }
  visit(root, 0, Infinity, false);
  return list;
}
