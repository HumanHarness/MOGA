// What was said on the timeline: the feedback lane's chips (notes, good and bad marks), clustered where they crowd, the
// chooser that opens a cluster, and the chips and actions on an element's own block. Split from timeline.tsx.
import { computed, Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { Button, Hint } from '../ui/button';
import { Icon, type IconName, type Tone } from '../ui/icon';
import { type Example, type Note, type Timeline } from '../api';
import { selection, timeline } from '../store';
import { openSide } from '../panels';
import { noteFocused, openLayer, pickLayer, quoteSelection, sayAboutIt, seek } from './feedback';
import { t as tr } from 'nsh/i18n';
import { scoped } from '../scope';
import { Lane } from './timeline-brush';
import { type Block } from './timeline-rows';
import { HEAD_W, LANE, ROW, RULER, frameStretch, left, pps, width, zoom } from './timeline-view';
import { waiting } from './timeline-note';
import { layerFocus } from './layer-focus';

/** An open note stands out; resolved ones go quiet. */
export const tint = (n: Note) => (!waiting(n) ? 'bg-muted opacity-60' : 'bg-primary-container');
export const ink = (n: Note): Tone => (!waiting(n) ? 'muted-foreground' : 'on-primary-container');
export const INK_TEXT: Partial<Record<Tone, string>> = {
  'muted-foreground': 'text-muted-foreground',
  'on-primary-container': 'text-on-primary-container',
  'good-foreground': 'text-good-foreground',
  'bad-foreground': 'text-bad-foreground',
};

/**
 * Feedback on the timeline is what was said about a stretch of time: a moment or a stretch of the film. What was said
 * about one element sits on that element's block on its track, and about a scene on the scene, as a document's comments
 * sit beside their words. The icon says what it is (a comment or a thumb); the colour says which
 * way it leans. The lane is always one row, drawn on the same clock as the ruler and the
 * tracks. Level of detail, as on a map: a chip sits at its start and reaches as far as its stretch, or the next chip;
 * chips that would touch gather into one chip with their counts, and zooming in parts them. Pressing a gathered chip
 * lists what is in it, to pick one (and offers to zoom in when that would part them).
 */
export type FeedItem = { key: string; t: number; to?: number; note?: Note; example?: Example };
export const FEED = 28 + 4; // one row of the lane: h-7 and the gap under it
export const CHIP = 22; // a chip, in pixels
/** The list a gathered chip opened: what is in it, and where (seconds) it sits. */
export const chooser = scoped<{ items: FeedItem[]; t: number; parts: boolean; from: number; to: number } | null>(null);
/** Groups of items whose chips would touch, in time order: a group of one is drawn as itself, a larger one gathered. */
export function cluster(items: FeedItem[], pps: number) {
  const groups: { items: FeedItem[]; t: number; end: number }[] = [];
  for (const it of [...items].sort((a, b) => a.t - b.t)) {
    const g = groups[groups.length - 1];
    if (g && it.t < g.end + 2 / pps) {
      g.items.push(it);
      g.end = it.t + CHIP / pps;
    } else groups.push({ items: [it], t: it.t, end: it.t + CHIP / pps });
  }
  return groups;
}
export type Kind = 'comment' | 'good' | 'bad';
export const KIND_ICON: Record<Kind, IconName> = { comment: 'message-square', good: 'thumbs-up', bad: 'thumbs-down' };
export const kindOf = (it: FeedItem): Kind => (it.note ? 'comment' : it.example!.verdict === 'good' ? 'good' : 'bad');
export const counts = (items: FeedItem[]) => {
  const c = new Map<Kind, number>();
  for (const it of items) c.set(kindOf(it), (c.get(kindOf(it)) ?? 0) + 1);
  return (['bad', 'comment', 'good'] as Kind[]).filter((k) => c.has(k)).map((k) => ({ kind: k, n: c.get(k)! }));
};
/** Several things said at once, as one chip: what kinds and how many. Pressing it frames them. */
export function Cluster(props: {
  items: FeedItem[];
  from: number;
  to: number;
  class: string;
  style: Record<string, number>;
  testID: string;
  onPress?: () => void;
}) {
  return (
    <Press
      onPress={props.onPress ?? (() => frameStretch(props.from, Math.max(props.to, props.from + 0.4)))}
      class={`flex-row items-center gap-(--space-2) overflow-hidden rounded-(--radius-sm) bg-secondary-container px-(--space-2) hover:opacity-90 ${props.class}`}
      style={props.style}
      accessibilityLabel={tr('timeline.cluster', { n: props.items.length })}
      tooltip={<Hint>{tr('timeline.cluster_hint', { n: props.items.length })}</Hint>}
      testID={props.testID}
    >
      {counts(props.items).map((c) => (
        <View class="flex-row items-center gap-(--space-1)">
          <Icon name={KIND_ICON[c.kind]} size={16} tone="on-secondary-container" />
          <Text class="tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) text-on-secondary-container">{c.n}</Text>
        </View>
      ))}
    </Press>
  );
}
/** One thing said: a comment opens its card; a good / bad mark seeks to where it is. */
export function FeedChip(props: { it: FeedItem; w: number; class: string; style: Record<string, number> }) {
  const n = props.it.note;
  if (n) {
    const open = n.status === 'open';
    return (
      <Press
        onPress={() => {
          noteFocused.set(n.id);
          openSide('history');
          seek(n.t);
        }}
        selected={noteFocused() === n.id}
        class={`flex-row items-center gap-(--space-2) overflow-hidden rounded-(--radius-sm) px-(--space-1) ${tint(n)} selected:opacity-100 ${props.class}`}
        style={props.style}
        accessibilityLabel={tr('timeline.note_label', { who: tr('common.comment'), text: n.text })}
        testID={`note-${n.id}`}
      >
        <Icon name={n.changed ? 'rotate-ccw-clock' : open ? 'message-square' : 'check'} size={16} tone={ink(n)} />
        {props.w > 60 ? <Text class={`truncate text-(length:--type-label-small) leading-(--type-label-small-line) ${INK_TEXT[ink(n)]}`}>{n.text}</Text> : null}
      </Press>
    );
  }
  const e = props.it.example!;
  const good = e.verdict === 'good';
  return (
    <Press
      onPress={() => {
        // a mark is a note too (the same record): its row in the feedback panel opens, and says when it is handled
        if (timeline()?.notes.some((n) => n.id === e.id)) {
          noteFocused.set(e.id);
          openSide('history');
        }
        seek(props.it.t);
      }}
      selected={noteFocused() === e.id}
      class={`flex-row items-center gap-(--space-2) overflow-hidden rounded-(--radius-sm) px-(--space-1) ${good ? 'bg-good' : 'bg-bad'} ${e.status === 'resolved' ? 'opacity-50' : ''} ${props.class}`}
      style={props.style}
      accessibilityLabel={tr('timeline.note_label', { who: good ? tr('common.good_example') : tr('common.bad_example'), text: e.note })}
      testID={`verdict-${e.id}`}
    >
      <Icon name={good ? 'thumbs-up' : 'thumbs-down'} size={16} tone={good ? 'good-foreground' : 'bad-foreground'} />
      {props.w > 60 ? (
        <Text class={`truncate text-(length:--type-label-small) leading-(--type-label-small-line) ${good ? 'text-good-foreground' : 'text-bad-foreground'}`}>
          {e.note}
        </Text>
      ) : null}
    </Press>
  );
}
export function Feedback(props: { items: FeedItem[]; pps: number }) {
  const groups = computed(() => cluster(props.items, props.pps));
  // a chip reaches as far as its stretch, or the next chip, whichever is nearer
  const next = (g: number) => (groups()[g + 1]?.t ?? Infinity) * props.pps - 4;
  const chip = (it: FeedItem, g: number) => {
    const reach = it.to !== undefined ? Math.min(it.to * props.pps, next(g)) : 0;
    const w = Math.max(CHIP, reach - it.t * props.pps);
    return <FeedChip it={it} w={w} class="absolute" style={{ left: it.t * props.pps, width: w, top: 4, height: FEED - 12 }} />;
  };
  return (
    <Lane row={ROW.lane} testID="comments-lane" label={tr('timeline.feedback_lane')}>
      {groups().map((g, i) => {
        if (g.items.length === 1) return chip(g.items[0], i);
        const from = g.t;
        const to = Math.max(...g.items.map((it) => it.t));
        // would they part at the closest zoom?
        const parts = (to - from) * 24 * (props.pps / zoom()) >= CHIP && zoom() < 24;
        return (
          <Cluster
            items={g.items}
            from={from}
            to={to}
            onPress={() => chooser.set({ items: g.items, t: g.t, parts, from, to })}
            class="absolute"
            style={{ left: g.t * props.pps, width: Math.max(CHIP, 24 + 32 * counts(g.items).length), top: 4, height: FEED - 12 }}
            testID={`feed-cluster-${g.t.toFixed(2)}`}
          />
        );
      })}
    </Lane>
  );
}
/** What a gathered chip holds, as a list under it: pick one to open it (a comment) or go to it (a mark). */
export function Chooser() {
  const c = chooser;
  const W = 320;
  const x = computed(() => (c() ? Math.max(0, Math.min((c()!.t - left()) * pps(), width() - W - 8)) : 0));
  const pick = (it: FeedItem) => {
    chooser.set(null);
    seek(it.t);
    if (it.note) {
      noteFocused.set(it.note.id);
      openSide('history');
    }
  };
  return (
    <If when={c()}>
      <View
        class="absolute gap-(--space-1) rounded-(--radius-lg) bg-surface-container-high p-(--space-2) shadow-lg"
        style={{ top: RULER + LANE + 4, left: HEAD_W + 4 + x(), width: W }}
        testID="feed-chooser"
      >
        {c()!.items.map((it) => {
          const n = it.note;
          const k = kindOf(it);
          return (
            <Press
              onPress={() => pick(it)}
              class="flex-row items-center gap-(--space-3) rounded-(--radius) px-(--space-3) py-(--space-2) hover:bg-accent"
              accessibilityLabel={
                n
                  ? tr('timeline.note_label', { who: tr('common.comment'), text: n.text })
                  : tr('timeline.note_label', { who: k === 'good' ? tr('common.good_example') : tr('common.bad_example'), text: it.example!.note })
              }
              testID={`choose-${it.key}`}
            >
              <Icon name={KIND_ICON[k]} size={16} tone={k === 'good' ? 'good-strong' : k === 'bad' ? 'destructive' : 'on-primary-container'} />
              <Text class="flex-1 truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-foreground">
                {n ? n.text : it.example!.note}
              </Text>
              <Text class="tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">{`${it.t.toFixed(2)} s`}</Text>
            </Press>
          );
        })}
        <View class="flex-row justify-end gap-(--space-2) pt-(--space-1)">
          <If when={c()!.parts}>
            <Button
              label={tr('timeline.zoom_to')}
              icon="zoom-in"
              variant="text"
              size="sm"
              onPress={() => {
                const { from, to } = c()!;
                chooser.set(null);
                frameStretch(from, Math.max(to, from + 0.4));
              }}
              testID="chooser-zoom"
            />
          </If>
          <Button label={tr('rail.close')} variant="text" size="sm" onPress={() => chooser.set(null)} testID="chooser-close" />
        </View>
      </View>
    </If>
  );
}
/** Where a good / bad mark sits on the feedback lane: its moment or stretch (a scene's sits on the scene, an element's on its block). */
export function exampleSpan(tl: Timeline, e: Example): { t: number; to?: number } | null {
  if (e.scope === 'frame') return { t: e.t ?? 0 };
  if (e.scope === 'range') return { t: e.from ?? 0, to: e.to };
  if (e.scope === 'reference') return e.from !== undefined ? { t: e.from, to: e.to } : { t: e.t ?? 0 };
  return null;
}

/** What was said about one element, on its block: chips while they fit, else one chip of counts that frames it. */
export function ClipFeedback(props: { items: FeedItem[]; p: Block; pps: number }) {
  const w = () => (props.p.end - props.p.start) * props.pps;
  // the block keeps room for its icon and the start of its name
  const fits = () => props.items.length * (CHIP + 2) + 64 <= w();
  return (
    <If when={props.items.length}>
      {fits() ? (
        <View class="flex-row gap-(--space-1)">
          {props.items.map((it) => (
            <FeedChip it={it} w={CHIP} class="" style={{ width: CHIP, height: CHIP }} />
          ))}
        </View>
      ) : (
        <Cluster
          items={props.items}
          from={props.p.start}
          to={props.p.end}
          class=""
          style={{ height: CHIP }}
          testID={`clip-feedback-${props.p.scene}-${props.p.layer}`}
        />
      )}
    </If>
  );
}

/** The block under the pointer, which shows its actions. */
export const hoverPart = scoped<Block | null>(null);

/** Quote and note on one block, at its right end over its content: icons, with their words where the block is wide. */
// a hovered block's buttons (打开, 引用, 批注) sit at its right end: shown from this width (points), they take less than
// half of it, icons only; their words too from ACTIONS_WIDE
export const ACTIONS_MIN = 300;
export const ACTIONS_WIDE = 600;
export function ClipActions(props: { p: Block; wide: boolean }) {
  const take = () => {
    pickLayer(props.p.scene, props.p.layer);
    seek(props.p.start);
  };
  const act = (icon: IconName, label: string, run: () => void, testID: string) => (
    <Press
      onPress={run}
      accessibilityLabel={label}
      class="h-6 flex-row items-center gap-(--space-2) rounded-(--radius-full) bg-surface-container-lowest px-(--space-3) shadow-sm hover:bg-surface-container"
      testID={testID}
    >
      <Icon name={icon} size={16} tone="primary" />
      <If when={props.wide}>
        <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-primary">{label}</Text>
      </If>
    </Press>
  );
  return (
    // claims the press before the block under it does, so a press on a button is the button's, not a tap on the block
    <View class="absolute inset-y-0 right-(--space-2) flex-row items-center gap-(--space-2)" onStartShouldSetResponder={() => true}>
      {/* what a double click does: the asset it shows, the composition it nests, or the element alone, in a tab; not on
       * that element's own tab, which is already it */}
      {layerFocus()?.layer === props.p.layer
        ? null
        : act('external-link', tr('timeline.open_clip'), () => openLayer(props.p.scene, props.p.layer), `part-open-${props.p.scene}-${props.p.layer}`)}
      {act(
        'quote',
        tr('common.quote'),
        () => {
          take();
          quoteSelection(selection());
        },
        `part-quote-${props.p.scene}-${props.p.layer}`,
      )}
      {act(
        'message-square-plus',
        tr('common.comment'),
        () => {
          take();
          sayAboutIt();
        },
        `part-comment-${props.p.scene}-${props.p.layer}`,
      )}
    </View>
  );
}
