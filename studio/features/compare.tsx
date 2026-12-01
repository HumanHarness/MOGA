// A change before and after, as pictures: a compare tab in the preview shows the composition (or an asset) as it was
// before the change and as the change left it, playing in step on the one playhead. Side by side, a wipe dragged
// across one frame, or the old one laid over the new (onion skin), as an image diff shows two pictures. A person
// can look at the whole frame (an element's effect on the picture), only the element, or an asset on its own. Under
// the frames, the change on the timeline: a bar for each element it touched (new, removed, changed), and for the one
// looked at, what it did field by field and the buttons to keep it or take it back.
import { computed, effect, signal, Text, View, WebView, type WebViewRef } from 'nsh';
import { Slider } from 'nsh/base';
import { Button as Press } from 'nsh/base';
import { base, type Unit } from '../api';
import { activeTab, lang, mode, playhead, playing, revision, timeline } from '../store';
import { Chip } from '../ui/chip';
import { Icon } from '../ui/icon';
import { IconButton } from '../ui/button';
import { changes, focused, leaf, momentOf, queue, RejectCard, rejecting, skip, unitName, unitState, unitWhat, Verdict } from './review';

/** The tab in front is a compare tab. */
export const comparing = computed(() => activeTab()?.kind === 'compare');
const target = computed(() => activeTab()?.compare ?? null);
const units = computed(() => {
  const t = target();
  return t ? (changes()[`${t.from}..${t.to}`]?.units ?? []) : [];
});
const unit = computed(() => units().find((u) => u.id === focused()) ?? null);
const state = computed(() => (unit() ? unitState(unit()!) : null));

type Look = 'side' | 'wipe' | 'onion';
const look = signal<Look>('side');
/** Where the wipe is (0–1 of the frame from the left), or how much of the old one shows over the new. */
const split = signal(0.5);
/** The whole frame, only the element looked at, or an asset alone. */
const scope = signal<'frame' | 'solo' | 'alone'>('frame');
effect(() => {
  // a new element looked at: back to the whole frame, unless it is an asset seen alone
  focused();
  if (scope() === 'alone' && !target()?.asset) scope.set('frame');
});

/** A change that moved in time is played from each side's own entrance (element), or at the same clock time. */
const align = signal<'element' | 'clock'>('clock');
const moved = (u: Unit | null) => !!u && (u.change === 'retimed' || u.change === 'both') && !!u.before && !!u.after;
// each kind of change has its own way of being compared: the same moment looking different lies one over the other;
// a move in time, something new or something gone sit side by side, a move played from each side's own entrance
let applied = '';
effect(() => {
  const u = unit();
  // once per element looked at: a reload of the changes keeps what the person chose since
  if (!u || u.id === applied) return;
  applied = u.id;
  look.set(u.change === 'restyled' ? 'onion' : 'side');
  split.set(0.5);
  // a move in time is seen at one moment where one side has it and the other not yet (or no more)
  align.set('clock');
});
/** How much earlier or later the before side plays than the after side. */
const delta = computed(() => {
  const u = unit();
  return align() === 'element' && moved(u) ? u!.before!.enter - u!.after!.enter : 0;
});
const clock = (t: number) => {
  const m = Math.floor(t / 60);
  return `${m}:${(t - m * 60).toFixed(1).padStart(4, '0')}`;
};
/** The words in a frame's corner: which side, at what time, or that it is not there. */
const sideLabel = (side: 'before' | 'after') => {
  const u = unit();
  const name = side === 'before' ? '改动前' : '改动后';
  const at = `${name} · ${clock(Math.max(0, playhead() + (side === 'before' ? delta() : 0)))}`;
  if (u?.change === 'added' && side === 'before') return `${at} · 还没有 ${unitName(u)}`;
  if (u?.change === 'removed' && side === 'after') return `${at} · ${unitName(u)} 已删掉`;
  return at;
};

const html = signal('');
effect(() => {
  fetch(`${base()}/runtime/stage.html`)
    .then((r) => r.text())
    .then(html.set)
    .catch(() => html.set(''));
});

