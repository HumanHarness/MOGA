// add_elements on a TSX composition (compositions/<name>.tsx): what the timeline's ＋ and a drop from the library add,
// written as elements of the file. A text (centred, or on a track after another text in that text's look: #2438) and a
// shape (a rectangle a quarter of the frame) last to end; a picture (<Image>, fitted and centred) 3 s; a video and a
// sound (<Video>, <Audio>) their whole file; a TSX composition is imported and drawn by its tag, for its own length.
// Each where the one before ends (layout after) or all at start (stack), just above row or on top; in a track
// composition on a track (default the top unlocked one), up to a free one when it is taken, or over what lies there
// (overwrite) or pushing it on (insert): core/tsx-tracks.ts. An adjustment element and an empty new composition are
// refused. One change, one undo. Part of the operation registry (DP6).
import type { Layer, Props } from '../../core/types.ts';
import { mediaTypeOf } from '../media-meta.ts';
import { measureMedia } from '../media-info.ts';
import fs from 'node:fs';
import path from 'node:path';
import { editTree } from '../../core/tsx-edits.ts';
import { freeId, timeOf, type TsxEl, type TsxTree } from '../../core/tsx-tree.ts';
import type { TimedElement } from '../../core/timeline-edit-rpc.ts';
import { valueOf } from '../../core/tsx-values.ts';
import type { Context } from '../context.ts';
import { compileTsx } from '../tsx-compile.ts';
import { readTsx, writeTsxTree } from '../tsx-nodes.ts';
import { attrSource, byItsMiddle, ok } from './tsx-elements.ts';
import { idOf, MEDIA_REF, mediaIdAt, mediaTable, tsxSrc } from '../media-ids.ts';
import { tsxOf } from './tsx-read.ts';
import { fpsOf } from './tsx-timeline.ts';
import { coded } from '../../core/error-code.ts';
import { parseTsx } from '../tsx-parse.ts';
import { previewTiming } from '../tsx-components.ts';
import { addTrack, freeClipId, inOrder, isTrackTree, land, lanes, laneOf, overlapIn, OWN, trackId, unlocked } from '../../core/tsx-tracks.ts';

/** How long a new element, a picture or a component lasts unless told (docs/decisions/timeline.md §7.3: 3 s). */
const LASTS = 3;

/** A media file of the project: its element (fitted in the frame, centred) and how long it plays (seconds, null: 3 s). */
async function mediaElement(dir: string, named: string, w: number, h: number): Promise<{ el: Omit<Layer, 'id'>; seconds: number | null }> {
  // by its id, or as the library lists it: its path in the project, or where a linked video is
  const id =
    MEDIA_REF.exec(named)?.[1] ?? (mediaTable(dir)[named] ? named : (mediaIdAt(dir, named) ?? (path.isAbsolute(named) ? '' : (idOf(dir, named) ?? ''))));
  const entry = mediaTable(dir)[id];
  if (!entry) throw coded('media/missing', { name: named }, `no media "${named}" in the project (the library lists them)`);
  const file = path.isAbsolute(entry.path) ? entry.path : path.join(dir, entry.path);
  const type = mediaTypeOf(file);
  if (!type) throw new Error(`media "${id}" is not a picture, video or sound`);
  let info: { width?: number; height?: number; duration?: number } = {};
  try {
    if (fs.existsSync(file)) info = await measureMedia(file);
  } catch {
    // unreadable: its kind's defaults (the whole frame, 3 s)
  }
  const src = `media:${id}`;
  if (type === 'audio') return { el: { type: 'audio', props: { src, in: 0 } }, seconds: info.duration ?? null };
  const k = info.width && info.height ? Math.min(w / info.width, h / info.height) : 1;
  const box = info.width && info.height ? { w: Math.round(info.width * k), h: Math.round(info.height * k) } : { w, h };
  const props = { src, x: Math.round(w / 2), y: Math.round(h / 2), ...box, ...(type === 'video' ? { in: 0 } : {}) } as Props;
  return { el: { type, props }, seconds: type === 'video' ? (info.duration ?? null) : null };
}

type Item = { kind?: string; media?: string; composition?: string; package?: string };
type Made = { tag: string; want: string; attrs: Record<string, unknown>; seconds: number | null; top?: { id: string; src: string } };

const TAGS: Record<string, string> = { image: 'Image', video: 'Video', audio: 'Audio' };
const round = (n: number) => +n.toFixed(4);

