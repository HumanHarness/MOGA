// `timeline_rows` of a TSX composition: what the timeline draws, a row for each element or track, now or as a version
// had it (docs/decisions/timeline.md).
import path from 'node:path';
import type { Context } from '../context.ts';
import * as history from '../history.ts';
import { versionSource } from '../engine-history.ts';
import { fpsOf, type TsxEl } from '../../core/tsx-tree.ts';
import { layerRef, valueOf, displayNameOf } from '../../core/tsx-values.ts';
import { numberOf } from '../../core/tsx-time.ts';
import { placedAt } from '../../core/tsx-source.ts';
import { compositionLength } from '../tsx-length.ts';
import { isTrackTree, lanes, switchOf } from '../../core/tsx-tracks.ts';
import { knownMedia, readAhead } from '../media-read.ts';
import { videoPath } from '../media-ids.ts';
import { canSwitchDepth, inDepth } from '../../core/layer-depth.ts';
import { camerasIn, compileTsxSources, tsxSources, tsxSourcesAt, type TsxElement } from '../tsx-compile.ts';
import { parseTsx } from '../tsx-parse.ts';
import { compositionOf } from './tsx-read.ts';
import type { LayerSwitches, RowClip, TimelineRow, TimelineRows } from '../../core/timeline-edit-rpc.ts';

/** Tags written in a composition that are not drawn, so not rows of its timeline. */
const UNDRAWN = new Set(['Note', 'Section', 'Marker']);
/** The layer row switches written as attributes, only when on. */
const SWITCHES = ['off', 'solo', 'muted', 'locked'] as const;

/** What a clip on a track carries of its element's own switches and colour: hidden alone (off), muted, whether it makes
 * sound and its label, for its bar and its right-click menu (issue 2168). */
function clipSwitches(l: TimelineRow['layer']) {
  return {
    ...(l?.off ? { off: true } : {}),
    ...(l?.muted ? { muted: true } : {}),
    ...(l?.sound ? { sound: true } : {}),
    ...(l?.label ? { label: l.label } : {}),
  };
}
/** What a track's clip shows under its name (RowClip.picture, RowClip.text): an image's file, a text's words. Only
 * literal values: a keyed or bound one shows nothing. */
function previewOf(dir: string, el: TsxEl): Pick<RowClip, 'picture' | 'text'> {
  const v = el.tag === 'Image' && el.attrs.src ? valueOf(el.attrs.src) : el.tag === 'Text' && el.attrs.text ? valueOf(el.attrs.text) : null;
  if (v?.kind !== 'text' || !v.text) return {};
  return el.tag === 'Image' ? { picture: videoPath(dir, v.text) } : { text: v.text.slice(0, 120) };
}
/** Tags that play sound. */
const HEARD = new Set(['Audio', 'Video']);

/** A video file's length in seconds, as readAhead read it; undefined when it could not be read here (no ffprobe or no
 * memory for it on the desktop, not read yet in a browser tab), so its clip is drawn without its held stretch. */
export const fileLength = (file: string): number | undefined => knownMedia(file)?.duration;

/** Where a video clip holds a frame on the composition's clock (docs/decisions/media.md#freeze): all of it at speed 0,
 * and past the end of its file, where the engine keeps its last frame. A keyed speed or a remapped time is not worked
 * out here. */
function holdsOf(el: TsxEl, at: number, clip: { start: number; end: number }, length: () => number | undefined): { start: number; end: number }[] {
  if (el.tag !== 'Video' || el.attrs.time !== undefined) return [];
  const speed = numberOf(el, 'speed') ?? 1;
  const offset = numberOf(el, 'offset') ?? 0;
  if (speed === null || offset === null) return [];
  if (speed === 0) return [{ start: clip.start, end: clip.end }];
  const d = length();
  if (d === undefined) return [];
  const from = Math.max(clip.start, at + (d - offset) / speed);
  return from < clip.end - 1e-6 ? [{ start: +from.toFixed(6), end: clip.end }] : [];
}

/** Which second of its file a video shows at its start, and its speed (RowClip.plays): none when its time is an
 * expression or a keyframed value. */
