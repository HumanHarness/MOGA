// A change before and after, as pictures: a compare tab in the preview shows the composition (or an asset) as it was
// before the change and as the change left it, playing in step on the one playhead. Side by side, a wipe dragged
// across one frame, or the old one laid over the new (onion skin), as an image diff shows two pictures. A person
// can look at the whole frame (an element's effect on the picture), only the element, or an asset on its own. Under
// the frames, the change on the timeline: a bar for each element it touched (new, removed, changed), and for the one
// looked at, what it did field by field and the buttons to keep it or take it back. With no preview on screen (the
// chat-only layout), 反馈与历史 draws the same frames itself, with a play button and a bar of their own.
import { inContent } from '../ui/zoom';
import { LOOK } from '../ui/labels';
import { compositionIcon, compositionLabel, elementIcon, elementLabel } from './labels';
import { computed, effect, keymap, signal, Storage, Text, View, WebView, type JSX, type WebViewRef } from 'nsh';
import { Popover } from 'nsh/base';
import { base, WEB, type Region, type Unit } from '../api';
import { Box } from '../ui/pick-box';
import { activeTab, compareLength, duration, lang, mode, playhead, playing, revision, stamp, timeline } from '../store';
import { Slider } from '../ui/scrub';
import { Chip, ChipGroup } from '../ui/chip';
import { Icon } from '../ui/icon';
import { Hint, IconButton } from '../ui/button';
import { changedSpan, changes, focused, leaf, loopOf, looping, openCompare, setLooping, tuning, unitName, unitWhat, whole } from './review';
import { wheelScrub, type Wheel } from './wheel-scrub';
import { t as tr } from 'nsh/i18n';
import { drawn } from './choices';
import { bind, onScope, perScope, scoped, scopeEffect } from '../scope';
import { isOpen, PREVIEW } from '../panels';

/** The tab in front is a compare tab. */
export const comparing = () => activeTab()?.kind === 'compare';
// these read straight off the tab, not kept in computeds of their own: one made from activeTab could keep the tab it
// saw while a compare tab was opening, and show no change (nor its stages) once it was in front
export const target = () => activeTab()?.compare ?? null;
export const units = () => {
  const t = target();
  return t ? (changes()[`${t.from}..${t.to}`]?.units ?? []) : [];
};
const unit = () => (whole() ? null : (units().find((u) => u.id === focused()) ?? null));
/** The step's elements on what the tab shows (its composition, or its asset). */
const stepUnits = () => {
  const t = target();
  return units().filter((u) => (t?.composition ? u.composition === t.composition : !t?.asset || u.asset === t.asset));
};
/** Where the step's changes lie, on each side: drawn on the timeline, and what "align the changes" lines up. */
export const spans = () => ({ before: changedSpan(stepUnits(), 'before'), after: changedSpan(stepUnits(), 'after') });
/** The compositions the step changed: a step that reached several is looked at one composition at a time. */
const touched = () => [...new Set(units().flatMap((u) => (u.composition ? [u.composition] : [])))];

/** The elements of the step in order, gone through one at a time: ↑ ↓, or the arrows beside its title. */
export function stepBy(by: 1 | -1) {
  const list = stepUnits();
  const t = target();
  if (!t || !list.length) return;
  const k = list.findIndex((u) => u.id === focused());
  const next = list[k < 0 ? (by > 0 ? 0 : list.length - 1) : k + by];
  if (next) openCompare({ from: t.from, to: t.to, title: t.title, unit: next, instead: true });
}
/** Where the element looked at is among the step's (from 0, -1 for the whole step), and how many there are. */
export const stepPlace = () => {
  const list = stepUnits();
  return { k: list.findIndex((u) => u.id === focused()), n: list.length };
};
// ↑ ↓ go through the step's elements while a step is compared (a text field keeps its own arrows)
scopeEffect(() => {
  if (!comparing() || stepUnits().length < 2) return;
  return keymap.bind({ up: () => stepBy(-1), down: () => stepBy(1) });
});
export type Look = 'side' | 'wipe' | 'onion' | 'before' | 'after'; // PROTOTYPE: before/after alone, the chat's 改前 / 改后
export const look = scoped<Look>('side');
/** The look the person picked themselves: kept from element to element and step to step (and remembered), where it
 * would otherwise follow the kind of change. */
