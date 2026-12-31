// look: what an agent sees of a composition, reference, picture, video or component as one image: one frame,
// the frames at a list of times, or a grid over a stretch, each tile with its time under it.
import { lookOf, type Look } from '../input-look.ts';
import crypto from 'node:crypto';
import { stillView } from '../colour-views.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { probeMedia, readAhead, stillOf } from '../media-read.ts';
import { componentFields } from '../../core/frame-rpc.ts';
import { componentKey, componentStills } from './component-frames.ts';
import { rpcOperation, type In, type Operation } from '../operation.ts';
import type { Context } from '../context.ts';
import { MG } from '../project.ts';
import { colourAt, filePath } from '../media-ids.ts';
import { describedRef, descriptionOf } from '../descriptions.ts';
import * as history from '../history.ts';
import { frameDiff } from '../frame-diff.ts';
import { exampleFor } from '../feedback.ts';
import { readerFor } from '../inbox.ts';
import { lookSheet, type Still } from '../render.ts';
import { drawnLang, needComposition } from '../tsx-target.ts';
import { versionFolder } from '../engine-history.ts';
import { mediaKind, probeReference, referenceFile, referenceFrame } from '../references.ts';
import { OWN_THEME, S, langSuffix, needTarget, range, rel, target, toFrame } from './inputs.ts';
import { coded } from '../../core/error-code.ts';

/** A grid's columns x rows: up to five across and four down. */
export const GRID = {
  type: 'string',
  pattern: '^[1-5]x[1-4]$',
  default: '2x2',
  description: 'Columns x rows, up to 5x4, over a stretch (a list of times lays itself out)',
};
/** The grid that holds n frames at chosen times: at most four across, as few rows as fit. */
const gridFor = (n: number): [number, number] => {
  const cols = n <= 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : 4;
  return [cols, Math.ceil(n / cols)];
};
/** n frames spread over from..to (both ends in), or its middle for one. */
const spread = (from: number, to: number, n: number) =>
  n === 1 ? [Math.round((from + to) / 2)] : [...new Set(Array.from({ length: n }, (_, k) => Math.round(from + ((to - from) * k) / (n - 1))))];
type Region = { x: number; y: number; w: number; h: number };
type TabStill = (file: string, out: string, o?: { look?: Look; t?: number; region?: Region; crop?: boolean }) => Promise<string>;
/** The tab decodes pictures and video frames itself (web/src/render.ts mediaStill); the desktop asks ffmpeg. */
const tabStill = (ctx: Context): TabStill | undefined => (ctx.renderer as { mediaStill?: TabStill }).mediaStill?.bind(ctx.renderer);
/** A reference video's frame at t (seconds) written to out, its region boxed or (crop) cut out, on either target. */
export async function referenceStill(ctx: Context, ref: string, t: number, out: string, o: { region?: Region; crop?: boolean } = {}): Promise<string> {
  const tab = tabStill(ctx);
  return tab
    ? tab(referenceFile(ctx.project.dir, ref), out, { t, ...o, look: await lookOf(ctx.project.dir, colourAt(ctx.project.dir, ref)) })
    : referenceFrame(ctx.project.dir, ref, t, out, o);
}

