// The preview: MOGA's own stage in a web view (the renderer's page, so what shows is what renders) and a scrubber.
// A person points at components, not pixels: hovering outlines the component under the pointer, a click picks it (a
// second click at the same place picks the one beneath), and a card by it takes a comment or a judgement on it over
// a stretch of time. Circling a region stays for what is not one component.
import { computed, effect, Scroll, signal, Text, untracked, View, WebView, type InputRef, type ScrollRef, type WebViewRef } from 'nsh';
import { Button as Press, Input, Slider } from 'nsh/base';
import { Picker } from '../ui/select';
import { Button, IconButton } from '../ui/button';
import { spot, type Point } from '../ui/spot';
import { Enter } from '../ui/motion';
import { Chip } from '../ui/chip';
import type { Region } from '../api';
import { base, op, WEB } from '../api';
import {
  active,
  asset,
  closeTab,
  composition,
  dimensions,
  setTimeUnit,
  stamp,
  timeUnit,
  info,
  lang,
  reference,
  references,
  lint,
  mode,
  openTab,
  phrases,
  playhead,
  playing,
  quote,
  selection,
  switchTab,
  tabs,
  timeline,
  type Tab,
  revision,
  refresh,
} from '../store';
import { regionText } from './describe';
import { Icon, type IconName } from '../ui/icon';
import { TextField } from '../ui/field';
import { Panel, PanelHeader } from '../ui/panel';
import { Empty } from '../ui/surface';
import { PREVIEW } from '../panels';
import {
  canSubmit,
  draft,
  levels,
  offered,
  offeredTags,
  pick,
  picked,
  pickLayer,
  looking,
  toggleLayer,
  quoteSelection,
  scores,
  seek,
  setEnd,
  solo,
  span,
  spanText,
  submit,
  tag,
  tagged,
  writing,
} from './feedback';
import { frameAll, frameStretch } from './timeline';
import { FormatChip, openFormat } from './format';
import { CompareStage, comparing } from './compare';
import { t as tr } from 'nsh/i18n';

let web: WebViewRef | null = null;
// a compare tab has stages of its own (features/compare.tsx); this one is not on screen then
const post = (m: object) => {
  if (!comparing()) web?.postMessage(JSON.stringify(m));
};
const ready = signal(false);
const stageHtml = signal('');
let hitWaiter: ((r: { scene: string; layers: string[] }) => void) | null = null;
type Picked = { scene: string; layers: { layer: string; box: Region }[] };
let pickWaiter: ((r: Picked) => void) | null = null;
const hovered = signal<{ layer: string; box: Region } | null>(null);

// the stage page, loaded as HTML with the server as its base: NSH puts its message bridge into it on every platform
effect(() => {
  const at = base();
  fetch(`${at}/runtime/stage.html`)
    .then((r) => r.text())
    .then(stageHtml.set)
    .catch(() => stageHtml.set(''));
});

function onMessage(data: string) {
  let m: { type: string; duration?: number; scene?: string; layers?: unknown[] };
  try {
    m = JSON.parse(data);
  } catch {
    return;
  }
  if (m.type === 'hello') load();
  else if (m.type === 'loaded') {
    ready.set(true);
    post({ type: 'frame', t: playhead() });
  } else if (m.type === 'hit') hitWaiter?.({ scene: m.scene ?? '', layers: (m.layers as string[]) ?? [] });
  else if (m.type === 'pick') {
    const r = m as unknown as Picked & { hover: boolean };
    if (r.hover) hovered.set(r.layers[0] ?? null);
    else pickWaiter?.(r);
  }
}
function load() {
  const l = lang() ? { lang: lang() } : {};
  if (reference()) return post({ type: 'load', reference: reference() });
  const what: Record<string, string> | null = composition() ? { composition: composition()! } : asset() ? { asset: asset()! } : null;
  if (!what) return;
  const msg = { type: 'load', ...what, theme: mode(), ...l };
  if (!WEB) return post(msg);
  // on the web the stage's frame has no origin of its own and cannot reach MOGA: the app hands it the document, with
  // its media inlined
  const q = new URLSearchParams({ ...what, ...(lang() ? { lang: lang()! } : {}), inline: '1' });
  fetch(`${base()}/api/stage?${q}`)
    .then((r) => r.json())
    .then((s: { doc: unknown; tokens: unknown }) => post({ ...msg, ...s }))
    .catch(() => post(msg));
}
// keep the stage on the composition or asset, theme and time the app shows
effect(() => {
  composition();
  asset();
  reference();
  lang();
  revision();
  ready.set(false);
  load();
});
effect(() => post({ type: 'theme', theme: mode() }));
effect(() => {
  if (ready()) post({ type: 'solo', ...looking() });
});
effect(() => {
  if (ready()) post({ type: 'frame', t: playhead() });
});

