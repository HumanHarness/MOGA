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
import { changes, FeedbackField, focused, KIND_ICON, leaf, UnitActions, unitName, unitState, unitWhat } from './review';

/** The tab in front is a compare tab. */
export const comparing = computed(() => activeTab()?.kind === 'compare');
const target = computed(() => activeTab()?.compare ?? null);
const units = computed(() => {
  const t = target();
  return t ? (changes()[`${t.from}..${t.to}`]?.units ?? []) : [];
});
const unit = computed(() => units().find((u) => u.id === focused()) ?? null);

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
function Stage(props: { version: string; testID: string }) {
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
    if (ready()) post({ type: 'frame', t: playhead() });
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
      post({ type: 'frame', t: playhead() });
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
      class={`absolute top-(--space-2) ${props.right ? 'right-(--space-2)' : 'left-(--space-2)'} rounded-(--radius-sm) bg-inverse-surface/80 px-(--space-2) py-(--space-1)`}
      style={{ pointerEvents: 'none' }}
    >
      <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-inverse-on-surface">{props.label}</Text>
    </View>
  );
}

function Frames(props: { width: number; height: number }) {
  const w = props.width,
    h = props.height;
  const drag = (x: number) => split.set(Math.max(0, Math.min(1, x / w)));
  return (
    <If
      when={look() !== 'side'}
      else={
        <View class="flex-row gap-(--space-4)" testID="compare-side">
          <View style={{ width: w, height: h }}>
            <Stage version={target()!.from} testID="stage-before" />
            <Side label="改动前" />
          </View>
          <View style={{ width: w, height: h }}>
            <Stage version={target()!.to} testID="stage-after" />
            <Side label="改动后" />
          </View>
        </View>
      }
    >
      <View style={{ width: w, height: h }} testID={`compare-${look()}`}>
        <Stage version={target()!.to} testID="stage-after" />
        <If
          when={look() === 'wipe'}
          else={
            <View class="absolute inset-0" style={{ opacity: split(), pointerEvents: 'none' }}>
              <Stage version={target()!.from} testID="stage-before" />
            </View>
          }
        >
          <View class="absolute left-0 top-0 overflow-hidden" style={{ width: Math.round(w * split()), height: h, pointerEvents: 'none' }}>
            <View style={{ width: w, height: h }}>
              <Stage version={target()!.from} testID="stage-before" />
            </View>
          </View>
          <View class="absolute top-0 w-0.5 bg-primary" style={{ left: Math.round(w * split()) - 1, height: h, pointerEvents: 'none' }} />
          <View
            class="absolute h-8 w-8 items-center justify-center rounded-(--radius-full) bg-primary"
            style={{ left: Math.round(w * split()) - 16, top: h / 2 - 16, pointerEvents: 'none' }}
          >
            <Icon name="git-compare" size={16} tone="primary-foreground" />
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
        <Side label={look() === 'wipe' ? '改动前' : '改动前（叠在上面）'} />
        <Side label="改动后" right />
      </View>
    </If>
  );
}

const STRIP_ROW = 24;
/** The change on the timeline: a bar for each element it touched, where it is; the playhead runs across them. */
function Strip() {
  const width = signal(0);
  const d = computed(() => timeline()?.duration || 1);
  const placed = computed(() => units().filter((u) => u.start !== undefined && u.end !== undefined && u.composition === target()?.composition));
  const tint = (u: Unit) =>
    u.id === focused()
      ? 'bg-primary'
      : u.status === 'added'
        ? 'bg-good'
        : u.status === 'removed'
          ? 'bg-bad'
          : u.now === 'before'
            ? 'bg-surface-container-highest'
            : 'bg-primary-container';
  return (
    <If when={placed().length}>
      <View class="gap-(--space-1)" testID="compare-strip">
        {placed().map((u) => (
          <View class="flex-row items-center gap-(--space-2)" style={{ height: STRIP_ROW }}>
            <Text class="w-28 truncate text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">{unitName(u)}</Text>
            <View class="h-full flex-1" onLayout={(e) => width.set(e.bounds.size.width)}>
              <Press
                onPress={() => {
                  focused.set(u.id);
                  playing.set(false);
                  if (u.at !== undefined) playhead.set(u.at);
                }}
                accessibilityLabel={`看 ${unitName(u)}`}
                class={`absolute top-(--space-1) bottom-(--space-1) rounded-(--radius-sm) ${tint(u)}`}
                style={{ left: (u.start! / d()) * width(), width: Math.max(6, ((u.end! - u.start!) / d()) * width()) }}
                testID={`bar-${u.id}`}
              />
              <View class="absolute top-0 bottom-0 w-0.5 bg-foreground/60" style={{ left: (playhead() / d()) * width(), pointerEvents: 'none' }} />
            </View>
          </View>
        ))}
      </View>
    </If>
  );
}

