// Rendering a composition to a video file (FR4): the whole of it or a part, in every language, as MP4, WebM or
// ProRes, one element alone and with or without its ground. Part of the operation registry (DP6).
import { CUT_STILL_OPERATIONS } from './cut-still.ts';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import type { Operation } from '../operation.ts';
import type { Context } from '../context.ts';
import { MG, Project, type Target } from '../project.ts';
import { layerBox } from '../../core/design-features.ts';
import { ALPHA_CODECS, CODECS, PRESETS, videoExt, type Codec, type Crop } from '../encode.ts';
import { groundOf, isClear } from '../../core/ground.ts';
import type { Job, Progress, VideoResult } from '../render.ts';
import { S, background, range, rel, target } from './inputs.ts';
import { claimOutputs, writerOf } from '../render-outputs.ts';
import { nativeVideosE } from '../native-video.ts';
import { BAKE_OPERATIONS } from './bake.ts';
import { PRESENTATION_DECK_OPERATIONS } from './presentation-deck.ts';

/** Where an element rests in its composition's frame, as a render of it alone is cut: its box, or none (the whole
 * frame) when the document does not say how big it is. */
function boxOf(ctx: Context, tg: Target, element: string): Crop | undefined {
  const c = ctx.project.compiled(tg);
  const l = MG.layerOf(c, element);
  const b = l && l.type !== 'text' ? layerBox(c, l) : null;
  return b ? { x: b.x, y: b.y, w: b.w, h: b.h } : undefined;
}

