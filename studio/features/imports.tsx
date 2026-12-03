// Importing: the one way anything comes into the project, and how far each thing has got. Files picked with +, dropped
// on the library or the composer, or pasted; files copied from where they are on the desktops; a package downloaded
// from MOGA Hub; a composition copied from another project: every one is a job here, with the same states and the same
// progress line (ui/progress, as an export shows its own). A file is sent in parts (upload_part) so a large one shows
// its bytes going in, then import_file takes it whole. While anything comes in, a card at the bottom right of the
// window lists each job with its bar, and the library shows a placeholder for each file; one that did not come in stays
// on the card, with why and a retry. Callers never call import_file themselves: they call this module.
import { Picker as Files, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Icon, type IconName } from '../ui/icon';
import { Button, IconButton } from '../ui/button';
import { Enter } from '../ui/motion';
import { LinearProgress } from '../ui/progress';
import { op, type Ref } from '../api';
import { base64 } from '../file-url';
import { here, scoped, type Win } from '../scope';
import { launching } from '../store';

/** What a file became in the project (import_file's answer): media of a kind, an asset, a skill. */
export type Imported = { kind: 'video' | 'image' | 'audio' | 'subtitle' | 'lut' | 'asset' | 'composition' | 'component' | 'skill'; name: string; path: string };
/** What an imported file is, as a reference a message can take along (a skill goes as /name instead). */
export const refOfImport = (x: Imported): Ref | null =>
  x.kind === 'component' || x.kind === 'skill'
    ? null
    : x.kind === 'asset' || x.kind === 'composition'
      ? { kind: x.kind, id: x.name, label: x.name }
      : x.kind === 'video'
        ? { kind: 'reference', id: x.path, label: x.name }
        : { kind: 'media', id: x.path, label: x.name };

/** Where a job's thing comes from: a file's bytes, a file copied from where it is, MOGA Hub, another project. */
export type Via = 'file' | 'path' | 'hub' | 'project';
/** One thing coming in. bytes is 0 while its size is not known. */
export type Job = {
  id: string;
  name: string;
  via: Via;
  bytes: number;
  done: number;
  state: 'waiting' | 'sending' | 'downloading' | 'retrying' | 'saving' | 'done' | 'failed' | 'cancelled';
  attempt?: number;
  error?: string;
  /** What it became, once in. */
  kind?: Imported['kind'] | 'component';
};
/** What a job's work is told as it goes. */
export type Progress = { at(done: number, bytes?: number): void; state(s: Job['state'], attempt?: number): void };

/** This window's jobs, oldest first. */
export const jobs = scoped<Job[]>([]);
/** The files still coming in, for the library's placeholders. */
export const pending = () => jobs().filter((j) => !settled(j) && (j.via === 'file' || j.via === 'path'));
const settled = (j: Job) => j.state === 'done' || j.state === 'failed' || j.state === 'cancelled';
/** How to try a job again, and how to stop one, by its id. */
const retries = new Map<string, () => Promise<unknown>>();
const stops = new Map<string, () => void>();
/** Told what came in, once each batch is in: the library lists it first and reads itself again. */
const listeners = new Set<(got: Imported[]) => unknown>();
export const onImported = (f: (got: Imported[]) => unknown) => listeners.add(f);
/** Takes a person to what just came in (the library sets it). */
let showing: (() => void) | null = null;
export const onShowImported = (f: () => void) => (showing = f);

/** The bytes sent in one part: big enough that the parts add little, small enough that the bar moves often. */
const PART = 4 * 1024 * 1024;
/** How long the card stays once everything came in. */
const LINGER = 5000;