const picked = scoped<Look | null>(null);
onScope(
  (w) =>
    void Storage.getItem('moga.compare-look').then((v) => {
      if (v === 'side' || v === 'wipe' || v === 'onion') picked.of(w).set(v);
    }),
);
export function pickLook(l: Look) {
  look.set(l);
  picked.set(l);
  void Storage.setItem('moga.compare-look', l);
}
/** Where the wipe is (0–1 of the frame from the left), or how much of the old one over the new. */
const split = scoped(0.5);
/** The whole frame, only the element looked at, or an asset alone. */
const scope = scoped<'frame' | 'solo' | 'alone'>('frame');
scopeEffect(() => {
  // a new element looked at: back to the whole frame, unless it is an asset seen alone
  focused();
  if (scope() === 'alone' && !target()?.asset) scope.set('frame');
});

/** A change that moved in time is played from each side's own entrance (element), or at the same clock time; a whole
 * step from the start of each side's changes (span), so a stretch that moved or grew starts together on both. */
const align = scoped<'element' | 'clock' | 'span'>('clock');
const moved = (u: Unit | null) => !!u && (u.change === 'retimed' || u.change === 'both') && !!u.before && !!u.after;
// side by side unless the person picked another look; a move played from each side's own entrance
const applied = perScope(() => ({ key: '' }));
scopeEffect(() => {
  const u = unit();
  const t = target();
  // the whole step: side by side, at the same clock time, once per step looked at
  if (whole()) {
    const key = t ? `${t.from}..${t.to}:${t.composition ?? t.asset ?? ''}` : '';
    if (key === applied().key) return;
    applied().key = key;
    look.set(picked() ?? 'side');
    align.set('clock');
    if (scope() === 'solo') scope.set('frame');
    return;
  }
  // once per element looked at: a reload of the changes keeps what the person chose since
  if (!u || u.id === applied().key) return;
  applied().key = u.id;
  look.set(picked() ?? 'side');
  if (!picked()) split.set(0.5);
  // a move in time is seen at one moment where one side has it and the other not yet (or no more)
  align.set('clock');
});
/** The stretch that plays over and over: the element looked at in 反馈与历史, while looping is on (review.tsx loopOf). */
export const loopOverride = scoped<{ from: number; to: number } | null | undefined>(undefined); // PROTOTYPE: the chat's own loop
export const loopSpan = () => {
  if (loopOverride() !== undefined) return inline() && looping() ? loopOverride() : null;
  const u = unit();
  return inline() && looping() && u ? loopOf(u) : null;
};
/** A wheel over the frames moves the playhead as it does over the preview (wheel-scrub.ts): two fingers sideways on a
 * touchpad, Shift or a mouse wheel scrub, Alt steps a frame. */
const scrub = (e: Wheel, width: number) => {
  const t = wheelScrub(e, playhead(), duration(), width, timeline()?.fps ?? 30);
  if (t === null) return;
  playing.set(false);
  playhead.set(t);
};
/** Over a frame: hears the wheel (a stage's page would keep it), and, laid over each other, a drag sideways that sets
 * how much of the old one shows. Side by side, a press or a drag changes nothing: the look changes only when picked. */