export const REFERENCE_FRAME = rpcOperation('reference_frame', {
  fr: 'FR1',
  description:
    'A project picture or one frame of a reference video, with its colour interpretation, at t seconds, or at a mark (example id: its time and region). region boxes a part of the frame (its own pixels); crop=true returns only that part. To measure a stretch against a composition, use compare.',
  positional: ['reference', 't'],
  image: true,
  run: async (ctx, i) => {
    const dir = ctx.project.dir;
    if (i.picture) {
      const file = path.resolve(dir, i.picture);
      if (!file.startsWith(path.resolve(dir, 'media') + path.sep) || mediaKind(file) !== 'image' || !fs.existsSync(file))
        throw coded('media/missing', { name: i.picture }, `no picture "${i.picture}" under media/`);
      const look = await lookOf(dir, colourAt(dir, i.picture));
      const key = crypto
        .createHash('sha256')
        .update(JSON.stringify([file, fs.statSync(file).mtimeMs, look?.key]))
        .digest('hex');
      const out = path.join(ctx.outDir, 'tmp', 'references', key + '.png');
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, await stillOf({ file }, { format: 'png', look }));
      return { reference: i.picture, t: 0, file: rel(ctx, out) };
    }
    const e = i.example ? exampleFor(ctx.project, readerFor(ctx), i.example) : undefined;
    if (e && !e.reference) throw new Error(`example ${e.id} is not a mark on a reference`);
    const ref = e?.reference ?? i.reference;
    if (!ref) throw new Error('give reference (and t) or example');
    const t = i.t ?? e?.t ?? (e?.from !== undefined ? (e.from + (e.to ?? e.from)) / 2 : 0);
    const region = i.region ?? e?.region;
    const out = path.join(
      ctx.outDir,
      'tmp',
      'references',
      `${path.basename(ref)}-${crypto
        .createHash('sha256')
        .update(JSON.stringify([ref, (await lookOf(dir, colourAt(dir, ref)))?.key]))
        .digest('hex')
        .slice(0, 16)}-${t.toFixed(3)}${region ? '-' + [region.x, region.y, region.w, region.h].map(Math.round).join('_') : ''}${i.crop ? '-crop' : ''}.png`,
    );
    await referenceStill(ctx, ref, t, out, { region, crop: i.crop });
    return { reference: ref, t: +t.toFixed(3), ...(region ? { region } : {}), file: rel(ctx, out) };
  },
});

/** The files of this computer look shows in one image. */
const FILES_MAX = 16;
/** Where this process keeps them before a project is open. */
let looked: string | undefined;
/** Pictures and videos on this computer, before any of them is in the project (import_file brings one in): several as one
 * numbered sheet, a video by the frame a third of the way in (a first frame is often black), or one video at the times
 * asked for. Nothing is brought into the project, and none need be open: the picture is then kept in the system's
 * temporary folder. */
async function lookAtFiles(ctx: Context, i: In) {
  const paths = [i.file].flat().map(String);
  if (['composition', 'reference', 'media', 'component', 'example', 'element', 'lang', 'against', 'theme'].some((k) => i[k] !== undefined))
    throw new Error('give file alone (with t, from/to and grid for one video)');
  if (paths.length > 1 && [i.t, i.from, i.to].some((v) => v !== undefined)) throw new Error('t and from/to go with one video: give one file');
  for (const p of paths) {
    if (!path.isAbsolute(p)) throw new Error(`file takes absolute paths (search kind computer_file lists them), not "${p}"`);
    if (!fs.statSync(p, { throwIfNoEntry: false })?.isFile()) throw new Error(`no file "${p}"`);
    if (!['image', 'video'].includes(mediaKind(p) ?? '')) throw new Error(`look shows pictures and videos; "${p}" is ${mediaKind(p) ?? 'neither'}`);
  }
  await readAhead(paths);
  const about = paths.map((p) => {
    const { duration, video } = probeMedia(p);
    if (!video) throw new Error(`"${p}" holds no picture`);
    return { path: p, kind: mediaKind(p)!, width: video.width, height: video.height, fps: video.fps ?? 30, duration };
  });
  const sizes = (a: (typeof about)[number]) => ({
    width: a.width,
    height: a.height,
    ...(a.kind === 'video' ? { duration: +(a.duration ?? 0).toFixed(2) } : {}),
  });
  const dir = ctx.project ? path.join(ctx.outDir, 'tmp', 'look') : (looked ??= fs.mkdtempSync(path.join(os.tmpdir(), 'moga-look-')));
  fs.mkdirSync(dir, { recursive: true });
  const key = (x: unknown) => crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 16);
  const still = async (p: string, t: number | undefined) => {
    const out = path.join(dir, `file-${key([p, fs.statSync(p).mtimeMs, t])}.png`);
    if (!fs.existsSync(out)) fs.writeFileSync(out, await stillOf({ file: p }, { format: 'png', box: 1920, ...(t ? { at: t } : {}) }));
    return out;
  };
  const sheet = async (files: Still[], cols: number, rows: number, fit: boolean) => {
    const out = path.join(dir, `files-${key([files, cols, rows, i.max_edge])}.jpg`);
    const file = await lookSheet(files, out, { cols, rows, fit, maxEdge: i.max_edge ?? 1280, signal: ctx.signal });
    return ctx.project ? rel(ctx, file) : file;
  };
  const [only] = about;
  if (about.length === 1 && only!.kind === 'video') {
    const { fps, duration = 0 } = only!;
    const last = Math.max(0, duration - 1 / fps);
    const sec = (v: number | string) => Math.min(MG.toFrames(v, fps) / fps, last);
    const [c, r] = Array.isArray(i.t)
      ? gridFor(i.t.length)
      : i.t !== undefined
        ? [1, 1]
        : (String(i.grid ?? GRID.default)
            .split('x')
            .map(Number) as [number, number]);
    const at =
      i.t !== undefined ? [i.t].flat().map(sec) : spread(sec(i.from ?? 0) * fps, (i.to !== undefined ? sec(i.to) : last) * fps, c * r).map((f) => f / fps);
    const files = await Promise.all(at.map(async (t) => ({ frame: Math.round(t * fps), t, file: await still(only!.path, t) })));
    return {
      file: await sheet(files, c, r, false),
      files: [{ path: only!.path, ...sizes(only!) }],
      frames: files.map((f) => ({ t: +f.t.toFixed(3), frame: f.frame })),
    };
  }
  const files = await Promise.all(
    about.map(async (a, k) => {
      const t = a.kind === 'video' ? (a.duration ?? 0) / 3 : 0;
      return { frame: Math.round(t * a.fps), t, file: await still(a.path, a.kind === 'video' ? t : undefined), caption: String(k + 1) };
    }),
  );
  return { file: await sheet(files, ...gridFor(files.length), true), files: about.map((a, k) => ({ n: k + 1, path: a.path, ...sizes(a) })) };
}

