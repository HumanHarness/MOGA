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
import { ALPHA_CODECS, audioCodecRefusal, colourRefusal, videoExt, type Codec } from '../encode.ts';
import type { Job, Progress, VideoResult } from '../render.ts';
import type { FileCheck, NotedJob, RenderedVideo } from '../../core/render-rpc.ts';
import type { Range } from '../../core/types.ts';
import { background, range, rel, target } from './inputs.ts';
import { claimOutputs, writerOf } from '../render-outputs.ts';
import { EXPORT_SOUND } from './export-sound.ts';
import { drawnLang, needComposition } from '../tsx-target.ts';
import { alone, noGround } from '../tsx-alone.ts';
import { deliveryFor, viewAnswer } from '../colour-views.ts';

export const RENDER_OPERATIONS: Operation[] = [
  ...CUT_STILL_OPERATIONS,
  rpcOperation('render', {
    writes: true,
    idempotent: true,
    fr: 'FR4',
    description:
      'Render a composition, or one part of it (the time of an element, or from/to), to a video: MP4 (H.264, or H.265), WebM (VP9) or .mov (ProRes), frame-exact. Its sound is AAC in an MP4 or .mov and Opus in a WebM, at encode.audio kbps; encode.audioCodec "pcm" writes 24-bit PCM in a ProRes .mov, "none" leaves the sound out (export_sound writes the sound alone). alone=true with element renders that element by itself (a code layer, a component, a nested composition): nothing else of the composition, no sound, the frame cut to its box (its w × h where it rests); one with no size keeps the composition\'s frame. transparent=true leaves out the composition\'s ground and keeps the alpha channel, for motion graphics laid over other footage in an editor: it needs codec vp9 (WebM, the default then; browsers, OBS) or prores (ProRes 4444 .mov; After Effects, Premiere, Final Cut, DaVinci). A composition whose background is "transparent" keeps its alpha in vp9 or prores on its own, and shows black where it is transparent in an MP4. lang picks the language; lang="all" writes one video per language (<name>-<lang>.<ext>). quality "draft" encodes fast at a lower quality; scale renders fewer pixels (0.5: 960×540 for 1080p). What is rendered is the composition as it was when render was called: edits made while it runs do not change it. view picks the OpenColorIO display and view the film is written through once, after compositing (default: the project\'s delivery view, set_delivery_view; "monitor" matches this computer\'s preview; "none" MOGA\'s own output); the answer names it. For a quick look use preview. Over MCP a render that takes longer than 45 s answers with its job, still running: follow it with jobs { job, wait: true }, never render it again; a second render of a file being written gets that job (same settings) or is refused. A render that is cut off (a crash, a power cut, a full disk, a cancel) keeps what it has made: the same call goes on from there (unfinished_exports lists them).',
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
      const tsx = needComposition(ctx.project.dir, i.composition);
      // a composition with no ground keeps its transparency in a video that can hold it; an MP4 shows black there, and
      // so does a film in a colour only the engine writes (its ProRes is 422 HQ, without alpha)
      const wide = !!i.encode?.colour && i.encode.colour !== 'sdr';
      const alpha = !!i.transparent || (ALPHA_CODECS.includes(codec) && !wide && noGround(ctx.project.dir, tsx));
      const all = i.lang === 'all';
      if (all && i.out) throw new Error(`out names one file; with lang "all" the videos go to out/<name>-<lang>.${ext}`);
      const langs: (string | undefined)[] = all ? ctx.project.langs() : [i.lang];
      const draw = async (lang: string | undefined) => {
        const drawn = drawnLang(ctx.project, lang);
        const one = { ...i, lang: drawn };
        const rg = range(ctx, one);
        const part = i.alone
          ? `-${i.element!.replaceAll('/', '-')}`
          : i.element || i.from !== undefined || i.to !== undefined
            ? `-f${rg.fromFrame}-${rg.toFrame}`
            : '';
        const suffix = lang ? '-' + lang : '';
        const out = path.resolve(ctx.project.dir, i.out || path.join(ctx.outDir, `${i.composition}${suffix}${part}.${ext}`));
        return {
          rg,
          target: target(one),
          options: {
            out,
            range: rg,
            scale: i.scale ?? 1,
            fast: i.quality === 'draft',
            encode,
            alpha,
            ...(i.alone ? await alone(ctx.project.dir, tsx, i.element!, rg, drawn) : {}),
            ...(view ? { view } : {}),
          },
        };
      };
      // what names an export: how it is run, and which of its languages is made, is not part of it
      const { background: _b, unfinished, absolute_out: _a, lang: _l, ...asked } = i;
      const items = (await Promise.all(langs.map(draw))).map((x, k) => ({
        ...x,
        options: {
          ...x.options,
          kept: {
            input: { ...asked, ...(langs[k] && { lang: langs[k] }) },
            ...(unfinished && { unfinished }),
          },
        },
      }));
      // one file, one render at a time: two encoders writing it at once spoil it and each other
      const key = JSON.stringify({ ...i, background: undefined, unfinished: undefined });
      for (const { options } of items) {
        const w = writerOf(options.out);
        if (!w) continue;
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
      const fpsOf = (r: Range) => r.frames / (r.to - r.from);
      const shape = async (rs: VideoResult[]) => {
        const out = await Promise.all(
          rs.map(async (r, k) => ({
            ...r,
            ...(all ? { lang: langs[k] } : {}),
            out: i.absolute_out ? r.out : rel(ctx, r.out),
            // of the video made: one gone on with is of the composition as it was
            from: +(r.fromFrame / fpsOf(items[k].rg)).toFixed(3),
            to: +(r.toFrame / fpsOf(items[k].rg)).toFixed(3),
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
          end: () => unclaim(),
        });
        unclaim = claimOutputs(outs, key, job.id);
        return background(ctx, i) ? job : asJob<RenderedVideo | RenderedVideo[]>(ctx, job);
      }
      const unclaim = claimOutputs(outs, key);
      try {
        return await shape(await ctx.renderer.run(program()));
      } finally {
        unclaim();
      }
    },
  }),
  rpcOperation('unfinished_exports', {
    writes: true,
    idempotent: true,
    fr: 'FR4',
    description:
      'The video renders of this project that were cut off (a crash, a power cut, a full disk, a cancel), latest first, with the frames made so far (done/total), the disk they take (bytes) and the input render was called with: calling render with it again makes only the rest. drop removes one and what it had made. One not gone on with for 14 days is removed.',
    run: async (ctx, i) => {
      if (i.drop) await ctx.renderer.dropUnfinished(i.drop);
      return (await ctx.renderer.unfinished()).map((u) => ({ ...u, out: rel(ctx, u.out) }));
    },
  }),
  EXPORT_SOUND,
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
      'Render, preview and proxy jobs (render with background: true, or one that outlasted an MCP call) with status and progress (done/total frames). With job, that one job; wait=true waits for it to finish (over MCP at most 45 s a call: call again while it still runs); cancel=true stops it (a video render keeps what it has made: rendering it again goes on from there).',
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
      'Stop a proxy or background render job (render with background: true). Its encoder is killed; a video render keeps what it has made, and rendering it again goes on from there (unfinished_exports lists and drops them). A job that has ended stays as it was. Returns the job; jobs lists them.',
    positional: ['job'],
    run: (ctx, i) => {
      const id = i.job ?? i.id;
      if (!id) throw new Error('name the job to stop: cancel { job: "render-1" } (jobs lists them)');
      return ctx.renderer.cancel(id);
    },
  }),
];
