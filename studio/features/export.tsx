// Export: the open composition to video files. Export in the preview's header opens a dialog with the settings (what
// part, light or dark, which languages, quality, size, file name); pressing Export there pins the composition as it is
// at that moment (`pin`) and adds one entry per video to the export queue. The queue renders one entry at a time with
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
import { Empty } from '../ui/surface';
import { Icon } from '../ui/icon';
import { dialogBox } from '../ui/dialog';
import { base, op, WEB } from '../api';
import { composition, info, mode, playhead, selection, tell, timeline } from '../store';
import { open as openPanel } from '../panels';
import { t as tr } from 'nsh/i18n';

export const EXPORTS = 'exports';

type Theme = 'light' | 'dark';
type Status = 'waiting' | 'running' | 'done' | 'failed' | 'cancelled';
export type Entry = {
  key: number;
  composition: string;
  /** The composition as it was when Export was pressed: what this entry renders. */
  pin: string;
  theme: Theme;
  lang?: string;
  file: string;
  /** What else it is, in a few words: 浅色 · 原文 · 成片 · 1920×1080. */
  detail: string;
  input: Record<string, unknown>;
  status: Status;
  done: number;
  total: number;
  job?: string;
  out?: string;
  error?: string;
};
type Job = { id: string; status: Status; done: number; total: number; result?: { out: string }[] | { out: string }; error?: string };

export const queue = signal<Entry[]>([]);
let seq = 0;
const patch = (key: number, p: Partial<Entry>) => queue.update((q) => q.map((e) => (e.key === key ? { ...e, ...p } : e)));
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const pct = (e: Pick<Entry, 'done' | 'total'>) => (e.total ? Math.floor((e.done / e.total) * 100) : 0);

export const running = computed(() => queue().find((e) => e.status === 'running') ?? null);
export const waiting = computed(() => queue().filter((e) => e.status === 'waiting').length);

// ---------------------------------------------------------------- the dialog

export const exportDialog = signal(false);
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

export function openExport() {
  if (!composition()) return;
  file.set(composition());
  range.set(stretch() ? 'selection' : 'whole');
  themes.set(mode());
  langs.set([]);
  problem.set('');
  exportDialog.set(true);
}

