// The timeline under the preview, laid out as WeftCut lays its own: a sticky header column, a ruler, reserved lanes for
// scenes, comments and judgements, then one row per track with a block per layer, and the playhead across all of them.
// It is in comment mode: a person points here and says something, nothing here moves time (editing is the agent's).
//   ruler            press and drag to scrub
//   lanes, tracks    press and drag to brush a stretch, across as many tracks as the drag covers; the preview follows
//                    the pointer, so the ends land on the frames where the problem starts and stops
//   an element       tap: pick it and seek there; drag inside it: part of its time, kept on its own clock and the film's
// Times snap to frames.
import { inContent } from '../ui/zoom';
import { computed, Scroll, Text, View } from 'nsh';
import { Panel, PanelHeader } from '../ui/panel';
import { Button as Press, Input } from 'nsh/base';
import { ScrollBar } from '../ui/scrub';
import { IconButton } from '../ui/button';
import { Icon, type IconName, type Tone } from '../ui/icon';
import { LOOK } from '../ui/labels';
import { iconOfTrack, trackLabel } from './labels';
import { op, type Note, type Timeline } from '../api';
import { Picker } from '../ui/select';
import { composition, listedAsNote, playhead, refresh, selection, timeline, duration, type ElementPick, tellError } from '../store';
import { layerFocus, layerSpan } from './layer-focus';
import { comparing } from './compare';
import { whole } from './review';
import { OpenTabs, tabsInTimeline } from './tabs';
import { spot } from '../ui/spot';
import { Segmented } from '../ui/tabs';
import {
  hiddenTracks,
  noteFocused,
  pickComposition,
  pickLayer,
  pickTrack,
  secondPress,
  seek,
  soloTracks,
  span,
  toggleHidden,
  adds,
  clickLayer,
  pickMode,
  setPickMode,
  picksOf,
  pickMany,
  toggleSolo,
} from './feedback';
import { t as tr } from 'nsh/i18n';
import { bind, here, scoped } from '../scope';
import { ACTIONS_MIN, ACTIONS_WIDE, Chooser, ClipActions, ClipFeedback, Feedback, exampleSpan, hoverPart, type FeedItem } from './timeline-feedback';
import { Lane, Ruler, Span, brushEnd, brushMove, brushStart, brushing, drawn, onTracksScroll } from './timeline-brush';
export { edgeStep } from './timeline-brush';
import { homeOf, partial, picked, shownRows, toggleGroup, type Block, type Row } from './timeline-rows';
export { rowsOf, toggleGroup } from './timeline-rows';
import { HEADER, HEAD_W, ROW, frameAll, left, pinch, pps, same, sideways, view, wheel, width, zoom } from './timeline-view';
export { frameAll, frameStretch, panTo, timeLeft, zoom, zoomTo } from './timeline-view';
import { NoteDetail, showResolved, waiting } from './timeline-note';

export { NoteDetail, waiting };

// a track takes its kind's colour label (or, nesting a composition, that composition's): its bars filled with the
// label's container, its icons in the label's ink (ui/labels.ts)
type TimelineTrack = Timeline['tracks'][number];
const lookOf = (t: TimelineTrack) => {
  const l = trackLabel(t);
  return l ? LOOK[l] : undefined;
};

// ---- the bar above the lanes: its title, a word about the current frame, and zoom
/** The note open on the timeline (kept with the feedback state, so what links to a note can open it). */
export const focused = noteFocused;

function Bar() {
  return (
    <View>
      <PanelHeader icon="panel-bottom" title={tr('panel.timeline')} handle="timeline">
        {/* the open tabs sit here while the timeline is shown (features/tabs.tsx) */}
        <If when={tabsInTimeline()} else={<View class="flex-1" />}>
          <OpenTabs add={false} />
        </If>
        {/* how a click picks, here and on the preview: anew (the default) or added to what is picked (feedback.ts) */}
        <View>
          <Segmented
            value={pickMode()}
            items={[
              { value: 'replace', label: tr('timeline.pick_replace'), icon: 'mouse-pointer-click' },
              { value: 'add', label: tr('timeline.pick_add'), icon: 'check-check' },
            ]}
            onChange={setPickMode}
            testID="pick-mode"
          />
        </View>
      </PanelHeader>
    </View>
  );
}