// play in real time from the playhead
let timer: ReturnType<typeof setInterval> | undefined;
effect(() => {
  clearInterval(timer);
  if (!playing()) return;
  const start = Date.now() - playhead() * 1000;
  timer = setInterval(() => {
    const d = timeline()?.duration ?? 0;
    const t = (Date.now() - start) / 1000;
    if (t >= d) {
      playhead.set(Math.max(0, d - 1 / 30));
      playing.set(false);
    } else playhead.set(t);
  }, 1000 / 30);
});

function hit(t: number, region: Region) {
  return new Promise<{ scene: string; layers: string[] }>((resolve) => {
    hitWaiter = resolve;
    post({ type: 'hit', t, region });
    setTimeout(() => resolve({ scene: '', layers: [] }), 1500);
  });
}

/** The region already picked, drawn over the frame while it is selected. */
function PickedRegion(props: { width: number }) {
  const s = computed(() => selection());
  const k = computed(() => props.width / (timeline()?.width ?? 1920));
  return (
    <If when={s()?.region && Math.abs((s()!.t ?? 0) - playhead()) < 0.02}>
      <View
        class="absolute rounded-(--radius-sm) bg-primary/20"
        style={{ left: s()!.region!.x * k(), top: s()!.region!.y * k(), width: s()!.region!.w * k(), height: s()!.region!.h * k() }}
      />
    </If>
  );
}

function pickAt(x: number, y: number) {
  return new Promise<Picked>((resolve) => {
    pickWaiter = resolve;
    post({ type: 'pick', x, y });
    setTimeout(() => resolve({ scene: '', layers: [] }), 1500);
  });
}

/** Which component is under the pointer, asked at most every 50 ms. */
let hoverAt = 0;
function hover(at: { x: number; y: number }, k: number) {
  if (playing() || Date.now() - hoverAt < 50) return;
  hoverAt = Date.now();
  post({ type: 'pick', x: at.x / k, y: at.y / k, hover: true });
}

/**
 * The frame is a canvas, as in Figma: hover shows the component under the pointer; a click picks it (again: the one
 * beneath); a drag draws a marquee and picks every component it touches, with the region. Shift (or Command) adds to
 * what is picked instead, by click or by marquee, so feedback can be about several components and how they relate.
 */
function Canvas(props: { width: number; height: number }) {
  const k = computed(() => props.width / (timeline()?.width ?? 1920));
  const from = signal<{ x: number; y: number } | null>(null);
  const to = signal<{ x: number; y: number } | null>(null);
  let adding = false;
  const box = computed(() => {
    const a = from(),
      b = to();
    if (!a || !b) return null;
    return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
  });
  const click = async (x: number, y: number) => {
    const r = await pickAt(x / k(), y / k());
    if (!r.layers.length) return adding ? undefined : selection.set(null);
    const s = selection();
    if (adding) return toggleLayer(r.scene, r.layers[0]!.layer, r.layers[0]!.box);
    const at = s?.scope === 'layer' ? r.layers.findIndex((l) => l.layer === s.layer) : -1;
    const next = r.layers[(at + 1) % r.layers.length]!;
    pickLayer(r.scene, next.layer, next.box);
  };
  const marquee = async (b: Region) => {
    const region = { x: b.x / k(), y: b.y / k(), w: b.w / k(), h: b.h / k() };
    const t = +playhead().toFixed(3);
    const r = await hit(t, region);
    const before = adding ? (selection()?.layers ?? (selection()?.layer ? [selection()!.layer!] : [])) : [];
    const layers = [...new Set([...before, ...r.layers])];
    selection.set({
      scope: 'frame',
      t,
      region,
      layers,
      scene: r.scene || undefined,
      label: `${tr('pick.circle')} ${regionText(region)}${layers.length ? ' · ' + layers.join(tr('common.list_sep')) : ''}`,
    });
  };
  const grant = (e: Point) => {
    playing.set(false);
    adding = !!e.modifiers && (e.modifiers.shift || e.modifiers.platform);
    from.set({ x: e.locationX, y: e.locationY });
    to.set({ x: e.locationX, y: e.locationY });
  };
  const move = (e: Point) => to.set({ x: e.locationX, y: e.locationY });
  const release = () => {
    const b = box(),
      a = from();
    from.set(null);
    to.set(null);
    if (b && (b.w >= 6 || b.h >= 6)) void marquee(b);
    else if (a) void click(a.x, a.y);
  };
  return (
    <View
      class="absolute inset-0"
      onMouseMove={(e) => !from() && hover(e.position, k())}
      onMouseLeave={() => hovered.set(null)}
      // two fingers sideways (or Shift + wheel) scrub through time: a swipe across the frame's width is the whole film
      onWheel={(e) => {
        const dx = e.modifiers.shift ? e.delta.y : e.delta.x;
        if (Math.abs(dx) <= Math.abs(e.delta.y) && !e.modifiers.shift) return;
        const d = timeline()?.duration ?? 0;
        playing.set(false);
        playhead.set(Math.max(0, Math.min(d, playhead() + ((dx * (e.deltaMode === 'lines' ? 16 : 1)) / props.width) * d)));
      }}
      // the guide's pointer drags a box (or clicks) here through these same handlers
      ref={spot('inspector', undefined, { drag: { grant, move, release } })}
      onStartShouldSetResponder={() => true}
      onResponderGrant={grant}
      onResponderMove={move}
      onResponderRelease={release}
      onResponderTerminate={() => {
        from.set(null);
        to.set(null);
      }}
      accessibilityLabel={tr('preview.inspector')}
      testID="inspector"
    >
      <If when={box() && (box()!.w >= 6 || box()!.h >= 6)}>
        {/* a clear fill with a solid 2 pt edge, so it reads over any frame, light or dark */}
        <View
          class="absolute bg-primary/20"
          style={{ left: box()!.x, top: box()!.y, width: box()!.w, height: box()!.h, pointerEvents: 'none' }}
          testID="marquee"
        >
          <View class="absolute inset-x-0 top-0 h-0.5 bg-primary" />
          <View class="absolute inset-x-0 bottom-0 h-0.5 bg-primary" />
          <View class="absolute inset-y-0 left-0 w-0.5 bg-primary" />
          <View class="absolute inset-y-0 right-0 w-0.5 bg-primary" />
        </View>
      </If>
    </View>
  );
}

