// Files coming into the project, and how far each has got. A file is sent in parts (upload_part) so a large one shows
// its bytes going in, then import_file takes it whole; every way in (+, a drop on the library or the composer, a paste)
// goes through here. While anything comes in, a card at the bottom right of the window lists each file with its bar
// and the library shows a placeholder for it; a file that did not come in stays on the card, with why and a retry.
import { signal, Text, View } from 'nsh';
import { Icon, type IconName } from '../ui/icon';
import { IconButton } from '../ui/button';
import { Enter } from '../ui/motion';
import { op } from '../api';
import { t as tr } from 'nsh/i18n';

/** What a file became in the project (import_file's answer): media of a kind, an asset, a skill. */
export type Imported = { kind: 'video' | 'image' | 'audio' | 'subtitle' | 'asset' | 'skill'; name: string; path: string };

/** A file on its way in. bytes is 0 when its size is not known (a file copied from where it is on this computer). */
export type ImportJob = {
  id: string;
  name: string;
  bytes: number;
  sent: number;
  state: 'waiting' | 'sending' | 'saving' | 'done' | 'failed';
  error?: string;
  kind?: Imported['kind'];
};
export const imports = signal<ImportJob[]>([]);
/** The files still coming in, for the library's placeholders. */
export const pending = () => imports().filter((j) => j.state !== 'done' && j.state !== 'failed');
/** How to try a failed file again, by its job. */
const retries = new Map<string, () => Promise<unknown>>();

/** The bytes sent in one part: big enough that the parts add little, small enough that the bar moves often. */
const PART = 4 * 1024 * 1024;
/** How long the card stays once everything came in. */
const LINGER = 4000;