let seq = 0;
const newId = () => `im${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const patch = (w: Win, id: string, p: Partial<Job>) => w.run(() => jobs.update((all) => all.map((j) => (j.id === id ? { ...j, ...p } : j))));
const lingering = new Map<string, ReturnType<typeof setTimeout>>();
/** Once nothing is coming in and nothing failed, the card goes a moment later. */
function settle(w: Win) {
  clearTimeout(lingering.get(w.key));
  const all = w.run(jobs);
  if (all.some((j) => !settled(j) || j.state === 'failed')) return;
  lingering.set(
    w.key,
    setTimeout(() => w.run(() => !jobs().some((j) => !settled(j) || j.state === 'failed') && jobs.set([])), LINGER),
  );
}
/** Puts things on the card before any starts, so a person sees at once everything they brought in. */
function queue(w: Win, items: { name: string; via: Via; bytes?: number }[]): string[] {
  clearTimeout(lingering.get(w.key));
  const add = items.map((x) => ({ id: newId(), name: x.name, via: x.via, bytes: x.bytes ?? 0, done: 0, state: 'waiting' as const }));
  // what came in before is done with: the card is about this batch, and the failures still waiting on a retry
  w.run(() => jobs.update((all) => [...all.filter((j) => j.state === 'failed'), ...add]));
  return add.map((j) => j.id);
}
/** Stops a job that can be stopped (a download). */
export const stopJob = (id: string) => stops.get(id)?.();
export function dismiss(id?: string) {
  const gone = jobs().filter((j) => (id ? j.id === id : settled(j)));
  gone.forEach((j) => (retries.delete(j.id), stops.delete(j.id)));
  jobs.set(jobs().filter((j) => !gone.includes(j)));
}

/** Runs one job: its work is told how far it has got through `p`; a failure stays on the card with a retry. */
async function run<T>(w: Win, id: string, work: (p: Progress) => Promise<T>, kindOf: (got: T) => Job['kind'], stop?: () => void): Promise<T> {
  const p: Progress = {
    at: (done, bytes) => patch(w, id, bytes === undefined ? { done } : { done, bytes }),
    state: (state, attempt) => patch(w, id, { state, attempt }),
  };
  // the maps first: the card reads them when the job's state changes
  if (stop) stops.set(id, stop);
  patch(w, id, { error: undefined, done: 0 });
  try {
    const got = await work(p);
    patch(w, id, { state: 'done', kind: kindOf(got) });
    retries.delete(id);
    stops.delete(id);
    return got;
  } catch (e) {
    const was = w.run(jobs).find((j) => j.id === id);
    stops.delete(id);
    retries.set(id, () =>
      run(w, id, work, kindOf, stop).then(async (got) =>
        tellImported(
          w,
          [got as Imported].filter((x) => x && 'path' in x),
        ),
      ),
    );
    patch(w, id, was?.state === 'cancelled' ? {} : { state: 'failed', error: (e as Error).message });
    throw e;
  } finally {
    settle(w);
  }
}
async function tellImported(w: Win, got: Imported[]) {
  if (!got.length) return;
  for (const f of listeners) await w.run(() => f(got));
}

/** A file to send: a browser File reads a part at a time; anything else is read once. */
type Source = { size?: number; slice?: (a: number, b: number) => Blob; arrayBuffer: () => Promise<ArrayBuffer> };
/** Sends a file part by part, then has import_file take it. */
async function sendFile(name: string, file: Source, p: Progress): Promise<Imported> {
  p.state('sending');
  // only a browser File can be read a part at a time; anything else is read whole, once
  const whole = typeof file.slice === 'function' && typeof file.size === 'number' ? null : new Uint8Array(await file.arrayBuffer());
  const size = whole ? whole.length : file.size!;
  p.at(0, size);
  const part = async (a: number, b: number) => (whole ? whole.subarray(a, b) : new Uint8Array(await file.slice!(a, b).arrayBuffer()));
  if (size <= PART) {
    const data = base64(await part(0, size));
    p.at(size);
    p.state('saving');
    return op<Imported>('import_file', { name, data });
  }
  // a part a time: what has gone through moves the bar, and nothing holds the whole file as text
  const upload = newId();
  for (let at = 0; at < size; at += PART) {
    const end = Math.min(size, at + PART);
    await op('upload_part', { upload, offset: at, data: base64(await part(at, end)) });
    p.at(end);
  }
  p.state('saving');
  return op<Imported>('import_file', { name, upload });
}

/** Brings files into the project, each by what it is (the server decides): media, an asset, a package, a skill. All
 * of them go on the card at once, then come in one after another, each showing how far it has got. */
export async function importFiles(files: { name: string; file: Source | null }[]): Promise<Imported[]> {
  const w = here();
  const ids = queue(
    w,
    files.map((f) => ({ name: f.name, via: 'file' as const, bytes: f.file?.size ?? 0 })),
  );
  const got: Imported[] = [];
  for (const [n, f] of files.entries()) {
    if (!f.file) {
      patch(w, ids[n], { state: 'failed', error: tr('imports.too_big') });
      continue;
    }
    const file = f.file;
    await run(
      w,
      ids[n],
      (p) => sendFile(f.name, file, p),
      (x) => x.kind,
    )
      .then((x) => got.push(x))
      .catch(() => {});
  }
  settle(w);
  await tellImported(w, got);
  return got;
}
/** A file by its bytes: one pasted, or one the guide lets go over the library. */
export const importBytes = (name: string, bytes: Uint8Array) =>
  importFiles([{ name, file: { size: bytes.length, slice: undefined, arrayBuffer: async () => bytes.slice().buffer as ArrayBuffer } }]);
/** Files dropped from this computer: the server copies (or, a video, links) each from where it is. */
export async function importPaths(uris: string[]): Promise<Imported[]> {
  const w = here();
  const paths = uris.map((u) => decodeURIComponent(u.replace(/^file:\/\//, '')));
  const ids = queue(
    w,
    paths.map((p) => ({ name: p.split(/[\\/]/).pop() ?? p, via: 'path' as const })),
  );
  const got: Imported[] = [];
  for (const [n, path] of paths.entries())
    await run(
      w,
      ids[n],
      (p) => (p.state('saving'), op<Imported>('import_file', { path })),
      (x) => x.kind,
    )
      .then((x) => got.push(x))
      .catch(() => {});
  settle(w);
  await tellImported(w, got);
  return got;
}
/** Files picked from the computer come into the project; what each became. */
export async function importPicked(): Promise<Imported[]> {
  const w = here();
  const files = await chooseFiles();
  return files.length ? w.run(() => importFiles(files)) : [];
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
        extensions: 'mp4 mov webm m4v mkv png jpg jpeg gif webp svg avif mp3 wav m4a aac ogg flac srt vtt ass json md zip mogapkg'.split(' '),
      },
    ],
  });
}

/** A download as the server tells it (ops/download.ts). */
export type DownloadState = {
  id: string;
  url?: string;
  label: string;
  status: 'downloading' | 'retrying' | 'checking' | 'done' | 'failed' | 'cancelled';
  received: number;
  total: number | null;
  attempt: number;
};
/** Downloads under way here, by what they fetch (hub:<package>, cloud:<project>): their job, and the server's download
 * once it says which. */
const followed = new Map<string, { w: Win; id: string; download?: string }>();
const apply = (key: string, d: DownloadState) => {
  const f = followed.get(key);
  if (!f) return;
  f.download = d.id;
  if (d.status === 'cancelled') patch(f.w, f.id, { state: 'cancelled' });
  else if (d.status !== 'failed')
    patch(f.w, f.id, {
      state: d.status === 'retrying' ? 'retrying' : d.status === 'checking' || d.status === 'done' ? 'saving' : 'downloading',
      attempt: d.attempt,
      done: d.received,
      bytes: d.total ?? 0,
    });
};
/** From the event stream (live.ts): a Hub package's download moves its job's bar. */
export function downloadHeard(d: DownloadState) {
  for (const key of followed.keys()) if (key.startsWith('hub:') && d.label.startsWith(`${key.slice(4)}@`)) apply(key, d);
}
/** The job a download is, while it is one: the card that started it shows the same line. */
export const downloadJob = (key: string) => {
  const f = followed.get(key);
  return f ? jobs().find((j) => j.id === f.id) : undefined;
};
/** Stops a download by what it fetches. */
const stopDownload = (key: string) => {
  const d = followed.get(key)?.download;
  if (d) void op('downloads', { cancel: d }).catch(() => {});
};
/** Runs a download as a job: its bar follows the server's download of key, heard as events (hub) or asked for (a whole
 * project, on the start screen, where no project's events are heard). */
async function downloading<T>(key: string, name: string, bytes: number, work: () => Promise<T>, kind: Job['kind']): Promise<T> {
  const w = here();
  const [id] = queue(w, [{ name, via: 'hub', bytes }]);
  followed.set(key, { w, id });
  // the server lists every download it is making (downloads): asked a few times a second, it moves the bar wherever
  // the event stream does not reach
  const timer = setInterval(() => {
    void op<DownloadState[]>('downloads', {}, w)
      .then((all) => {
        const d = all.find((x) => x.url === key);
        if (d) apply(key, d);
      })
      .catch(() => {});
  }, ASK_EVERY);
  try {
    return await run(
      w,
      id,
      (p) => (p.state('downloading'), work()),
      () => kind,
      () => stopDownload(key),
    );
  } finally {
    clearInterval(timer);
    followed.delete(key);
  }
}
/** How often a download's bar asks how far it has got. */
const ASK_EVERY = 300;
/** Downloads a package from MOGA Hub into the project (hub_import). */
export const importFromHub = (c: { name: string; title: string }) =>
  downloading(`hub:${c.name}`, c.title, 0, () => op('hub_import', { name: c.name }), 'component').then(
    () => true,
    () => false,
  );
export const hubJob = (name: string) => downloadJob(`hub:${name}`);
/** Downloads a whole project from MOGA Hub onto this computer (cloud_open): its files, as one bar. */
export const openFromHub = <T,>(c: { id: string; title: string; size: number }, open: () => Promise<T>) =>
  downloading(`cloud:${c.id}`, c.title, c.size, open, undefined);
export const cloudJob = (id: string) => downloadJob(`cloud:${id}`);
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

/** 340 KB, 1.2 MB, 2.4 GB. */
export function size(n: number) {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = n / 1024;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024;
    u++;
  }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${units[u]}`;
}
/** How far it has got, 0 to 1; null while there is nothing to count (saving, a size not known). */
export const fraction = (j: Job): number | null =>
  j.state === 'done'
    ? 1
    : j.state === 'waiting'
      ? 0
      : (j.state === 'sending' || j.state === 'downloading' || j.state === 'retrying') && j.bytes
        ? Math.min(1, j.done / j.bytes)
        : null;