/** A group's row: one block from its start to its end, its name after the button that opens it. A tap on the block adds
 * all its elements to what is picked (or, all picked, takes them out); a brush across it takes those it touches. */
function GroupLane(props: { row: Extract<Row, { kind: 'group' }>; pps: number; index: number; said: (p: Block) => FeedItem[] }) {
  const g = props.row;
  const picks = () => g.parts.map((p) => ({ scene: p.scene, layer: p.layer }));
  const n = () => g.parts.filter((p) => picked(p)).length;
  const tap = () => {
    const before = picksOf(selection());
    const has = (k: ElementPick) => before.some((x) => x.scene === k.scene && x.layer === k.layer);
    const all = picks().every(has);
    // picking anew (the pick mode): the group alone, and again, when it alone is picked, nothing
    if (!adds()) return void (pickMany(all && before.length === picks().length ? [] : picks()), seek(g.start));
    pickMany(all ? before.filter((k) => !picks().some((x) => x.scene === k.scene && x.layer === k.layer)) : [...before, ...picks().filter((k) => !has(k))]);
    seek(g.start);
  };
  let at = { x: 0, moved: false };
  const items = () => g.parts.flatMap(props.said);
  // a narrow block keeps its button, then its count, and drops the name first
  const w = () => (g.end - g.start) * props.pps;
  return (
    <Lane row={ROW.track} testID={`group-${g.id}`} track={props.index}>
      <View
        onStartShouldSetResponder={() => true}
        onResponderGrant={(raw) => {
          const e = inContent(raw);
          at = { x: e.pageX, moved: false };
          brushStart(e, g.start + e.locationX / props.pps, props.index);
        }}
        onResponderMove={(raw) => {
          const e = inContent(raw);
          if (Math.abs(e.pageX - at.x) >= 3) at.moved = true;
          brushMove(e);
        }}
        onResponderRelease={() => {
          if (at.moved) return brushEnd();
          drawn().brush = null;
          brushing.set(false);
          tap();
        }}
        onResponderTerminate={brushEnd}
        class={`absolute top-(--space-2) bottom-(--space-2) flex-row items-center gap-(--space-2) overflow-hidden rounded-(--radius-sm) pl-(--space-1) pr-(--space-3) ${
          n() === 0 ? LOOK[g.label].fill : n() === g.parts.length ? 'bg-primary' : 'bg-primary/30'
        }`}
        style={{ left: g.start * props.pps + 1, width: Math.max(6, (g.end - g.start) * props.pps - 2) }}
        accessibilityLabel={tr('timeline.group', { name: g.id, n: g.parts.length })}
        testID={`group-block-${g.id}`}
      >
        <If when={n() === g.parts.length && n() > 0}>
          <View class="absolute right-0 top-0 h-px w-px" style={{ pointerEvents: 'none' }} testID="picked" />
        </If>
        {/* the button claims the press before the block does: it opens or closes the group, and picks nothing */}
        <View onStartShouldSetResponder={() => true}>
          <Press
            onPress={() => toggleGroup(g.id)}
            class="h-6 w-6 items-center justify-center rounded-(--radius-xs) hover:bg-on-secondary-container/10"
            accessibilityLabel={g.open ? tr('timeline.close_group', { name: g.id }) : tr('timeline.open_group', { name: g.id })}
            testID={`group-toggle-${g.id}`}
          >
            <Icon
              name={g.open ? 'chevron-down' : 'chevron-right'}
              size={16}
              tone={n() === g.parts.length && n() > 0 ? 'primary-foreground' : LOOK[g.label].onTone}
            />
          </Press>
        </View>
        <If when={w() >= 72}>
          <Icon name={g.icon} size={16} tone={n() === g.parts.length && n() > 0 ? 'primary-foreground' : LOOK[g.label].onTone} />
        </If>
        <If when={w() >= 96}>
          <Text
            class={`flex-1 truncate tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) font-medium ${n() === g.parts.length && n() > 0 ? 'text-primary-foreground' : LOOK[g.label].on}`}
          >
            {g.id}
          </Text>
        </If>
        <If when={!g.open && items().length > 0 && w() >= 96}>
          <ClipFeedback items={items()} p={{ ...g.parts[0]!, start: g.start, end: g.end }} pps={props.pps} />
        </If>
        <If when={w() >= 56}>
          <Text
            class={`tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) ${n() === g.parts.length && n() > 0 ? 'text-primary-foreground' : LOOK[g.label].on}`}
            testID={`group-count-${g.id}`}
          >
            {n() ? `${n()}/${g.parts.length}` : `${g.parts.length}`}
          </Text>
        </If>
      </View>
    </Lane>
  );
}