function Box(p: { box: Region; name: string; strong: boolean; k: number }) {
  return (
    <View
      class={`absolute rounded-(--radius-sm) ${p.strong ? 'bg-primary/25' : 'bg-primary/12'}`}
      style={{ left: p.box.x * p.k, top: p.box.y * p.k, width: p.box.w * p.k, height: p.box.h * p.k, pointerEvents: 'none' }}
    >
      <View class={`absolute -top-(--space-6) left-0 h-5 justify-center rounded-t-(--radius-sm) px-(--space-2) ${p.strong ? 'bg-primary' : 'bg-primary/70'}`}>
        <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-primary-foreground">{p.name}</Text>
      </View>
    </View>
  );
}

/** The component under the pointer (dashed) and the picked one (solid), each with its name on a tab. */
function Outlines(props: { width: number }) {
  const k = computed(() => props.width / (timeline()?.width ?? 1920));
  const picked = computed(() => selection()?.box ?? null);
  return (
    <>
      <If when={hovered() && hovered()!.layer !== selection()?.layer}>
        <Box box={hovered()!.box} name={hovered()!.layer} strong={false} k={k()} />
      </If>
      <If when={picked() && !selection()!.boxes}>
        <Box box={picked()!} name={selection()!.layer ?? ''} strong k={k()} />
      </If>
      {Object.entries(selection()?.boxes ?? {}).map(([name, b]) => (
        <Box box={b} name={name} strong k={k()} />
      ))}
    </>
  );
}

/** By the picked component: its levels (component, asset, scene, whole video), the stretch the feedback is about,
 * and the comment or judgement. */