function DragLayer(props: { width: number; left?: number }) {
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  // the drag goes on from the point pressed, by how far the pointer went
  let from = { x: 0, split: 0.5 };
  const grant = (e: { locationX: number; pageX: number }) => {
    playing.set(false);
    from = { x: e.pageX, split: clamp(((props.left ?? 0) + e.locationX) / props.width) };
    split.set(from.split);
  };
  const move = (e: { pageX: number }) => split.set(clamp(from.split + (e.pageX - from.x) / props.width));
  return (
    <View
      class="absolute inset-0"
      onWheel={bind((e) => scrub(e, props.width))}
      onStartShouldSetResponder={() => look() !== 'side'}
      onResponderGrant={(e) => grant(inContent(e))}
      onResponderMove={(e) => move(inContent(e))}
      accessibilityLabel={tr('compare.drag')}
      testID="compare-drag"
    />
  );
}
/** How much earlier or later the before side plays than the after side. */
const delta = () => {
  const u = unit();
  const s = spans();
  if (whole()) return align() === 'span' && s.before && s.after ? s.before.from - s.after.from : 0;
  return align() === 'element' && moved(u) ? u!.before!.enter - u!.after!.enter : 0;
};
/** How far the before side's times sit from the playhead's (the timeline draws its changes there). */
export const beforeShift = () => delta();
/** The changes start at different times on the two sides: lining them up is worth offering. */
const shifted = () => {
  const s = spans();
  return !!s.before && !!s.after && Math.abs(s.before.from - s.after.from) > 0.001;
};
const clock = (t: number) => {
  const m = Math.floor(t / 60);
  return `${m}:${(t - m * 60).toFixed(1).padStart(4, '0')}`;
};
/** Each side's length: past it, a side holds its last frame (a scene deleted makes the video shorter). */
const lengths = { before: scoped(Infinity), after: scoped(Infinity) };
// the playhead runs to the end of the longer side (the before side shifted by how it is lined up), so a step that made
// the video longer or shorter is seen to its end on both
scopeEffect(() => {
  if (!target()) return compareLength.set(0);
  const b = lengths.before(),
    a = lengths.after();
  const ends = [b - delta(), a].filter((x) => Number.isFinite(x) && x > 0);
  compareLength.set(ends.length ? Math.max(...ends) : 0);
});
/** The words in a frame's corner: which side, at what time, or that it is not there. */
const sideLabel = (side: 'before' | 'after') => {
  const u = unit();
  const name = side === 'before' ? tr('compare.before') : tr('compare.after');
  const t = Math.max(0, playhead() + (side === 'before' ? delta() : 0));
  const end = lengths[side]();
  const at = t >= end ? `${name} · ${clock(end)} · ${tr('compare.ended')}` : `${name} · ${clock(t)}`;
  if (u?.change === 'added' && side === 'before') return `${at} · ${tr('compare.not_yet', { name: unitName(u) })}`;
  if (u?.change === 'removed' && side === 'after') return `${at} · ${tr('compare.deleted', { name: unitName(u) })}`;
  // taken back: what the agent made is still shown, as what was taken back
  if (u && side === 'after' && (u.decision === 'rolled_back' || u.now === 'before')) return `${at} · ${tr('compare.taken_back')}`;
  return at;
};

const html = scoped('');
scopeEffect(() => {
  const set = html.set;
  fetch(`${base()}/runtime/stage.html`)
    .then((r) => r.text())
    .then(set)
    .catch(() => set(''));
});

/** The layers to solo: the element looked at, or every layer an asset is used by. */
const soloLayers = () => {
  const u = unit();
  if (scope() !== 'solo' || !u) return [];
  if (u.kind === 'layer') return [u.layer!];
  if (u.kind === 'asset') return (timeline()?.tracks ?? []).filter((t) => t.asset === u.asset).flatMap((t) => t.parts.map((p) => p.layer));
  return [];
};

