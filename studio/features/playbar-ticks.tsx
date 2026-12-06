// Where something was said, on the preview's play bar: a tick over the track for each comment and good / bad mark
// about a moment or a stretch of the composition shown. A press goes there and opens it on the preview, in a card over
// the frame with its whole thread (NoteDetail): what the agent changed for it, fixed or not yet, a follow-up, handled.
import { computed, signal, Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { ARROW, POINTER } from '../ui/cursors';
import { floating, Ground, LABEL, PASS, surface } from '../ui/floating';
import { Hint, IconButton } from '../ui/button';
import { Icon, type IconName, type Tone } from '../ui/icon';
import { t as tr } from 'nsh/i18n';
import { NoteDetail } from './note-detail';
import { fmt, timeline } from '../store';
import { noteFocused } from './feedback';
import { RightMenu } from '../ui/menu';
import { openSaid, saidMenu } from './said-menu';
import { inTime, items, type Item, type Kind } from './said';

/** A tick's colour: the kind's, as the feedback panel's badges say it. */
const DOT: Record<Kind, string> = { comment: 'bg-secondary', good: 'bg-good-strong', bad: 'bg-destructive' };
/** The pressable square a tick sits in, centred on its moment (px). */
const HIT = 16;
/** Where the card starts, over the frame's foot (--space-3), and the room it leaves either side (--space-7) (px). */
const FOOT = 12;
const SIDE = 28;

export { openSaid };

const KIND: Record<Kind, { icon: IconName; box: string; ink: Tone }> = {
  comment: { icon: 'message-square', box: 'bg-secondary-container', ink: 'on-secondary-container' },
  good: { icon: 'thumbs-up', box: 'bg-good', ink: 'good-foreground' },
  bad: { icon: 'thumbs-down', box: 'bg-bad', ink: 'bad-foreground' },
};

/**
 * What was said, opened on the preview (from its tick, or its row in 历史): a card over the bottom of the frame with
 * its kind, words, moment and where, then its thread and what the person does with it (NoteDetail). ✕ closes it. A drag on
 * its own surface (any part no control takes) moves it off what is being looked at, inside the preview (the frame, or Before and After), kept where it was left.
 */
export function SaidCard() {
  const size = signal({ w: 0, h: 0 });
  const float = floating({
    key: 'moga.said-card-at',
    size,
    start: (area, s) => ({ x: (area.w - s.w) / 2, b: FOOT }),
  });
  // its own surface moves it (any part no control takes), raised while hovered or pressed
  const lift = surface(float);
  const it = computed(() => {
    const id = noteFocused();
    return id ? (items().find((x) => x.note?.id === id || x.example?.id === id) ?? null) : null;
  });
  const fps = () => timeline()?.fps ?? 30;
  return (
    <View class="absolute inset-0" style={{ pointerEvents: 'box-none', cursor: ARROW }} onLayout={float.onArea}>
      <If when={it()}>
        <View
          {...lift.props}
          ref={lift.ref}
          class={`absolute w-120 gap-(--space-3) rounded-(--radius-xl) bg-surface-container-high p-(--space-5)`}
          style={{ ...lift.style(), left: float.place().x, bottom: float.place().b, maxWidth: Math.max(0, float.area().w - 2 * SIDE) }}
          accessibilityLabel={tr('comments.move')}
          onLayout={(e) => size.set({ w: e.bounds.size.width, h: e.bounds.size.height })}
          // a press on the card stays on it: it neither plays nor moves time as the space around the frame does
          onStartShouldSetResponder={() => true}
          testID="said-card"
        >
          {/* the empty card: pressed and dragged, it follows, inside the preview */}
          <Ground lift={lift} round="rounded-(--radius-xl)" testID="said-ground" />
          <View class="flex-row items-start gap-(--space-3)" style={PASS}>
            <View class={`h-6 w-6 items-center justify-center rounded-(--radius-full) ${KIND[it()!.kind].box}`} style={LABEL}>
              <Icon name={KIND[it()!.kind].icon} size={14} tone={KIND[it()!.kind].ink} />
            </View>
            <View class="min-w-0 flex-1 gap-(--space-1)" style={PASS}>
              <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground" style={LABEL}>
                {it()!.text}
              </Text>
              <Text
                testID="said-when"
                style={LABEL}
                class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground"
              >
                {[`${fmt(it()!.t, fps())}${it()!.to !== undefined ? ` – ${fmt(it()!.to!, fps())}` : ''}`, it()!.where].filter(Boolean).join(' · ')}
              </Text>
            </View>
            <IconButton icon="x" label={tr('comments.close')} size="sm" onPress={() => noteFocused.set(null)} testID="said-close" />
          </View>
          <NoteDetail />
        </View>
      </If>
    </View>
  );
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
        <RightMenu
          items={() => saidMenu(it)}
          class="absolute"
          style={{ left: x(it.t) - HIT / 2, top: 0, width: HIT, height: HIT }}
          testID={`tick-menu-${it.key}`}
        >
          <Press
            onPress={() => openSaid(it)}
            selected={picked(it)}
            class="flex-1 items-center justify-center"
            style={{ cursor: POINTER }}
            accessibilityLabel={it.text}
            tooltip={<Hint>{it.note?.unread ? `${it.text} · ${tr('timeline.unread', { n: it.note.unread })}` : it.text}</Hint>}
            testID={`tick-${it.key}`}
          >
            {/* news the person has not read: a larger tick in the primary colour */}
            <View
              class={`${picked(it) || it.note?.unread ? 'h-3 w-3' : 'h-2 w-2'} rounded-(--radius-full) ${it.note?.unread ? 'bg-primary' : DOT[it.kind]} ${it.open || it.note?.unread ? '' : 'opacity-40'}`}
              testID={it.note?.unread ? `tick-unread-${it.key}` : undefined}
            />
          </Press>
        </RightMenu>
      ))}
    </View>
  );
}
