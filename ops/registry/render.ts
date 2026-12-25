// Rendering a composition to a video file (FR4): the whole of it or a part, in every language, as MP4, WebM or
// ProRes, one element alone and with or without its ground. Part of the operation registry (DP6).
import { PROXY_OPERATIONS } from './proxy.ts';
import { WAVEFORM_OPERATIONS } from './waveform.ts';
import { CUT_STILL_OPERATIONS } from './cut-still.ts';
import { errorCode } from '../../core/error-code.ts';
import { FfmpegMemoryError, ffmpegBeside } from '../ffmpeg.ts';
import path from 'node:path';
import { rpcOperation, type Operation } from '../operation.ts';
import type { Context } from '../context.ts';
import { MG, Project, type Target } from '../project.ts';
import { layerBox } from '../../core/design-features.ts';
import { ALPHA_CODECS, audioCodecRefusal, colourRefusal, videoExt, type Codec, type Crop } from '../encode.ts';
import { groundOf, isClear } from '../../core/ground.ts';
import type { Job, Progress, VideoResult } from '../render.ts';
import type { FileCheck, NotedJob, RenderedVideo } from '../../core/render-rpc.ts';
import { background, range, rel, target } from './inputs.ts';
import { claimOutputs, writerOf } from '../render-outputs.ts';
import { PRESENTATION_DECK_OPERATIONS } from './presentation-deck.ts';
import { EXPORT_SOUND } from './export-sound.ts';
import { pagesFor } from '../memory.ts';
import { drawnLang, tsxTarget } from '../tsx-target.ts';
import { alone, noGround } from '../tsx-alone.ts';
import { deliveryFor, viewAnswer } from '../colour-views.ts';
import { NO_VIEW } from '../../core/project-colour.ts';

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
  rpcOperation('render', {
    writes: true,
    idempotent: true,
    fr: 'FR4',
    description:
      'Render a composition, or one part of it (the time of an element, or from/to), to a video: MP4 (H.264, or H.265), WebM (VP9) or .mov (ProRes), frame-exact, parallel workers. Its sound is AAC in an MP4 or .mov and Opus in a WebM, at encode.audio kbps; encode.audioCodec "pcm" writes 24-bit PCM in a ProRes .mov, "none" leaves the sound out (export_sound writes the sound alone). alone=true with element renders that element by itself (a code layer, a component, a nested composition): nothing else of the composition, no sound, the frame cut to its box (its w × h where it rests); one with no size keeps the composition\'s frame. transparent=true leaves out the composition\'s ground and keeps the alpha channel, for motion graphics laid over other footage in an editor: it needs codec vp9 (WebM, the default then; browsers, OBS) or prores (ProRes 4444 .mov; After Effects, Premiere, Final Cut, DaVinci). A composition whose background is "transparent" keeps its alpha in vp9 or prores on its own, and shows black where it is transparent in an MP4. lang picks the language; lang="all" writes one video per language (<name>-<lang>.<ext>). quality "draft" encodes fast at a lower quality; scale renders fewer pixels (0.5: 960×540 for 1080p). What is rendered is the composition as it was when render was called: edits made while it runs do not change it (a pin from `pin` freezes it earlier). view picks the OpenColorIO display and view the film is written through once, after compositing (default: the project\'s delivery view, set_delivery_view; "monitor" matches this computer\'s preview; "none" MOGA\'s own output); the answer names it. For a quick look use preview. Over MCP a render that takes longer than 45 s answers with its job, still running: follow it with jobs { job, wait: true }, never render it again; a second render of a file being written gets that job (same settings) or is refused.',
    positional: ['composition'],
    run: async (ctx, i) => {
      if (i.alone && !i.element) throw new Error('alone renders one element: name it with element');
      const codec: Codec = i.encode?.codec ?? (i.transparent ? 'vp9' : 'h264');
      if (i.transparent && !ALPHA_CODECS.includes(codec))
        throw new Error(`${codec === 'h265' ? 'H.265' : 'H.264'} keeps no transparency: use codec vp9 (WebM) or prores (ProRes 4444 .mov)`);
      const colour = colourRefusal(i.encode?.colour, codec, !!i.transparent);
      if (colour) throw new Error(colour);
      const sound = audioCodecRefusal(i.encode?.audioCodec, codec);
      if (sound) throw new Error(sound);
      if (i.encode?.colour && i.encode.colour !== 'sdr' && (i.alone || (i.scale ?? 1) !== 1))
        throw new Error(`${i.encode.colour} is drawn by MOGA's engine, which renders the whole frame at scale 1: leave out alone and scale`);
      // the display and view it is written through, checked against its colour before anything is drawn
      const view = await deliveryFor(ctx.project, i.view, i.encode?.colour);
      if (view && view.colour !== 'sdr' && (i.alone || (i.scale ?? 1) !== 1))
        throw new Error(`${view.colour} is drawn by MOGA's engine, which renders the whole frame at scale 1: leave out alone and scale`);
      const ext = videoExt(codec);
      if (i.out && path.extname(i.out).toLowerCase() !== '.' + ext) throw new Error(`a ${codec} video is a .${ext} file: name out <name>.${ext}`);
      const encode = i.encode || i.transparent || view ? { ...i.encode, codec, ...(view ? { colour: view.colour } : {}) } : undefined;
      // a TSX composition is drawn by the engine (ops/engine-draw.ts) as its file is now: no pin, all of it
      const tsx = tsxTarget(ctx.project.dir, { composition: i.composition });
      if (!tsx && i.encode?.colour && i.encode.colour !== 'sdr')
        throw new Error(
          `${i.encode.colour} is drawn by MOGA's engine, which draws TSX: this composition is still JSON, convert the project first (convert_project)`,
        );
      if (!tsx && view) throw new Error(NO_VIEW);
      // a composition with no ground keeps its transparency in a video that can hold it; an MP4 shows black there, and
      // so does a film in a colour only the engine writes (its ProRes is 422 HQ, without alpha)
      const wide = !!i.encode?.colour && i.encode.colour !== 'sdr';
      const alpha =
        !!i.transparent ||
        (ALPHA_CODECS.includes(codec) &&
          !wide &&
          (tsx ? noGround(ctx.project.dir, tsx) : isClear(groundOf(ctx.project.compiled({ composition: i.composition }).meta.background))));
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
      const draw = async (lang: string | undefined) => {
        const composition = tsx
          ? i.composition
          : changed
            ? ctx.project.pin(i.composition, lang, changed)
            : pinned
              ? i.composition
              : ctx.project.pin(i.composition, lang);
        if (!tsx) pins.push(composition);
        // a pin is already in its language; a TSX composition is compiled in it
        const drawn = tsx ? drawnLang(ctx.project, lang) : undefined;
        const one = { ...i, composition, lang: drawn };
        const rg = range(ctx, one);
        const part = i.alone
          ? `-${i.element!.replaceAll('/', '-')}`
          : i.element || i.from !== undefined || i.to !== undefined
            ? `-f${rg.fromFrame}-${rg.toFrame}`
            : '';
        const named = tsx ? lang : Project.pinLang(composition);
        const suffix = named ? '-' + named : '';
        const out = path.resolve(ctx.project.dir, i.out || path.join(ctx.outDir, `${name}${suffix}${part}${i.theme ? '-' + i.theme : ''}.${ext}`));
        return {
          rg,
          target: target(one),
          options: {
            out,
            workers: i.workers || pagesFor(3),
            theme: i.theme,
            range: rg,
            scale: i.scale ?? 1,
            fast: i.quality === 'draft',
            encode,
            alpha,
            ...(!i.alone ? {} : tsx ? await alone(ctx.project.dir, tsx, i.element!, rg, drawn) : { crop: boxOf(ctx, target(one), i.element!) }),
            ...(view ? { view } : {}),
          },
        };
      };
      const release = () => pins.forEach((p) => ctx.project.unpin(p));
      const items = await Promise.all(langs.map(draw)).catch((e: unknown) => {
        release();
        throw e;
      });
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
      const shape = async (rs: VideoResult[]) => {
        const out = await Promise.all(
          rs.map(async (r, k) => ({
            ...r,
            ...(all ? { lang: langs[k] } : {}),
            out: i.absolute_out ? r.out : rel(ctx, r.out),
            from: +items[k].rg.from.toFixed(3),
            to: +items[k].rg.to.toFixed(3),
            check: await fileCheck(r.out, rel(ctx, r.out)),
            ...(view ? { view: viewAnswer(view) } : {}),
          })),
        );
        return all ? out : out[0];
      };
      const program = (onFrame?: Progress) => ctx.renderer.videosE(items, onFrame);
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
        return background(ctx, i) ? job : asJob<RenderedVideo | RenderedVideo[]>(ctx, job);
      }
      const unclaim = claimOutputs(outs, key);
      try {
        return await shape(await ctx.renderer.run(program()));
      } finally {
        unclaim();
        release();
      }
    },
  }),
  EXPORT_SOUND,
  ...PRESENTATION_DECK_OPERATIONS,
];