/** One version on its own stage page. */
function Stage(props: { version: string; side: 'before' | 'after'; testID: string; delta?: number }) {
  const t = () => Math.max(0, playhead() + (props.delta ?? 0));
  let web: WebViewRef | null = null;
  const ready = signal(false);
  /** Why nothing shows yet: still loading, the version has no such thing, or it could not be loaded. */
  const why = signal<'loading' | 'missing' | 'failed'>('loading');
  /** The version's length: past its end (a scene deleted, the video shorter) it holds its last frame, not a blank. */
  const length = () => lengths[props.side]();
  const at = () => Math.max(0, Math.min(t(), length() - 1 / 30));
  let tries = 0;
  const post = (m: object) => web?.postMessage(JSON.stringify(m));
  const load = () => {
    const t = target();
    if (!t) return;
    const alone = (scope() === 'alone' && t.asset) || !t.composition;
    const what: Record<string, string> = alone ? { asset: t.asset! } : { composition: t.composition! };
    const n = ++tries;
    why.set('loading');
    // the before side changes the element looked at alone: everything else as it is after
    // the whole step: the before side is the old version entire, unchanged parts and its own length included
    const only: Record<string, string> =
      props.side === 'before' && props.version !== 'now' && !whole() && focused() && t.to ? { unit: focused()!, on: t.to } : {};
    const msg = {
      type: 'load',
      ...what,
      ...(props.version !== 'now' ? { version: props.version } : {}),
      ...only,
      theme: mode(),
      ...(lang() ? { lang: lang() } : {}),
    };
    if (!WEB) post(msg);
    // on the web the stage's frame has no origin of its own and cannot fetch: the app hands it the version's document,
    // as the preview does (features/preview.tsx)
    else
      void fetch(
        `${base()}/api/stage?${new URLSearchParams({ ...what, ...(props.version !== 'now' ? { version: props.version } : {}), ...only, ...(lang() ? { lang: lang()! } : {}), inline: '1' })}`,
      )
        .then(async (r) => {
          const s = (await r.json()) as { doc?: unknown; tokens?: unknown };
          // the server answers 404 when the version has no such composition or asset
          if (s.doc) post({ ...msg, ...s });
          else if (n === tries) why.set(r.status === 404 ? 'missing' : 'failed');
        })
        .catch(() => n === tries && why.set('failed'));
    // slow or stuck: say so, rather than claim the version lacks it
    setTimeout(() => n === tries && !ready() && why() === 'loading' && why.set('failed'), 10000);
  };
  effect(() => {
    target();
    if (props.side === 'before') {
      focused();
      whole();
    }
    scope();
    lang();
    revision();
    ready.set(false);
    lengths[props.side].set(Infinity);
    load();
  });
  effect(() => post({ type: 'theme', theme: mode() }));
  effect(() => {
    if (ready()) post({ type: 'frame', t: at() });
  });
  effect(() => {
    if (ready()) post({ type: 'solo', layers: soloLayers(), hidden: [] });
  });
  // the changed elements, followed while they are outlined: the stage says where each is as the frame changes
  effect(() => {
    const picks = marks() && look() === 'side' ? marked() : [];
    if (!picks.length) markBoxes[props.side].set([]);
    if (ready()) post({ type: 'follow', picks });
  });
  // the person's tuned values over the agent's version; let go, the agent's again
  let tuned = false;
  effect(() => {
    const v = props.side === 'after' ? tuning() : null;
    // a token's value, so one made while tuning draws before the stage has it
    const where = target()?.composition;
    const values = Object.entries(v?.values ?? {}).map(([path, value]) => ({ path, value: drawn(value, where, mode() === 'dark') }));
    if (!ready() || (!values.length && !tuned)) return;
    tuned = values.length > 0;
    post({ type: 'tune', values });
  });
  const message = (data: string) => {
    let m: { type: string; duration?: number; message?: string; boxes?: Mark[] };
    try {
      m = JSON.parse(data);
    } catch {
      return;
    }
    if (m.type === 'hello') load();
    else if (m.type === 'loaded') {
      lengths[props.side].set(m.duration && m.duration > 0 ? m.duration : Infinity);
      ready.set(true);
      post({ type: 'frame', t: at() });
      post({ type: 'solo', layers: soloLayers(), hidden: [] });
    } else if ((m.type === 'boxes' || m.type === 'time') && m.boxes) markBoxes[props.side].set(marks() ? m.boxes : []);
    else if (m.type === 'error') why.set((m.message ?? '').includes('not found:') ? 'missing' : 'failed');
  };
  return (
    <View class="absolute inset-0 overflow-hidden bg-surface-container-lowest">
      <If when={html()}>
        <WebView
          ref={(r) => (web = r)}
          html={html()}
          baseUrl={`${base()}/runtime/stage.html`}
          scrollable={false}
          onMessage={bind((e) => message(e.data))}
          class="absolute inset-0"
          testID={props.testID}
        />
      </If>
      <If when={!ready()}>
        <View class="absolute inset-0 items-center justify-center" style={{ pointerEvents: 'none' }}>
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
            {why() === 'missing' ? tr('compare.missing') : why() === 'failed' ? tr('compare.failed') : tr('common.loading')}
          </Text>
        </View>
      </If>
    </View>
  );
}

/** Whether the frames carry their corner tags (side and time): off, the corners of the picture can be seen. */
const labels = scoped(true);
onScope((w) => void Storage.getItem('moga.compare-labels').then((v) => v === 'off' && labels.of(w).set(false)));
function toggleLabels() {
  labels.set(!labels());
  void Storage.setItem('moga.compare-labels', labels() ? 'on' : 'off');
}

/** Whether the changed elements are outlined on both frames side by side, as a picked one is on the preview. */
const marks = scoped(false);
onScope((w) => void Storage.getItem('moga.compare-marks').then((v) => v === 'on' && marks.of(w).set(true)));
function toggleMarks() {
  marks.set(!marks());
  void Storage.setItem('moga.compare-marks', marks() ? 'on' : 'off');
}
/** The changed elements to outline: the one looked at, or every element the step changed. */
const marked = () =>
  (whole() ? stepUnits() : unit() ? [unit()!] : []).filter((u) => u.kind === 'layer' && u.layer).map((u) => ({ scene: u.scene ?? '', layer: u.layer! }));