export const RENDER_OPERATIONS: Operation[] = [
  ...CUT_STILL_OPERATIONS,
  {
    name: 'render',
    writes: true,
    idempotent: true,
    fr: 'FR4',
    description:
      'Render a composition, or one part of it (the time of an element, or from/to), to a video: MP4 (H.264, or H.265), WebM (VP9) or .mov (ProRes), frame-exact, parallel workers. alone=true with element renders that element by itself (a code layer, a component, a nested composition): nothing else of the composition, no sound, the frame cut to its box (its w × h where it rests); one with no size keeps the composition\'s frame. transparent=true leaves out the composition\'s ground and keeps the alpha channel, for motion graphics laid over other footage in an editor: it needs codec vp9 (WebM, the default then; browsers, OBS) or prores (ProRes 4444 .mov; After Effects, Premiere, Final Cut, DaVinci). A composition whose background is "transparent" keeps its alpha in vp9 or prores on its own, and shows black where it is transparent in an MP4. lang picks the language; lang="all" writes one video per language (<name>-<lang>.<ext>). quality "draft" encodes fast at a lower quality; scale renders fewer pixels (0.5: 960×540 for 1080p). What is rendered is the composition as it was when render was called: edits made while it runs do not change it (a pin from `pin` freezes it earlier). For a quick look use preview. Over MCP a render that takes longer than 45 s answers with its job, still running: follow it with jobs { job, wait: true }, never render it again; a second render of a file being written gets that job (same settings) or is refused.',
    input: {
      type: 'object',
      required: ['composition'],
      properties: {
        composition: S.composition,
        element: S.element,
        from: S.time,
        to: S.time,
        theme: S.theme,
        lang: { ...S.lang, pattern: '^(all|[a-z]{2,3}(-[A-Za-z0-9]{2,8})*)$', description: S.lang.description + '. "all" renders one video per language' },
        quality: { enum: ['final', 'draft'], default: 'final', description: 'final: x264 medium, CRF 18; draft: x264 ultrafast, CRF 26, for a quick check' },
        encode: {
          type: 'object',
          description:
            'Advanced encoding, over quality: codec (h264; h265 for smaller files; vp9 writes a WebM and prores a ProRes .mov, the two that keep transparency), crf (0-51, lower is better; h264 18 looks lossless, 23 is the usual default; ProRes has none) or bitrate (kbps, a target instead of a constant quality), preset (encoder speed: slower makes smaller files of the same quality), keyframe (seconds between keyframes), audio (the sound in kbps). The web version encodes by bitrate: a crf there becomes a bitrate and preset does not apply; it has no ProRes.',
          additionalProperties: false,
          properties: {
            codec: { enum: [...CODECS] },
            crf: { type: 'number', minimum: 0, maximum: 51 },
            bitrate: { type: 'number', minimum: 100, maximum: 200000 },
            preset: { enum: [...PRESETS] },
            keyframe: { type: 'number', minimum: 0.1, maximum: 60 },
            audio: { type: 'number', minimum: 32, maximum: 512 },
          },
        },
        alone: {
          type: 'boolean',
          default: false,
          description: 'With element: that element by itself, the frame cut to its box (the whole frame when it has no size)',
        },
        transparent: {
          type: 'boolean',
          default: false,
          description:
            'No ground: the video keeps its alpha channel (codec vp9, the default then, or prores). A composition whose background is "transparent" keeps it in vp9 or prores without this; in an MP4 it is black',
        },
        scale: { type: 'number', minimum: 0.25, maximum: 1, default: 1, description: 'Pixel scale of the video' },
        workers: { type: 'integer', minimum: 1, maximum: 8, default: 3 },
        engine: {
          enum: ['page', 'native'],
          default: 'page',
          description:
            'Experimental. page: each frame painted by the stage page (Chromium), as always. native: drawn on the GPU by the native engine (bench/native-render), several times faster; its code layers run in Chromium, alone, and are composited',
        },
        out: { type: 'string' },
        background: S.background,
      },
    },
    positional: ['composition'],
    run: async (ctx, i) => {
      if (i.alone && !i.element) throw new Error('alone renders one element: name it with element');
      const codec: Codec = i.encode?.codec ?? (i.transparent ? 'vp9' : 'h264');
      if (i.transparent && !ALPHA_CODECS.includes(codec))
        throw new Error(`${codec === 'h265' ? 'H.265' : 'H.264'} keeps no transparency: use codec vp9 (WebM) or prores (ProRes 4444 .mov)`);
      const ext = videoExt(codec);
      if (i.out && path.extname(i.out).toLowerCase() !== '.' + ext) throw new Error(`a ${codec} video is a .${ext} file: name out <name>.${ext}`);
      const encode = i.encode || i.transparent ? { ...i.encode, codec } : undefined;
      // a composition with no ground keeps its transparency in a video that can hold it; an MP4 shows black there
      const alpha =
        !!i.transparent || (ALPHA_CODECS.includes(codec) && isClear(groundOf(ctx.project.compiled({ composition: i.composition }).meta.background)));
      const all = i.lang === 'all';
      if (all && i.out) throw new Error(`out names one file; with lang "all" the videos go to out/<name>-<lang>.${ext}`);
      const pinned = ctx.project.isPinned(i.composition);
      if (all && pinned) throw new Error('a pin is in one language: pin each language and render each pin');
      const name = Project.unpinned(i.composition);
      const langs: (string | undefined)[] = all ? ctx.project.langs() : [i.lang];
      // the composition as it is now: edits made while it renders do not change it
      const pins: string[] = [];
      // alone and transparent render a changed copy of the composition: a pin of their own (of the pin given, if it is one)
      const changed = i.alone || i.transparent ? { only: i.alone ? i.element : undefined, transparent: !!i.transparent } : null;
      if (pinned && changed) pins.push(i.composition);
      const items = langs.map((lang) => {
        const composition = changed ? ctx.project.pin(i.composition, lang, changed) : pinned ? i.composition : ctx.project.pin(i.composition, lang);
        pins.push(composition);
        // a pin is already in its language
        const one = { ...i, composition, lang: undefined };
        const rg = range(ctx, one);
        const part = i.alone ? `-${i.element}` : i.element || i.from !== undefined || i.to !== undefined ? `-f${rg.fromFrame}-${rg.toFrame}` : '';
        const pinLang = Project.pinLang(composition);
        const suffix = pinLang ? '-' + pinLang : '';
        const out = path.resolve(ctx.project.dir, i.out || path.join(ctx.outDir, `${name}${suffix}${part}${i.theme ? '-' + i.theme : ''}.${ext}`));
        return {
          rg,
          target: target(one),
          options: {
            out,
            workers: i.workers || 3,
            theme: i.theme,
            range: rg,
            scale: i.scale ?? 1,
            fast: i.quality === 'draft',
            encode,
            alpha,
            crop: i.alone ? boxOf(ctx, target(one), i.element!) : undefined,
          },
        };
      });
      const release = () => pins.forEach((p) => ctx.project.unpin(p));
      // one file, one render at a time: two encoders writing it at once spoil it and each other
      const key = JSON.stringify({ ...i, background: undefined });
      for (const { options } of items) {
        const w = writerOf(options.out);
        if (!w) continue;
        release();
        const file = rel(ctx, options.out);
        if (w.job && w.key === key && ctx.renderer.describe(w.job).status === 'running')
          return {
            ...ctx.renderer.describe(w.job),
            note: `already rendering ${file} with these settings: follow this job (jobs { job: "${w.job}", wait: true }) rather than rendering again`,
          };
        throw new Error(
          w.job
            ? `${file} is being written by ${w.job}: wait for it (jobs { job: "${w.job}", wait: true }), cancel it first, or render to another out`
            : `${file} is being written by another render: wait for it, or render to another out`,
        );
      }
      const shape = (rs: VideoResult[]) => {
        const out = rs.map((r, k) => ({
          ...r,
          ...(all ? { lang: langs[k] } : {}),
          out: rel(ctx, r.out),
          from: +items[k].rg.from.toFixed(3),
          to: +items[k].rg.to.toFixed(3),
          check: fileCheck(r.out, rel(ctx, r.out)),
        }));
        return all ? out : out[0];
      };
      const program = (onFrame?: Progress) => (i.engine === 'native' ? nativeVideosE(ctx.project, items, onFrame) : ctx.renderer.videosE(items, onFrame));
      const outs = items.map((x) => x.options.out);
      // over MCP every render is a job, waited for while the call can wait (asJob)
      if (background(ctx, i) || ctx.surface === 'mcp') {
        let unclaim = () => {};
        const job = ctx.renderer.start('render', i, program, {
          shape,
          end: () => {
            unclaim();
            release();
          },
        });
        unclaim = claimOutputs(outs, key, job.id);
        return background(ctx, i) ? job : asJob(ctx, job);
      }
      const unclaim = claimOutputs(outs, key);
      try {
        return shape(await ctx.renderer.run(program()));
      } finally {
        unclaim();
        release();
      }
    },
  },
  // baking the preview: seconds rendered ahead and kept as videos (ops/registry/bake.ts)
  ...BAKE_OPERATIONS,
  ...PRESENTATION_DECK_OPERATIONS,
];

