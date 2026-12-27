// Transcribing from the Studio: what a file in the library (or a clip on the timeline) says is written down by a job
// on this computer (ops/registry/transcribe.ts). It is work done once on a file, not a layer or an effect: it is
// asked for from the file's menu, several files at once each get a job of their own, and the library shows how far
// each has got with a way to stop it, or why it failed and a way to go on (transcribe-jobs.tsx). The jobs are the
// server's, so one an agent started shows here too, and a window opened later finds them.
import { signal } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { Job } from '../../core/render-rpc.ts';
import { transcriptText } from '../../core/transcript.ts';
import { base, rpc, stillInProject } from '../api';
import { isOpen, openSide } from '../panels';
import { here, scopedComputed } from '../scope';
import { tell, tellError } from '../store';
import type { MenuEntry } from '../ui/menu';
import { browse } from './assets-library';
import { copy } from './copy';
import { errorWords } from './error-words';

export type TranscribeJob = Job & { input: { media: string; src: string; lang?: string; replace?: boolean } };
const isTranscription = (j: Job): j is TranscribeJob => j.kind === 'transcribe' && typeof (j.input as { src?: unknown } | null)?.src === 'string';

type Wait = { job: string; failed: boolean; end: (done: boolean) => void };
/** Each project's own jobs, the latest for each file. `batch` counts what was finished since nothing was going on. */
const project = scopedComputed(() => ({
  base: base(),
  jobs: signal<TranscribeJob[]>([]),
  gone: new Set<string>(),
  snapshot: 0,
  batch: 0,
  /** Who waits for each file to be written down, by its path (written): the job doing it, and whether that one failed. */
  waits: new Map<string, Wait>(),
}));
export const nameOf = (j: TranscribeJob) => j.input.src.split('/').pop()!;
/** Those going on, then those that failed and wait for a retry or to be put away. */
export const transcriptions = () => {
  const all = project().jobs();
  return [...all.filter((j) => j.status === 'running'), ...all.filter((j) => j.status === 'failed')];
};

const ended = (j: Job) => j.status !== 'running';
/** An event or a late answer: a job that ended stays ended, and a file's new job takes the place of its last one. */
function merge(jobs: TranscribeJob[], job: TranscribeJob) {
  const had = jobs.find((j) => j.id === job.id);
  if (had) return ended(had) ? jobs : jobs.map((j) => (j === had ? job : j));
  return [...jobs.filter((j) => j.input.src !== job.input.src || (!ended(j) && ended(job))), job];
}

/** Tells who waits for the job's file how it ended. One that failed is waited for still: its retry is a new job, which
 * takes its place. */
function tellWaiting(p: ReturnType<typeof project>, job: TranscribeJob) {
  const wait = p.waits.get(job.input.src);
  if (!wait) return;
  if (wait.failed && wait.job !== job.id) Object.assign(wait, { job: job.id, failed: false });
  if (wait.job !== job.id || !ended(job)) return;
  if (job.status === 'failed') wait.failed = true;
  else endWait(p, job.input.src, job.status === 'done');
}
function endWait(p: ReturnType<typeof project>, src: string, done: boolean) {
  p.waits.get(src)?.end(done);
  p.waits.delete(src);
}

export function heardTranscription(job: Job) {
  if (!isTranscription(job)) return;
  const p = project();
  if (p.gone.has(job.id)) return;
  const was = p.jobs().find((j) => j.id === job.id);
  p.jobs.set(merge(p.jobs(), job));
  tellWaiting(p, job);
  if (job.status !== 'done' || (was && ended(was))) return;
  p.batch++;
  // its file is marked in the library, and once the last one is in the person is told, wherever they are by then
  void browse().catch(() => {});
  if (p.jobs().some((j) => !ended(j))) return;
  tell(p.batch > 1 ? tr('transcribe.done_n', { n: p.batch }) : tr('transcribe.done', { name: nameOf(job) }));
  p.batch = 0;
}

/** The jobs as the server has them, on every connection. One heard of while they were read is newer. */
export function restoreTranscriptions() {
  const p = project();
  const current = stillInProject();
  const request = ++p.snapshot;
  const before = new Set(p.jobs());
  void rpc('jobs', {})
    .then((all) => {
      if (!current() || request !== p.snapshot || !Array.isArray(all)) return;
      const heard = p.jobs().filter((j) => !before.has(j));
      const listed = all
        .filter(isTranscription)
        .filter((j) => !p.gone.has(j.id) && !heard.some((n) => n.id === j.id))
        .sort((a, b) => a.started.localeCompare(b.started));
      p.jobs.set(heard.reduce(merge, listed.reduce<TranscribeJob[]>(merge, [])));
    })
    .catch(() => {});
}