/** Where each side's stage draws them on the frame shown (it answers as the frame changes); an element a side lacks
 * (added, removed) is outlined on the other only. */
type Mark = { layer: string; box: Region };
const markBoxes = { before: scoped<Mark[]>([]), after: scoped<Mark[]>([]) };
function Marks(props: { side: 'before' | 'after'; width: number }) {
  const W = () => timeline()?.width ?? 1920,
    H = () => timeline()?.height ?? 1080;
  const k = () => props.width / W();
  // a layer over (nearly) the whole frame, a background or a grain, would only tint it all: those are not outlined
  const shown = () => markBoxes[props.side]().filter((b) => b.box.w * b.box.h < 0.8 * W() * H());
  return (
    <If when={marks()}>
      <View class="absolute inset-0 overflow-hidden" style={{ pointerEvents: 'none' }}>
        {shown().map((b) => (
          <Box
            box={b.box}
            name={b.layer}
            icon={elementIcon(b.layer)}
            strong
            k={k()}
            frame={{ w: W(), h: H() }}
            label={elementLabel(b.layer)}
            testID={`compare-mark-${props.side}`}
          />
        ))}
      </View>
    </If>
  );
}

/** A tag in a frame's corner: which side it is. */
function Side(props: { label: string; right?: boolean }) {
  return (
    <If when={labels()}>
      <View
        class={`absolute top-(--space-2) ${props.right ? 'right-(--space-2)' : 'left-(--space-2)'} rounded-(--radius-sm) bg-foreground px-(--space-2) py-(--space-1)`}
        style={{ pointerEvents: 'none' }}
      >
        <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-background">{props.label}</Text>
      </View>
    </If>
  );
}

export function Frames(props: { width: number; height: number; stacked?: boolean }) {
  const w = () => props.width,
    h = () => props.height;
  const drag = (x: number) => split.set(Math.max(0, Math.min(1, x / w())));
  const one = () => (look() === 'before' || look() === 'after' ? look() : null);
  return (
    <If
      when={!one()}
      else={
        <View style={{ width: w(), height: h() }} testID={`compare-${look()}`}>
          <If when={one() === 'before'} else={<Stage version={target()!.to} side="after" testID="stage-after" />}>
            <Stage version={target()!.from} side="before" testID="stage-before" delta={delta()} />
          </If>
          <Side label={sideLabel(one() as 'before' | 'after')} />
        </View>
      }
    >
      <If
        when={look() !== 'side'}
        else={
          <View class={`${props.stacked ? 'flex-col' : 'flex-row'} gap-(--space-4)`} testID="compare-side">
            <View style={{ width: w(), height: h() }}>
              <Stage version={target()!.from} side="before" testID="stage-before" delta={delta()} />
              <DragLayer width={w()} />
              <Marks side="before" width={w()} />
              <Side label={sideLabel('before')} />
            </View>
            <View style={{ width: w(), height: h() }}>
              <Stage version={target()!.to} side="after" testID="stage-after" />
              <DragLayer width={w()} />
              <Marks side="after" width={w()} />
              <Side label={sideLabel('after')} />
            </View>
          </View>
        }
      >
        <View style={{ width: w(), height: h() }} testID={`compare-${look()}`}>
          <Stage version={target()!.to} side="after" testID="stage-after" />
          <If
            when={look() === 'wipe'}
            else={
              <>
                <View class="absolute inset-0" style={{ opacity: split(), pointerEvents: 'none' }}>
                  <Stage version={target()!.from} side="before" testID="stage-before" delta={delta()} />
                </View>
                <DragLayer width={w()} />
              </>
            }
          >
            <View class="absolute left-0 top-0 overflow-hidden" style={{ width: Math.round(w() * split()), height: h(), pointerEvents: 'none' }}>
              <View style={{ width: w(), height: h() }}>
                <Stage version={target()!.from} side="before" testID="stage-before" delta={delta()} />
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
              onWheel={bind((e) => scrub(e, w()))}
              accessibilityLabel={tr('compare.drag')}
              testID="wipe"
            />
          </If>
          <Side label={sideLabel('before')} />
          <Side label={sideLabel('after')} right />
        </View>
      </If>
    </If>
  );
}

