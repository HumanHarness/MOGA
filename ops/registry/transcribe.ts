// Speech to text on this computer (#1871): transcribe writes a media file's transcript (core/transcript.ts) from a
// speech model run here, as a job; transcript reads it back, a stretch at a time. Part of the operation registry (DP6):
// ops/registry/material.ts lists them.
import fs from 'node:fs';
import path from 'node:path';
import { transcriptPath, TRANSCRIPT_VERSION, type SpeechSegment, type Transcript } from '../../core/transcript.ts';
import type { TranscriptSummary } from '../../core/transcript-rpc.ts';
import type { RpcInput } from '../../core/operation-rpc.ts';
import type { Context } from '../context.ts';
import { exclusive } from '../history.ts';
import { fingerprint, idOf, MEDIA_REF, mediaTable, pathOf } from '../media-ids.ts';
import { rpcOperation, type Operation } from '../operation.ts';
import type { Job, JobRunner } from '../render-jobs.ts';
import { SPEECH_BYTES, SPEECH_MODEL, speechBytesMissing } from '../speech/files.ts';
import { transcribe } from '../speech-job.ts';
import { besideCues, langOfSubtitle, readTranscript } from '../transcripts.ts';
import { asJob } from './render.ts';

const SOUND = /\.(mp4|mov|m4v|webm|mkv|avi|mp3|wav|m4a|aac|ogg|oga|opus|flac|aif|aiff)$/i;

