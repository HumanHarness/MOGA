// Draw a speed curve and put it on the selected element's keyframes: all of them, one attribute, or one segment. Curves
// worth keeping are kept for every project. Applying is one edit, and one undo takes it back.
import { Canvas, computed, locale, signal, Storage, Text, View, type GestureResponderEvent } from 'nsh';
import { call, moga } from '@moga/extension';
import { curveOf, eased, progress, segments, stops, written, type Bez } from './curves';

type El = { id: string; tag: string; attrs: Record<string, string>; children: El[] };
type Target = { name: string; attrs: Record<string, string> };

const zh = String(locale()).startsWith('zh');
const say = zh
  ? {
      none: '先选中一个有关键帧的元素。',
      still: '它还没有能换曲线的关键帧。',
      all: '全部',
      apply: '应用曲线',
      keep: '收藏这条',
      drop: '取消收藏',
      done: (n: number) => `已应用到 ${n} 段`,
      mine: '我的',
      plot: '速度曲线，拖动两个圆点',
      names: ['柔和', '急停', '蓄力', '回弹', '预备'],
    }
  : {
      none: 'Select an element with keyframes first.',
      still: 'It has no keyframes a curve can go on.',
      all: 'All',
      apply: 'Apply the curve',
      keep: 'Keep this one',
      drop: 'Forget this one',
      done: (n: number) => `Applied to ${n} segment${n === 1 ? '' : 's'}`,
      mine: 'Mine',
      plot: 'Speed curve, drag its two dots',
      names: ['Soft', 'Brake', 'Build up', 'Overshoot', 'Wind up'],
    };
const READY: Bez[] = [
  [0.42, 0, 0.58, 1],
  [0.05, 0.7, 0.1, 1],
  [0.5, 0, 0.9, 0.3],
  [0.34, 1.56, 0.64, 1],
  [0.36, -0.4, 0.4, 1],
];

const curve = signal<Bez>(READY[0]!);
const kept = signal<Bez[]>([]);
void Storage.getItem('kept').then((v) => v && kept.set(JSON.parse(v)));
const target = signal<Target | null>(null);
/** The attribute, or null for all of them, and the key its one segment ends at. */
const picked = signal<{ attr: string | null; key?: number }>({ attr: null });
const note = signal<{ text: string; bad?: boolean } | null>(null);

const tracks = computed(() =>
  Object.entries(target()?.attrs ?? {}).flatMap(([attr, source]) => {
    const all = stops(source);
    const keys = all ? segments(all) : [];
    return keys.length ? [{ attr, source, all: all!, keys }] : [];
  }),
);
const track = computed(() => tracks().find((t) => t.attr === picked().attr));

const inside = (el: El | undefined, id: string): El | undefined =>
  el?.children.find((c) => c.id === id) ?? el?.children.map((c) => inside(c, id)).find(Boolean);
async function find(path: string | null, element: string | null) {
  let found: Target | null = null;
  if (path && element) {
    const { tree } = await call<{ tree: { root: El[] } }>('read_tsx', { path });
    const at = element.split('/').reduce<El | undefined>(inside, tree.root[0]);
    if (at) found = { name: at.id, attrs: at.attrs };
  }
  // another was selected meanwhile
  if (path === moga().path && element === moga().element) target.set(found);
}
async function apply() {
  const { path, element } = moga();
  const { attr, key } = picked();
  // as the file is now: the person may have moved a key since it was read
  await find(path, element);
  const on = tracks().filter((t) => attr === null || t.attr === attr);
  const sets = on.flatMap((t) => {
    const value = eased(t.source, curve(), key);
    return value ? [{ element, attr: t.attr, value }] : [];
  });
  if (!sets.length) return note.set({ text: say.still, bad: true });
  try {
    await call('set_tsx_attrs', { path, sets });
    note.set({ text: say.done(key === undefined ? on.reduce((n, t) => n + t.keys.length, 0) : 1) });
  } catch (e) {
    note.set({ text: (e as Error).message, bad: true });
  }
  await find(path, element);
}
const same = (a: Bez, b: Bez) => written(a) === written(b);
function keep() {
  const now = curve();
  kept.set(kept().some((k) => same(k, now)) ? kept().filter((k) => !same(k, now)) : [...kept(), now]);
  void Storage.setItem('kept', JSON.stringify(kept()));
}
function choose(attr: string | null, key?: number) {
  picked.set({ attr, key });
  note.set(null);
  // what the segment has now, to start from
  const has = key === undefined ? null : curveOf(track()?.all[key]);
  if (has) curve.set(has);
}