/** A value in a few characters: motion by its presets' names (pop, press), never raw JSON for a list of steps. */
const short = (v: unknown): string => {
  if (v === undefined) return tr('compare.none');
  const named = (x: unknown) => (x && typeof x === 'object' && 'use' in x ? String((x as { use: unknown }).use) : null);
  if (Array.isArray(v) && v.length && v.every(named)) return v.map(named).join(tr('common.list_sep'));
  if (named(v)) return named(v)!;
  if (v && typeof v === 'object') return Array.isArray(v) ? tr('compare.items', { n: v.length }) : '…';
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > 14 ? s.slice(0, 13) + '…' : s;
};
/** The words on an element's chip: its name and, for one field, the value before and after. */
/** What a change did to an element, in a line: logo · fontSize 160 → 200, sub · 入场 0:00.6 → 0:01.2. */
export function chipText(u: Unit) {
  if (u.change === 'added') return `${unitName(u)} · ${tr('review.added')}`;
  if (u.change === 'removed') return `${unitName(u)} · ${tr('review.removed')}`;
  if (u.was) return `${unitName(u)} · ${u.was.scene} → ${u.scene}`;
  if (moved(u) && Math.abs(u.before!.enter - u.after!.enter) > 0.001)
    return `${unitName(u)} · ${tr('compare.enter')} ${clock(u.before!.enter)} → ${clock(u.after!.enter)}`;
  const f = u.fields.length === 1 && u.status === 'changed' ? u.fields[0]! : null;
  // a list of steps whose names did not change (a preset's timing or strength): say what kind, not the same names twice
  return f && short(f.before) !== short(f.after)
    ? `${unitName(u)} · ${leaf(f.path).replace(/^props\./, '')} ${short(f.before)} → ${short(f.after)}`
    : `${unitName(u)} · ${u.change === 'restyled' ? tr('compare.restyled') : u.change === 'both' ? tr('compare.restyled_retimed') : unitWhat(u)}`;
}

/** How the two versions are looked at, set once and rarely: behind a gear in the 反馈与历史 panel's header, so the panel
 * keeps its room for the frames and the change. The frames themselves are dragged to wipe between the two (or to set
 * how much of the old one shows), so the look is a default rather than a control used each time. In sections: the
 * look (side by side, a wipe, the old one over the new; the last two scrubbed for where or how much), what the frames
 * show (the whole frame, the element alone, an asset alone), how the two line up in time when a change moved, and the
 * frames' corner tags. */
