// add_captions (docs/decisions/media.md#captions): what is said in a composition written as text elements at the times
// it is heard, from the transcripts of the files its clips play (transcripts/<media id>.json). They are ordinary
// <Text>s on a track of their own (in a layer composition, in a group of their own), so a person styles many at once and
// an agent edits the file. core/captions.ts makes the lines. Part of the operation registry (DP6).
import path from 'node:path';
import { captionLines, heard, lanesOf, type Line } from '../../core/captions.ts';
import type { PlacedSound } from '../../core/sound-track.ts';
import { findElement } from '../../core/tsx-attr.ts';
import { refused } from '../../core/error-code.ts';
import { editTree } from '../../core/tsx-edits.ts';
import { addTrack, freeClipId, inOrder, isTrackTree, laneOf, lanes, switchOf, unlocked } from '../../core/tsx-tracks.ts';
import type { TsxEl, TsxTree } from '../../core/tsx-tree.ts';
import type { TranscriptWord } from '../../core/transcript.ts';
import { idOf } from '../media-ids.ts';
import { rpcOperation, type Operation } from '../operation.ts';
import { readTranscript } from '../transcripts.ts';
import { compileTsx } from '../tsx-compile.ts';
import { readTsx, writeTsxTree } from '../tsx-nodes.ts';
import { fileOf } from './tsx-camera.ts';
import { attrSource, ok } from './tsx-elements.ts';
import { checked } from './tsx-ops.ts';
import { fpsOf } from './tsx-timeline.ts';

/** What a caption of a sound is not: its words and its time. The rest is how it looks, kept when captions are made again. */
const ITS_OWN = new Set(['text', 'start', 'duration']);
const round = (n: number) => +n.toFixed(4);

/** Every id under an element, its own too. */
const under = (e: TsxEl): string[] => [e.id, ...e.children.flatMap(under)];

/** The sounds to caption: those of the clips asked for, else every one heard; a sound heard twice at once (a video and
 * its separated sound) once. */
function voices(tree: TsxTree, sounds: PlacedSound[], i: { elements?: string[]; from?: string }): PlacedSound[] {
  const named = [...(i.elements ?? []), ...(i.from !== undefined ? [i.from] : [])].map((name) => {
    const f = findElement(tree, name);
    if ('why' in f) throw refused(f);
    return { name, ids: new Set(under(f.el)) };
  });
  const loud = sounds.filter((s) => s.volume !== 0);
  const silent = named.find((n) => !loud.some((s) => n.ids.has(s.id)));
  if (silent) throw new Error(`\`${silent.name}\` plays no sound: name the clip or track that is heard`);
  const seen = new Set<string>();
  return loud
    .filter((s) => !named.length || named.some((n) => n.ids.has(s.id)))
    .sort((a, b) => b.dur - a.dur)
    .filter((s) => {
      const key = JSON.stringify([s.src, s.at, s.in ?? 0, s.map]);
      return !seen.has(key) && !!seen.add(key);
    });
}

/** How a new caption looks: white with a dark edge, readable over any picture, at the foot of the frame; a tall frame's
 * higher up, clear of what an app draws over it. `up`: how many captions are under it. */
function look(root: TsxEl, up: number): Record<string, string> {
  const [w, h] = ['width', 'height'].map((k) => Number(/[\d.]+/.exec(root.attrs[k] ?? '')?.[0] ?? 1080)) as [number, number];
  const size = Math.round(Math.min(w, h) / 20);
  const attrs = {
    x: Math.round(w / 2),
    y: Math.round(h * (h > w ? 0.78 : 0.9) - up * size * 1.6),
    w: Math.round(w * 0.86),
    size,
    weight: 600,
    align: 'center',
    color: '#ffffff',
    stroke: '#000000',
    strokeWidth: Math.max(2, Math.round(size / 8)),
    strokeBehind: true,
  };
  return Object.fromEntries(Object.entries(attrs).map(([k, v]) => [k, attrSource(v)]));
}

/** The most a caption of this look holds on one line: what fits its width, and no more than is read at a glance. */
function fits(attrs: Record<string, string>): number {
  const n = (k: string) => Number(/^\{?([\d.]+)\}?$/.exec(attrs[k] ?? '')?.[1] ?? NaN);
  const most = n('w') / n('size');
  return Math.max(6, Math.min(18, Number.isFinite(most) ? most * 0.95 : 18));
}