/** look: what is asked for as one image (lookSheet), and the frames in it. */
export async function look(
  ctx: Context,
  i: In,
): Promise<{ file: string; frames: { t: number; frame: number; changed?: number; unsupportedGlyphs?: string[]; missing?: string[] }[]; against?: string }> {
  if (i.component && (i.composition || i.reference || i.media || i.example || i.element || i.lang)) throw new Error('give component alone');
  if (i.against !== undefined) return lookAgainst(ctx, i);
  // a list of times: those frames, in one sheet laid out to fit them
  const times: (number | string)[] | undefined = Array.isArray(i.t) ? i.t : undefined;
  if (times && (i.from !== undefined || i.to !== undefined)) throw new Error('t is a list of times and from/to a stretch: give one of the two');
  const [cols, rows] = times
    ? gridFor(times.length)
    : String(i.grid ?? '2x2')
        .split('x')
        .map(Number);
  const n = cols * rows;
  const one = i.t !== undefined && !times;
  const e = i.example ? exampleFor(ctx.project, readerFor(ctx), i.example) : undefined;
  // a file under media/: a video is looked at as a reference is, a picture as it is
  const media = i.media === undefined ? undefined : filePath(ctx.project.dir, String(i.media));
  if (media && !fs.existsSync(path.join(ctx.project.dir, media))) throw coded('media/missing', { name: media }, `no media file "${media}" (search kind media)`);
  const ref: string | undefined =
    (i.reference && filePath(ctx.project.dir, String(i.reference))) ?? (media && mediaKind(media) === 'video' ? media : undefined) ?? e?.reference;
  let files: Still[];
  let name: string;
  // a note or mark with no time asked for: the frames it kept, as the person saw them when writing it, the part they
  // circled drawn on them in the annotation red
  const kept = e?.still && !i.reference && !media && i.t === undefined && i.from === undefined && i.to === undefined && !i.element ? [e.still, e.stillEnd] : [];
  if (kept[0]) {
    name = `example-${e!.id}`;
    const at = e!.stillEnd ? [e!.from ?? e!.t ?? 0, e!.to ?? 0] : [e!.t ?? e!.from ?? 0];
    files = kept
      .filter((f): f is string => !!f)
      .map((f, k) => ({
        frame: e!.composition ? toFrame(ctx, { composition: e!.composition }, at[k]) : 0,
        t: at[k],
        file: path.join(ctx.project.dir, f),
        label: 'as written',
        // a reference's judged frame has its region drawn on it already (referenceStill)
        ...(e!.region && !e!.reference ? { region: e!.region } : {}),
      }));
  } else if (media && !ref) {
    if (mediaKind(media) !== 'image') throw new Error(`look shows pictures and videos; "${media}" is ${mediaKind(media) ?? 'neither'}`);
    name = path.basename(media);
    const file = path.join(ctx.outDir, 'tmp', 'look', `${name}.png`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      await stillOf({ file: path.join(ctx.project.dir, media) }, { format: 'png', look: await lookOf(ctx.project.dir, colourAt(ctx.project.dir, media)) }),
    );
    files = [{ frame: 0, t: 0, file }];
  } else if (ref) {
    // a reference: its own seconds (or frames), at t, across from/to, or across all of it
    const r = probeReference(ctx.project.dir, ref);
    const sec = (v: number | string) => MG.toFrames(v, r.fps) / r.fps;
    const region = e?.region;
    const at = times
      ? times.map((t) => Math.min(sec(t), r.duration - 1 / r.fps))
      : one
        ? [sec(i.t)]
        : i.from !== undefined || i.to !== undefined || e?.from !== undefined || e?.t !== undefined
          ? (() => {
              const a = i.from !== undefined ? sec(i.from) : (e?.from ?? e?.t ?? 0);
              const b = i.to !== undefined ? sec(i.to) : (e?.to ?? e?.t ?? r.duration);
              return a === b ? [a] : spread(a * r.fps, Math.min(b, r.duration) * r.fps - 1, n).map((f) => f / r.fps);
            })()
          : spread(0, r.duration * r.fps - 1, n).map((f) => f / r.fps);
    name = path.basename(ref);
    files = await Promise.all(
      at.map(async (t) => {
        const file = path.join(ctx.outDir, 'tmp', 'look', `${name}-${t.toFixed(3)}.png`);
        return { frame: Math.round(t * r.fps), t, file: await referenceStill(ctx, ref, t, file, { region }) };
      }),
    );
  } else if (i.component) {
    name = componentKey(JSON.stringify([i.component, i.theme, i.dur, i.attrs]));
    files = await componentStills(ctx, i.component, { t: i.t, from: i.from, to: i.to, count: n, theme: i.theme, attrs: i.attrs, dur: i.dur });
  } else {
    // a composition, or the one an example judged
    const tg: In = { ...i, composition: i.composition ?? e?.composition };
    if (e && !one && !times && i.from === undefined && i.to === undefined) {
      if (e.t !== undefined) tg.t = e.t;
      else if (e.from !== undefined) Object.assign(tg, { from: e.from, to: e.to ?? e.from });
    }
    needTarget(tg);
    if (i.theme) throw new Error(OWN_THEME);
    const frames = times
      ? [...new Set(times.map((t) => toFrame(ctx, tg, t)))]
      : tg.t !== undefined
        ? [toFrame(ctx, tg, tg.t)]
        : (({ fromFrame, toFrame: end }) => spread(fromFrame, end - 1, n))(range(ctx, tg));
    name = tg.composition + langSuffix(i);
    // a reference picture: through the project's delivery view, as still and covers are
    const view = await stillView(ctx.project);
    files = await ctx.renderer.stills(target(tg), frames, { outDir: path.join(ctx.outDir, 'tmp', 'look', name), ...(view ? { view } : {}) });
  }
  const span =
    files.length === 1
      ? `f${files[0].frame}`
      : times
        ? `at-${crypto
            .createHash('sha1')
            .update(files.map((f) => f.frame).join(','))
            .digest('hex')
            .slice(0, 8)}`
        : `f${files[0].frame}-${files.at(-1)!.frame}-${cols}x${rows}`;
  const out = path.join(ctx.outDir, 'tmp', 'look', `${name}-${span}.jpg`);
  const file = await lookSheet(files, out, { cols, rows, maxEdge: i.max_edge ?? 1280, signal: ctx.signal });
  return {
    file: rel(ctx, file),
    frames: files.map((f) => ({
      t: +f.t.toFixed(3),
      frame: f.frame,
      ...(f.unsupportedGlyphs ? { unsupportedGlyphs: f.unsupportedGlyphs } : {}),
      ...(f.missing ? { missing: f.missing } : {}),
    })),
  };
}