/** What the written file holds, as ffprobe reads it back, so no one probes it again; and how to see its frames. */
function fileCheck(file: string, shown: string) {
  const r = spawnSync('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'stream=codec_type,codec_name,r_frame_rate,nb_frames:format=duration,size',
    '-of',
    'json',
    file,
  ]);
  if (r.status) return { playable: false, error: r.stderr.toString().trim() };
  const j = JSON.parse(r.stdout.toString()) as {
    streams?: { codec_type: string; codec_name: string; r_frame_rate?: string; nb_frames?: string }[];
    format?: { duration?: string; size?: string };
  };
  const v = j.streams?.find((x) => x.codec_type === 'video');
  const a = j.streams?.find((x) => x.codec_type === 'audio');
  const [n, d] = (v?.r_frame_rate ?? '0/1').split('/').map(Number);
  return {
    playable: !!v,
    codec: v?.codec_name,
    fps: +(d ? n / d : n).toFixed(3),
    frames: v?.nb_frames ? Number(v.nb_frames) : undefined,
    seconds: +Number(j.format?.duration ?? 0).toFixed(3),
    bytes: Number(j.format?.size ?? 0),
    audio: a ? a.codec_name : null,
    see: `look { media: "${shown}", t: [...] } shows frames of this file`,
  };
}