const HEIGHT = 220;
/** The plot's square part is 0 to 1; a curve may swing past both ends by LOW. */
const [SIDE, LOW] = [20, 0.5];
/** The curve with its two handles, and above it where a thing is at even steps of time: far apart is fast. */
function Plot() {
  let width = 1;
  let held = 0;
  const tall = HEIGHT - 56;
  const x = (u: number) => SIDE + u * (width - 2 * SIDE);
  const y = (v: number) => 46 + ((1 + LOW - v) / (1 + 2 * LOW)) * tall;
  const move = (e: GestureResponderEvent) => {
    const next: Bez = [...curve()];
    next[held] = Math.min(1, Math.max(0, (e.locationX - SIDE) / (width - 2 * SIDE)));
    next[held + 1] = Math.min(1 + LOW, Math.max(-LOW, 1 + LOW - ((e.locationY - 46) / tall) * (1 + 2 * LOW)));
    curve.set(next.map((n) => Number(n.toFixed(3))) as Bez);
  };
  return (
    <View
      class="rounded-lg bg-surface-container-high"
      style={{ height: HEIGHT }}
      accessibilityLabel={say.plot}
      onStartShouldSetResponder={() => true}
      onResponderGrant={(e: GestureResponderEvent) => {
        const [x1, y1, x2, y2] = curve();
        const far = (a: number, b: number) => Math.hypot(e.locationX - x(a), e.locationY - y(b));
        held = far(x1, y1) <= far(x2, y2) ? 0 : 2;
        note.set(null);
        move(e);
      }}
      onResponderMove={move}
    >
      <Canvas
        class="flex-1"
        draw={(c, size) => {
          width = size.width;
          const dark = moga().theme === 'dark';
          const [ink, strong] = dark ? ['#c6c6d0', '#8ea2ff'] : ['#5a5a66', '#4257b2'];
          const b = curve();
          const line = (color: string, thick: number, points: [number, number][]) => {
            c.strokeStyle = color;
            c.lineWidth = thick;
            c.beginPath();
            points.forEach(([a, d], k) => (k ? c.lineTo(a, d) : c.moveTo(a, d)));
            c.stroke();
          };
          const dot = (a: number, d: number, r: number) => {
            c.beginPath();
            c.arc(a, d, r, 0, Math.PI * 2);
            c.fill();
          };
          c.globalAlpha = 0.3;
          for (const v of [0, 1])
            line(ink, 1, [
              [x(0), y(v)],
              [x(1), y(v)],
            ]);
          // it travels the middle of the width, so one that swings past stays in the picture
          c.fillStyle = strong;
          for (let k = 0; k <= 16; k++) {
            c.globalAlpha = k === 16 ? 1 : 0.15 + 0.03 * k;
            dot(x(0.2 + 0.6 * progress(b, k / 16)), 22, 6);
          }
          c.globalAlpha = 1;
          line(ink, 1.5, [
            [x(0), y(0)],
            [x(b[0]), y(b[1])],
          ]);
          line(ink, 1.5, [
            [x(1), y(1)],
            [x(b[2]), y(b[3])],
          ]);
          line(
            strong,
            3,
            Array.from({ length: 65 }, (_, k) => [x(k / 64), y(progress(b, k / 64))]),
          );
          c.fillStyle = strong;
          dot(x(b[0]), y(b[1]), 7);
          dot(x(b[2]), y(b[3]), 7);
        }}
      />
    </View>
  );
}
/** A curve small enough to choose by its shape. */
function Small(props: { curve: Bez; label: string }) {
  const on = () => same(props.curve, curve());
  return (
    <View class="w-16 items-center gap-1" role="button" accessibilityLabel={props.label} focusable onPress={() => curve.set(props.curve)}>
      <Canvas
        class={`rounded-md ${on() ? 'bg-primary' : 'bg-secondary'}`}
        style={{ width: 64, height: 44 }}
        draw={(c) => {
          c.strokeStyle = on() === (moga().theme === 'dark') ? '#1b1b21' : on() ? '#ffffff' : moga().theme === 'dark' ? '#ffffff' : '#1b1b21';
          c.lineWidth = 2;
          c.beginPath();
          for (let k = 0; k <= 24; k++) {
            const [a, d] = [10 + (k / 24) * 44, 32 - progress(props.curve, k / 24) * 20];
            if (k) c.lineTo(a, d);
            else c.moveTo(a, d);
          }
          c.stroke();
        }}
      />
      <Text class="text-xs text-muted-foreground">{props.label}</Text>
    </View>
  );
}
function Chip(props: { label: string; on?: boolean; press: () => void }) {
  return (
    <View
      class={`h-8 items-center justify-center rounded-full px-3 ${props.on ? 'bg-primary' : 'bg-secondary'}`}
      role="button"
      accessibilityLabel={props.label}
      focusable
      onPress={props.press}
    >
      <Text class={`text-sm ${props.on ? 'text-primary-foreground' : 'text-foreground'}`}>{props.label}</Text>
    </View>
  );
}
/** Looks the element up each time another is picked. */
function Follow(props: { path: string | null; element: string | null }) {
  void Promise.resolve().then(() => {
    picked.set({ attr: null });
    note.set(null);
    return find(props.path, props.element);
  });
  return <View class="absolute" />;
}
const short = (t: number) => String(Number(t.toFixed(2)));

