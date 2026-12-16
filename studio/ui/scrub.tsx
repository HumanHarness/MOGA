// Values set by hand, set one way everywhere: a sideways drag. A number shows in a field that takes typing on a tap and
// steps with a drag across it (ClipCombo's numeric field); a range is a thick track cut around a line handle (M3
// Expressive, the preview's play bar), never a round thumb; a chip that picks a mode can hold a value too, dragged
// sideways on the chip itself (the dimension chips' scores), so no bar of its own is needed. design-lint keeps nsh/base's
// Slider out of the rest of the Studio.
import { MAX_NUMBER_WIDTH, numberWidth } from './number-width';
import { inContent } from './zoom';
import { scrubCursor, VALUE_DRAG } from './cursors';
import {
  Animated,
  cleanup,
  computed,
  createAnimatedValue,
  Easing,
  effect,
  keymap,
  signal,
  Text,
  untracked,
  View,
  type GestureResponderEvent,
  type KeyEvent,
} from 'nsh';
import { Input, Slider as BaseSlider } from 'nsh/base';
import { LOOK, type Label } from './labels';
import { Dashed } from './dashed';

/** A value a drag changes: where it is, what it may be, and how it moves under the finger. */
export type Scrub = {
  value: number;
  min: number;
  max: number;
  step: number;
  /** Points of travel per step (default 1: a step a point, Shift ten, Alt a tenth). */
  px?: number;
  onChange: (v: number) => void;
  /** The drag or the edit is over: the value it ended at. */
  onEnd?: (v: number) => void;
};

/** The decimals a step needs: none for whole steps, 2 for 0.01, 6 at most (a frame, 1/30). */
const decimals = (step: number) => {
  for (let d = 0; d < 6; d++) if (Math.abs(step * 10 ** d - Math.round(step * 10 ** d)) < 1e-9) return d;
  return 6;
};
/** A value held to its range and to its step, counted from min, without float dust. */
export function snap(v: number, s: Pick<Scrub, 'min' | 'max' | 'step'>) {
  const lo = Math.min(s.min, s.max),
    hi = Math.max(s.min, s.max);
  if (!Number.isFinite(v)) return lo;
  const stepped = s.step > 0 ? lo + Math.round((v - lo) / s.step) * s.step : v;
  return +Math.max(lo, Math.min(hi, stepped)).toFixed(decimals(s.step));
}
/** A value in words, as many decimals as its step has. */
export const fmt = (v: number, step: number) => (Number.isFinite(v) ? v.toFixed(decimals(step)) : '');
/** Shift takes ten steps at a time, Alt a tenth of one. */
const factor = (m?: { shift?: boolean; alt?: boolean }) => (m?.shift ? 10 : m?.alt ? 0.1 : 1);

/**
 * The responder of a view a sideways drag changes a value on: from the value it had when the finger went down, a step
 * every `px` points. A press that does not move is a tap. `held` is true from the press to the release.
 */
export function scrubbing(s: () => Scrub, onTap?: () => void) {
  const held = signal(false);
  let x0 = 0,
    from = 0,
    moved = false,
    last = 0,
    dragged = 0,
    tapped = 0;
  // a tap reaches the view as its press, or (where a press goes to the responder) as a release that did not move: once
  const tap = () => {
    if (Date.now() - dragged < 300 || Date.now() - tapped < 300) return;
    tapped = Date.now();
    onTap?.();
  };
  const end = (released: boolean) => {
    held.set(false);
    if (!moved) return released ? tap() : undefined;
    moved = false;
    dragged = Date.now();
    s().onEnd?.(last);
  };
  return {
    held,
    props: {
      onStartShouldSetResponder: () => true,
      onResponderGrant: (e: GestureResponderEvent) => {
        x0 = inContent(e).pageX;
        from = s().value;
        last = from;
        moved = false;
        held.set(true);
      },
      onResponderMove: (e: GestureResponderEvent) => {
        const dx = inContent(e).pageX - x0;
        if (!moved && Math.abs(dx) < 3) return;
        moved = true;
        const x = s();
        last = snap(from + (dx / (x.px ?? 1)) * x.step * factor(e.modifiers), { ...x, step: x.step * Math.min(1, factor(e.modifiers)) });
        if (last !== x.value) x.onChange(last);
      },
      onResponderRelease: () => end(true),
      onResponderTerminate: () => end(false),
      onPress: tap,
    },
  };
}