function FeedbackCard(props: { width: number; height: number; room: { width: number; height: number } }) {
  const k = computed(() => props.width / (timeline()?.width ?? 1920));
  const W = 380;
  const measured = signal(150);
  // beside the picked component when there is room in the pane (so it never covers it), else below or above it
  const pos = computed(() => {
    const H = measured();
    const padX = Math.max(0, (props.room.width - props.width) / 2) + 16;
    const padY = Math.max(0, (props.room.height - props.height) / 2);
    const minX = -padX + 8,
      maxX = props.width + padX - W - 8,
      minY = -padY + 8,
      maxY = props.height + padY - H - 8;
    const clampY = (y: number) => Math.max(minY, Math.min(maxY, y));
    const clampX = (x: number) => Math.max(minX, Math.min(maxX, x));
    const b = selection()?.box;
    if (!b) return { left: clampX(12), top: clampY(props.height - H - 12) };
    const x = b.x * k(),
      y = b.y * k(),
      w = b.w * k(),
      h = b.h * k();
    if (x + w + 12 <= maxX) return { left: x + w + 12, top: clampY(y) };
    if (x - W - 12 >= minX) return { left: x - W - 12, top: clampY(y) };
    if (y + h + 12 <= maxY) return { left: clampX(x), top: y + h + 12 };
    return { left: clampX(x), top: Math.max(minY, y - H - 12) };
  });
  const isSolo = computed(() => !!solo() && solo() === selection()?.layer);
  return (
    <View class="absolute" style={{ left: pos().left, top: pos().top, width: W }} onLayout={(e) => measured.set(e.bounds.size.height)} testID="feedback-card">
      {/* it grows into place on a spring, its own view only */}
      <Enter from="grow" class="gap-(--space-3) rounded-(--radius-lg) bg-surface-container-high p-(--space-3) shadow-lg">
        <View class="flex-row flex-wrap items-center gap-(--space-2) pr-(--space-8)">
          {levels().map((l, i) => (
            <>
              {i ? <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">›</Text> : null}
              <Press
                onPress={l.go}
                selected={l.active}
                class="h-6 flex-row items-center gap-(--space-2) rounded-(--radius-sm) px-(--space-2) hover:bg-accent selected:bg-secondary-container"
                accessibilityLabel={`${l.detail} ${l.label}`}
                testID={`level-${l.key}`}
              >
                <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">{l.detail}</Text>
                <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) font-medium text-foreground">{l.label}</Text>
              </Press>
            </>
          ))}
        </View>
        <View class="absolute right-(--space-2) top-(--space-2)">
          <IconButton
            icon="x"
            label={selection() ? tr('shortcut.clear') : tr('rail.close')}
            size="sm"
            onPress={() => {
              selection.set(null);
              writing.set(null);
            }}
            testID="card-close"
          />
        </View>
        <View class="flex-row items-center gap-(--space-2)">
          <Icon name="film" size={16} tone="muted-foreground" />
          <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-foreground" testID="feedback-span">
            {spanText()}
          </Text>
          <View class="flex-1" />
          <Button label={tr('preview.set_from')} variant="text" size="sm" onPress={() => setEnd('from', playhead())} testID="set-from" />
          <Button label={tr('preview.set_to')} variant="text" size="sm" onPress={() => setEnd('to', playhead())} testID="set-to" />
        </View>
        <View class="flex-row items-center gap-(--space-2)">
          <If when={selection()?.layer}>
            <Button
              label={isSolo() ? tr('preview.see_all') : tr('preview.solo')}
              icon="scan"
              variant={isSolo() ? 'filled' : 'tonal'}
              size="sm"
              onPress={() => {
                if (isSolo()) {
                  solo.set(null);
                  frameAll();
                } else {
                  solo.set(selection()!.layer!);
                  frameStretch(span().from, span().to);
                  seek(span().from);
                }
              }}
              testID="solo"
            />
          </If>
          <View class="flex-1" />
          {/* quotes and notes live on a composition; an asset tab is judged good or bad */}
          <If when={composition()}>
            <Button label={tr('common.quote')} icon="quote" variant="text" size="sm" onPress={() => quoteSelection(selection())} testID="card-quote" />
            <Button
              label={tr('common.comment')}
              icon="message-square-plus"
              variant={writing() === 'note' ? 'filled' : 'text'}
              size="sm"
              onPress={() => writing.set('note')}
              testID="card-comment"
            />
          </If>
          <IconButton
            icon="thumbs-up"
            label={tr('common.good')}
            variant={writing() === 'good' ? 'filled' : 'tonal'}
            size="sm"
            onPress={() => writing.set('good')}
            testID="card-good"
          />
          <IconButton
            icon="thumbs-down"
            label={tr('common.bad')}
            variant={writing() === 'bad' ? 'filled' : 'tonal'}
            size="sm"
            onPress={() => writing.set('bad')}
            testID="card-bad"
          />
        </View>
        <If when={writing()}>
          <View class="flex-row items-center gap-(--space-2)">
            <View class="flex-1">
              <TextField
                value={draft()}
                onChange={draft.set}
                onSubmit={submit}
                autoFocus
                label={writing() === 'note' ? tr('preview.write_comment') : tr('preview.write_reason')}
                placeholder={
                  writing() === 'note'
                    ? tr('preview.comment_placeholder')
                    : writing() === 'good'
                      ? tr('preview.good_placeholder')
                      : tr('preview.bad_placeholder')
                }
                testID="feedback-draft"
              />
            </View>
            <Button
              label={writing() === 'note' ? tr('preview.post') : tr('preview.keep')}
              icon="check"
              size="sm"
              onPress={submit}
              disabled={!canSubmit()}
              testID="feedback-submit"
            />
          </View>
          {/* one wrapping row: phrases picked, tags (what it is), dimensions (how good, scored by dragging), then what fits the typing */}
          <If when={writing() !== 'note' && (picked().length || offered().length || dimensions().length || tagged().length || offeredTags().length)}>
            <View class="flex-row flex-wrap gap-(--space-2)" testID="phrases">
              {picked().map((id) => (
                <Chip
                  label={phrases().find((p) => p.id === id)?.text ?? id}
                  icon="quote"
                  tone={writing() === 'good' ? 'good' : 'bad'}
                  onRemove={() => picked.set(picked().filter((x) => x !== id))}
                />
              ))}
              {tagged().map((t) => (
                <Chip label={t} icon="hash" tone="raised" onRemove={() => tagged.set(tagged().filter((x) => x !== t))} testID={`tagged-${t}`} />
              ))}
              {dimensions().map((d) => (
                <DimensionChip id={d.id} name={d.name} />
              ))}
              {offeredTags().map((o) => (
                <Chip
                  label={o.fresh ? tr('preview.new_tag', { tag: o.tag }) : o.tag}
                  icon="hash"
                  tone="raised"
                  onPress={() => tag(o.tag)}
                  testID={`tag-${o.tag}`}
                />
              ))}
              {offered().map((p) => (
                <Chip label={`${p.text} · ${p.uses}`} icon="plus" tone="raised" onPress={() => pick(p.id)} testID={`phrase-${p.text}`} />
              ))}
            </View>
          </If>
        </If>
      </Enter>
    </View>
  );
}

