// Export: compositions to video files. Export in the preview's header opens a dialog for the open composition (or every
// composition open in a tab), and the library's right-click menu opens it for the compositions picked there. The dialog
// has the settings (what part, light or dark, which languages, quality, size, file name); pressing Export there pins
// each composition as it is at that moment (`pin`) and adds one entry per video to the export queue. The queue renders one entry at a time with
// MOGA's own `render` operation as a background job (what the CLI and MCP run too) and shows them in the Exports
// panel: waiting, exporting with progress, done, failed or stopped. Because every entry renders its pin, the
// composition stays editable the whole time. When the queue is done, the desktop shows the file in the system's file
// manager; the web version downloads each video as it is done.
import { computed, Scroll, signal, Text, View } from 'nsh';
import { Dialog } from 'nsh/base';
import { Button, IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { TextField } from '../ui/field';
import { Segmented } from '../ui/tabs';
import { dialogBox } from '../ui/dialog';
import { Empty } from '../ui/surface';
import { ListCard, ListRow } from '../ui/list';
import type { Tone } from '../ui/icon';
import { base, op, WEB, type Timeline } from '../api';
import { composition, info, mode, playhead, selection, tabs, tell, timeline } from '../store';
import { open as openPanel } from '../panels';
import { t as tr } from 'nsh/i18n';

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

export const queue = signal<Entry[]>([]);
let seq = 0;
const patch = (key: number, p: Partial<Entry>) => queue.update((q) => q.map((e) => (e.key === key ? { ...e, ...p } : e)));
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const pct = (e: Pick<Entry, 'done' | 'total'>) => (e.total ? Math.floor((e.done / e.total) * 100) : 0);

export const running = computed(() => queue().find((e) => e.status === 'running') ?? null);
export const waiting = computed(() => queue().filter((e) => e.status === 'waiting').length);

// ---------------------------------------------------------------- the dialog

export const exportDialog = signal(false);
/** The compositions the dialog exports: the open one, every one open in a tab, or the ones picked in the library. */
const targets = signal<string[]>([]);
/** Opened from the preview: this tab, or every composition tab. Opened from the library: what was picked. */
const scope = signal<'this' | 'tabs' | 'picked'>('this');
/** Each target's size, frame rate and length, read as the dialog opens. */
const dims = signal<Record<string, Pick<Timeline, 'width' | 'height' | 'fps' | 'duration'>>>({});
const file = signal('');
const range = signal<'whole' | 'scene' | 'selection'>('whole');
const themes = signal<'light' | 'dark' | 'both'>('light');
const langs = signal<string[]>([]);
const quality = signal<'final' | 'draft'>('final');
const size = signal<'full' | 'half'>('full');
const problem = signal('');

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
        (t) => dims.update((d) => ({ ...d, [n]: { width: t.width, height: t.height, fps: t.fps, duration: t.duration } })),
        () => {},
      );
}