export async function tsxAddElements(
  ctx: Context,
  rel: string,
  i: {
    items: Item[];
    start: number;
    end?: number;
    layout?: 'after' | 'stack';
    text?: string;
    track?: string;
    new_track?: number;
    row?: string;
    overwrite?: boolean;
    insert?: boolean;
  },
) {
  let tree: TsxTree = readTsx(ctx.project.dir, rel).tree;
  const tracks = isTrackTree(tree);
  if (!tracks && (i.track !== undefined || i.new_track !== undefined || i.overwrite || i.insert))
    throw new Error('track, new_track, overwrite and insert are for track compositions: in a layer composition give row');
  if (i.track !== undefined && i.new_track !== undefined) throw new Error('track or new_track, one of them');
  if (tracks && i.row !== undefined) throw new Error('row is for layer compositions: in a track composition give track');
  if (i.overwrite && i.insert) throw new Error('overwrite or insert, one of them');
  if ((i.overwrite || i.insert) && i.layout === 'stack') throw new Error('stack puts them all at one time: overwrite and insert lay them one after another');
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
    const given = [it.kind, it.media, it.composition, it.package].filter((x) => x !== undefined).length;
    if (given !== 1) throw new Error('an item is one of kind, media, composition or package');
    if (it.package !== undefined) made.push(sharedLayer(ctx.project.dir, tree, it.package, centre));
    else if (it.kind === 'text')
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
      // a project path: the file as the media table has it, where the project keeps it
      const id = MEDIA_REF.exec(String(src))![1]!;
      const file = tsxSrc(ctx.project.dir, mediaTable(ctx.project.dir)[id]!.path);
      made.push({ tag: TAGS[m.el.type!]!, want: id, attrs: { src: file, ...rest }, seconds: m.el.type === 'image' ? LASTS : (m.seconds ?? LASTS) });
    } else {
      const other = tsxOf(ctx, { composition: it.composition });
      if (!other) throw coded('composition/missing', { name: it.composition }, `no TSX composition "${it.composition}": a TSX composition nests only another`);
      if (other === rel) throw new Error('a composition cannot show itself');
      const s = await compileTsx(ctx.project.dir, other);
      if (!s.composition) throw new Error(`${other} does not compile`);
      const name = path.basename(other, '.tsx');
      const tag = name.replace(/(^|[^A-Za-z0-9])([a-z0-9])/g, (_, _s, c: string) => c.toUpperCase()).replace(/^[^A-Z]/, 'C');
      const from = `./${path.relative(path.dirname(rel), other).split(path.sep).join('/')}`;
      made.push({
        tag,
        want: name,
        attrs: byItsMiddle(s.composition),
        seconds: s.composition.duration,
        top: { id: `import:${from}`, src: `import ${tag} from "${from}";` },
      });
    }
  }
  const fps = fpsOf(tree);
  let at = i.row !== undefined ? root.children.findIndex((c) => c.id === i.row) + 1 : root.children.length;
  if (i.row !== undefined && at === 0) throw new Error(`no element "${i.row}" at the top of ${rel}: add above a top element`);
  // a track composition: the track they go on, the given one or else the top unlocked one (a new one when there is none)
  const newTracks: string[] = [];
  let onto: string | undefined;
  // new_track: a new track at that place, or with layout stack one each, the first lowest (Alt on a drop)
  const own: string[] = [];
  if (tracks && i.new_track !== undefined) {
    const n = i.layout === 'stack' ? made.length : 1;
    for (let k = 0; k < n; k++) {
      const id = trackId(tree, 'v');
      tree = addTrack(tree, i.new_track + k, id);
      own.push(id);
      newTracks.push(id);
    }
    onto = own[0];
  } else if (tracks) {
    const ls = lanes(tree);
    if (i.track !== undefined) unlocked(laneOf(ls, i.track));
    onto = i.track ?? [...ls].reverse().find((l) => !l.locked)?.id;
    if (onto === undefined) {
      onto = trackId(tree, 'v');
      tree = addTrack(tree, ls.length, onto);
      newTracks.push(onto);
    }
  }
  const how = i.overwrite ? 'overwrite' : i.insert ? 'insert' : 'free';
  const removed: string[] = [];
  const changed: string[] = [];
  let next = i.start;
  const answer: TimedElement[] = [];
  for (const [k, m] of made.entries()) {
    if (own.length > 1) onto = own[k];
    if (m.top && !tree.tops.some((t) => t.id === m.top!.id)) tree = { ...tree, tops: [...tree.tops, m.top] };
    const want = m.want.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^[^A-Za-z]+/, '') || m.tag.toLowerCase();
    // on a track an id is unique in the composition, so a clip is named by it alone (I2)
    const id = onto !== undefined ? freeClipId(tree, want) : freeId(want, new Set(tree.root[0]!.children.map((c) => c.id)));
    const start = round(Math.round((i.layout === 'stack' ? i.start : next) * fps) / fps);
    const length = round(Math.max(1, Math.round((m.seconds ?? LASTS) * fps)) / fps);
    const attrs = Object.fromEntries(Object.entries(m.attrs).map(([k, v]) => [k, attrSource(v)]));
    // a text on a track takes the look of the text before it there, as a new caption follows the line before (#2438)
    if (m.tag === 'Text' && onto !== undefined) Object.assign(attrs, lookBefore(tree, onto, start));
    attrs.start = attrSource(start);
    attrs.duration = attrSource(length);
    if (onto !== undefined) {
      tree = ok(editTree(tree, { edit: 'add', parent: `${root.id}/${onto}`, element: { tag: m.tag, id, attrs } }));
      const l = land(tree, id, onto, how);
      tree = l.tree;
      removed.push(...l.removed);
      changed.push(...l.changed);
      if (l.added) newTracks.push(l.added);
    } else tree = ok(editTree(tree, { edit: 'add', parent: root.id, element: { tag: m.tag, id, attrs }, at: at++ }));
    next = start + length;
    answer.push({ element: id, start, end: round(start + length) } as TimedElement);
  }
  if (tracks) {
    tree = inOrder(tree);
    const overlap = overlapIn(tree);
    if (overlap) throw new Error(`${overlap}: add them on a free stretch, or overwrite or insert`);
  }
  writeTsxTree(ctx.project.dir, rel, tree);
  const added = new Set(answer.map((a) => a.element));
  const moved = [...new Set(changed)].filter((id) => !added.has(id) && !removed.includes(id));
  return {
    elements: answer,
    ...(newTracks.length ? { tracks: newTracks } : {}),
    ...(removed.length ? { removed } : {}),
    ...(moved.length ? { moved: moved.map((element) => timedOf(tree, element)) } : {}),
  };
}