const FILE = /^[^\\/:*?"<>|]{1,80}$/;
const seconds = computed(() => {
  const tl = timeline();
  if (!tl) return 0;
  if (range() === 'scene') return sceneNow() ? sceneNow()!.end - sceneNow()!.start : tl.duration;
  if (range() === 'selection' && stretch()) return stretch()!.to - stretch()!.from;
  return tl.duration;
});
const sizeOf = (k: number) => {
  const tl = timeline();
  return tl ? `${Math.round((tl.width * k) / 2) * 2}×${Math.round((tl.height * k) / 2) * 2}` : '';
};
const pixels = () => sizeOf(size() === 'half' ? 0.5 : 1);
const count = () => (themes() === 'both' ? 2 : 1) * Math.max(1, langs().length);

async function addToQueue() {
  const name = composition();
  if (!name || !FILE.test(file().trim())) return;
  const tl = timeline();
  const scene = range() === 'scene' ? sceneNow() : undefined;
  const where = scene ? { scene: scene.id } : range() === 'selection' && stretch() ? { from: stretch()!.from, to: stretch()!.to } : {};
  const part = scene ? tr('export.range_scene_of', { id: scene.id }) : range() === 'selection' ? tr('export.range_selection') : '';
  const ts: Theme[] = themes() === 'both' ? ['light', 'dark'] : [themes() as Theme];
  const ls: (string | undefined)[] = langs().length ? langs() : [undefined];
  const many = ts.length * ls.length > 1;
  try {
    // one pin per video, taken now (a render releases its pin when it ends): what is edited from here on does not
    // reach these videos
    const pinOf = async (l?: string) => (await op<{ pin: string }>('pin', { composition: name, ...(l ? { lang: l } : {}) })).pin;
    const added: Entry[] = [];
    for (const l of ls)
      for (const theme of ts) {
        const pin = await pinOf(l);
        const out = `out/${file().trim()}${many && l ? '-' + l : ''}${many && ts.length > 1 ? '-' + theme : ''}.mp4`;
        added.push({
          key: ++seq,
          composition: name,
          pin,
          theme,
          lang: l,
          file: out.slice(4),
          detail: [
            theme === 'light' ? tr('export.light') : tr('export.dark'),
            l ?? tr('export.source_lang'),
            part,
            quality() === 'draft' ? tr('export.draft') : tr('export.final'),
            pixels(),
            `${tl?.fps ?? 30} fps`,
          ]
            .filter(Boolean)
            .join(' · '),
          input: { composition: pin, theme, ...where, quality: quality(), scale: size() === 'half' ? 0.5 : 1, out, background: true },
          status: 'waiting',
          done: 0,
          total: 0,
        });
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
      const out = (Array.isArray(j.result) ? j.result[0] : j.result)?.out;
      patch(e.key, { status: 'done', done: j.total, out });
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
      <Button label={tr('export.button')} icon="download" variant="tonal" size="sm" onPress={openExport} testID="export-video" />
    </>
  );
}

export function ExportDialog() {
  const label = 'text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground';
  const note = 'text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground';
  const others = () => (info()?.langs ?? []).slice(1);
  const toggleLang = (l: string) => langs.update((a) => (a.includes(l) ? a.filter((x) => x !== l) : [...a, l]));
  const valid = () => FILE.test(file().trim());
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
      <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">{tr('export.title_of', { name: composition() })}</Text>
      <Scroll class="shrink" contentClass="gap-(--space-5)" testID="export-body">
        <View class="gap-(--space-2)">
          <Text class={label}>{tr('export.file')}</Text>
          <TextField
            value={file()}
            onChange={file.set}
            onSubmit={() => void addToQueue()}
            label={tr('export.file')}
            placeholder={composition()}
            testID="export-file"
          />
        </View>
        <View class="gap-(--space-2)">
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
              { value: 'full' as const, label: sizeOf(1) },
              { value: 'half' as const, label: sizeOf(0.5) },
            ]}
          />
        </View>
        <View class="gap-(--space-1) rounded-(--radius) bg-surface-container p-(--space-4)">
          <Text class="tabular-nums text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">
            {tr('export.summary', { n: count(), secs: seconds().toFixed(1), size: pixels(), fps: timeline()?.fps ?? 30 })}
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

/** The Exports panel: every video asked for in this window, in the order asked, with what each is doing. */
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
        <View class="gap-(--space-1) px-(--space-2)">
          {queue().map((e) => (
            <Row e={e} />
          ))}
        </View>
      </If>
    </View>
  );
}

function Row(props: { e: Entry }) {
  const e = () => queue().find((x) => x.key === props.e.key) ?? props.e;
  const tone = () => (e().status === 'failed' ? 'bad-foreground' : e().status === 'done' ? 'good-foreground' : 'muted-foreground');
  return (
    <View
      class="flex-row items-center gap-(--space-3) rounded-(--radius) px-(--space-3) py-(--space-2) hover:bg-surface-container"
      testID={`export-row-${props.e.key}`}
    >
      <View
        class={`h-8 w-8 items-center justify-center rounded-(--radius-full) ${e().status === 'done' ? 'bg-good' : e().status === 'failed' ? 'bg-bad' : 'bg-surface-container-high'}`}
      >
        <Icon
          name={e().status === 'done' ? 'check' : e().status === 'failed' ? 'circle-exclamation-point' : e().status === 'waiting' ? 'clock' : 'download'}
          size={16}
          tone={tone()}
        />
      </View>
      <View class="flex-1 gap-(--space-1)">
        <View class="flex-row items-center gap-(--space-2)">
          <Text class="flex-1 truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{e().file}</Text>
          <Text class="tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">
            {e().status === 'running' ? `${pct(e())}%` : STATUS[e().status]()}
          </Text>
        </View>
        <If when={e().status === 'running'}>
          <View class="h-1 flex-row overflow-hidden rounded-(--radius-full) bg-surface-container-highest">
            <View class="bg-primary" style={{ flexGrow: pct(e()) }} />
            <View style={{ flexGrow: 100 - pct(e()) }} />
          </View>
        </If>
        <Text class="tabular-nums truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
          {e().error ? e().error : e().detail}
        </Text>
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