/** The layers to solo: the element looked at, or every layer an asset is used by. */
const soloLayers = computed(() => {
  const u = unit();
  if (scope() !== 'solo' || !u) return [];
  if (u.kind === 'layer') return [u.layer!];
  if (u.kind === 'asset') return (timeline()?.tracks ?? []).filter((t) => t.asset === u.asset).flatMap((t) => t.parts.map((p) => p.layer));
  return [];
});

/** One version on its own stage page. */
function Stage(props: { version: string; testID: string; delta?: number }) {
  const t = () => Math.max(0, playhead() + (props.delta ?? 0));
  let web: WebViewRef | null = null;
  const ready = signal(false);
  const missing = signal(false);
  const post = (m: object) => web?.postMessage(JSON.stringify(m));
  const load = () => {
    const t = target();
    if (!t) return;
    const alone = (scope() === 'alone' && t.asset) || !t.composition;
    post({
      type: 'load',
      ...(alone ? { asset: t.asset } : { composition: t.composition }),
      ...(props.version !== 'now' ? { version: props.version } : {}),
      theme: mode(),
      ...(lang() ? { lang: lang() } : {}),
    });
    // a version without it (an element, a composition that is new) never says loaded
    setTimeout(() => missing.set(!ready()), 2500);
  };
  effect(() => {
    target();
    scope();
    lang();
    revision();
    ready.set(false);
    load();
  });
  effect(() => post({ type: 'theme', theme: mode() }));
  effect(() => {
    if (ready()) post({ type: 'frame', t: t() });
  });
  effect(() => {
    if (ready()) post({ type: 'solo', layers: soloLayers(), hidden: [] });
  });
  const message = (data: string) => {
    let m: { type: string };
    try {
      m = JSON.parse(data);
    } catch {
      return;
    }
    if (m.type === 'hello') load();
    else if (m.type === 'loaded') {
      ready.set(true);
      missing.set(false);
      post({ type: 'frame', t: t() });
      post({ type: 'solo', layers: soloLayers(), hidden: [] });
    }
  };
  return (
    <View class="absolute inset-0 overflow-hidden bg-surface-container-lowest">
      <If when={html()}>
        <WebView
          ref={(r) => (web = r)}
          html={html()}
          baseUrl={`${base()}/runtime/stage.html`}
          scrollable={false}
          onMessage={(e) => message(e.data)}
          class="absolute inset-0"
          testID={props.testID}
        />
      </If>
      <If when={!ready()}>
        <View class="absolute inset-0 items-center justify-center" style={{ pointerEvents: 'none' }}>
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
            {missing() ? '这个版本里还没有它' : '加载中…'}
          </Text>
        </View>
      </If>
    </View>
  );
}

/** A tag in a frame's corner: which side it is. */
function Side(props: { label: string; right?: boolean }) {
  return (
    <View
      class={`absolute top-(--space-2) ${props.right ? 'right-(--space-2)' : 'left-(--space-2)'} rounded-(--radius-sm) bg-foreground px-(--space-2) py-(--space-1)`}
      style={{ pointerEvents: 'none' }}
    >
      <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-background">{props.label}</Text>
    </View>
  );
}