let seq = 0;
const newId = () => `up${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const patch = (id: string, p: Partial<ImportJob>) => imports.set(imports().map((j) => (j.id === id ? { ...j, ...p } : j)));
let lingering: ReturnType<typeof setTimeout> | undefined;
/** Once nothing is coming in and nothing failed, the card goes a moment later. */
function settle() {
  clearTimeout(lingering);
  const all = imports();
  if (all.some((j) => j.state !== 'done' && j.state !== 'failed') || all.some((j) => j.state === 'failed')) return;
  lingering = setTimeout(() => !pending().length && !imports().some((j) => j.state === 'failed') && imports.set([]), LINGER);
}
/** Puts files on the card before any is sent, so a person sees at once everything they brought in. */
export function queue(items: { name: string; bytes: number }[]): string[] {
  clearTimeout(lingering);
  // what came in before is done with: the card is about this batch, and the failures still waiting on a retry
  const kept = imports().filter((j) => j.state !== 'done');
  const add = items.map((x) => ({ id: newId(), name: x.name, bytes: x.bytes, sent: 0, state: 'waiting' as const }));
  imports.set([...kept, ...add]);
  return add.map((j) => j.id);
}
export function dismiss(id?: string) {
  const gone = imports().filter((j) => (id ? j.id === id : j.state === 'done' || j.state === 'failed'));
  gone.forEach((j) => retries.delete(j.id));
  imports.set(imports().filter((j) => !gone.includes(j)));
}
export function fail(id: string, why: string, retry?: () => Promise<unknown>) {
  patch(id, { state: 'failed', error: why });
  if (retry) retries.set(id, retry);
  settle();
}

/** Bytes as base64, a chunk at a time (a long argument list would overflow the stack). */
function base64(bytes: Uint8Array) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
/** A file to send: a browser File reads a part at a time; anything else is read once. */
type Source = { size?: number; slice?: (a: number, b: number) => Blob; arrayBuffer: () => Promise<ArrayBuffer> };

/** Sends one queued file, part by part, then has import_file take it; the job follows along. */
export async function send(id: string, name: string, file: Source): Promise<Imported> {
  patch(id, { state: 'sending', sent: 0, error: undefined });
  try {
    // only a browser File can be read a part at a time; anything else is read whole, once
    const whole = typeof file.slice === 'function' && typeof file.size === 'number' ? null : new Uint8Array(await file.arrayBuffer());
    const size = whole ? whole.length : file.size!;
    patch(id, { bytes: size });
    const part = async (a: number, b: number) => (whole ? whole.subarray(a, b) : new Uint8Array(await file.slice!(a, b).arrayBuffer()));
    let got: Imported;
    if (size <= PART) {
      const data = base64(await part(0, size));
      patch(id, { state: 'saving', sent: size });
      got = await op<Imported>('import_file', { name, data });
    } else {
      // a part a time: what has gone through moves the bar, and nothing holds the whole file as text
      for (let at = 0; at < size; at += PART) {
        const end = Math.min(size, at + PART);
        await op('upload_part', { upload: id, offset: at, data: base64(await part(at, end)) });
        patch(id, { sent: end });
      }
      patch(id, { state: 'saving' });
      got = await op<Imported>('import_file', { name, upload: id });
    }
    patch(id, { state: 'done', kind: got.kind });
    retries.delete(id);
    return got;
  } catch (e) {
    fail(id, (e as Error).message, () => send(id, name, file));
    throw e;
  } finally {
    settle();
  }
}
/** A file the server copies from where it is (a drop on the desktops): no bytes to count, only its turn. */
export async function copy(id: string, path: string): Promise<Imported> {
  patch(id, { state: 'saving' });
  try {
    const got = await op<Imported>('import_file', { path });
    patch(id, { state: 'done', kind: got.kind });
    retries.delete(id);
    return got;
  } catch (e) {
    fail(id, (e as Error).message, () => copy(id, path));
    throw e;
  } finally {
    settle();
  }
}
/** Tries a failed file again; once it is in, onDone (the library reads itself again). */
async function retry(id: string, onDone: () => unknown) {
  const again = retries.get(id);
  if (!again) return;
  await again().then(onDone, () => {});
}

// ---- how it looks

/** 1.2 MB, 340 KB. */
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
/** How far it has got, 0 to 1; null while there is nothing to count (saving, or a size not known). */
export const fraction = (j: ImportJob) => (j.state === 'done' ? 1 : j.state === 'sending' && j.bytes ? j.sent / j.bytes : j.state === 'waiting' ? 0 : null);
const ICON_OF: Record<Imported['kind'], IconName> = {
  video: 'film',
  image: 'image',
  audio: 'mic',
  subtitle: 'type',
  asset: 'shapes',
  skill: 'slash',
};
/** By the name's extension, before the server says what it became. */
export function iconOf(j: ImportJob): IconName {
  if (j.kind) return ICON_OF[j.kind];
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
export function status(j: ImportJob) {
  if (j.state === 'failed') return j.error ?? '';
  if (j.state === 'done') return tr('imports.done');
  if (j.state === 'waiting') return j.bytes ? tr('imports.waiting_size', { size: size(j.bytes) }) : tr('imports.waiting');
  if (j.state === 'saving') return tr('imports.saving');
  return tr('imports.sending', { sent: size(j.sent), size: size(j.bytes), pct: Math.floor((j.sent / (j.bytes || 1)) * 100) });
}

/** A thin bar: how far, or (with nothing to count) a full bar in a lighter tone. */
export function Bar(props: { value: number | null; tone?: 'primary' | 'bad' | 'good' }) {
  const width = signal(0);
  const fill = () =>
    props.tone === 'bad' ? 'bg-destructive' : props.tone === 'good' ? 'bg-good-strong' : props.value === null ? 'bg-primary/40' : 'bg-primary';
  return (
    <View class="h-1 overflow-hidden rounded-(--radius-full) bg-secondary-container" onLayout={(e) => width.set(e.bounds.size.width)}>
      <View class={`h-1 rounded-(--radius-full) ${fill()}`} style={{ width: Math.round(width() * (props.value ?? 1)) }} />
    </View>
  );
}

/** The card's width: wide enough for a long file name and its sizes on one line each. */
const CARD_WIDTH = 360;

/** One file on the card. */
function JobRow(props: { j: ImportJob; onDone: () => unknown }) {
  const j = () => props.j;
  const failed = () => j().state === 'failed';
  return (
    <View class="gap-(--space-2) rounded-(--radius-lg) px-(--space-3) py-(--space-2)" testID={`import-job-${j().name}`}>
      <View class="flex-row items-center gap-(--space-3)">
        <Icon
          name={failed() ? 'circle-exclamation-point' : j().state === 'done' ? 'check' : iconOf(j())}
          size={20}
          tone={failed() ? 'destructive' : 'primary'}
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
        <If when={failed()}>
          <IconButton
            icon="rotate-ccw"
            label={tr('imports.retry', { name: j().name })}
            size="sm"
            onPress={() => void retry(j().id, props.onDone)}
            testID={`import-retry-${j().name}`}
          />
          <IconButton
            icon="x"
            label={tr('imports.dismiss', { name: j().name })}
            size="sm"
            onPress={() => dismiss(j().id)}
            testID={`import-dismiss-${j().name}`}
          />
        </If>
      </View>
      <If when={!failed()}>
        <Bar value={fraction(j())} tone={j().state === 'done' ? 'good' : 'primary'} />
      </If>
    </View>
  );
}

/** The card at the bottom right while files come in: a line on the whole batch, then each file. It stays while
 * anything is on its way or failed, and goes a moment after the last file came in. */
export function ImportsCard(props: { onDone: () => unknown }) {
  const jobs = () => imports();
  const open = signal(true);
  const left = () => jobs().filter((j) => j.state !== 'done' && j.state !== 'failed').length;
  const failed = () => jobs().filter((j) => j.state === 'failed').length;
  const total = () => jobs().reduce((n, j) => n + j.bytes, 0);
  const sent = () => jobs().reduce((n, j) => n + (j.state === 'done' ? j.bytes : j.sent), 0);
  const title = () =>
    left()
      ? tr('imports.title_active', { n: left(), of: jobs().length })
      : failed()
        ? tr('imports.title_failed', { n: failed(), of: jobs().length })
        : tr('imports.title_done', { n: jobs().length });
  return (
    <If when={jobs().length}>
      <View class="absolute right-(--space-6) bottom-(--space-6)" style={{ width: CARD_WIDTH, pointerEvents: 'box-none' }}>
        <Enter from="grow" class="gap-(--space-1) rounded-(--radius-xl) bg-surface-container-high p-(--space-2) shadow-lg" testID="imports">
          <View class="flex-row items-center gap-(--space-3) py-(--space-1) pr-(--space-1) pl-(--space-3)">
            <Icon
              name={failed() && !left() ? 'circle-exclamation-point' : left() ? 'upload' : 'check'}
              size={20}
              tone={failed() && !left() ? 'destructive' : 'primary'}
            />
            <View class="flex-1 gap-(--space-1)">
              <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground" testID="imports-title">
                {title()}
              </Text>
              <If when={left() && total()}>
                <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                  {tr('imports.total', { sent: size(sent()), size: size(total()) })}
                </Text>
              </If>
            </View>
            <IconButton
              icon={open() ? 'chevron-down' : 'arrow-up'}
              label={open() ? tr('imports.collapse') : tr('imports.expand')}
              size="sm"
              onPress={() => open.set(!open())}
              testID="imports-toggle"
            />
            <If when={!left()}>
              <IconButton icon="x" label={tr('imports.close')} size="sm" onPress={() => dismiss()} testID="imports-close" />
            </If>
          </View>
          <If when={!open() && left()}>
            <View class="px-(--space-3) pb-(--space-2)">
              <Bar value={total() ? sent() / total() : null} />
            </View>
          </If>
          <If when={open()}>
            {jobs().map((j) => (
              <JobRow j={j} onDone={props.onDone} />
            ))}
          </If>
        </Enter>
      </View>
    </If>
  );
}
