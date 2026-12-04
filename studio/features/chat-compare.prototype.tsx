// PROTOTYPE (throwaway, not for main): a reply's before/after shown in the chat panel itself, so the compact layout
// needs no 反馈与历史 or preview panel. Three variants, switched by the floating bar at the foot of the chat (or
// Storage `moga.prototype.chat-compare` = A | B | C):
//   A 聚合  the reply's changes grouped by logic (a few: each element; many: by the stretch of the film they are in),
//           one before/after per group, groups as chips over the frames
//   B 逐个  one element at a time, ‹ 3/43 › as 反馈与历史 goes through a step, its own stretch looping
//   C 汇总  one before/after for the whole turn, the changed stretches marked on the bar, jumped to from chips
// Every variant: 改前 / 对比 / 改后 (one side alone, or the wipe), and 全片 to watch the whole film from the start.
// Only one viewer is live at a time (the compare state is the app's one compare tab): the reply pressed, by default
// the newest reply that changed something.
import { computed, effect, signal, Storage, Text, View, type JSX } from 'nsh';
import { Button as Press } from 'nsh/base';
import { type Message, type Unit } from '../api';
import { playhead, playing, stamp, duration, timeline } from '../store';
import { IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { Icon } from '../ui/icon';
import { Slider } from '../ui/scrub';
import { Segmented } from '../ui/tabs';
import { bind, onScope, scoped } from '../scope';
import { CompareStage, loopOverride, pickLook, target } from './compare';
import { changedSpan, changes, focused, lastOf, TurnChanges, loadChanges, loopOf, openCompare, setLooping, unitIcon, unitName, unitWhat } from './review';

export type Variant = 'A' | 'B' | 'C';
const NAMES: Record<Variant, string> = { A: '聚合：按逻辑分组', B: '逐个：一处一处看', C: '汇总：整轮一次看' };
export const variant = scoped<Variant>('C');
onScope(
  (w) =>
    void Storage.getItem('moga.prototype.chat-compare').then((v) => {
      if (v === 'A' || v === 'B' || v === 'C') variant.of(w).set(v);
    }),
);
function setVariant(v: Variant) {
  variant.set(v);
  void Storage.setItem('moga.prototype.chat-compare', v);
  live.set(null);
}

/** The reply whose viewer is live. */
const live = scoped<string | null>(null);
/** 改前 / 对比 / 改后 */
const side = scoped<'before' | 'both' | 'after'>('both');
/** Watching the whole film from its start, rather than the changed stretch. */
const film = scoped(false);
/** Which group (A) is looked at. */
const group = scoped(0);

const keyOf = (a: string, b: string) => `${a}..${b}`;
const unitsOfTurn = (m: Message) => {
  const to = lastOf(m);
  return m.checkpoint && to ? (changes()[keyOf(m.checkpoint, to)]?.units ?? []) : [];
};
/** Where on the film a set of changes lies (the after side; the before side for what was removed). */
const spanOf = (us: Unit[]) => changedSpan(us, 'after') ?? changedSpan(us, 'before');
/** A stretch over (nearly) the whole film (the composition's own settings, a background) says nothing about where. */
const local = (s: { from: number; to: number } | null) => !!s && s.to - s.from < 0.8 * Math.max(duration(), 0.01);

type Group = { key: string; label: string; icon: ReturnType<typeof unitIcon>; units: Unit[]; span: { from: number; to: number } | null };
/** A: the logic that groups. A few changes (≤ 3): each element is its own group. More: by the stretch of the film they
 * are in (the nested composition, intro / team / …), the composition's own settings apart; in time order. */
function groupsOf(us: Unit[]): Group[] {
  const shown = us.filter((u) => u.kind !== 'file');
  if (shown.length <= 3) return shown.map((u) => ({ key: u.id, label: unitName(u), icon: unitIcon(u), units: [u], span: loopOf(u) ?? spanOf([u]) }));
  const by = new Map<string, Unit[]>();
  for (const u of shown) {
    const k = u.kind === 'composition' ? '' : (u.scene ?? (u.kind === 'scene' ? u.scene! : ''));
    by.set(k, [...(by.get(k) ?? []), u]);
  }
  return [...by.entries()]
    .map(([k, list]) => {
      const head = list.find((u) => u.kind === 'scene') ?? list[0]!;
      return { key: k || 'whole', label: k || '整体设置', icon: unitIcon(head), units: list, span: spanOf(list) };
    })
    .sort((a, b) => (a.span?.from ?? -1) - (b.span?.from ?? -1));
}

/** Opens the turn's change in the app's one compare tab, without 反馈与历史 coming up. */
function show(m: Message, unit?: Unit) {
  const to = lastOf(m);
  if (!m.checkpoint || !to) return;
  live.set(m.id);
  const composition = unit?.composition ?? unitsOfTurn(m).find((u) => u.composition)?.composition;
  openCompare({ from: m.checkpoint, to, title: m.text.slice(0, 16), unit, composition, instead: true, quiet: true });
  applySide();
}
function applySide() {
  const s = side();
  pickLook(s === 'both' ? 'wipe' : s);
}
function loopOn(span: { from: number; to: number } | null) {
  film.set(false);
  loopOverride.set(span ? { from: span.from, to: Math.max(span.to, span.from + 1.2) } : null);
  setLooping(true);
  if (span) {
    playhead.set(span.from);
    playing.set(true);
  }
}
function watchFilm(on: boolean, m: Message, back: () => void) {
  film.set(on);
  if (!on) return back();
  show(m);
  loopOverride.set(null);
  setLooping(false);
  playhead.set(0);
  playing.set(true);
}

/** The bar under the frames: play, the playhead over the whole film, the changed stretches marked over it. */
function Bar(props: { marks: { from: number; to: number; on?: boolean }[] }) {
  const end = () => Math.max(duration() - 1 / 30, 0.01);
  return (
    <View class="flex-row items-center gap-(--space-3)">
      <IconButton
        icon={playing() ? 'pause' : 'play'}
        label={playing() ? '暂停' : '播放'}
        variant="tonal"
        size="sm"
        onPress={() => playing.set(!playing())}
        testID="chat-compare-play"
      />
      <View class="min-w-0 flex-1 gap-(--space-1)">
        {/* where the turn changed the film */}
        <View class="relative h-1.5 overflow-hidden rounded-(--radius-full) bg-surface-container-highest">
          {props.marks.map((s) => (
            <View
              class={`absolute top-0 h-1.5 rounded-(--radius-full) ${s.on ? 'bg-primary' : 'bg-tertiary'}`}
              style={{ left: `${(s.from / end()) * 100}%`, width: `${Math.max(1, ((s.to - s.from) / end()) * 100)}%`, opacity: s.on ? 1 : 0.55 }}
            />
          ))}
        </View>
        <Slider
          value={Math.min(playhead(), end())}
          min={0}
          max={end()}
          step={1 / 30}
          onStart={() => playing.set(false)}
          onChange={(t) => playhead.set(Math.round(t * 30) / 30)}
          label="时间"
          text={stamp(playhead())}
          testID="chat-compare-bar"
        />
      </View>
    </View>
  );
}

/** The frames and the controls every variant shares. */
function Viewer(props: { m: Message; head?: JSX.Element; marks: { from: number; to: number; on?: boolean }[]; back: () => void; foot?: JSX.Element }) {
  const width = signal(0);
  const room = computed(() => {
    const aw = timeline()?.width ?? 16,
      ah = timeline()?.height ?? 9;
    return { width: width(), height: Math.round((width() * ah) / aw) + 24 };
  });
  return (
    <View class="gap-(--space-3) rounded-(--radius-lg) bg-surface-container-low p-(--space-3)" testID={`chat-compare-${props.m.id}`}>
      {props.head}
      <View class="self-stretch" onLayout={bind((e) => width.set(e.bounds.size.width))}>
        <If when={width() > 0 && target()}>
          <View class="items-center justify-center overflow-hidden rounded-(--radius-sm)" style={{ height: room().height - 24 }}>
            <CompareStage room={room()} />
          </View>
        </If>
      </View>
      <Bar marks={film() ? props.marks.map((s) => ({ ...s, on: false })) : props.marks} />
      <View class="flex-row flex-wrap items-center gap-(--space-2)">
        <Segmented
          value={side()}
          items={[
            { value: 'before', label: '改前' },
            { value: 'both', label: '对比' },
            { value: 'after', label: '改后' },
          ]}
          onChange={(v) => {
            side.set(v);
            applySide();
          }}
          testID="chat-compare-side"
        />
        <View class="flex-1" />
        <Chip label="全片" icon="film" selected={film()} onPress={() => watchFilm(!film(), props.m, props.back)} testID="chat-compare-film" />
      </View>
      {props.foot}
    </View>
  );
}

/** A: groups as chips; the group picked loops its stretch, its elements listed under the frames. */
function Grouped(props: { m: Message; units: Unit[] }) {
  const gs = computed(() => groupsOf(props.units));
  const pick = (k: number) => {
    group.set(k);
    const g = gs()[k];
    if (!g) return;
    // one element: looked at alone (only it changes on the before side); a group: the whole film, its stretch looped
    show(props.m, g.units.length === 1 ? g.units[0] : undefined);
    loopOn(g.span);
  };
  const g = () => gs()[group()] ?? gs()[0];
  return (
    <Viewer
      m={props.m}
      back={() => pick(group())}
      marks={gs().flatMap((x, k) => (x.span && (local(x.span) || k === group()) ? [{ ...x.span, on: k === group() }] : []))}
      head={
        <View class="gap-(--space-2)">
          <Text class="tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground">
            {gs().length < props.units.length ? `${props.units.length} 处改动，按段落分成 ${gs().length} 组` : `${props.units.length} 处改动`}
          </Text>
          <View class="flex-row flex-wrap gap-(--space-2)">
            {gs().map((x, k) => (
              <Chip
                label={x.label}
                icon={x.icon}
                count={x.units.length > 1 ? String(x.units.length) : undefined}
                selected={!film() && k === group()}
                onPress={() => pick(k)}
                testID={`chat-compare-group-${x.key}`}
              />
            ))}
          </View>
        </View>
      }
      foot={
        <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" numberOfLines={2}>
          {film()
            ? '全片：从头播放改后的整支片子'
            : `${g()?.label ?? ''} · ${(g()?.units ?? [])
                .slice(0, 6)
                .map((u) => (u.kind === 'layer' ? `${unitName(u)} ${unitWhat(u)}` : unitWhat(u)))
                .join(
                  '、',
                )}${(g()?.units.length ?? 0) > 6 ? ` 等 ${g()!.units.length} 处` : ''}${g()?.span ? ` · ${stamp(g()!.span!.from)}–${stamp(g()!.span!.to)} 循环` : ''}`}
        </Text>
      }
    />
  );
}

/** B: one element at a time, as 反馈与历史 goes through a step. */
function OneByOne(props: { m: Message; units: Unit[] }) {
  const list = computed(() => props.units.filter((u) => u.kind === 'layer' || u.kind === 'scene'));
  const k = computed(() =>
    Math.max(
      0,
      list().findIndex((u) => u.id === focused()),
    ),
  );
  const go = (i: number) => {
    const u = list()[(i + list().length) % list().length];
    if (!u) return;
    loopOverride.set(undefined);
    film.set(false);
    show(props.m, u);
    setLooping(true);
    const l = loopOf(u);
    if (l) {
      playhead.set(l.from);
      playing.set(true);
    }
  };
  const u = () => list()[k()];
  return (
    <Viewer
      m={props.m}
      back={() => go(k())}
      marks={list().flatMap((x) => {
        const s = loopOf(x);
        return s ? [{ ...s, on: x.id === u()?.id }] : [];
      })}
      head={
        <View class="flex-row items-center gap-(--space-2)">
          <IconButton icon="chevron-left" label="上一处" size="sm" onPress={() => go(k() - 1)} testID="chat-compare-prev" />
          <Text class="tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground">
            {`${k() + 1}/${list().length}`}
          </Text>
          <IconButton icon="chevron-right" label="下一处" size="sm" onPress={() => go(k() + 1)} testID="chat-compare-next" />
          <View class="shrink-0">
            <Icon name={u() ? unitIcon(u()!) : 'box'} size={16} tone="muted-foreground" />
          </View>
          <Text class="min-w-0 flex-1 truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-foreground">
            {u() ? `${unitName(u()!)} · ${[u()!.scene && u()!.kind === 'layer' ? u()!.scene : '', unitWhat(u()!)].filter(Boolean).join(' · ')}` : ''}
          </Text>
        </View>
      }
    />
  );
}

/** C: the whole turn at once; the changed stretches marked on the bar, chips jump to each. */
function Summary(props: { m: Message; units: Unit[] }) {
  const gs = computed(() => groupsOf(props.units));
  const all = computed(() => spanOf(props.units));
  // the reel: only the stretches the turn changed, one after another (merged where they touch), the rest skipped
  const reel = computed(() => {
    const ss = gs()
      .map((x) => x.span)
      .filter(local)
      .map((x) => ({ from: x!.from, to: Math.max(x!.to, x!.from + 1.2) }))
      .sort((a, b) => a.from - b.from);
    const out: { from: number; to: number }[] = [];
    for (const x of ss) {
      const last = out[out.length - 1];
      if (last && x.from <= last.to + 0.3) last.to = Math.max(last.to, x.to);
      else out.push({ ...x });
    }
    return out;
  });
  effect(() => {
    const t = playhead();
    if (film() || !playing() || live() !== props.m.id) return;
    const r = reel();
    if (!r.length || r.some((x) => t >= x.from - 0.05 && t < x.to)) return;
    const next = r.find((x) => x.from > t) ?? r[0]!;
    playing.set(false);
    playhead.set(next.from);
    queueMicrotask(bind(() => playing.set(true)));
  });
  const jump = (s: { from: number; to: number } | null) => {
    film.set(false);
    loopOverride.set(null);
    setLooping(false);
    if (s) playhead.set(s.from);
    playing.set(true);
  };
  return (
    <Viewer
      m={props.m}
      back={() => {
        show(props.m);
        jump(all());
      }}
      marks={reel().map((x) => ({ ...x, on: playhead() >= x.from && playhead() <= x.to }))}
      head={
        <View class="flex-row items-center gap-(--space-2)">
          <Icon name="git-compare" size={16} tone="primary" />
          <Text class="tabular-nums min-w-0 flex-1 text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-foreground">
            {`这一轮的前后 · ${props.units.length} 处改动 · 只播改到的 ${reel().length} 段`}
          </Text>
        </View>
      }
      foot={
        <View class="flex-row flex-wrap gap-(--space-2)">
          {gs().map((x) => (
            <Chip
              size="sm"
              label={x.label}
              icon={x.icon}
              count={x.units.length > 1 ? String(x.units.length) : undefined}
              selected={!film() && local(x.span) && playhead() >= x.span!.from && playhead() <= x.span!.to}
              onPress={() => jump(x.span)}
              testID={`chat-compare-jump-${x.key}`}
            />
          ))}
        </View>
      }
    />
  );
}

/** Under a reply that changed the project: its before/after in the chat (the variant picked), then the list of what
 * it changed as before. */
export function TurnPreview(props: { m: Message }) {
  const m = props.m;
  const to = computed(() => lastOf(m));
  effect(() => {
    const t = to();
    if (m.checkpoint && t && !changes()[keyOf(m.checkpoint, t)]) void loadChanges(m.checkpoint, t);
  });
  const units = computed(() => unitsOfTurn(m));
  const isLive = () => live() === m.id && !!target();
  const start = () => {
    side.set('both');
    film.set(false);
    group.set(0);
    if (variant() === 'B') {
      const u = units().find((x) => x.kind === 'layer' || x.kind === 'scene');
      show(m, u);
      loopOverride.set(undefined);
      setLooping(true);
      const l = u && loopOf(u);
      if (l) {
        playhead.set(l.from);
        playing.set(true);
      }
    } else if (variant() === 'A') {
      const g = groupsOf(units())[0];
      show(m, g && g.units.length === 1 ? g.units[0] : undefined);
      loopOn(g?.span ?? null);
    } else {
      show(m);
      loopOverride.set(null);
      setLooping(false);
      const s = spanOf(units());
      if (s) playhead.set(s.from);
      playing.set(true);
    }
  };
  return (
    <If when={units().length}>
      <View class="w-full gap-(--space-2)" testID={`turn-preview-${m.id}`}>
        <If
          when={isLive()}
          else={
            <Press
              onPress={start}
              accessibilityLabel="在这里看前后"
              class="flex-row items-center gap-(--space-2) self-start rounded-(--radius-full) bg-surface-container-high px-(--space-4) py-(--space-2) hover:bg-surface-container-highest"
              testID={`chat-compare-open-${m.id}`}
            >
              <Icon name="git-compare" size={16} tone="primary" />
              <Text class="tabular-nums text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground">{`看前后对比 · ${units().length} 处`}</Text>
            </Press>
          }
        >
          {variant() === 'A' ? <Grouped m={m} units={units()} /> : variant() === 'B' ? <OneByOne m={m} units={units()} /> : <Summary m={m} units={units()} />}
        </If>
        <TurnChanges m={m} closed />
      </View>
    </If>
  );
}

/** The prototype's switcher: a pill at the foot of the chat, ← → cycle. */
export function PrototypeSwitcher() {
  const order: Variant[] = ['A', 'B', 'C'];
  const step = (by: number) => setVariant(order[(order.indexOf(variant()) + by + order.length) % order.length]!);
  return (
    <View class="absolute left-0 right-0 top-(--space-3) z-10 items-center" style={{ pointerEvents: 'box-none' }} testID="prototype-switcher">
      <View class="flex-row items-center gap-(--space-1) rounded-(--radius-full) bg-inverse-surface px-(--space-1) py-(--space-1) shadow-lg">
        <IconButton icon="chevron-left" label="上一个方案" size="sm" onPress={() => step(-1)} testID="prototype-prev" />
        <Text class="px-(--space-2) text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-inverse-on-surface">
          {`方案 ${variant()} · ${NAMES[variant()]}`}
        </Text>
        <IconButton icon="chevron-right" label="下一个方案" size="sm" onPress={() => step(1)} testID="prototype-next" />
      </View>
    </View>
  );
}
