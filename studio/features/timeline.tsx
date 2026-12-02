// The timeline under the preview, laid out as WeftCut lays its own: a sticky header column, a ruler, reserved lanes for
// scenes, comments and judgements, then one row per track with a block per layer, and the playhead across all of them.
// It is in comment mode: a person points here and says something, nothing here moves time (editing is the agent's).
//   ruler            press and drag to scrub
//   lanes, tracks    press and drag to brush a stretch, across as many tracks as the drag covers; the preview follows
//                    the pointer, so the ends land on the frames where the problem starts and stops
//   an element       tap: pick it and seek there; drag inside it: part of its time, kept on its own clock and the film's
// Times snap to frames.
import { computed, Scroll, Storage, Text, untracked, View, type JSX, type PinchEvent, type ScrollRef, type WheelEvent } from 'nsh';
import { Panel, PanelHeader } from '../ui/panel';
import { Button as Press, Slider } from 'nsh/base';
import { Button, Hint, IconButton } from '../ui/button';
import { Icon, type IconName, type Tone } from '../ui/icon';
import { TextField } from '../ui/field';
import { op, type Example, type Note, type Timeline } from '../api';
import { Picker } from '../ui/select';
import {
  answerFinding,
  composition,
  listedAsNote,
  phrases,
  playhead,
  quote,
  refresh,
  replyNote,
  settleNote,
  reviewNote,
  selection,
  send,
  timeline,
  duration,
  versions,
  type ElementPick,
  type Selection,
} from '../store';
import { openSide } from '../panels';
import { showVersion } from './history';
import { beforeShift, comparing, spans } from './compare';
import { whole } from './review';
import { OpenTabs, tabsInTimeline } from './tabs';
import { Chip } from '../ui/chip';
import { spot, type Point } from '../ui/spot';
import {
  hiddenTracks,
  noteFocused,
  openLayer,
  pickComposition,
  pickFrame,
  pickLayer,
  pickTrack,
  quoteSelection,
  secondPress,
  seek,
  setEnd,
  soloTracks,
  span,
  toggleHidden,
  toggleLayer,
  picksOf,
  pickMany,
  toggleSolo,
  writing,
} from './feedback';
import { t as tr } from 'nsh/i18n';
import { bind, here, perScope, scoped, scopedComputed, scopeEffect } from '../scope';

// row heights, shared by the header column and the lanes so they stay in line
const ROW = { ruler: 'h-12', lane: 'h-7', track: 'h-10' } as const;
/** The ruler (chapters over the ticks) and the gap under it, in pixels. */
const RULER = 48 + 4;
// the playhead's head is h-2.5 w-2.5 (10 px), centred on the time it marks
const HEAD = 10;
// the track headers' column: name, eye, solo and 层级; HEAD_W is its width in points, for what is placed by hand
const HEADER = 'w-48';
const HEAD_W = 192;

const same = (a: Partial<Selection> | null, b: Partial<Selection>) =>
  !!a && a.scope === b.scope && a.scene === b.scene && a.track === b.track && a.layer === b.layer;

