// Where something was said, on the preview's play bar: a row over the track shaped as the keyframe row is (param-keys.tsx),
// with an icon for each comment and good / bad mark that still waits, about a moment or a stretch of the composition shown
// (several close together: one chip with their count, opening their list; what is settled leaves the row, and stays in
// 反馈与历史). A press goes there and opens it: its icon grows into an island along the row, from its moment to the end
// of its stretch, naming the elements it is about, and a card over the frame shows its whole thread (NoteDetail): what
// the agent changed for it, fixed or not yet, a follow-up, handled. A press on the island closes it again.
import { computed, signal, Text, View } from 'nsh';
import { Button as Press, Popover } from 'nsh/base';
import { ARROW, POINTER } from '../ui/cursors';
import { floating, Ground, LABEL, PASS, surface } from '../ui/floating';
import { Hint, IconButton } from '../ui/button';
import { Icon, type IconName, type Tone } from '../ui/icon';
import { t as tr } from 'nsh/i18n';
import { NoteDetail } from './note-detail';
import { fmt, stamp, timeline } from '../store';
import { noteFocused } from './feedback';
import { RightMenu } from '../ui/menu';
import { openSaid, saidMenu } from './said-menu';
import { inTime, items, type Item, type Kind } from './said';
import { lit, litOf } from './feedback-lit';
import { TargetChips } from './said-targets';
import { labelOf } from './presence';
import { LOOK } from '../ui/labels';

/** An icon's circle, centred on its moment, and the whole of what a press takes (px). */
const MARK = 24;
/** A cluster's chip: its kind's icon and how many (px). */
const CHIP = 40;
/** The least room between two icons; closer, they are one chip (px). */
const GAP = 2;
/** The row, as high as the keyframe row (h-7), an icon centred in it (px). */
export const SAID_ROW = 28;
const TOP = (SAID_ROW - MARK) / 2;
/** Where the card starts, over the frame's foot (--space-3) (px). */
const FOOT = 12;
/** The card's width rule (px): 60% of the preview, at least 280 and at most 480; a preview too narrow for 280 with
 * 12 px either side gets a card as wide as it is less those 12 px. */
const CARD_MIN = 280;
const CARD_MAX = 480;
const CARD_SHARE = 0.6;
const CARD_EDGE = 12;

export { openSaid };

export const KIND: Record<Kind, { icon: IconName; box: string; ink: Tone; text: string }> = {
  comment: { icon: 'message-square', box: 'bg-secondary-container', ink: 'on-secondary-container', text: 'text-on-secondary-container' },
  good: { icon: 'thumbs-up', box: 'bg-good', ink: 'good-foreground', text: 'text-good-foreground' },
  bad: { icon: 'thumbs-down', box: 'bg-bad', ink: 'bad-foreground', text: 'text-bad-foreground' },
};

/** How wide the card is over a preview `area` points wide (CARD_* above): 360 → 280, 640 → 384, 960 and wider → 480. */
export function cardWidth(area: number): number {
  if (area - 2 * CARD_EDGE < CARD_MIN) return Math.max(0, area - 2 * CARD_EDGE);
  return Math.round(Math.min(CARD_MAX, Math.max(CARD_MIN, area * CARD_SHARE)));
}

/**
 * What was said, opened on the preview (from its tick, or its row in 历史): a card over the bottom of the frame with
 * its kind, words, moment and where (as wide as `cardWidth` says), then its thread and what the person does with it (NoteDetail). ✕ closes it. A drag on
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
          class={`absolute gap-(--space-3) rounded-(--radius-xl) bg-surface-container-high p-(--space-5)`}
          // as wide as the preview allows (cardWidth), and kept inside it as it is resized (floating's clamp)
          style={{ ...lift.style(), left: float.place().x, bottom: float.place().b, width: cardWidth(float.area().w) }}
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
                {[it()!.untimed ? '' : `${fmt(it()!.t, fps())}${it()!.to !== undefined ? ` – ${fmt(it()!.to!, fps())}` : ''}`, it()!.where]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            </View>
            <IconButton icon="x" label={tr('comments.close')} size="sm" onPress={() => noteFocused.set(null)} testID="said-close" />
          </View>
          <If when={it()!.targets?.length}>
            <TargetChips targets={it()!.targets!} t={it()!.t} to={it()!.to} />
          </If>
          <NoteDetail />
        </View>
      </If>
    </View>
  );
}

/** How an icon looks: the one open in the panel inverted, what still waits (or has news the person has not read, which
 * its red dot says) in its colour (a comment its author's, a mark its verdict's), what is settled quiet. */