/** look as an operation: what an agent sees, with what was written about it before (or a reminder to write it now). */
export const LOOK: Operation = {
  name: 'look',
  idempotent: true,
  fr: 'FR4',
  description:
    'See a composition, reference video, picture or video under media/, files on this computer before importing them (file), component, or a judged example or note (example: its id; with no time given, the frame it kept as the person saw it when writing it) as one image: at t one frame; at a list of times (t: [1, 4.5, "80f", …], up to 16) a contact sheet of exactly those frames; over a stretch (from/to, an element, or neither: the whole) a grid of frames, each with its time under it. One call with every time you want to check costs far less than one call per time. against (a commit: an edit answers its commit; "<commit>^" is the version just before it) lays the composition at that version beside it now at the same times (up to 6), one row each of before, after and diff (red where they differ), with the share of each frame that changed: check that an edit changed what it meant to and nothing else. To see a stretch move (and hear it), render only it: render { composition, from, to, quality: "draft", scale: 0.5 }.',
  input: {
    type: 'object',
    properties: {
      composition: S.composition,
      reference: S.reference,
      media: { type: 'string', description: 'A picture or video under media/, e.g. media/photo.webp (search kind media)' },
      file: {
        anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: FILES_MAX }],
        description: `Pictures and videos on this computer that are not in the project yet, by absolute path (search kind computer_file): up to ${FILES_MAX} in one numbered sheet, or one video at t or from/to`,
      },
      ...componentFields,
      example: { type: 'string', description: 'A judged example or note id: with no t, from/to or element, the frame it kept when written' },
      t: {
        anyOf: [S.time, { type: 'array', items: S.time, minItems: 1, maxItems: 16 }],
        description: 'A time (2.5 or "80f"), or a JSON list of times ([0.5, 11], a list, not a string) for a contact sheet of those frames',
      },
      from: S.time,
      to: S.time,
      element: S.element,
      grid: GRID,
      max_edge: { type: 'integer', minimum: 256, maximum: 2048, default: 1280, description: 'Longer side of the image, px' },
      against: {
        type: 'string',
        description: 'A commit to compare the composition with (history lists them; "<commit>^" the version before it): before, after and diff side by side',
      },
      lang: S.lang,
    },
  },
  positional: ['composition', 't'],
  image: true,
  run: async (ctx, i) => {
    if (i.file !== undefined) return lookAtFiles(ctx, i);
    const seen = await look(ctx, i);
    if (i.against !== undefined) return seen;
    // what was written about it before, or a reminder to write it now: the next turn then reads instead of looking
    const media = i.media ?? i.reference;
    let ref = media
      ? `media:${filePath(ctx.project.dir, String(media))}`
      : i.component
        ? `component:${i.component}`
        : i.composition
          ? `composition:${i.composition}`
          : undefined;
    if (!ref) return seen;
    // a file by its id, as describe keeps it
    if (ref.startsWith('media:')) ref = describedRef(ref, ctx.project.dir).ref;
    const d = descriptionOf(ctx.project, ref);
    if (d) return { ...seen, described: { text: d.text, ...(d.spans ? { spans: d.spans } : {}), ...(d.stale ? { stale: true } : {}) } };
    // a composition changes as it is edited: only the files and parts it is made from are worth describing on sight
    return ref.startsWith('composition:') ? seen : { ...seen, describe: `nothing describes ${ref} yet: say what it shows with describe (spans for a video)` };
  },
};