/** The lines on whole frames, each at least one long and none over the next. */
function framed(lines: Line[], fps: number, end: number): Line[] {
  let free = 0;
  return lines.flatMap((l) => {
    const from = Math.max(free, Math.round(l.start * fps));
    const to = Math.min(Math.round(end * fps), Math.max(from + 1, Math.round(l.end * fps)));
    if (to <= from) return [];
    free = to;
    return [{ text: l.text, start: round(from / fps), end: round(to / fps) }];
  });
}

export const CAPTION_OPERATIONS: Operation[] = [
  rpcOperation('add_captions', {
    fr: 'FR1',
    description:
      "Put what is said in a composition on its timeline as text: each clip's own part of its file's transcript (transcribe the files first), at the times it is heard, however the recording was cut, moved or sped up; words cut out have no caption. elements or from (a track) name the clips to caption; without them, every sound heard. They are ordinary Text elements on a new track on top (a group in a layer composition), so restyle them with edit_elements or in the file. into: a captions track (or group) made before, whose texts are replaced and whose look is kept, after the cut has changed. People talking at once get a track each. Answers the tracks, how many lines, and the sounds left out for want of a transcript.",
    mutates: true,
    positional: ['composition'],
    run(ctx, i) {
      const rel = fileOf(ctx, i.composition);
      return checked(ctx, rel, async () => {
        const dir = ctx.project.dir;
        const s = await compileTsx(dir, rel);
        const c = s.composition as (NonNullable<typeof s.composition> & { sounds?: PlacedSound[] }) | null;
        if (!c) throw new Error(`${rel} does not compile: ${s.diagnostics.map((d) => d.message).join('; ')}`);
        let tree = readTsx(dir, rel).tree;
        const sounds = voices(tree, c.sounds ?? [], i);
        if (!sounds.length) throw new Error(`${i.composition} plays no sound to caption`);
        const said = new Map<string, TranscriptWord[] | null>();
        for (const { src } of sounds) {
          if (said.has(src)) continue;
          const id = idOf(dir, path.resolve(dir, src.replace(/^\//, '')));
          said.set(src, id ? (readTranscript(dir, id)?.words ?? null) : null);
        }
        const missing = [...said].flatMap(([src, words]) => (words ? [] : [src.replace(/^\//, '')]));
        const asked = !!i.elements?.length || i.from !== undefined;
        if (missing.length && (asked || missing.length === said.size))
          throw new Error(`no transcript yet of ${missing.join(', ')}: transcribe { media } each first, then add the captions`);
        const tracks = isTrackTree(tree);
        const root = tree.root[0]!;
        const fps = fpsOf(tree);
        const made: { track: string; lines: number }[] = [];
        let first: Line | undefined;
        for (const [k, lane] of lanesOf(sounds.filter((x) => said.get(x.src))).entries()) {
          const words = lane.flatMap((x) => heard(said.get(x.src)!, x));
          const refill = k === 0 ? i.into : undefined;
          let at: string;
          let style = look(root, k);
          if (refill !== undefined) {
            const f = findElement(tree, refill);
            if ('why' in f) throw refused(f);
            if (tracks) unlocked(laneOf(lanes(tree), f.el.id));
            else if (f.el.tag !== 'Group' || switchOf(f.el, 'locked')) throw new Error(`\`${refill}\` is not an unlocked group of captions`);
            at = f.path.join('/');
            const old = f.el.children.filter((e) => e.tag === 'Text');
            if (old[0]) style = Object.fromEntries(Object.entries(old[0].attrs).filter(([a]) => !ITS_OWN.has(a)));
            if (old.length) tree = ok(editTree(tree, { edit: 'delete', elements: old.map((e) => `${at}/${e.id}`) }));
          } else {
            const id = freeClipId(tree, 'captions');
            at = `${root.id}/${id}`;
            tree = tracks ? addTrack(tree, lanes(tree).length, id) : ok(editTree(tree, { edit: 'add', parent: root.id, element: { tag: 'Group', id } }));
          }
          const lines = framed(captionLines(words, fits(style), c.duration), fps, c.duration);
          first ??= lines[0];
          for (const l of lines) {
            const attrs = { text: attrSource(l.text), ...style, start: attrSource(l.start), duration: attrSource(round(l.end - l.start)) };
            tree = ok(editTree(tree, { edit: 'add', parent: at, element: { tag: 'Text', id: freeClipId(tree, 'caption'), attrs } }));
          }
          made.push({ track: at.split('/').at(-1)!, lines: lines.length });
        }
        if (!made.some((m) => m.lines)) throw new Error('nothing is said in what these clips play');
        writeTsxTree(dir, rel, tracks ? inOrder(tree) : tree);
        return { tracks: made, ...(first ? { start: first.start } : {}), ...(missing.length ? { untranscribed: missing } : {}) };
      });
    },
  }),
];
