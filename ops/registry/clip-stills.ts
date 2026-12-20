// clip_stills: the stills the timeline draws along a video clip (ops/clip-stills.ts, docs/decisions/timeline.md#stills):
// a file's ladder of times and its picture's size, then the stills at times from it, made as `later` work. The
// Studio's timeline is its caller; the CLI and HTTP have it as every operation, local MCP does not (agent/tools.json).
import { BATCH, clipStills, clipStrip, type TabStill } from '../clip-stills.ts';
import type { Context } from '../context.ts';
import { rpcOperation } from '../operation.ts';
import { rel } from './inputs.ts';

/** The tab decodes video frames itself (web/src/render.ts mediaStill); the desktop asks ffmpeg. */
const tabStill = (ctx: Context): TabStill | undefined => (ctx.renderer as { mediaStill?: TabStill }).mediaStill?.bind(ctx.renderer);

export const CLIP_STILLS = rpcOperation('clip_stills', {
  fr: 'FR4',
  description: `A video's stills along a timeline clip, small WebPs kept in out/strips/. Without stills: its ladder (key frame times, or intra for a file whose every frame is one) and picture size. With stills: makes up to ${BATCH} missing ones when nothing more pressing runs, and answers those there are.`,
  positional: ['src'],
  writes: true,
  idempotent: true,
  run: async (ctx, i) => {
    const dir = ctx.project.dir;
    const strip = await clipStrip(dir, i.src);
    const facts = { src: i.src, duration: strip.ladder.duration, width: strip.width, height: strip.height };
    if (!i.stills)
      return {
        ...facts,
        lastFrame: strip.ladder.lastFrame,
        ...(strip.ladder.intra ? { intra: strip.ladder.intra } : { keys: strip.ladder.keys ?? [] }),
        stills: [],
      };
    const tab = tabStill(ctx);
    const made = await clipStills(
      dir,
      ctx.outDir,
      i.src,
      i.stills.map((s) => ({ t: s.t, key: !!s.key })),
      i.height ?? 72,
      tab ? { tab } : {},
    );
    return { ...facts, stills: made.map((s) => ({ t: s.t, file: rel(ctx, s.file) })) };
  },
});