const ICON_OF: Record<NonNullable<Job['kind']>, IconName> = {
  video: 'film',
  image: 'image',
  audio: 'mic',
  subtitle: 'type',
  lut: 'palette',
  asset: 'shapes',
  composition: 'clapperboard',
  component: 'component',
  skill: 'slash',
};
/** By what it became, or before that by the name's extension. */
export function iconOf(j: Job): IconName {
  if (j.kind) return ICON_OF[j.kind];
  if (j.via === 'hub') return 'component';
  if (j.via === 'project') return 'folder-input';
  const ext = j.name.split('.').pop()?.toLowerCase() ?? '';
  if (/^(mp4|mov|webm|m4v|mkv)$/.test(ext)) return 'film';
  if (/^(png|jpe?g|gif|webp|svg|avif)$/.test(ext)) return 'image';
  if (/^(mp3|wav|m4a|aac|ogg|flac)$/.test(ext)) return 'mic';
  if (/^(srt|vtt|ass)$/.test(ext)) return 'type';
  if (ext === 'json') return 'shapes';
  if (ext === 'md') return 'slash';
  return 'upload';
}
/** What the line under the name says. */
export function status(j: Job) {
  const pct = j.bytes ? Math.floor((j.done / j.bytes) * 100) : 0;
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
    case 'downloading':
      return j.bytes ? tr('imports.downloading', { done: size(j.done), size: size(j.bytes), pct }) : j.done ? size(j.done) : tr('imports.starting');
    default:
      return tr('imports.sending', { done: size(j.done), size: size(j.bytes), pct });
  }
}

