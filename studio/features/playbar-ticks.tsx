// Where something was said, on the preview's play bar: a tick over the track for each comment and good / bad mark
// about a moment or a stretch of the composition shown. A press goes there and opens it in the feedback panel.
import { computed, signal, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { Hint } from '../ui/button';
import { timeline } from '../store';
import { openSide } from '../panels';
import { noteFocused, seek } from './feedback';
import { inTime, items, type Item, type Kind } from './said';

/** A tick's colour: the kind's, as the feedback panel's badges say it. */
const DOT: Record<Kind, string> = { comment: 'bg-secondary', good: 'bg-good-strong', bad: 'bg-destructive' };
/** The pressable square a tick sits in, centred on its moment (px). */
const HIT = 16;

/** Opens what a tick marks: the playhead goes to it and its row opens in 反馈与历史 (a mark is a note too). */
export function openSaid(it: Item) {
  seek(it.t);
  const e = it.example;
  const id = it.note?.id ?? (e && timeline()?.notes.some((n) => n.id === e.id) ? e.id : null);
  if (id) noteFocused.set(id);
  openSide('history');
}

/**
 * The ticks, laid over the play bar on the same clock (`from` to `to`, the bar's own range): above the track, so the
 * track stays a scrub surface. What is settled goes quiet; the one open in the panel stands out.
 */
export function Ticks(props: { from: number; to: number }) {
  const width = signal(0);
  // where ticks meet, what still waits is drawn over what is settled, and a comment over a mark
  const shown = computed(() =>
    items()
      .filter((it) => inTime(it) && it.t >= props.from - 1e-3 && it.t <= props.to + 1e-3)
      .sort((a, b) => +a.open - +b.open || +(a.kind === 'comment') - +(b.kind === 'comment')),
  );
  const x = (t: number) => ((t - props.from) / (props.to - props.from || 1)) * width();
  const picked = (it: Item) => !!noteFocused() && noteFocused() === (it.note?.id ?? it.example?.id);
  return (
    <View
      class="absolute inset-x-0 top-0"
      style={{ height: HIT, pointerEvents: 'box-none' }}
      onLayout={(e) => width.set(e.bounds.size.width)}
      testID="playbar-ticks"
    >
      {shown().map((it) => (
        <Press
          onPress={() => openSaid(it)}
          selected={picked(it)}
          class="absolute items-center justify-center"
          style={{ left: x(it.t) - HIT / 2, top: 0, width: HIT, height: HIT }}
          accessibilityLabel={it.text}
          tooltip={<Hint>{it.text}</Hint>}
          testID={`tick-${it.key}`}
        >
          <View class={`${picked(it) ? 'h-3 w-3' : 'h-2 w-2'} rounded-(--radius-full) ${DOT[it.kind]} ${it.open ? '' : 'opacity-40'}`} />
        </Press>
      ))}
    </View>
  );
}
