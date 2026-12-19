// Runs a ComfyUI workflow on this computer and puts what it made into the composition. There is nothing to export: a
// workflow that ran once in ComfyUI is in its history, with its texts, and runs again from here with other words.
import { Image, locale, Scroll, signal, Storage, Text, View } from 'nsh';
import { Input } from 'nsh/base';
import { call, fetch, moga } from '@moga/extension';
import { changed, fileUrl, kindOf, refused, runs, stateOf, texts, type Made, type Run } from './server';

type El = { id: string; attrs: Record<string, string>; children: El[] };

const zh = String(locale()).startsWith('zh');
const say = zh
  ? {
      at: 'ComfyUI 地址',
      join: '连接',
      away: '连不上 ComfyUI。先打开它，再点连接。',
      none: '先在 ComfyUI 里跑一次工作流，它就会出现在这里。',
      pick: '选一个工作流',
      go: '生成',
      stop: '停止',
      wait: (s: number) => `正在生成，${s} 秒`,
      add: '放进画面',
      adding: '正在放进画面',
      open: '先打开一个合成。',
      nothing: '这次没有生成图片或视频。',
      lost: 'ComfyUI 已经没有这次任务了。',
    }
  : {
      at: 'ComfyUI address',
      join: 'Connect',
      away: 'ComfyUI does not answer. Open it, then connect.',
      none: 'Run a workflow once in ComfyUI and it shows up here.',
      pick: 'Choose a workflow',
      go: 'Generate',
      stop: 'Stop',
      wait: (s: number) => `Generating, ${s} s`,
      add: 'Add to the picture',
      adding: 'Adding it',
      open: 'Open a composition first.',
      nothing: 'This run made no picture or video.',
      lost: 'ComfyUI no longer has this run.',
    };

const at = signal('http://127.0.0.1:8188');
const list = signal<Run[] | null>(null);
const chosen = signal<Run | null>(null);
const words = signal<Record<string, string>>({});
const job = signal<{ id: string; since: number; seconds: number } | null>(null);
const made = signal<Made[]>([]);
const adding = signal(false);
/** The pictures made, small: a view loads none by itself. */
const shown = signal<Record<string, string>>({});
const note = signal('');

const base = () => at().trim().replace(/\/+$/, '');
async function ask<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(
    base() + path,
    body === undefined ? undefined : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
  );
  const says = res.text() ? res.json() : null;
  if (!res.ok) throw new Error(refused(says));
  return says as T;
}
const why = (e: unknown) => (e as Error).message;
const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** Shows what a run made. */
async function show(files: Made[]) {
  made.set(files);
  shown.set({});
  for (const m of files.filter((f) => kindOf(f.filename) === 'Image')) {
    const r = await fetch(`${fileUrl(base(), m)}&preview=webp;80`);
    if (made() !== files) return;
    if (r.ok) shown.set({ ...shown(), [m.subfolder + m.filename]: r.dataUrl() });
  }
}

async function join() {
  note.set('');
  try {
    list.set(runs(await ask('/history?max_items=30')));
    void Storage.setItem('at', at());
  } catch {
    list.set(null);
    note.set(say.away);
  }
}
void Storage.getItem('at').then((v) => {
  if (v) at.set(v);
  return join();
});

function choose(run: Run) {
  chosen.set(run);
  words.set(Object.fromEntries(texts(run.graph).map((t) => [`${t.node}.${t.name}`, t.value])));
  show(run.made).catch(() => note.set(say.away));
  note.set('');
}
async function go() {
  const run = chosen();
  if (!run || job()) return;
  note.set('');
  made.set([]);
  try {
    const { prompt_id: id } = await ask<{ prompt_id: string }>('/prompt', { prompt: changed(run.graph, words(), Math.floor(Math.random() * 2 ** 32)) });
    job.set({ id, since: Date.now(), seconds: 0 });
    for (let missed = 0; job()?.id === id;) {
      await pause(1000);
      const now = job();
      if (now?.id !== id) return;
      job.set({ ...now, seconds: Math.round((Date.now() - now.since) / 1000) });
      const state = stateOf(await ask(`/history/${id}`), id);
      if (state.done) {
        job.set(null);
        void show(state.made).catch(() => {});
        note.set(state.error ?? (state.made.some((m) => kindOf(m.filename)) ? '' : say.nothing));
        return;
      }
      // neither done nor waiting: cleared in ComfyUI. Asked twice, as a run leaves the queue just before it is in the history
      const queue = await ask<Record<'queue_running' | 'queue_pending', [number, string][]>>('/queue');
      missed = [...queue.queue_running, ...queue.queue_pending].some((q) => q[1] === id) ? 0 : missed + 1;
      if (missed > 2) throw new Error(say.lost);
    }
  } catch (e) {
    job.set(null);
    note.set(why(e));
  }
}
async function stop() {
  const id = job()?.id;
  job.set(null);
  try {
    // waiting still, or running: the one that does not apply changes nothing
    await ask('/queue', { delete: [id] });
    await ask('/interrupt', { prompt_id: id });
  } catch (e) {
    note.set(why(e));
  }
}
async function add(m: Made) {
  const { path } = moga();
  const tag = kindOf(m.filename);
  if (!path) return note.set(say.open);
  if (!tag || adding()) return;
  adding.set(true);
  note.set('');
  try {
    const { src } = await call<{ src: string }>('bring_media', { url: fileUrl(base(), m), name: m.filename });
    const film = (await call<{ tree: { root: El[] } }>('read_tsx', { path })).tree.root[0]!;
    const number = (v: string | undefined, none: number) => Number(v?.replace(/^\{|\}$/g, '')) || none;
    const [w, h] = [number(film.attrs.width, 1920), number(film.attrs.height, 1080)];
    const ids = (el: El): string[] => [el.id, ...el.children.flatMap(ids)];
    const taken = new Set(ids(film));
    let id = 'comfy';
    for (let k = 2; taken.has(id); k++) id = `comfy-${k}`;
    const attrs = { src: JSON.stringify(src), x: `{${w / 2}}`, y: `{${h / 2}}`, w: `{${w}}`, h: `{${h}}`, fit: '"contain"' };
    await call('edit_tsx', { path, edit: { edit: 'add', parent: film.id, at: film.children.length, element: { id, tag, attrs } } });
  } catch (e) {
    note.set(why(e));
  }
  adding.set(false);
}

