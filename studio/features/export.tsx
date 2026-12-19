// Export: compositions to video files. Export in the preview's header opens a dialog for the open composition (or every one open in a tab), the library's
// right-click menu for those picked there. The dialog has the settings (part, languages, quality, size, file name); pressing Export pins each composition as it
// is then (`pin`) and adds one entry per video to the export queue. The queue renders one at a time with MOGA's own `render` as a background job (what the CLI
// and MCP run too) and lists them in the Exports panel: waiting, exporting, done, failed or stopped; as each renders its pin, the composition stays editable.
// Once done, the desktop shows the saved path with an action to reveal it; the web version downloads each video. 上传到云端: export-cloud.tsx.
// The dialog's 图片 writes one frame as a picture instead (export_frame, export-frame.tsx), listed with the files.
import { DEFAULT_ICON, LOOK } from '../ui/labels';
import { compositionIcon, compositionLabel, layerName } from './labels';
import { Scroll, Text, View } from 'nsh';
import { Dialog } from 'nsh/base';
import { Button } from '../ui/button';
import { Chip } from '../ui/chip';
import { TextField } from '../ui/field';
import { Segmented } from '../ui/tabs';
import { dialogBox } from '../ui/dialog';
import { rpc, WEB, type Timeline } from '../api';
import type { RpcInput } from '../../core/operation-rpc.ts';
import type { RenderedVideo } from '../../core/render-rpc.ts';
import { composition, info, mode, playhead, selection, shownComposition, tabs, tellError, timeline } from '../store';
import { tabComposition } from './history-list';
import { open as openPanel } from '../panels';
import { t as tr } from 'nsh/i18n';
import { here, perScope, scoped, scopedComputed } from '../scope';
import { GuideLayer } from './guide';
import { askPermission, notify } from '../notify';
import { exportPath } from '../file-url';
import { deliverExport } from './export-delivery';
import { workArea } from './feedback';
import { exportDestination } from './folder';
import { DeckOptions, ExportKind, deckBusy, exportDeck, exportKind, resetDeck } from './export-deck';
import { afterRender, type CloudFields } from './export-cloud';
import { fpsLabel as fpsLabelOf } from '../../core/rate.ts';
import { clock, EXPORTS, exportFile, files, nextKey, titleOf, writeFrame } from './export-files';
import { chosenFrame, clearGround, FrameOptions, frameAt, framesOf, IMAGE_EXT, imageFormat, resetFrame } from './export-frame';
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
import { errorWords } from './error-words';
import { Loudness, resetLoudness } from './export-loudness';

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
  input: RpcInput<'render'> & { background: true };
  status: Status;
  done: number;
  total: number;
  job?: string;
  out?: string;
  error?: string;
};

export const queue = scoped<Entry[]>([]);
export const patch = (key: number, p: Partial<Entry>) => queue.update((q) => q.map((e) => (e.key === key ? { ...e, ...p } : e)));
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
export const pct = (e: Pick<Entry, 'done' | 'total'>) => (e.total ? Math.floor((e.done / e.total) * 100) : 0);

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
    input: { composition: '', background: true as const },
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
/** The work area, which export can take alone (docs/decisions/timeline.md §7.5). */
const stretch = () => workArea();

/** The one element picked on the timeline or the preview, any kind: what the dialog can render alone. */
export const pickedLayer = () => {
  const s = selection();
  if ((s?.picks?.length ?? 0) > 1) return '';
  return (s?.picks?.length === 1 ? s.picks[0].layer : s?.layer) ?? '';
};

/** Every composition open in a tab, a TSX one (its file's tab) by its name. */
const openComps = () => [...new Set(tabs().flatMap((t) => tabComposition(t) ?? []))];
/** Written in TSX: the render takes it whole, opaque and as written, so no layer alone, clear ground or other language
 * (ops/registry/render.ts). */