const short = (v: unknown) => {
  if (v === undefined) return '无';
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > 32 ? s.slice(0, 31) + '…' : s;
};

/** The element looked at: what changed in it, and keep it or take it back. */
function Focus() {
  const writing = signal(false);
  effect(() => {
    focused();
    writing.set(false);
  });
  return (
    <If when={unit()}>
      <View class="gap-(--space-2) rounded-(--radius-lg) bg-surface-container px-(--space-3) py-(--space-2)" testID="compare-focus">
        <View class="flex-row items-center gap-(--space-2)">
          <Icon name={KIND_ICON[unit()!.kind]} size={16} tone="primary" />
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) font-medium text-foreground">{unitName(unit()!)}</Text>
          <Text class="flex-1 truncate text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">{unitWhat(unit()!)}</Text>
          {unitState(unit()!) ? <Chip label={unitState(unit()!)!.label} icon={unitState(unit()!)!.icon} tone={unitState(unit()!)!.tone} size="sm" /> : null}
          <UnitActions from={target()!.from} to={target()!.to} u={unit()!} onFeedback={() => writing.set(!writing())} />
        </View>
        <If when={unit()!.status === 'changed'}>
          <View class="flex-row flex-wrap gap-x-(--space-4) gap-y-(--space-1)">
            {unit()!
              .fields.slice(0, 6)
              .map((f) => (
                <View class="flex-row items-center gap-(--space-1)">
                  <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-foreground">{leaf(f.path)}</Text>
                  <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground line-through">{short(f.before)}</Text>
                  <Icon name="chevron-right" size={16} tone="muted-foreground" />
                  <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) text-foreground">{short(f.after)}</Text>
                </View>
              ))}
          </View>
        </If>
        <If when={writing()}>
          <FeedbackField from={target()!.from} to={target()!.to} units={[unit()!]} onDone={() => writing.set(false)} />
        </If>
      </View>
    </If>
  );
}

/** What the preview shows in a compare tab, in the room the stage would have. */
export function CompareStage(props: { room: { width: number; height: number } }) {
  const frame = computed(() => {
    const aw = timeline()?.width ?? 16,
      ah = timeline()?.height ?? 9;
    // the bars and the element looked at take the bottom of the room; the toolbar its top
    const rows = Math.min(units().filter((u) => u.start !== undefined).length, 6);
    const h = Math.max(80, props.room.height - 56 - rows * (STRIP_ROW + 4) - (unit() ? 96 : 0) - 24);
    const w = look() === 'side' ? (props.room.width - 16) / 2 : props.room.width;
    const k = Math.max(0, Math.min(w / aw, h / ah));
    return { width: Math.floor(aw * k), height: Math.floor(ah * k) };
  });
  const canAlone = computed(() => !!target()?.asset);
  return (
    <If when={target()}>
      <View class="gap-(--space-3) self-stretch" style={{ width: props.room.width }} testID="compare">
        <View class="flex-row flex-wrap items-center gap-(--space-2)">
          <Chip label="并排" icon="panels-top-left" selected={look() === 'side'} onPress={() => look.set('side')} testID="look-side" />
          <Chip label="滑杆" icon="git-compare" selected={look() === 'wipe'} onPress={() => (look.set('wipe'), split.set(0.5))} testID="look-wipe" />
          <Chip label="叠影" icon="layers" selected={look() === 'onion'} onPress={() => (look.set('onion'), split.set(0.5))} testID="look-onion" />
          <View class="mx-(--space-1) h-5 w-px bg-outline" />
          <Chip label="整个画面" icon="scan" selected={scope() === 'frame'} onPress={() => scope.set('frame')} testID="scope-frame" />
          <If when={unit() && (unit()!.kind === 'layer' || unit()!.kind === 'asset')}>
            <Chip label={`只看 ${unitName(unit()!)}`} icon="focus" selected={scope() === 'solo'} onPress={() => scope.set('solo')} testID="scope-solo" />
          </If>
          <If when={canAlone()}>
            <Chip label="素材单独看" icon="shapes" selected={scope() === 'alone'} onPress={() => scope.set('alone')} testID="scope-alone" />
          </If>
          <If when={look() !== 'side'}>
            <View class="w-32">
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
        </View>
        <View class="items-center">
          <Frames width={frame().width} height={frame().height} />
        </View>
        <Strip />
        <Focus />
      </View>
    </If>
  );
}
