// Export: compositions to video files. Export in the preview's header opens a dialog for the open composition (or every
// composition open in a tab), and the library's right-click menu opens it for the compositions picked there. The dialog
// has the settings (what part, which languages, quality, size, file name); pressing Export there pins
// each composition as it is at that moment (`pin`) and adds one entry per video to the export queue. The queue renders one entry at a time with
// MOGA's own `render` operation as a background job (what the CLI and MCP run too) and shows them in the Exports
// panel: waiting, exporting with progress, done, failed or stopped. Because every entry renders its pin, the
// composition stays editable the whole time. When the queue is done, the desktop shows the file in the system's file
// manager; the web version downloads each video as it is done.
import { Image, Scroll, Text, View } from 'nsh';
import { Button as Press, Dialog } from 'nsh/base';
import { Button, IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { TextField } from '../ui/field';
import { Picker, SplitButton } from '../ui/select';
import { Segmented } from '../ui/tabs';
import { dialogBox } from '../ui/dialog';
import { Empty } from '../ui/surface';
import { Icon } from '../ui/icon';
import { fileUrl, op, outUrl, WEB, type Timeline } from '../api';
import { composition, info, mode, playhead, selection, tabs, tell, timeline } from '../store';
import { open as openPanel } from '../panels';
import { t as tr } from 'nsh/i18n';
import { here, perScope, scoped, scopedComputed } from '../scope';
import { GuideLayer } from './guide';
import { spot } from '../ui/spot';
import { askPermission, notify } from '../notify';

export const EXPORTS = 'exports';

type Theme = 'light' | 'dark';
type Status = 'waiting' | 'running' | 'done' | 'failed' | 'cancelled';
export type Entry = {
  key: number;
  composition: string;
  /** The composition's title, as the library shows it. */
  title: string;
  /** The composition as it was when Export was pressed: what this entry renders. */
  pin: string;
  theme: Theme;
  lang?: string;
  file: string;
  /** What part: the whole composition, a scene, a stretch; with its length. */
  part: string;
  seconds: number;
  frames: number;
  quality: 'final' | 'draft';
  /** The encoding in a line (codec, CRF or bitrate, speed, keyframes, sound). */
  encoding: string;
  width: number;
  height: number;
  fps: number;
  /** When it was asked for (HH:MM), and once done how long the render took and the frames it drew. */
  at: string;
  took?: number;
  input: Record<string, unknown>;
  status: Status;
  done: number;
  total: number;
  job?: string;
  out?: string;
  error?: string;
};
type Result = { out: string; frames?: number; seconds?: number };
type Job = { id: string; status: Status; done: number; total: number; result?: Result[] | Result; error?: string };

export const queue = scoped<Entry[]>([]);
let seq = 0; // entry keys: unique across windows
const patch = (key: number, p: Partial<Entry>) => queue.update((q) => q.map((e) => (e.key === key ? { ...e, ...p } : e)));
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const pct = (e: Pick<Entry, 'done' | 'total'>) => (e.total ? Math.floor((e.done / e.total) * 100) : 0);

/** Rows the panel's guide shows for a while (one exporting, one done), so the list has something in it: never rendered,
 * never in the project, gone when the guide ends. Their keys are below zero, apart from real ones. */
export function showDemoExports(rows: Pick<Entry, 'title' | 'part' | 'status' | 'done' | 'total' | 'encoding' | 'took'>[]) {
  const base = {
    composition: '',
    pin: '',
    theme: 'light' as const,
    file: '',
    seconds: 8,
    frames: 240,
    quality: 'final' as const,
    width: 1920,
    height: 1080,
    fps: 30,
    at: new Date().toTimeString().slice(0, 5),
    input: {},
  };
  queue.update((q) => [...rows.map((r, i) => ({ ...base, ...r, key: -1 - i })), ...q.filter((e) => e.key >= 0)]);
}
export const hideDemoExports = () => queue.update((q) => q.filter((e) => e.key >= 0));

export const running = scopedComputed(() => queue().find((e) => e.status === 'running') ?? null);
export const waiting = scopedComputed(() => queue().filter((e) => e.status === 'waiting').length);

// ---------------------------------------------------------------- the dialog

export const exportDialog = scoped(false);
/** The compositions the dialog exports: the open one, every one open in a tab, or the ones picked in the library. */
const targets = scoped<string[]>([]);
/** Opened from the preview: this tab, or every composition tab. Opened from the library: what was picked. */
const scope = scoped<'this' | 'tabs' | 'picked'>('this');
/** Each target's size, frame rate and length, read as the dialog opens. */
const dims = scoped<Record<string, Pick<Timeline, 'width' | 'height' | 'fps' | 'duration'>>>({});
const file = scoped('');
const range = scoped<'whole' | 'scene' | 'selection'>('whole');
/** Light or dark: the preview's, as the dialog opens. A video has one look; the tokens' light and dark values are not an export choice. */
const theme = scoped<Theme>('light');
/** The languages to export, '' for the source language; at least one. */
const langs = scoped<string[]>(['']);
const quality = scoped<'final' | 'draft'>('final');

// ---- encoding: what final and draft are (ops/render.ts ENCODE_DEFAULTS), and the advanced settings that start from them
type Codec = 'h264' | 'h265';
type Enc = { codec: Codec; rate: 'crf' | 'bitrate'; crf: number; mbps: number; preset: string; keyframe: number; audio: number };
const DEFAULTS: Record<'final' | 'draft', Enc> = {
  final: { codec: 'h264', rate: 'crf', crf: 18, mbps: 8, preset: 'veryfast', keyframe: 2, audio: 192 },
  draft: { codec: 'h264', rate: 'crf', crf: 26, mbps: 3, preset: 'ultrafast', keyframe: 2, audio: 128 },
};
const PRESETS = ['ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium', 'slow', 'slower', 'veryslow'];
const enc = scoped<Enc>({ ...DEFAULTS.final });
const advanced = scoped(false);
/** Text fields of the advanced settings, as typed (a number is read from them when it is one). */
const typed = scoped({ crf: '18', mbps: '8', keyframe: '2' });
const setEnc = (p: Partial<Enc>) => enc.update((e) => ({ ...e, ...p }));
const pickQuality = (q: 'final' | 'draft') => {
  quality.set(q);
  enc.set({ ...DEFAULTS[q] });
  typed.set({ crf: String(DEFAULTS[q].crf), mbps: String(DEFAULTS[q].mbps), keyframe: String(DEFAULTS[q].keyframe) });
};
const numberIn = (t: string, lo: number, hi: number) => {
  const n = Number(t.trim());
  return t.trim() && Number.isFinite(n) && n >= lo && n <= hi ? n : null;
};
const typedOk = () =>
  (enc().rate === 'crf' ? numberIn(typed().crf, 0, 51) !== null : numberIn(typed().mbps, 0.1, 200) !== null) && numberIn(typed().keyframe, 0.1, 60) !== null;
/** The encoding as render's `encode` takes it. */
const encodeInput = () => {
  const e = enc();
  return {
    codec: e.codec,
    ...(e.rate === 'crf' ? { crf: e.crf } : { bitrate: Math.round(e.mbps * 1000) }),
    preset: e.preset,
    keyframe: e.keyframe,
    audio: e.audio,
  };
};
const codecName = (c: Codec) => (c === 'h265' ? 'H.265' : 'H.264');
/** The encoding in a line: H.264 · CRF 18 · veryfast · 关键帧 2 秒 · 声音 192 kbps. */
const encLine = (e: Enc) =>
  [
    codecName(e.codec),
    e.rate === 'crf' ? `CRF ${e.crf}` : `${e.mbps} Mbps`,
    ...(WEB ? [] : [e.preset]),
    tr('export.keyframe_every', { secs: e.keyframe }),
    tr('export.audio_kbps', { kbps: e.audio }),
  ].join(' · ');
const size = scoped<'full' | 'half'>('full');
const problem = scoped('');

const sourceLang = () => info()?.langs?.[0];
/** The scene under the playhead. */
const sceneNow = () => timeline()?.scenes.find((s) => playhead() >= s.start && playhead() < s.end) ?? timeline()?.scenes.at(-1);
const stretch = () => {
  const s = selection();
  return s && s.from !== undefined && s.to !== undefined && s.to > s.from ? { from: s.from, to: s.to } : null;
};

const openComps = () => [
  ...new Set(
    tabs()
      .filter((t) => t.kind === 'composition')
      .map((t) => t.name),
  ),
];
const titleOf = (name: string) => info()?.compositions.find((c) => c.name === name)?.title ?? name;
/** Only the open composition alone has a scene under the playhead and a stretch picked on the ruler. */
const single = () => targets().length === 1 && targets()[0] === composition();

function setTargets(names: string[]) {
  targets.set(names);
  for (const n of names)
    if (!dims()[n])
      void op<Timeline>('timeline', { composition: n }).then(
        (
          (update) => (t: Timeline) =>
            update((d) => ({ ...d, [n]: { width: t.width, height: t.height, fps: t.fps, duration: t.duration } }))
        )(dims.update),
        () => {},
      );
}

/** The dialog's settings, from the start: for the open composition, or for the compositions named. False when there
 * is nothing to export. */
function prepare(names?: string[]) {
  const list = names?.length ? names : composition() ? [composition()] : [];
  if (!list.length) return false;
  scope.set(names?.length ? 'picked' : 'this');
  setTargets(list);
  file.set(list[0]);
  range.set(single() && stretch() ? 'selection' : 'whole');
  theme.set(mode());
  advanced.set(false);
  langs.set(['']);
  problem.set('');
  return true;
}

/** Opens the dialog: for the open composition, or for the compositions named (picked in the library). */
export function openExport(names?: string[]) {
  if (prepare(names)) exportDialog.set(true);
}

/** Straight into the queue with the dialog's defaults (the whole composition, final quality, the source language,
 * the preview's look): the Exports panel's 渲染视频. Every open composition when `all`. */
export function renderNow(all = false) {
  if (!prepare(all ? openComps() : undefined)) return;
  if (all) scope.set('tabs');
  range.set('whole');
  pickQuality('final');
  size.set('full');
  void addToQueue();
}

const FILE = /^[^\\/:*?"<>|]{1,80}$/;
const dimOf = (name: string) => (name === composition() && timeline() ? timeline()! : dims()[name]);
const even = (n: number) => Math.round(n / 2) * 2;
/** How long one composition's video is, by the range picked. */
const secondsOf = (name: string) => {
  const d = dimOf(name);
  if (!d) return 0;
  if (single() && range() === 'scene' && sceneNow()) return sceneNow()!.end - sceneNow()!.start;
  if (single() && range() === 'selection' && stretch()) return stretch()!.to - stretch()!.from;
  return d.duration;
};
const seconds = scopedComputed(() => targets().reduce((a, n) => a + secondsOf(n), 0));
/** The pixels at a scale, when every target is the same size; null when they differ. */
const sizeOf = (k: number) => {
  const all = [
    ...new Set(
      targets()
        .map((n) => dimOf(n))
        .filter(Boolean)
        .map((d) => `${even(d!.width * k)}×${even(d!.height * k)}`),
    ),
  ];
  return all.length === 1 ? all[0] : null;
};
const pixels = () => sizeOf(size() === 'half' ? 0.5 : 1) ?? (size() === 'half' ? tr('export.size_half') : tr('export.size_full'));
const fpsLabel = () => [...new Set(targets().map((n) => dimOf(n)?.fps ?? 30))].join('/');
const count = () => targets().length * langs().length;
const clock = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

async function addToQueue() {
  const w = here();
  const names = targets();
  const many = names.length > 1;
  if (!names.length || (!many && !FILE.test(file().trim()))) return;
  void askPermission();
  const scene = single() && range() === 'scene' ? sceneNow() : undefined;
  const where = scene?.id ? { element: scene.id } : single() && range() === 'selection' && stretch() ? { from: stretch()!.from, to: stretch()!.to } : {};
  const part = scene ? tr('export.range_scene_of', { id: scene.id }) : 'from' in where ? tr('export.range_selection') : tr('export.range_whole');
  const ls = langs().map((l) => l || undefined);
  const k = size() === 'half' ? 0.5 : 1;
  try {
    const added: Entry[] = [];
    for (const name of names) {
      const d = w.run(() => dimOf(name)) ?? (await op<Timeline>('timeline', { composition: name }, w));
      const secs = secondsOf(name) || d.duration;
      // one file per composition: the name typed for one, the composition's own name for several
      const stem = many ? name : file().trim();
      const split = ls.length > 1;
      for (const l of ls) {
        // one pin per video, taken now (a render releases its pin when it ends): what is edited from here on does not
        // reach these videos
        const pin = (await op<{ pin: string }>('pin', { composition: name, ...(l ? { lang: l } : {}) }, w)).pin;
        const out = `out/${stem}${split && l ? '-' + l : ''}.mp4`;
        added.push({
          key: ++seq,
          composition: name,
          title: w.run(() => titleOf(name)),
          pin,
          theme: theme(),
          lang: l,
          file: out.slice(4),
          part,
          seconds: secs,
          frames: Math.round(secs * d.fps),
          quality: quality(),
          encoding: encLine(enc()),
          width: even(d.width * k),
          height: even(d.height * k),
          fps: d.fps,
          at: clock(),
          input: { composition: pin, theme: theme(), ...where, quality: quality(), encode: encodeInput(), scale: k, out, background: true },
          status: 'waiting',
          done: 0,
          total: 0,
        });
      }
    }
    w.run(() => {
      queue.update((q) => [...q, ...added]);
      exportDialog.set(false);
      openPanel(EXPORTS);
      void drain();
    });
  } catch (e) {
    w.run(() => problem.set((e as Error).message));
  }
}

// ---------------------------------------------------------------- the queue

const draining = perScope(() => ({ on: false }));
/** Renders the waiting entries one after another (each window its own project's). */
async function drain() {
  const w = here();
  if (draining().on) return;
  draining().on = true;
  const next = () =>
    queue
      .of(w)()
      .find((x) => x.status === 'waiting');
  let last: Entry | null = null;
  const finished: Entry[] = [];
  try {
    for (let e = next(); e; e = next()) {
      last = await w.run(() => runEntry(e!));
      if (last.status === 'done') finished.push(last);
    }
  } finally {
    w.run(() => (draining().on = false));
  }
  // one notification for the queue, not one per video (a failure has said so on its own)
  if (finished.length)
    void notify('exportDone', {
      id: 'export',
      title: tr('notify.export_done'),
      body: finished.length === 1 ? (finished[0].out ?? finished[0].file).split(/[\\/]/).pop()! : tr('notify.export_done_many', { n: finished.length }),
    });
  // the desktop shows the last file once the queue is done, not a window per video
  if (last?.status === 'done' && last.out && !WEB) await op('reveal', { path: last.out }, w).catch(() => {});
}

async function runEntry(e: Entry): Promise<Entry> {
  const w = here();
  const p = (x: Partial<Entry>) => w.run(() => patch(e.key, x));
  try {
    p({ status: 'running' });
    const started = await op<Job>('render', e.input, w);
    p({ job: started.id });
    let j = started;
    while (j.status === 'running') {
      await sleep(400);
      j = await op<Job>('jobs', { job: started.id }, w);
      p({ done: j.done, total: j.total });
    }
    if (j.status !== 'done') {
      p({ status: j.status, error: j.error });
      if (j.status === 'failed') failed(e, j.error);
    } else {
      const r = Array.isArray(j.result) ? j.result[0] : j.result;
      const out = r?.out;
      p({ status: 'done', done: j.total, out, took: r?.seconds, ...(r?.frames ? { frames: r.frames } : {}) });
      if (out) await w.run(() => delivered(e, out));
    }
  } catch (err) {
    p({ status: 'failed', error: (err as Error).message });
    failed(e, (err as Error).message);
  }
  return (
    queue
      .of(w)()
      .find((x) => x.key === e.key) ?? e
  );
}

const failed = (e: Entry, error?: string) =>
  void notify('exportFailed', { id: `export:${e.key}`, title: tr('notify.export_failed'), body: error ? `${e.title}: ${error}` : e.title });

async function delivered(e: Entry, out: string) {
  const w = here();
  const name = out.split(/[\\/]/).pop()!;
  if (WEB) {
    await download(out, name).catch((err: Error) => w.run(() => patch(e.key, { error: err.message })));
    return w.run(() => tell(tr('export.downloaded', { file: name })));
  }
  tell(tr('export.done', { file: name }), { label: tr('export.show'), run: () => void reveal(out) });
}

async function stop(e: Entry) {
  if (e.status === 'waiting') {
    void op('pin', { composition: e.pin, release: true }).catch(() => {});
    return patch(e.key, { status: 'cancelled' });
  }
  if (e.status === 'running' && e.job) await op('cancel', { job: e.job }).catch(() => {});
}
function retry(e: Entry) {
  // the pin went with the render that used it: a retry renders the composition as it is now
  patch(e.key, {
    status: 'waiting',
    done: 0,
    total: 0,
    error: undefined,
    input: { ...e.input, composition: e.composition, ...(e.lang ? { lang: e.lang } : {}) },
  });
  void drain();
}
const clearFinished = () => {
  queue.update((q) => q.filter((e) => e.status === 'waiting' || e.status === 'running'));
  files.update((q) => q.filter((e) => e.status === 'running'));
};

/** Finder, Explorer or the file manager, with the file selected where the system can: MOGA's own `reveal` runs it
 * (the Studio's sandbox runs no programs), and says where the file is if that fails. */
export const reveal = (out: string) => {
  const w = here();
  return op('reveal', { path: out }, w).catch(() => w.run(() => tell(tr('export.saved_at', { path: out }))));
};

/** A video MOGA in the page wrote, saved as a download: the Studio runs in a frame of trymoga.app, so the page's own
 * document holds the link, to the file's bytes (a plain link to /files/ is a navigation the service worker does not see). */
export async function download(out: string, name: string) {
  const dir = info()?.dir ?? '';
  // the out/ folder is served at /files/
  const rel = (out.startsWith(dir) ? out.slice(dir.length) : name).replace(/^[\\/]*out[\\/]/, '').replace(/^[\\/]+/, '');
  type Link = { href: string; download: string; click(): void; remove(): void };
  type Win = {
    document: { createElement(t: string): Link; body: { appendChild(n: unknown): void } };
    URL: { createObjectURL(b: Blob): string; revokeObjectURL(u: string): void };
  };
  const g = globalThis as unknown as { top?: Win | null } & Win;
  const win = g.top ?? g;
  const res = await fetch(fileUrl(`files/${rel}`));
  if (!res.ok) throw new Error(`${res.status}`);
  const url = win.URL.createObjectURL(await res.blob());
  const a = win.document.createElement('a');
  a.href = url;
  a.download = name;
  win.document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => win.URL.revokeObjectURL(url), 60_000);
}

// ---------------------------------------------------------------- files

/** What goes out as a file rather than a video: a composition or an asset as a .moga folder another project imports
 * (`export_item`), a project component as a .mogapkg (`pack_component`), or the whole project as one .moga file
 * (`pack_project`). Each is written at once, so the list shows it done (or failed) beside the videos. */
type FileKind = 'composition' | 'asset' | 'component' | 'project';
export type FileEntry = {
  key: number;
  kind: FileKind;
  /** What `exportFile` was given: the composition, the asset or the component tag ('' for the project). */
  name: string;
  /** What was exported: the composition's title, the asset's or the component's name, the project's. */
  title: string;
  /** The file's name, as the row shows it. */
  file: string;
  status: 'running' | 'done' | 'failed';
  out?: string;
  bytes?: number;
  at: string;
  error?: string;
};
export const files = scoped<FileEntry[]>([]);
const patchFile = (key: number, p: Partial<FileEntry>) => files.update((q) => q.map((e) => (e.key === key ? { ...e, ...p } : e)));
/** A .moga folder can't be downloaded from a page: on the web only single files go out (a package, the project). */
export const fileKinds = (): FileKind[] => (WEB ? ['component', 'project'] : ['composition', 'asset', 'component', 'project']);
const KIND: Record<FileKind, () => string> = {
  composition: () => tr('export.kind_composition'),
  asset: () => tr('export.kind_asset'),
  component: () => tr('export.kind_component'),
  project: () => tr('export.kind_project'),
};
const nameOf = (out: string) => out.split(/[\\/]/).pop()!;
/** The next version to pack a component at: the one packed before when nothing changed since, the next patch when
 * something did, 1.0.0 the first time. */
const nextVersion = (pkg?: { version: string; modified: boolean }) => {
  if (!pkg) return '1.0.0';
  if (!pkg.modified) return pkg.version;
  const [a, b, c] = pkg.version.split('.').map(Number);
  return [a, b, (c || 0) + 1].join('.');
};

/** Writes one file: what `kind` names (a composition, an asset or a component tag; nothing for the project). */
export async function exportFile(kind: FileKind, name = '') {
  const w = here();
  const key = ++seq;
  const title = kind === 'composition' ? titleOf(name) : kind === 'project' ? (info()?.name ?? '') : name;
  files.update((q) => [
    ...q,
    { key, kind, name, title, file: kind === 'component' ? `${name}.mogapkg` : `${name || title}.moga`, status: 'running', at: clock() },
  ]);
  openPanel(EXPORTS);
  try {
    let out: string;
    let bytes: number | undefined;
    if (kind === 'composition' || kind === 'asset') out = (await op<{ bundle: string }>('export_item', { kind, name }, w)).bundle;
    else if (kind === 'component') {
      const c = await op<{ package?: { version: string; modified: boolean } }>('list_components', { tag: name }, w);
      ({ file: out, bytes } = await op<{ file: string; bytes: number }>('pack_component', { tag: name, version: nextVersion(c.package) }, w));
    } else ({ file: out, bytes } = await op<{ file: string; bytes: number }>('pack_project', {}, w));
    w.run(() => patchFile(key, { status: 'done', out, bytes, file: nameOf(out) }));
    if (WEB) await w.run(() => download(out, nameOf(out)));
    else w.run(() => tell(tr('export.done', { file: nameOf(out) }), { label: tr('export.show'), run: () => void reveal(out) }));
  } catch (e) {
    w.run(() => patchFile(key, { status: 'failed', error: (e as Error).message }));
  }
}

/** What is open and picked, for the panel's shortcuts: the composition on screen, and the element picked on the
 * timeline or the preview when it is made from an asset or draws one of the project's own components. */
const picked = scopedComputed(() => {
  const s = selection();
  const tl = timeline();
  if ((s?.picks?.length ?? 0) > 1) return null;
  const one = s?.picks?.length === 1 ? s.picks[0] : s?.layer ? { scene: s.scene, layer: s.layer } : null;
  if (!one || !tl) return null;
  const t = tl.tracks.find((x) => x.parts.some((p) => p.layer === one.layer && (!one.scene || p.scene === one.scene)));
  if (!t || (!t.asset && !t.component)) return null;
  return { name: one.layer, asset: t.asset, component: t.component };
});

/** The 导出 menu: every other way out, each disabled while it has nothing to take. */
const moreItems = () => {
  const p = picked();
  const n = openComps().length;
  const kinds = fileKinds();
  return [
    { value: 'tabs', title: tr('export.render_tabs', { n }), icon: 'film' as const, disabled: n < 2 },
    { value: 'dialog', title: tr('export.render_settings'), icon: 'sliders-horizontal' as const, disabled: !composition() },
    ...(kinds.includes('composition')
      ? [{ value: 'composition', title: tr('export.file_composition'), icon: 'clapperboard' as const, disabled: !composition() }]
      : []),
    ...(kinds.includes('asset') ? [{ value: 'asset', title: tr('export.file_asset'), icon: 'shapes' as const, disabled: !p?.asset }] : []),
    { value: 'component', title: tr('export.file_component'), icon: 'file-code' as const, disabled: !p?.component },
    { value: 'project', title: tr('export.file_project'), icon: 'box' as const },
  ];
};
function exportVia(v: string) {
  if (v === 'tabs') return renderNow(true);
  if (v === 'dialog') return openExport();
  if (v === 'composition') return void exportFile('composition', composition());
  if (v === 'asset' && picked()?.asset) return void exportFile('asset', picked()!.asset!);
  if (v === 'component' && picked()?.component) return void exportFile('component', picked()!.component!);
  if (v === 'project') return void exportFile('project');
}

// ---------------------------------------------------------------- views

/** The preview header's export controls: Export opens the dialog; while the queue runs, its progress as a chip that
 * opens the Exports panel. */
export function ExportButton() {
  return (
    <>
      <If when={running()}>
        <Chip
          label={waiting() ? tr('export.running_more', { pct: pct(running()!), n: waiting() }) : tr('export.running', { pct: pct(running()!) })}
          icon="download"
          tone="primary"
          onPress={() => openPanel(EXPORTS)}
          testID="export-progress"
        />
      </If>
      <Button label={tr('export.button')} icon="download" variant="tonal" size="sm" onPress={() => openExport()} testID="export-video" />
    </>
  );
}

/** The advanced encoding settings, under the quality row: each starts from final's or draft's value. */
function Advanced(props: { label: string; note: string }) {
  const field = (k: 'crf' | 'mbps' | 'keyframe', lo: number, hi: number, key: 'crf' | 'mbps' | 'keyframe') => (t: string) => {
    typed.update((x) => ({ ...x, [k]: t }));
    const n = numberIn(t, lo, hi);
    if (n !== null) setEnc({ [key]: n });
  };
  return (
    <View class="gap-(--space-4) rounded-(--radius) bg-surface-container p-(--space-4)" testID="export-advanced-body">
      <View class="flex-row flex-wrap gap-(--space-6)">
        <View class="gap-(--space-2)">
          <Text class={props.label}>{tr('export.codec')}</Text>
          <Segmented
            value={enc().codec}
            onChange={(c) => setEnc({ codec: c })}
            items={[
              { value: 'h264' as const, label: 'H.264' },
              { value: 'h265' as const, label: 'H.265' },
            ]}
            testID="export-codec"
          />
        </View>
        <View class="gap-(--space-2)">
          <Text class={props.label}>{tr('export.rate')}</Text>
          <Segmented
            value={enc().rate}
            onChange={(r) => setEnc({ rate: r })}
            items={[
              { value: 'crf' as const, label: tr('export.rate_crf') },
              { value: 'bitrate' as const, label: tr('export.rate_bitrate') },
            ]}
            testID="export-rate"
          />
        </View>
      </View>
      <Text class={props.note}>{enc().codec === 'h265' ? tr('export.codec_h265_note') : tr('export.codec_h264_note')}</Text>
      <View class="flex-row gap-(--space-4)">
        <View class="flex-1 gap-(--space-2)">
          <Text class={props.label}>{enc().rate === 'crf' ? tr('export.crf') : tr('export.mbps')}</Text>
          {enc().rate === 'crf' ? (
            <TextField value={typed().crf} onChange={field('crf', 0, 51, 'crf')} label={tr('export.crf')} placeholder="18" testID="export-crf" />
          ) : (
            <TextField value={typed().mbps} onChange={field('mbps', 0.1, 200, 'mbps')} label={tr('export.mbps')} placeholder="8" testID="export-mbps" />
          )}
        </View>
        <View class="flex-1 gap-(--space-2)">
          <Text class={props.label}>{tr('export.keyframe')}</Text>
          <TextField
            value={typed().keyframe}
            onChange={field('keyframe', 0.1, 60, 'keyframe')}
            label={tr('export.keyframe')}
            placeholder="2"
            testID="export-keyframe"
          />
        </View>
      </View>
      <Text class={props.note}>{enc().rate === 'crf' ? tr('export.crf_note') : tr('export.mbps_note')}</Text>
      <If when={!WEB}>
        <View class="gap-(--space-2)">
          <Text class={props.label}>{tr('export.preset')}</Text>
          <Picker
            label={tr('export.preset')}
            value={enc().preset}
            items={PRESETS.map((p) => ({ value: p, title: p === DEFAULTS.final.preset ? `${p} · ${tr('export.preset_default')}` : p }))}
            onChange={(p) => setEnc({ preset: p })}
            outlined
            testID="export-preset"
          />
          <Text class={props.note}>{tr('export.preset_note')}</Text>
        </View>
      </If>
      <View class="gap-(--space-2)">
        <Text class={props.label}>{tr('export.audio')}</Text>
        <Segmented
          value={String(enc().audio)}
          onChange={(a) => setEnc({ audio: Number(a) })}
          items={['96', '128', '192', '320'].map((a) => ({ value: a, label: `${a} kbps` }))}
          testID="export-audio"
        />
      </View>
      <If when={WEB}>
        <Text class={props.note}>{tr('export.web_rate_note')}</Text>
      </If>
    </View>
  );
}

export function ExportDialog() {
  const label = 'text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground';
  const note = 'text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground';
  const others = () => (info()?.langs ?? []).slice(1);
  // several at once, one video each; the last one picked stays
  const toggleLang = (l: string) => langs.update((a) => (a.includes(l) ? (a.length > 1 ? a.filter((x) => x !== l) : a) : [...a, l]));
  const many = () => targets().length > 1;
  const valid = () => (many() || FILE.test(file().trim())) && typedOk();
  const pickScope = (v: 'this' | 'tabs') => {
    scope.set(v);
    setTargets(v === 'tabs' ? openComps() : [composition()]);
    if (v === 'tabs') range.set('whole');
  };
  return (
    <Dialog
      open={exportDialog()}
      onOpenChange={({ open }) => !open && exportDialog.set(false)}
      accessibilityLabel={tr('export.title')}
      style={dialogBox(520)}
      class="m-auto gap-(--space-5) rounded-(--radius-xl) bg-surface-container-high p-(--space-6) shadow-lg"
      backdropClass="absolute inset-0 bg-scrim/40"
      testID="export-dialog"
    >
      <Text class="tabular-nums text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">
        {many() ? tr('export.title_many', { n: targets().length }) : tr('export.title_of', { name: titleOf(targets()[0] ?? '') })}
      </Text>
      <Scroll class="shrink" contentClass="gap-(--space-5)" testID="export-body">
        <If when={scope() !== 'picked' && openComps().length > 1}>
          <View class="gap-(--space-2)">
            <Text class={label}>{tr('export.scope')}</Text>
            <Segmented
              value={scope() as 'this' | 'tabs'}
              onChange={pickScope}
              items={[
                { value: 'this' as const, label: tr('export.scope_this') },
                { value: 'tabs' as const, label: tr('export.scope_tabs', { n: openComps().length }) },
              ]}
            />
          </View>
        </If>
        <If when={many()}>
          <View class="gap-(--space-2)">
            <Text class={label}>{tr('export.compositions')}</Text>
            <View class="flex-row flex-wrap gap-(--space-2)">
              {targets().map((n) => (
                <Chip label={titleOf(n)} icon="clapperboard" testID={`export-target-${n}`} />
              ))}
            </View>
            <Text class={note}>{tr('export.files_many')}</Text>
          </View>
        </If>
        <View class={many() ? 'hidden' : 'gap-(--space-2)'}>
          <Text class={label}>{tr('export.file')}</Text>
          <TextField
            value={file()}
            onChange={file.set}
            onSubmit={() => void addToQueue()}
            label={tr('export.file')}
            placeholder={targets()[0]}
            testID="export-file"
          />
        </View>
        <View class={single() ? 'gap-(--space-2)' : 'hidden'}>
          <Text class={label}>{tr('export.range')}</Text>
          <Segmented
            value={range()}
            onChange={range.set}
            testID="export-range"
            items={[
              { value: 'whole' as const, label: tr('export.range_whole') },
              { value: 'scene' as const, label: tr('export.range_scene_of', { id: sceneNow()?.id ?? '' }) },
              ...(stretch() ? [{ value: 'selection' as const, label: tr('export.range_selection') }] : []),
            ]}
          />
        </View>
        <View class="gap-(--space-2)">
          <Text class={label}>{tr('export.quality')}</Text>
          <Segmented
            value={quality()}
            onChange={pickQuality}
            testID="export-quality"
            items={[
              { value: 'final' as const, label: tr('export.final') },
              { value: 'draft' as const, label: tr('export.draft') },
            ]}
          />
          <View class="flex-row items-center gap-(--space-2)">
            <Text class={`flex-1 tabular-nums ${note}`}>{encLine(enc())}</Text>
            <Button
              label={tr('export.advanced')}
              icon={advanced() ? 'chevron-up' : 'chevron-down'}
              variant="text"
              size="sm"
              onPress={() => advanced.set(!advanced())}
              testID="export-advanced"
            />
          </View>
          <If when={advanced()}>
            <Advanced label={label} note={note} />
          </If>
        </View>
        <If when={others().length}>
          <View class="gap-(--space-2)">
            <Text class={label}>{tr('export.langs')}</Text>
            <View class="flex-row flex-wrap gap-(--space-2)">
              <Chip
                label={`${sourceLang() ?? ''} · ${tr('export.source_lang')}`}
                selected={langs().includes('')}
                onPress={() => toggleLang('')}
                testID="export-lang-source"
              />
              {others().map((l) => (
                <Chip label={l} selected={langs().includes(l)} onPress={() => toggleLang(l)} testID={`export-lang-${l}`} />
              ))}
            </View>
          </View>
        </If>
        <View class="gap-(--space-2)">
          <Text class={label}>{tr('export.size')}</Text>
          <Segmented
            value={size()}
            onChange={size.set}
            items={[
              { value: 'full' as const, label: sizeOf(1) ?? tr('export.size_full') },
              { value: 'half' as const, label: sizeOf(0.5) ?? tr('export.size_half') },
            ]}
          />
        </View>
        <View class="gap-(--space-1) rounded-(--radius) bg-surface-container p-(--space-4)">
          <Text class="tabular-nums text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">
            {tr('export.summary', { n: count(), secs: seconds().toFixed(1), size: pixels(), fps: fpsLabel() })}
          </Text>
          <Text class={note}>{WEB ? tr('export.codec_web') : tr('export.codec_desktop')}</Text>
          <Text class={note}>{tr('export.snapshot_note')}</Text>
        </View>
        {problem() ? <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">{problem()}</Text> : null}
      </Scroll>
      <View class="flex-row justify-end gap-(--space-2)">
        <Button label={tr('common.cancel')} variant="text" onPress={() => exportDialog.set(false)} testID="export-dialog-cancel" />
        <Button
          label={running() ? tr('export.add') : tr('export.start')}
          icon="download"
          onPress={() => void addToQueue()}
          disabled={!valid()}
          testID="export-start"
        />
      </View>
      {/* the onboarding draws over the dialog while it is open */}
      <GuideLayer />
    </Dialog>
  );
}

const STATUS: Record<Status, () => string> = {
  waiting: () => tr('export.waiting'),
  running: () => '',
  done: () => tr('export.status_done'),
  failed: () => tr('export.status_failed'),
  cancelled: () => tr('export.status_cancelled'),
};

/** The Exports panel: its top row renders the composition on screen (渲染当前合成, the menu half every other way
 * out), then every video and file asked for in this window, in the order asked. With nothing asked for yet, the body
 * offers what is open: the composition on screen as a card (its size, frame rate, length and languages, and 渲染视频),
 * and the element picked, when it is made from an asset or draws a project component. Once something is in the list,
 * those offers shrink to a row of chips above it. */
export function ExportsPane() {
  const anyFinished = () => queue().some((e) => e.status !== 'waiting' && e.status !== 'running') || files().some((e) => e.status !== 'running');
  const items = () =>
    [...queue().map((e) => ({ key: e.key, video: e })), ...files().map((f) => ({ key: f.key, file: f }))].sort((a, b) =>
      a.key < 0 ? -1 : b.key < 0 ? 1 : a.key - b.key,
    );
  return (
    <View class="flex-1 gap-(--space-2)">
      <View class="flex-row flex-wrap items-center gap-(--space-2) px-(--space-4)" testID="exports-actions">
        <SplitButton
          size="sm"
          label={tr('export.render_this')}
          icon="film"
          disabled={!composition()}
          onPress={() => openExport()}
          items={moreItems()}
          value=""
          onChange={exportVia}
          menuLabel={tr('export.more')}
          align="start"
          testID="exports-render"
          menuTestID="exports-more"
        />
        <View class="flex-1" />
        <If when={anyFinished()}>
          <Button label={tr('export.clear')} variant="text" size="sm" onPress={clearFinished} testID="export-clear" />
        </If>
      </View>
      <If when={items().length} else={<Offers />}>
        <Shortcuts />
        <Text class="px-(--space-5) text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
          {running() ? (waiting() ? tr('export.queue_busy_more', { n: waiting() }) : tr('export.queue_busy')) : tr('export.queue_idle')}
        </Text>
        <Scroll class="flex-1">
          <View class="gap-(--space-1) px-(--space-2) pb-(--space-2)" testID="export-list">
            {items().map((x) => ('video' in x ? <Row e={x.video!} /> : <FileRow f={x.file!} />))}
          </View>
        </Scroll>
      </If>
    </View>
  );
}

const small = 'tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground';
const aspect = (w: number, h: number) => {
  const g = (a: number, b: number): number => (b ? g(b, a % b) : a);
  const d = g(w, h) || 1;
  return `${w / d}:${h / d}`;
};

/** A frame of each composition the card has shown, part way in and in the preview's look: '' while it is being drawn or when it can't be. */
const stills = scoped<Record<string, string>>({});
function stillOf(name: string, duration: number) {
  const k = `${name}:${mode()}`;
  const got = stills()[k];
  if (got !== undefined) return got;
  const w = here();
  stills.update((x) => ({ ...x, [k]: '' }));
  const keep = (url: string) => w.run(() => stills.update((x) => ({ ...x, [k]: url })));
  void op<{ file: string }[]>('still', { composition: name, theme: mode(), t: [+(duration * 0.4).toFixed(2)] })
    .then((x) => keep(x[0]?.file ? outUrl(x[0].file) : ''))
    .catch(() => {});
  return '';
}

/** The empty panel: the composition on screen, and the element picked, each with what it can become. */
function Offers() {
  const tl = () => (composition() ? timeline() : null);
  const ls = () => info()?.langs?.length ?? 1;
  const p = () => picked();
  return (
    <Scroll class="flex-1">
      <View class="gap-(--space-3) px-(--space-4) pb-(--space-4)" testID="export-offers">
        <If when={tl()} else={<Empty icon="download" title={tr('export.empty_title')} body={tr('export.empty_body')} />}>
          <View class="gap-(--space-3) rounded-(--radius-lg) bg-surface-container-high p-(--space-4)" testID="export-offer-render">
            {/* a frame of it, letterboxed into 16:9 so a vertical video does not make the card tall */}
            <View class="overflow-hidden rounded-(--radius) bg-surface-container-lowest" style={{ aspectRatio: 16 / 9 }}>
              <If when={stillOf(composition(), tl()!.duration)}>
                <Image src={stillOf(composition(), tl()!.duration)} class="h-full w-full object-contain" />
              </If>
            </View>
            <View class="gap-(--space-1)">
              <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-semibold text-foreground">{titleOf(composition())}</Text>
              <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="export-offer-specs">
                {[
                  aspect(tl()!.width, tl()!.height),
                  `${tl()!.width}×${tl()!.height}`,
                  `${tl()!.fps} fps`,
                  `${tl()!.duration.toFixed(1)} s`,
                  ...(ls() > 1 ? [tr('export.lang_count', { n: ls() })] : []),
                ].join(' · ')}
              </Text>
            </View>
            <View class="flex-row flex-wrap items-center gap-(--space-2)">
              <Button label={tr('export.render_video')} icon="film" size="sm" onPress={() => renderNow()} testID="export-offer-render-now" />
              <Button label={tr('export.render_settings')} variant="text" size="sm" onPress={() => openExport()} testID="export-offer-settings" />
            </View>
          </View>
        </If>
        <If when={p() && (p()!.component || (p()!.asset && fileKinds().includes('asset')))}>
          <Text class="px-(--space-1) text-(length:--type-body-small) leading-(--type-body-small-line) font-medium text-muted-foreground">
            {tr('export.picked', { name: p()!.name })}
          </Text>
          <View class="flex-row flex-wrap gap-(--space-2)">
            <If when={p()!.component}>
              <Offer
                icon="file-code"
                title={tr('export.offer_component')}
                body={tr('export.offer_component_body', { tag: p()!.component! })}
                onPress={() => void exportFile('component', p()!.component!)}
                testID="export-offer-component"
              />
            </If>
            <If when={p()!.asset && fileKinds().includes('asset')}>
              <Offer
                icon="shapes"
                title={tr('export.offer_asset')}
                body={tr('export.offer_asset_body', { name: p()!.asset! })}
                onPress={() => void exportFile('asset', p()!.asset!)}
                testID="export-offer-asset"
              />
            </If>
          </View>
        </If>
      </View>
    </Scroll>
  );
}

/** One small offer: an icon, what it makes, and what goes in it. */
function Offer(props: { icon: 'file-code' | 'shapes'; title: string; body: string; onPress: () => void; testID: string }) {
  return (
    <Press
      class="min-w-40 flex-1 gap-(--space-2) rounded-(--radius-lg) bg-surface-container-high p-(--space-4) hover:bg-surface-container-highest"
      onPress={props.onPress}
      ref={spot(props.testID, () => props.onPress)}
      testID={props.testID}
    >
      <View class="h-9 w-9 items-center justify-center rounded-(--radius) bg-surface-container-lowest">
        <Icon name={props.icon} size={20} tone="primary" />
      </View>
      <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{props.title}</Text>
      <Text class={small}>{props.body}</Text>
    </Press>
  );
}

/** The offers once the list has something in it: a chip each, above the list. */
function Shortcuts() {
  const p = () => picked();
  return (
    <View class="flex-row flex-wrap gap-(--space-2) px-(--space-4)" testID="export-shortcuts">
      <If when={composition()}>
        <Chip label={tr('export.quick_render', { name: titleOf(composition()) })} icon="film" onPress={() => renderNow()} testID="export-quick-render" />
      </If>
      <If when={p()?.component}>
        <Chip
          label={tr('export.quick_component', { tag: p()!.component! })}
          icon="file-code"
          onPress={() => void exportFile('component', p()!.component!)}
          testID="export-quick-component"
        />
      </If>
      <If when={p()?.asset && fileKinds().includes('asset')}>
        <Chip
          label={tr('export.quick_asset', { name: p()!.asset! })}
          icon="shapes"
          onPress={() => void exportFile('asset', p()!.asset!)}
          testID="export-quick-asset"
        />
      </If>
    </View>
  );
}

/** One file in the list: written at once, so it is being written, done or failed. */
function FileRow(props: { f: FileEntry }) {
  const f = () => files().find((x) => x.key === props.f.key) ?? props.f;
  const state = () => (f().status === 'running' ? tr('export.writing') : f().status === 'done' ? tr('export.status_done') : tr('export.status_failed'));
  const kb = () => (f().bytes ? (f().bytes! >= 1e6 ? `${(f().bytes! / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(f().bytes! / 1e3))} KB`) : '');
  const line = () => [`${KIND[f().kind]()} ${f().title}`, state(), f().error ?? kb(), tr('export.asked_at', { at: f().at })].filter(Boolean).join(' · ');
  return (
    <View
      class="flex-row items-center gap-(--space-3) rounded-(--radius-lg) px-(--space-3) py-(--space-2) hover:bg-accent"
      testID={`export-file-${props.f.key}`}
    >
      <Icon
        name={f().status === 'done' ? 'check' : f().status === 'failed' ? 'circle-exclamation-point' : 'download'}
        size={20}
        tone={f().status === 'done' ? 'good-foreground' : f().status === 'failed' ? 'bad-foreground' : 'primary'}
      />
      <View class="flex-1 gap-(--space-1)">
        <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{f().file}</Text>
        <Text class={small}>{line()}</Text>
      </View>
      <If when={f().status === 'done' && !WEB && !!f().out}>
        <IconButton icon="folder-open" label={tr('export.show')} size="sm" onPress={() => void reveal(f().out!)} testID={`export-file-show-${props.f.key}`} />
      </If>
      <If when={f().status === 'failed'}>
        <IconButton
          icon="rotate-ccw-clock"
          label={tr('export.retry')}
          size="sm"
          onPress={() => {
            files.update((q) => q.filter((x) => x.key !== props.f.key));
            void exportFile(f().kind, f().name);
          }}
          testID={`export-file-retry-${props.f.key}`}
        />
      </If>
    </View>
  );
}

/** One video in the list, as the library shows a row: no fill of its own, the panel's surface behind it. */
function Row(props: { e: Entry }) {
  const e = () => queue().find((x) => x.key === props.e.key) ?? props.e;
  const state = () => (e().status === 'running' ? tr('export.status_running', { pct: pct(e()) }) : STATUS[e().status]());
  const what = () => [e().title, e().part, `${e().seconds.toFixed(1)} s`, state()].join(' · ');
  const settings = () =>
    [
      e().lang ?? tr('export.source_lang'),
      e().encoding,
      `${e().width}×${e().height}`,
      `${e().fps} fps`,
      tr('export.frames', { n: e().frames }),
      tr('export.asked_at', { at: e().at }),
      e().took ? tr('export.took', { secs: e().took!.toFixed(1) }) : '',
    ]
      .filter(Boolean)
      .join(' · ');
  return (
    <View
      class={`flex-row items-center gap-(--space-3) rounded-(--radius-lg) px-(--space-3) py-(--space-2) hover:bg-accent ${e().status === 'cancelled' ? 'opacity-80' : ''}`}
      ref={spot(`export-row-${props.e.key}`)}
      testID={`export-row-${props.e.key}`}
    >
      <Icon
        name={e().status === 'done' ? 'check' : e().status === 'failed' ? 'circle-exclamation-point' : e().status === 'waiting' ? 'clock' : 'download'}
        size={20}
        tone={
          e().status === 'done' ? 'good-foreground' : e().status === 'failed' ? 'bad-foreground' : e().status === 'running' ? 'primary' : 'muted-foreground'
        }
      />
      <View class="flex-1 gap-(--space-1)">
        <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{e().file}</Text>
        <Text class={`truncate ${small}`}>{e().error ? `${state()} · ${e().error}` : what()}</Text>
        <If when={e().status === 'running'}>
          <View class="h-1 flex-row overflow-hidden rounded-(--radius-full) bg-surface-container-highest">
            <View class="bg-primary" style={{ flexGrow: pct(e()) }} />
            <View style={{ flexGrow: 100 - pct(e()) }} />
          </View>
        </If>
        {/* the settings wrap rather than cut off: the panel is narrow */}
        <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{settings()}</Text>
      </View>
      <If when={e().status === 'waiting' || e().status === 'running'}>
        <IconButton icon="x" label={tr('export.cancel')} size="sm" onPress={() => void stop(e())} testID={`export-stop-${props.e.key}`} />
      </If>
      <If when={e().status === 'done' && !WEB && !!e().out}>
        <IconButton icon="folder-open" label={tr('export.show')} size="sm" onPress={() => void reveal(e().out!)} testID={`export-show-${props.e.key}`} />
      </If>
      <If when={e().status === 'failed' || e().status === 'cancelled'}>
        <IconButton icon="rotate-ccw-clock" label={tr('export.retry')} size="sm" onPress={() => retry(e())} testID={`export-retry-${props.e.key}`} />
      </If>
    </View>
  );
}