/** Arrow keys step a focused value (Shift ten at a time), Home and End go to its ends. */
function stepKeys(s: () => Scrub) {
  return (e: KeyEvent) => {
    const x = s();
    const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    const v = by ? x.value + by * x.step * (e.modifiers.shift ? 10 : 1) : e.key === 'Home' ? x.min : e.key === 'End' ? x.max : null;
    if (v === null) return;
    const n = snap(v, x);
    x.onChange(n);
    x.onEnd?.(n);
  };
}
/** What screen readers hear of a value, and the increment and decrement they offer. */
function adjustable(s: () => Scrub) {
  return {
    role: 'adjustable' as const,
    accessibilityActions: [{ name: 'increment' }, { name: 'decrement' }],
    onAccessibilityAction: ({ actionName }: { actionName: string }) => {
      const y = s();
      const n = snap(y.value + (actionName === 'increment' ? y.step : -y.step), y);
      y.onChange(n);
      y.onEnd?.(n);
    },
  };
}

/**
 * A range, drawn as the preview's play bar is: a thick track cut around a line handle, the part before it in the primary
 * colour. A press anywhere on it jumps there; held and dragged, wherever it went down, it moves the value by the
 * pointer's travel (a swipe across the track is the whole range). lg is the play bar's height, sm a row in a list.
 * `time`: it moves time (a play bar), under the hand cursor (cursors.ts scrubCursor).
 */
/** The played position (px) of a bar whose value advances by itself, one unit a second (a film playing), as one
 * animated value: the native animation moves it with no render, at `rate` frames a second when given (the film's: the
 * handle moves with the picture, and the screen is not redrawn at its own rate for it alone). The values coming in (a few
 * a second) only set it again when it drifted from them by more than two frames, when it starts and when the bar changes
 * width. */
function glider(
  value: () => number,
  on: () => boolean,
  max: () => number,
  width: () => number,
  x: (v: number) => number,
  min: () => number,
  rate: () => number | undefined,
) {
  const glide = createAnimatedValue(0);
  let run: { stop(): void } | null = null;
  let from = 0,
    since = 0,
    w = 0,
    range = '';
  const go = (v: number) => {
    run?.stop();
    from = v;
    w = width();
    range = `${min()}:${max()}`;
    since = performance.now();
    glide.set(x(v));
    const anim = Animated.timing(glide, { toValue: width(), duration: Math.max(0, (max() - v) * 1000), easing: Easing.linear, frameRate: rate() });
    run = anim;
    void anim.start();
  };
  effect(() => {
    const v = value();
    if (!on() || !width()) {
      run?.stop();
      run = null;
      return;
    }
    // a bar whose ends moved (the timeline zoomed, or turned to its next page) glides from where the value is on it now
    const ends = `${min()}:${max()}`;
    if (!run || width() !== w || ends !== range || Math.abs(v - (from + (performance.now() - since) / 1000)) > 2 / 30) untracked(() => go(v));
  });
  cleanup(() => run?.stop());
  return glide;
}

/** A buffered stretch's fill: the track's own tone moved toward the foreground (darker in light, lighter in dark). */
const BUFFERED = 'bg-foreground/20';
/** What is being made ready while it waits to play (a bake, then play), over the buffered tone: the primary colour, lighter. */
const MAKING = 'bg-primary/45';