/** The card's width: wide enough for a long file name and its sizes on one line each. */
const CARD_WIDTH = 360;

/** One job on the card: what it is, how far it has got, and (failed) why with a retry, or (under way) stop. */
export function JobLine(props: { j: Job }) {
  const j = () => props.j;
  const failed = () => j().state === 'failed';
  return (
    <View class="gap-(--space-1) rounded-(--radius-lg) px-(--space-3) py-(--space-2)" testID={`import-job-${j().name}`}>
      <View class="flex-row items-center gap-(--space-3)">
        <Icon
          name={failed() ? 'circle-exclamation-point' : j().state === 'done' ? 'check' : iconOf(j())}
          size={20}
          tone={failed() ? 'bad-foreground' : j().state === 'done' ? 'good-foreground' : 'primary'}
        />
        <View class="flex-1 gap-(--space-1)">
          <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{j().name}</Text>
          <Text
            class={`tabular-nums truncate text-(length:--type-body-small) leading-(--type-body-small-line) ${failed() ? 'text-destructive' : 'text-muted-foreground'}`}
            testID={`import-status-${j().name}`}
          >
            {status(j())}
          </Text>
        </View>
        <If when={failed() && retries.has(j().id)}>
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
        <If when={settled(j()) && j().state !== 'done'}>
          <IconButton
            icon="x"
            label={tr('imports.dismiss', { name: j().name })}
            size="sm"
            onPress={() => dismiss(j().id)}
            testID={`import-dismiss-${j().name}`}
          />
        </If>
      </View>
      <If when={!settled(j())}>
        <LinearProgress value={() => fraction(j())} testID={`import-progress-${j().name}`} />
      </If>
    </View>
  );
}

