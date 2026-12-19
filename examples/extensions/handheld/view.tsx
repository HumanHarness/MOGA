// Makes the selected camera or layer move as if a person held it. The sway is written as ordinary keyframes in one edit,
// so it can be changed by hand afterwards, works in every export, and one undo takes it back.
import { Canvas, computed, locale, signal, Storage, Text, View } from 'nsh';
import { Slider } from 'nsh/base';
import { call, moga } from '@moga/extension';
import { closer, keys, read, source, sway, type Look, type Sway } from './shake';

type El = { id: string; tag: string; attrs: Record<string, string>; children: El[] };
type Target = { name: string; width: number; tall: number; seconds: number; turn: 'roll' | 'rotate'; attrs: Record<string, string> };

const zh = String(locale()).startsWith('zh');
const say = zh
  ? {
      none: '先选中一个镜头或图层。',
      add: '加上晃动',
      change: '更新晃动',
      remove: '去掉晃动',
      amount: '幅度',
      speed: '快慢',
      again: '换一种',
      busy: '它已经有自己的动画，不会覆盖。',
      looks: ['呼吸', '手持', '奔跑'],
    }
  : {
      none: 'Select a camera or a layer first.',
      add: 'Add the sway',
      change: 'Update it',
      remove: 'Remove it',
      amount: 'Amount',
      speed: 'Speed',
      again: 'Another take',
      busy: 'It is animated already. That is left alone.',
      looks: ['Breath', 'Handheld', 'Run'],
    };
const LOOKS = [
  { amount: 0.5, speed: 0.5 },
  { amount: 1.6, speed: 1 },
  { amount: 4, speed: 2.2 },
];

/** The element of that id, however deep. */
const inside = (el: El | undefined, id: string): El | undefined =>
  el?.children.find((c) => c.id === id) ?? el?.children.map((c) => inside(c, id)).find(Boolean);

const look = signal<Look>({ ...LOOKS[1]!, seed: 1 });
const target = signal<Target | null>(null);
const note = signal('');
/** What this extension wrote, by element: where it stood before and the keyframes, to know them again. */
const wrote = signal<Record<string, { base: Sway; x: string; zoom?: number }>>({});
void Storage.getItem('wrote').then((v) => v && wrote.set(JSON.parse(v)));

const here = () => `${moga().path} ${moga().element}`;
const numbers = (text: string | undefined) => JSON.stringify(read(text, 0));
/** Where the element stands without the sway, and whether the sway there is ours. */
const stands = computed<{ base: Sway; zoom?: number; ours: boolean } | null>(() => {
  const t = target();
  if (!t) return null;
  const mine = wrote()[here()];
  if (mine && numbers(t.attrs.x) === numbers(mine.x)) return { base: mine.base, zoom: mine.zoom, ours: true };
  const [x, y, turn] = [read(t.attrs.x, 0), read(t.attrs.y, 0), read(t.attrs[t.turn], 0)];
  if (x?.length !== 1 || y?.length !== 1 || turn?.length !== 1) return null;
  // a camera also goes in a little, so the picture's edges stay out of sight; not when its zoom is animated
  const zoom = t.turn === 'roll' ? read(t.attrs.zoom, 1) : null;
  return { base: { x: x[0]!.value, y: y[0]!.value, turn: turn[0]!.value }, zoom: zoom?.length === 1 ? zoom[0]!.value : undefined, ours: false };
});

async function find(path: string | null, element: string | null) {
  const asked = `${path} ${element}`;
  let found: Target | null = null;
  if (path && element) {
    const { tree } = await call<{ tree: { root: El[] } }>('read_tsx', { path });
    const film = tree.root[0]!;
    const at = element.split('/').reduce<El | undefined>(inside, film);
    const number = (v: string | undefined) => Number(v?.replace(/^\{|\}$/g, ''));
    if (at && ('x' in at.attrs || at.tag === 'Camera' || at.tag === 'Layer' || at.tag === 'Group'))
      found = {
        name: at.id,
        width: number(film.attrs.width) || 1920,
        tall: (number(film.attrs.height) || 1080) / (number(film.attrs.width) || 1920),
        seconds: number(at.attrs.duration) || number(film.attrs.duration) || 5,
        turn: at.tag === 'Camera' ? 'roll' : 'rotate',
        attrs: at.attrs,
      };
  }
  // another was selected meanwhile
  if (asked === here()) target.set(found);
}

async function write(on: boolean) {
  const [t, s, key] = [target(), stands(), here()];
  const { path, element } = moga();
  if (!t || !s) return;
  const k = keys(look(), s.base, t.width, t.seconds);
  const value = on ? { x: source(k.x), y: source(k.y), turn: source(k.turn) } : { x: `{${s.base.x}}`, y: `{${s.base.y}}`, turn: `{${s.base.turn}}` };
  const sets = [
    { element, attr: 'x', value: value.x },
    { element, attr: 'y', value: value.y },
    { element, attr: t.turn, value: value.turn },
    ...(s.zoom === undefined ? [] : [{ element, attr: 'zoom', value: `{${on ? Number((s.zoom * closer(look(), t.seconds, t.tall)).toFixed(3)) : s.zoom}}` }]),
  ];
  try {
    await call('set_tsx_attrs', { path, sets });
    note.set('');
    const { [key]: _, ...others } = wrote();
    wrote.set(on ? { ...others, [key]: { base: s.base, x: value.x, zoom: s.zoom } } : others);
    await Storage.setItem('wrote', JSON.stringify(wrote()));
  } catch (e) {
    note.set((e as Error).message);
  }
  await find(path, element);
}