function look(s: { picked: boolean; unread: boolean; open: boolean }, it: Item): { box: string; ink: Tone; text: string } {
  if (s.picked) return { box: 'bg-inverse-surface', ink: 'inverse-on-surface', text: 'text-inverse-on-surface' };
  if (!s.open && !s.unread) return { box: 'bg-muted', ink: 'muted-foreground', text: 'text-muted-foreground' };
  if (it.kind === 'comment' && it.who) {
    const l = LOOK[labelOf(it.who)];
    return { box: l.fill, ink: l.onTone, text: l.on };
  }
  return { box: KIND[it.kind].box, ink: KIND[it.kind].ink, text: KIND[it.kind].text };
}

/** At most this many rows of what was said; more at one place gather into a chip with their count. */
const LANES = 2;

/** What was said, in rows: left to right, each goes in the first row it does not overlap (`span` is how much of the
 * row it takes, from its icon's left edge to the end of its stretch); with no row free it joins the last one placed in
 * the bottom row, which is then one chip at their middle. */
export function stack<T>(all: readonly T[], span: (it: T) => [number, number], lanes = LANES): { lane: number; x: number; items: T[] }[] {
  const out: { lane: number; x: number; items: T[]; sum: number }[] = [];
  const ends: number[] = [];
  for (const it of [...all].sort((a, b) => span(a)[0] - span(b)[0])) {
    const [a, b] = span(it);
    const x = a + MARK / 2;
    let lane = 0;
    while (lane < lanes && ends[lane] !== undefined && ends[lane]! + GAP > a) lane++;
    if (lane < lanes) {
      out.push({ lane, x, items: [it], sum: x });
      ends[lane] = b;
      continue;
    }
    const last = out.findLast((g) => g.lane === lanes - 1)!;
    last.items.push(it);
    last.sum += x;
    last.x = last.sum / last.items.length;
    ends[lanes - 1] = Math.max(b, last.x + CHIP / 2);
  }
  return out.map(({ lane, x, items }) => ({ lane, x, items }));
}

/**
 * The feedback bar, over the play bar's track on the same clock (`from` to `to`, the bar's own range): each comment and
 * good / bad mark that still waits a dot at its moment, or a bar from its moment to the end of its stretch, in its
 * author's colour (a mark in its verdict's), news not yet read with a dot; ones that overlap stack in rows (`stack`),
 * and more than the rows hold at one place are one chip with their count that opens their list. What is settled or
 * lapsed is not on it (反馈与历史 keeps it), unless it is the one open, which grows into an island (`Island`). Pointing
 * at one lights what it is about (feedback-lit.tsx). Each row is as high as the keyframe row; it takes no height when
 * nothing waits in the range (a row of PlayBar's column, over the keyframes).
 */
export function Ticks(props: { from: number; to: number }) {
  const width = signal(0);
  const picked = (it: Item) => !!noteFocused() && noteFocused() === (it.note?.id ?? it.example?.id);
  const shown = computed(() => items().filter((it) => inTime(it) && (it.open || picked(it)) && it.t >= props.from - 1e-3 && it.t <= props.to + 1e-3));
  const x = (t: number) => ((Math.max(props.from, Math.min(props.to, t)) - props.from) / (props.to - props.from || 1)) * width();
  const end = (it: Item) => (it.to !== undefined && x(it.to) - x(it.t) > 1 ? x(it.to) : null);
  const groups = computed(() => stack(shown(), (it) => [x(it.t) - MARK / 2, (end(it) ?? x(it.t)) + MARK / 2]));
  const rows = computed(() => Math.max(1, ...groups().map((g) => g.lane + 1)));
  return (
    <If when={shown().length}>
      {/* over the track's row (z-10): the playhead's handle, standing at a moment an icon marks, reaches up to it */}
      <View
        class="z-10 w-full rounded-(--radius-sm) bg-surface-container-highest"
        style={{ height: SAID_ROW * rows(), pointerEvents: 'box-none' }}
        onLayout={(e) => width.set(e.bounds.size.width)}
        onMouseLeave={() => lit.set(null)}
        testID="playbar-ticks"
      >
        {groups().map((g) =>
          g.items.length > 1 ? (
            <Cluster items={g.items} x={g.x} top={g.lane * SAID_ROW + TOP} picked={picked} />
          ) : picked(g.items[0]!) ? (
            <Island it={g.items[0]!} x={x(g.items[0]!.t)} end={end(g.items[0]!)} row={width()} top={g.lane * SAID_ROW + TOP} />
          ) : (
            <Mark it={g.items[0]!} x={x(g.items[0]!.t)} end={end(g.items[0]!)} top={g.lane * SAID_ROW + TOP} />
          ),
        )}
      </View>
    </If>
  );
}

