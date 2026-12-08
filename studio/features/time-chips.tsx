// When a piece of feedback is about, as chips on the selection toolbar and as marks on the preview's play bar. It is
// about a moment (its start) until an end is added; the end stays a frame after the start at least, and goes again
// only by its own ✕, so a drag never turns a stretch back into a moment by accident.
import { signal, View, type GestureResponderEvent } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Chip } from '../ui/chip';
import { Hint } from '../ui/button';
import { LOOK, type Label } from '../ui/labels';
import { TOUCH } from '../ui/touch';
import { inContent } from '../ui/zoom';
import { scrubCursor } from '../ui/cursors';
import { duration, selection } from '../store';
import { addEnd, clockEnd, dropEnd, frameLen, hasEnd, moveEnd, moveStart, seek, span, subject } from './feedback';

/** The start's colour and the end's, the same on the chips and on the play bar. */
const START_LABEL: Label = 'green';
export const START = LOOK[START_LABEL];
export const END = LOOK.red;
const secs = (t: number) => `${t.toFixed(2)} s`;
/** Points of travel per frame on a chip: a short drag is a few frames, a long one seconds. */
const PX = 3;

/** The toolbar's time: a start chip, and an end chip (with its ✕) or a chip that adds one. Each is dragged sideways
 * to move it a frame every few points (Shift ten, Option a tenth), and a tap shows its frame on the preview. */
export function TimeChips(props: { id: string }) {
  const size = TOUCH ? 'lg' : 'sm';
  // the film's length, or a sound's in its own tab
  const d = () => duration() || clockEnd();
  return (
    <View class="min-w-0 shrink flex-row items-center gap-(--space-2)" testID={props.id}>
      <View class="shrink-0" tooltip={<Hint>{tr('range.start', { at: secs(span().from) })}</Hint>}>
        <Chip
          label={secs(span().from)}
          // a moment is a time on the clock; with an end, it is where the stretch starts, the end's mirror
          icon={hasEnd() ? 'arrow-left-to-line' : 'clock'}
          ink={START.ink}
          size={size}
          hint={tr('range.start', { at: secs(span().from) })}
          onPress={() => seek(span().from)}
          scrub={{ value: span().from, min: 0, max: hasEnd() ? span().to - frameLen() : d(), step: frameLen(), px: PX, onChange: moveStart }}
          testID={`${props.id}-from`}
        />
      </View>
      <If
        when={hasEnd()}
        else={
          <Chip
            label={tr('range.add_end')}
            icon="plus"
            size={size}
            hint={tr('range.add_end_hint')}
            // read on the press: a sound's length comes after its chip is drawn
            onPress={() => span().from < d() - frameLen() && addEnd()}
            testID={`${props.id}-add-end`}
          />
        }
      >
        <View class="shrink-0" tooltip={<Hint>{tr('range.end', { at: secs(span().to) })}</Hint>}>
          <Chip
            label={secs(span().to)}
            icon="arrow-right-to-line"
            ink={END.ink}
            size={size}
            hint={tr('range.end', { at: secs(span().to) })}
            onPress={() => seek(span().to)}
            onRemove={dropEnd}
            scrub={{ value: span().to, min: span().from + frameLen(), max: d(), step: frameLen(), px: PX, onChange: moveEnd }}
            testID={`${props.id}-to`}
          />
        </View>
      </If>
    </View>
  );
}

/** The feedback's stretch, lit on the play bar's own track in the start's colour (none for a moment): what the bar's
 * `ranges` draw. Shown while the selection toolbar is. */
export const noteRanges = (): { from: number; to: number; look: Label }[] =>
  (selection() || subject()) && hasEnd() ? [{ from: span().from, to: span().to, look: START_LABEL }] : [];

/** The feedback's ends on the preview's play bar, as handles of their own beside the playhead's (from–to is the stretch
 * the bar shows): the start's in the start's colour, the end's in the end's. Each is dragged along the bar by frames,
 * and the preview shows the frame under the handle dragged, as the playhead's does. Shown while the selection toolbar
 * is; the stretch between them is lit on the track itself (`noteRanges`). */
export function NoteSpanBar(props: { from: number; to: number }) {
  const width = signal(0);
  const held = signal<'from' | 'to' | null>(null);
  const shown = () => !!(selection() || subject());
  const x = (t: number) => ((Math.max(props.from, Math.min(props.to, t)) - props.from) / (props.to - props.from || 1)) * width();
  const onBar = (t: number) => t >= props.from - 1e-6 && t <= props.to + frameLen() + 1e-6;
  let x0 = 0,
    t0 = 0;
  const drag = (which: 'from' | 'to') => ({
    onStartShouldSetResponder: () => true,
    onResponderGrant: (e: GestureResponderEvent) => {
      x0 = inContent(e).pageX;
      t0 = span()[which];
      held.set(which);
      seek(t0);
    },
    onResponderMove: (e: GestureResponderEvent) => {
      const dt = ((inContent(e).pageX - x0) / Math.max(1, width())) * (props.to - props.from);
      const t = Math.round((t0 + dt) / frameLen()) * frameLen();
      if (which === 'from') moveStart(t);
      else moveEnd(t);
    },
    onResponderRelease: () => held.set(null),
    onResponderTerminate: () => held.set(null),
  });
  const handle = (which: 'from' | 'to') => (
    <If when={onBar(span()[which])}>
      <View
        class="absolute top-0 bottom-0 items-center justify-center"
        style={{ left: x(span()[which]) - HIT / 2, width: HIT, cursor: scrubCursor(held() === which) }}
        tooltip={<Hint>{tr(which === 'from' ? 'range.start' : 'range.end', { at: secs(span()[which]) })}</Hint>}
        {...drag(which)}
        testID={`note-span-${which}`}
      >
        <View class={`h-11 rounded-(--radius-full) ${which === 'from' ? START.solid : END.solid}`} style={{ width: held() === which ? 2 : 4 }} />
      </View>
    </If>
  );
  return (
    <If when={shown()}>
      <View class="absolute inset-0" style={{ pointerEvents: 'box-none' }} onLayout={(e) => width.set(e.bounds.size.width)} testID="note-span">
        {handle('from')}
        <If when={hasEnd()}>{handle('to')}</If>
      </View>
    </If>
  );
}
/** How wide a finger or the mouse may take an end's handle by (points). */
const HIT = TOUCH ? 24 : 16;
