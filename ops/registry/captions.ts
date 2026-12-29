// add_captions (docs/decisions/media.md#captions): what is said in a composition written as text elements at the times
// it is heard, from the transcripts of the files its clips play (transcripts/<media id>.json). They are ordinary
// <Text>s on a track of their own (in a layer composition, in a group of their own), so a person styles many at once and
// an agent edits the file. core/captions.ts makes the lines. Part of the operation registry (DP6).
import fs from 'node:fs';
import path from 'node:path';
import { captionLines, heard, lanesOf, plays, type Line } from '../../core/captions.ts';
import type { PlacedSound } from '../../core/sound-track.ts';
import { findElement } from '../../core/tsx-attr.ts';
import { refused } from '../../core/error-code.ts';
import { editTree } from '../../core/tsx-edits.ts';
import { addTrack, freeClipId, inOrder, isTrackTree, laneOf, lanes, OWN, switchOf, unlocked } from '../../core/tsx-tracks.ts';
import type { TsxEl, TsxTree } from '../../core/tsx-tree.ts';
import type { SpeechSegment, TranscriptWord } from '../../core/transcript.ts';
import { idOf, srcFile } from '../media-ids.ts';
import { rpcOperation, type Operation } from '../operation.ts';
import { besideCues, readTranscript } from '../transcripts.ts';
import { readSubtitles, subtitleCues, writeSubtitles, type SubtitleCue, type SubtitleRead } from '../subtitles.ts';
import { captionsIn } from '../../core/tsx-captions.ts';
import { compileTsx } from '../tsx-compile.ts';
import { readTsx, writeTsxTree } from '../tsx-nodes.ts';
import { fileOf } from './tsx-camera.ts';
import { attrSource, ok } from './tsx-elements.ts';
import { textSource } from '../../core/tsx-values.ts';
import { checked } from './tsx-run.ts';
import { fpsOf } from './tsx-timeline.ts';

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

/** Lines in as few lanes as hold them without two on screen at once, in time order: people heard over each other in a
 * subtitle file get a track each, as add_captions gives each a track when it captions speech. */
function laned(lines: Line[]): Line[][] {
  const out: Line[][] = [];
  for (const l of [...lines].sort((a, b) => a.start - b.start)) {
    const free = out.find((lane) => lane.at(-1)!.end <= l.start + 0.001);
    if (free) free.push(l);
    else out.push([l]);
  }
  return out;
}

/** What a subtitle file left out, said for whoever placed it: never claimed as imported. */
function leftOut(r: SubtitleRead): string[] {
  return [
    ...(r.styles
      ? [
          "the file's own look (ASS styles: fonts, colours, outlines, positions, moves, karaoke) was not read: the captions take the look of new captions, or of the ones in `into`",
        ]
      : []),
    ...(r.markup ? [`italic, bold or underline taken out of ${r.markup} line(s): a caption is one plain text`] : []),
    ...r.warnings,
  ];
}

/** The captions of a track (a track composition) or a group (a layer composition) as subtitle lines, in time order,
 * on the composition's clock. */
function captionsOf(tree: TsxTree, name: string): SubtitleCue[] {
  const f = findElement(tree, name);
  if ('why' in f) throw refused(f);
  const lines = captionsIn(tree, f.el, true);
  if (!lines) throw new Error(isTrackTree(tree) ? `\`${name}\` is not a track` : `\`${name}\` is not a group of captions`);
  return lines;
}

