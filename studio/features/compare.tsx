// The two versions of a composition or asset share a playhead. A narrow preview can stack the frames.
// In chat or on a phone the same pair can play inline, with a play bar of its own.
import { ARROW } from '../ui/cursors';
import { LOOK } from '../ui/labels';
import { compositionIcon, compositionLabel, elementIcon, elementLabel, layerName } from './labels';
import { cleanup, computed, effect, signal, Storage, Text, View, WebView, type JSX, type WebViewRef } from 'nsh';
import { base, inAppStage, WEB, type Region } from '../api';
import { tsxAt } from './history-list';
import { answerAsk, handsDoc } from './stage-asks';
import { EngineView } from './native-stage';
import { supportsNativePreview } from './preview-quality';
import { Box } from '../ui/pick-box';
import { compareLength, duration, info, lang, mode, playhead, playing, revision, selection, stamp, timeline, versions } from '../store';
import { frameRate } from './frame-rate';
import { Slider } from '../ui/scrub';
import { Chip } from '../ui/chip';
import { Segmented } from '../ui/tabs';
import { IconButton } from '../ui/button';
import { changedSpan, focused, loopOf, looping, openCompare, setLooping, unitName, whole } from './review';
import { wheelScrub, type Wheel } from './wheel-scrub';
import { clock, moved } from './compare-words';
import { t as tr } from 'nsh/i18n';
import { bind, onScope, perScope, scoped, scopeEffect } from '../scope';
import { isOpen, PREVIEW } from '../panels';
import { picksOf } from './feedback';
import { changeRanges } from './change-ranges';
import { comparing, DIFF_LOOK, diffStatus, diffUnits, stepUnits, target, units } from './diff-status';
import { gridSoundRoute } from './version-grid-sound';
import { onStageSound, stopStageSound, type SoundMsg } from './stage-sound';
import { heardVolume } from './volume';
import { grid, gridAudible, gridHasSound, gridTime, gridLengths, gridDuration, gridLayout, VersionGrid, GridRows, GridBar } from './version-grid';
import { diffHovered } from './element-hover';

export { comparing, target, units };
/** Each version drawn by the engine natively, on a renderer of its own on the Studio's device (native-stage.tsx
 * EngineView), as the preview draws: on the desktop. The web version and the phone app are handed their documents and
 * draw on stage pages (the web's engine is its Wasm build in the page). */
const native = () => supportsNativePreview && !handsDoc();
/** Whether a composition in TSX has the engine's page to be drawn on, as the preview's does (stage-page.ts `stagePage`):
 * the web version's asks this side for the version's source and files. The phone app has none. */
const enginePage = () => WEB || !handsDoc();
const unit = () => (whole() ? null : (units().find((u) => u.id === focused()) ?? null));
/** Where the step's changes lie, on each side: drawn on the timeline, and what "align the changes" lines up. */
export const spans = () => ({ before: changedSpan(stepUnits(), 'before'), after: changedSpan(stepUnits(), 'after') });
/** The compositions the step changed: a step that reached several is looked at one composition at a time. */
const touched = () => [...new Set(units().flatMap((u) => (u.composition ? [u.composition] : [])))];

/** The whole frame, only the element looked at, or an asset alone. */
const scope = scoped<'frame' | 'solo' | 'alone'>('frame');
scopeEffect(() => {
  // a new element looked at: back to the whole frame, unless it is an asset seen alone
  focused();
  if (scope() === 'alone' && (!target()?.asset || native())) scope.set('frame');
});

/** A change that moved in time is played from each side's own entrance (element), or at the same clock time; a whole
 * step from the start of each side's changes (span), so a stretch that moved or grew starts together on both. */