/** A group's name in the header column, after the button that opens it: as tall as its row. */
function GroupHeader(props: { row: Extract<Row, { kind: 'group' }> }) {
  return (
    <Press
      onPress={() => toggleGroup(props.row.id)}
      class={`${ROW.track} mb-(--space-1) flex-row items-center gap-(--space-2) pl-(--space-2) pr-(--space-4) hover:bg-accent`}
      accessibilityLabel={props.row.open ? tr('timeline.close_group', { name: props.row.id }) : tr('timeline.open_group', { name: props.row.id })}
      testID={`group-header-${props.row.id}`}
    >
      <Icon name={props.row.open ? 'chevron-down' : 'chevron-right'} size={16} tone="muted-foreground" />
      <Icon name={props.row.icon} size={16} tone={LOOK[props.row.label].ink} />
      <Text class="flex-1 truncate text-(length:--type-body-small) leading-(--type-body-small-line) font-medium text-foreground">{props.row.id}</Text>
      <Text class="tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">{`${props.row.parts.length}`}</Text>
    </Press>
  );
}

// an element's name is typed in place on its block, as a layer is renamed in After Effects
const renamingPart = scoped<{ scene: string; layer: string } | null>(null);
const partName = scoped('');
const renaming = (p: Block) => renamingPart()?.scene === p.scene && renamingPart()?.layer === p.layer;
/** A tap on a block's name picks the element, as one on the block does; a second one types a new name. */
function nameTap(p: Block) {
  if (!secondPress(`name:${p.scene}/${p.layer}`)) return clickLayer(p.scene, p.layer);
  partName.set(p.name ?? p.layer);
  renamingPart.set({ scene: p.scene, layer: p.layer });
}
/** The name typed (Enter, or the field let go): the element takes it; empty takes its name away, so the id shows. */
async function renamePart() {
  const p = renamingPart();
  const c = composition();
  if (!p || !c) return;
  renamingPart.set(null);
  const was = timeline()
    ?.tracks.flatMap((t) => t.parts)
    .find((x) => x.scene === p.scene && x.layer === p.layer);
  const name = partName().trim();
  if (name === (was?.name ?? p.layer)) return;
  const w = here();
  try {
    await op('edit_elements', { composition: c, elements: [{ element: p.layer, name: name && name !== p.layer ? name : null }] });
  } catch (e) {
    w.run(() => tellError(tr('timeline.rename_error', { why: (e as Error).message }), e));
  }
  await w.run(refresh);
}