function Frames(props: { width: number; height: number }) {
  const w = () => props.width,
    h = () => props.height;
  const drag = (x: number) => split.set(Math.max(0, Math.min(1, x / w())));
  return (
    <If
      when={look() !== 'side'}
      else={
        <View class="flex-row gap-(--space-4)" testID="compare-side">
          <View style={{ width: w(), height: h() }}>
            <Stage version={target()!.from} testID="stage-before" delta={delta()} />
            <Side label={sideLabel('before')} />
          </View>
          <View style={{ width: w(), height: h() }}>
            <Stage version={target()!.to} testID="stage-after" />
            <Side label={sideLabel('after')} />
          </View>
        </View>
      }
    >
      <View style={{ width: w(), height: h() }} testID={`compare-${look()}`}>
        <Stage version={target()!.to} testID="stage-after" />
        <If
          when={look() === 'wipe'}
          else={
            <View class="absolute inset-0" style={{ opacity: split(), pointerEvents: 'none' }}>
              <Stage version={target()!.from} testID="stage-before" delta={delta()} />
            </View>
          }
        >
          <View class="absolute left-0 top-0 overflow-hidden" style={{ width: Math.round(w() * split()), height: h(), pointerEvents: 'none' }}>
            <View style={{ width: w(), height: h() }}>
              <Stage version={target()!.from} testID="stage-before" delta={delta()} />
            </View>
          </View>
          {/* a light core in a dark sleeve: seen on a frame of any colour */}
          <View class="absolute top-0 w-1 bg-foreground" style={{ left: Math.round(w() * split()) - 2, height: h(), pointerEvents: 'none' }} />
          <View class="absolute top-0 w-0.5 bg-background" style={{ left: Math.round(w() * split()) - 1, height: h(), pointerEvents: 'none' }} />
          <View
            class="absolute h-8 w-8 items-center justify-center rounded-(--radius-full) bg-surface-container-highest"
            style={{ left: Math.round(w() * split()) - 16, top: h() - 40, pointerEvents: 'none' }}
          >
            <Icon name="git-compare" size={16} tone="foreground" />
          </View>
          {/* drag anywhere on the frame to move the wipe */}
          <View
            class="absolute inset-0"
            onStartShouldSetResponder={() => true}
            onResponderGrant={(e) => {
              playing.set(false);
              drag(e.locationX);
            }}
            onResponderMove={(e) => drag(e.locationX)}
            accessibilityLabel="拖动对比线"
            testID="wipe"
          />
        </If>
        <Side label={sideLabel('before')} />
        <Side label={sideLabel('after')} right />
      </View>
    </If>
  );
}

const STRIP_ROW = 28;
/** A value in a few characters: motion by its presets' names (pop, press), never raw JSON for a list of steps. */
const short = (v: unknown): string => {
  if (v === undefined) return '无';
  const named = (x: unknown) => (x && typeof x === 'object' && 'use' in x ? String((x as { use: unknown }).use) : null);
  if (Array.isArray(v) && v.length && v.every(named)) return v.map(named).join('、');
  if (named(v)) return named(v)!;
  if (v && typeof v === 'object') return Array.isArray(v) ? `${v.length} 项` : '…';
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > 14 ? s.slice(0, 13) + '…' : s;
};
/** The words on an element's chip: its name and, for one field, the value before and after. */
function chipText(u: Unit) {
  if (u.change === 'added') return `${unitName(u)} · 新增`;
  if (u.change === 'removed') return `${unitName(u)} · 删除`;
  if (u.was) return `${unitName(u)} · ${u.was.scene} → ${u.scene}`;
  if (moved(u) && Math.abs(u.before!.enter - u.after!.enter) > 0.001) return `${unitName(u)} · 入场 ${clock(u.before!.enter)} → ${clock(u.after!.enter)}`;
  const f = u.fields.length === 1 && u.status === 'changed' ? u.fields[0]! : null;
  // a list of steps whose names did not change (a preset's timing or strength): say what kind, not the same names twice
  return f && short(f.before) !== short(f.after)
    ? `${unitName(u)} · ${leaf(f.path).replace(/^props\./, '')} ${short(f.before)} → ${short(f.after)}`
    : `${unitName(u)} · ${u.change === 'restyled' ? '改了样子' : u.change === 'both' ? '改了样子和时间' : unitWhat(u)}`;
}
const chipIcon = (u: Unit) => (u.change === 'added' ? 'plus' : u.change === 'removed' ? 'trash' : u.change === 'restyled' ? 'sliders-horizontal' : 'clock');
const CHIP_MIN = 200;

/** The change on the timeline: a chip for each element it touched, where it is, saying what changed; the playhead
 * runs across them. A change of how it looks and a change of when read differently (sliders, clock). */