const align = scoped<'element' | 'clock' | 'span'>('clock');
const applied = perScope(() => ({ key: '' }));
scopeEffect(() => {
  const u = unit();
  const t = target();
  // the whole step: side by side, at the same clock time, once per step looked at
  if (whole()) {
    const key = t ? `${t.from}..${t.to}:${t.composition ?? t.asset ?? ''}` : '';
    if (key === applied().key) return;
    applied().key = key;
    align.set('clock');
    if (scope() === 'solo') scope.set('frame');
    return;
  }
  // once per element looked at: a reload of the changes keeps what the person chose since
  if (!u || u.id === applied().key) return;
  applied().key = u.id;
  // a move in time is seen at one moment where one side has it and the other not yet (or no more)
  align.set('clock');
});
/** The stretch that plays over and over: the element looked at in 反馈与历史, while looping is on (review.tsx loopOf). */
export const loopSpan = () => {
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
// The stage page would otherwise take the wheel.
function FrameInput(props: { width: number }) {
  return (
    <View
      class="absolute inset-0"
      onWheel={bind((e) => scrub(e, props.width))}
      onStartShouldSetResponder={() => true}
      style={{ cursor: ARROW }}
      testID="compare-frame-input"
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
/** Each side's length: past it, a side holds its last frame (a scene deleted makes the video shorter). */
const lengths = { before: scoped(Infinity), after: scoped(Infinity) };
// the playhead runs to the end of the longer side (the before side shifted by how it is lined up), so a step that made
// the video longer or shorter is seen to its end on both
scopeEffect(() => {
  if (!target()) return compareLength.set(0);
  if (grid()) return compareLength.set({ grid: gridDuration() });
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

/** NSH sets up its reply channel for a page it is handed as HTML. Each window shares one copy
 * of each page across all the frames in its comparison. */
const html = scoped('');
const engineHtml = scoped('');
const stageSrc = () => inAppStage(base());
function page(at: string, name: string, set: (page: string) => void) {
  const request = new AbortController();
  fetch(`${at}/runtime/${name}.html`, { signal: request.signal })
    .then((r) => (r.ok ? r.text() : ''))
    .then((page) => !request.signal.aborted && set(page))
    .catch(() => !request.signal.aborted && set(''));
  return () => request.abort();
}
scopeEffect(() => {
  const at = base();
  if (native()) return;
  if (inAppStage(at)) return html.set('in-app');
  return page(at, 'stage', html.set);
});
scopeEffect(() => {
  if (comparing() && enginePage() && !native()) return page(base(), 'engine-stage', engineHtml.set);
});

/** The layers to solo: the element looked at, or every layer an asset is used by. */
const soloLayers = () => {
  const u = unit();
  if (scope() !== 'solo' || !u) return [];
  if (u.kind === 'layer') return [u.layer!];
  if (u.kind === 'asset') return (timeline()?.tracks ?? []).filter((t) => t.asset === u.asset).flatMap((t) => t.parts.map((p) => p.layer));
  return [];
};

const soundRoute = perScope(() => gridSoundRoute(typeof document !== 'undefined' && typeof AudioContext !== 'undefined', stopStageSound));

/** One version on its own stage page. */
function Stage(props: { composition?: string; branch?: string; version: string; side: 'before' | 'after' | number; testID: string; delta?: number }) {
  const t = () => (typeof props.side === 'number' ? gridTime(props.side) : Math.max(0, playhead() + (props.delta ?? 0)));
  const name = () => props.composition ?? target()?.composition;
  const tsx = computed(() => {
    // Local branches retain TSX sources outside the project's linear history.
    if (props.branch !== undefined) return true;
    const c = name();
    if (!c || (scope() === 'alone' && target()?.asset)) return false;
    const item = info()?.compositions.find((x) => x.name === c);
    return tsxAt(c, props.version, !!item && 'format' in item && item.format === 'tsx', versions());
  });
  const documentHtml = () => (tsx() ? engineHtml() : html());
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
    if (tsx() && !enginePage()) return why.set('failed');
    const alone = (scope() === 'alone' && t.asset) || !name();
    // the engine draws compositions: an asset's change is seen in the compositions that use it (an asset record is
    // the old project format's, archived when a project is converted)
    if (alone && native()) return why.set('missing');
    const what: Record<string, string> = alone ? { asset: t.asset! } : tsx() ? { tsx: `compositions/${name()}.tsx` } : { composition: name()! };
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
    // the engine's page reads the version itself, asking for it below (`fetch`) where it has no origin
    if (!WEB || tsx()) post(msg);
    // on the web the DOM stage's frame has no origin of its own and cannot fetch: the app hands it the version's
    // document, as the preview does (features/preview.tsx)
    else
      void fetch(
        `${base()}/api/stage?${new URLSearchParams({ ...what, ...(props.version !== 'now' ? { version: props.version } : {}), ...only, ...(lang() ? { lang: lang()! } : {}), inline: '1' })}`,
      )
        .then(async (r) => {
          const s = (await r.json()) as { doc?: unknown; tokens?: unknown };
          if (n !== tries) return;
          // the server answers 404 when the version has no such composition or asset
          if (s.doc) post({ ...msg, ...s });
          else why.set(r.status === 404 ? 'missing' : 'failed');
        })
        .catch(() => n === tries && why.set('failed'));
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
    if (ready()) post({ type: 'follow', picks });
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
      boxes?: Mark[];
    };
    try {
      m = JSON.parse(data);
    } catch {
      return;
    }
    if ((m.type === 'loaded' || m.type === 'error') && m.seq !== tries) return;
    if (m.type === 'fetch') answerAsk(m, post);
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
    } else if ((m.type === 'boxes' || m.type === 'time') && m.boxes && typeof props.side !== 'number') markBoxes[props.side].set(m.boxes);
    else if (m.type === 'error') {
      invalidate();
      why.set((m.message ?? '').includes('not found:') ? 'missing' : 'failed');
    }
  };
  return (
    <View class="absolute inset-0 overflow-hidden bg-surface-container-lowest">
      <If
        when={native()}
        else={
          <If when={documentHtml()}>
            <WebView
              ref={(r) => (web = r)}
              src={stageSrc() || undefined}
              html={stageSrc() ? undefined : documentHtml()}
              baseUrl={`${base()}/runtime/${tsx() ? 'engine-stage' : 'stage'}.html`}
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
 * only the list's row stressed). A changed one is outlined on both sides, one added only after, one removed only before. */
const marked = (side: 'before' | 'after') =>
  (whole() ? stepUnits() : unit() ? [unit()!] : [])
    .filter((u) => u.kind === 'layer' && u.layer && u.status !== (side === 'before' ? 'added' : 'removed') && (marks() || stressed().has(u.layer)))
    .map((u) => ({ scene: u.scene ?? '', layer: u.layer! }));
/** Where each side's stage draws them on the frame shown (it answers as the frame changes). */
type Mark = { layer: string; box: Region };
const markBoxes = { before: scoped<Mark[]>([]), after: scoped<Mark[]>([]) };
function Marks(props: { side: 'before' | 'after'; width: number }) {
  const W = () => timeline()?.width ?? 1920,
    H = () => timeline()?.height ?? 1080;
  const k = () => props.width / W();
  const on = () => new Set(marked(props.side).map((m) => m.layer));
  // a layer over (nearly) the whole frame, a background or a grain, would only tint it all: those are not outlined
  // unless the list's row stresses it
  const big = (b: Mark) => !stressed().has(b.layer) && b.box.w * b.box.h >= 0.8 * W() * H();
  const shown = () => markBoxes[props.side]().filter((b) => on().has(b.layer) && !big(b));
  // the after side: an element outlined before that it no longer draws (removed, or cut short) is a dashed ghost where it was
  const ghosts = () => {
    if (props.side === 'before') return [];
    const here = new Set(markBoxes.after().map((b) => b.layer));
    const before = new Set(marked('before').map((m) => m.layer));
    // gone for good, or gone here: the play bar has it removed at the playhead (cut short)
    const gone = (layer: string) => {
      const u = diffUnits().get(layer);
      if (u?.status === 'removed') return true;
      const t = playhead();
      return !delta() && !!u?.plays?.some((p) => p.status === 'removed' && t >= p.from && t < p.to);
    };
    return markBoxes.before().filter((b) => before.has(b.layer) && !here.has(b.layer) && gone(b.layer) && !big(b));
  };
  // what happened to each, in its colour: changed amber, added green, removed red (diff-status.ts)
  const label = (layer: string) => {
    const s = diffStatus().get(layer);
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
          testID={`compare-mark-${props.side}-${diffStatus().get(b.layer) ?? 'changed'}`}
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
      <Stage version={before ? target()!.from : target()!.to} side={props.side} testID={`stage-${props.side}`} delta={before ? delta() : 0} />
      <FrameInput width={props.width} />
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

const SCOPE_ICON = { frame: 'rectangle-horizontal', solo: 'focus', alone: 'shapes' } as const;
const SCOPE_WORDS = { frame: 'chat.whole_frame', solo: 'compare.solo', alone: 'compare.alone' } as const;
/** What the frames can show of the change looked at: the whole frame, the element alone in its frame, an asset alone
 * (on a stage page only: the engine draws an asset's change in the compositions that use it). */
const scopes = () =>
  (['frame', 'solo', 'alone'] as const).filter(
    (s) => s === 'frame' || (s === 'solo' ? unit()?.kind === 'layer' || unit()?.kind === 'asset' : !!target()?.asset && !native()),
  );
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
                    if (align() === 'element') return align.set('clock');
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
                  size="md"
                  icon="clock"
                  selected={align() === 'span'}
                  onPress={() => {
                    if (align() === 'span') return align.set('clock');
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
              <If when={whole() && touched().length > 1}>
                {touched().map((c) => (
                  <Chip
                    label={c}
                    size="md"
                    icon={compositionIcon(c)}
                    ink={LOOK[compositionLabel(c)].ink}
                    selected={target()?.composition === c}
                    onPress={() => openCompare({ from: target()!.from, to: target()!.to, title: target()!.title, composition: c })}
                    testID={`compare-composition-${c}`}
                  />
                ))}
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
 * step), for the play bar to light up in each status's colour (change-ranges.ts): where the before side plays shifted,
 * its stretches moved by how it is lined up. */
export const changedRanges = () => {
  if (!comparing()) return [];
  const list = whole() ? stepUnits() : unit() ? [unit()!] : [];
  return changeRanges(list, delta()).map((r) => ({ from: r.from, to: r.to, look: DIFF_LOOK[r.status], dashed: r.status === 'removed' }));
};

/** What the preview shows in compare mode, in the room the stage would have: the frames get all of it. */
/** Each frame's size in `room` (and whether two stand one over the other): the frames take all the room, how they are
 * looked at and the verdicts being in the review side panel. The preview's drag around them scrubs by this width. */
export function compareFrame(room: { width: number; height: number }) {
  if (grid()) return { ...gridLayout(room), stacked: false };
  const aw = timeline()?.width ?? 16,
    ah = timeline()?.height ?? 9;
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
  const aw = timeline()?.width ?? 16;
  const ah = timeline()?.height ?? 9;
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