const setting = scoped(false);
function Section(props: { title: string; children: JSX.Element | JSX.Element[]; testID?: string }) {
  return (
    <View class="gap-(--space-2)" testID={props.testID}>
      <Text class="px-(--space-1) text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground">{props.title}</Text>
      <View class="flex-row flex-wrap gap-(--space-2)">{props.children}</View>
    </View>
  );
}
export function CompareSettings() {
  const SCOPE_ICON = { frame: 'scan', solo: 'focus', alone: 'shapes' } as const;
  const SCOPE_WORDS = { frame: 'chat.whole_frame', solo: 'compare.solo', alone: 'compare.alone' } as const;
  const scopes = () =>
    (['frame', 'solo', 'alone'] as const).filter(
      (s) => s === 'frame' || (s === 'solo' ? unit()?.kind === 'layer' || unit()?.kind === 'asset' : !!target()?.asset),
    );
  const lookChip = (l: 'wipe' | 'onion') => (
    <Chip
      label={tr(`compare.${l}`)}
      icon={l === 'wipe' ? 'git-compare' : 'layers'}
      selected={look() === l}
      count={look() === l ? `${Math.round(split() * 100)}%` : undefined}
      onPress={() => (look() === l ? undefined : (pickLook(l), split.set(0.5)))}
      scrub={{
        value: look() === l ? split() : 0.5,
        min: 0,
        max: 1,
        step: 0.01,
        onChange: (v) => {
          if (look() !== l) pickLook(l);
          playing.set(false);
          split.set(v);
        },
      }}
      hint={tr(l === 'wipe' ? 'compare.wipe_at' : 'compare.onion_strength')}
      testID={`look-${l}`}
    />
  );
  const aligns = () => moved(unit()) || (whole() && shifted());
  return (
    <If when={comparing() && target()}>
      <Popover
        open={setting()}
        onOpenChange={({ open }) => setting.set(open)}
        placement="bottom"
        align="end"
        offset={6}
        popupClass="w-80 gap-(--space-4) rounded-(--radius) bg-surface-container-highest p-(--space-4) shadow-lg"
        trigger={
          <View
            testID="compare-settings"
            accessibilityLabel={tr('compare.settings')}
            tooltip={<Hint>{tr('compare.settings')}</Hint>}
            class={`h-8 w-8 items-center justify-center rounded-(--radius-full) ${setting() ? 'bg-secondary-container' : 'hover:bg-accent'}`}
          >
            <Icon name="settings" size={16} tone={setting() ? 'on-secondary-container' : 'muted-foreground'} />
          </View>
        }
      >
        <View class="gap-(--space-4)" testID="compare-settings-menu">
          <Section title={tr('compare.look_title')} testID="group-look">
            <Chip label={tr('compare.side')} icon="panels-top-left" selected={look() === 'side'} onPress={() => pickLook('side')} testID="look-side" />
            {lookChip('wipe')}
            {lookChip('onion')}
          </Section>
          <If when={scopes().length > 1}>
            <Section title={tr('compare.shows')} testID="group-scope">
              {scopes().map((x) => (
                <Chip label={tr(SCOPE_WORDS[x])} icon={SCOPE_ICON[x]} selected={scope() === x} onPress={() => scope.set(x)} testID={`compare-scope-${x}`} />
              ))}
            </Section>
          </If>
          <If when={aligns()}>
            <Section title={tr('compare.timing')} testID="group-align">
              <Chip label={tr('compare.align_clock')} icon="clock" selected={align() === 'clock'} onPress={() => align.set('clock')} testID="align-clock" />
              <If when={moved(unit())}>
                <Chip
                  label={tr('compare.align_enter')}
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
              </If>
              <If when={whole() && shifted()}>
                <Chip
                  label={tr('compare.align_span')}
                  icon="clock"
                  selected={align() === 'span'}
                  onPress={() => {
                    align.set('span');
                    // lined up by the changes: from where they start
                    const a = spans().after;
                    if (!a) return;
                    playing.set(false);
                    playhead.set(a.from);
                  }}
                  testID="align-span"
                />
              </If>
            </Section>
          </If>
          <Section title={tr('compare.on_frames')}>
            <Chip
              label={tr('compare.labels')}
              icon={labels() ? 'captions' : 'captions-off'}
              selected={labels()}
              onPress={toggleLabels}
              testID="compare-labels-chip"
            />
            <If when={look() === 'side'}>
              <Chip label={tr('compare.marks')} icon="scan" selected={marks()} onPress={toggleMarks} testID="compare-marks-chip" />
            </If>
          </Section>
        </View>
      </Popover>
    </If>
  );
}

/** What stays in the panel over the change: a step that changed several compositions is seen one composition at a time,
 * each whole. */
export function CompareControls() {
  return (
    <If when={whole() && touched().length > 1}>
      <View class="px-(--space-2)">
        <ChipGroup testID="group-composition">
          {touched().map((c) => (
            <Chip
              label={c}
              icon={compositionIcon(c)}
              ink={LOOK[compositionLabel(c)].ink}
              selected={target()?.composition === c}
              onPress={() => openCompare({ from: target()!.from, to: target()!.to, title: target()!.title, composition: c, instead: true })}
              testID={`compare-composition-${c}`}
            />
          ))}
        </ChipGroup>
      </View>
    </If>
  );
}

/** In the preview's header while a compare tab is in front: whether the frames carry their corner tags (side and time),
 * and, side by side, whether the changed elements are outlined. */
export function CompareLabels() {
  return (
    <If when={comparing()}>
      <IconButton
        icon={labels() ? 'captions' : 'captions-off'}
        label={tr('compare.labels')}
        size="sm"
        selected={labels()}
        onPress={toggleLabels}
        testID="compare-labels"
      />
      {/* side by side: the changed elements outlined on both frames */}
      <If when={look() === 'side'}>
        <IconButton icon="scan" label={tr('compare.marks')} size="sm" selected={marks()} onPress={toggleMarks} testID="compare-marks" />
      </If>
    </If>
  );
}