function Track(props: { tl: Timeline; t: Timeline['tracks'][number]; pps: number; index: number; said: (p: Block) => FeedItem[] }) {
  const t = props.t;
  // a track the preview does not show now (hidden, or others soloed) is drawn faint
  const unseen = () => hiddenTracks().includes(t.track) || (soloTracks().length > 0 && !soloTracks().includes(t.track));
  // a block drawn over another (the same element in the same stretch, say) carries what was said about the one under it
  const covers = (a: Block, b: Block) => a.start <= b.start + 1e-6 && a.end >= b.end - 1e-6;
  const shown = (p: Block) => {
    const i = t.parts.indexOf(p);
    return t.parts.some((q, j) => j > i && covers(q, p)) ? [] : t.parts.filter((q, j) => j <= i && (q === p || covers(p, q))).flatMap(props.said);
  };
  return (
    <Lane row={ROW.track} testID={`track-${t.track}`} track={props.index}>
      {t.parts.map((p) => {
        return (
          <View
            onStartShouldSetResponder={() => true}
            onResponderGrant={(e) => brushStart(inContent(e), p.start + e.locationX / props.pps, props.index, { ...p, track: t.track })}
            onResponderMove={(e) => brushMove(inContent(e))}
            onResponderRelease={brushEnd}
            onResponderTerminate={brushEnd}
            class={`absolute top-(--space-2) bottom-(--space-2) justify-center gap-(--space-1) overflow-hidden group rounded-(--radius-sm) px-(--space-3) hover:opacity-90 ${picked(p) ? 'bg-primary' : (lookOf(t)?.fill ?? 'bg-surface-container-highest')} ${unseen() ? 'opacity-40' : ''}`}
            style={{ left: p.start * props.pps + 1, width: Math.max(6, (p.end - p.start) * props.pps - 2) }}
            accessibilityLabel={tr('timeline.clip', { name: p.name ?? p.layer })}
            testID={`part-${p.scene}-${p.layer}`}
            onMouseEnter={() => hoverPart.set(p)}
            onMouseLeave={() => hoverPart() === p && hoverPart.set(null)}
          >
            {/* picked: said for the checks (test/region-span.test.tsx), as the stage says it is ready */}
            <If when={picked(p)}>
              <View class="absolute right-0 top-0 h-px w-px" style={{ pointerEvents: 'none' }} testID="picked" />
            </If>
            {/* the part of its time that is selected */}
            <If when={partial(p)}>
              <View
                class="absolute inset-y-0 rounded-(--radius-sm) bg-primary/40"
                style={{ left: (span().from - p.start) * props.pps, width: Math.max(2, (span().to - span().from) * props.pps) }}
              />
            </If>
            <View class="flex-row items-center gap-(--space-2)">
              <Icon name={iconOfTrack(t)} size={16} tone={picked(p) ? 'primary-foreground' : (lookOf(t)?.onTone ?? 'muted-foreground')} />
              {renaming(p) ? (
                // claims the press, so typing in it is not a tap on the block
                <View class="flex-1" onStartShouldSetResponder={() => true}>
                  <Input
                    value={partName()}
                    onChange={({ value }) => partName.set(value)}
                    onSubmit={() => void renamePart()}
                    onBlur={() => void renamePart()}
                    onKeyPress={({ key }) => key === 'Escape' && renamingPart.set(null)}
                    submitBehavior="submit"
                    autoFocus
                    selectTextOnFocus
                    accessibilityLabel={tr('timeline.element_name')}
                    testID="part-name-field"
                    class="h-6 rounded-(--radius-sm) bg-surface-container-highest px-(--space-2) text-(length:--type-body-small) leading-(--type-body-small-line) text-foreground"
                  />
                </View>
              ) : (
                <>
                  {/* the name: a double click renames it (a double click anywhere else on the block opens it) */}
                  <View
                    class="shrink"
                    onStartShouldSetResponder={() => true}
                    onResponderRelease={() => nameTap(p)}
                    accessibilityLabel={tr('timeline.rename_hint', { name: p.name ?? p.layer })}
                    testID={`part-name-${p.scene}-${p.layer}`}
                  >
                    <Text
                      class={`truncate text-(length:--type-body-small) leading-(--type-body-small-line) font-medium ${picked(p) ? 'text-primary-foreground' : (lookOf(t)?.on ?? 'text-foreground')}`}
                    >
                      {p.name ?? p.layer}
                    </Text>
                  </View>
                  <View class="flex-1" />
                </>
              )}
              <ClipFeedback items={shown(p)} p={p} pps={props.pps} />
            </View>
            {/* hovered, the block offers what one does with it: quote it in the chat, or write a note on it */}
            {/* only on a block wide enough that they leave its middle free: a click there adds the block to what is
                picked, and must not land on 打开 (a narrow block opens with a double click instead) */}
            <If when={hoverPart() === p && !!composition() && (p.end - p.start) * props.pps >= ACTIONS_MIN}>
              <ClipActions p={p} wide={(p.end - p.start) * props.pps >= ACTIONS_WIDE} />
            </If>
          </View>
        );
      })}
    </Lane>
  );
}

