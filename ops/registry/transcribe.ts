// Speech to text on this computer (#1871): transcribe writes a media file's transcript (core/transcript.ts) from a
// speech model run here, as a job; transcript reads it back, a stretch at a time. Part of the operation registry (DP6):
// ops/registry/material.ts lists them.
import fs from 'node:fs';
import path from 'node:path';
import { parseTranscript, transcriptPath, TRANSCRIPT_VERSION, type Transcript } from '../../core/transcript.ts';
import type { Context } from '../context.ts';
import { exclusive } from '../history.ts';
import { fingerprint, idOf, MEDIA_REF, mediaTable, pathOf } from '../media-ids.ts';
import type { Operation } from '../operation.ts';
import { SPEECH_BYTES, SPEECH_MODEL, speechBytesMissing } from '../speech/files.ts';
import { SPEECH_LANGUAGES, type SpeechLanguage } from '../speech/sense-voice.ts';
import { transcribe } from '../speech-job.ts';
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

const readTranscript = (dir: string, id: string): Transcript | null => {
  const f = path.join(dir, transcriptPath(id));
  return fs.existsSync(f) ? parseTranscript(JSON.parse(fs.readFileSync(f, 'utf8'))) : null;
};

/** What an answer says of a transcript: where it is and how much it holds, not its words. */
const summary = (t: Transcript, current: boolean) => ({
  media: `media:${t.media}`,
  file: transcriptPath(t.media),
  lang: t.lang,
  duration: +t.duration.toFixed(2),
  segments: t.segments.length,
  words: t.words.length,
  by: t.by,
  ...(current ? {} : { stale: true }),
});

const r2 = (x: number) => Math.round(x * 100) / 100;

export const TRANSCRIPT_OPERATIONS: Operation[] = [
  {
    name: 'transcribe',
    fr: 'FR1',
    writes: true,
    description: `Write down what is said in a video or sound under media/, word by word with each word's start and end in seconds of the file, by a speech model (${SPEECH_MODEL}: Chinese, English, Japanese, Korean, Cantonese) run on this computer: nothing is sent anywhere. The model is not part of MOGA: the first time, transcribe answers how much it would download (${Math.round(SPEECH_BYTES / 1e6)} MB) and fetches nothing; ask the person, then call it again with download: true, which fetches the model once and keeps it for later runs. Kept as transcripts/<id>.json in the project (synced like media), with the stretches of speech (segments: the gaps between them are silence); transcript reads it. A file transcribed already answers its transcript at once unless the file changed since or replace is true. On the desktop a run that stopped before its end (cancelled, MOGA quit) goes on from about where it stopped when the same file is transcribed again. Over MCP it is a job waited for at most 45 s, then handed back still running (jobs { job, wait: true }); background: true hands the job back at once. Chinese and Japanese words are single characters; times come from the model and are within about a tenth of a second.`,
    input: {
      type: 'object',
      required: ['media'],
      properties: {
        media: { type: 'string', description: 'The file: "media:<id>" (search kind media) or its path under media/' },
        lang: { enum: [...SPEECH_LANGUAGES], description: 'The language spoken (zh, en, ja, ko, yue), or auto (the default) to let the model tell' },
        download: { type: 'boolean', description: 'Download the speech model if it is not on this device yet (once; transcribe says its size first)' },
        replace: { type: 'boolean', description: 'Transcribe again even when a transcript of this file as it is now exists' },
        background: { type: 'boolean', description: 'Hand back the job at once (follow it with jobs, stop it with cancel)' },
      },
    },
    positional: ['media'],
    run: async (ctx, i) => {
      const m = mediaFile(ctx, i.media);
      const had = readTranscript(ctx.project.dir, m.id);
      if (had && had.hash === m.hash && !i.replace) return summary(had, true);
      const missing = await speechBytesMissing();
      if (missing > 0 && !i.download)
        throw new Error(
          `Transcribing needs the speech model on this device first: ${Math.round(missing / 1e6)} MB to download once (${SPEECH_MODEL}). Ask the person, then call transcribe again with download: true.`,
        );
      const fetching = missing > 0;
      // one scale for the whole job: fetching the model (when it is not here yet), then the segments
      const share = fetching ? 40 : 0;
      const job = ctx.renderer.work(
        'transcribe',
        i,
        async (signal, progress) => {
          const t = await transcribe({
            file: m.file,
            hash: m.hash,
            ...(i.lang ? { lang: i.lang as SpeechLanguage } : {}),
            signal,
            queued: (why) => progress(share, 100, 'queued', why),
            progress: (step, done, total) => {
              const f = total > 0 ? done / total : 0;
              progress(
                Math.round(step === 'fetch' ? share * f : step === 'transcribe' ? share + (100 - share) * f : share),
                100,
                step === 'fetch' ? undefined : 'transcribing',
              );
            },
          });
          const out: Transcript = { version: TRANSCRIPT_VERSION, media: m.id, hash: m.hash, made: new Date().toISOString(), ...t };
          await exclusive(ctx.project, () => {
            const f = path.join(ctx.project.dir, transcriptPath(m.id));
            fs.mkdirSync(path.dirname(f), { recursive: true });
            fs.writeFileSync(f, JSON.stringify(out) + '\n');
          });
          return out;
        },
        { shape: (t: Transcript) => summary(t, true) },
      );
      if (ctx.surface === 'cli') {
        const done = await ctx.renderer.wait(job.id);
        if (done.status === 'failed') throw new Error(done.error);
        return done.status === 'done' ? done.result : done;
      }
      return i.background ? job : asJob(ctx, job);
    },
  },
  {
    name: 'transcript',
    fr: 'FR1',
    description:
      'What is said in a video or sound that transcribe has written down: its language, the stretches of speech (segments, the gaps between them silence) and the words, each [text, start, end] in seconds of the file. from and to keep the words and segments that overlap that stretch. stale: true when the file changed since it was transcribed (transcribe it again). Answers null when there is none yet.',
    input: {
      type: 'object',
      required: ['media'],
      properties: {
        media: { type: 'string', description: 'The file: "media:<id>" or its path under media/' },
        from: { type: 'number', minimum: 0, description: 'Seconds of the file to start at' },
        to: { type: 'number', minimum: 0, description: 'Seconds of the file to end at' },
      },
    },
    positional: ['media'],
    run: (ctx, i) => {
      const m = mediaFile(ctx, i.media);
      const t = readTranscript(ctx.project.dir, m.id);
      if (!t) return null;
      const from: number = i.from ?? 0;
      const to: number = i.to ?? Infinity;
      const within = (s: { start: number; end: number }) => s.end >= from && s.start <= to;
      return {
        ...summary(t, t.hash === m.hash),
        segments: t.segments.filter(within).map((s) => [r2(s.start), r2(s.end)]),
        words: t.words.filter(within).map((w) => [w.text, r2(w.start), r2(w.end), ...(w.speaker ? [w.speaker] : [])]),
      };
    },
  },
];