function Strip() {
  const width = signal(0);
  const d = computed(() => timeline()?.duration || 1);
  const placed = computed(() => units().filter((u) => u.start !== undefined && u.end !== undefined && u.composition === target()?.composition));
  const tint = (u: Unit) =>
    u.id === focused()
      ? 'bg-primary'
      : unitState(u)
        ? 'bg-surface-container-highest'
        : u.status === 'added'
          ? 'bg-good'
          : u.status === 'removed'
            ? 'bg-bad'
            : 'bg-primary-container';
  const ink = (u: Unit) =>
    u.id === focused()
      ? 'text-primary-foreground'
      : unitState(u)
        ? 'text-muted-foreground'
        : u.status === 'added'
          ? 'text-good-foreground'
          : u.status === 'removed'
            ? 'text-bad-foreground'
            : 'text-on-primary-container';
  const tone = (u: Unit) =>
    u.id === focused()
      ? 'primary-foreground'
      : unitState(u)
        ? 'muted-foreground'
        : u.status === 'added'
          ? 'good-foreground'
          : u.status === 'removed'
            ? 'bad-foreground'
            : 'on-primary-container';
  return (
    <If when={placed().length}>
      <View class="gap-(--space-1) self-stretch" onLayout={(e) => width.set(e.bounds.size.width)} testID="compare-strip">
        {placed().map((u) => {
          const w = Math.max(CHIP_MIN, ((u.end! - u.start!) / d()) * width());
          const left = Math.max(0, Math.min((u.start! / d()) * width(), width() - w));
          // the old entrance's mark: on its chip it takes the chip's ink, beside it (another scene) the page's
          const mark = moved(u) ? Math.max(0, Math.min((u.before!.enter / d()) * width(), width() - 24)) : 0;
          const onChip = mark >= left && mark + 24 <= left + Math.min(w, width());
          return (
            <View style={{ height: STRIP_ROW }}>
              <Press
                onPress={() => {
                  focused.set(u.id);
                  rejecting.set(false);
                  playing.set(false);
                  playhead.set(momentOf(u));
                }}
                accessibilityLabel={`看 ${chipText(u)}`}
                class={`absolute top-0 bottom-0 flex-row items-center gap-(--space-1) overflow-hidden rounded-(--radius-sm) px-(--space-2) ${tint(u)}`}
                style={{ left, width: Math.min(w, width()) }}
                testID={`bar-${u.id}`}
              >
                <Icon name={chipIcon(u)} size={16} tone={tone(u) as never} />
                <Text class={`flex-1 truncate tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) font-medium ${ink(u)}`}>
                  {chipText(u)}
                </Text>
                {unitState(u) ? <Icon name={unitState(u)!.icon} size={16} tone={tone(u) as never} /> : null}
              </Press>
              {/* moved in time: a thin mark under the chip where it came in before */}
              {moved(u) && Math.abs(u.before!.enter - u.after!.enter) > 0.001 ? (
                <View
                  class={`absolute bottom-0 h-1 rounded-(--radius-sm) ${u.id === focused() && onChip ? 'bg-primary-foreground' : 'bg-foreground'}`}
                  style={{ left: mark, width: 24, pointerEvents: 'none' }}
                />
              ) : null}
            </View>
          );
        })}
      </View>
    </If>
  );
}

