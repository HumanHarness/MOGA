// Adds northern lights to the composition as a render node of its own, seen live here first. It is one element in the
// file: one undo takes it away, and it goes on working where the extension is not installed.
import { locale, Shader, signal, Text, View } from 'nsh';
import { Slider } from 'nsh/base';
import { call, moga } from '@moga/extension';
import { attrs, NAMES, PREVIEW, read, source, type Look } from './node';

type El = { id: string; tag: string; attrs: Record<string, string>; children: El[] };

const zh = String(locale()).startsWith('zh');
const say = zh
  ? {
      add: '加到画面',
      open: '先打开一个合成。',
      height: '高度',
      flow: '流动',
      detail: '细节',
      glow: '亮度',
      held: '有关键帧',
      editing: '正在调整：',
      looks: ['极地', '紫夜', '余烬'],
    }
  : {
      add: 'Add to the picture',
      open: 'Open a composition first.',
      height: 'Height',
      flow: 'Flow',
      detail: 'Detail',
      glow: 'Glow',
      held: 'animated',
      editing: 'Adjusting: ',
      looks: ['Polar', 'Violet', 'Ember'],
    };
const COLORS = [
  { low: '#38f2a0', high: '#2f6bff' },
  { low: '#ff5fd2', high: '#5a3cff' },
  { low: '#ffb347', high: '#e0324b' },
];
const FIRST: Look = { height: 0.32, flow: 0.6, detail: 2.5, glow: 1.3, ...COLORS[0]! };
const RANGE = { height: [0.05, 1], flow: [0, 3], detail: [0.5, 8], glow: [0, 3] } as const;

const look = signal<Look>(FIRST);
/** The aurora that is selected, when one is, and its values the person animated: those are left alone. */
const chosen = signal<{ path: string; element: string; held: string[] } | null>(null);
const note = signal('');

/** The element of that id, however deep. */
const inside = (el: El | undefined, id: string): El | undefined =>
  el?.children.find((c) => c.id === id) ?? el?.children.map((c) => inside(c, id)).find(Boolean);
const tree = async (path: string) => (await call<{ tree: { root: El[] } }>('read_tsx', { path })).tree.root[0]!;
async function follow(path: string | null, element: string | null) {
  let found: { path: string; element: string; held: string[] } | null = null;
  if (path && element) {
    const at = element.split('/').reduce<El | undefined>(inside, await tree(path));
    if (at?.tag === 'Shader' && Object.values(NAMES).every((n) => n in at.attrs)) {
      const { look: has, held } = read(at.attrs, look());
      look.set(has);
      found = { path, element, held };
    }
  }
  if (path === moga().path && element === moga().element) chosen.set(found);
}

const doing = async (work: () => Promise<unknown>) => {
  try {
    await work();
    note.set('');
  } catch (e) {
    note.set((e as Error).message);
  }
};
const add = () =>
  doing(async () => {
    const { path } = moga();
    if (!path) return;
    const film = await tree(path);
    const number = (v: string | undefined, none: number) => Number(v?.replace(/^\{|\}$/g, '')) || none;
    const taken = new Set(film.children.map((c) => c.id));
    let id = 'aurora';
    for (let k = 2; taken.has(id); k++) id = `aurora-${k}`;
    const made = attrs(look(), number(film.attrs.width, 1920), number(film.attrs.height, 1080));
    // the first child is drawn first: behind everything
    await call('edit_tsx', { path, edit: { edit: 'add', parent: film.id, at: 0, element: { id, tag: 'Shader', attrs: made } } });
  });
/** Writes what changed to the aurora that is selected: at the end of a drag, so a drag is one undo. */
const write = (change: Partial<Look>) => {
  look.set({ ...look(), ...change });
  const at = chosen();
  const sets = Object.entries(change).flatMap(([k, v]) =>
    at && !at.held.includes(k) ? [{ element: at.element, attr: NAMES[k as keyof Look], value: source(v!) }] : [],
  );
  if (at && sets.length) void doing(() => call('set_tsx_attrs', { path: at.path, sets }));
};

function Key(props: { label: string; on?: boolean; press: () => void }) {
  return (
    <View
      class={`h-8 flex-1 items-center justify-center rounded-full ${props.on ? 'bg-primary' : 'bg-secondary'}`}
      role="button"
      accessibilityLabel={props.label}
      focusable
      onPress={props.press}
    >
      <Text class={`text-sm ${props.on ? 'text-primary-foreground' : 'text-foreground'}`}>{props.label}</Text>
    </View>
  );
}
function Follow(props: { path: string | null; element: string | null }) {
  void doing(() => follow(props.path, props.element));
  return <View class="absolute" />;
}

export default function Aurora() {
  return (
    <View class="flex-1 gap-4 p-3">
      <Each of={[{ path: moga().path, element: moga().element }]} key={(m) => `${m.path} ${m.element}`}>
        {(m) => <Follow path={m().path} element={m().element} />}
      </Each>
      <Shader
        class="overflow-hidden rounded-lg"
        style={{ height: 180 }}
        source={PREVIEW}
        uniforms={{ ...look() }}
        renderScale={0.5}
        onError={(e) => note.set(e.message)}
      />
      <View class="flex-row gap-2">
        <Each of={COLORS.map((_, k) => k)} key={(k) => String(k)}>
          {(k) => <Key label={say.looks[k()]!} on={look().low === COLORS[k()]!.low} press={() => write(COLORS[k()]!)} />}
        </Each>
      </View>
      <Each of={['height', 'flow', 'detail', 'glow'] as const} key={(k) => k}>
        {(k) => (
          <View class="gap-1">
            <View class="flex-row justify-between">
              <Text class="text-sm text-muted-foreground">{say[k()]}</Text>
              <Text class="text-sm text-foreground">{chosen()?.held.includes(k()) ? say.held : look()[k()].toFixed(2)}</Text>
            </View>
            <Slider
              trackClass="h-6 justify-center"
              indicatorClass="h-1 rounded-full bg-secondary"
              rangeClass="h-1 rounded-full bg-primary"
              thumbClass="size-4 rounded-full bg-primary"
              min={RANGE[k()][0]}
              max={RANGE[k()][1]}
              step={0.01}
              value={look()[k()]}
              accessibilityLabel={say[k()]}
              disabled={chosen()?.held.includes(k()) ?? false}
              onChange={({ value }) => look.set({ ...look(), [k()]: Number(value) })}
              onChangeEnd={({ value }) => write({ [k()]: Number(value) })}
            />
          </View>
        )}
      </Each>
      <If
        when={chosen()}
        else={
          <If when={moga().path} else={<Text class="text-sm text-muted-foreground">{say.open}</Text>}>
            <View class="flex-row">
              <Key on label={say.add} press={() => void add()} />
            </View>
          </If>
        }
      >
        {(c) => <Text class="text-sm text-muted-foreground">{say.editing + c().element}</Text>}
      </If>
      <If when={note()}>
        <Text class="text-sm text-destructive">{note()}</Text>
      </If>
    </View>
  );
}