/**
 * A dimension as a chip. Press and drag sideways to score it: every STEP pixels is one point, the score shows while the
 * finger moves, and it holds on release. Unscored it starts from the middle; a tap on a scored chip clears it.
 */
const STEP = 20;
function DimensionChip(props: { id: string; name: string }) {
  const live = signal<number | null>(null);
  let x0 = 0;
  let from = 3;
  let moved = false;
  const score = () => live() ?? scores()[props.id];
  const set = (n: number | undefined) => {
    const { [props.id]: _cur, ...rest } = scores();
    scores.set(n === undefined ? rest : { ...rest, [props.id]: n });
  };
  const end = () => {
    if (live() !== null) set(live()!);
    else if (!moved && scores()[props.id] !== undefined) set(undefined);
    live.set(null);
  };
  return (
    <View
      onStartShouldSetResponder={() => true}
      onResponderGrant={(e) => {
        x0 = e.pageX;
        from = scores()[props.id] ?? 3;
        moved = false;
      }}
      onResponderMove={(e) => {
        const dx = e.pageX - x0;
        if (!moved && Math.abs(dx) < 4) return;
        moved = true;
        live.set(Math.max(1, Math.min(5, from + Math.round(dx / STEP))));
      }}
      onResponderRelease={end}
      onResponderTerminate={end}
      accessibilityLabel={tr('preview.rate', { name: props.name, score: score() ?? tr('preview.unrated') })}
      testID={`rate-${props.id}`}
      class={`h-7 flex-row items-center gap-(--space-2) rounded-(--radius-sm) px-(--space-3) select-none ${
        live() !== null ? 'bg-primary' : score() !== undefined ? 'bg-primary-container' : 'bg-surface-container-highest'
      }`}
    >
      <Text
        class={`text-(length:--type-body-small) leading-(--type-body-small-line) font-medium ${
          live() !== null ? 'text-primary-foreground' : score() !== undefined ? 'text-on-primary-container' : 'text-foreground'
        }`}
      >
        {props.name}
      </Text>
      {/* its number, nothing until it has one; while dragging, the five steps so the next one is in sight */}
      <If when={live() !== null}>
        <View class="flex-row items-center gap-(--space-1)">
          {[1, 2, 3, 4, 5].map((n) => (
            <View class={`h-3 w-1 rounded-(--radius-full) bg-primary-foreground ${n <= (live() ?? 0) ? '' : 'opacity-30'}`} />
          ))}
        </View>
      </If>
      <If when={score() !== undefined}>
        <Text
          class={`text-(length:--type-body-small) leading-(--type-body-small-line) font-semibold tabular-nums ${live() !== null ? 'text-primary-foreground' : 'text-on-primary-container'}`}
          testID={`rate-${props.id}-score`}
        >
          {String(score())}
        </Text>
      </If>
    </View>
  );
}

const KIND_NAME = (k: Tab['kind']) => tr(`preview.kind.${k}`);
const KIND_ICON: Record<Tab['kind'], IconName> = { composition: 'clapperboard', asset: 'shapes', reference: 'video', compare: 'git-compare' };