export function Slider(
  props: Scrub & {
    label: string;
    text?: string;
    size?: 'sm' | 'lg';
    onStart?: () => void;
    time?: boolean;
    /** A device owns the value. Show the same scale without offering pointer or keyboard edits. */
    readOnly?: boolean;
    /** Stretches of the range to light up on the track (where a compared version plays differently), cut around the
     * handle, each in its label's container colour, the same on both sides of the handle (none: the tertiary colour);
     * `dashed`: what is gone there, a dashed outline alone, so what else changed there shows through it. */
    ranges?: { from: number; to: number; look?: Label; dashed?: boolean }[];
    /** Stretches ready to play ahead of the handle (a film's baked seconds), drawn on the unplayed track a tone nearer
     * the foreground, as a video player draws what it has buffered; under the played part they do not show. */
    buffered?: { from: number; to: number }[];
    /** Independently published preview frames stay visible on both sides of the playhead. */
    frameCoverage?: { from: number; to: number }[];
    /** Stretches being made ready while the handle waits (what a bake, then play has baked so far, growing frame by
     * frame), drawn ahead of the handle in a lighter primary colour over the buffered tone; not while playing. */
    making?: { from: number; to: number }[];
    testID?: string;
    handleTestID?: string;
    /** The value is advancing by itself, one unit a second (a film playing): the handle and track glide there on every
     * frame by themselves, drawn by the native animation, not by each value they are given. */
    playing?: boolean;
    /** How fast a drag moves the value with these modifiers held, against the pointer's travel (1: under the pointer):
     * the play bar's Alt slow and Shift fast (time-view.ts timeSpeed). Read on every move, so a key pressed mid-drag
     * changes the speed from there on. */
    speed?: (m: { shift: boolean; alt: boolean }) => number;
  },
) {
  const width = signal(0);
  const held = signal(false);
  const lg = props.size === 'lg';
  const handleVisible = computed(() => props.value >= props.min - props.step / 2 && props.value <= props.max + props.step / 2);
  const gap = () => (handleVisible() ? (lg ? 8 : 4) : 0);
  const span = () => props.max - props.min || 1;
  const x = (v: number) => ((Math.max(props.min, Math.min(props.max, v)) - props.min) / span()) * width();
  const valueAt = (px: number) => snap(props.min + (px / Math.max(1, width())) * span(), { ...props, step: props.step });
  let x0 = 0,
    at = 0,
    v0 = 0,
    moved = false,
    last = 0,
    // where the drag has taken the value on the track (points), and the pointer's last place: the travel since is
    // added at the speed the modifiers held give
    pos = 0,
    px0 = 0;
  const seg = (a: number, b: number, active: boolean) => {
    const w = b - a;
    if (w <= 0) return null;
    const outerL = a <= 0,
      outerR = b >= width();
    const outer = lg ? 'sm' : 'full';
    return (
      <View
        class={`absolute ${lg ? 'h-4' : 'h-2'} ${outerL ? `rounded-l-(--radius-${outer})` : 'rounded-l-(--radius-xs)'} ${outerR ? `rounded-r-(--radius-${outer})` : 'rounded-r-(--radius-xs)'} ${active ? 'bg-primary' : 'bg-surface-container-highest'}`}
        style={{ left: a, width: w }}
      />
    );
  };
  /** A lit stretch, as the track's parts are drawn, less the gap around the handle. At least 2 px, so a one-frame change
   * shows. */
  const lit = (a: number, b: number, look?: Label, dashed?: boolean) => {
    const h = x(props.value);
    if (b - a < 2) [a, b] = [Math.max(0, (a + b) / 2 - 1), Math.min(width(), (a + b) / 2 + 1)];
    const parts = [
      [a, Math.min(b, h - gap())],
      [Math.max(a, h + gap()), b],
    ].filter(([l, r]) => r! - l! >= 1);
    const h2 = lg ? 16 : 8;
    return parts.map(([l, r]) => (
      <View
        class={`absolute ${lg ? 'h-4' : 'h-2'} rounded-(--radius-xs) ${!look ? 'bg-tertiary' : dashed ? '' : LOOK[look].fill}`}
        style={{ left: l!, width: r! - l!, opacity: look ? 1 : 0.85, pointerEvents: 'none' }}
        testID={props.testID ? `${props.testID}-range` : undefined}
      >
        <If when={look && dashed}>
          <Dashed left={0} top={0} w={r! - l!} h={h2} fill={LOOK[look!].solid} />
        </If>
      </View>
    ));
  };
  const s = (): Scrub => props;
  const glide = glider(
    () => props.value,
    () => !!props.playing,
    () => props.max,
    width,
    x,
    () => props.min,
    // a play bar's step is a film frame
    () => (props.time && props.step > 0 ? 1 / props.step : undefined),
  );
  const clip = `absolute left-0 right-0 ${lg ? 'h-4' : 'h-2'} overflow-hidden ${lg ? 'rounded-(--radius-sm)' : 'rounded-(--radius-full)'}`;
  return (
    <View
      class={`${lg ? 'h-11' : 'h-7'} min-w-0 flex-1 justify-center rounded-(--radius-xs) focus-visible:bg-surface-container-high`}
      focusable={!props.readOnly}
      onKeyDown={(e) => {
        if (!props.readOnly) stepKeys(s)(e);
      }}
      {...(props.readOnly ? {} : adjustable(s))}
      accessibilityLabel={props.label}
      accessibilityValue={{ min: props.min, max: props.max, now: props.value, text: props.text ?? fmt(props.value, props.step) }}
      onLayout={(e) => width.set(e.bounds.size.width)}
      style={props.time ? { cursor: scrubCursor(held()) } : undefined}
      onStartShouldSetResponder={() => !props.readOnly}
      onResponderGrant={(e) => {
        x0 = inContent(e).pageX;
        at = e.locationX;
        v0 = props.value;
        last = v0;
        moved = false;
        pos = x(v0);
        px0 = x0;
        held.set(true);
        props.onStart?.();
      }}
      onResponderMove={(e) => {
        const p = inContent(e).pageX;
        if (!moved && Math.abs(p - x0) < 3) return;
        moved = true;
        pos = Math.max(0, Math.min(width(), pos + (p - px0) * (props.speed?.(e.modifiers) ?? 1)));
        px0 = p;
        last = valueAt(pos);
        if (last !== props.value) props.onChange(last);
      }}
      onResponderRelease={() => {
        held.set(false);
        if (!moved) {
          last = valueAt(at);
          props.onChange(last);
        }
        props.onEnd?.(last);
      }}
      onResponderTerminate={() => held.set(false)}
      testID={props.testID}
    >
      <If
        when={props.playing && width() > 0}
        else={
          <>
            {seg(0, x(props.value) - gap(), true)}
            {seg(x(props.value) + gap(), width(), false)}
            {(props.buffered ?? []).map((r) => {
              const l = Math.max(x(r.from), x(props.value) + gap());
              const w = Math.min(x(r.to), width()) - l;
              return w >= 1 ? (
                <View
                  class={`absolute ${lg ? 'h-4' : 'h-2'} rounded-(--radius-xs) ${BUFFERED}`}
                  style={{ left: l, width: w, pointerEvents: 'none' }}
                  testID={props.testID ? `${props.testID}-buffered` : undefined}
                />
              ) : null;
            })}
            {(props.making ?? []).map((r) => {
              const l = Math.max(x(r.from), x(props.value) + gap());
              const w = Math.min(x(r.to), width()) - l;
              return w >= 1 ? (
                // on the track's own tone, so it is one colour over the buffered tone and the bare track alike
                <View
                  class={`absolute ${lg ? 'h-4' : 'h-2'} overflow-hidden rounded-(--radius-xs) bg-surface-container-highest`}
                  style={{ left: l, width: w, pointerEvents: 'none' }}
                  testID={props.testID ? `${props.testID}-making` : undefined}
                >
                  <View class={`absolute inset-0 ${MAKING}`} />
                </View>
              ) : null;
            })}
            {(props.ranges ?? []).flatMap((r) => lit(x(r.from), x(r.to), r.look, r.dashed))}
          </>
        }
      >
        {/* each part a whole track's width, slid by the animated x and cut by the track's outline: the played part ends
            a gap before the handle, the rest starts a gap after it */}
        <View class={clip} style={{ pointerEvents: 'none' }}>
          <View
            class={`absolute top-0 bottom-0 rounded-r-(--radius-xs) bg-primary`}
            style={{ left: 0, width: width(), transform: [{ translateX: glide.add(-gap() - width()) }] }}
          />
          <View
            class={`absolute top-0 bottom-0 overflow-hidden rounded-l-(--radius-xs) bg-surface-container-highest`}
            style={{ left: 0, width: width(), transform: [{ translateX: glide.add(gap()) }] }}
          >
            {/* what is buffered, on the track's own coordinates: held still against the part's slide, so it stays
                where its time is and only shows ahead of the handle */}
            <View class="absolute top-0 bottom-0 left-0" style={{ width: width(), transform: [{ translateX: glide.add(gap()).mul(-1) }] }}>
              {(props.buffered ?? [])
                .filter((r) => r.to > props.min && r.from < props.max)
                .map((r) => (
                  <View
                    class={`absolute top-0 bottom-0 rounded-(--radius-xs) ${BUFFERED}`}
                    style={{ left: x(r.from), width: Math.max(1, x(r.to) - x(r.from)) }}
                    testID={props.testID ? `${props.testID}-buffered` : undefined}
                  />
                ))}
            </View>
          </View>
        </View>
        {(props.ranges ?? []).map((r) => (
          <View
            class={`absolute ${lg ? 'h-4' : 'h-2'} rounded-(--radius-xs) ${!r.look ? 'bg-tertiary' : r.dashed ? '' : LOOK[r.look].fill}`}
            style={{ left: x(r.from), width: Math.max(2, x(r.to) - x(r.from)), opacity: r.look ? 1 : 0.85, pointerEvents: 'none' }}
          />
        ))}
      </If>
      {(props.frameCoverage ?? [])
        .filter((r) => r.to > props.min && r.from < props.max)
        .map((r) => (
          <View
            class="absolute top-0 h-2 rounded-(--radius-xs) bg-muted-foreground"
            style={{ left: x(r.from), width: Math.max(1, x(r.to) - x(r.from)), pointerEvents: 'none' }}
            testID={props.testID ? `${props.testID}-buffered` : undefined}
          />
        ))}
      <View
        class="absolute top-0 bottom-0 w-6 -ml-(--space-4) items-center justify-center"
        style={{
          left: props.playing && width() > 0 ? 0 : x(props.value),
          transform: props.playing && width() > 0 ? [{ translateX: glide }] : undefined,
          // a value outside the range shown (the play bar zoomed in away from the playhead) has no handle on it
          opacity: handleVisible() ? 1 : 0,
          pointerEvents: 'none',
        }}
        testID={props.handleTestID}
      >
        <View class={`${lg ? 'h-11' : 'h-6'} rounded-(--radius-full) bg-primary`} style={{ width: held() ? 2 : 4 }} />
      </View>
    </View>
  );
}

