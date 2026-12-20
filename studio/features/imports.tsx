// Importing: the one way anything comes into the project, and how far each thing has got. Files picked with +, dropped
// on the library or the composer, or pasted; files copied from where they are on the desktops; a package downloaded
// from MOGA Hub; a composition copied from another project: every one is a job here, with the same states and the same
// progress line (ui/progress, as an export shows its own). A file is sent in parts (upload_part) so a large one shows
// its bytes going in, then import_file takes it whole. While anything comes in, the library's switch on the Control
// Rail turns into a ring of how far all of it has got (overall), and the library shows a placeholder for each file with
// its own bar; one that did not come in stays there, with why and a retry, and the switch marks it. A Hub package or a
// project shows its bar on its own card. Callers never call import_file themselves: they call this module.
import { DEFAULT_ICON } from '../ui/labels';
import { Picker as Files, Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Icon, type IconName } from '../ui/icon';
import { IconButton } from '../ui/button';
import { LinearProgress } from '../ui/progress';
import type { ImportedFile } from '../../core/file-import-rpc.ts';
import type { Download, FetchedMedia, PendingMedia } from '../../core/library.ts';
import { base, rpc, stillInProject, type Ref } from '../api';
import { base64 } from '../file-url';
import { here, scoped, scopedComputed, type Win } from '../scope';
import { tellError } from '../error-notice';
import { tell } from '../store';
import { follows } from './download-key';
import { moveJob, over, type JobState } from './import-job';
import { errorWords } from './error-words';
import { size } from './sizes';

/** What a file became in the project (import_file's answer): media of a kind (with its id), an asset, a skill. */
export type Imported = Pick<ImportedFile, 'kind' | 'name' | 'path'> & { id?: string; colour?: string; detected?: string; autoColour?: true };
/** What an imported file is, as a reference a message can take along (a skill goes as /name instead). A media file is
 * named by its id, so the message or note still finds it after it is renamed or filed elsewhere. */
export function refOfImport(x: Imported): Ref | null {
  const id = x.id ?? x.path;
  switch (x.kind) {
    case 'skill':
      return null;
    case 'video':
      return { kind: 'reference', id, label: x.name };
    case 'image':
    case 'audio':
    case 'subtitle':
    case 'lut':
    case 'file':
      return { kind: 'media', id, label: x.name };
    default:
      return { kind: x.kind, id: x.name, label: x.name };
  }
}

/** Where files added in a message or a note are filed in the library: a folder named in the interface's language,
 * made the first time it is needed; from then on an ordinary folder. */
export const toFeedback = (): ImportTo => ({ folder: tr('library.feedback_folder') });
/** Where an import is filed in the library (import_file folder); none: at the top, as the library's own imports. */
export type ImportTo = { folder?: string };

/** Where a job's thing comes from: a file's bytes, a file copied from where it is, MOGA Hub, another project, or the
 * web a project was opened from (its media, which come after it: fetch_media). */
/** live: another device's file on its way here (live sync), shown until it is in; not a job of this window. */
export type Via = 'file' | 'path' | 'hub' | 'project' | 'later' | 'live';
/** One thing coming in. bytes is 0 while its size is not known. */
export type Job = {
  id: string;
  name: string;
  via: Via;
  bytes: number;
  done: number;
  /** where its work is (import-job.ts JOB: each move checked) */
  state: JobState;
  attempt?: number;
  error?: string;
  /** What it became, once in. */
  kind?: Imported['kind'] | 'component';
  /** A file of the project still to come (via later): where it lands, which opens in the preview while it comes. */
  path?: string;
  /** The project's base when this window started the download. */
  project?: string;
  /** A download that started on a card (cardJob): what it fetches, as `followed` names it. The card shows it until it is
   * in, and one that failed stays there, with why and a retry. */
  card?: string;
  /** Via live: the device it comes from, while that device still uploads it. */
  from?: string;
};
/** What a job's work is told as it goes. */
export type Progress = { at(done: number, bytes?: number): void; state(s: Job['state'], attempt?: number): void };

