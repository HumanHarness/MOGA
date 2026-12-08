// Export: compositions to video files. Export in the preview's header opens a dialog for the open composition (or every one open in a tab), the library's
// right-click menu for those picked there. The dialog has the settings (part, languages, quality, size, file name); pressing Export pins each composition as it
// is then (`pin`) and adds one entry per video to the export queue. The queue renders one at a time with MOGA's own `render` as a background job (what the CLI
// and MCP run too) and lists them in the Exports panel: waiting, exporting, done, failed or stopped; as each renders its pin, the composition stays editable.
// Once done, the desktop shows the file in its file manager; the web version downloads each video. 上传到云端: export-cloud.tsx.
import { LOOK } from '../ui/labels';
import { compositionIcon, compositionLabel } from './labels';
import { aspect, Offer } from './export-offer';
import { Image, Scroll, Text, View } from 'nsh';
import { Dialog } from 'nsh/base';
import { Button, IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { TextField } from '../ui/field';
import { SplitButton } from '../ui/select';
import { Segmented } from '../ui/tabs';
import { dialogBox } from '../ui/dialog';
import { Empty } from '../ui/surface';
import { Icon } from '../ui/icon';
import { LinearProgress } from '../ui/progress';
import { fileUrl, op, outUrl, viewable, WEB, type Timeline } from '../api';
import { composition, info, mode, playhead, selection, tabs, tell, timeline } from '../store';
import { open as openPanel } from '../panels';
import { t as tr } from 'nsh/i18n';
import { here, perScope, scoped, scopedComputed } from '../scope';
import { GuideLayer } from './guide';
import { spot } from '../ui/spot';
import { askPermission, notify } from '../notify';
import { saveFile } from './save-file';
import { afterRender, CloudAction, cloudLine, type CloudFields } from './export-cloud';
import {
  Advanced,
  advanced,
  enc,
  encLine,
  encodeInput,
  format,
  FormatPicker,
  pickFormat,
  pickQuality,
  pickTransparent,
  quality,
  transparent,
  typedOk,
} from './export-encoding';

export const EXPORTS = 'exports';

type Theme = 'light' | 'dark';
type Status = 'waiting' | 'running' | 'done' | 'failed' | 'cancelled';
export type Entry = CloudFields & {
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
type Result = { out: string; width?: number; height?: number; frames?: number; seconds?: number };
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
const range = scoped<'whole' | 'scene' | 'selection' | 'element'>('whole');
/** The element the dialog can render alone: the one picked, as the dialog opens. */
const alone = scoped('');
/** Light or dark: the preview's, as the dialog opens. A video has one look; the tokens' light and dark values are not an export choice. */
const theme = scoped<Theme>('light');
/** The languages to export, '' for the source language; at least one. */
const langs = scoped<string[]>(['']);
const size = scoped<'full' | 'half'>('full');
const problem = scoped('');

const sourceLang = () => info()?.langs?.[0];
/** The scene under the playhead. */
const sceneNow = () => timeline()?.scenes.find((s) => playhead() >= s.start && playhead() < s.end) ?? timeline()?.scenes.at(-1);
const stretch = () => {
  const s = selection();
  return s && s.from !== undefined && s.to !== undefined && s.to > s.from ? { from: s.from, to: s.to } : null;
};

/** The one element picked on the timeline or the preview, any kind: what the dialog can render alone. */
const pickedLayer = () => {
  const s = selection();
  if ((s?.picks?.length ?? 0) > 1) return '';
  return (s?.picks?.length === 1 ? s.picks[0].layer : s?.layer) ?? '';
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
  alone.set(single() ? pickedLayer() : '');
  pickFormat('mp4');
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

/** Opens the dialog on the element picked, by itself and transparent: a motion graphic for another editor. */
export function openLayerExport() {
  if (!prepare() || !alone()) return;
  range.set('element');
  file.set(`${composition()}-${alone()}`);
  pickTransparent(true);
  exportDialog.set(true);
}

/** Straight into the queue with the dialog's defaults (the whole composition, final quality, the source language,
 * the preview's look): the Exports panel's 渲染视频. Every open composition when `all`. */
export function renderNow(all = false) {
  if (!prepare(all ? openComps() : undefined)) return;
  if (all) scope.set('tabs');
  range.set('whole');
  pickFormat('mp4');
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
  if (single() && range() === 'element' && alone()) {
    const p = timeline()
      ?.tracks.flatMap((t) => t.parts)
      .find((x) => x.layer === alone());
    if (p) return p.end - p.start;
  }
  return d.duration;
};
const seconds = scopedComputed(() => targets().reduce((a, n) => a + secondsOf(n), 0));
/** The pixels at a scale, when every target is the same size; null when they differ. */
const sizeOf = (k: number) => {
  // one layer alone is its own size, which the render finds: the choice is the full or half of it
  if (single() && range() === 'element') return null;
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
  const one = single() && range() === 'element' && alone() ? alone() : '';
  const where = one
    ? { element: one, alone: true }
    : scene?.id
      ? { element: scene.id }
      : single() && range() === 'selection' && stretch()
        ? { from: stretch()!.from, to: stretch()!.to }
        : {};
  const part = one
    ? tr('export.range_element', { id: one })
    : scene
      ? tr('export.range_scene_of', { id: scene.id })
      : 'from' in where
        ? tr('export.range_selection')
        : tr('export.range_whole');
  const ext = format();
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
        const out = `out/${stem}${split && l ? '-' + l : ''}.${ext}`;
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
          input: {
            composition: pin,
            theme: theme(),
            ...where,
            ...(transparent() ? { transparent: true } : {}),
            quality: quality(),
            encode: encodeInput(),
            scale: k,
            out,
            background: true,
          },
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
      p({
        status: 'done',
        done: j.total,
        out,
        took: r?.seconds,
        ...(r?.frames ? { frames: r.frames } : {}),
        // one element alone is its own size, not the composition's
        ...(r?.width && r.height ? { width: r.width, height: r.height } : {}),
      });
      if (out) await w.run(() => delivered(e, out));
      if (out) afterRender(w, queue.of(w)(), e.key, out, patch);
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
  const res = await fetch(fileUrl(`files/${rel}`));
  if (!res.ok) throw new Error(`${res.status}`);
  saveFile(name, await res.blob());
}

// ---------------------------------------------------------------- files

/** What goes out as a file rather than a video: a composition or an asset as a .moga folder another project imports
 * (`export_item`; on the web a .moga.zip file, since a page can only download files), a project component as a .mogapkg (`pack_component`), or the whole project as one .moga file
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
    {
      key,
      kind,
      name,
      title,
      file: kind === 'component' ? `${name}.mogapkg` : `${name || title}.moga${WEB && kind !== 'project' ? '.zip' : ''}`,
      status: 'running',
      at: clock(),
    },
  ]);
  openPanel(EXPORTS);
  try {
    let out: string;
    let bytes: number | undefined;
    if (kind === 'composition' || kind === 'asset')
      ({ bundle: out, bytes } = await op<{ bundle: string; bytes?: number }>('export_item', { kind, name, ...(WEB ? { zip: true } : {}) }, w));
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

/** On the web a bundle goes out as one .moga.zip file: the menu says so. */
const zipped = (label: string) => (WEB ? label.replace('.moga)', '.moga.zip)').replace('.moga）', '.moga.zip）') : label);
/** The 导出 menu: every other way out, each disabled while it has nothing to take. */
const moreItems = () => {
  const p = picked();
  const n = openComps().length;
  return [
    { value: 'tabs', title: tr('export.render_tabs', { n }), icon: 'film' as const, disabled: n < 2 },
    { value: 'dialog', title: tr('export.render_settings'), icon: 'sliders-horizontal' as const, disabled: !composition() },
    { value: 'composition', title: zipped(tr('export.file_composition')), icon: 'clapperboard' as const, disabled: !composition() },
    { value: 'asset', title: zipped(tr('export.file_asset')), icon: 'shapes' as const, disabled: !p?.asset },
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
      <IconButton icon="download" label={tr('export.button')} size="sm" onPress={() => openExport()} testID="export-video" />
    </>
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
                <Chip label={titleOf(n)} icon={compositionIcon(n)} ink={LOOK[compositionLabel(n)].ink} testID={`export-target-${n}`} />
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
              ...(alone() ? [{ value: 'element' as const, label: tr('export.range_element', { id: alone() }) }] : []),
            ]}
          />
          <If when={range() === 'element'}>
            <Text class={note}>{tr('export.range_element_note')}</Text>
          </If>
        </View>
        <FormatPicker label={label} note={note} />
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
          <If when={format() === 'mp4'}>
            <Text class={note}>{WEB ? tr('export.codec_web') : tr('export.codec_desktop')}</Text>
          </If>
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
    [...queue().map((e) => ({ key: e.key, video: e, file: undefined })), ...files().map((f) => ({ key: f.key, file: f, video: undefined }))].sort((a, b) =>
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
            <Each of={items()} key={(x) => x.key}>
              {(x) => (x().video ? <Row e={x().video!} /> : <FileRow f={x().file!} />)}
            </Each>
          </View>
        </Scroll>
      </If>
    </View>
  );
}

const small = 'tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground';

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
                <Image src={viewable(stillOf(composition(), tl()!.duration))} class="h-full w-full object-contain" />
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
        <If when={tl() && pickedLayer()}>
          <Text class="px-(--space-1) text-(length:--type-body-small) leading-(--type-body-small-line) font-medium text-muted-foreground">
            {tr('export.picked', { name: pickedLayer() })}
          </Text>
          <View class="flex-row flex-wrap gap-(--space-2)">
            <Offer
              icon="layers"
              title={tr('export.offer_layer')}
              body={tr('export.offer_layer_body', { name: pickedLayer() })}
              onPress={openLayerExport}
              testID="export-offer-layer"
            />
            <If when={p()?.component}>
              <Offer
                icon="file-code"
                title={tr('export.offer_component')}
                body={tr('export.offer_component_body', { tag: p()!.component! })}
                onPress={() => void exportFile('component', p()!.component!)}
                testID="export-offer-component"
              />
            </If>
            <If when={p()?.asset}>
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

/** The offers once the list has something in it: a chip each, above the list. */
function Shortcuts() {
  const p = () => picked();
  return (
    <View class="flex-row flex-wrap gap-(--space-2) px-(--space-4)" testID="export-shortcuts">
      <If when={composition()}>
        <Chip label={tr('export.quick_render', { name: titleOf(composition()) })} icon="film" onPress={() => renderNow()} testID="export-quick-render" />
      </If>
      <If when={composition() && pickedLayer()}>
        <Chip label={tr('export.quick_layer', { name: pickedLayer() })} icon="layers" onPress={openLayerExport} testID="export-quick-layer" />
      </If>
      <If when={p()?.component}>
        <Chip
          label={tr('export.quick_component', { tag: p()!.component! })}
          icon="file-code"
          onPress={() => void exportFile('component', p()!.component!)}
          testID="export-quick-component"
        />
      </If>
      <If when={p()?.asset}>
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
  const what = () => [e().title, e().part, `${e().seconds.toFixed(1)} s`, state(), ...cloudLine(e())].filter(Boolean).join(' · ');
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
        {/* which composition it renders: its icon in its colour label, so a queue of several is told apart */}
        <View class="flex-row items-center gap-(--space-2)">
          <Icon name={compositionIcon(e().composition)} size={16} tone={LOOK[compositionLabel(e().composition)].ink} />
          <Text class="flex-1 truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{e().file}</Text>
        </View>
        <Text class={`truncate tabular-nums ${small}`}>{e().error ? `${state()} · ${e().error}` : what()}</Text>
        <If when={e().status === 'running'}>
          {/* the same progress line as an import or a download shows */}
          <LinearProgress value={() => (e().total ? e().done / e().total : null)} testID={`export-progress-${props.e.key}`} />
        </If>
        {/* the settings wrap rather than cut off: the panel is narrow */}
        <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{settings()}</Text>
      </View>
      <CloudAction e={e()} patch={patch} />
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