/**
 * A number to set by hand: a tap types into it (the caret at its end, so 490 is a backspace and a 5 from 495), a drag
 * across it steps it, as the scrub fields of video editors do. Return keeps what was typed, Escape puts the value back.
 */
export function NumberField(
  props: Scrub & {
    label: string;
    changed?: boolean;
    displayDecimals?: number;
    /** Preview properties have space to grow. Other callers have fixed slots. */
    adaptive?: boolean;
    /** Words shown in place of the number while it is not held or typed in (混合 for values that differ). */
    shown?: string;
    /** A number typed in, as it is kept: given, typing draws nothing as it goes and the drag's onChange/onEnd are
     * the drag's alone. */
    onSet?: (v: number) => void;
    testID?: string;
  },
) {
  const number = () => (props.displayDecimals === undefined ? fmt(props.value, props.step) : String(+props.value.toFixed(props.displayDecimals)));
  const display = () => props.shown ?? number();
  const editing = signal(false);
  const draft = signal('');
  let escape: (() => void) | undefined;
  const finish = () => {
    escape?.();
    escape = undefined;
    editing.set(false);
  };
  if (props.adaptive) cleanup(() => escape?.());
  let before = 0;
  const s = (): Scrub => props;
  const drag = scrubbing(s, () => {
    before = props.value;
    draft.set(props.shown === undefined ? number() : '');
    editing.set(true);
    // Take priority over the Studio's clear-selection shortcut only while typing.
    if (props.adaptive) escape = keymap.bind('escape', cancel, { when: 'always', overFocused: true });
  });
  const typed = (t: string) => {
    draft.set(t);
    const n = Number(t.trim());
    if (t.trim() && Number.isFinite(n) && !props.onSet) props.onChange(n);
  };
  const done = () => {
    if (!editing()) return;
    finish();
    const n = snap(Number(draft().trim()), props);
    if (props.onSet) {
      if (draft().trim() && Number.isFinite(Number(draft().trim()))) props.onSet(n);
      return;
    }
    if (draft().trim() && Number.isFinite(Number(draft().trim()))) {
      if (n !== props.value) props.onChange(n);
      props.onEnd?.(n);
    } else props.onChange(before);
  };
  const cancel = () => {
    if (!editing()) return;
    finish();
    if (!props.onSet) props.onChange(before);
  };
  const width = () => (props.adaptive ? numberWidth(display()) : 64);
  const box = 'h-7 shrink-0 rounded-(--radius-xs) px-(--space-2)';
  const words = `tabular-nums text-right text-(length:--type-label-large) leading-(--type-label-large-line) font-medium`;
  const field = (
    <View
      {...drag.props}
      focusable
      onKeyDown={stepKeys(s)}
      {...adjustable(s)}
      accessibilityLabel={props.label}
      accessibilityValue={{ min: props.min, max: props.max, now: props.value, text: display() }}
      class={`${box} justify-center select-none ${drag.held() ? 'bg-primary' : 'bg-muted hover:bg-surface-container-highest focus-visible:bg-surface-container-highest'}`}
      // dragged across, it steps: the sideways arrows, as a scrubby field's
      style={{ cursor: VALUE_DRAG, width: width() }}
      testID={props.testID}
    >
      <Text class={`truncate ${words} ${drag.held() ? 'text-primary-foreground' : props.changed ? 'text-primary' : 'text-foreground'}`}>{display()}</Text>
    </View>
  );
  return (
    <If when={editing()} else={field}>
      <Input
        value={draft()}
        onChange={({ value }) => typed(value)}
        onSubmit={done}
        onBlur={done}
        autoFocus
        onKeyPress={({ key }) => {
          if (key === 'Escape') cancel();
        }}
        accessibilityLabel={props.label}
        testID={props.testID ? `${props.testID}-input` : undefined}
        style={{ width: props.adaptive ? MAX_NUMBER_WIDTH : 64 }}
        class={`${box} ${words} bg-surface-container-highest text-foreground`}
      />
    </If>
  );
}

/** A scroll bar under a strip wider than its room (the timeline zoomed in): a pill that is the part shown. */
export function ScrollBar(props: { value: number; max: number; onChange: (v: number) => void; label: string; testID?: string }) {
  return (
    <BaseSlider
      value={props.value}
      min={0}
      max={props.max}
      step={0}
      onChange={({ value }) => props.onChange(value as number)}
      accessibilityLabel={props.label}
      class="h-5 flex-1 justify-center"
      trackClass="h-1 rounded-(--radius-full) bg-muted"
      rangeClass="rounded-(--radius-full) bg-transparent"
      thumbClass="h-2 w-12 rounded-(--radius-full) bg-outline"
      testID={props.testID}
    />
  );
}