/** A media file named by "media:<id>" or its path: its id, where it is on disk, and its fingerprint now. */
function mediaFile(ctx: Context, media: string) {
  const dir = ctx.project.dir;
  const ref = MEDIA_REF.exec(media);
  const id = ref ? ref[1]! : idOf(dir, media.replace(/^\//, ''));
  const rel = id === undefined ? undefined : pathOf(dir, id);
  if (id === undefined || rel === undefined) throw new Error(`${media} is not a media file of this project (search kind media lists them)`);
  const file = path.resolve(dir, rel);
  if (!fs.existsSync(file)) throw new Error(`media:${id} is missing (${rel}): missing_media lists what to find`);
  if (!SOUND.test(file)) throw new Error(`media:${id} (${path.basename(file)}) is not a video or a sound`);
  return { id, rel, file, hash: mediaTable(dir)[id]?.hash ?? fingerprint(file).hash };
}

const r2 = (x: number) => Math.round(x * 100) / 100;
const spans = (list: SpeechSegment[]) => list.map((s): [number, number] => [r2(s.start), r2(s.end)]);

/** What an answer says of a transcript: where it is and how much it holds, not its words. */
const summary = (t: Transcript, current: boolean): TranscriptSummary => ({
  media: `media:${t.media}`,
  file: transcriptPath(t.media),
  lang: t.lang,
  duration: +t.duration.toFixed(2),
  segments: t.segments.length,
  words: t.words.length,
  by: t.by,
  ...(t.quiet?.length ? { quiet: spans(t.quiet) } : {}),
  ...(current ? {} : { stale: true as const }),
});

/** What a subtitle file beside a media file says, as a transcript answers it: each line as written, a "word" from its
 * start to its end (the file gives no finer times), each a stretch of speech; by: subtitles. Null with none beside. */
function besideTranscript(dir: string, m: { id: string; rel: string }) {
  const beside = besideCues(dir, m.rel);
  if (!beside) return null;
  const { file, cues } = beside;
  return {
    media: `media:${m.id}`,
    file,
    lang: langOfSubtitle(file) ?? '',
    duration: r2(Math.max(0, ...cues.map((c) => c.end))),
    by: 'subtitles',
    cues,
  };
}

/** The transcriptions going on in this process, by what they read: a file asked for twice (two windows, an agent and a
 * person) is one job both follow. */
const going = new Map<string, { owner: JobRunner; id: string }>();

export const TRANSCRIPT_OPERATIONS: Operation[] = [
  rpcOperation('transcribe', {
    fr: 'FR1',
    writes: true,
    description: `Write down what is said in a video or sound under media/, word by word with each word's start and end in seconds of the file, by a speech model (${SPEECH_MODEL}: Chinese, English, Japanese, Korean, Cantonese) run on this computer: nothing is sent anywhere. The model is not part of MOGA: the first time on a device the job fetches it (${Math.round(SPEECH_BYTES / 1e6)} MB, once, kept for later runs; tell the person), with download: false it says how much is missing and fetches nothing. Kept as transcripts/<id>.json in the project (synced like media), with the stretches of speech (segments: the gaps between them are silence); transcript reads it. quiet, when the answer has it, lists stretches where someone speaks too quietly to be written down well: words are missing or wrong there, it is not silence even where no segment covers it, so tell the person and do not cut it as a pause. A file transcribed already answers its transcript at once unless the file changed since or replace is true; so does a file with a subtitle file beside it (same folder and name, as talk.srt or talk.zh.vtt beside talk.mp4): by: subtitles, its lines, and nothing is transcribed unless replace is true (an empty subtitle file, or one that does not read, counts as none). Several files can be asked for one after another with background: true: each is a job, and they take turns. A job says its stage: fetching (the model: done and total are bytes), queued (reason: what it waits for), transcribing (done is per cent). On the desktop a run that stopped before its end (cancelled, failed, MOGA quit) goes on from about where it stopped when the same file is transcribed again. Over MCP it is a job waited for at most 45 s, then handed back still running: call transcribe for the same file again to go on waiting for it (the same job, never a second one), or jobs { job, wait: true }; background: true hands the job back at once. Chinese and Japanese words are single characters; times come from the model and are within about a tenth of a second.`,
    positional: ['media'],
    run: async (ctx, i) => {
      const m = mediaFile(ctx, i.media);
      const had = readTranscript(ctx.project.dir, m.id);
      if (had && had.hash === m.hash && !i.replace) return summary(had, true);
      // a subtitle file beside it says what is said already: nothing is transcribed unless replace asks
      const beside = !had && !i.replace ? besideTranscript(ctx.project.dir, m) : null;
      if (beside) {
        const { cues, ...rest } = beside;
        return { ...rest, segments: cues.length, words: cues.length };
      }
      const missing = i.download === false ? await speechBytesMissing() : 0;
      if (missing > 0)
        throw new Error(
          `Transcribing needs the speech model on this device first: ${Math.round(missing / 1e6)} MB to download once (${SPEECH_MODEL}). Leave out download: false to fetch it.`,
        );
      const job = start(ctx, m, i);
      if (ctx.surface === 'cli') {
        const done = await ctx.renderer.wait(job.id);
        if (done.status === 'failed') throw new Error(done.error);
        return done.status === 'done' ? (done.result as TranscriptSummary) : done;
      }
      return i.background ? job : asJob<TranscriptSummary>(ctx, job);
    },
  }),
  rpcOperation('transcript', {
    fr: 'FR1',
    description:
      'What is said in a video or sound that transcribe has written down: its language, the stretches of speech (segments, the gaps between them silence) and the words, each [text, start, end] in seconds of the file. from and to keep the words and segments that overlap that stretch. quiet: stretches where someone speaks too quietly to be written down well (words missing or wrong, not silence), left out when there are none. stale: true when the file changed since it was transcribed (transcribe it again). With no transcript, a subtitle file beside it (same folder and name, as talk.srt beside talk.mp4) answers instead, by: subtitles, file naming it: each of its lines is one entry of words, from its start to its end, as the file gives no finer times. Answers null when there is neither.',
    positional: ['media'],
    run: (ctx, i) => {
      const m = mediaFile(ctx, i.media);
      const t = readTranscript(ctx.project.dir, m.id);
      const from = i.from ?? 0;
      const to = i.to ?? Infinity;
      const within = (s: { start: number; end: number }) => s.end >= from && s.start <= to;
      if (!t) {
        const beside = besideTranscript(ctx.project.dir, m);
        if (!beside) return null;
        const { cues, ...rest } = beside;
        const lines = cues.filter(within);
        return {
          ...rest,
          segments: lines.map((c): [number, number] => [r2(c.start), r2(c.end)]),
          words: lines.map((c): [string, number, number] | [string, number, number, string] =>
            c.speaker ? [c.text, r2(c.start), r2(c.end), c.speaker] : [c.text, r2(c.start), r2(c.end)],
          ),
        };
      }
      return {
        ...summary({ ...t, quiet: t.quiet?.filter(within) }, t.hash === m.hash),
        segments: spans(t.segments.filter(within)),
        words: t.words
          .filter(within)
          .map((w): [string, number, number] | [string, number, number, string] =>
            w.speaker ? [w.text, r2(w.start), r2(w.end), w.speaker] : [w.text, r2(w.start), r2(w.end)],
          ),
      };
    },
  }),
];

/** Transcribes a file as a job of this window, or follows the one that reads it already. */
function start(ctx: Context, m: ReturnType<typeof mediaFile>, i: RpcInput<'transcribe'>): Job {
  const dir = ctx.project.dir;
  const key = [path.resolve(dir), m.id, m.hash, i.lang ?? 'auto'].join('\n');
  const same = going.get(key);
  if (same) return ctx.renderer.follow(same.owner, same.id);
  const job = ctx.renderer.work(
    'transcribe',
    // the file by its id and by its path, whichever way it was named: what follows the job shows it beside the file
    { media: `media:${m.id}`, src: m.rel, ...(i.lang ? { lang: i.lang } : {}), ...(i.replace ? { replace: true } : {}) },
    async (signal, progress, write) => {
      const t = await transcribe({
        file: m.file,
        hash: m.hash,
        ...(i.lang ? { lang: i.lang } : {}),
        signal,
        queued: (why) => progress(0, 100, 'queued', why),
        progress: (step, done, total) =>
          step === 'fetch'
            ? progress(done, total, 'fetching')
            : progress(step === 'transcribe' && total > 0 ? Math.round((100 * done) / total) : 0, 100, 'transcribing'),
      });
      const out: Transcript = { version: TRANSCRIPT_VERSION, media: m.id, hash: m.hash, made: new Date().toISOString(), ...t };
      await exclusive(ctx.project, () =>
        write(() => {
          const f = path.join(dir, transcriptPath(m.id));
          fs.mkdirSync(path.dirname(f), { recursive: true });
          fs.writeFileSync(f, JSON.stringify(out) + '\n');
        }),
      );
      return out;
    },
    { shape: (t: Transcript) => summary(t, true), end: () => going.delete(key) },
  );
  going.set(key, { owner: ctx.renderer, id: job.id });
  return job;
}