/** This window's jobs, oldest first. */
const allJobs = scoped<Job[]>([]);
export const jobs = scopedComputed(() => allJobs().filter((j) => j.project === undefined || j.project === base()));
/** The files on their way in, and those that did not come in (with why and a retry), for the library's placeholders. */
export const incoming = () => jobs().filter((j) => (!settled(j) || j.state === 'failed') && isFile(j));
export const settled = (j: Job) => j.state === 'done' || j.state === 'failed' || j.state === 'cancelled';
const isFile = (j: Job) => j.via === 'file' || j.via === 'path' || j.via === 'later';
/** One that did not come in stays with a retry: a file in the library, a download on its card. A copy says why where it
 * started. */
const kept = (j: Job) => j.state === 'failed' && (isFile(j) || !!j.card);
/** How far everything coming in has got, 0 to 1, for the rail's ring: null while no size is known yet, undefined when
 * nothing is coming in. */
export function overall(): number | null | undefined {
  const going = jobs().filter((j) => !settled(j));
  if (!going.length) return undefined;
  // what already came in this batch counts too, so the ring never goes back when one finishes
  const batch = jobs().filter((j) => j.state !== 'failed' && j.state !== 'cancelled');
  const total = batch.reduce((n, j) => n + j.bytes, 0);
  if (!total) return null;
  return Math.min(1, batch.reduce((n, j) => n + (j.state === 'done' ? j.bytes : j.done), 0) / total);
}
/** How many files did not come in and wait in the library on a retry or a dismiss. */
export const failures = () => jobs().filter((j) => kept(j) && isFile(j)).length;
/** What the rail's switch says to a screen reader while things come in or failed. */
export function railNote() {
  const all = jobs();
  const left = all.filter((j) => !settled(j)).length;
  if (left) {
    const o = overall();
    const head = tr(all.every((j) => j.via === 'hub') ? 'imports.title_downloading' : 'imports.title_active', { n: left, of: all.length });
    return o == null ? head : `${head} · ${Math.floor(o * 100)}%`;
  }
  return failures() ? tr('imports.title_failed', { n: failures(), of: all.length }) : '';
}
/** How to try a job again, and how to stop one, by its id. */
const retries = new Map<string, () => Promise<unknown>>();
const stops = new Map<string, () => void>();
/** Told what came in, once each batch is in: the library lists it first and reads itself again. */
const listeners = new Set<(got: Imported[]) => unknown>();
export const onImported = (f: (got: Imported[]) => unknown) => listeners.add(f);

/** The bytes sent in one part: big enough that the parts add little, small enough that the bar moves often. */
const PART = 4 * 1024 * 1024;
/** How long a finished batch is kept (the ring shows it full) once everything came in. */
const LINGER = 1500;