/** The card at the bottom right while things come in: a line on the whole batch, then each one. It stays while
 * anything is on its way or failed, and goes a moment after the last one came in. */
export function ImportsCard() {
  const all = () => jobs();
  const left = () => all().filter((j) => !settled(j)).length;
  const failed = () => all().filter((j) => j.state === 'failed').length;
  const total = () => all().reduce((n, j) => n + j.bytes, 0);
  const done = () => all().reduce((n, j) => n + (j.state === 'done' ? j.bytes : j.done), 0);
  const title = () =>
    left()
      ? tr(all().every((j) => j.via === 'hub') ? 'imports.title_downloading' : 'imports.title_active', { n: left(), of: all().length })
      : failed()
        ? tr('imports.title_failed', { n: failed(), of: all().length })
        : tr('imports.title_done', { n: all().length });
  return (
    // the start screen's cards show their own downloads: the card waits for the project
    <If when={all().length && !launching()}>
      <View class="absolute right-(--space-6) bottom-(--space-6)" style={{ width: CARD_WIDTH, pointerEvents: 'box-none' }}>
        <Enter from="grow" class="gap-(--space-1) rounded-(--radius-xl) bg-surface-container-high p-(--space-2) shadow-lg" testID="imports">
          <View class="flex-row items-center gap-(--space-3) py-(--space-1) pr-(--space-1) pl-(--space-3)">
            <Icon
              name={left() ? 'upload' : failed() ? 'circle-exclamation-point' : 'check'}
              size={20}
              tone={left() ? 'primary' : failed() ? 'bad-foreground' : 'good-foreground'}
            />
            <View class="flex-1 gap-(--space-1)">
              <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground" testID="imports-title">
                {title()}
              </Text>
              <If when={left() && total()}>
                <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                  {tr('imports.total', { done: size(done()), size: size(total()) })}
                </Text>
              </If>
            </View>
            <If when={!left() && !failed() && showing}>
              <Button label={tr('imports.see')} variant="text" size="sm" onPress={() => (showing?.(), dismiss())} testID="imports-see" />
            </If>
            <If when={!left()}>
              <IconButton icon="x" label={tr('imports.close')} size="sm" onPress={() => dismiss()} testID="imports-close" />
            </If>
          </View>
          {all().map((j) => (
            <JobLine j={j} />
          ))}
        </Enter>
      </View>
    </If>
  );
}

/** A picture's stand-in in the library while its file comes in: the kind's icon, how far, its name. */
export function ImportPlaceholder(props: { j: Job; width?: number; radius: number }) {
  const j = () => props.j;
  return (
    <View
      class="gap-(--space-2) rounded-(--radius-lg) bg-surface-container p-(--space-3)"
      style={props.width ? { width: props.width } : undefined}
      testID={`importing-${j().name}`}
    >
      <View
        class="items-center justify-center gap-(--space-3) bg-surface-container-lowest px-(--space-6)"
        style={{ aspectRatio: 16 / 9, borderRadius: props.radius }}
      >
        <Icon name={iconOf(j())} size={24} tone="primary" />
        <LinearProgress value={() => fraction(j())} />
      </View>
      <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-muted-foreground">{j().name}</Text>
      <Text class="tabular-nums truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{status(j())}</Text>
    </View>
  );
}