/** The path the picture takes, the frame where it is at the playhead. */
function Picture() {
  return (
    <Canvas
      class="rounded-lg bg-surface-container-high"
      style={{ height: 180 }}
      draw={(c, size) => {
        const t = target();
        const [w, h] = [size.width * 0.62, size.width * 0.62 * 0.5625];
        const at = (s: Sway) => ({ x: size.width / 2 + s.x * size.width * 4, y: size.height / 2 + s.y * size.width * 4 });
        const dark = moga().theme === 'dark';
        c.strokeStyle = dark ? '#8ea2ff' : '#4257b2';
        c.lineWidth = 1.5;
        c.globalAlpha = 0.55;
        c.beginPath();
        const seconds = t?.seconds ?? 5;
        for (let k = 0; k <= 240; k++) {
          const p = at(sway(look(), (k / 240) * seconds));
          if (k) c.lineTo(p.x, p.y);
          else c.moveTo(p.x, p.y);
        }
        c.stroke();
        c.globalAlpha = 1;
        const now = sway(look(), Math.min(moga().playhead, seconds));
        const p = at(now);
        c.save();
        c.translate(p.x, p.y);
        c.rotate((now.turn * Math.PI) / 180);
        c.strokeStyle = dark ? '#ffffff' : '#1b1b21';
        c.lineWidth = 2;
        c.strokeRect(-w / 2, -h / 2, w, h);
        c.restore();
      }}
    />
  );
}

function Key(props: { label: string; on?: boolean; strong?: boolean; press: () => void }) {
  return (
    <View
      class={`h-8 flex-1 items-center justify-center rounded-full ${props.strong || props.on ? 'bg-primary' : 'bg-secondary'}`}
      role="button"
      accessibilityLabel={props.label}
      focusable
      onPress={props.press}
    >
      <Text class={`text-sm ${props.strong || props.on ? 'text-primary-foreground' : 'text-foreground'}`}>{props.label}</Text>
    </View>
  );
}
function Turn(props: { label: string; value: number; min: number; max: number; set: (v: number) => void }) {
  return (
    <View class="gap-1">
      <View class="flex-row justify-between">
        <Text class="text-sm text-muted-foreground">{props.label}</Text>
        <Text class="text-sm text-foreground">{props.value.toFixed(1)}</Text>
      </View>
      <Slider
        trackClass="h-6 justify-center"
        indicatorClass="h-1 rounded-full bg-secondary"
        rangeClass="h-1 rounded-full bg-primary"
        thumbClass="size-4 rounded-full bg-primary"
        min={props.min}
        max={props.max}
        step={0.1}
        value={props.value}
        accessibilityLabel={props.label}
        onChange={({ value }) => props.set(Number(value))}
      />
    </View>
  );
}
/** Looks the element up each time another is picked, or the Studio says where it is again. */
function Follow(props: { path: string | null; element: string | null }) {
  void Promise.resolve().then(() => find(props.path, props.element));
  return <View class="absolute" />;
}

export default function Handheld() {
  const is = (k: number) => LOOKS[k]!.amount === look().amount && LOOKS[k]!.speed === look().speed;
  return (
    <View class="flex-1 gap-4 p-3">
      <Each of={[{ path: moga().path, element: moga().element }]} key={(m) => `${m.path} ${m.element}`}>
        {(m) => <Follow path={m().path} element={m().element} />}
      </Each>
      <Text class="text-base text-foreground">{target()?.name ?? say.none}</Text>
      <Picture />
      <View class="flex-row gap-2">
        <Each of={LOOKS.map((_, k) => k)} key={(k) => String(k)}>
          {(k) => <Key label={say.looks[k()]!} on={is(k())} press={() => look.set({ ...look(), ...LOOKS[k()]! })} />}
        </Each>
      </View>
      <Turn label={say.amount} min={0.1} max={6} value={look().amount} set={(amount) => look.set({ ...look(), amount })} />
      <Turn label={say.speed} min={0.2} max={2.5} value={look().speed} set={(speed) => look.set({ ...look(), speed })} />
      <View class="flex-row">
        <Key label={say.again} press={() => look.set({ ...look(), seed: look().seed + 1 })} />
      </View>
      <If when={target()}>
        <If when={stands()} else={<Text class="text-sm text-muted-foreground">{say.busy}</Text>}>
          {(s) => (
            <View class="flex-row gap-2">
              <Key strong label={s().ours ? say.change : say.add} press={() => void write(true)} />
              <If when={s().ours}>
                <Key label={say.remove} press={() => void write(false)} />
              </If>
            </View>
          )}
        </If>
      </If>
      <If when={note()}>
        <Text class="text-sm text-destructive">{note()}</Text>
      </If>
    </View>
  );
}