let seq = 0;
const newId = () => `im${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const patch = (w: Win, id: string, p: Partial<Job>) =>
  w.run(() => allJobs.update((all) => all.map((j) => (j.id === id ? { ...j, ...p, ...(p.state ? { state: moveJob(j.name, j.state, p.state) } : {}) } : j))));
const lingering = new Map<string, ReturnType<typeof setTimeout>>();
/** Once nothing is coming in, what came in is let go a moment later (failures stay, in the library). */
function settle(w: Win) {
  clearTimeout(lingering.get(w.key));
  const batch = w.run(jobs);
  if (batch.some((j) => !settled(j))) return;
  const finished = new Set(batch.filter((j) => !kept(j)).map((j) => j.id));
  if (!finished.size) return;
  lingering.set(
    w.key,
    setTimeout(() => w.run(() => allJobs.update((all) => all.filter((j) => !finished.has(j.id)))), LINGER),
  );
}
/** Lists things before any starts, so a person sees at once everything they brought in. */
function queue(w: Win, items: { name: string; via: Via; bytes?: number; path?: string; card?: string }[]): string[] {
  clearTimeout(lingering.get(w.key));
  const add = items.map((x) => ({
    id: newId(),
    name: x.name,
    via: x.via,
    bytes: x.bytes ?? 0,
    done: 0,
    state: 'waiting' as const,
    ...(x.path ? { path: x.path } : {}),
    ...(x.card ? { card: x.card } : {}),
    ...(x.via !== 'project' && x.via !== 'live' ? { project: base.of(w)() } : {}),
  }));
  // while anything is still coming in, these join its batch (the ring counts them all, what already came in too); once
  // everything came in, that batch is done with: the batch is this one, and the failures still waiting on a retry
  // a card asked again: its new job takes the failed one's place
  const again = (j: Job) => j.state === 'failed' && !!j.card && items.some((x) => x.card === j.card);
  w.run(() =>
    allJobs.update((all) => {
      all.filter(again).forEach((j) => retries.delete(j.id));
      const left = all.filter((j) => !again(j));
      return [...(left.some((j) => !settled(j)) ? left : left.filter(kept)), ...add];
    }),
  );
  return add.map((j) => j.id);
}
/** Stops a job that can be stopped (a download). */
export const stopJob = (id: string) => stops.get(id)?.();
export function dismiss(id?: string) {
  const gone = jobs().filter((j) => (id ? j.id === id : settled(j)));
  gone.forEach((j) => (retries.delete(j.id), stops.delete(j.id)));
  allJobs.update((all) => all.filter((j) => !gone.includes(j)));
}

/** Runs one job: its work is told how far it has got through `p`; a failure stays, with a retry. */
async function run<T>(w: Win, id: string, work: (p: Progress) => Promise<T>, kindOf: (got: T) => Job['kind'], stop?: () => void): Promise<T> {
  const p: Progress = {
    at: (done, bytes) => patch(w, id, bytes === undefined ? { done } : { done, bytes }),
    state: (state, attempt) => patch(w, id, { state, attempt }),
  };
  const current = stillInProject(w);
  // the maps first: the buttons read them when the job's state changes
  retries.delete(id);
  if (stop) stops.set(id, stop);
  patch(w, id, { error: undefined, done: 0 });
  try {
    const got = await work(p);
    // stopped meanwhile (its work came back anyway): it stays cancelled
    if (w.run(jobs).find((j) => j.id === id)?.state !== 'cancelled') patch(w, id, { state: 'done', kind: kindOf(got) });
    retries.delete(id);
    stops.delete(id);
    return got;
  } catch (e) {
    const was = w.run(jobs).find((j) => j.id === id);
    stops.delete(id);
    retries.set(id, () =>
      run(w, id, work, kindOf, stop).then(
        async (got) =>
          current() &&
          tellImported(
            w,
            [got as Imported | Imported[]].flat().filter((x) => x && 'path' in x),
          ),
      ),
    );
    patch(w, id, was?.state === 'cancelled' ? {} : { state: 'failed', error: errorWords(e) });
    // stopped by the person: a caller says nothing about it
    throw was?.state === 'cancelled' ? Object.assign(new Error((e as Error).message), { cancelled: true }) : e;
  } finally {
    settle(w);
  }
}
async function tellImported(w: Win, got: Imported[]) {
  if (!got.length || w.closed) return;
  const current = stillInProject(w);
  for (const f of listeners) if (current()) await w.run(() => f(got));
}

/** A file to send: a browser File reads a part at a time; anything else is read once. */
export type Source = { size?: number; slice?: (a: number, b: number) => Blob; arrayBuffer: () => Promise<ArrayBuffer> };
/** Sends a file's bytes for an operation that takes them (import_file, relink_media): a small one as data, a large one a
 * part at a time first (upload_part), so what has gone through moves the bar and nothing holds the whole file as
 * text. What to add to the operation's input. */
export async function sendBytes(file: Source, w: Win, p?: Progress): Promise<{ data: string } | { upload: string }> {
  const current = stillInProject(w);
  p?.state('sending');
  // only a browser File can be read a part at a time; anything else is read whole, once
  const whole = typeof file.slice === 'function' && typeof file.size === 'number' ? null : new Uint8Array(await file.arrayBuffer());
  const size = whole ? whole.length : file.size!;
  p?.at(0, size);
  const part = async (a: number, b: number) => (whole ? whole.subarray(a, b) : new Uint8Array(await file.slice!(a, b).arrayBuffer()));
  if (size <= PART) {
    const data = base64(await part(0, size));
    p?.at(size);
    return { data };
  }
  const upload = newId();
  for (let at = 0; at < size; at += PART) {
    const end = Math.min(size, at + PART);
    const data = base64(await part(at, end));
    if (!current()) throw new Error('The project changed during the upload');
    await rpc('upload_part', { upload, offset: at, data }, w);
    p?.at(end);
  }
  return { upload };
}
type FileToImport = { name: string; file: Source | null } | { name: string; path: string };

/** Picked, dropped and pasted files form one ordered batch in the project that received them. */
export async function importFiles(files: FileToImport[], to: ImportTo = {}): Promise<ImportedFile[]> {
  const w = here();
  const current = stillInProject(w);
  const ids = queue(
    w,
    files.map((f) => ('path' in f ? { name: f.name, via: 'path' } : { name: f.name, via: 'file', bytes: f.file?.size })),
  );
  const got: ImportedFile[] = [];
  for (const [n, f] of files.entries()) {
    if (!current()) break;
    if ('file' in f && !f.file) {
      patch(w, ids[n], { state: 'failed', error: tr('imports.too_big') });
      continue;
    }
    await run(
      w,
      ids[n],
      async (p) => {
        if (!current()) throw new Error('The project changed during the import');
        const source = 'path' in f ? { path: f.path } : { name: f.name, ...(await sendBytes(f.file!, w, p)) };
        if (!current()) throw new Error('The project changed during the import');
        p.state('saving');
        return rpc('import_file', { ...source, ...to }, w);
      },
      (x) => x.kind,
    )
      .then((x) => got.push(x))
      .catch(() => {});
  }
  if (!current()) {
    const abandoned = new Set(ids);
    for (const id of ids) retries.delete(id);
    allJobs.of(w).update((all) => all.filter((j) => !abandoned.has(j.id)));
    return [];
  }
  settle(w);
  await tellImported(w, got);
  return current() ? got : [];
}

/** Native file URIs name sources on the computer running MOGA. */
function pathFiles(uris: string[]): FileToImport[] {
  return uris.map((uri) => {
    const path = decodeURIComponent(uri.replace(/^file:\/\//, ''));
    return { name: path.split(/[\\/]/).pop() ?? path, path };
  });
}
export const importPaths = (uris: string[], to?: ImportTo) => importFiles(pathFiles(uris), to);

/** The composer can receive both clipboard bytes and file URIs in one paste. */
export const importPaste = (files: { name: string; data: Uint8Array }[], uris: string[], to?: ImportTo) =>
  importFiles(
    [
      ...files.map(({ name, data }) => ({ name, file: { size: data.length, arrayBuffer: async () => data.slice().buffer as ArrayBuffer } })),
      ...pathFiles(uris),
    ],
    to,
  );
export const importBytes = (name: string, bytes: Uint8Array) => importPaste([{ name, data: bytes }], []);

async function pick(choose: () => Promise<FileToImport[]>, to?: ImportTo): Promise<ImportedFile[]> {
  const w = here();
  const current = stillInProject(w);
  try {
    const files = await choose();
    return files.length && current() ? await w.run(() => importFiles(files, to)) : [];
  } catch (e) {
    if (current()) w.run(() => tellError(tr('library.import_error', { why: errorWords(e) }), e));
    return [];
  }
}
export const importPicked = (to?: ImportTo) => pick(chooseFiles, to);
export const importPickedPhotos = (to?: ImportTo) => pick(choosePhotos, to);
/** Picks photos from the system photo library; HEIC and other non-web formats are converted to JPEG natively. */
export async function choosePhotos() {
  const got = await Files.pickImages({ multiple: true, format: 'compatible' });
  return got.map((x, i) => ({ name: x.file.name || `photo-${i + 1}.jpg`, file: x.file }));
}
/** Picks files MOGA can bring in (media, assets, packages), not yet brought in: the start screen holds them until the
 * project they go into is made. */
export function chooseFiles() {
  return Files.pickFiles({
    multiple: true,
    filters: [
      {
        name: tr('library.files_filter'),
        // video, pictures, sound, subtitles, then assets, skills, exported items and component packages
        extensions: 'mp4 mov webm m4v mkv mxf png jpg jpeg gif webp svg avif mp3 wav m4a aac ogg flac srt vtt ass json md zip mogapkg'.split(' '),
      },
    ],
  });
}

/** Downloads under way in this project window, by what they fetch (later:<path>, hub:<package>, hub:<package>:<item>, cloud:<project>): their job, and
 * the server's download once it says which. */
type Following = { w: Win; id: string; download?: string; waiting?: boolean };
const followed = scopedComputed(() => {
  base();
  return new Map<string, Following>();
});
const ended = (d: Download) => d.status === 'done' || d.status === 'failed' || d.status === 'cancelled';
const apply = (f: Following, d: Download) => {
  // the download under way is another job's, which this one waits for
  if (f.waiting) return;
  // a job that ended (done, or stopped) hears nothing more: a late event must not move it back
  const j = f.w.run(jobs).find((x) => x.id === f.id);
  if (!j || over(j.state) || (f.download ? f.download !== d.id : ended(d))) return;
  f.download = d.id;
  if (d.status === 'cancelled') patch(f.w, f.id, { state: 'cancelled' });
  else if (d.status !== 'failed')
    patch(f.w, f.id, {
      state: d.status === 'retrying' || d.status === 'queued' ? d.status : d.status === 'checking' || d.status === 'done' ? 'saving' : 'downloading',
      attempt: d.attempt,
      done: d.received,
      bytes: d.total ?? 0,
    });
};
/** From this project's event stream (live.ts): a download moves its job's bar. */
export function downloadHeard(d: Download) {
  for (const [key, f] of followed()) if (follows(key, d.url)) apply(f, d);
}
/** The job a download is, while it is one: the card that started it shows the same line. */
export const downloadJob = (key: string) => {
  const f = followed().get(key);
  return f ? jobs().find((j) => j.id === f.id) : undefined;
};
/** Runs a download as a job: its bar follows the server's download of key, heard as events (hub) or asked for (a whole
 * project, on the start screen, where no project's events are heard). */
async function downloading<T>(key: string, name: string, bytes: number, work: () => Promise<T>, kind: Job['kind'], pkg?: string): Promise<T> {
  const w = here();
  const [id] = queue(w, [{ name, via: 'hub', bytes, ...(pkg ? { card: key } : {}) }]);
  const project = base.of(w)();
  const start = (turn?: Promise<unknown>) =>
    follow(
      w,
      id,
      key,
      work,
      () => kind,
      () => !w.closed && base.of(w)() === project,
      turn,
    );
  return pkg ? inTurn(`${w.key} ${project} ${pkg}`, start) : start();
}
/** The last import of each package under way. The server lists a package's download by the package alone, whichever item
 * it is for, and two at once share its bytes: a bar could follow, and a stop could end, the other's. So a package's
 * imports go one after another, the later ones waiting; different packages come in at the same time. */
const turns = new Map<string, Promise<unknown>>();
function inTurn<T>(pkg: string, start: (turn?: Promise<unknown>) => Promise<T>): Promise<T> {
  const before = turns.get(pkg);
  const mine = start(before);
  // one stopped while it waited still leaves the next waiting for those before it
  const last = Promise.allSettled([before, mine]);
  turns.set(pkg, last);
  void last.then(() => turns.get(pkg) === last && turns.delete(pkg));
  return mine;
}
/** Runs a queued job whose work is the server's download of key: the bar follows it. */
async function follow<T>(
  w: Win,
  id: string,
  key: string,
  work: () => Promise<T>,
  kindOf: (got: T) => Job['kind'],
  current: () => boolean,
  turn?: Promise<unknown>,
): Promise<T> {
  if (!current()) throw new Error('The project changed during the download');
  const f: Following = { w, id, ...(turn ? { waiting: true } : {}) };
  const downloads = followed.of(w)();
  downloads.set(key, f);
  let active = true;
  // A stop pressed before the server reports its id is sent once the next poll finds it.
  let stopRequested = false;
  let leave = () => {};
  const left = new Promise<void>((done) => (leave = done));
  const stop = () => {
    if (f.waiting) {
      // nothing is fetched for it yet: it is out of the line at once
      patch(w, id, { state: 'cancelled' });
      return leave();
    }
    stopRequested = !f.download;
    if (f.download && active && current()) void rpc('downloads', { cancel: f.download }, w).catch(() => {});
  };
  // the server lists every download it is making (downloads): asked a few times a second, it moves the bar wherever
  // the event stream does not reach
  const timer = setInterval(() => {
    if (!current() || f.waiting) return;
    void rpc('downloads', {}, w)
      .then((all) => {
        // an earlier download of the same thing that already ended is not this one (its full bar would stay)
        const d = all.find((x) => follows(key, x.url) && (f.download ? x.id === f.download : !ended(x)));
        if (d && active && current()) {
          apply(f, d);
          if (stopRequested && !ended(d)) stop();
        }
      })
      .catch(() => {});
  }, ASK_EVERY);
  try {
    return await run(
      w,
      id,
      async (p) => {
        if (f.waiting) {
          await Promise.race([turn, left]);
          if (w.run(jobs).find((j) => j.id === id)?.state === 'cancelled') throw new Error('the download was cancelled');
          if (!current()) throw new Error('The project changed during the download');
          f.waiting = false;
        }
        p.state('downloading');
        return w.run(work);
      },
      kindOf,
      stop,
    );
  } catch (e) {
    // tried again, it is followed again, so its bar moves as the first time
    if (retries.has(id))
      retries.set(id, () =>
        follow(w, id, key, work, kindOf, current).then((got) => {
          if (current())
            return tellImported(
              w,
              [got as Imported | Imported[]].flat().filter((x) => x && 'path' in x),
            );
        }),
      );
    throw e;
  } finally {
    clearInterval(timer);
    active = false;
    if (downloads.get(key) === f) downloads.delete(key);
  }
}
/** How often a download's bar asks how far it has got. */
const ASK_EVERY = 300;
/** Downloads a package from MOGA Hub into the project (hub_import). */
export function importFromHub(c: { name: string; title: string }) {
  const w = here();
  return downloading(`hub:${c.name}`, c.title, 0, () => rpc('hub_import', { name: c.name }, w), 'component', c.name).then(
    () => true,
    (e: Error & { cancelled?: boolean }) => {
      // stopped says nothing; a failure says why here too: the person may have left its card
      if (!e.cancelled) w.run(() => tellError(errorWords(e), e));
      return false;
    },
  );
}
/** Downloads one item of a package from MOGA Hub into this project (hub_import items: a sound, a picture, a clip), as a
 * job with its bar; true once it is in. */
export function importItemFromHub(pkg: string, item: string, title: string) {
  const w = here();
  return downloading(`hub:${pkg}:${item}`, title, 0, () => rpc('hub_import', { name: pkg, items: [item] }, w), undefined, pkg).then(
    () => true,
    (e: Error & { cancelled?: boolean }) => {
      if (!e.cancelled) w.run(() => tellError(errorWords(e), e));
      return false;
    },
  );
}
/** Downloads a project package from MOGA Hub (hub_import), which opens as a new project of its own and never goes into
 * this one (named `as`, else after the package): the new project, or null when it was stopped or failed (a failure says
 * why; offline, `offline` says it instead of the error). */
export function openProjectFromHub(c: { name: string; title: string }, o: { as?: string; offline?: string } = {}) {
  const w = here();
  return downloading(`hub:${c.name}`, c.title, 0, () => rpc('hub_import', { name: c.name, ...(o.as ? { as: o.as } : {}) }, w), undefined, c.name).then(
    // a project package opens as a project of its own; any other package went into this one, and opens nothing
    (r) => ('opened' in r ? r : null),
    (e: Error & { cancelled?: boolean }) => {
      if (e.cancelled) return null;
      if (o.offline && /unreachable|offline|fetch failed|network/i.test(e.message)) w.run(() => tell(o.offline!));
      else w.run(() => tellError(errorWords(e), e));
      return null;
    },
  );
}
/** What a card's download fetches: a package, or one item of it. */
export const cardKey = (pkg: string, item?: string) => (item ? `hub:${pkg}:${item}` : `hub:${pkg}`);
/** The job a card shows: its download while it goes, as it comes in, or once it failed; none once stopped or let go. */
export const cardJob = (key: string) => jobs().findLast((j) => j.card === key && j.state !== 'cancelled');
export const hubJob = (name: string) => downloadJob(cardKey(name));
/** Downloads a whole project from MOGA Hub onto this computer (cloud_open): its files, as one bar. */
export const openFromHub = <T,>(c: { id: string; title: string; size: number }, open: () => Promise<T>) =>
  downloading(`cloud:${c.id}`, c.title, c.size, open, undefined);
export const cloudJob = (id: string) => downloadJob(`cloud:${id}`);
/** List every new file at once, then fetch them in order. A person's retry reuses the failed job.
 * Claim those jobs before the first await so another press or automatic fetch sees them waiting. */
export async function importLater(all: PendingMedia[], retry: boolean) {
  const w = here();
  const origin = base.of(w)();
  const current = () => !w.closed && base.of(w)() === origin;
  const files: { id: string; file: PendingMedia }[] = [];
  for (const file of all) {
    const job = jobs().find((j) => j.via === 'later' && j.path === file.path);
    if (job) {
      if (!retry || job.state !== 'failed') continue;
      retries.delete(job.id);
      patch(w, job.id, { state: 'waiting', done: 0, error: undefined });
    }
    const id = job?.id ?? queue(w, [{ name: file.path.split('/').pop()!, via: 'later', bytes: file.size, path: file.path }])[0];
    files.push({ id, file });
  }
  const got: FetchedMedia[] = [];
  let error: unknown;
  if (!files.length) return { got };
  for (const { id, file } of files) {
    if (!current()) break;
    try {
      // follow reuses this callback when a person retries from the job.
      let background = !retry;
      const received = await follow(
        w,
        id,
        `later:${file.path}`,
        () => {
          const input = { path: file.path, background };
          background = false;
          return rpc('fetch_media', input, w);
        },
        () => file.kind,
        current,
      );
      got.push(...received);
    } catch (e) {
      error ??= e;
    }
  }
  if (!current()) {
    const ids = new Set(files.map(({ id }) => id));
    allJobs.of(w).update((jobs) => jobs.filter((j) => !ids.has(j.id)));
    for (const id of ids) retries.delete(id);
    return { got: [] };
  }
  settle(w);
  await tellImported(w, got);
  return { got, error };
}
/** Copies another project's composition or asset into this one, as a job. */
export async function importFromProject<T>(title: string, work: () => Promise<T>): Promise<T> {
  const w = here();
  const [id] = queue(w, [{ name: title, via: 'project' }]);
  return run(
    w,
    id,
    (p) => (p.state('saving'), work()),
    () => undefined,
  );
}

// ---- how it looks

export { size } from './sizes';
/** How far it has got, 0 to 1; null while there is nothing to count (saving, a size not known). */
export const fraction = (j: Job): number | null =>
  j.state === 'done'
    ? 1
    : j.state === 'waiting'
      ? 0
      : (j.state === 'queued' || j.state === 'sending' || j.state === 'downloading' || j.state === 'retrying') && j.bytes
        ? Math.min(1, j.done / j.bytes)
        : null;
const ICON_OF: Record<NonNullable<Job['kind']>, IconName> = {
  video: 'film',
  image: 'image',
  audio: 'music',
  subtitle: 'type',
  lut: 'palette',
  file: 'file',
  asset: 'shapes',
  composition: DEFAULT_ICON,
  component: 'component',
  skill: 'slash',
  document: 'file-text',
  codebase: 'folder-code',
};
/** By what it became, or before that by the name's extension. */
export function iconOf(j: Job): IconName {
  if (j.kind) return ICON_OF[j.kind];
  if (j.via === 'hub') return 'component';
  if (j.via === 'project') return 'folder-input';
  const ext = j.name.split('.').pop()?.toLowerCase() ?? '';
  if (/^(mp4|mov|webm|m4v|mkv|mxf)$/.test(ext)) return 'film';
  if (/^(png|jpe?g|gif|webp|svg|avif)$/.test(ext)) return 'image';
  if (/^(mp3|wav|m4a|aac|ogg|flac)$/.test(ext)) return 'music';
  if (/^(srt|vtt|ass)$/.test(ext)) return 'type';
  if (ext === 'json') return 'shapes';
  if (/^(pdf|docx|txt)$/.test(ext)) return 'file-text';
  if (ext === 'md') return 'slash';
  return 'upload';
}
/** What the line under the name says. */
export function status(j: Job) {
  const pct = j.bytes ? Math.floor((j.done / j.bytes) * 100) : 0;
  if (j.via === 'live')
    return j.state === 'sending'
      ? tr('imports.live_uploading', { from: j.from ?? '', done: size(j.done), size: size(j.bytes), pct })
      : tr('imports.live_receiving', { done: size(j.done), size: size(j.bytes), pct });
  switch (j.state) {
    case 'failed':
      return j.error ?? '';
    case 'cancelled':
      return tr('imports.cancelled');
    case 'done':
      return tr('imports.done');
    case 'waiting':
      return j.bytes ? tr('imports.waiting_size', { size: size(j.bytes) }) : tr('imports.waiting');
    case 'saving':
      return tr('imports.saving');
    case 'retrying':
      return tr('imports.retrying', { n: j.attempt ?? 1 });
    case 'queued':
      return j.done ? tr('imports.queued_kept', { done: size(j.done) }) : tr('imports.queued');
    case 'downloading':
      return j.bytes ? tr('imports.downloading', { done: size(j.done), size: size(j.bytes), pct }) : j.done ? size(j.done) : tr('imports.starting');
    default:
      return tr('imports.sending', { done: size(j.done), size: size(j.bytes), pct });
  }
}

/** A job's buttons: retry and dismiss once it failed, stop while a download goes. */
export function JobActions(props: { j: Job }) {
  const j = () => props.j;
  return (
    <>
      <If when={j().state === 'failed' && retries.has(j().id)}>
        <IconButton
          icon="rotate-ccw-clock"
          label={tr('imports.retry', { name: j().name })}
          size="sm"
          onPress={() =>
            void retries
              .get(j().id)?.()
              .catch(() => {})
          }
          testID={`import-retry-${j().name}`}
        />
      </If>
      <If when={!settled(j()) && stops.has(j().id)}>
        <IconButton
          icon="x"
          label={tr('imports.stop', { name: j().name })}
          size="sm"
          onPress={() => stops.get(j().id)?.()}
          testID={`import-stop-${j().name}`}
        />
      </If>
      <If when={j().state === 'failed'}>
        <IconButton
          icon="x"
          label={tr('imports.dismiss', { name: j().name })}
          size="sm"
          onPress={() => dismiss(j().id)}
          testID={`import-dismiss-${j().name}`}
        />
      </If>
    </>
  );
}

/** A picture's stand-in in the library while its file comes in: the kind's icon, how far, its name; once failed, why,
 * with a retry. */
export function ImportPlaceholder(props: { j: Job; width?: number; radius: number; onPress?: () => void }) {
  const j = () => props.j;
  const failed = () => j().state === 'failed';
  return (
    <Press
      onPress={props.onPress}
      disabled={!props.onPress}
      accessibilityLabel={j().name}
      class={`gap-(--space-2) rounded-(--radius-lg) bg-surface-container p-(--space-3) ${props.onPress ? 'hover:bg-surface-container-high' : ''} ${j().via === 'live' ? 'border-2 border-dashed border-outline-variant' : ''}`}
      style={props.width ? { width: props.width } : undefined}
      testID={`importing-${j().name}`}
    >
      <View
        class="items-center justify-center gap-(--space-3) bg-surface-container-lowest px-(--space-6)"
        style={{ aspectRatio: 16 / 9, borderRadius: props.radius }}
      >
        <Icon name={failed() ? 'circle-exclamation-point' : iconOf(j())} size={24} tone={failed() ? 'bad-foreground' : 'primary'} />
        <If when={!failed()}>
          <LinearProgress value={() => fraction(j())} testID={`import-progress-${j().name}`} />
        </If>
      </View>
      <View class="flex-row items-center gap-(--space-1)">
        <View class="flex-1 gap-(--space-1)">
          <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-muted-foreground">{j().name}</Text>
          <Text
            class={`tabular-nums truncate text-(length:--type-body-small) leading-(--type-body-small-line) ${failed() ? 'text-destructive' : 'text-muted-foreground'}`}
            testID={`import-status-${j().name}`}
          >
            {status(j())}
          </Text>
        </View>
        <JobActions j={j()} />
      </View>
    </Press>
  );
}

/** A file still coming in, as a row in the list view: its kind, its name over how far it has got (or why it did not). */
export function ImportingRow(props: { j: Job; onPress?: () => void }) {
  const j = () => props.j;
  const failed = () => j().state === 'failed';
  return (
    <Press
      onPress={props.onPress}
      disabled={!props.onPress}
      accessibilityLabel={j().name}
      class={`flex-row items-center gap-(--space-3) rounded-(--radius-lg) bg-surface-container px-(--space-3) py-(--space-2) ${props.onPress ? 'hover:bg-surface-container-high' : ''} ${j().via === 'live' ? 'border-2 border-dashed border-outline-variant' : ''}`}
      testID={`importing-${j().name}`}
    >
      <Icon name={failed() ? 'circle-exclamation-point' : iconOf(j())} size={20} tone={failed() ? 'bad-foreground' : 'primary'} />
      <View class="flex-1 gap-(--space-1)">
        <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-muted-foreground">{j().name}</Text>
        {/* If, not a ternary: a ternary would make its line again at each step */}
        <If
          when={!failed()}
          else={<Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">{status(j())}</Text>}
        >
          <LinearProgress value={() => fraction(j())} />
        </If>
      </View>
      <JobActions j={j()} />
    </Press>
  );
}