function Key(props: { label: string; strong?: boolean; press: () => void }) {
  return (
    <View
      class={`h-9 items-center justify-center rounded-full px-4 ${props.strong ? 'bg-primary' : 'bg-secondary'}`}
      role="button"
      accessibilityLabel={props.label}
      focusable
      onPress={props.press}
    >
      <Text class={`text-sm ${props.strong ? 'text-primary-foreground' : 'text-foreground'}`}>{props.label}</Text>
    </View>
  );
}
const FIELD = 'rounded-lg bg-surface-container-high px-3 py-2 text-sm text-foreground';

export default function ComfyUI() {
  return (
    <Scroll class="flex-1" contentClass="gap-4 p-3">
      <View class="flex-row items-center gap-2">
        <Input class={`flex-1 ${FIELD}`} value={at()} onChange={({ value }) => at.set(value)} accessibilityLabel={say.at} />
        <Key label={say.join} press={() => void join()} />
      </View>
      <If when={list()}>
        {(all) => (
          <If when={all().length} else={<Text class="text-sm text-muted-foreground">{say.none}</Text>}>
            <View class="gap-1">
              <Text class="text-sm text-muted-foreground">{say.pick}</Text>
              <Each of={all().slice(0, 8)} key={(r) => r.id}>
                {(r) => (
                  <View
                    class={`rounded-lg px-3 py-2 ${chosen()?.id === r().id ? 'bg-primary' : 'bg-secondary'}`}
                    role="button"
                    accessibilityLabel={r().name}
                    focusable
                    onPress={() => choose(r())}
                  >
                    <Text class={`text-sm ${chosen()?.id === r().id ? 'text-primary-foreground' : 'text-foreground'}`}>{r().name}</Text>
                  </View>
                )}
              </Each>
            </View>
          </If>
        )}
      </If>
      <If when={chosen()}>
        {(run) => (
          <View class="gap-3">
            <Each of={texts(run().graph)} key={(t) => `${run().id} ${t.node}.${t.name}`}>
              {(t) => (
                <View class="gap-1">
                  <Text class="text-sm text-muted-foreground">{t().title}</Text>
                  <Input
                    class={`h-20 ${FIELD}`}
                    multiline
                    value={words()[`${t().node}.${t().name}`] ?? ''}
                    onChange={({ value }) => words.set({ ...words(), [`${t().node}.${t().name}`]: value })}
                    accessibilityLabel={t().title}
                  />
                </View>
              )}
            </Each>
            <If when={job()} else={<Key strong label={say.go} press={() => void go()} />}>
              {(j) => (
                <View class="flex-row items-center justify-between">
                  <Text class="text-sm text-foreground">{say.wait(j().seconds)}</Text>
                  <Key label={say.stop} press={() => void stop()} />
                </View>
              )}
            </If>
          </View>
        )}
      </If>
      <Each of={made().filter((m) => kindOf(m.filename))} key={(m) => `${m.subfolder}/${m.filename}`}>
        {(m) => (
          <View class="gap-2">
            <If when={kindOf(m().filename) === 'Image'} else={<Text class="text-sm text-foreground">{m().filename}</Text>}>
              <Image class="rounded-lg object-contain" style={{ height: 200 }} src={shown()[m().subfolder + m().filename]} accessibilityLabel={m().filename} />
            </If>
            <Key strong label={adding() ? say.adding : say.add} press={() => void add(m())} />
          </View>
        )}
      </Each>
      <If when={note()}>
        <Text class="text-sm text-destructive">{note()}</Text>
      </If>
    </Scroll>
  );
}