/** The row over the play bar: how to compare, what to look at, and the verdict on the element looked at. */
function Controls() {
  return (
    <View class="flex-row flex-wrap items-center gap-(--space-2) self-stretch" testID="compare-controls">
      <Chip label="并排" icon="panels-top-left" selected={look() === 'side'} onPress={() => look.set('side')} testID="look-side" />
      <Chip label="滑杆" icon="git-compare" selected={look() === 'wipe'} onPress={() => (look.set('wipe'), split.set(0.5))} testID="look-wipe" />
      <Chip label="叠影" icon="layers" selected={look() === 'onion'} onPress={() => (look.set('onion'), split.set(0.5))} testID="look-onion" />
      <If when={look() !== 'side'}>
        <View class="w-28">
          <Slider
            value={split()}
            min={0}
            max={1}
            step={0.01}
            onChange={({ value }) => split.set(value as number)}
            accessibilityLabel={look() === 'wipe' ? '对比线的位置' : '改动前叠上去的浓淡'}
            class="h-8 justify-center"
            trackClass="h-1 rounded-(--radius-full) bg-muted"
            rangeClass="rounded-(--radius-full) bg-primary"
            thumbClass="h-4 w-4 rounded-(--radius-full) bg-primary"
          />
        </View>
      </If>
      <If when={moved(unit())}>
        <Chip
          label="按入场对齐"
          icon="clock"
          selected={align() === 'element'}
          onPress={() => {
            align.set('element');
            // lined up by entrance: early in it, where the two ways of coming in still differ
            const a = unit()?.after;
            if (!a) return;
            playing.set(false);
            playhead.set(a.enter + Math.max(0, a.at - a.enter) * 0.15);
          }}
          testID="align-element"
        />
        <Chip label="同一时刻" icon="clock" selected={align() === 'clock'} onPress={() => align.set('clock')} testID="align-clock" />
      </If>
      <Chip label="整个画面" icon="scan" selected={scope() === 'frame'} onPress={() => scope.set('frame')} testID="scope-frame" />
      <If when={unit()?.kind === 'layer' || unit()?.kind === 'asset'}>
        <Chip label="只看它" icon="focus" selected={scope() === 'solo'} onPress={() => scope.set('solo')} testID="scope-solo" />
      </If>
      <If when={target()?.asset}>
        <Chip label="素材单独看" icon="shapes" selected={scope() === 'alone'} onPress={() => scope.set('alone')} testID="scope-alone" />
      </If>
      <View class="flex-1" />
      <If when={unit() && target()}>
        <Text class="max-w-48 truncate text-(length:--type-body-small) leading-(--type-body-small-line) font-medium text-foreground">
          {unit() ? unitName(unit()!) : ''}
        </Text>
        {/* the element can go between two reads while the tab switches to another change: never read it as there */}
        {state() ? <Chip label={state()!.label} icon={state()!.icon} tone={state()!.tone} size="sm" /> : null}
        {unit() && target() ? <Verdict from={target()!.from} to={target()!.to} u={unit()!} title={target()!.title} where="focus" labelled /> : null}
      </If>
      {/* what else waits for a look, from any agent: count it, and go on without deciding this one */}
      <If when={target() && queue().length}>
        <Text class="tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground" testID="compare-waiting">
          {`共 ${queue().length} 处待看`}
        </Text>
        <IconButton icon="skip-forward" label="下一个待看的" size="sm" onPress={() => skip(target()!.from, target()!.to, focused())} testID="compare-next" />
      </If>
    </View>
  );
}

/** What the preview shows in a compare tab, in the room the stage would have: the frames get all the height the
 * chips and the controls over the play bar leave. */
export function CompareStage(props: { room: { width: number; height: number } }) {
  const frame = computed(() => {
    const aw = timeline()?.width ?? 16,
      ah = timeline()?.height ?? 9;
    const rows = units().filter((u) => u.start !== undefined && u.composition === target()?.composition).length;
    const h = Math.max(80, props.room.height - rows * (STRIP_ROW + 4) - 48 - 24);
    const w = look() === 'side' ? (props.room.width - 16) / 2 : props.room.width;
    const k = Math.max(0, Math.min(w / aw, h / ah));
    return { width: Math.floor(aw * k), height: Math.floor(ah * k) };
  });
  return (
    <If when={target()}>
      <View class="flex-1 justify-end gap-(--space-3) self-stretch" style={{ width: props.room.width }} testID="compare">
        <View class="flex-1 items-center justify-center">
          <Frames width={frame().width} height={frame().height} />
        </View>
        <Strip />
        <Controls />
        <If when={rejecting() && unit() && target()}>
          {/* not agreeing: the reason floats over the preview from the buttons, taking no room from the frames */}
          <View class="absolute right-0" style={{ bottom: 48 }}>
            {unit() && target() ? <RejectCard from={target()!.from} to={target()!.to} u={unit()!} /> : null}
          </View>
        </If>
      </View>
    </If>
  );
}