export const isTsx = (name: string) => info()?.compositions.find((c) => c.name === name)?.format === 'tsx';
/** Whether any composition the dialog exports is written in TSX. */
const written = () => targets().some(isTsx);
/** Only the open composition alone has a scene under the playhead and a stretch picked on the ruler. */
const single = () => targets().length === 1 && targets()[0] === shownComposition();

/** The dialog's settings, from the start: for the open composition, or for the compositions named. False when there
 * is nothing to export. */
function prepare(names?: string[]) {
  const list = names?.length ? names : shownComposition() ? [shownComposition()] : [];
  if (!list.length) return false;
  scope.set(names?.length ? 'picked' : 'this');
  targets.set(list);
  file.set(list[0]);
  range.set(single() && stretch() ? 'selection' : 'whole');
  alone.set(single() && !written() ? pickedLayer() : '');
  pickFormat('mp4');
  resetDeck();
  resetLoudness(list.filter(isTsx));
  // a one-frame composition is a picture: the dialog opens on 图片, on the playhead's frame
  const d = list.length === 1 ? formatOf(list[0]) : undefined;
  resetFrame(d ? playheadFrame(d) : 0);
  if (d && framesOf(d) === 1) exportKind.set('image');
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

/** Opens the dialog on 图片: the frame under the playhead as a picture. */
export function openFrameExport() {
  if (!prepare()) return;
  exportKind.set('image');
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
/** A composition's size, frame rate and length: the open one's timeline, else as info lists it (a TSX one too). */
export const formatOf = (name: string): Pick<Timeline, 'width' | 'height' | 'fps' | 'duration'> | undefined =>
  name === composition() && timeline() ? timeline()! : info()?.compositions.find((c) => c.name === name);
const even = (n: number) => Math.round(n / 2) * 2;
/** How long one composition's video is, by the range picked. */
const secondsOf = (name: string) => {
  const d = formatOf(name);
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
        .map((n) => formatOf(n))
        .filter(Boolean)
        .map((d) => `${even(d!.width * k)}×${even(d!.height * k)}`),
    ),
  ];
  return all.length === 1 ? all[0] : null;
};
const pixels = () => sizeOf(size() === 'half' ? 0.5 : 1) ?? (size() === 'half' ? tr('export.size_half') : tr('export.size_full'));
const fpsLabel = () => [...new Set(targets().map((n) => formatOf(n)?.fps ?? 30))].join('/');
const count = () => targets().length * langs().length;

const choosing = scoped(false);

async function addToQueue() {
  if (choosing()) return;
  const w = here();
  choosing.set(true);
  try {
    const dest = await exportDestination();
    if (dest) await w.run(() => enqueue(dest.to));
  } catch (err) {
    w.run(() => (exportDialog() ? problem.set(errorWords(err)) : tellError(errorWords(err), err)));
  } finally {
    w.run(() => choosing.set(false));
  }
}