/** The job once it has ended, or as it is after ms if it still runs. */
async function settle(ctx: Context, id: string, ms: number): Promise<Job> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([ctx.renderer.wait(id), new Promise((r) => (timer = setTimeout(r, ms)))]);
  clearTimeout(timer);
  return ctx.renderer.describe(id);
}

/** How long an MCP call waits for a render before handing back its job: clients give up on a call after a minute
 * (Claude Code's default), while the render goes on, and an agent that took that for a failure rendered again. */
export const MCP_WAIT_MS = Number(process.env.MOGA_MCP_WAIT_MS) || 45_000;

/** A job started for a call that waits: its answer when it ends within MCP_WAIT_MS, else the job, still running, with
 * how to follow it. */
export async function asJob(ctx: Context, job: Job, ms = MCP_WAIT_MS): Promise<unknown> {
  const j = await settle(ctx, job.id, ms);
  if (j.status === 'done') return j.result;
  if (j.status === 'failed') throw new Error(j.error);
  if (j.status === 'cancelled') return j;
  return {
    ...j,
    note: `still running after ${Math.round(ms / 1000)} s, so it goes on in the background: jobs { job: "${j.id}", wait: true } waits for it (and answers with the result), cancel { job: "${j.id}" } stops it. Do not start it again.`,
  };
}

/** Following and stopping the jobs render and preview start. */
export const JOB_OPERATIONS: Operation[] = [
  {
    name: 'jobs',
    writes: true,
    fr: 'FR4',
    description:
      'Render and preview jobs (render with background: true, or one that outlasted an MCP call) with status and progress (done/total frames). With job, that one job; wait=true waits for it to finish (over MCP at most 45 s a call: call again while it still runs); cancel=true stops it (frames already rendered stay cached, so rendering again reuses them).',
    input: {
      type: 'object',
      properties: {
        job: { type: 'string', description: 'The job id render or jobs returned (render-1)' },
        id: { type: 'string', description: 'Same as job' },
        wait: { type: 'boolean', default: false },
        cancel: { type: 'boolean', description: 'With job: stop it' },
      },
    },
    run: async (ctx, i) => {
      const id = i.job ?? i.id;
      if (!id) return ctx.renderer.list();
      if (i.cancel) return ctx.renderer.cancel(id);
      if (!i.wait) return ctx.renderer.describe(id);
      if (ctx.surface !== 'mcp') return ctx.renderer.wait(id);
      const j = await settle(ctx, id, MCP_WAIT_MS);
      return j.status === 'running' ? { ...j, note: `still running after ${MCP_WAIT_MS / 1000} s: call jobs { job: "${id}", wait: true } again` } : j;
    },
  },
  {
    name: 'cancel',
    writes: true,
    idempotent: true,
    fr: 'FR4',
    description:
      'Stop a background render job (render with background: true). Its pages close and its encoder is killed; frames already rendered stay in the frame cache, so rendering again reuses them. A job that has ended stays as it was. Returns the job; jobs lists them.',
    input: {
      type: 'object',
      properties: { job: { type: 'string', description: 'The job id render or jobs returned (render-1)' }, id: { type: 'string', description: 'Same as job' } },
    },
    positional: ['job'],
    run: (ctx, i) => {
      const id = i.job ?? i.id;
      if (!id) throw new Error('name the job to stop: cancel { job: "render-1" } (jobs lists them)');
      return ctx.renderer.cancel(id);
    },
  },
];