// ---- the ruler: major ticks about 100 px apart on a 1/2/5 ladder, five minor ticks to each
const STEPS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 30, 60];
function ticks(duration: number, pps: number) {
  const major = STEPS.find((s) => s * pps >= 100) ?? 60;
  const minor = major / 5;
  const out: { x: number; t: number; major: boolean }[] = [];
  for (let i = 0; i * minor <= duration + 1e-6; i++) out.push({ x: i * minor * pps, t: i * minor, major: i % 5 === 0 });
  return { major, out };
}
const label = (t: number, major: number) => {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${(major < 1 ? s.toFixed(1) : Math.round(s).toString()).padStart(major < 1 ? 4 : 2, '0')}`;
};

const TYPE_ICON: Record<string, IconName> = { text: 'type', image: 'image', rect: 'rectangle-horizontal', component: 'component', video: 'video' };
const TYPE_TINT: Record<string, string> = {
  text: 'bg-primary-container',
  component: 'bg-tertiary-container',
  image: 'bg-secondary-container',
  rect: 'bg-surface-container-highest',
  video: 'bg-secondary-container',
};
const TYPE_INK: Record<string, string> = {
  text: 'text-on-primary-container',
  component: 'text-on-tertiary-container',
  image: 'text-on-secondary-container',
  rect: 'text-foreground',
  video: 'text-on-secondary-container',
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
          <OpenTabs />
        </If>
        {/* the header speaks about the frame at the playhead; a selection carries its own card with these */}
        <If when={composition() && !selection() && !writing()}>
          <Button label={tr('common.quote')} icon="quote" variant="text" size="sm" onPress={() => quoteSelection(null)} testID="quote-selection" />
          <Button
            label={tr('common.comment')}
            icon="message-square-plus"
            variant="text"
            size="sm"
            onPress={() => {
              pickFrame();
              writing.set('note');
            }}
            testID="comment"
          />
        </If>
        <View class="w-2" />
        <IconButton icon="zoom-out" label={tr('timeline.zoom_out')} size="sm" onPress={() => zoomTo(zoom() / 1.5)} disabled={zoom() <= 1} testID="zoom-out" />
        <IconButton icon="zoom-in" label={tr('timeline.zoom_in')} size="sm" onPress={() => zoomTo(zoom() * 1.5)} testID="zoom-in" />
      </PanelHeader>
    </View>
  );
}

const LANE = 28 + 4; // h-7 and the gap under it
const showResolved = scoped(false);
/**
 * A picked note opened in its row of the feedback panel (the row already says who, when and what): its thread, the
 * person's verdict on a fix, a follow-up, and for a model's finding, whether the person agrees.
 */
export function NoteDetail() {
  const tl = timeline;
  const note = computed(() => tl()?.notes.find((n) => n.id === focused()) ?? null);
  const small = 'text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground';
  const judge = () => note()!.author === 'judge';
  return (
    <If when={note()}>
      <View class="gap-(--space-2)" testID="note-focus">
        <If when={note()!.changed}>
          <Text class={small} testID="note-changed">
            {tr('timeline.note_changed', { n: note()!.changed })}
          </Text>
        </If>
        <If when={note()!.resolution && !note()!.answer && !note()!.thread?.length}>
          <Text class={small}>{tr('timeline.resolution', { text: note()!.resolution })}</Text>
        </If>
        {/* the thread: each fix with the change it made, each follow-up */}
        <If when={note()!.thread?.length}>
          <Scroll
            class="rounded-(--radius) bg-surface-container"
            style={{ maxHeight: 64 }}
            contentClass="gap-(--space-2) px-(--space-3) py-(--space-2)"
            testID="note-thread"
          >
            {(note()!.thread ?? []).map((r) => (
              <View class="gap-(--space-1)">
                <View class="flex-row items-center gap-(--space-2)">
                  <Icon name={r.author === 'agent' ? 'bot' : 'user'} size={16} tone="muted-foreground" />
                  <Text class={`flex-1 ${small}`}>{r.author === 'agent' ? 'Agent' : tr('history.me')}</Text>
                </View>
                <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-foreground">{r.text}</Text>
                {r.commit ? (
                  <Chip
                    label={tr('timeline.see_change', { what: versions().find((c) => c.id === r.commit)?.message ?? tr('timeline.this_change') })}
                    icon="git-compare"
                    onPress={() => showVersion(r.commit!)}
                    testID={`note-change-${r.commit}`}
                  />
                ) : null}
              </View>
            ))}
          </Scroll>
        </If>
        {/* the person's verdict on a fix: kept when accepted, open again with what is still wrong when not */}
        <If when={!judge() && note()!.review === 'waiting' && !following()}>
          <View class="flex-row items-center gap-(--space-2)">
            <Text class={`flex-1 ${small}`}>{tr('timeline.agent_says_fixed')}</Text>
            <Button
              label={tr('timeline.fixed')}
              icon="check"
              variant="tonal"
              size="sm"
              onPress={() => reviewNote(note()!.id, 'accepted')}
              testID="review-accept"
            />
            <Button label={tr('timeline.not_yet')} icon="x" variant="tonal" size="sm" onPress={() => following.set(true)} testID="review-reject" />
          </View>
        </If>
        <If when={note()!.review === 'accepted'}>
          <Text class={`tabular-nums ${small}`} testID="review-accepted">
            {note()!.keep?.length ? tr('timeline.accepted_kept', { n: note()!.keep!.length }) : tr('timeline.accepted')}
          </Text>
        </If>
        <If when={!judge() && (following() || note()!.status === 'open')}>
          <View class="flex-row items-center gap-(--space-2)">
            <View class="flex-1">
              <TextField
                value={followUp()}
                onChange={followUp.set}
                onSubmit={() => void follow(note())}
                label={following() ? tr('timeline.still_wrong') : tr('timeline.follow_up')}
                placeholder={following() ? tr('timeline.still_wrong_placeholder') : tr('timeline.follow_up_placeholder')}
                testID="note-follow"
              />
            </View>
            <IconButton icon="send" label={tr('common.send')} size="sm" onPress={() => void follow(note())} testID="note-follow-send" />
          </View>
          {/* not sure how to say it: words said before, or ask the agent for a few ways to try */}
          <If when={following()}>
            <View class="flex-row flex-wrap items-center gap-(--space-2)">
              {badWords().map((w) => (
                <Chip label={w} onPress={() => followUp.set(followUp() ? tr('common.and_more', { a: followUp(), b: w }) : w)} testID={`follow-word-${w}`} />
              ))}
              <Button
                label={tr('timeline.ask_options')}
                icon="sparkles"
                variant="text"
                size="sm"
                onPress={() => void askOptions(note())}
                testID="ask-options"
              />
            </View>
          </If>
        </If>
        <If when={note()!.answer}>
          <Text class={small} testID="finding-answer">
            {`${
              note()!.answer === 'agreed' ? (note()!.verdict === 'good' ? tr('timeline.agreed_good') : tr('timeline.agreed_bad')) : tr('timeline.disagreed')
            }${note()!.why ? ` · ${note()!.why}` : ''}`}
          </Text>
        </If>
        {/* a model's finding is its view of the moment, good or bad: the person agrees or not, and either is taste */}
        <If when={judge() && !note()!.answer}>
          <If when={answering()}>
            <View class="flex-row items-center gap-(--space-2)">
              <View class="flex-1">
                <TextField
                  value={why()}
                  onChange={why.set}
                  onSubmit={() => answer(note())}
                  autoFocus
                  label={answering() === 'agree' ? tr('timeline.agree_because') : tr('timeline.disagree_because')}
                  placeholder={tr('timeline.optional')}
                  testID="finding-why"
                />
              </View>
              <Button label={tr('common.ok')} icon="check" size="sm" onPress={() => answer(note())} testID="finding-submit" />
              <IconButton icon="x" label={tr('common.cancel')} size="sm" onPress={() => answering.set(null)} />
            </View>
          </If>
          <If when={!answering()}>
            <View class="flex-row items-center gap-(--space-2)">
              <Text class={`flex-1 ${small}`}>{note()!.verdict === 'good' ? tr('timeline.ai_thinks_good') : tr('timeline.ai_thinks_bad')}</Text>
              <Button label={tr('timeline.agree')} icon="check" variant="tonal" size="sm" onPress={() => answering.set('agree')} testID="finding-agree" />
              <Button label={tr('timeline.disagree')} icon="x" variant="tonal" size="sm" onPress={() => answering.set('disagree')} testID="finding-disagree" />
            </View>
          </If>
        </If>
        {/* a person's own feedback: they say when it is handled, and can take that back */}
        <If when={!judge() && note()!.status === 'open'}>
          <View class="flex-row justify-end">
            <Button
              label={tr('comments.resolve')}
              icon="check-check"
              variant="text"
              size="sm"
              onPress={() => void settleNote(note()!.id, 'resolved')}
              testID="resolve-note"
            />
          </View>
        </If>
        <If when={!judge() && note()!.status === 'resolved' && !(note()!.mark && note()!.verdict === 'good')}>
          <View class="flex-row justify-end">
            <Button
              label={tr('comments.reopen')}
              icon="rotate-ccw-clock"
              variant="text"
              size="sm"
              onPress={() => void settleNote(note()!.id, 'open')}
              testID="reopen-note"
            />
          </View>
        </If>
      </View>
    </If>
  );
}

// ---- following up on a note: not fixed yet (with why), or one more thing
const following = scoped(false);
const followUp = scoped('');
scopeEffect(() => {
  focused();
  following.set(false);
  followUp.set('');
});
/** Things said before about what was wrong, to pick instead of typing. */
const badWords = scopedComputed(() =>
  phrases()
    .filter((p) => p.verdict === 'bad')
    .sort((a, b) => b.uses - a.uses)
    .slice(0, 5)
    .map((p) => p.text),
);
/** Not fixed, and the person cannot say how: the agent tries a few different ways for them to compare. */
async function askOptions(n: Note | null) {
  if (!n) return;
  const said = followUp().trim();
  const w = here();
  await reviewNote(n.id, 'not_fixed', said || tr('timeline.not_fixed_unsure'));
  await w.run(() => {
    following.set(false);
    followUp.set('');
    quote({ kind: 'note', composition: composition(), id: n.id });
    openSide('chat');
    return send(said ? tr('timeline.options_prompt_said', { said }) : tr('timeline.options_prompt'));
  });
}
async function follow(n: Note | null) {
  if (!n || !followUp().trim()) return;
  const w = here();
  if (following() || n.review === 'waiting') await reviewNote(n.id, 'not_fixed', followUp());
  else await replyNote(n.id, followUp());
  w.run(() => {
    following.set(false);
    followUp.set('');
  });
}

// ---- answering a model's finding
const answering = scoped<'agree' | 'disagree' | null>(null);
const why = scoped('');
// an answer half given belongs to the finding it was started on
scopeEffect(() => {
  focused();
  answering.set(null);
  why.set('');
});
async function answer(n: Note | null) {
  const a = answering();
  if (!n || !a) return;
  const w = here();
  await answerFinding(n.id, a, why());
  w.run(() => {
    answering.set(null);
    why.set('');
  });
}

// ---- the lanes: every lane draws the same window of time (zoom and the time at its left edge), so they stay in line
export const zoom = scoped(1);
const width = scoped(0);
const left = scoped(0);
const pps = scopedComputed(() => (Math.max(width() - 16, 100) / (duration() || 1)) * zoom());
const extent = scopedComputed(() => (duration() || 1) * pps() + 16);
/** Zooms, keeping the playhead where it is on screen when it can. */
export function zoomTo(z: number) {
  const d = duration() || 1;
  const next = Math.max(1, Math.min(24, z));
  zoom.set(next);
  left.set(Math.max(0, Math.min(d - d / next, playhead() - d / next / 2)));
}
/** A wheel over the ruler and the lanes: up and down zoom about the playhead (a touchpad's two fingers too), sideways
 * (or with Shift) moves along the film. */
function wheel(e: WheelEvent) {
  const d = duration() || 1;
  const k = e.deltaMode === 'lines' ? 16 : 1;
  const dx = e.modifiers.shift ? e.delta.y : e.delta.x;
  if (Math.abs(dx) > Math.abs(e.delta.y) || e.modifiers.shift) {
    left.set(Math.max(0, Math.min(d - d / zoom(), left() + (dx * k) / pps())));
    return;
  }
  zoomTo(zoom() * Math.exp((-e.delta.y * k) / 200));
}
/** Over the tracks the wheel scrolls them up and down (natively); a sideways swipe or Shift pans the time, as over the ruler. */
function sideways(e: WheelEvent) {
  const dx = e.modifiers.shift ? e.delta.y : e.delta.x;
  if (Math.abs(dx) > Math.abs(e.delta.y) || e.modifiers.shift) wheel(e);
}
/** A touchpad pinch anywhere on the timeline zooms about the playhead. */
const pinch = (e: PinchEvent) => zoomTo(zoom() * (1 + e.delta));
/** Level of detail: the timeline frames one stretch (a component's, a scene's), or the whole video again. */
export function frameStretch(from: number, to: number) {
  const d = duration() || 1;
  if (to <= from) return;
  const w = Math.min(d, (to - from) * 1.2);
  zoom.set(Math.max(1, d / w));
  left.set(Math.max(0, Math.min(d - w, from - (w - (to - from)) / 2)));
}
export function frameAll() {
  zoom.set(1);
  left.set(0);
}
/** The time at the lanes' left edge, and moving it there (as a sideways swipe does), kept inside the video. */
export const timeLeft = () => left();
export function panTo(t: number) {
  const d = duration() || 1;
  left.set(Math.max(0, Math.min(d - d / zoom(), t)));
}

// ---- comment mode: press and drag to brush a stretch (WeftCut's marquee, on time only); the preview follows the pointer
const GAP = 4; // mb-(--space-1) under every lane
const PART_TOP = 4; // top-(--space-2): an element's block sits this far into its track's row
type Part = Timeline['tracks'][number]['parts'][number] & { track: string };
type At = { pageX: number; pageY: number };
type Brush = {
  x0: number;
  y0: number;
  t0: number;
  track?: number;
  dy0: number;
  /** How far the tracks were scrolled when the press went down: rows that scroll under a still pointer count too. */
  sy0: number;
  at: At;
  part?: Part;
  moved: boolean;
  adding: boolean;
  /** What was picked when the press went down: a brush with Shift (or Command) adds what it touches to it. */
  before: ElementPick[];
};
/** A window's timeline as drawn and held: each track row (y and height), the brush in progress, the tracks' scroll view
 * and its sizes, the edge scroll's frame, and where a scrub went down. */
const drawn = perScope(() => ({
  rows: [] as { y: number; h: number }[],
  brush: null as Brush | null,
  tracksRef: undefined as ScrollRef | undefined,
  tracksView: { h: 0, content: 0 },
  edgeRaf: undefined as ReturnType<typeof setTimeout> | number | undefined,
  scrubFrom: { x: 0, page: 0 },
}));

// ---- the tracks scroll under a brush: by the wheel while the pointer holds, or by themselves when it nears an edge
/** How far the tracks are scrolled down (px). */
const scrollY = scoped(0);
const EDGE = 32; // px from the top or bottom of the tracks where a brush starts scrolling them
const EDGE_SPEED = 14; // px a frame at the very edge (and past it)
const nextFrame = (f: () => void) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(f) : setTimeout(f, 16));
const stopFrame = (h: ReturnType<typeof setTimeout> | number) =>
  typeof cancelAnimationFrame === 'function' && typeof h === 'number' ? cancelAnimationFrame(h) : clearTimeout(h as ReturnType<typeof setTimeout>);
function scrollTracks(y: number) {
  const v = Math.max(0, Math.min(Math.max(0, drawn().tracksView.content - drawn().tracksView.h), y));
  if (v === untracked(scrollY)) return false;
  drawn().tracksRef?.scrollTo({ y: v, animated: false });
  scrollY.set(v);
  return true;
}
/** The tracks scrolled (the wheel, or an edge): the rows under the held pointer changed, so the brush follows them. */
function onTracksScroll(y: number) {
  if (y === untracked(scrollY)) return;
  scrollY.set(y);
  const b = drawn().brush;
  if (b) brushMove(b.at);
}
/** Pixels a frame the tracks scroll for a pointer at y (in the tracks' viewport): nearer the edge, faster. */
export function edgeStep(y: number, h: number, edge = EDGE, max = EDGE_SPEED) {
  if (h <= edge * 2) return 0;
  if (y < edge) return -Math.ceil(max * Math.min(1, (edge - y) / edge));
  if (y > h - edge) return Math.ceil(max * Math.min(1, (y - (h - edge)) / edge));
  return 0;
}
function edgeScroll() {
  drawn().edgeRaf = undefined;
  const b = drawn().brush;
  if (!b?.moved || b.track === undefined || !drawn().rows[b.track]) return;
  const y = pointerRow(b, b.at) - untracked(scrollY);
  const step = edgeStep(y, drawn().tracksView.h);
  if (!step || !scrollTracks(untracked(scrollY) + step)) return;
  brushMove(b.at, true);
  const w = here();
  drawn().edgeRaf = nextFrame(() => w.run(edgeScroll));
}
/** Where the pointer is in the tracks' content (px from the first track's top): the press, its travel, and the scroll since. */
const pointerRow = (b: Brush, e: At) => drawn().rows[b.track!].y + b.dy0 + (e.pageY - b.y0) + (untracked(scrollY) - b.sy0);

const fps = () => timeline()?.fps ?? 30;
/** Frame-exact: a mark names the frame a person saw. */
const snap = (t: number) => {
  const d = duration();
  return +(Math.round(Math.max(0, Math.min(d, t)) * fps()) / fps()).toFixed(4);
};
const rowAt = (y: number) => {
  if (!drawn().rows.length) return undefined;
  const i = drawn().rows.findIndex((r) => y < r.y + r.h);
  return i < 0 ? drawn().rows.length - 1 : Math.max(0, i);
};
function brushStart(
  e: { pageX: number; pageY: number; locationY: number; modifiers?: { shift: boolean; platform: boolean } },
  t: number,
  track?: number,
  part?: Part,
) {
  // picking adds by default (no Shift): a brush or a tap adds to what is picked, so one selection can gather elements
  // from anywhere in the film while the timeline scrolls; a tap on nothing (or Escape) lets it all go
  const adding = true;
  // a press on an element's block is measured from its row's top, as one on the row itself
  const dy0 = e.locationY + (part ? PART_TOP : 0);
  drawn().brush = {
    x0: e.pageX,
    y0: e.pageY,
    t0: snap(t),
    track,
    dy0,
    sy0: untracked(scrollY),
    at: { pageX: e.pageX, pageY: e.pageY },
    part,
    moved: false,
    adding,
    before: adding ? picksOf(untracked(selection)) : [],
  };
}
function brushMove(e: At, fromEdge = false) {
  const b = drawn().brush;
  const tl = timeline();
  if (!b || !tl) return;
  b.at = { pageX: e.pageX, pageY: e.pageY };
  const dx = e.pageX - b.x0,
    dy = e.pageY - b.y0 + (untracked(scrollY) - b.sy0);
  if (!b.moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
  b.moved = true;
  const t = snap(b.t0 + dx / pps());
  const from = Math.min(b.t0, t),
    to = Math.max(b.t0, t);
  const r1 = b.track !== undefined && drawn().rows[b.track] ? (rowAt(pointerRow(b, e)) ?? b.track) : undefined;
  if (b.part && r1 === b.track) {
    // inside one element: part of its time
    const p = b.part;
    const f = Math.max(from, p.start),
      g = Math.min(to, p.end);
    selection.set({ scope: 'layer', scene: p.scene, layer: p.layer, track: p.track, from: f, to: Math.max(f, g), label: tr('pick.layer', { name: p.layer }) });
  } else if (to > from) {
    // a stretch of the film, and every element the brush touches: on the tracks it covers, on screen for any of it
    const lo = Math.min(b.track ?? -1, r1 ?? -1),
      hi = Math.max(b.track ?? -1, r1 ?? -1);
    const touched: ElementPick[] =
      lo < 0
        ? []
        : shownRows()
            .slice(lo, hi + 1)
            .flatMap(partsOf)
            .filter((p) => p.start < to && p.end > from)
            .map((p) => ({ scene: p.scene, layer: p.layer }));
    const picks = [...b.before];
    for (const k of touched) if (!picks.some((x) => x.scene === k.scene && x.layer === k.layer)) picks.push(k);
    const layers = [...new Set(picks.map((k) => k.layer))];
    selection.set({
      scope: 'range',
      from,
      to,
      ...(layers.length ? { layers, picks, scene: picks[0]!.scene } : {}),
      label: layers.length ? `${tr('pick.range')} · ${layers.join(' ')}` : tr('pick.range'),
    });
  }
  seek(t);
  // near the top or bottom of the tracks, keep scrolling them while the pointer stays there
  if (!fromEdge && drawn().edgeRaf === undefined && b.track !== undefined) edgeScroll();
}
function brushEnd() {
  const b = drawn().brush;
  drawn().brush = null;
  const raf = drawn().edgeRaf;
  if (raf !== undefined) stopFrame(raf);
  drawn().edgeRaf = undefined;
  if (!b || b.moved) return;
  // a tap: on an element, add it to what is picked or take it out (twice, open it in a tab); anywhere else, let the
  // selection go; either way, see that frame
  if (b.part && secondPress(`part:${b.part.scene}/${b.part.layer}`)) return openLayer(b.part.scene, b.part.layer);
  else if (b.part) toggleLayer(b.part.scene, b.part.layer);
  else selection.set(null);
  seek(b.t0);
}

/** A track row the brushed stretch takes layers from: its band is stronger than on the rows it only passes. */
const brushed = (track?: number) => {
  const s = selection();
  const r = track === undefined ? undefined : shownRows()[track];
  return !!r && (s?.scope === 'range' || (s?.scope === 'frame' && !!s.region)) && !!s.layers?.length && partsOf(r).some((p) => s.layers!.includes(p.layer));
};

function Lane(props: {
  row: string;
  children?: JSX.Element | JSX.Element[] | null;
  testID?: string;
  scrub?: (x: number) => void;
  label?: string;
  /** A track's row, counted from the first track: a brush started here takes the layers of the rows it covers. */
  track?: number;
  /** A height of its own (pixels), for a lane that grows (feedback that stacks into rows). */
  height?: number;
}) {
  // a scrub follows the pointer from where it went down: locationX stays in the view the finger went down on, so after
  // the first point it is the pointer's travel (pageX) that moves the playhead, not where it is now over whichever mark
  // or label lies under it
  const grant = (e: Point) => {
    if (!props.scrub) return brushStart(e, e.locationX / pps(), props.track);
    drawn().scrubFrom = { x: e.locationX, page: e.pageX };
    props.scrub(e.locationX);
  };
  const move = (e: Point) => (props.scrub ? props.scrub(drawn().scrubFrom.x + e.pageX - drawn().scrubFrom.page) : brushMove(e));
  return (
    <View
      style={props.height !== undefined ? { height: props.height } : undefined}
      class={`${props.row} relative mb-(--space-1) overflow-hidden bg-surface-container-lowest`}
      ref={spot(props.testID)}
      testID={props.testID}
      onLayout={props.track !== undefined ? bind((e) => (drawn().rows[props.track!] = { y: e.bounds.origin.y, h: e.bounds.size.height + GAP })) : undefined}
    >
      <View
        class="absolute inset-y-0"
        style={{ left: -left() * pps(), width: extent() }}
        // the guide drags here with these same handlers (its pointer brushes a stretch the way a hand does)
        ref={spot(props.testID && `${props.testID}-body`, undefined, { drag: { grant, move, release: () => !props.scrub && brushEnd() } })}
        onStartShouldSetResponder={() => true}
        onResponderGrant={grant}
        onResponderMove={move}
        onResponderRelease={props.scrub ? undefined : brushEnd}
        onResponderTerminate={props.scrub ? undefined : brushEnd}
        accessibilityLabel={props.label}
      >
        <If when={span().to > span().from}>
          <View
            class={`absolute top-0 bottom-0 ${brushed(props.track) ? 'bg-primary/25' : 'bg-primary/10'}`}
            style={{ left: span().from * pps(), width: (span().to - span().from) * pps(), pointerEvents: 'none' }}
          />
        </If>
        {props.children}
      </View>
    </View>
  );
}

/** A compare tab on a whole step: where its changes lie on one side, a bar on a lane of its own (before over after), so
 * a stretch that moved, grew or shrank (3 to 10 s before, 2 to 20 s after) reads at a glance. The before side's bar is
 * where it plays on the one playhead (shifted when the changes are lined up). Press and drag to scrub, as on the ruler. */
function Span(props: { side: 'before' | 'after'; pps: number; d: number }) {
  const at = (x: number) => seek(Math.max(0, Math.min(props.d - 1 / 30, x / props.pps)));
  const s = computed(() => spans()[props.side]);
  const shift = () => (props.side === 'before' ? beforeShift() : 0);
  const text = () => `${s()!.from.toFixed(1)}–${s()!.to.toFixed(1)} s`;
  return (
    <Lane row={ROW.lane} scrub={at} label={tr(props.side === 'before' ? 'compare.span_before' : 'compare.span_after')} testID={`compare-span-${props.side}`}>
      <If when={s()}>
        <View
          class={`absolute top-(--space-1) bottom-(--space-1) justify-center overflow-hidden rounded-(--radius-sm) px-(--space-2) ${props.side === 'before' ? 'bg-surface-container-highest' : 'bg-primary-container'}`}
          style={{ left: (s()!.from - shift()) * props.pps, width: Math.max(2, (s()!.to - s()!.from) * props.pps), pointerEvents: 'none' }}
          testID={`span-${props.side}`}
        >
          <Text
            class={`truncate tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) ${props.side === 'before' ? 'text-muted-foreground' : 'text-on-primary-container'}`}
          >
            {text()}
          </Text>
        </View>
      </If>
    </Lane>
  );
}

function Ruler(props: { pps: number; d: number; tl: Timeline }) {
  const r = computed(() => ticks(props.d, props.pps));
  const at = (x: number) => seek(Math.min(props.d - 1 / 30, x / props.pps));
  return (
    <Lane row={ROW.ruler} scrub={at} label={tr('timeline.ruler')} testID="ruler">
      {r().out.map((k) => (
        <>
          <View
            class={`absolute bottom-0 w-px ${k.major ? 'h-3 bg-muted-foreground/60' : 'h-1.5 bg-muted-foreground/25'}`}
            style={{ left: k.x, pointerEvents: 'none' }}
          />
          {k.major ? (
            <Text
              class="absolute bottom-(--space-1) text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground"
              style={{ left: k.x + 4, pointerEvents: 'none' }}
            >
              {label(k.t, r().major)}
            </Text>
          ) : null}
        </>
      ))}
      <View
        class="absolute top-0 h-2.5 w-2.5 rounded-b-(--radius-sm) bg-destructive"
        style={{ left: playhead() * props.pps - HEAD / 2, pointerEvents: 'none' }}
        testID="playhead"
      />
      <If when={selection()}>
        <Handle end="from" />
        <Handle end="to" />
      </If>
    </Lane>
  );
}

/** One end of the selection's stretch on the ruler: drag it and the preview follows, so the end lands on the frame
 * where the problem starts or stops. */
function Handle(props: { end: 'from' | 'to' }) {
  let x0 = 0;
  let t0 = 0;
  return (
    <View
      class={`absolute top-0 bottom-0 w-3 items-center ${props.end === 'from' ? '-ml-(--space-4)' : ''}`}
      style={{ left: span()[props.end] * pps() }}
      onStartShouldSetResponder={() => true}
      onResponderGrant={(e) => {
        x0 = e.pageX;
        t0 = span()[props.end];
      }}
      onResponderMove={(e) => setEnd(props.end, t0 + (e.pageX - x0) / pps())}
      accessibilityLabel={props.end === 'from' ? tr('timeline.from') : tr('timeline.to')}
      testID={`range-${props.end}`}
    >
      <View class={`h-full w-1.5 bg-primary ${props.end === 'from' ? 'rounded-l-(--radius-sm)' : 'rounded-r-(--radius-sm)'}`} />
    </View>
  );
}

/** A model finding waiting for an answer says which way it leans (good or bad); answered and resolved ones go quiet. */
export const waiting = (n: Note) => n.status === 'open' && !(n.author === 'judge' && n.answer);
const tint = (n: Note) => (!waiting(n) ? 'bg-muted opacity-60' : n.author !== 'judge' ? 'bg-primary-container' : n.verdict === 'good' ? 'bg-good' : 'bg-bad');
const ink = (n: Note): Tone =>
  !waiting(n) ? 'muted-foreground' : n.author !== 'judge' ? 'on-primary-container' : n.verdict === 'good' ? 'good-foreground' : 'bad-foreground';
const INK_TEXT: Partial<Record<Tone, string>> = {
  'muted-foreground': 'text-muted-foreground',
  'on-primary-container': 'text-on-primary-container',
  'good-foreground': 'text-good-foreground',
  'bad-foreground': 'text-bad-foreground',
};

/**
 * Feedback on the timeline is what was said about a stretch of time: a moment or a stretch of the film. What was said
 * about one element sits on that element's block on its track, and about a scene on the scene, as a document's comments
 * sit beside their words. The icon says what it is (a comment, a finding, a thumb) and who said it (sparkles: the
 * model); the colour says which way it leans. The lane is always one row, drawn on the same clock as the ruler and the
 * tracks. Level of detail, as on a map: a chip sits at its start and reaches as far as its stretch, or the next chip;
 * chips that would touch gather into one chip with their counts, and zooming in parts them. Pressing a gathered chip
 * lists what is in it, to pick one (and offers to zoom in when that would part them).
 */
type FeedItem = { key: string; t: number; to?: number; note?: Note; example?: Example };
const FEED = 28 + 4; // one row of the lane: h-7 and the gap under it
const CHIP = 22; // a chip, in pixels
/** The list a gathered chip opened: what is in it, and where (seconds) it sits. */
const chooser = scoped<{ items: FeedItem[]; t: number; parts: boolean; from: number; to: number } | null>(null);
/** Groups of items whose chips would touch, in time order: a group of one is drawn as itself, a larger one gathered. */
function cluster(items: FeedItem[], pps: number) {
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
type Kind = 'judge' | 'comment' | 'good' | 'bad';
const KIND_ICON: Record<Kind, IconName> = { judge: 'sparkles', comment: 'message-square', good: 'thumbs-up', bad: 'thumbs-down' };
const kindOf = (it: FeedItem): Kind => (it.note ? (it.note.author === 'judge' ? 'judge' : 'comment') : it.example!.verdict === 'good' ? 'good' : 'bad');
const counts = (items: FeedItem[]) => {
  const c = new Map<Kind, number>();
  for (const it of items) c.set(kindOf(it), (c.get(kindOf(it)) ?? 0) + 1);
  return (['bad', 'judge', 'comment', 'good'] as Kind[]).filter((k) => c.has(k)).map((k) => ({ kind: k, n: c.get(k)! }));
};
/** Several things said at once, as one chip: what kinds and how many. Pressing it frames them. */
function Cluster(props: { items: FeedItem[]; from: number; to: number; class: string; style: Record<string, number>; testID: string; onPress?: () => void }) {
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
/** One thing said: a comment or finding opens its card; a good / bad mark seeks to where it is. */
function FeedChip(props: { it: FeedItem; w: number; class: string; style: Record<string, number> }) {
  const n = props.it.note;
  if (n) {
    const open = n.status === 'open';
    return (
      <Press
        onPress={() => {
          focused.set(n.id);
          openSide('comments');
          seek(n.t);
        }}
        selected={focused() === n.id}
        class={`flex-row items-center gap-(--space-2) overflow-hidden rounded-(--radius-sm) px-(--space-1) ${tint(n)} selected:opacity-100 ${props.class}`}
        style={props.style}
        accessibilityLabel={tr('timeline.note_label', { who: n.author === 'judge' ? tr('common.ai_review') : tr('common.comment'), text: n.text })}
        testID={`note-${n.id}`}
      >
        <Icon name={n.author === 'judge' ? 'sparkles' : n.changed ? 'rotate-ccw-clock' : open ? 'message-square' : 'check'} size={16} tone={ink(n)} />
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
          focused.set(e.id);
          openSide('comments');
        }
        seek(props.it.t);
      }}
      selected={focused() === e.id}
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
function Feedback(props: { items: FeedItem[]; pps: number }) {
  const groups = computed(() => cluster(props.items, props.pps));
  // a chip reaches as far as its stretch, or the next chip, whichever is nearer
  const next = (g: number) => (groups()[g + 1]?.t ?? Infinity) * props.pps - 4;
  const chip = (it: FeedItem, g: number) => {
    const reach = it.to !== undefined ? Math.min(it.to * props.pps, next(g)) : 0;
    const w = Math.max(CHIP, reach - it.t * props.pps);
    return <FeedChip it={it} w={w} class="absolute" style={{ left: it.t * props.pps, width: w, top: 4, height: FEED - 12 }} />;
  };
  return (
    <Lane row={ROW.lane} testID="comments-lane" label={tr('panel.comments')}>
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
/** What a gathered chip holds, as a list under it: pick one to open it (a comment, a finding) or go to it (a mark). */
function Chooser() {
  const c = chooser;
  const W = 320;
  const x = computed(() => (c() ? Math.max(0, Math.min((c()!.t - left()) * pps(), width() - W - 8)) : 0));
  const pick = (it: FeedItem) => {
    chooser.set(null);
    seek(it.t);
    if (it.note) {
      focused.set(it.note.id);
      openSide('comments');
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
                  ? tr('timeline.note_label', { who: n.author === 'judge' ? tr('common.ai_review') : tr('common.comment'), text: n.text })
                  : tr('timeline.note_label', { who: k === 'good' ? tr('common.good_example') : tr('common.bad_example'), text: it.example!.note })
              }
              testID={`choose-${it.key}`}
            >
              <Icon
                name={KIND_ICON[k]}
                size={16}
                tone={k === 'good' ? 'good-strong' : k === 'bad' ? 'destructive' : k === 'judge' ? 'muted-foreground' : 'on-primary-container'}
              />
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
function exampleSpan(tl: Timeline, e: Example): { t: number; to?: number } | null {
  if (e.scope === 'frame') return { t: e.t ?? 0 };
  if (e.scope === 'range') return { t: e.from ?? 0, to: e.to };
  if (e.scope === 'reference') return e.from !== undefined ? { t: e.from, to: e.to } : { t: e.t ?? 0 };
  return null;
}

/** The element is the selection: all of it (filled) or part of its time (filled stretch inside it). */
const picked = (p: { scene: string; layer: string; start?: number; end?: number }) => {
  const s = selection();
  // several elements (Shift, or a brush across tracks): each of them, in its own scene
  if (s?.picks && (s.scope === 'range' || (s.scope === 'layer' && s.picks.length > 1))) return s.picks.some((k) => k.scene === p.scene && k.layer === p.layer);
  if (s?.scope === 'layer' && s.layers) return s.scene === p.scene && s.layers.includes(p.layer);
  // a circled region over a stretch: the elements in it on any frame of it, where their time meets the stretch
  if (s?.scope === 'frame' && s.region && s.layers?.includes(p.layer)) {
    const from = s.from ?? s.t ?? 0,
      to = s.to ?? from;
    return p.start === undefined || p.end === undefined || (p.start <= to + 1e-3 && p.end >= from - 1e-3);
  }
  return !!s && s.scope === 'layer' && s.scene === p.scene && s.layer === p.layer && !partial(p);
};
const partial = (p: { scene: string; layer: string; start?: number; end?: number }) => {
  const s = selection();
  if (
    p.start === undefined ||
    p.end === undefined ||
    !s ||
    s.scope !== 'layer' ||
    s.layers ||
    s.scene !== p.scene ||
    s.layer !== p.layer ||
    s.from === undefined
  )
    return false;
  return s.from > p.start + 1e-3 || (s.to ?? s.from) < p.end - 1e-3;
};

type Block = Timeline['tracks'][number]['parts'][number];
/** The block a note about one element sits on: that element's block in its scene, the one under its moment if several. */
function homeOf(tl: Timeline, scene: string | undefined, layer: string | undefined, t?: number): { track: number; part: Block } | null {
  if (!layer) return null;
  let found: { track: number; part: Block } | null = null;
  tl.tracks.forEach((tr, i) =>
    tr.parts.forEach((p) => {
      if (p.layer !== layer || (scene && p.scene !== scene)) return;
      const under = t !== undefined && p.start <= t + 1e-6 && t < p.end;
      if (!found || under) found = { track: i, part: p };
    }),
  );
  return found;
}
/** What was said about one element, on its block: chips while they fit, else one chip of counts that frames it. */
function ClipFeedback(props: { items: FeedItem[]; p: Block; pps: number }) {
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
const hoverPart = scoped<Block | null>(null);

/** Quote and note on one block, at its right end over its content: icons, with their words where the block is wide. */
// a hovered block's buttons (打开, 引用, 批注) sit at its right end: shown from this width (points), they take less than
// half of it, icons only; their words too from ACTIONS_WIDE
const ACTIONS_MIN = 300;
const ACTIONS_WIDE = 600;
function ClipActions(props: { p: Block; wide: boolean }) {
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
      {/* what a double click does: the asset it shows, the composition it nests, or its source, in a tab */}
      {act('external-link', tr('timeline.open_clip'), () => openLayer(props.p.scene, props.p.layer), `part-open-${props.p.scene}-${props.p.layer}`)}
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
          writing.set('note');
        },
        `part-comment-${props.p.scene}-${props.p.layer}`,
      )}
    </View>
  );
}

// ---- groups: one row per composition nested in this one (a group), closed until opened; open, a row per element in
// it under it, as tall as the group's. Elements outside every group have rows of their own at the top.
type Row =
  | { kind: 'group'; id: string; start: number; end: number; parts: Block[]; open: boolean }
  | { kind: 'track'; t: Timeline['tracks'][number]; group: string };
/** The groups shown open (ids), or every one (`*`: `moga.timeline.open` = `*` opens them all, as the tests do). */
const openGroups = scoped<ReadonlySet<string> | '*'>(new Set<string>());
const firstWin = here();
void Storage.getItem('moga.timeline.open')
  .catch(() => null)
  .then((v) => v === '*' && openGroups.of(firstWin).set('*'));
const isOpen = (g: string) => {
  const o = openGroups();
  return o === '*' || o.has(g);
};
export function toggleGroup(g: string) {
  const o = openGroups();
  const all = new Set(o === '*' ? (timeline()?.scenes ?? []).map((s) => s.id) : o);
  if (all.has(g)) all.delete(g);
  else all.add(g);
  openGroups.set(all);
}
const openGroup = (g: string) => !isOpen(g) && toggleGroup(g);
export function rowsOf(tl: Timeline, open: (g: string) => boolean): Row[] {
  const groups = tl.scenes.filter((s) => s.id !== '');
  const ids = new Set(groups.map((g) => g.id));
  const inGroup = (g: string) =>
    tl.tracks.map((t) => ({ ...t, parts: t.parts.filter((p) => p.scene === g && !(g === '' && ids.has(p.layer))) })).filter((t) => t.parts.length);
  const out: Row[] = inGroup('').map((t) => ({ kind: 'track', t, group: '' }));
  for (const g of groups) {
    const ts = inGroup(g.id);
    out.push({ kind: 'group', id: g.id, start: g.start, end: g.end, parts: ts.flatMap((t) => t.parts), open: open(g.id) });
    if (open(g.id)) for (const t of ts) out.push({ kind: 'track', t, group: g.id });
  }
  return out;
}
const partsOf = (r: Row) => (r.kind === 'group' ? r.parts : r.t.parts);
/** The rows drawn now, in order: what a brush across rows takes elements from. */
const shownRows = scopedComputed(() => {
  const t = timeline();
  return t ? rowsOf(t, isOpen) : [];
});
// what is picked from the preview (or anywhere) opens its group, so the timeline shows it
scopeEffect(() => {
  const ps = picksOf(selection());
  untracked(() => ps.forEach((k) => k.scene && openGroup(k.scene)));
});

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
        onResponderGrant={(e) => {
          at = { x: e.pageX, moved: false };
          brushStart(e, g.start + e.locationX / props.pps, props.index);
        }}
        onResponderMove={(e) => {
          if (Math.abs(e.pageX - at.x) >= 3) at.moved = true;
          brushMove(e);
        }}
        onResponderRelease={() => {
          if (at.moved) return brushEnd();
          drawn().brush = null;
          tap();
        }}
        onResponderTerminate={brushEnd}
        class={`absolute top-(--space-2) bottom-(--space-2) flex-row items-center gap-(--space-2) overflow-hidden rounded-(--radius-sm) pl-(--space-1) pr-(--space-3) ${
          n() === 0 ? 'bg-secondary-container' : n() === g.parts.length ? 'bg-primary' : 'bg-primary/30'
        }`}
        style={{ left: g.start * props.pps + 1, width: Math.max(6, (g.end - g.start) * props.pps - 2) }}
        accessibilityLabel={tr('timeline.group', { name: g.id, n: g.parts.length })}
        testID={`group-block-${g.id}`}
      >
        <If when={n() === g.parts.length && n() > 0}>
          <View class="absolute left-0 top-0 h-px w-px" style={{ pointerEvents: 'none' }} testID="picked" />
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
              tone={n() === g.parts.length && n() > 0 ? 'primary-foreground' : 'muted-foreground'}
            />
          </Press>
        </View>
        <If when={w() >= 96}>
          <Text
            class={`flex-1 truncate tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) font-medium ${n() === g.parts.length && n() > 0 ? 'text-primary-foreground' : 'text-on-secondary-container'}`}
          >
            {g.id}
          </Text>
        </If>
        <If when={!g.open && items().length > 0 && w() >= 96}>
          <ClipFeedback items={items()} p={{ ...g.parts[0]!, start: g.start, end: g.end }} pps={props.pps} />
        </If>
        <If when={w() >= 56}>
          <Text
            class={`tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) ${n() === g.parts.length && n() > 0 ? 'text-primary-foreground' : 'text-on-secondary-container'}`}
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
      <Icon name="layers" size={16} tone="muted-foreground" />
      <Text class="flex-1 truncate text-(length:--type-body-small) leading-(--type-body-small-line) font-medium text-foreground">{props.row.id}</Text>
      <Text class="tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">{`${props.row.parts.length}`}</Text>
    </Press>
  );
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
            onResponderGrant={(e) => brushStart(e, p.start + e.locationX / props.pps, props.index, { ...p, track: t.track })}
            onResponderMove={brushMove}
            onResponderRelease={brushEnd}
            onResponderTerminate={brushEnd}
            class={`absolute top-(--space-2) bottom-(--space-2) justify-center gap-(--space-1) overflow-hidden group rounded-(--radius-sm) px-(--space-3) hover:opacity-90 ${picked(p) ? 'bg-primary' : (TYPE_TINT[t.type] ?? TYPE_TINT.rect)} ${unseen() ? 'opacity-40' : ''}`}
            style={{ left: p.start * props.pps + 1, width: Math.max(6, (p.end - p.start) * props.pps - 2) }}
            accessibilityLabel={tr('timeline.clip', { name: p.layer })}
            testID={`part-${p.scene}-${p.layer}`}
            onMouseEnter={() => hoverPart.set(p)}
            onMouseLeave={() => hoverPart() === p && hoverPart.set(null)}
          >
            {/* picked: said for the checks (test/region-span.test.tsx), as the stage says it is ready */}
            <If when={picked(p)}>
              <View class="absolute left-0 top-0 h-px w-px" style={{ pointerEvents: 'none' }} testID="picked" />
            </If>
            {/* the part of its time that is selected */}
            <If when={partial(p)}>
              <View
                class="absolute inset-y-0 rounded-(--radius-sm) bg-primary/40"
                style={{ left: (span().from - p.start) * props.pps, width: Math.max(2, (span().to - span().from) * props.pps) }}
              />
            </If>
            <View class="flex-row items-center gap-(--space-2)">
              <Icon name={TYPE_ICON[t.type] ?? 'box'} size={16} tone="muted-foreground" />
              <Text
                class={`flex-1 truncate text-(length:--type-body-small) leading-(--type-body-small-line) font-medium ${TYPE_INK[t.type] ?? 'text-foreground'} group-selected:text-primary-foreground`}
              >
                {p.layer}
              </Text>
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

function TrackHeader(props: { track: string; icon: IconName; inGroup?: boolean }) {
  const off = () => hiddenTracks().includes(props.track);
  const alone = () => soloTracks().includes(props.track);
  return (
    <View class={`${ROW.track} mb-(--space-1) flex-row items-center pr-(--space-1)`}>
      <Press
        onPress={() => pickTrack(props.track)}
        selected={same(selection(), { scope: 'track', track: props.track })}
        class={`h-full flex-1 flex-row items-center gap-(--space-2) ${props.inGroup ? 'pl-(--space-7)' : 'pl-(--space-4)'} hover:bg-accent selected:bg-secondary-container`}
        accessibilityLabel={props.track}
        testID={`track-header-${props.track}`}
      >
        <Icon name={props.icon} size={16} tone="muted-foreground" />
        <Text
          class={`flex-1 truncate text-(length:--type-body-small) leading-(--type-body-small-line) ${off() ? 'text-muted-foreground/50' : 'text-muted-foreground'}`}
        >
          {props.track}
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
  // the window's left edge stays inside the video as the zoom changes
  const maxLeft = computed(() => Math.max(0, d() - d() / zoom()));
  // all feedback in one lane: comments and findings (notes) and good / bad marks (examples). Like a document's
  // comments, settled people's notes leave the lane unless asked for; waiting ones stay until reviewed
  const notes = computed(() => (tl()?.notes ?? []).filter((n) => !n.lost && listedAsNote(n)));
  // a mark that is listed as a note (an agreed finding) is not listed again as an example
  const marks = computed(() => {
    const said = new Set((tl()?.notes ?? []).filter((n) => n.mark && listedAsNote(n)).map((n) => n.id));
    return (tl()?.examples ?? []).filter((e) => !said.has(e.id) && (showResolved() || e.status !== 'resolved'));
  });
  const live = (n: Note) => n.status === 'open' || n.review === 'waiting' || n.author === 'judge';
  const settled = computed(
    () => notes().filter((n) => !live(n)).length + (tl()?.examples ?? []).filter((e) => e.status === 'resolved' && !notes().some((n) => n.id === e.id)).length,
  );
  const waitingCount = computed(() => notes().filter((n) => n.status === 'open' && !(n.author === 'judge' && n.answer)).length);
  const feed = computed<FeedItem[]>(() => {
    const t = tl();
    if (!t) return [];
    const out: FeedItem[] = notes()
      .filter((n) => (showResolved() || live(n)) && !homeOf(t, n.scene, n.layer, n.t))
      .map((n) => ({ key: `note-${n.id}`, t: n.t, to: n.to, note: n }));
    for (const e of marks()) {
      const s = exampleSpan(t, e);
      if (s) out.push({ key: `example-${e.id}`, t: s.t, to: s.to, example: e });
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
              <HeaderCell
                title={`${tr('panel.comments')} ${waitingCount() || ''}${settled() ? ` · ${showResolved() ? tr('timeline.hide_resolved', { n: settled() }) : tr('timeline.show_resolved', { n: settled() })}` : ''}`}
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
                  r.kind === 'group' ? <GroupHeader row={r} /> : <TrackHeader track={r.t.track} icon={TYPE_ICON[r.t.type] ?? 'box'} inGroup={!!r.group} />,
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
              <Slider
                value={Math.min(left(), maxLeft())}
                min={0}
                max={Math.max(maxLeft(), 0.01)}
                step={1 / 30}
                onChange={({ value }) => left.set(value as number)}
                accessibilityLabel={tr('timeline.position')}
                class="h-5 flex-1 justify-center"
                trackClass="h-1 rounded-(--radius-full) bg-muted"
                rangeClass="rounded-(--radius-full) bg-transparent"
                thumbClass="h-2 w-12 rounded-(--radius-full) bg-outline"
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