// Browser-style tabs: compositions and assets open side by side; each keeps its own playhead and selection.
function Tabs() {
  const items = computed(() => [
    { value: 'new:composition', title: tr('preview.new_composition') },
    ...(info()?.compositions ?? []).map((c) => ({ value: `composition:${c.name}`, title: `${tr('preview.kind.composition')} · ${c.title}` })),
    ...(info()?.assets ?? []).map((a) => ({ value: `asset:${a}`, title: `${tr('preview.kind.asset')} · ${a}` })),
    ...references().map((r) => ({ value: `reference:${r.path}`, title: `${tr('preview.reference')} · ${r.name}` })),
  ]);
  const title = (t: Tab) =>
    t.kind === 'composition'
      ? (info()?.compositions.find((c) => c.name === t.name)?.title ?? t.name)
      : t.kind === 'reference'
        ? (references().find((r) => r.path === t.name)?.name ?? t.name)
        : t.kind === 'compare'
          ? (t.compare?.title ?? tr('preview.kind.compare'))
          : t.name;
  // the open tabs scroll sideways inside what is left of the header. Arrows show when some are out of view (a mouse
  // wheel does not scroll sideways), the active one is scrolled into view, and + stays outside, always in reach.
  let strip: ScrollRef | undefined;
  const edges: { x: number; width: number }[] = [];
  const x = signal(0);
  const view = signal(0);
  const content = signal(0);
  const max = computed(() => Math.max(0, content() - view()));
  const to = (nx: number) => {
    const v = Math.max(0, Math.min(max(), nx));
    strip?.scrollTo({ x: v, animated: false });
    x.set(v);
  };
  effect(() => {
    // re-run when a tab opens or the strip is laid out, so a new active tab comes into view
    const box = edges[active()];
    const w = view();
    content();
    if (!box || !w) return;
    const now = untracked(x);
    if (box.x < now) to(box.x);
    else if (box.x + box.width > now + w) to(box.x + box.width - w + 16);
  });
  return (
    <View class="flex-1 flex-row items-center gap-(--space-1)">
      <If when={x() > 1}>
        <IconButton icon="chevron-left" label={tr('preview.tabs_back')} size="sm" onPress={() => to(x() - view() * 0.8)} testID="tabs-back" />
      </If>
      <Scroll
        horizontal
        class="flex-1"
        testID="tab-strip"
        ref={(r) => (strip = r)}
        scrollEventThrottle={50}
        onScroll={(e) => x.set(e.offset.x)}
        onLayout={(e) => view.set(e.bounds.size.width)}
      >
        <View class="flex-row items-center gap-(--space-2) pr-(--space-2)" onLayout={(e) => content.set(e.bounds.size.width)}>
          {tabs().map((t, i) => (
            <View
              class={`h-9 flex-row items-center rounded-(--radius-full) pr-(--space-2) ${i === active() ? 'bg-surface-container-lowest' : 'hover:bg-accent'}`}
              testID={`tab-${t.kind}-${t.name}`}
              onLayout={(e) => (edges[i] = { x: e.bounds.origin.x, width: e.bounds.size.width })}
            >
              <Press
                onPress={() => switchTab(i)}
                selected={i === active()}
                class="h-9 flex-row items-center gap-(--space-2) pl-(--space-4) pr-(--space-2)"
                accessibilityLabel={`${KIND_NAME(t.kind)} ${title(t)}`}
              >
                <Icon name={KIND_ICON[t.kind]} size={16} tone={i === active() ? 'primary' : 'muted-foreground'} />
                <Text
                  class={`max-w-48 truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) ${i === active() ? 'font-medium text-foreground' : 'text-muted-foreground'}`}
                >
                  {title(t)}
                </Text>
              </Press>
              <IconButton
                icon="x"
                label={tr('layout.close_panel', { name: title(t) })}
                size="sm"
                onPress={() => closeTab(i)}
                testID={`close-${t.kind}-${t.name}`}
              />
            </View>
          ))}
        </View>
      </Scroll>
      <If when={max() - x() > 1}>
        <IconButton icon="chevron-right" label={tr('preview.tabs_more')} size="sm" onPress={() => to(x() + view() * 0.8)} testID="tabs-more" />
      </If>
      <Picker
        items={items()}
        value={null}
        icon="plus"
        onChange={(v) => {
          if (v === 'new:composition') return openFormat('new');
          const [kind, ...rest] = v.split(':');
          openTab({ kind: kind as Tab['kind'], name: rest.join(':') });
        }}
        label={tr('preview.open_tab')}
        testID="open-tab"
      />
    </View>
  );
}

/** Whether a tab is open: a new project has none, and its preview says so rather than show an empty stage. */
const showing = computed(() => !!(composition() || asset() || reference()));