function HeaderCell(props: { title: string; icon?: IconName; row: string; onPress?: () => void; selected?: boolean; testID?: string }) {
  const body = (
    <View class={`${props.row} mb-(--space-1) flex-row items-center gap-(--space-2) px-(--space-4)`}>
      {props.icon ? <Icon name={props.icon} size={16} tone="muted-foreground" /> : null}
      <Text class="flex-1 truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{props.title}</Text>
    </View>
  );
  return props.onPress ? (
    <Press
      onPress={props.onPress}
      selected={props.selected}
      class="hover:bg-accent selected:bg-secondary-container"
      accessibilityLabel={props.title}
      testID={props.testID}
    >
      {body}
    </Press>
  ) : (
    body
  );
}

/** A track's name, and how the preview shows it: hidden, or alone (with the other soloed tracks). */
// a scene draws its layers in order, the last on top; a track moves among them in every scene it is in
const LAYER_MOVES = [
  {
    to: 'front',
    get title() {
      return tr('timeline.order.front');
    },
  },
  {
    to: 'forward',
    get title() {
      return tr('timeline.order.forward');
    },
  },
  {
    to: 'backward',
    get title() {
      return tr('timeline.order.backward');
    },
  },
  {
    to: 'back',
    get title() {
      return tr('timeline.order.back');
    },
  },
];
async function moveTrack(track: string, to: string) {
  const c = composition();
  if (!c) return;
  const w = here();
  // every element of the track, each among the elements of the composition it is in, in one change
  const elements = [
    ...new Set(
      timeline()
        ?.tracks.find((x) => x.track === track)
        ?.parts.map((p) => p.layer) ?? [],
    ),
  ];
  if (!elements.length) return;
  await op('move_element', { composition: c, elements, to });
  await w.run(refresh);
}

/** A track of one element is called by that element's name, when it has one (as a layer is in After Effects). */
const trackName = (t: Timeline['tracks'][number]) => (t.parts.length === 1 ? t.parts[0]!.name : undefined) ?? t.track;

function TrackHeader(props: { track: string; name: string; icon: IconName; tone?: Tone; inGroup?: boolean }) {
  const off = () => hiddenTracks().includes(props.track);
  const alone = () => soloTracks().includes(props.track);
  return (
    <View class={`${ROW.track} mb-(--space-1) flex-row items-center pr-(--space-1)`}>
      <Press
        onPress={() => pickTrack(props.track)}
        selected={same(selection(), { scope: 'track', track: props.track })}
        class={`h-full flex-1 flex-row items-center gap-(--space-2) ${props.inGroup ? 'pl-(--space-7)' : 'pl-(--space-4)'} hover:bg-accent selected:bg-secondary-container`}
        accessibilityLabel={props.name}
        testID={`track-header-${props.track}`}
      >
        <Icon name={props.icon} size={16} tone={props.tone ?? 'muted-foreground'} />
        <Text
          class={`flex-1 truncate text-(length:--type-body-small) leading-(--type-body-small-line) ${off() ? 'text-muted-foreground/50' : 'text-muted-foreground'}`}
        >
          {props.name}
        </Text>
      </Press>
      <IconButton
        icon={off() ? 'eye-off' : 'eye'}
        label={off() ? tr('timeline.show', { name: props.track }) : tr('timeline.hide', { name: props.track })}
        size="sm"
        variant={off() ? 'tonal' : 'standard'}
        onPress={() => toggleHidden(props.track)}
        testID={`hide-${props.track}`}
      />
      <IconButton
        icon="focus"
        label={alone() ? tr('timeline.unsolo', { name: props.track }) : tr('timeline.solo', { name: props.track })}
        size="sm"
        variant={alone() ? 'tonal' : 'standard'}
        onPress={() => toggleSolo(props.track)}
        testID={`solo-${props.track}`}
      />
      <Picker
        icon="layers"
        label={tr('timeline.order_of', { name: props.track })}
        value={null}
        items={LAYER_MOVES.map((m) => ({ value: m.to, title: m.title }))}
        onChange={(to) => void moveTrack(props.track, to)}
        testID={`order-${props.track}`}
      />
    </View>
  );
}