/** What the written file holds, as ffprobe reads it back, so no one probes it again; and how to see its frames. */
async function fileCheck(file: string, shown: string): Promise<FileCheck> {
  // The video is already in place. A skipped check says nothing about whether it plays.
  try {
    return await probeVideo(file, shown);
  } catch (error) {
    if (error instanceof FfmpegMemoryError) return { playable: null, error: error.message };
    throw error;
  }
}

async function probeVideo(file: string, shown: string): Promise<FileCheck> {
  const probe = ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,r_frame_rate,nb_frames:format=duration,size', '-of', 'json', file];
  const r = await ffmpegBeside('ffprobe', probe, { waitMs: 2000 });
  if (r.status === null) return { playable: null, error: `ffprobe did not finish: ${r.error?.message ?? r.signal}` };
  if (r.status) return { playable: false, error: r.stderr.trim() };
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

/** A job, with what it is paused for where that takes a person (the web version's web/src/tab-behind.ts). */
const paused = (j: Job): NotedJob =>
  j.reason === 'background'
    ? {
        ...j,
        note: 'paused: the MOGA tab is in the background, where the browser does not paint <Html> layers. It goes on by itself once a person brings the tab to the front: ask them to. Do not start it again.',
      }
    : j;

/** How long an MCP call waits for a render before handing back its job: clients give up on a call after a minute
 * (Claude Code's default), while the render goes on, and an agent that took that for a failure rendered again. */
export const MCP_WAIT_MS = Number(process.env.MOGA_MCP_WAIT_MS) || 45_000;

/** A job started for a call that waits: its answer when it ends within MCP_WAIT_MS, else the job, still running, with
 * how to follow it. */
export async function asJob<R = unknown>(ctx: Context, job: Job, ms = MCP_WAIT_MS): Promise<R | NotedJob> {
  const j = await settle(ctx, job.id, ms);
  if (j.status === 'done') return j.result as R;
  if (j.status === 'failed') throw Object.assign(new Error(j.error), errorCode(j));
  if (j.status === 'cancelled') return j;
  if (j.reason === 'background') return paused(j);
  return {
    ...j,
    note: `still running after ${Math.round(ms / 1000)} s, so it goes on in the background: jobs { job: "${j.id}", wait: true } waits for it (and answers with the result), cancel { job: "${j.id}" } stops it. Do not start it again.`,
  };
}

/** Following and stopping the jobs render and preview start. */
export const JOB_OPERATIONS: Operation[] = [
  ...PROXY_OPERATIONS,
  ...WAVEFORM_OPERATIONS,
  rpcOperation('jobs', {
    writes: true,
    fr: 'FR4',
    description:
      'Render, preview and proxy jobs (render with background: true, or one that outlasted an MCP call) with status and progress (done/total frames). With job, that one job; wait=true waits for it to finish (over MCP at most 45 s a call: call again while it still runs); cancel=true stops it (frames already rendered stay cached, so rendering again reuses them).',
    run: async (ctx, i) => {
      const id = i.job ?? i.id;
      if (!id) return ctx.renderer.list();
      if (i.cancel) return ctx.renderer.cancel(id);
      if (!i.wait) return paused(ctx.renderer.describe(id));
      if (ctx.surface !== 'mcp') return ctx.renderer.wait(id);
      const j = await settle(ctx, id, MCP_WAIT_MS);
      if (j.reason === 'background') return paused(j);
      return j.status === 'running' ? { ...j, note: `still running after ${MCP_WAIT_MS / 1000} s: call jobs { job: "${id}", wait: true } again` } : j;
    },
  }),
  rpcOperation('cancel', {
    writes: true,
    idempotent: true,
    fr: 'FR4',
    description:
      'Stop a proxy or background render job (render with background: true). Its pages close and its encoder is killed; frames already rendered stay in the frame cache, so rendering again reuses them. A job that has ended stays as it was. Returns the job; jobs lists them.',
    positional: ['job'],
    run: (ctx, i) => {
      const id = i.job ?? i.id;
      if (!id) throw new Error('name the job to stop: cancel { job: "render-1" } (jobs lists them)');
      return ctx.renderer.cancel(id);
    },
  }),
];
