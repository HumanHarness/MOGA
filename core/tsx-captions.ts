// The captions written in a TSX composition, read back as lines on its clock: the texts of a track that holds only
// texts (a track composition), or of a group that does (a layer composition), as add_captions writes them
// (docs/decisions/media.md#captions). export_captions writes them out as a subtitle file; search finds each as a moment
// (ops/search-said.ts). Pure: it reads a parsed tree.
import type { Line } from './captions.ts';
import { fpsOf, isTrackTree, lanes } from './tsx-tracks.ts';
import { numberOf } from './tsx-time.ts';
import type { TsxEl, TsxTree } from './tsx-tree.ts';
import { valueOf } from './tsx-values.ts';

/** The words of a text element, or nothing when its text is not plain words (keyed, or worked out). */
export function wordsOf(e: TsxEl): string | undefined {
  const src = e.attrs.text;
  if (src === undefined) return undefined;
  const v = valueOf(src);
  return v.kind === 'text' ? v.text : v.kind === 'color' ? v.color : undefined;
}

/** The captions of a track (a track composition) or a group (a layer composition) as lines, in time order, on the
 * composition's clock; null when `el` is neither. `base`: where the groups around a group start on the composition's
 * clock (startOf), as each group's children count from its own start. */
export function captionsIn(tree: TsxTree, el: TsxEl, base = 0): Line[] | null {
  const texts = new Map(el.children.filter((e) => e.tag === 'Text').map((e) => [e.id, e]));
  let out: Line[];
  if (isTrackTree(tree)) {
    const lane = lanes(tree).find((l) => l.id === el.id);
    if (!lane) return null;
    const fps = fpsOf(tree);
    out = lane.clips.flatMap((c) => {
      const text = texts.get(c.id) && wordsOf(texts.get(c.id)!);
      return text ? [{ text, start: c.from / fps, end: c.to / fps }] : [];
    });
  } else {
    if (el.tag !== 'Group') return null;
    const at = base + Number(numberOf(el, 'start') ?? 0);
    out = [...texts.values()].flatMap((e) => {
      const text = wordsOf(e);
      const start = numberOf(e, 'start');
      const duration = numberOf(e, 'duration');
      return text && typeof start === 'number' && typeof duration === 'number' ? [{ text, start: at + start, end: at + start + duration }] : [];
    });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Where the elements around the one at `path` (ids from the composition's root, itself included) put its start: the
 * sum of the starts of the groups it is in, on the composition's clock. */
export function startOf(tree: TsxTree, path: string[]): number {
  let at = 0;
  let els = tree.root;
  for (const id of path.slice(0, -1)) {
    const e = els.find((x) => x.id === id);
    if (!e) break;
    if (e.tag === 'Group') at += Number(numberOf(e, 'start') ?? 0);
    els = e.children;
  }
  return at;
}

/** Every track or group of a composition that holds texts and nothing else, with its captions: what a composition
 * shows as captions. Each is named by its path of ids under the composition (`captions`, `titles/lines`), as
 * findElement takes it. */
export function captionHolders(tree: TsxTree): { path: string; lines: Line[] }[] {
  const out: { path: string; lines: Line[] }[] = [];
  const walk = (els: TsxEl[], up: string[], base: number) => {
    for (const el of els) {
      const at = [...up, el.id];
      if (el.children.length && el.children.every((c) => c.tag === 'Text')) {
        const lines = captionsIn(tree, el, base);
        if (lines?.length) out.push({ path: at.slice(1).join('/'), lines });
      } else walk(el.children, at, base + (el.tag === 'Group' ? Number(numberOf(el, 'start') ?? 0) : 0));
    }
  };
  walk(tree.root, [], 0);
  return out;
}
