// Values set by hand, set one way everywhere: a sideways drag. A number shows in a field that takes typing on a tap and
// steps with a drag across it (ClipCombo's numeric field); a range is a thick track cut around a line handle (M3
// Expressive, the preview's play bar), never a round thumb; a chip that picks a mode can hold a value too, dragged
// sideways on the chip itself (the dimension chips' scores), so no bar of its own is needed. design-lint keeps nsh/base's
// Slider out of the rest of the Studio.
import { inContent } from './zoom';
import { scrubCursor, VALUE_DRAG } from './cursors';
import { signal, Text, View, type GestureResponderEvent, type KeyEvent } from 'nsh';
import { Input, Slider as BaseSlider } from 'nsh/base';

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
function adjustable(s: () => Scrub, label: string, text?: string) {
  const x = s();
  return {
    role: 'adjustable' as const,
    accessibilityLabel: label,
    accessibilityValue: { min: x.min, max: x.max, now: x.value, text: text ?? fmt(x.value, x.step) },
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
export function Slider(
  props: Scrub & {
    label: string;
    text?: string;
    size?: 'sm' | 'lg';
    onStart?: () => void;
    time?: boolean;
    /** Stretches of the range to light up on the track (where a compared version changed something), cut around the handle. */
    ranges?: { from: number; to: number }[];
    /** Stretches marked by a thin line along the track, under any `ranges` (the preview's baked frames: they show at once). */
    band?: { from: number; to: number }[];
    testID?: string;
    handleTestID?: string;
  },
) {
  const width = signal(0);
  const held = signal(false);
  const lg = props.size === 'lg';
  const gap = lg ? 8 : 4;
  const span = () => props.max - props.min || 1;
  const x = (v: number) => ((Math.max(props.min, Math.min(props.max, v)) - props.min) / span()) * width();
  const valueAt = (px: number) => snap(props.min + (px / Math.max(1, width())) * span(), { ...props, step: props.step });
  let x0 = 0,
    at = 0,
    v0 = 0,
    moved = false,
    last = 0;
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
  /** A lit stretch, as the track's parts are drawn, less the gap around the handle. */
  const lit = (a: number, b: number, tone = 'bg-tertiary', id = 'range') => {
    const h = x(props.value);
    const parts = [
      [a, Math.min(b, h - gap)],
      [Math.max(a, h + gap), b],
    ].filter(([l, r]) => r! - l! >= 1);
    return parts.map(([l, r]) => (
      <View
        class={`absolute ${lg ? 'h-4' : 'h-2'} rounded-(--radius-xs) ${tone}`}
        style={{ left: l!, width: r! - l!, opacity: 0.85, pointerEvents: 'none' }}
        testID={props.testID ? `${props.testID}-${id}` : undefined}
      />
    ));
  };
  /** A banded stretch: a thin line along the middle of the track, in the tone that reads on each side of the handle. */
  const band = (a: number, b: number) => {
    const h = x(props.value);
    return [
      [a, Math.min(b, h - gap), 'bg-on-primary/60'],
      [Math.max(a, h + gap), b, 'bg-primary/50'],
    ]
      .filter(([l, r]) => (r as number) - (l as number) >= 1)
      .map(([l, r, tone]) => (
        <View
          class={`absolute h-1 rounded-(--radius-full) ${tone}`}
          style={{ left: l as number, width: (r as number) - (l as number), pointerEvents: 'none' }}
          testID={props.testID ? `${props.testID}-band` : undefined}
        />
      ));
  };
  const s = (): Scrub => props;
  return (
    <View
      class={`${lg ? 'h-11' : 'h-7'} min-w-0 flex-1 justify-center rounded-(--radius-xs) focus-visible:bg-surface-container-high`}
      focusable
      onKeyDown={stepKeys(s)}
      {...adjustable(s, props.label, props.text)}
      onLayout={(e) => width.set(e.bounds.size.width)}
      style={props.time ? { cursor: scrubCursor(held()) } : undefined}
      onStartShouldSetResponder={() => true}
      onResponderGrant={(e) => {
        x0 = inContent(e).pageX;
        at = e.locationX;
        v0 = props.value;
        last = v0;
        moved = false;
        held.set(true);
        props.onStart?.();
      }}
      onResponderMove={(e) => {
        const dx = inContent(e).pageX - x0;
        if (!moved && Math.abs(dx) < 3) return;
        moved = true;
        last = valueAt(x(v0) + dx);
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
      {seg(0, x(props.value) - gap, true)}
      {seg(x(props.value) + gap, width(), false)}
      {(props.band ?? []).flatMap((r) => band(x(r.from), x(r.to)))}
      {(props.ranges ?? []).flatMap((r) => lit(x(r.from), x(r.to)))}
      <View
        class="absolute top-0 bottom-0 w-6 -ml-(--space-4) items-center justify-center"
        style={{ left: x(props.value), pointerEvents: 'none' }}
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
export function NumberField(props: Scrub & { label: string; changed?: boolean; testID?: string }) {
  const editing = signal(false);
  const draft = signal('');
  let before = 0;
  const s = (): Scrub => props;
  const drag = scrubbing(s, () => {
    before = props.value;
    draft.set(fmt(props.value, props.step));
    editing.set(true);
  });
  const typed = (t: string) => {
    draft.set(t);
    const n = Number(t.trim());
    if (t.trim() && Number.isFinite(n)) props.onChange(n);
  };
  const done = () => {
    if (!editing()) return;
    editing.set(false);
    const n = snap(Number(draft().trim()), props);
    if (draft().trim() && Number.isFinite(Number(draft().trim()))) {
      if (n !== props.value) props.onChange(n);
      props.onEnd?.(n);
    } else props.onChange(before);
  };
  const box = 'h-7 w-16 rounded-(--radius-xs) px-(--space-2)';
  const words = `tabular-nums text-right text-(length:--type-label-large) leading-(--type-label-large-line) font-medium`;
  const field = (
    <View
      {...drag.props}
      focusable
      onKeyDown={stepKeys(s)}
      {...adjustable(s, props.label)}
      class={`${box} justify-center select-none ${drag.held() ? 'bg-primary' : 'bg-muted hover:bg-surface-container-highest focus-visible:bg-surface-container-highest'}`}
      // dragged across, it steps: the sideways arrows, as a scrubby field's
      style={{ cursor: VALUE_DRAG }}
      testID={props.testID}
    >
      <Text class={`tabular-nums ${words} ${drag.held() ? 'text-primary-foreground' : props.changed ? 'text-primary' : 'text-foreground'}`}>
        {fmt(props.value, props.step)}
      </Text>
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