/** Transcribes files, each as its own job. The speech model is fetched by the first one when this device lacks it. */
export async function transcribeMedia(files: string[], o: { replace?: boolean } = {}) {
  const w = here();
  const current = stillInProject(w);
  const p = project();
  let started = 0;
  for (const media of new Set(files)) {
    try {
      const got = await rpc('transcribe', { media, background: true, ...(o.replace ? { replace: true } : {}) }, w);
      if (!current()) return;
      if (!('status' in got)) continue; // written down already
      started++;
      // the stream may have said more of it by now
      if (!p.jobs().some((j) => j.id === got.id)) w.run(() => heardTranscription(got));
    } catch (e) {
      if (current()) w.run(() => tellError(errorWords(e), e));
    }
  }
  w.run(() => {
    if (!started) return void (files.length && tell(tr('transcribe.already')));
    if (!isOpen('assets')) tell(tr('transcribe.started', { n: started }), { label: tr('common.go_see'), run: () => openSide('assets') });
  });
}

/** Whether every file is written down, once the jobs of those that were not have ended; `waiting` is called when there
 * are any. One that failed is waited for until its retry is done. False when one was stopped, its failure was put away,
 * or the file was asked for again: the newest to ask is the one answered. */
export async function written(files: string[], waiting: () => void): Promise<boolean> {
  const w = here();
  const p = project();
  const going: Promise<boolean>[] = [];
  for (const media of files) {
    const got = await rpc('transcribe', { media, background: true }, w);
    if (!('status' in got)) continue;
    if (!isTranscription(got)) continue;
    const { src } = got.input;
    endWait(p, src, false);
    going.push(new Promise((end) => p.waits.set(src, { job: got.id, failed: false, end })));
    // the stream may have told its end before this answer came
    w.run(() => heardTranscription(p.jobs().find((j) => j.id === got.id) ?? got));
  }
  if (going.length) w.run(waiting);
  return (await Promise.all(going)).every(Boolean);
}

export function stopTranscription(job: TranscribeJob) {
  const w = here();
  void rpc('cancel', { job: job.id }, w).then(
    (j) => w.run(() => heardTranscription(j)),
    (e: unknown) => w.run(() => tellError(errorWords(e), e)),
  );
}
/** Goes on with one that failed, from about where it stopped. */
export const retryTranscription = (job: TranscribeJob) => transcribeMedia([job.input.src], { replace: !!job.input.replace });
/** Puts a failure away, and what waited for its retry with it. */
export function dismissTranscription(job: TranscribeJob) {
  const p = project();
  endWait(p, job.input.src, false);
  p.gone.add(job.id);
  p.jobs.update((all) => all.filter((j) => j.id !== job.id));
}

const SPEAKS = new Set(['video', 'audio']);
/** What a file's menu offers: to write down what is said in it (or in all that are picked), and once that is done, to
 * copy it or write it down again. */
export function transcribeEntries(files: { name: string; title: string; media?: string; transcript?: true; cloud?: true; missing?: unknown }[], id: string) {
  const all = files.filter((f) => SPEAKS.has(f.media ?? '') && !f.missing && !f.cloud);
  if (!all.length || all.length !== files.length) return [];
  const w = here();
  const fresh = all.filter((f) => !f.transcript);
  const out: MenuEntry[] = [];
  if (all.length === 1 && !fresh.length)
    out.push({
      label: tr('transcribe.copy'),
      icon: 'copy',
      onSelect: () => void copyTranscript(all[0]!.name, all[0]!.title),
      testID: `menu-transcript-copy-${id}`,
    });
  const which = fresh.length ? fresh : all;
  out.push({
    label: fresh.length ? (which.length > 1 ? tr('transcribe.menu_n', { n: which.length }) : tr('transcribe.menu')) : tr('transcribe.again'),
    icon: 'captions',
    onSelect: () =>
      void w.run(() =>
        transcribeMedia(
          which.map((f) => f.name),
          { replace: !fresh.length },
        ),
      ),
    testID: `menu-transcribe-${id}`,
  });
  return out;
}

async function copyTranscript(media: string, title: string) {
  const w = here();
  try {
    const t = await rpc('transcript', { media }, w);
    const text = transcriptText((t?.words ?? []).map(([word]) => word));
    await w.run(() => (text ? copy(text, title) : tell(tr('transcribe.silent'))));
  } catch (e) {
    w.run(() => tellError(errorWords(e), e));
  }
}