/** Opens the dialog: for the open composition, or for the compositions named (picked in the library). */
export function openExport(names?: string[]) {
  const list = names?.length ? names : composition() ? [composition()] : [];
  if (!list.length) return;
  scope.set(names?.length ? 'picked' : 'this');
  setTargets(list);
  file.set(list[0]);
  range.set(single() && stretch() ? 'selection' : 'whole');
  themes.set(mode());
  langs.set([]);
  problem.set('');
  exportDialog.set(true);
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
const seconds = computed(() => targets().reduce((a, n) => a + secondsOf(n), 0));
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
const count = () => targets().length * (themes() === 'both' ? 2 : 1) * Math.max(1, langs().length);
const clock = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

async function addToQueue() {
  const names = targets();
  const many = names.length > 1;
  if (!names.length || (!many && !FILE.test(file().trim()))) return;
  const scene = single() && range() === 'scene' ? sceneNow() : undefined;
  const where = scene ? { scene: scene.id } : single() && range() === 'selection' && stretch() ? { from: stretch()!.from, to: stretch()!.to } : {};
  const part = scene ? tr('export.range_scene_of', { id: scene.id }) : 'from' in where ? tr('export.range_selection') : tr('export.range_whole');
  const ts: Theme[] = themes() === 'both' ? ['light', 'dark'] : [themes() as Theme];
  const ls: (string | undefined)[] = langs().length ? langs() : [undefined];
  const k = size() === 'half' ? 0.5 : 1;
  try {
    const added: Entry[] = [];
    for (const name of names) {
      const d = dimOf(name) ?? (await op<Timeline>('timeline', { composition: name }));
      const secs = secondsOf(name) || d.duration;
      // one file per composition: the name typed for one, the composition's own name for several
      const stem = many ? name : file().trim();
      const split = ts.length * ls.length > 1;
      for (const l of ls)
        for (const theme of ts) {
          // one pin per video, taken now (a render releases its pin when it ends): what is edited from here on does not
          // reach these videos
          const pin = (await op<{ pin: string }>('pin', { composition: name, ...(l ? { lang: l } : {}) })).pin;
          const out = `out/${stem}${split && l ? '-' + l : ''}${split && ts.length > 1 ? '-' + theme : ''}.mp4`;
          added.push({
            key: ++seq,
            composition: name,
            title: titleOf(name),
            pin,
            theme,
            lang: l,
            file: out.slice(4),
            part,
            seconds: secs,
            frames: Math.round(secs * d.fps),
            quality: quality(),
            width: even(d.width * k),
            height: even(d.height * k),
            fps: d.fps,
            at: clock(),
            input: { composition: pin, theme, ...where, quality: quality(), scale: k, out, background: true },
            status: 'waiting',
            done: 0,
            total: 0,
          });
        }
    }
    queue.update((q) => [...q, ...added]);
    exportDialog.set(false);
    openPanel(EXPORTS);
    void drain();
  } catch (e) {
    problem.set((e as Error).message);
  }
}

// ---------------------------------------------------------------- the queue

let draining = false;
/** Renders the waiting entries one after another. */
async function drain() {
  if (draining) return;
  draining = true;
  let last: Entry | null = null;
  try {
    for (let e = queue().find((x) => x.status === 'waiting'); e; e = queue().find((x) => x.status === 'waiting')) last = await runEntry(e);
  } finally {
    draining = false;
  }
  // the desktop shows the last file once the queue is done, not a window per video
  if (last?.status === 'done' && last.out && !WEB) await op('reveal', { path: last.out }).catch(() => {});
}

async function runEntry(e: Entry): Promise<Entry> {
  try {
    patch(e.key, { status: 'running' });
    const started = await op<Job>('render', e.input);
    patch(e.key, { job: started.id });
    let j = started;
    while (j.status === 'running') {
      await sleep(400);
      j = await op<Job>('jobs', { job: started.id });
      patch(e.key, { done: j.done, total: j.total });
    }
    if (j.status !== 'done') patch(e.key, { status: j.status, error: j.error });
    else {
      const r = Array.isArray(j.result) ? j.result[0] : j.result;
      const out = r?.out;
      patch(e.key, { status: 'done', done: j.total, out, took: r?.seconds, ...(r?.frames ? { frames: r.frames } : {}) });
      if (out) await delivered(e, out);
    }
  } catch (err) {
    patch(e.key, { status: 'failed', error: (err as Error).message });
  }
  return queue().find((x) => x.key === e.key) ?? e;
}

async function delivered(e: Entry, out: string) {
  const name = out.split(/[\\/]/).pop()!;
  if (WEB) {
    await download(out, name).catch((err: Error) => patch(e.key, { error: err.message }));
    return tell(tr('export.downloaded', { file: name }));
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
const clearFinished = () => queue.update((q) => q.filter((e) => e.status === 'waiting' || e.status === 'running'));

/** Finder, Explorer or the file manager, with the file selected where the system can: MOGA's own `reveal` runs it
 * (the Studio's sandbox runs no programs), and says where the file is if that fails. */
export const reveal = (out: string) => op('reveal', { path: out }).catch(() => tell(tr('export.saved_at', { path: out })));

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
  const res = await fetch(`${base()}/files/${rel.split(/[\\/]/).map(encodeURIComponent).join('/')}`);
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

export function ExportDialog() {
  const label = 'text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground';
  const note = 'text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground';
  const others = () => (info()?.langs ?? []).slice(1);
  const toggleLang = (l: string) => langs.update((a) => (a.includes(l) ? a.filter((x) => x !== l) : [...a, l]));
  const many = () => targets().length > 1;
  const valid = () => many() || FILE.test(file().trim());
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
            items={[
              { value: 'whole' as const, label: tr('export.range_whole') },
              { value: 'scene' as const, label: tr('export.range_scene_of', { id: sceneNow()?.id ?? '' }) },
              ...(stretch() ? [{ value: 'selection' as const, label: tr('export.range_selection') }] : []),
            ]}
          />
        </View>
        <View class="flex-row gap-(--space-6)">
          <View class="gap-(--space-2)">
            <Text class={label}>{tr('export.theme')}</Text>
            <Segmented
              value={themes()}
              onChange={themes.set}
              items={[
                { value: 'light' as const, label: tr('export.light') },
                { value: 'dark' as const, label: tr('export.dark') },
                { value: 'both' as const, label: tr('export.both') },
              ]}
            />
          </View>
          <View class="gap-(--space-2)">
            <Text class={label}>{tr('export.quality')}</Text>
            <Segmented
              value={quality()}
              onChange={quality.set}
              items={[
                { value: 'final' as const, label: tr('export.final') },
                { value: 'draft' as const, label: tr('export.draft') },
              ]}
            />
          </View>
        </View>
        <If when={others().length}>
          <View class="gap-(--space-2)">
            <Text class={label}>{tr('export.langs')}</Text>
            <View class="flex-row flex-wrap gap-(--space-2)">
              <Chip
                label={`${sourceLang() ?? ''} · ${tr('export.source_lang')}`}
                selected={!langs().length}
                onPress={() => langs.set([])}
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
          <Text class={note}>{WEB ? tr('export.codec_web') : quality() === 'draft' ? tr('export.codec_draft') : tr('export.codec_final')}</Text>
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

/** The Exports panel: every video asked for in this window, in the order asked, as one list card: what each is (the
 * composition, the part, light or dark, the language, quality, size, frame rate), what it is doing, and once done how
 * long it took. */
export function ExportsPane() {
  const anyFinished = () => queue().some((e) => e.status !== 'waiting' && e.status !== 'running');
  return (
    <View class="flex-1 gap-(--space-2)">
      <View class="flex-row items-center gap-(--space-2) px-(--space-4)">
        <Text class="flex-1 text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
          {running() ? (waiting() ? tr('export.queue_busy_more', { n: waiting() }) : tr('export.queue_busy')) : tr('export.queue_idle')}
        </Text>
        <If when={anyFinished()}>
          <Button label={tr('export.clear')} variant="text" size="sm" onPress={clearFinished} testID="export-clear" />
        </If>
      </View>
      <If when={queue().length} else={<Empty icon="download" title={tr('export.empty_title')} body={tr('export.empty_body')} />}>
        <View class="px-(--space-2)">
          <ListCard testID="export-list">
            {queue().map((e, i) => (
              <Row e={e} index={i} count={queue().length} />
            ))}
          </ListCard>
        </View>
      </If>
    </View>
  );
}

const BADGE: Partial<Record<Status, { box: string; ink: Tone }>> = {
  done: { box: 'bg-good', ink: 'good-foreground' },
  failed: { box: 'bg-bad', ink: 'bad-foreground' },
  waiting: { box: 'bg-surface-container', ink: 'muted-foreground' },
  cancelled: { box: 'bg-surface-container', ink: 'muted-foreground' },
};

function Row(props: { e: Entry; index: number; count: number }) {
  const e = () => queue().find((x) => x.key === props.e.key) ?? props.e;
  const state = () => (e().status === 'running' ? tr('export.status_running', { pct: pct(e()) }) : STATUS[e().status]());
  const what = () => [e().title, e().part, `${e().seconds.toFixed(1)} s`, state()].join(' · ');
  return (
    <ListRow
      index={props.index}
      count={props.count}
      fill="highest"
      icon={e().status === 'done' ? 'check' : e().status === 'failed' ? 'circle-exclamation-point' : e().status === 'waiting' ? 'clock' : 'download'}
      badge={BADGE[e().status]}
      headline={e().file}
      supporting={e().error ? `${state()} · ${e().error}` : what()}
      dim={e().status === 'cancelled'}
      testID={`export-row-${props.e.key}`}
      chips={
        <View class="gap-(--space-2)">
          <If when={e().status === 'running'}>
            <View class="h-1 flex-row overflow-hidden rounded-(--radius-full) bg-surface-container">
              <View class="bg-primary" style={{ flexGrow: pct(e()) }} />
              <View style={{ flexGrow: 100 - pct(e()) }} />
            </View>
          </If>
          <View class="flex-row flex-wrap gap-(--space-1)">
            <Chip size="sm" label={e().theme === 'light' ? tr('export.light') : tr('export.dark')} icon={e().theme === 'light' ? 'sun' : 'moon'} />
            <Chip size="sm" label={e().lang ?? tr('export.source_lang')} icon="globe" />
            <Chip size="sm" label={e().quality === 'draft' ? tr('export.draft') : tr('export.final')} />
            <Chip size="sm" label={`${e().width}×${e().height}`} />
            <Chip size="sm" label={`${e().fps} fps · ${tr('export.frames', { n: e().frames })}`} />
            <Chip size="sm" label={tr('export.asked_at', { at: e().at })} icon="clock" />
            <If when={e().took}>
              <Chip size="sm" tone="good" label={tr('export.took', { secs: (e().took ?? 0).toFixed(1) })} />
            </If>
          </View>
        </View>
      }
      trailing={
        <>
          <If when={e().status === 'waiting' || e().status === 'running'}>
            <IconButton icon="x" label={tr('export.cancel')} size="sm" onPress={() => void stop(e())} testID={`export-stop-${props.e.key}`} />
          </If>
          <If when={e().status === 'done' && !WEB && !!e().out}>
            <IconButton icon="folder-open" label={tr('export.show')} size="sm" onPress={() => void reveal(e().out!)} testID={`export-show-${props.e.key}`} />
          </If>
          <If when={e().status === 'failed' || e().status === 'cancelled'}>
            <IconButton icon="rotate-ccw-clock" label={tr('export.retry')} size="sm" onPress={() => retry(e())} testID={`export-retry-${props.e.key}`} />
          </If>
        </>
      }
    />
  );
}