/** Pointing at a thing said lights what it is about; leaving it, nothing. */
const pointing = (it: Item) => ({
  onMouseEnter: () => lit.set(litOf({ t: it.t, to: it.to, targets: it.targets, names: namesOf(it) })),
  onMouseLeave: () => lit.set(null),
});

/** The elements a thing said is about, by name. */
function namesOf(it: Item): string[] {
  const x = it.note ?? it.example;
  if (!x) return [];
  return x.layers?.length ? x.layers : x.layer ? [x.layer] : x.track ? [x.track] : [];
}

/**
 * The one open, its icon grown into an island along the row: from its moment to the end of its stretch (at least as
 * wide as its words), its icon, the elements it is about and its moment or stretch; kept inside the row. Pressed, it
 * closes, back to its icon.
 */
function Island(props: { it: Item; x: number; end: number | null; row: number; top: number }) {
  const it = () => props.it;
  const fps = () => timeline()?.fps ?? 30;
  const when = () => `${stamp(it().t)}${it().to !== undefined && it().to! > it().t ? ` – ${stamp(it().to!)}` : ''}`;
  const words = () => [namesOf(it()).join(tr('common.list_sep')), when()].filter(Boolean).join(' · ');
  // from its icon's left edge to its stretch's end (and the icon's half past it); near the row's right end it is
  // pushed back left so its words stay whole, never past either end
  const w = signal(MARK);
  const reach = () => (props.end === null ? MARK : props.end - props.x + MARK);
  const left = () => Math.max(0, Math.min(props.x - MARK / 2, props.row - w()));
  return (
    <RightMenu items={() => saidMenu(it())} class="absolute" style={{ left: left(), top: props.top, height: MARK }} testID={`tick-menu-${it().key}`}>
      <View {...pointing(it())}>
        <Press
          onPress={() => noteFocused.set(null)}
          selected
          class="h-6 flex-row items-center gap-(--space-1) rounded-(--radius-full) bg-inverse-surface pr-(--space-3)"
          style={{ minWidth: Math.min(reach(), props.row), maxWidth: Math.max(MARK, props.row), cursor: POINTER }}
          onLayout={(e) => w.set(e.bounds.size.width)}
          accessibilityLabel={it().text}
          tooltip={<Hint>{`${it().text} · ${fmt(it().t, fps())}`}</Hint>}
          testID={`tick-${it().key}`}
        >
          <View class="h-6 w-6 items-center justify-center" style={LABEL}>
            <Icon name={KIND[it().kind].icon} size={14} tone="inverse-on-surface" />
          </View>
          <Text
            class="min-w-0 shrink truncate text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium tabular-nums text-inverse-on-surface"
            style={LABEL}
            testID="tick-island-words"
          >
            {words()}
          </Text>
        </Press>
      </View>
    </RightMenu>
  );
}

/** One thing said: a dot at its moment, or a bar to the end of its stretch, with its kind's icon at its start, in its
 * colour; pressed, it opens; right-clicked, its menu; pointed at, what it is about lights. */
function Mark(props: { it: Item; x: number; end: number | null; top: number }) {
  const it = () => props.it;
  const l = () => look({ picked: false, unread: !!it().note?.unread, open: it().open }, it());
  const w = () => (props.end === null ? MARK : props.end - props.x + MARK);
  return (
    <RightMenu
      items={() => saidMenu(it())}
      class="absolute"
      style={{ left: props.x - MARK / 2, top: props.top, width: w(), height: MARK }}
      testID={`tick-menu-${it().key}`}
    >
      <View {...pointing(it())}>
        <Press
          onPress={() => openSaid(it())}
          class={`h-6 flex-row items-center rounded-(--radius-full) ${l().box} hover:opacity-80`}
          style={{ width: w(), cursor: POINTER }}
          accessibilityLabel={it().text}
          tooltip={<Hint>{it().note?.unread ? `${it().text} · ${tr('timeline.unread', { n: it().note?.unread ?? 0 })}` : it().text}</Hint>}
          testID={`tick-${it().key}`}
        >
          <View class="h-6 w-6 items-center justify-center" testID={props.end === null ? undefined : 'tick-span'}>
            <Icon name={KIND[it().kind].icon} size={14} tone={l().ink} />
          </View>
          <If when={it().note?.unread}>
            <Unread testID={`tick-unread-${it().key}`} />
          </If>
        </Press>
      </View>
    </RightMenu>
  );
}
/** News not read yet: a red dot at an icon's top right, as the rail's alerts. */
function Unread(props: { testID?: string }) {
  return (
    <View
      class="absolute right-(--space-0) top-(--space-0) h-2 w-2 rounded-(--radius-full) bg-destructive"
      style={{ pointerEvents: 'none' }}
      testID={props.testID}
    />
  );
}