export function TimelinePanel() {
  const tl = timeline;
  const d = computed(() => duration() || 1);
  // the window's left edge stays inside the video (on a layer's tab, its element's stretch) as the zoom changes
  const maxLeft = computed(() => Math.max(view().from, view().to - (view().to - view().from) / zoom()));
  // all feedback in one lane: comments (notes) and good / bad marks (examples). Like a document's
  // comments, settled people's notes leave the lane unless asked for; waiting ones stay until reviewed
  const notes = computed(() => (tl()?.notes ?? []).filter((n) => !n.lost && listedAsNote(n)));
  const marks = computed(() => (tl()?.examples ?? []).filter((e) => showResolved() || e.status !== 'resolved'));
  const live = (n: Note) => n.status === 'open' || n.review === 'waiting';
  const settled = computed(
    () => notes().filter((n) => !live(n)).length + (tl()?.examples ?? []).filter((e) => e.status === 'resolved' && !notes().some((n) => n.id === e.id)).length,
  );
  const waitingCount = computed(() => notes().filter(waiting).length);
  const feed = computed<FeedItem[]>(() => {
    const t = tl();
    if (!t) return [];
    // on a layer's tab, only what was said about a moment inside its element's stretch
    const s = layerSpan();
    const inSpan = (from: number, to?: number) => !s || ((to ?? from) >= s.from - 1e-3 && from <= s.to + 1e-3);
    const out: FeedItem[] = notes()
      .filter((n) => (showResolved() || live(n)) && !homeOf(t, n.scene, n.layer, n.t) && inSpan(n.t, n.to))
      .map((n) => ({ key: `note-${n.id}`, t: n.t, to: n.to, note: n }));
    for (const e of marks()) {
      const x = exampleSpan(t, e);
      if (x && inSpan(x.t, x.to)) out.push({ key: `example-${e.id}`, t: x.t, to: x.to, example: e });
    }
    return out;
  });
  // what was said about one element, by its block
  const said = computed(() => {
    const t = tl();
    const by = new Map<Block, FeedItem[]>();
    if (!t) return by;
    const put = (p: Block, it: FeedItem) => by.set(p, [...(by.get(p) ?? []), it]);
    for (const n of notes()) {
      const h = (showResolved() || live(n)) && homeOf(t, n.scene, n.layer, n.t);
      if (h) put(h.part, { key: `note-${n.id}`, t: n.t, to: n.to, note: n });
    }
    for (const e of marks()) {
      const it = { key: `example-${e.id}`, t: e.from ?? e.t ?? 0, to: e.to, example: e };
      if (e.scope === 'layer') {
        const h = homeOf(t, e.scene, e.layer, e.t ?? e.from);
        if (h) put(h.part, { ...it, t: it.t || h.part.start });
      } else if (e.scope === 'track') for (const p of t.tracks.find((x) => x.track === e.track)?.parts ?? []) put(p, { ...it, t: p.start });
    }
    return by;
  });
  return (
    <Panel testID="timeline">
      <Bar />
      <If when={tl()}>
        <View class="relative flex-1" onPinch={pinch} ref={spot('timeline-lanes')}>
          {/* the ruler family stays put; the tracks scroll under it. A wheel over it zooms */}
          <View class="flex-row" onWheel={bind(wheel)}>
            <View class={`${HEADER} mr-(--space-1) bg-surface-container`}>
              <If
                when={layerFocus()}
                else={
                  <Press
                    onPress={() => {
                      pickComposition();
                      frameAll();
                    }}
                    selected={same(selection(), { scope: 'composition' })}
                    class={`${ROW.ruler} mb-(--space-1) flex-row items-center gap-(--space-2) px-(--space-4) hover:bg-surface-container-highest selected:bg-secondary-container`}
                    accessibilityLabel={tr('timeline.select_all')}
                    testID="select-composition"
                  >
                    <Icon name="film" size={16} tone="muted-foreground" />
                    <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{`${tr('pick.composition_word')} · ${d().toFixed(1)} s`}</Text>
                  </Press>
                }
              >
                {/* a layer's tab: the element and its own stretch; a press picks all of it again */}
                <Press
                  onPress={() => {
                    pickLayer(layerFocus()!.scene, layerFocus()!.layer);
                    frameAll();
                  }}
                  class={`${ROW.ruler} mb-(--space-1) flex-row items-center gap-(--space-2) px-(--space-4) hover:bg-surface-container-highest`}
                  accessibilityLabel={tr('timeline.select_element', { name: layerFocus()!.layer })}
                  testID="select-element"
                >
                  <Icon name="component" size={16} tone="muted-foreground" />
                  <Text class="truncate tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                    {layerSpan() ? `${layerSpan()!.from.toFixed(1)}–${layerSpan()!.to.toFixed(1)} s` : layerFocus()!.layer}
                  </Text>
                </Press>
              </If>
              <HeaderCell
                title={`${tr('timeline.feedback_lane')} ${waitingCount() || ''}${settled() ? ` · ${showResolved() ? tr('timeline.hide_resolved', { n: settled() }) : tr('timeline.show_resolved', { n: settled() })}` : ''}`}
                icon="message-square"
                row={ROW.lane}
                onPress={settled() ? () => showResolved.set(!showResolved()) : undefined}
                selected={showResolved()}
                testID="show-resolved"
              />
              <If when={comparing() && whole()}>
                <HeaderCell title={tr('compare.span_before')} icon="rotate-ccw-clock" row={ROW.lane} testID="compare-span-before-header" />
                <HeaderCell title={tr('compare.span_after')} icon="git-compare" row={ROW.lane} testID="compare-span-after-header" />
              </If>
            </View>
            <View class="flex-1" onLayout={bind((e) => width.set(e.bounds.size.width))}>
              <Ruler pps={pps()} d={d()} tl={tl()!} />
              <Feedback items={feed()} pps={pps()} />
              <If when={comparing() && whole()}>
                <Span side="before" pps={pps()} d={d()} />
                <Span side="after" pps={pps()} d={d()} />
              </If>
            </View>
          </View>
          <Scroll
            class="flex-1"
            onWheel={bind(sideways)}
            ref={bind((r) => (drawn().tracksRef = r))}
            scrollEventThrottle={16}
            onScroll={bind((e) => onTracksScroll(e.offset.y))}
            onLayout={bind((e) => (drawn().tracksView.h = e.bounds.size.height))}
            testID="tracks"
          >
            <View class="flex-row" onLayout={bind((e) => (drawn().tracksView.content = e.bounds.size.height))}>
              <View class={`${HEADER} mr-(--space-1) bg-surface-container`}>
                {shownRows().map((r) =>
                  r.kind === 'group' ? (
                    <GroupHeader row={r} />
                  ) : (
                    <TrackHeader track={r.t.track} name={trackName(r.t)} icon={iconOfTrack(r.t)} tone={lookOf(r.t)?.ink} inGroup={!!r.group} />
                  ),
                )}
              </View>
              <View class="flex-1">
                {shownRows().map((r, i) =>
                  r.kind === 'group' ? (
                    <GroupLane row={r} pps={pps()} index={i} said={(p) => said().get(p) ?? []} />
                  ) : (
                    <Track tl={tl()!} t={r.t} pps={pps()} index={i} said={(p) => said().get(p) ?? []} />
                  ),
                )}
              </View>
            </View>
          </Scroll>
          <If when={zoom() > 1}>
            <View class="h-6 flex-row items-center pr-(--space-4)" style={{ paddingLeft: HEAD_W }}>
              <ScrollBar
                value={Math.min(left(), maxLeft()) - view().from}
                max={Math.max(maxLeft() - view().from, 0.01)}
                onChange={(v) => left.set(view().from + v)}
                label={tr('timeline.position')}
                testID="timeline-scroll"
              />
            </View>
          </If>
          {/* the playhead: one line over every lane and the gaps between them, like a clock hand */}
          <If when={playhead() >= left() && (playhead() - left()) * pps() <= width()}>
            <View
              class="absolute top-0 bottom-0 w-px bg-destructive"
              style={{ left: HEAD_W + 2 + (playhead() - left()) * pps(), pointerEvents: 'none' }}
              testID="playhead-line"
            />
          </If>
          <Chooser />
        </View>
      </If>
    </Panel>
  );
}