export default function Ease() {
  return (
    <View class="flex-1 gap-4 p-3">
      <Each of={[{ path: moga().path, element: moga().element }]} key={(m) => `${m.path} ${m.element}`}>
        {(m) => <Follow path={m().path} element={m().element} />}
      </Each>
      <Text class="text-base text-foreground">{target()?.name ?? say.none}</Text>
      <Plot />
      <View class="flex-row flex-wrap gap-2">
        <Each of={READY.map((b, k) => ({ b, label: say.names[k]! }))} key={(r) => written(r.b)}>
          {(r) => <Small curve={r().b} label={r().label} />}
        </Each>
        <Each of={kept().map((b, k) => ({ b, label: `${say.mine} ${k + 1}` }))} key={(r) => written(r.b)}>
          {(r) => <Small curve={r().b} label={r().label} />}
        </Each>
      </View>
      <View class="h-8 flex-row">
        <If when={!READY.some((b) => same(b, curve()))}>
          <Chip label={kept().some((k) => same(k, curve())) ? say.drop : say.keep} press={keep} />
        </If>
      </View>
      <If when={target()}>
        <If when={tracks().length} else={<Text class="text-sm text-muted-foreground">{say.still}</Text>}>
          <View class="gap-2">
            <View class="flex-row flex-wrap gap-2">
              <Chip label={say.all} on={picked().attr === null} press={() => choose(null)} />
              <Each of={tracks()} key={(t) => t.attr}>
                {(t) => <Chip label={t().attr} on={picked().attr === t().attr} press={() => choose(t().attr)} />}
              </Each>
            </View>
            <If when={track()}>
              {(t) => (
                <View class="flex-row flex-wrap gap-2">
                  <Chip label={say.all} on={picked().key === undefined} press={() => choose(t().attr)} />
                  <Each of={t().keys} key={String}>
                    {(k) => (
                      <Chip
                        label={`${short(t().all[k() - 1]!.at)}–${short(t().all[k()]!.at)} s`}
                        on={picked().key === k()}
                        press={() => choose(t().attr, k())}
                      />
                    )}
                  </Each>
                </View>
              )}
            </If>
            <View
              class="h-9 items-center justify-center rounded-full bg-primary"
              role="button"
              accessibilityLabel={say.apply}
              focusable
              onPress={() => void apply()}
            >
              <Text class="text-sm text-primary-foreground">{say.apply}</Text>
            </View>
          </View>
        </If>
      </If>
      <If when={note()}>{(n) => <Text class={`text-sm ${n().bad ? 'text-destructive' : 'text-muted-foreground'}`}>{n().text}</Text>}</If>
    </View>
  );
}
