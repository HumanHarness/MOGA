// Values set by hand, set one way everywhere: a sideways drag. A number shows in a field that takes typing on a tap and
// steps with a drag across it (ClipCombo's numeric field); a range is a thick track cut around a line handle (M3
// Expressive, the preview's play bar), never a round thumb; a chip that picks a mode can hold a value too, dragged
// sideways on the chip itself (the dimension chips' scores), so no bar of its own is needed. design-lint keeps nsh/base's
// Slider out of the rest of the Studio.
import { inContent } from './zoom';
import { scrubCursor, VALUE_DRAG } from './cursors';
import {
  Animated,
  cleanup,
  computed,
  createAnimatedValue,
  Easing,
  effect,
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
import { longestNumber, shownNumber, typedNumber } from '../../core/number-precision.ts';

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
/** How far above or below its press a drag changes speed, in points, and how far back towards it ends that: apart, so a
 * pointer resting on the line does not flicker between two speeds. */
const FAST_SLOW = { enter: 32, leave: 24 };
/** The speed of a drag `up` points above its press (below: negative): ten times above, a tenth below. `now` is the
 * speed it has. */
export function speedAt(up: number, now: number) {
  const past = (by: number, held: boolean) => by > (held ? FAST_SLOW.leave : FAST_SLOW.enter);
  return past(up, now > 1) ? 10 : past(-up, now < 1) ? 0.1 : 1;
}

/**
 * The responder of a view a sideways drag changes a value on: from the value it had when the finger went down, a step
 * every `px` points. A press that does not move is a tap. `held` is true from the press to the release.
 * `o.zones`: carried above its press the drag goes ten times as fast, below it a tenth (speedAt), as the halves of a
 * timeline clip do different things; Shift and Alt go first. `speed` is what a step is taken times now.
 */
export function scrubbing(s: () => Scrub, onTap?: () => void, o: { zones?: boolean } = {}) {
  const held = signal(false);
  const speed = signal(1);
  let x0 = 0,
    y0 = 0,
    zone = 1,
    // where the drag has brought the value, before it is held to its steps: travel adds to it at the speed of the
    // moment, so a change of speed never moves the value by itself
    at = 0,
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
    speed.set(1);
    if (!moved) return released ? tap() : undefined;
    moved = false;
    dragged = Date.now();
    s().onEnd?.(last);
  };
  return {
    held,
    speed,
    props: {
      onStartShouldSetResponder: () => true,
      // a drag under way keeps the finger: carried up or down for its speed, it must not turn into a list's scroll
      onResponderTerminationRequest: () => !(o.zones && moved),
      onResponderGrant: (e: GestureResponderEvent) => {
        const p = inContent(e);
        x0 = p.pageX;
        y0 = p.pageY;
        zone = 1;
        at = s().value;
        last = at;
        moved = false;
        held.set(true);
      },
      onResponderMove: (e: GestureResponderEvent) => {
        const p = inContent(e);
        const dx = p.pageX - x0;
        if (!moved && Math.abs(dx) < 3) return;
        moved = true;
        x0 = p.pageX;
        if (o.zones) zone = speedAt(y0 - p.pageY, zone);
        const by = e.modifiers?.shift || e.modifiers?.alt ? factor(e.modifiers) : zone;
        speed.set(by);
        const x = s();
        at = Math.max(Math.min(x.min, x.max), Math.min(Math.max(x.min, x.max), at + (dx / (x.px ?? 1)) * x.step * by));
        last = snap(at, { ...x, step: x.step * Math.min(1, by) });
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
  // the track's width when the press went down: what a drag's travel is measured against until it ends. Read live, a
  // row laid out again by the value it shows would change the value under a finger that is not moving
  let w0 = 0;
  const valueAt = (px: number) => snap(props.min + (px / Math.max(1, w0)) * span(), { ...props, step: props.step });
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
        w0 = width();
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
        pos = Math.max(0, Math.min(w0, pos + (p - px0) * (props.speed?.(e.modifiers) ?? 1)));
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
            class={`absolute top-0 bottom-0 rounded-l-(--radius-xs) bg-surface-container-highest`}
            style={{ left: 0, width: width(), transform: [{ translateX: glide.add(gap()) }] }}
          />
        </View>
        {(props.ranges ?? []).map((r) => (
          <View
            class={`absolute ${lg ? 'h-4' : 'h-2'} rounded-(--radius-xs) ${!r.look ? 'bg-tertiary' : r.dashed ? '' : LOOK[r.look].fill}`}
            style={{ left: x(r.from), width: Math.max(2, x(r.to) - x(r.from)), opacity: r.look ? 1 : 0.85, pointerEvents: 'none' }}
          />
        ))}
      </If>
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
 * across it steps it, as the scrub fields of video editors do, faster above the field and finer below it. Return keeps what was typed, Escape puts the value back.
 */
export function NumberField(
  props: Scrub & {
    label: string;
    changed?: boolean;
    displayDecimals?: number;
    /** At most this many decimals shown, trailing zeros dropped (core/number-precision.ts: an attribute's precision);
     * typed in, the field shows the value as written. */
    decimals?: number;
    /** The range of the slider beside it in its row: the field keeps room for the longest number in it, so the slider
     * holds still as the number changes. */
    fits?: { min: number; max: number };
    /** Words shown in place of the number while it is not held or typed in (混合 for values that differ). */
    shown?: string;
    /** A number typed in, as it is kept: given, typing draws nothing as it goes and the drag's onChange/onEnd are
     * the drag's alone. */
    onSet?: (v: number) => void;
    testID?: string;
  },
) {
  const number = () =>
    props.decimals !== undefined
      ? shownNumber(props.value, props.decimals)
      : props.displayDecimals === undefined
        ? fmt(props.value, props.step)
        : String(+props.value.toFixed(props.displayDecimals));
  const display = () => props.shown ?? number();
  const editing = signal(false);
  const draft = signal('');
  let before = 0;
  // what the field opened with: left as it was, nothing is written (a value finer than the step stays as written)
  let opened = '';
  const s = (): Scrub => props;
  const drag = scrubbing(
    s,
    () => {
      before = props.value;
      opened = props.shown !== undefined ? '' : props.decimals !== undefined ? typedNumber(props.value) : number();
      draft.set(opened);
      editing.set(true);
    },
    { zones: true },
  );
  // held, its colour says the speed: the primary colour a step a point, and the timeline halves' Avid colours
  // (features/timeline-halves.tsx) past it, red ten times that and amber a tenth, as the Marketplace's site has them
  const look = () =>
    !drag.held()
      ? {
          box: 'bg-muted hover:bg-surface-container-highest focus-visible:bg-surface-container-highest',
          text: props.changed ? 'text-primary' : 'text-foreground',
        }
      : drag.speed() > 1
        ? { box: 'bg-label-red-container', text: 'text-on-label-red-container' }
        : drag.speed() < 1
          ? { box: 'bg-label-amber-container', text: 'text-on-label-amber-container' }
          : { box: 'bg-primary', text: 'text-primary-foreground' };
  const typed = (t: string) => {
    draft.set(t);
    const n = Number(t.trim());
    if (t.trim() && Number.isFinite(n) && !props.onSet) props.onChange(n);
  };
  const done = () => {
    if (!editing()) return;
    editing.set(false);
    if (draft().trim() === opened.trim()) {
      if (!props.onSet) props.onChange(before);
      return;
    }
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
  // as wide as its number, from 64 to 160 points, never wrapping: past that it ends in an ellipsis. Beside a slider it
  // is at least as wide as the longest number of the slider's range. Typed in, it widens with what is typed, so the
  // whole value shows however narrow the column (issue #1875).
  const room = () => {
    if (!props.fits) return 64;
    const d = props.decimals ?? props.displayDecimals ?? decimals(props.step);
    // a tabular digit is under 8.8 points wide, a decimal point about 3
    return Math.min(160, Math.max(64, 16 + 8.8 * longestNumber(props.fits.min, props.fits.max, d) - (d > 0 ? 6 : 0)));
  };
  const typedWidth = () => Math.max(room(), Math.min(200, 18 + 9 * draft().length));
  const box = 'h-7 rounded-(--radius-xs) px-(--space-2)';
  const words = `tabular-nums text-right text-(length:--type-label-large) leading-(--type-label-large-line) font-medium`;
  const field = (
    <View
      {...drag.props}
      focusable
      onKeyDown={stepKeys(s)}
      {...adjustable(s)}
      accessibilityLabel={props.label}
      accessibilityValue={{ min: props.min, max: props.max, now: props.value, text: display() }}
      class={`${box} max-w-40 justify-center select-none ${look().box}`}
      // dragged across, it steps: the sideways arrows, as a scrubby field's
      style={{ cursor: VALUE_DRAG, minWidth: room() }}
      testID={props.testID}
    >
      <Text class={`truncate tabular-nums ${words} ${look().text}`}>{display()}</Text>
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
          if (key !== 'Escape') return;
          editing.set(false);
          props.onChange(before);
        }}
        accessibilityLabel={props.label}
        testID={props.testID ? `${props.testID}-input` : undefined}
        class={`${box} ${words} bg-surface-container-highest text-foreground`}
        style={{ width: typedWidth() }}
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