/** The most times look against lays side by side: one row of before, after and diff each. */
export const AGAINST_MAX = 6;

/**
 * A composition now beside the same composition at an earlier version, at the same frames: one row per time of
 * before, after and where they differ (red: changed; ops/frame-diff.ts, so text laid out a pixel over does not count).
 * `against` is a commit id (an edit answers its `commit`), or `<id>^` for the version just before that commit.
 */
async function lookAgainst(ctx: Context, i: In) {
  if (!i.composition || i.media || i.reference || i.component || i.example)
    throw new Error('against compares a composition with an earlier version of it: give composition (and t, from/to or element)');
  const p = ctx.project;
  const spec = String(i.against);
  const base = history.get(p, spec.replace(/\^$/, ''));
  const version = spec.endsWith('^') ? base.parent : base.id;
  if (!version) throw new Error(`commit ${base.id} is the first: nothing comes before it`);
  const times: (number | string)[] | undefined = Array.isArray(i.t) ? i.t : undefined;
  if (times && (i.from !== undefined || i.to !== undefined)) throw new Error('t is a list of times and from/to a stretch: give one of the two');
  const now = target(i);
  const frames = times
    ? [...new Set(times.map((t) => toFrame(ctx, i, t)))]
    : i.t !== undefined
      ? [toFrame(ctx, i, i.t)]
      : (({ fromFrame, toFrame: end }) => spread(fromFrame, end - 1, 4))(range(ctx, i));
  if (frames.length > AGAINST_MAX) throw new Error(`against shows up to ${AGAINST_MAX} times side by side; ${frames.length} were asked for`);
  const name = i.composition + langSuffix(i);
  const dir = path.join(ctx.outDir, 'tmp', 'look', `${name}-against-${version.slice(0, 8)}`);
  // both through the delivery view the project has now, so only the composition's change shows
  const view = await stillView(p);
  const drawn = (side: string) => ({ outDir: path.join(dir, side), ...(view ? { view } : {}) });
  const tsx = needComposition(p.dir, i.composition);
  if (!history.get(p, version).tree[tsx]) throw new Error(`composition "${i.composition}" is not in version ${version}`);
  const sources = versionFolder(p, version, tsx, path.join(dir, 'source'), drawnLang(p, i.lang));
  const before = await ctx.renderer.stills(now, frames, { ...drawn('before'), sources });
  const after = await ctx.renderer.stills(now, frames, drawn('after'));
  const { PNG } = await import('pngjs');
  const rows = after.map((a, k) => {
    const b = before[k]!;
    const A = PNG.sync.read(fs.readFileSync(b.file));
    const B = PNG.sync.read(fs.readFileSync(a.file));
    const D = new PNG({ width: B.width, height: B.height });
    const changed = A.width === B.width && A.height === B.height ? frameDiff(A.data, B.data, B.width, B.height, D.data) : 1;
    const diff = path.join(dir, 'diff', `${a.frame}.png`);
    fs.mkdirSync(path.dirname(diff), { recursive: true });
    fs.writeFileSync(diff, PNG.sync.write(changed === 1 && A.width !== B.width ? B : D));
    return { b, a, diff, changed };
  });
  const tiles: Still[] = rows.flatMap((r) => [
    { ...r.b, label: 'before' },
    { ...r.a, label: 'after' },
    { ...r.a, file: r.diff, label: 'diff' },
  ]);
  const span = crypto.createHash('sha1').update(frames.join(',')).digest('hex').slice(0, 8);
  const out = path.join(ctx.outDir, 'tmp', 'look', `${name}-against-${version.slice(0, 8)}-${span}.jpg`);
  const file = await lookSheet(tiles, out, {
    cols: 3,
    rows: rows.length,
    maxEdge: i.max_edge ?? 1280,
    signal: ctx.signal,
  });
  return {
    file: rel(ctx, file),
    against: version,
    frames: rows.map((r) => ({
      t: +r.a.t.toFixed(3),
      frame: r.a.frame,
      changed: +r.changed.toFixed(4),
    })),
  };
}
