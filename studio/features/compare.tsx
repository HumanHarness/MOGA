// The two versions of a composition share a playhead. A narrow preview can stack the frames.
// In chat or on a phone the same pair can play inline, with a play bar of its own.
import { previewFormat } from './preview-format';
import { ARROW } from '../ui/cursors';
import { LOOK } from '../ui/labels';
import { compositionIcon, compositionLabel, elementIcon, elementLabel, layerName } from './labels';
import { cleanup, computed, effect, signal, Storage, Text, View, WebView, type GestureResponderEvent, type JSX, type WebViewRef } from 'nsh';
import { base, inAppStage, type Region } from '../api';
import { tsxAt } from './history-list';
import { answerAsk, answerClock } from './stage-asks';
import { EngineView } from './native-stage';
import { supportsNativePreview } from './preview-quality';
import { Box } from '../ui/pick-box';
import { compareLength, duration, info, lang, mode, playhead, playing, revision, selection, stamp, versions } from '../store';
import { frameRate } from './frame-rate';
import { Slider } from '../ui/scrub';
import { Chip } from '../ui/chip';
import { Picker } from '../ui/select';
import { Segmented } from '../ui/tabs';
import { IconButton } from '../ui/button';
import { focused, loopOf, looping, openCompare, setLooping, unitName, whole } from './review';
import { wheelScrub, type Wheel } from './wheel-scrub';
import { clock, moved } from './compare-words';
import { t as tr } from 'nsh/i18n';
import { bind, onScope, perScope, scoped, scopeEffect } from '../scope';
import { isOpen, PREVIEW } from '../panels';
import { picksOf } from './feedback';
import { changeRanges } from './change-ranges';
import { shiftedFrom, shiftedTo } from '../../core/time-shift.ts';
import { landed, type Under } from '../../core/pick-under.ts';
import { inContent } from '../ui/zoom';
import { align, compareLayout, shifts } from './compare-rows';
import { look, lookedLoop, markNamed, markOf } from './compare-timeline';
import { drawnId } from './stage-follow';
import { comparing, DIFF_LOOK, diffStatus, diffUnits, stepUnits, target, units } from './diff-status';
import { gridSoundRoute } from './version-grid-sound';
import { onStageSound, stopStageSound, type SoundMsg } from './stage-sound';
import { heardVolume } from './volume';
import { grid, gridAudible, gridHasSound, gridTime, gridLengths, gridDuration, gridLayout, VersionGrid, GridRows, GridBar } from './version-grid';
import { diffHovered } from './element-hover';

export { comparing, target, units };
/** Whether each version is drawn by the engine natively, on a renderer of its own on the Studio's device
 * (native-stage.tsx EngineView), as the preview draws: on the desktop. The web version and the phone app draw on the
 * engine's page (its Wasm build), which asks this side for the version's source and files. */
const native = supportsNativePreview;
const unit = () => (whole() ? null : (units().find((u) => u.id === focused()) ?? null));
/** The compositions the step changed: a step that reached several is looked at one composition at a time. */
const touched = () => [...new Set(units().flatMap((u) => (u.composition ? [u.composition] : [])))];

/** The whole frame, or only the element looked at. */
const scope = scoped<'frame' | 'solo'>('frame');
const applied = perScope(() => ({ key: '' }));
scopeEffect(() => {
  const u = unit();
  const t = target();
  // the whole step: side by side, on the same content, once per step looked at
  if (whole()) {
    const key = t ? `${t.from}..${t.to}:${t.composition ?? ''}` : '';
    if (key === applied().key) return;
    applied().key = key;
    align.set('content');
    if (scope() === 'solo') scope.set('frame');
    return;
  }
  // once per element looked at: a reload of the changes keeps what the person chose since
  if (!u || u.id === applied().key) return;
  applied().key = u.id;
  // a move in time is seen at one moment where one side has it and the other not yet (or no more)
  align.set('content');
});
/** The stretch that plays over and over: the change looked at on the timeline, while its header repeats it, or the
 * element looked at in 反馈与历史, while looping is on (review.tsx loopOf). */
export const loopSpan = () => {
  const l = lookedLoop();
  if (l) return l;
  const u = unit();
  return inline() && looping() && u ? loopOf(u) : null;
};
/** A wheel over the frames moves the playhead as it does over the preview (wheel-scrub.ts): two fingers sideways on a
 * touchpad, Shift or a mouse wheel scrub, Alt steps a frame. */