/** Which chip's list is open: the key of the first thing said in it. */
const openCluster = signal<string | null>(null);

/** Several things said at one place: a chip with the first one's icon (news first, then what waits) and how many;
 * pressed, their list, where each opens as its icon would and has its menu. */
function Cluster(props: { items: Item[]; x: number; top: number; picked: (it: Item) => boolean }) {
  // kept outside the chip, which is drawn again whenever what was said changes: its list stays open meanwhile
  const id = () => [...props.items].sort((a, b) => a.t - b.t)[0]!.key;
  const open = { get: () => openCluster() === id(), set: (o: boolean) => openCluster.set(o ? id() : null) };
  const sorted = () => [...props.items].sort((a, b) => +!!b.note?.unread - +!!a.note?.unread || +b.open - +a.open || a.t - b.t);
  const lead = () => sorted()[0]!;
  const unread = () => props.items.some((it) => it.note?.unread);
  const l = () => look({ picked: props.items.some(props.picked), unread: unread(), open: props.items.some((it) => it.open) }, lead());
  const label = () => tr('timeline.said_here', { n: props.items.length });
  return (
    <View class="absolute" style={{ left: props.x - CHIP / 2, top: props.top, width: CHIP, height: MARK }}>
      <Popover
        open={open.get()}
        onOpenChange={({ open: o }) => open.set(o)}
        placement="top"
        align="center"
        offset={6}
        margin={8}
        popupClass="rounded-(--radius-lg) bg-surface-container-high shadow-lg"
        trigger={
          // the popover opens and closes it on a press
          <View
            class={`h-6 flex-row items-center justify-center gap-(--space-1) rounded-(--radius-full) ${l().box} hover:opacity-80`}
            style={{ width: CHIP, cursor: POINTER }}
            accessibilityLabel={label()}
            tooltip={<Hint off={open.get()}>{[label(), ...sorted().map((it) => it.text)].join('\n')}</Hint>}
            testID="tick-cluster"
          >
            <Icon name={KIND[lead().kind].icon} size={14} tone={l().ink} />
            <Text class={`text-(length:--type-label-small) leading-(--type-label-small-line) font-medium tabular-nums ${l().text}`} style={LABEL}>
              {String(props.items.length)}
            </Text>
            <If when={unread()}>
              <Unread testID={`tick-unread-${lead().key}`} />
            </If>
          </View>
        }
      >
        <View class="gap-(--space-1) p-(--space-2)" style={{ width: 320 }} testID="tick-cluster-list">
          {sorted().map((it) => (
            <RightMenu items={() => saidMenu(it)} testID={`tick-row-menu-${it.key}`}>
              <View {...pointing(it)}>
                <Press
                  onPress={() => {
                    open.set(false);
                    openSaid(it);
                  }}
                  selected={props.picked(it)}
                  class="flex-row items-center gap-(--space-3) rounded-(--radius-sm) p-(--space-2) hover:bg-accent selected:bg-secondary-container"
                  style={{ cursor: POINTER }}
                  accessibilityLabel={it.text}
                  testID={`tick-row-${it.key}`}
                >
                  <View
                    class={`h-6 w-6 items-center justify-center rounded-(--radius-full) ${look({ picked: false, unread: !!it.note?.unread, open: it.open }, it).box}`}
                  >
                    <Icon name={KIND[it.kind].icon} size={14} tone={look({ picked: false, unread: !!it.note?.unread, open: it.open }, it).ink} />
                  </View>
                  <View class="min-w-0 flex-1">
                    <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{it.text}</Text>
                    <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                      {[
                        `${fmt(it.t, timeline()?.fps ?? 30)}${it.to !== undefined ? ` – ${fmt(it.to, timeline()?.fps ?? 30)}` : ''}`,
                        it.note?.unread ? tr('timeline.unread', { n: it.note.unread }) : '',
                        it.where,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </View>
                </Press>
              </View>
            </RightMenu>
          ))}
        </View>
      </Popover>
    </View>
  );
}