function playsOf(el: TsxEl): { from: number; speed: number } | undefined {
  if (el.tag !== 'Video' || el.attrs.time !== undefined) return;
  const speed = numberOf(el, 'speed') ?? 1;
  const offset = numberOf(el, 'offset') ?? 0;
  return speed === null || offset === null ? undefined : { from: offset, speed };
}

/** What a sound or a video plays, to draw its waveform (RowClip.wave): its file, offset and speed, and its volume. None
 * when its speed or time is keyed (its source time is then not a straight line), or it names no file. */
function waveOf(dir: string, el: TsxEl, fps: number): RowClip['wave'] | undefined {
  if ((el.tag !== 'Video' && el.tag !== 'Audio') || el.attrs.time !== undefined || !el.attrs.src) return;
  const src = valueOf(el.attrs.src);
  const speed = numberOf(el, 'speed') ?? 1;
  const offset = numberOf(el, 'offset') ?? 0;
  if (src.kind !== 'text' || speed === null || offset === null) return;
  const v = el.attrs.volume === undefined ? null : valueOf(el.attrs.volume, fps);
  const volume = v?.kind === 'number' ? v.n : v?.kind === 'keys' && v.numeric ? v.stops.map((s) => ({ at: s.at, value: s.value as number })) : undefined;
  return { src: videoPath(dir, src.text), offset, speed, ...(volume !== undefined && volume !== 1 ? { volume } : {}) };
}

/** The files the videos at and under `el` play, as their rows read their lengths. */
function clipFiles(dir: string, el: TsxEl): string[] {
  const src = el.tag === 'Video' && el.attrs.src ? valueOf(el.attrs.src) : null;
  return [...(src?.kind === 'text' ? [path.resolve(dir, videoPath(dir, src.text))] : []), ...el.children.flatMap((k) => clipFiles(dir, k))];
}

/** `timeline_rows` for a TSX composition: one row per element, top first (the last drawn on top), each by its path of
 * ids from the composition (`film/card/plate`: ids are only unique among siblings), its tag, its children's ids in the
 * order written and whether any of its attributes has keyframes. An element with children is a group, and its
 * children's rows name it (layer.group) and follow it. A clip's start and end are on the composition's clock; one whose
 * time is not written as a number runs from its parent's start to its end. */