const scrub = (e: Wheel, width: number) => {
  const t = wheelScrub(e, playhead(), duration(), width, frameRate());
  if (t === null) return;
  playing.set(false);
  playhead.set(t);
};
// Keep presses on the frame so they don't start playback or scrubbing in the space around it.
// The stage page would otherwise take the wheel. A press on something drawn looks at its row on the timeline.
function FrameInput(props: { side: 'before' | 'after'; width: number }) {
  let down = { x: 0, y: 0 };
  const at = (e: GestureResponderEvent) => ({ x: inContent(e).pageX, y: inContent(e).pageY });
  return (
    <View
      class="absolute inset-0"
      onWheel={bind((e) => scrub(e, props.width))}
      onStartShouldSetResponder={() => true}
      onResponderGrant={(e) => {
        down = at(e);
      }}
      onResponderRelease={bind((e: GestureResponderEvent) => {
        const up = at(e);
        if (Math.hypot(up.x - down.x, up.y - down.y) > 4) return;
        const k = props.width / (previewFormat()?.width ?? 1920);
        stagePosts()[props.side]?.({ type: 'pick', x: e.locationX / k, y: e.locationY / k, hover: false });
      })}
      style={{ cursor: ARROW }}
      testID="compare-frame-input"
    />
  );
}
/** What each side's stage page is told through, to ask what is under a press on its frame. */
const stagePosts = perScope((): { before?: (m: object) => void; after?: (m: object) => void } => ({}));
/** How much earlier or later the before side's entrance of the element looked at is, when the two are lined up by it. */
const delta = () => {
  const u = unit();
  return align() === 'element' && moved(u) ? u!.before!.enter - u!.after!.enter : 0;
};
/** Where the before side plays while the after side is at `t`: on the same content, it waits while the after side goes
 * through time the change put in, and skips the time it cut out (core/time-shift.ts). */
const beforeAt = (t: number) => (align() === 'content' ? shiftedFrom(shifts(), t) : { t: t + delta(), waiting: false });
/** Where a moment of the before side is on the playhead's time. */
const beforeOn = (t: number, end = false) => (align() === 'content' ? shiftedTo(shifts(), t, end) : t - delta());
/** Each side's length: past it, a side holds its last frame (a scene deleted makes the video shorter). */
const lengths = { before: scoped(Infinity), after: scoped(Infinity) };
// the playhead runs to the end of the longer side (the before side's end where it is lined up), so a step that made
// the video longer or shorter is seen to its end on both
scopeEffect(() => {
  if (!target()) return compareLength.set(0);
  if (grid()) return compareLength.set({ grid: gridDuration() });
  const b = lengths.before(),
    a = lengths.after();
  const ends = [Number.isFinite(b) ? beforeOn(b, true) : b, a].filter((x) => Number.isFinite(x) && x > 0);
  compareLength.set(ends.length ? Math.max(...ends) : 0);
});
/** The words in a frame's corner: which side, at what time, or that it is not there. */
const sideLabel = (side: 'before' | 'after') => {
  const u = unit();
  const name = side === 'before' ? tr('compare.before') : tr('compare.after');
  const here = side === 'before' ? beforeAt(playhead()) : { t: playhead(), waiting: false };
  const t = Math.max(0, here.t);
  const end = lengths[side]();
  if (here.waiting) return `${name} · ${clock(t)} · ${tr('compare.waiting')}`;
  const at = t >= end ? `${name} · ${clock(end)} · ${tr('compare.ended')}` : `${name} · ${clock(t)}`;
  if (u?.change === 'added' && side === 'before') return `${at} · ${tr('compare.not_yet', { name: unitName(u) })}`;
  if (u?.change === 'removed' && side === 'after') return `${at} · ${tr('compare.deleted', { name: unitName(u) })}`;
  // taken back: what the agent made is still shown, as what was taken back
  if (u && side === 'after' && (u.decision === 'rolled_back' || u.now === 'before')) return `${at} · ${tr('compare.taken_back')}`;
  return at;
};

/** NSH sets up its reply channel for a page it is handed as HTML. Each window shares one copy
 * of each page across all the frames in its comparison. */