/**
 * A copy taken from another project says so, and that changing it changes only this project's copy (the default).
 * 也改原件 writes it back over the original there, after one confirmation, as a version the original project keeps.
 */
const confirming = signal(false);
const wrote = signal('');
effect(() => {
  composition();
  asset();
  confirming.set(false);
  wrote.set('');
});
function CopyNote() {
  const from = computed(() => timeline()?.from ?? null);
  const where = () => from()?.projectName ?? tr('common.another_project');
  const write = async () => {
    const kind = composition() ? 'composition' : 'asset';
    await op('update_original', { kind, name: composition() || asset() });
    confirming.set(false);
    wrote.set(tr('preview.wrote_back', { where: where() }));
    await refresh();
  };
  return (
    <If when={from()}>
      <View
        class="mx-(--space-7) mb-(--space-2) flex-row flex-wrap items-center gap-(--space-3) rounded-(--radius-lg) bg-secondary-container px-(--space-4) py-(--space-2)"
        testID="copy-note"
      >
        <Icon name="folder-input" size={16} tone="on-secondary-container" />
        <Text class="flex-1 text-(length:--type-body-small) leading-(--type-body-small-line) text-on-secondary-container">
          {wrote() || (confirming() ? tr('preview.write_back_confirm', { where: where(), name: from()?.name }) : tr('preview.copied_from', { where: where() }))}
        </Text>
        <If when={!wrote()}>
          <If
            when={confirming()}
            else={<Button label={tr('preview.update_original')} variant="text" size="sm" onPress={() => confirming.set(true)} testID="update-original" />}
          >
            <Button label={tr('common.cancel')} variant="text" size="sm" onPress={() => confirming.set(false)} testID="update-original-cancel" />
            <Button label={tr('preview.write_back')} variant="tonal" size="sm" onPress={() => void write()} testID="update-original-confirm" />
          </If>
        </If>
      </View>
    </If>
  );
}

function Toolbar() {
  const status = computed(() => {
    const l = lint();
    if (!l) return { label: tr('preview.checking'), tone: 'neutral' as const };
    if (l.errors) return { label: tr('preview.errors', { n: l.errors }), tone: 'bad' as const };
    if (l.warnings) return { label: tr('preview.warnings', { n: l.warnings }), tone: 'neutral' as const };
    return { label: tr('preview.checks_pass'), tone: 'good' as const };
  });
  return (
    <PanelHeader icon="video" title={tr('panel.preview')} handle={PREVIEW}>
      <Tabs />
      {/* a reference is pixels: nothing to check */}
      <If when={composition()}>
        <FormatChip />
      </If>
      <If when={showing() && !reference()}>
        <Chip label={status().label} icon={status().tone === 'bad' ? 'circle-exclamation-point' : 'shield-check'} tone={status().tone} testID="lint-status" />
      </If>
    </PanelHeader>
  );
}

/** "6.2", "6.2s", "0:06.2" or "1:02" as seconds; null when it is not a time. */
export function parseTime(text: string): number | null {
  const m = text
    .trim()
    .replace(/s$/, '')
    .match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/);
  return m ? Number(m[1] ?? 0) * 60 + Number(m[2]) : null;
}

/**
 * The time under the preview as one chip: the left half switches what it counts (a timestamp or frames), the right
 * half shows where the playhead is and takes a time or a frame number to go to, following as it is typed.
 */
function Clock(props: { jump: string; onJump: (v: string) => void }) {
  const fps = () => timeline()?.fps ?? 30;
  const d = () => timeline()?.duration ?? 0;
  const frames = () => timeUnit() === 'frame';
  const editing = signal(false);
  let field: InputRef | undefined;
  const now = () => (frames() ? String(Math.round(playhead() * fps())) : stamp(playhead()));
  const go = (v: string) => {
    const t = frames() ? (/^\d+$/.test(v.trim()) ? Number(v.trim()) / fps() : null) : parseTime(v);
    if (t === null) return;
    playing.set(false);
    seek(Math.min(t, Math.max(0, d() - 1 / fps())));
  };
  return (
    <View class="h-10 flex-row items-center rounded-(--radius) bg-muted" testID="clock-chip">
      <Press
        onPress={() => setTimeUnit(frames() ? 'time' : 'frame')}
        accessibilityLabel={frames() ? tr('preview.in_frames') : tr('preview.in_seconds')}
        class="h-10 flex-row items-center gap-(--space-1) rounded-l-(--radius) pl-(--space-3) pr-(--space-2) hover:bg-accent"
        testID="clock-unit"
      >
        <Icon name={frames() ? 'film' : 'clock'} size={16} tone="muted-foreground" />
        <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-muted-foreground">
          {frames() ? tr('preview.frames_unit') : tr('preview.seconds_unit')}
        </Text>
      </Press>
      <Input
        value={editing() ? props.jump : now()}
        onChange={({ value }) => {
          props.onJump(value);
          // the frame follows as it is typed
          go(value);
        }}
        onFocus={() => {
          editing.set(true);
          props.onJump('');
        }}
        onBlur={() => editing.set(false)}
        onSubmit={() => {
          // Return goes there and gives the keys back to the shortcuts
          props.onJump('');
          editing.set(false);
          field?.blur();
        }}
        ref={(r: InputRef) => (field = r)}
        placeholder={now()}
        accessibilityLabel={frames() ? tr('preview.go_frame') : tr('preview.go_time')}
        class="h-10 w-24 px-(--space-2) tabular-nums text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground placeholder:text-muted-foreground"
        testID="clock"
      />
    </View>
  );
}