export async function tsxTimelineRows(ctx: Context, rel: string, i: { version?: string } = {}): Promise<TimelineRows> {
  const at = i.version ? history.get(ctx.project, i.version).id : null;
  const read = at ? versionSource(ctx.project, at) : undefined;
  const source = read ? tsxSourcesAt(ctx.project.dir, rel, read) : tsxSources(ctx.project.dir, rel);
  const c = compositionOf(rel, await compileTsxSources(source.entry, source.files)).composition;
  const tree = parseTsx(source.files[source.entry]!);
  const root = tree.root[0]!;
  const fps = fpsOf(tree);
  const plan = root.children.some((el) => el.tag === 'Camera') ? await camerasIn(source.entry, source.files) : null;
  await readAhead(clipFiles(ctx.project.dir, root));
  const rows: TimelineRow[] = [];
  const groups: NonNullable<TimelineRows['groups']> = [];
  // a track's clip's keyframes, as its keyframe chip counts them (RowClip keys): its own and its nodes', which share its time
  const clipKeys = new Map<string, Pick<RowClip, 'keys'>>();
  const keysOf = (el: TsxEl, includeChildren: boolean): Pick<RowClip, 'keys'> => {
    const own = (e: TsxEl): { t: number }[][] => [
      ...Object.values(e.attrs).flatMap((src) => {
        const v = valueOf(src, fps);
        return v.kind === 'keys' ? [v.stops.map((k) => ({ t: k.at }))] : [];
      }),
      ...(includeChildren ? e.children.flatMap(own) : []),
    ];
    const lists = own(el);
    if (!lists.length) return {};
    const frames = lists.reduce((n, l) => n + new Set(l.map((k) => Math.round(k.t * c.fps))).size, 0);
    return { keys: { values: lists.length, frames } };
  };
  // the layer row switches and label, as set_layers writes them (docs/decisions/tsx-format.md#switches)
  const switches = (el: TsxEl): LayerSwitches => {
    const out: LayerSwitches = {};
    for (const k of SWITCHES) {
      const v = el.attrs[k] === undefined ? null : valueOf(el.attrs[k]);
      if (v?.kind === 'switch' && v.on) out[k] = true;
    }
    const label = el.attrs.label === undefined ? null : valueOf(el.attrs.label);
    if (label?.kind === 'text') out.label = label.text;
    return out;
  };
  // whether it plays sound, so its row has a mute switch: a video or sound, a composition it places, or one it holds
  const heard = (el: TsxEl, e: TsxElement | undefined): boolean =>
    HEARD.has(el.tag) ||
    !!e?.composition ||
    el.children.some((k) =>
      heard(
        k,
        e?.children?.find((x) => x.id === k.id),
      ),
    );
  const lengthOf = compositionLength(ctx.project.dir, read);
  const walk = (written: TsxEl[], timed: TsxElement[], up: string[], from: number, until: number) => {
    const drawn = written.filter((el) => !UNDRAWN.has(el.tag));
    for (const el of [...drawn].reverse()) {
      const e = timed.find((x) => x.id === el.id);
      const at = [...up, el.id];
      const id = at.slice(1).join('/');
      const parent = up.length > 1 ? up.slice(1).join('/') : undefined;
      const type = e?.kind ?? el.tag;
      // a clip on a track is where its time is, which may sit inside it (a nested composition's clock: core/tsx-tracks.ts)
      const lane = up.length === 2 ? onTracks.get(id) : undefined;
      const start = lane ? lane.from / c.fps : from + (e?.start ?? 0);
      const end = lane ? lane.to / c.fps : e?.duration !== undefined ? start + e.duration : until;
      const src = el.tag === 'Video' && el.attrs.src ? valueOf(el.attrs.src) : null;
      const file = src?.kind === 'text' ? videoPath(ctx.project.dir, src.text) : undefined;
      const span = { start, end: Math.max(start, end) };
      // a video has a time of its own (format 2.0): its file starts where its row does
      const holds = holdsOf(el, start, span, () => (file ? fileLength(path.resolve(ctx.project.dir, file)) : undefined));
      const plays = file ? playsOf(el) : undefined;
      const wave = waveOf(ctx.project.dir, el, fps);
      // what people call it (`displayName`, any text); the id stays what the operations name it by
      const named = displayNameOf(el);
      const clip = {
        element: id,
        ...(named ? { name: named } : {}),
        ...(file ? { src: file } : {}),
        type,
        ...span,
        ...(holds.length ? { holds } : {}),
        ...(plays ? { plays } : {}),
        ...previewOf(ctx.project.dir, el),
        ...(wave ? { wave } : {}),
        ...placedAt(tree, rel, at, lengthOf),
      };
      const kids = el.children.filter((k) => !UNDRAWN.has(k.tag));
      const filmed = canSwitchDepth(el);
      const follows = layerRef(el.attrs.parent);
      const camera = up.length === 1 && el.tag === 'Camera' ? plan?.cameras.find((c) => c.id === el.id) : undefined;
      const angle = el.attrs[el.tag === 'Camera' ? 'shutter' : 'motionBlur'];
      const blurOff = valueOf(el.attrs.motionBlurOff ?? '{false}');
      const blur =
        angle !== undefined || el.attrs.motionBlurOff !== undefined
          ? {
              off: blurOff.kind === 'switch' && blurOff.on,
              own: camera ? camera.local.shutter > 0 : !!angle && Number(angle.slice(1, -1)) !== 0,
            }
          : null;
      const own = keysOf(el, false);
      if (up.length === 2 && tracked) clipKeys.set(id, el.children.length ? keysOf(el, true) : own);
      rows.push({
        id,
        label: el.id,
        ...(named ? { name: named } : {}),
        layer: { type: clip.type, ...(parent ? { group: parent } : {}), ...switches(el), ...own, ...(heard(el, e) ? { sound: true } : {}) },
        tsx: {
          path: at.join('/'),
          tag: el.tag,
          children: kids.map((k) => k.id),
          keyed: !!own.keys,
          ...(camera ? { filming: camera.effective } : {}),
          ...(blur ? { blur } : {}),
          ...(filmed ? { depth: inDepth(tree, el, written) ? ('in' as const) : ('flat' as const) } : {}),
          ...(follows ? { parent: follows } : {}),
        },
        clips: [clip],
      });
      if (kids.length) {
        groups.push({ id, name: named || el.id });
        // what it holds counts from its own start, which for a wrapped clip is its track's
        walk(kids, e?.children ?? [], at, lane ? from + (e?.start ?? 0) : start, lane ? until : clip.end);
      }
    }
  };
  // a track composition's clips are compiled side by side, as if no track held them (each on the composition's clock)
  const tracked = isTrackTree(tree);
  // each track clip's frames by its row id, `<track>/<clip>`; none when a time is not written as a number
  const onTracks = new Map<string, { from: number; to: number }>();
  if (tracked) {
    try {
      for (const l of lanes(tree)) for (const k of l.clips) onTracks.set(`${l.id}/${k.id}`, k);
    } catch {
      // a time written another way: its row reads the compiled time, as any element's does
    }
  }
  if (tracked) for (const t of root.children) if (t.tag === 'Track') walk(t.children, c.elements, [root.id, t.id], 0, c.duration);
  if (!tracked) walk(root.children, c.elements, [root.id], 0, c.duration);
  // the composition's markers, for the ruler
  const text = (el: TsxEl, a: string) => {
    const v = el.attrs[a] === undefined ? null : valueOf(el.attrs[a]);
    return v?.kind === 'text' ? v.text : v?.kind === 'number' ? v.n : undefined;
  };
  const markers = root.children
    .filter((el) => el.tag === 'Marker' && typeof text(el, 'at') === 'number')
    .map((el) => ({ id: el.id, at: text(el, 'at') as number, text: String(text(el, 'text') ?? '') }));
  const version = at ?? history.head(ctx.project)?.id ?? null;
  // a track's clip's nodes, in the order written (RowClip nodes)
  const nodesOf = (r: TimelineRow): Pick<RowClip, 'nodes'> => {
    const order = r.tsx?.children ?? [];
    const kids = rows
      .filter((x) => x.layer?.group === r.id && x.tsx)
      .map((x) => ({ id: x.id, tag: x.tsx!.tag, keyed: x.tsx!.keyed }))
      .sort((a, b) => order.indexOf(a.id.slice(r.id.length + 1)) - order.indexOf(b.id.slice(r.id.length + 1)));
    return kids.length ? { nodes: kids } : {};
  };
  // a track composition: its tracks, top first, each with the clips it holds (by their path, `<track>/<clip>`, which
  // the track operations take), numbered from the bottom as the JSON tracks are
  if (tracked) {
    const tracks = root.children
      .filter((t) => t.tag === 'Track')
      .map((t, k): TimelineRow => {
        const on = (a: string) => switchOf(t, a);
        const name = displayNameOf(t);
        const volume = t.attrs.volume === undefined ? undefined : text(t, 'volume');
        return {
          id: t.id,
          label: String(k + 1),
          ...(name ? { name } : {}),
          ...(on('off') ? { off: true } : {}),
          ...(on('solo') ? { solo: true } : {}),
          ...(on('muted') ? { muted: true } : {}),
          ...(on('locked') ? { locked: true } : {}),
          ...(on('sync') === false ? { sync: false } : {}),
          ...(typeof volume === 'number' && volume !== 1 ? { volume } : {}),
          clips: rows
            .filter((r) => r.layer?.group === t.id)
            .flatMap((r) =>
              r.clips.map((clip) => ({ ...clip, ...clipSwitches(r.layer), ...clipKeys.get(r.id), ...(r.tsx ? { tsx: r.tsx } : {}), ...nodesOf(r) })),
            )
            .sort((a, b) => a.start - b.start),
        };
      })
      .reverse();
    return { version, layout: 'tracks', fps: c.fps, duration: c.duration, rows: tracks, ...(markers.length ? { markers } : {}) };
  }
  return {
    version,
    layout: 'layers',
    fps: c.fps,
    duration: c.duration,
    rows,
    ...(groups.length ? { groups } : {}),
    ...(markers.length ? { markers } : {}),
  };
}