export const CAPTION_OPERATIONS: Operation[] = [
  rpcOperation('add_captions', {
    fr: 'FR1',
    description:
      "Put what is said in a composition on its timeline as text: each clip's own part of its file's transcript (transcribe the files first), at the times it is heard, however the recording was cut, moved or sped up; words cut out have no caption. elements or from (a track) name the clips to caption; without them, every sound heard. a file with no transcript but a subtitle file beside it (same folder and name, as talk.srt beside talk.mp4) is captioned from that file's lines, as written, without transcribing. subtitles (a .srt, .vtt, .ass or .ssa file: media:<id> or its path) takes the lines of that file instead, as they are written: with elements or from, its times are the times of the file those clips play, so it follows their cut; without, they count from at (seconds on the composition's clock, default 0). An ASS file's own look is not read, and the answer says what was left out. They are ordinary Text elements on a new track on top (a group in a layer composition), so restyle them with edit_elements or in the file. into: a captions track (or group) made before, whose texts are replaced and whose look is kept, after the cut has changed. People talking at once get a track each. Answers the tracks, how many lines, the sounds left out for want of a transcript, and in too_quiet the files where someone speaks too quietly to be written down well (captions are missing or wrong there: tell the person).",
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
        const asked = !!i.elements?.length || i.from !== undefined;
        // each lane: its lines once the look (and so how much a line holds) is known
        let lanesToWrite: ((style: Record<string, string>) => Line[])[];
        const extra: Record<string, unknown> = {};
        if (i.subtitles !== undefined) {
          if (i.at !== undefined && asked)
            throw new Error('at counts from the composition; with elements or from the times are those of the file the clips play: give one or the other');
          const sub = readSubtitles(dir, i.subtitles);
          let lines: Line[];
          if (asked) {
            const sounds = voices(tree, c.sounds ?? [], i);
            if (!sounds.length) throw new Error(`the clips named play no sound`);
            lines = lanesOf(sounds).flatMap((lane) =>
              lane.flatMap((x) =>
                subtitleCues(
                  heard(
                    sub.cues.map((q) => ({ text: q.text, start: q.start, end: q.end })),
                    x,
                  ),
                ),
              ),
            );
          } else {
            const at = Number(i.at ?? 0);
            if (!Number.isFinite(at)) throw new Error('at is seconds on the composition clock');
            lines = sub.cues.map((q) => ({ text: q.text, start: at + q.start, end: at + q.end })).filter((l) => l.start < c.duration);
          }
          if (!lines.length)
            throw new Error(asked ? 'no line of the subtitle file falls in what these clips play' : 'no line of the subtitle file falls in the composition');
          lanesToWrite = laned(lines).map((lane) => () => lane);
          extra.format = sub.format;
          const left = leftOut(sub);
          if (left.length) extra.left_out = left;
        } else {
          const sounds = voices(tree, c.sounds ?? [], i);
          if (!sounds.length) throw new Error(`${i.composition} plays no sound to caption`);
          // each file's words as transcribed, or else the lines of the subtitle file beside it, as written
          const said = new Map<string, { words: TranscriptWord[]; quiet?: SpeechSegment[] } | { cues: SubtitleCue[] } | null>();
          for (const { src } of sounds) {
            if (said.has(src)) continue;
            const rel = src.replace(/^\//, '');
            const id = idOf(dir, srcFile(dir, src));
            const written = id ? readTranscript(dir, id) : null;
            const beside = written ? null : besideCues(dir, rel);
            said.set(src, written ? { words: written.words, ...(written.quiet ? { quiet: written.quiet } : {}) } : beside ? { cues: beside.cues } : null);
          }
          const missing = [...said].flatMap(([src, words]) => (words ? [] : [src.replace(/^\//, '')]));
          if (missing.length && (asked || missing.length === said.size))
            throw new Error(`no transcript yet of ${missing.join(', ')}: transcribe { media } each first, then add the captions`);
          if (missing.length) extra.untranscribed = missing;
          const quiet = sounds.filter((x) => {
            const s = said.get(x.src);
            return s && 'words' in s && s.quiet?.some((q) => plays(q, x));
          });
          if (quiet.length) extra.too_quiet = [...new Set(quiet.map((x) => x.src.replace(/^\//, '')))];
          lanesToWrite = lanesOf(sounds.filter((x) => said.get(x.src))).map((lane) => {
            const words = lane.flatMap((x) => {
              const s = said.get(x.src)!;
              return 'words' in s ? heard(s.words, x) : [];
            });
            // a subtitle file's lines stay as written, each where its clip plays it
            const written = lane.flatMap((x) => {
              const s = said.get(x.src)!;
              return 'cues' in s
                ? subtitleCues(
                    heard(
                      s.cues.map((q) => ({ text: q.text, start: q.start, end: q.end })),
                      x,
                    ),
                  )
                : [];
            });
            return (style) => [...captionLines(words, fits(style), c.duration), ...written].sort((a, b) => a.start - b.start);
          });
        }
        const tracks = isTrackTree(tree);
        const root = tree.root[0]!;
        const fps = fpsOf(tree);
        const made: { track: string; lines: number }[] = [];
        let first: Line | undefined;
        for (const [k, linesOf] of lanesToWrite.entries()) {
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
            if (old[0]) style = Object.fromEntries(Object.entries(old[0].attrs).filter(([a]) => !OWN.has(a)));
            if (old.length) tree = ok(editTree(tree, { edit: 'delete', elements: old.map((e) => `${at}/${e.id}`) }));
          } else {
            const id = freeClipId(tree, 'captions');
            at = `${root.id}/${id}`;
            tree = tracks ? addTrack(tree, lanes(tree).length, id) : ok(editTree(tree, { edit: 'add', parent: root.id, element: { tag: 'Group', id } }));
          }
          const lines = framed(linesOf(style), fps, c.duration);
          first ??= lines[0];
          for (const l of lines) {
            const attrs = { text: textSource(l.text), ...style, start: attrSource(l.start), duration: attrSource(round(l.end - l.start)) };
            tree = ok(editTree(tree, { edit: 'add', parent: at, element: { tag: 'Text', id: freeClipId(tree, 'caption'), attrs } }));
          }
          made.push({ track: at.split('/').at(-1)!, lines: lines.length });
        }
        if (!made.some((m) => m.lines))
          throw new Error(
            extra.too_quiet
              ? `someone speaks in what these clips play, but too quietly to be written down: ${(extra.too_quiet as string[]).join(', ')}`
              : 'nothing is said in what these clips play',
          );
        writeTsxTree(dir, rel, tracks ? inOrder(tree) : tree);
        return { tracks: made, ...(first ? { start: first.start } : {}), ...extra };
      });
    },
  }),
  rpcOperation('export_captions', {
    fr: 'FR1',
    description:
      'Write the captions of a track (or, in a layer composition, a group of captions) out as a subtitle file to upload beside the film: format srt (default) or vtt, each text at the time it is on screen. out names the file (default out/<composition>-<track>.<format>). Texts whose words are keyed or worked out are left out and counted. Answers the file and how many lines it holds.',
    writes: true,
    positional: ['composition', 'track'],
    run(ctx, i) {
      const rel = fileOf(ctx, i.composition);
      const format = (i.format ?? 'srt') as 'srt' | 'vtt';
      if (format !== 'srt' && format !== 'vtt') throw new Error('format is srt or vtt');
      if (i.out && path.extname(i.out).toLowerCase() !== '.' + format) throw new Error(`a ${format} file ends in .${format}: name out <name>.${format}`);
      const tree = readTsx(ctx.project.dir, rel).tree;
      const lines = captionsOf(tree, i.track);
      if (!lines.length) throw new Error(`\`${i.track}\` holds no captions`);
      const name = path.basename(rel, '.tsx');
      const out = path.resolve(ctx.project.dir, i.out || path.join(ctx.outDir, `${name}-${i.track}.${format}`));
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, writeSubtitles(lines, format));
      const holder = findElement(tree, i.track);
      const texts = 'why' in holder ? lines.length : holder.el.children.filter((e) => e.tag === 'Text').length;
      return {
        out: path.relative(ctx.project.dir, out).split(path.sep).join('/'),
        lines: lines.length,
        ...(texts > lines.length ? { skipped: texts - lines.length } : {}),
      };
    },
  }),
];