export function PreviewPane() {
  const jump = signal('');
  // the frame fits the room it has, by width and by height, at the composition's aspect
  const room = signal({ width: 0, height: 0 });
  const size = computed(() => {
    const w = timeline()?.width ?? 16,
      h = timeline()?.height ?? 9;
    const k = Math.max(0, Math.min(room().width / w, room().height / h));
    return { width: Math.floor(w * k), height: Math.floor(h * k) };
  });
  const d = computed(() => timeline()?.duration ?? 1);
  return (
    <Panel testID="panel-preview">
      <Toolbar />
      <CopyNote />
      <View
        class="flex-1 items-center justify-center px-(--space-7)"
        onLayout={(e) => room.set({ width: e.bounds.size.width - 48, height: e.bounds.size.height })}
      >
        <If when={showing()} else={<Empty icon="clapperboard" title={tr('preview.empty_title')} body={tr('preview.empty_body')} />}>
          <If when={!comparing()} else={<CompareStage room={room()} />}>
            <View style={{ width: size().width, height: size().height }}>
              <View ref={spot('stage-frame')} class="absolute inset-0 overflow-hidden bg-surface-container-lowest" testID="stage-frame">
                <If when={stageHtml()}>
                  <WebView
                    ref={(r) => (web = r)}
                    html={stageHtml()}
                    baseUrl={`${base()}/runtime/stage.html`}
                    scrollable={false}
                    onMessage={(e) => onMessage(e.data)}
                    class="absolute inset-0"
                    testID="stage"
                  />
                </If>
                {/* the stage says when it has drawn the composition: until then a person sees that it is loading, and the
                native check (test/native.test.tsx) can tell a stage that never loaded from a picture that misses the WebView */}
                <If
                  when={ready()}
                  else={
                    <View class="absolute inset-0 items-center justify-center" style={{ pointerEvents: 'none' }} testID="stage-loading">
                      <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                        {stageHtml() ? tr('preview.loading') : tr('preview.no_server')}
                      </Text>
                    </View>
                  }
                >
                  <View class="absolute left-0 top-0 h-px w-px" style={{ pointerEvents: 'none' }} testID="stage-ready" />
                </If>
                <PickedRegion width={size().width} />
              </View>
              <Canvas width={size().width} height={size().height} />
              <Outlines width={size().width} />
              <If when={selection() || writing()}>
                <FeedbackCard width={size().width} height={size().height} room={room()} />
              </If>
            </View>
          </If>
        </If>
      </View>
      <If when={showing()}>
        <View class="gap-(--space-3) px-(--space-7) pb-(--space-3) pt-(--space-3)">
          <View class="flex-row items-center gap-(--space-4)">
            <IconButton
              icon={playing() ? 'pause' : 'play'}
              label={playing() ? tr('preview.pause') : tr('preview.play')}
              variant="filled"
              onPress={() => playing.set(!playing())}
              testID="play"
            />
            <View class="flex-1">
              <Slider
                value={playhead()}
                min={0}
                max={Math.max(d() - 1 / 30, 0.01)}
                step={1 / 30}
                onChange={({ value }) => {
                  playing.set(false);
                  playhead.set(value as number);
                }}
                accessibilityLabel={tr('preview.time')}
                class="h-8 justify-center"
                trackClass="h-1 rounded-(--radius-full) bg-muted"
                rangeClass="rounded-(--radius-full) bg-primary"
                thumbClass="h-4 w-4 rounded-(--radius-full) bg-primary"
              />
            </View>
            <Clock jump={jump()} onJump={jump.set} />
          </View>
        </View>
      </If>
    </Panel>
  );
}

export { quote };