const engineHtml = scoped('');
const stageSrc = () => inAppStage(base());
scopeEffect(() => {
  if (native || !comparing()) return;
  if (stageSrc()) return engineHtml.set('in-app');
  const request = new AbortController();
  fetch(`${base()}/runtime/engine-stage.html`, { signal: request.signal })
    .then((r) => (r.ok ? r.text() : ''))
    .then((page) => !request.signal.aborted && engineHtml.set(page))
    .catch(() => !request.signal.aborted && engineHtml.set(''));
  return () => request.abort();
});

/** The layers to solo: the element looked at. */
const soloLayers = () => {
  const u = unit();
  if (scope() !== 'solo' || !u) return [];
  if (u.kind === 'layer') return [u.layer!];
  return [];
};

const soundRoute = perScope(() => gridSoundRoute(typeof document !== 'undefined' && typeof AudioContext !== 'undefined', stopStageSound));

/** One version on its own stage page. */
function Stage(props: {
  composition?: string;
  branch?: string;
  version: string;
  side: 'before' | 'after' | number;
  testID: string;
  clock?: (t: number) => number;
}) {
  const t = () => (typeof props.side === 'number' ? gridTime(props.side) : Math.max(0, props.clock ? props.clock(playhead()) : playhead()));
  const name = () => props.composition ?? target()?.composition;
  const tsx = computed(() => {
    // Local branches retain TSX sources outside the project's linear history.
    if (props.branch !== undefined) return true;
    const c = name();
    if (!c) return false;
    return tsxAt(c, props.version, !!info()?.compositions.some((x) => x.name === c), versions());
  });
  let web: WebViewRef | null = null;
  const ready = signal(false);
  /** Why nothing shows yet: still loading, the version has no such thing, or it could not be loaded. */
  const why = signal<'loading' | 'missing' | 'failed'>('loading');
  /** The version's length: past its end (a scene deleted, the video shorter) it holds its last frame, not a blank. */
  const length = typeof props.side === 'number' ? gridLengths[props.side]! : lengths[props.side];
  let fps = 30;
  const at = () => Math.max(0, Math.min(t(), length() - 1 / fps));
  const sound = soundRoute();
  let tries = 0;
  let disposed = false;
  let timeout: ReturnType<typeof setTimeout>;
  cleanup(() => {
    sound.release(post);
    disposed = true;
    tries++;
    clearTimeout(timeout);
    web = null;
  });
  const post = (m: object) => web?.postMessage(JSON.stringify(m));
  if (typeof props.side !== 'number') {
    const posts = stagePosts();
    posts[props.side] = post;
    cleanup(() => posts[props.side as 'before' | 'after'] === post && delete posts[props.side as 'before' | 'after']);
  }
  const invalidate = () => {
    ready.set(false);
    length.set(Infinity);
    sound.release(post);
    if (typeof props.side === 'number') gridHasSound[props.side]!.set(false);
  };
  const load = () => {
    invalidate();
    const n = ++tries;
    clearTimeout(timeout);
    const t = target();
    if (!t || disposed) return;
    if (props.branch !== undefined && (!props.composition || !props.branch || !props.version || props.version === 'now')) return why.set('failed');
    // the engine draws compositions: an asset's change is seen in the compositions that use it (an asset record is
    // the old project format's, archived when a project is converted)
    if (!name()) return why.set('missing');
    const what: Record<string, string> = tsx() ? { tsx: `compositions/${name()}.tsx` } : { composition: name()! };
    why.set('loading');
    // the before side changes the element looked at alone: everything else as it is after
    // the whole step: the before side is the old version entire, unchanged parts and its own length included
    const only: Record<string, string> =
      !tsx() && props.side === 'before' && props.version !== 'now' && !whole() && focused() && t.to ? { unit: focused()!, on: t.to } : {};
    const msg = {
      type: 'load',
      seq: n,
      ...what,
      ...(props.version !== 'now' ? { version: props.version } : {}),
      ...(props.branch !== undefined ? { branch: props.branch } : {}),
      ...only,
      theme: mode(),
      ...(lang() ? { lang: lang() } : {}),
    };
    // the page reads the version itself: the web's asks this side for it (`fetch` below), having no origin of its own
    post(msg);
    // slow or stuck: say so, rather than claim the version lacks it
    timeout = setTimeout(() => n === tries && !ready() && why() === 'loading' && why.set('failed'), 10000);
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
    load();
  });
  effect(() => {
    post({ type: 'theme', theme: mode() });
    if (typeof props.side === 'number' && ready()) post({ type: 'volume', volume: heardVolume() });
  });
  effect(() => {
    if (ready()) post({ type: 'frame', t: at() });
    if (typeof props.side === 'number') {
      const selected = ready() && playing() && gridAudible(props.side) && gridHasSound[props.side]!() && heardVolume() > 0;
      sound.sync(post, selected, t(), length());
    }
  });
  // Only the before/after stages isolate elements or draw change indicators.
  effect(() => {
    if (typeof props.side === 'number') return;
    if (ready()) post({ type: 'solo', layers: soloLayers(), hidden: [] });
    const picks = marked(props.side);
    if (!picks.length) markBoxes[props.side].set([]);
    if (ready()) post({ type: 'follow', picks: picks.map((p) => ({ ...p, layer: drawnId(p.layer) })) });
  });
  const message = (data: string) => {
    if (disposed) return;
    let m: SoundMsg & {
      type: string;
      id?: number;
      url?: string;
      range?: string;
      version?: string;
      branch?: string;
      request?: number;
      hasSound?: boolean;
      seq?: number;
      fps?: number;
      duration?: number;
      message?: string;
      boxes?: MarkBox[];
      under?: Under[];
    };
    try {
      m = JSON.parse(data);
    } catch {
      return;
    }
    if ((m.type === 'loaded' || m.type === 'error') && m.seq !== tries) return;
    if (m.type === 'fetch') answerAsk(m, post);
    else if (m.type === 'clock') answerClock(post);
    // a version is only looked at: its frames are not kept, and the page is told so rather than left waiting
    else if (m.type === 'keepFrame') post({ type: 'fetched', id: m.id, status: 403 });
    else if (m.type === 'compare-sound' && sound.accepts(post, m.request)) onStageSound(m);
    else if (m.type === 'hello') load();
    else if (m.type === 'loaded') {
      clearTimeout(timeout);
      // An older engine page might have loaded the working file instead of this version.
      if (tsx() && props.version !== 'now' && (m.version !== props.version || m.branch !== props.branch)) return why.set('failed');
      fps = m.fps && m.fps > 0 ? m.fps : 30;
      length.set(m.duration && m.duration > 0 ? m.duration : Infinity);
      if (typeof props.side === 'number') gridHasSound[props.side]!.set(!!m.hasSound);
      ready.set(true);
      post({ type: 'frame', t: at() });
      post({ type: 'solo', layers: soloLayers(), hidden: [] });
    } else if ((m.type === 'boxes' || m.type === 'time') && m.boxes && typeof props.side !== 'number') {
      // under the names they were asked for: the stage draws an element inside groups or on a track by its own id
      const asked = marked(props.side);
      markBoxes[props.side].set(m.boxes.flatMap((b) => asked.filter((p) => drawnId(p.layer) === b.layer).map((p) => ({ ...b, layer: p.layer }))));
    } else if (m.type === 'pick') {
      const mark = markNamed(landed(m.under ?? [])?.ids ?? []);
      if (mark) look(mark, true);
    } else if (m.type === 'error') {
      invalidate();
      why.set((m.message ?? '').includes('not found:') ? 'missing' : 'failed');
    }
  };
  return (
    <View class="absolute inset-0 overflow-hidden bg-surface-container-lowest">
      <If
        when={native}
        else={
          <If when={engineHtml()}>
            <WebView
              ref={(r) => (web = r)}
              src={stageSrc() || undefined}
              html={stageSrc() ? undefined : engineHtml()}
              baseUrl={`${base()}/runtime/engine-stage.html`}
              scrollable={false}
              onMessage={bind((e) => message(e.data))}
              class="absolute inset-0"
              testID={props.testID}
            />
          </If>
        }
      >
        <EngineView attach={(r) => (web = r)} onMessage={bind(message)} testID={props.testID} />
      </If>
      <If when={!ready()}>
        <View class="absolute inset-0 items-center justify-center bg-surface-container-lowest" style={{ pointerEvents: 'none' }}>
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

// Start with clean frames, remembering a person's choice to outline changes.
const marks = scoped(false);
onScope((w) => void Storage.getItem('moga.compare-outline').then((v) => v === 'on' && marks.of(w).set(true)));
function toggleMarks() {
  marks.set(!marks());
  void Storage.setItem('moga.compare-outline', marks() ? 'on' : 'off');
}
/** The element list's row resting under the pointer, or picked: outlined even with outlining off, and over the rest. */
const stressed = () => new Set([...picksOf(selection()).map((k) => k.layer), ...(diffHovered() ? [diffHovered()!] : [])]);
/** The changed elements to outline on a side: the one looked at, or every element the step changed (with outlining off,
 * only the row stressed). A changed one is outlined on both sides, one added only after, one removed only before. A row
 * of the timeline stressed is outlined wherever it is drawn, also one that only moved along or did not change. */
const marked = (side: 'before' | 'after') => {
  const changed = (whole() ? stepUnits() : unit() ? [unit()!] : [])
    .filter(
      (u) => u.kind === 'layer' && u.layer && u.status !== (side === 'before' ? 'added' : 'removed') && ((marks() && !u.follows) || stressed().has(u.layer)),
    )
    .map((u) => ({ scene: u.scene ?? '', layer: u.layer! }));
  const rows = [...stressed()].filter((id) => !changed.some((c) => c.layer === id) && markOf(id)?.[side]).map((layer) => ({ scene: '', layer }));
  return [...changed, ...rows];
};
/** Where each side's stage draws them on the frame shown (it answers as the frame changes). */
type MarkBox = { layer: string; box: Region };
const markBoxes = { before: scoped<MarkBox[]>([]), after: scoped<MarkBox[]>([]) };
function Marks(props: { side: 'before' | 'after'; width: number }) {
  const W = () => previewFormat()?.width ?? 1920,
    H = () => previewFormat()?.height ?? 1080;
  const k = () => props.width / W();
  const on = () => new Set(marked(props.side).map((m) => m.layer));
  // a layer over (nearly) the whole frame, a background or a grain, would only tint it all: those are not outlined
  // unless the list's row stresses it
  const big = (b: MarkBox) => !stressed().has(b.layer) && b.box.w * b.box.h >= 0.8 * W() * H();
  const shown = () => markBoxes[props.side]().filter((b) => on().has(b.layer) && !big(b));
  // the after side: an element outlined before that it no longer draws (removed) is a dashed ghost where it was
  const ghosts = () => {
    if (props.side === 'before') return [];
    const here = new Set(markBoxes.after().map((b) => b.layer));
    const before = new Set(marked('before').map((m) => m.layer));
    const gone = (layer: string) => diffUnits().get(layer)?.status === 'removed';
    return markBoxes.before().filter((b) => before.has(b.layer) && !here.has(b.layer) && gone(b.layer) && !big(b));
  };
  // what happened to each, in its colour: changed amber, added green, removed red (diff-status.ts)
  const status = (layer: string) => {
    const k = markOf(layer)?.kind;
    return k && k !== 'follows' ? k : diffStatus().get(layer);
  };
  const label = (layer: string) => {
    const s = status(layer);
    return s ? DIFF_LOOK[s] : elementLabel(layer);
  };
  return (
    <View class="absolute inset-0 overflow-hidden" style={{ pointerEvents: 'none' }}>
      {shown().map((b) => (
        <Box
          box={b.box}
          name={layerName(b.layer)}
          icon={elementIcon(b.layer)}
          // one stressed from the list stands out; the rest stay strong while none is
          strong={!stressed().size || stressed().has(b.layer)}
          k={k()}
          frame={{ w: W(), h: H() }}
          label={label(b.layer)}
          testID={`compare-mark-${props.side}-${status(b.layer) ?? 'same'}`}
        />
      ))}
      {ghosts().map((b) => (
        <Box
          box={b.box}
          name={layerName(b.layer)}
          icon={elementIcon(b.layer)}
          strong={!stressed().size || stressed().has(b.layer)}
          k={k()}
          frame={{ w: W(), h: H() }}
          label={DIFF_LOOK.removed}
          ghost
          testID="compare-mark-after-gone"
        />
      ))}
    </View>
  );
}

function Frame(props: { side: 'before' | 'after'; width: number; height: number }) {
  const before = props.side === 'before';
  return (
    <View style={{ width: props.width, height: props.height }}>
      <Stage
        version={before ? target()!.from : target()!.to}
        side={props.side}
        testID={`stage-${props.side}`}
        clock={before ? (t) => beforeAt(t).t : undefined}
      />
      <FrameInput side={props.side} width={props.width} />
      <Marks side={props.side} width={props.width} />
      <If when={labels()}>
        <View
          class="absolute top-(--space-2) left-(--space-2) rounded-(--radius-sm) bg-foreground px-(--space-2) py-(--space-1)"
          style={{ pointerEvents: 'none' }}
        >
          <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-background">{sideLabel(props.side)}</Text>
        </View>
      </If>
    </View>
  );
}

const SCOPE_ICON = { frame: 'rectangle-horizontal', solo: 'focus' } as const;
const SCOPE_WORDS = { frame: 'chat.whole_frame', solo: 'compare.solo' } as const;
/** What the frames can show of the change looked at: the whole frame, or the element alone in its frame (an asset's
 * change is seen in the compositions that use it). */
const scopes = () => (['frame', 'solo'] as const).filter((s) => s === 'frame' || unit()?.kind === 'layer' || unit()?.kind === 'asset');
/** What the frames show, as icons in the preview's header where the pick tools sit outside compare mode: set now and
 * then, not every minute, so no words (said on hover). Only when there is more than the whole frame to choose. */
export function CompareScope() {
  return (
    <If when={comparing() && target() && scopes().length > 1}>
      <Segmented
        value={scope()}
        items={scopes().map((x) => ({ value: x, label: tr(SCOPE_WORDS[x]), icon: SCOPE_ICON[x] }))}
        onChange={(x) => scope.set(x)}
        testID="compare-scope"
      />
    </If>
  );
}

export function CompareMarks() {
  return <Chip label={tr('compare.marks')} size="md" icon="square-dashed" selected={marks()} onPress={toggleMarks} testID="compare-marks" />;
}

/** Up to this many compositions a version changed have a chip each in the bar. More are in one menu: a chip for each
 * wrapped over the frames and pushed the play bar out of the window. */
const CHIPS = 3;
/** Which of the compositions a version changed is looked at. */
function CompareComposition() {
  const look = (c: string) => openCompare({ from: target()!.from, to: target()!.to, title: target()!.title, composition: c });
  return (
    <If
      when={touched().length <= CHIPS}
      else={
        <Picker
          items={touched().map((c) => ({
            value: c,
            title: c,
            short: tr('compare.composition_of', { name: c, n: touched().length }),
            icon: compositionIcon(c),
          }))}
          value={target()?.composition ?? null}
          onChange={look}
          label={tr('compare.composition')}
          outlined
          wide
          testID="compare-composition"
        />
      }
    >
      {touched().map((c) => (
        <Chip
          label={c}
          size="md"
          icon={compositionIcon(c)}
          ink={LOOK[compositionLabel(c)].ink}
          selected={target()?.composition === c}
          onPress={() => look(c)}
          testID={`compare-composition-${c}`}
        />
      ))}
    </If>
  );
}

/** Controls over the shared play bar. With no preview header, the scope controls live here too. */
export function CompareBar(props: { start?: JSX.Element; end?: JSX.Element }) {
  return (
    <If when={comparing() && target()}>
      <If when={grid()}>
        <View onStartShouldSetResponder={() => true}>
          <GridRows />
        </View>
      </If>
      <View class="flex-row flex-wrap items-center gap-(--space-2) pb-(--space-3)" onStartShouldSetResponder={() => true} testID="compare-bar">
        {props.start}
        <If
          when={grid()}
          else={
            <>
              <CompareMarks />
              <IconButton
                icon={labels() ? 'captions' : 'captions-off'}
                label={tr('compare.labels')}
                size="md"
                selected={labels()}
                onPress={toggleLabels}
                testID="compare-labels"
              />
              {/* with no preview on screen (History's own frames) there is no header: what the frames show stays in the bar */}
              <If when={inline()}>
                <CompareScope />
              </If>
              <If when={moved(unit())}>
                <Chip
                  label={tr('compare.align_enter')}
                  size="md"
                  icon="clock"
                  selected={align() === 'element'}
                  onPress={() => {
                    if (align() === 'element') return align.set('content');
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
              {/* time put in or cut out: the before side waits for it, or skips it, so both play the same content */}
              <If when={shifts().length}>
                <Chip
                  label={tr('compare.align_content')}
                  size="md"
                  icon="clock"
                  selected={align() === 'content'}
                  onPress={() => align.set(align() === 'content' ? 'clock' : 'content')}
                  testID="align-content"
                />
              </If>
              <If when={whole() && touched().length > 1}>
                <CompareComposition />
              </If>
              <View class="flex-1" />
              {props.end}
            </>
          }
        >
          <GridBar />
        </If>
      </View>
    </If>
  );
}

/** Where the change looked at plays differently on the playhead's time (the element looked at, or every element of the
 * step), for the play bar to light up in each status's colour (change-ranges.ts), the before side's stretches where they
 * are lined up. */
export const changedRanges = () => {
  if (!comparing()) return [];
  const list = whole() ? stepUnits() : unit() ? [unit()!] : [];
  return changeRanges(list, beforeOn, compareLayout() === 'tracks').map((r) => ({
    from: r.from,
    to: r.to,
    look: DIFF_LOOK[r.status],
    dashed: r.status === 'removed',
  }));
};

/** What the preview shows in compare mode, in the room the stage would have: the frames get all of it. */
/** Each frame's size in `room` (and whether two stand one over the other): the frames take all the room, how they are
 * looked at and the verdicts being in the review side panel. The preview's drag around them scrubs by this width. */
export function compareFrame(room: { width: number; height: number }) {
  if (grid()) return { ...gridLayout(room), stacked: false };
  const aw = previewFormat()?.width ?? 16,
    ah = previewFormat()?.height ?? 9;
  const H = Math.max(80, room.height - 24),
    W = room.width;
  const fit = (w: number, h: number) => Math.max(0, Math.min(w / aw, h / ah));
  // side by side, or one over the other: whichever gives the two frames more room
  const row = fit((W - 16) / 2, H),
    col = fit(W, (H - 16) / 2);
  const k = Math.max(row, col);
  return { width: Math.floor(aw * k), height: Math.floor(ah * k), stacked: col > row };
}

export function CompareStage(props: { room: { width: number; height: number } }) {
  const frame = computed(() => compareFrame(props.room));
  return (
    <If when={target()}>
      <View class="flex-1 items-center justify-center self-stretch" style={{ width: props.room.width }} testID="compare">
        <If
          when={grid()}
          else={
            <View class={`${frame().stacked ? 'flex-col' : 'flex-row'} gap-(--space-4)`} testID="compare-side">
              <Frame side="before" width={frame().width} height={frame().height} />
              <Frame side="after" width={frame().width} height={frame().height} />
            </View>
          }
        >
          <VersionGrid
            room={props.room}
            scrub={scrub}
            stage={(id, i) => <Stage composition={grid()?.[i]?.composition} branch={grid()?.[i]?.branch} version={id} side={i} testID={`stage-grid-${i}`} />}
          />
        </If>
      </View>
    </If>
  );
}

/** The frames drawn in 反馈与历史 rather than the preview: only while the preview is not on screen (the chat-only
 * layout, or closed), so a change is never drawn twice. */
export const inline = () => comparing() && !!target() && !isOpen(PREVIEW);
/** The chat draws the frames itself, under the reply whose turn they compare (features/turn-compare.tsx). */
export const inChat = () => inline() && !!target()?.chat;
/** The tallest the frames get in the panel: they stay pinned over the list, which keeps the rest of the height. */
const INLINE_MAX = 380;
/** The room the frames get between their tags and the play row. */
const INLINE_PAD = 40;

// Both inline players reserve room for two frames across the available width.
export function pairHeight(width: number) {
  const aw = previewFormat()?.width ?? 16;
  const ah = previewFormat()?.height ?? 9;
  return Math.round((((width - 16) / 2) * ah) / aw);
}

export function InlineCompare(props: { bar?: JSX.Element }) {
  const width = signal(0);
  const room = computed(() => ({ width: width(), height: Math.min(pairHeight(width()) + INLINE_PAD, INLINE_MAX) }));
  const end = () => Math.max(duration() - 1 / 30, 0.01);
  return (
    <View class="gap-(--space-2) self-stretch" onLayout={bind((e) => width.set(e.bounds.size.width))} testID="compare-inline">
      <If when={width() > 0}>
        <View class="items-center justify-center overflow-hidden rounded-(--radius) bg-surface-container-low" style={{ height: room().height }}>
          <CompareStage room={room()} />
        </View>
      </If>
      {props.bar}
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
            ranges={changedRanges()}
            time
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
