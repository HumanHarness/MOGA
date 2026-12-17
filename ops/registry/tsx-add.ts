// add_elements on a TSX composition (compositions/<name>.tsx): what the timeline's ＋ and a drop from the library add,
// written as elements of the file. A text (centred) and a shape (a rectangle a quarter of the frame) last to end; a
// picture (<Image>, fitted and centred) 3 s; a video and a sound (<Video>, <Audio>) their whole file; a TSX composition
// is imported and drawn by its tag, for its own length. Each where the one before ends (layout after) or all at start
// (stack), just above row or on top. An adjustment element and an empty new composition are refused. One change, one
// undo. Part of the operation registry (DP6).
import path from 'node:path';
import { editTree } from '../../core/tsx-edits.ts';
import { clocked } from '../../core/tsx-time.ts';
import { freeId, type TsxTree } from '../../core/tsx-tree.ts';
import type { TimedElement } from '../../core/timeline-edit-rpc.ts';
import { valueOf } from '../../core/tsx-values.ts';
import type { Context } from '../context.ts';
import { compileTsx } from '../tsx-compile.ts';
import { readTsx, writeTsxTree } from '../tsx-nodes.ts';
import { attrSource, ok } from './tsx-elements.ts';
import { LASTS, mediaElement } from './timeline-add.ts';
import { mediaTable } from '../media-ids.ts';
import { tsxOf } from './tsx-read.ts';
import { fpsOf } from './tsx-timeline.ts';
import { coded, refused } from '../../core/error-code.ts';

type Item = { kind?: string; media?: string; composition?: string };
type Made = { tag: string; want: string; attrs: Record<string, unknown>; seconds: number | null; top?: { id: string; src: string } };

const TAGS: Record<string, string> = { image: 'Image', video: 'Video', audio: 'Audio' };
const round = (n: number) => +n.toFixed(4);

export async function tsxAddElements(
  ctx: Context,
  rel: string,
  i: { items: Item[]; start: number; end?: number; layout?: 'after' | 'stack'; text?: string; track?: string; row?: string },
) {
  if (i.track !== undefined) throw new Error('track is for track compositions: in a TSX composition give row');
  let tree: TsxTree = readTsx(ctx.project.dir, rel).tree;
  const root = tree.root[0]!;
  const num = (a: string) => {
    const v = root.attrs[a] === undefined ? null : valueOf(root.attrs[a]);
    return v?.kind === 'number' ? v.n : 0;
  };
  const [w, h] = [num('width'), num('height')];
  const kindLasts = (i.end ?? i.start + LASTS) - i.start;
  if (kindLasts <= 0) throw new Error('end must come after start');
  const centre = { x: Math.round(w / 2), y: Math.round(h / 2) };
  const made: Made[] = [];
  for (const it of i.items) {
    const given = [it.kind, it.media, it.composition].filter((x) => x !== undefined).length;
    if (given !== 1) throw new Error('an item is one of kind, media or composition');
    if (it.kind === 'text')
      made.push({
        tag: 'Text',
        want: 'text',
        attrs: { ...centre, text: i.text ?? 'Text', size: Math.round(h / 12), color: '{md.sys.color.on-surface}' },
        seconds: kindLasts,
      });
    else if (it.kind === 'shape')
      made.push({
        tag: 'Rect',
        want: 'shape',
        attrs: { ...centre, w: Math.round(w / 4), h: Math.round(h / 4), fill: '{md.sys.color.primary}' },
        seconds: kindLasts,
      });
    else if (it.kind !== undefined) throw new Error(`a ${it.kind} element is not yet for a TSX composition`);
    else if (it.media !== undefined) {
      const m = await mediaElement(ctx.project.dir, it.media, w, h);
      const { src, in: _in, ...rest } = m.el.props as Record<string, unknown>;
      void src;
      // a project path: the file as the media table has it, where the project keeps it
      const kept = mediaTable(ctx.project.dir)[it.media]!.path;
      const file = path.isAbsolute(kept) ? path.relative(ctx.project.dir, kept).split(path.sep).join('/') : kept;
      made.push({ tag: TAGS[m.el.type!]!, want: it.media, attrs: { src: file, ...rest }, seconds: m.el.type === 'image' ? LASTS : (m.seconds ?? LASTS) });
    } else {
      const other = tsxOf(ctx, { composition: it.composition });
      if (!other) throw coded('composition/missing', { name: it.composition }, `no TSX composition "${it.composition}": a TSX composition nests only another`);
      if (other === rel) throw new Error('a composition cannot show itself');
      const s = await compileTsx(ctx.project.dir, other);
      if (!s.composition) throw new Error(`${other} does not compile`);
      const name = path.basename(other, '.tsx');
      const tag = name.replace(/(^|[^A-Za-z0-9])([a-z0-9])/g, (_, _s, c: string) => c.toUpperCase()).replace(/^[^A-Z]/, 'C');
      const from = `./${path.relative(path.dirname(rel), other).split(path.sep).join('/')}`;
      made.push({ tag, want: name, attrs: {}, seconds: s.composition.duration, top: { id: `import:${from}`, src: `import ${tag} from "${from}";` } });
    }
  }
  const fps = fpsOf(tree);
  let at = i.row !== undefined ? root.children.findIndex((c) => c.id === i.row) + 1 : root.children.length;
  if (i.row !== undefined && at === 0) throw new Error(`no element "${i.row}" at the top of ${rel}: add above a top element`);
  let next = i.start;
  const answer: TimedElement[] = [];
  for (const m of made) {
    if (m.top && !tree.tops.some((t) => t.id === m.top!.id)) tree = { ...tree, tops: [...tree.tops, m.top] };
    const taken = new Set(tree.root[0]!.children.flatMap((c) => [c.id, c.id.replace(/@time(-\d+)?$/, '')]));
    const id = freeId(m.want.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^[^A-Za-z]+/, '') || m.tag.toLowerCase(), taken);
    const start = round(Math.round((i.layout === 'stack' ? i.start : next) * fps) / fps);
    const length = round(Math.max(1, Math.round((m.seconds ?? LASTS) * fps)) / fps);
    const attrs = Object.fromEntries(Object.entries(m.attrs).map(([k, v]) => [k, attrSource(v)]));
    tree = ok(editTree(tree, { edit: 'add', parent: root.id, element: { tag: m.tag, id, attrs }, at: at++ }));
    // its time: its own, or the group's that holds it for that (core/tsx-time.ts clocked)
    const c = clocked(tree, [`${root.id}/${id}`]);
    if ('why' in c) throw refused(c);
    tree = c.tree;
    for (const [attr, v] of [
      ['start', start],
      ['duration', length],
    ] as const)
      tree = ok(editTree(tree, { edit: 'attr', element: c.names[0]!, attr, value: attrSource(v) }));
    next = start + length;
    answer.push({ element: id, start, end: round(start + length) } as TimedElement);
  }
  writeTsxTree(ctx.project.dir, rel, tree);
  return { elements: answer };
}