/** The look of the last text on track `track` that starts at or before `at`: every attribute but what is its own (its
 * words, clock, name, switches and parent: apply-look.ts). */
function lookBefore(tree: TsxTree, track: string, at: number): Record<string, string> {
  const startOf = (e: TsxEl) => timeOf(e, 'start', fpsOf(tree)) ?? 0;
  const texts = (tree.root[0]?.children.find((c) => c.tag === 'Track' && c.id === track)?.children ?? []).filter((e) => e.tag === 'Text');
  const before = texts.filter((e) => startOf(e) <= at).sort((a, b) => startOf(b) - startOf(a))[0];
  return before ? Object.fromEntries(Object.entries(before.attrs).filter(([a]) => !OWN.has(a))) : {};
}

/** A shared layer of an imported layer package (ops/layer-package.ts): imported by its bare name, as a composition
 * imports a source package, under the tag the file already has here; it lasts its own clock (meta.preview), so its
 * keyframes land where its publisher put them. */
function sharedLayer(dir: string, tree: TsxTree, ref: string, centre: { x: number; y: number }): Made {
  const m = /^(@[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*)(?:\/([a-z0-9][a-z0-9-]*))?$/.exec(ref);
  if (!m) throw new Error(`package is "@scope/name" or "@scope/name/<component>", not "${ref}"`);
  const folder = path.join(dir, 'packages', ...m[1]!.split('/'));
  if (!fs.existsSync(folder)) throw new Error(`${m[1]} is not in this project: hub_import it first`);
  const all = fs
    .readdirSync(folder)
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => f.slice(0, -4));
  const component = m[2] ?? (all.length === 1 ? all[0]! : undefined);
  if (!component || !all.includes(component)) throw new Error(`${m[1]} holds ${all.join(', ')}: name one as ${m[1]}/<component>`);
  const from = `${m[1]}/${component}.tsx`;
  const seconds = previewTiming(parseTsx(fs.readFileSync(path.join(folder, component + '.tsx'), 'utf8'))).duration;
  const imported = tree.tops.filter((t) => t.id === `import:${from}`).map((t) => /^import\s+([\w$]+)\s/.exec(t.src)?.[1])[0];
  const taken = new Set(tree.tops.map((t) => /^import\s+([\w$]+)\s/.exec(t.src)?.[1]).filter(Boolean));
  let tag = imported ?? component.replace(/(^|-)([a-z0-9])/g, (_, _d, c: string) => c.toUpperCase()).replace(/^[^A-Z]/, 'L');
  for (let n = 2; !imported && taken.has(tag); n++) tag = tag.replace(/\d*$/, '') + n;
  // It draws around the frame's centre, as it did where it was made (meta.placement).
  return { tag, want: component, attrs: { ...centre }, seconds, top: imported ? undefined : { id: `import:${from}`, src: `import ${tag} from "${from}";` } };
}

/** A clip's window now, in seconds on the composition's clock. */
function timedOf(tree: TsxTree, element: string): TimedElement {
  const fps = fpsOf(tree);
  const c = lanes(tree)
    .flatMap((l) => l.clips)
    .find((x) => x.id === element)!;
  return { element, start: round(c.from / fps), end: round(c.to / fps) };
}