async function enqueue(folder?: string) {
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
  const chosenTheme = theme();
  const chosenQuality = quality();
  const encoding = encLine(enc());
  const encode = encodeInput();
  const alpha = transparent();
  const filename = file().trim();
  const added: Entry[] = [];
  try {
    for (const name of names) {
      const d = w.run(() => formatOf(name)) ?? (await rpc('timeline', { composition: name }, w));
      const secs = w.run(() => secondsOf(name)) || d.duration;
      // one file per composition: the name typed for one, the composition's own name for several
      const stem = many ? name : filename;
      const split = ls.length > 1;
      for (const l of ls) {
        // one pin per video, taken now (a render releases its pin when it ends): what is edited from here on does not
        // reach these videos. A TSX composition has none: the render reads its files (ops/registry/render.ts)
        const pin = w.run(() => isTsx(name)) ? name : (await rpc('pin', { composition: name, ...(l ? { lang: l } : {}) }, w)).pin;
        const file = `${stem}${split && l ? '-' + l : ''}.${ext}`;
        const out = folder ? exportPath(folder, file) : `out/${file}`;
        added.push({
          key: nextKey(),
          composition: name,
          title: w.run(() => titleOf(name)),
          pin,
          theme: chosenTheme,
          lang: l,
          file,
          part,
          seconds: secs,
          frames: Math.round(secs * d.fps),
          quality: chosenQuality,
          encoding,
          width: even(d.width * k),
          height: even(d.height * k),
          fps: d.fps,
          at: clock(),
          input: {
            composition: pin,
            theme: chosenTheme,
            ...where,
            ...(alpha ? { transparent: true } : {}),
            quality: chosenQuality,
            encode,
            scale: k,
            out,
            ...(!WEB ? { absolute_out: true } : {}),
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
    await Promise.all(added.map(({ pin }) => rpc('pin', { composition: pin, release: true }, w).catch(() => {})));
    throw e;
  }
}

export { EXPORTS, titleOf };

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
  const finished: Entry[] = [];
  try {
    for (let e = next(); e; e = next()) {
      const last = await w.run(() => runEntry(e!));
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
}

async function runEntry(e: Entry): Promise<Entry> {
  const w = here();
  const p = (x: Partial<Entry>) => w.run(() => patch(e.key, x));
  try {
    p({ status: 'running' });
    // perf: on click (a video the person queued to export)
    const started = await rpc('render', e.input, w);
    p({ job: started.id });
    let j = started;
    while (j.status === 'running') {
      await sleep(400);
      j = await rpc('jobs', { job: started.id }, w);
      p({ done: j.done, total: j.total });
    }
    if (j.status !== 'done') {
      p({ status: j.status, error: j.error });
      if (j.status === 'failed') failed(e, j.error);
    } else {
      // a finished render job holds what render answers: its video, or one a language
      const result = j.result as RenderedVideo[] | RenderedVideo | undefined;
      const r = Array.isArray(result) ? result[0] : result;
      const out = r?.out;
      if (!out) throw new Error(tr('notify.export_failed'));
      await w.run(() => deliverExport(out));
      p({
        status: 'done',
        done: j.total,
        out,
        took: r?.seconds,
        ...(r?.frames ? { frames: r.frames } : {}),
        // one element alone is its own size, not the composition's
        ...(r?.width && r.height ? { width: r.width, height: r.height } : {}),
      });
      afterRender(w, queue.of(w)(), e.key, out, patch);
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

export async function stop(e: Entry) {
  if (e.status === 'waiting') {
    void rpc('pin', { composition: e.pin, release: true }).catch(() => {});
    return patch(e.key, { status: 'cancelled' });
  }
  if (e.status === 'running' && e.job) await rpc('cancel', { job: e.job }).catch(() => {});
}
export function retry(e: Entry) {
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
export const clearFinished = () => {
  queue.update((q) => q.filter((e) => e.status === 'waiting' || e.status === 'running'));
  files.update((q) => q.filter((e) => e.status === 'running'));
};

/** The playhead's frame: only the composition on screen has a playhead in it. */
const playheadFrame = (d: { duration: number; fps: number }) => (single() ? frameAt(playhead(), d.fps, framesOf(d)) : 0);

/** The picture the dialog's 图片 makes: which frame, its size, and its file. */
const picture = () => {
  const name = targets()[0];
  const d = name ? formatOf(name) : undefined;
  if (!name || !d) return null;
  const frames = framesOf(d);
  const frame = Math.min(frames - 1, chosenFrame());
  const k = size() === 'half' ? 0.5 : 1;
  return {
    name,
    frame,
    frames,
    fps: d.fps,
    at: single() ? playheadFrame(d) : undefined,
    full: { width: d.width, height: d.height },
    width: Math.max(1, Math.round(d.width * k)),
    height: Math.max(1, Math.round(d.height * k)),
    scale: k,
  };
};

async function exportImage() {
  const p = picture();
  if (!p || choosing()) return;
  const w = here();
  const ext = IMAGE_EXT[imageFormat()];
  const filename = `${file().trim()}.${ext}`;
  const input = {
    composition: p.name,
    t: `${p.frame}f`,
    format: imageFormat(),
    ...(clearGround() ? { transparent: true } : {}),
    scale: p.scale,
    theme: theme(),
  };
  choosing.set(true);
  try {
    const dest = await exportDestination();
    if (!dest) return;
    const out = dest.to ? exportPath(dest.to, filename) : `out/${filename}`;
    w.run(() => exportDialog.set(false));
    await w.run(() => writeFrame({ ...input, out, ...(!WEB ? { absolute_out: true } : {}) }, titleOf(p.name), filename));
  } catch (err) {
    w.run(() => (exportDialog() ? problem.set(errorWords(err)) : tellError(errorWords(err), err)));
  } finally {
    w.run(() => choosing.set(false));
  }
}

/** What is open and picked, for the panel's shortcuts: the composition on screen, and the element picked on the
 * timeline or the preview when it is made from an asset or draws one of the project's own components. */
export const picked = scopedComputed(() => {
  const s = selection();
  const tl = timeline();
  if ((s?.picks?.length ?? 0) > 1) return null;
  const one = s?.picks?.length === 1 ? s.picks[0] : s?.layer ? { scene: s.scene, layer: s.layer } : null;
  if (!one || !tl) return null;
  const t = tl.tracks.find((x) => x.parts.some((p) => p.layer === one.layer && (!one.scene || p.scene === one.scene)));
  if (!t || (!t.asset && !t.component)) return null;
  return { name: layerName(one.layer), asset: t.asset, component: t.component };
});

/** On the web a bundle goes out as one .moga.zip file: the menu says so. */
const zipped = (label: string) => (WEB ? label.replace('.moga)', '.moga.zip)').replace('.moga）', '.moga.zip）') : label);
/** The 导出 menu: every other way out, each disabled while it has nothing to take. */
export const moreItems = () => {
  const p = picked();
  const n = openComps().length;
  return [
    { value: 'tabs', title: tr('export.render_tabs', { n }), icon: 'film' as const, disabled: n < 2 },
    { value: 'dialog', title: tr('export.render_settings'), icon: 'sliders-horizontal' as const, disabled: !shownComposition() },
    { value: 'frame', title: tr('export.frame_menu'), icon: 'image' as const, disabled: !shownComposition() },
    { value: 'layer', title: tr('export.offer_layer'), icon: 'layers' as const, disabled: !composition() || isTsx(composition()) || !pickedLayer() },
    { value: 'composition', title: zipped(tr('export.file_composition')), icon: DEFAULT_ICON, disabled: !shownComposition() },
    { value: 'asset', title: zipped(tr('export.file_asset')), icon: 'shapes' as const, disabled: !p?.asset },
    { value: 'component', title: tr('export.file_component'), icon: 'file-code' as const, disabled: !p?.component },
    { value: 'project', title: tr('export.file_project'), icon: 'box' as const },
  ];
};
export function exportVia(v: string) {
  if (v === 'tabs') return renderNow(true);
  if (v === 'dialog') return openExport();
  if (v === 'frame') return openFrameExport();
  if (v === 'layer') return openLayerExport();
  if (v === 'composition') return void exportFile('composition', shownComposition());
  if (v === 'asset' && picked()?.asset) return void exportFile('asset', picked()!.asset!);
  if (v === 'component' && picked()?.component) return void exportFile('component', picked()!.component!);
  if (v === 'project') return void exportFile('project');
}

// ---------------------------------------------------------------- views

/** The preview header's export controls: Export opens the dialog; while the queue runs, its progress as a chip that
 * opens the Exports panel. */
export function ExportProgress() {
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
    </>
  );
}

export function ExportButton() {
  return <Button variant="tonal" icon="download" label={tr('export.button')} size="sm" onPress={() => openExport()} testID="export-video" />;
}

export function ExportDialog() {
  const label = 'text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground';
  const note = 'text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground';
  const others = () => (written() ? [] : (info()?.langs ?? []).slice(1));
  // several at once, one video each; the last one picked stays
  const toggleLang = (l: string) => langs.update((a) => (a.includes(l) ? (a.length > 1 ? a.filter((x) => x !== l) : a) : [...a, l]));
  const many = () => targets().length > 1;
  const html = () => WEB && !many() && exportKind() === 'deck';
  const image = () => !many() && exportKind() === 'image';
  const valid = () => (many() || FILE.test(file().trim())) && (html() || image() || typedOk()) && !deckBusy() && !choosing();
  const submit = () => {
    if (!valid()) return;
    if (image()) return void exportImage();
    const name = targets()[0];
    if (html() && name) return void exportDeck(name, file().trim(), theme(), () => exportDialog.set(false), problem.set);
    void addToQueue();
  };
  const pickScope = (v: 'this' | 'tabs') => {
    scope.set(v);
    targets.set(v === 'tabs' ? openComps() : [shownComposition()]);
    if (v === 'tabs') {
      range.set('whole');
      resetDeck();
    }
  };
  return (
    <Dialog
      open={exportDialog()}
      onOpenChange={({ open }) => !open && !deckBusy() && !choosing() && exportDialog.set(false)}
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
        <If when={!many()}>
          <ExportKind label={label} />
        </If>
        <View class={many() ? 'hidden' : 'gap-(--space-2)'}>
          <Text class={label}>{tr('export.file')}</Text>
          <TextField value={file()} onChange={file.set} onSubmit={submit} label={tr('export.file')} placeholder={targets()[0]} testID="export-file" />
        </View>
        <If when={html()}>
          <DeckOptions note={note} />
        </If>
        <If when={image() && picture()}>
          <FrameOptions
            label={label}
            note={note}
            name={picture()!.name}
            frame={picture()!.frame}
            fps={picture()!.fps}
            frames={picture()!.frames}
            width={picture()!.full.width}
            height={picture()!.full.height}
            playhead={picture()!.at}
          />
          <View class="gap-(--space-2)">
            <Text class={label}>{tr('export.size')}</Text>
            <Segmented
              value={size()}
              onChange={size.set}
              testID="export-image-size"
              items={[
                { value: 'full' as const, label: tr('export.size_full') },
                { value: 'half' as const, label: tr('export.size_half') },
              ]}
            />
          </View>
          <View class="gap-(--space-1) rounded-(--radius) bg-surface-container p-(--space-4)">
            <Text class="tabular-nums text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">
              {tr('export.image_summary', {
                size: `${picture()!.width}×${picture()!.height}`,
                n: picture()!.frame + 1,
                fps: fpsLabelOf(picture()!.fps),
              })}
            </Text>
          </View>
        </If>
        <If when={!html() && !image()}>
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
          <FormatPicker label={label} note={note} opaque={written()} />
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
          <Loudness label={label} note={note} names={targets().filter(isTsx)} />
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
        </If>
        {problem() ? <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">{problem()}</Text> : null}
      </Scroll>
      <View class="flex-row justify-end gap-(--space-2)">
        <Button
          label={tr('common.cancel')}
          variant="text"
          onPress={() => exportDialog.set(false)}
          disabled={deckBusy() || choosing()}
          testID="export-dialog-cancel"
        />
        <Button
          label={
            html()
              ? tr(deckBusy() ? 'export.deck_preparing' : 'export.deck_download')
              : image()
                ? tr('export.image_start')
                : tr(running() ? 'export.add' : 'export.start')
          }
          icon="download"
          onPress={submit}
          disabled={!valid()}
          testID="export-start"
        />
      </View>
      {/* the onboarding draws over the dialog while it is open */}
      <GuideLayer />
    </Dialog>
  );
}