/** What the preview shows in a compare tab, in the room the stage would have: the frames get all of it. */
export function CompareStage(props: { room: { width: number; height: number } }) {
  const frame = computed(() => {
    const aw = timeline()?.width ?? 16,
      ah = timeline()?.height ?? 9;
    // the frames take all the room: how they are looked at, and the verdicts, are in the review side panel
    const H = Math.max(80, props.room.height - 24),
      W = props.room.width;
    const fit = (w: number, h: number) => Math.max(0, Math.min(w / aw, h / ah));
    if (look() !== 'side') {
      const k = fit(W, H);
      return { width: Math.floor(aw * k), height: Math.floor(ah * k), stacked: false };
    }
    // side by side, or one over the other: whichever gives the two frames more room
    const row = fit((W - 16) / 2, H),
      col = fit(W, (H - 16) / 2);
    const k = Math.max(row, col);
    return { width: Math.floor(aw * k), height: Math.floor(ah * k), stacked: col > row };
  });
  return (
    <If when={target()}>
      <View class="flex-1 items-center justify-center self-stretch" style={{ width: props.room.width }} testID="compare">
        <Frames width={frame().width} height={frame().height} stacked={frame().stacked} />
      </View>
    </If>
  );
}

/** The frames drawn in 反馈与历史 rather than the preview: only while the preview is not on screen (the chat-only
 * layout, or closed), so a change is never drawn twice. */
export const inline = () => comparing() && !!target() && !isOpen(PREVIEW);
/** The tallest the frames get in the panel: they stay pinned over the list, which keeps the rest of the height. */
const INLINE_MAX = 380;
/** The room the frames get between their tags and the play row. */
const INLINE_PAD = 40;

/** A change before and after in 反馈与历史 itself, at the panel's width: the two frames (side by side, or one over the
 * other where the panel is narrow; a wipe or onion skin as chosen above), then a play button and a bar that move the
 * one playhead both sides follow, as the preview's do. */
export function InlineCompare() {
  const width = signal(0);
  const room = computed(() => {
    const aw = timeline()?.width ?? 16,
      ah = timeline()?.height ?? 9;
    const w = width();
    // side by side: two frames across the width (a gap between); a wipe or onion skin: one frame at the full width
    const h = look() === 'side' ? (((w - 16) / 2) * ah) / aw : (w * ah) / aw;
    return { width: w, height: Math.min(Math.round(h) + INLINE_PAD, INLINE_MAX) };
  });
  const end = () => Math.max(duration() - 1 / 30, 0.01);
  return (
    <View class="gap-(--space-2) self-stretch" onLayout={bind((e) => width.set(e.bounds.size.width))} testID="compare-inline">
      <If when={width() > 0}>
        <View class="items-center justify-center overflow-hidden rounded-(--radius) bg-surface-container-low" style={{ height: room().height }}>
          <CompareStage room={room()} />
        </View>
      </If>
      <View class="flex-row items-center gap-(--space-3)">
        <IconButton
          icon={playing() ? 'pause' : 'play'}
          label={playing() ? tr('preview.pause') : tr('preview.play')}
          variant="tonal"
          size="sm"
          onPress={() => playing.set(!playing())}
          testID="compare-inline-play"
        />
        <View class="min-w-0 flex-1">
          <Slider
            value={Math.min(playhead(), end())}
            min={0}
            max={end()}
            step={1 / 30}
            onStart={() => playing.set(false)}
            onChange={(t) => playhead.set(Math.round(t * 30) / 30)}
            label={tr('preview.time')}
            text={stamp(playhead())}
            testID="compare-inline-bar"
          />
        </View>
        {/* the element's own stretch, over and over: on, it starts again from where the element comes in */}
        <If when={unit() && loopOf(unit()!)}>
          <IconButton
            icon="repeat"
            label={tr('compare.loop')}
            size="sm"
            selected={looping()}
            onPress={() => {
              setLooping(!looping());
              const l = loopSpan();
              if (!l) return;
              playhead.set(l.from);
              playing.set(true);
            }}
            testID="compare-inline-loop"
          />
        </If>
      </View>
      <If when={loopSpan()}>
        <Text
          class="px-(--space-1) tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground"
          testID="compare-inline-span"
        >
          {tr('compare.loop_span', { from: stamp(loopSpan()!.from), to: stamp(loopSpan()!.to) })}
        </Text>
      </If>
    </View>
  );
}
