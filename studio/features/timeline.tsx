// The timeline under the preview, laid out as WeftCut lays its own: a sticky header column, a ruler, reserved lanes for
// scenes, comments and judgements, then one row per track with a block per layer, and the playhead across all of them.
// It is in comment mode: a person points here and says something, nothing here moves time (editing is the agent's).
//   ruler            press and drag to scrub
//   lanes, tracks    press and drag to brush a stretch, across as many tracks as the drag covers; the preview follows
//                    the pointer, so the ends land on the frames where the problem starts and stops
//   an element       tap: pick it and seek there; drag inside it: part of its time, kept on its own clock and the film's
// Times snap to frames.
import { computed, effect, Scroll, signal, Text, View, type JSX } from 'nsh';
import { Panel, PanelHeader } from '../ui/panel';
import { Button as Press, Slider } from 'nsh/base';
import { Button, IconButton } from '../ui/button';
import { Icon, type IconName, type Tone } from '../ui/icon';
import { TextField } from '../ui/field';
import type { Example, Note, Timeline } from '../api';
import {
  answerFinding,
  composition,
  fmt,
  phrases,
  playhead,
  quote,
  replyNote,
  resolveNote,
  reviewNote,
  selection,
  send,
  timeline,
  versions,
  type Selection,
} from '../store';
import { openSide } from '../panels';
import { showVersion } from './history';
import { Chip } from '../ui/chip';
import { pickComposition, pickLayer, pickScene, pickTrack, quoteSelection, seek, setEnd, span, spanText, writing } from './feedback';

// row heights, shared by the header column and the lanes so they stay in line
const ROW = { ruler: 'h-7', lane: 'h-7', track: 'h-10' } as const;
// the playhead's head is h-2.5 w-2.5 (10 px), centred on the time it marks
const HEAD = 10;
const HEADER = 'w-40';

type Span = { t: number; to?: number };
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

// ---- the bar above the lanes: what is selected, the stretch it is about, and what to say about it
const focused = signal<string | null>(null);

function Bar() {
  const tl = timeline;
  const start = (w: 'note' | 'good' | 'bad') => writing.set(writing() === w ? null : w);
  return (
    <View>
      <PanelHeader icon="panel-bottom" title="时间线">
        <Text
          class="ml-(--space-3) flex-1 truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground"
          testID="timeline-selection"
        >
          {selection() ? `${selection()!.label} · ${spanText()}` : `画面 ${fmt(playhead(), tl()?.fps ?? 30)} · 在画面上点组件，或在这里点场景、素材、片段`}
        </Text>
        {/* with something selected the card beside it carries these; here they speak about the current frame */}
        <If when={!selection() && !writing()}>
          <If when={composition()}>
            <Button label="引用" icon="quote" variant="text" size="sm" onPress={() => quoteSelection(selection())} testID="quote-selection" />
            <Button
              label="批注"
              icon="message-square-plus"
              variant={writing() === 'note' ? 'filled' : 'text'}
              size="sm"
              onPress={() => start('note')}
              testID="comment"
            />
          </If>
          <Button label="好" icon="thumbs-up" variant={writing() === 'good' ? 'filled' : 'tonal'} size="sm" onPress={() => start('good')} testID="mark-good" />
          <Button label="不好" icon="thumbs-down" variant={writing() === 'bad' ? 'danger' : 'tonal'} size="sm" onPress={() => start('bad')} testID="mark-bad" />
        </If>
        <View class="w-2" />
        <IconButton icon="zoom-out" label="缩小" size="sm" onPress={() => zoomTo(zoom() / 1.5)} disabled={zoom() <= 1} testID="zoom-out" />
        <IconButton icon="zoom-in" label="放大" size="sm" onPress={() => zoomTo(zoom() * 1.5)} testID="zoom-in" />
      </PanelHeader>
    </View>
  );
}

/**
 * The note picked on its lane, floating just under that lane next to where it sits (a tooltip, not a band of the
 * panel): who said it, when, what, and for a model's finding, whether the person agrees.
 */
const LANE = 28 + 4; // h-7 and the gap under it
const areaH = signal(10000);
const showResolved = signal(false);
const cardH = signal(0);
const STATE: Record<string, string> = { waiting: ' · 等你确认', accepted: ' · 你认可了', rejected: ' · 还没改好' };
function NoteCard() {
  const tl = timeline;
  const note = computed(() => tl()?.notes.find((n) => n.id === focused()) ?? null);
  const W = 380;
  // under its own lane (comments are the third lane, findings the fourth), beside its start, kept inside the lanes
  // kept inside the panel: a long thread lifts the card over the lanes above rather than running off the bottom
  const top = computed(() => Math.max(4, Math.min(LANE * (note()?.author === 'judge' ? 4 : 3) + 4, areaH() - cardH() - 8)));
  const x = computed(() => {
    const n = note();
    return n ? Math.max(0, Math.min((n.t - left()) * pps(), width() - W - 8)) : 0;
  });
  const small = 'text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground';
  const judge = () => note()!.author === 'judge';
  return (
    <If when={note()}>
      <View
        class="absolute gap-(--space-2) rounded-(--radius-lg) bg-surface-container-high px-(--space-4) py-(--space-3) shadow-lg"
        style={{ top: top(), left: 160 + 4 + x(), width: W }}
        onLayout={(e) => cardH.set(e.bounds.size.height)}
        testID="note-focus"
      >
        {/* who, when, on what */}
        <View class="flex-row items-center gap-(--space-2)">
          <Icon name={judge() ? 'sparkles' : 'message-square'} size={16} tone="muted-foreground" />
          <Text class={`flex-1 truncate ${small}`}>
            {`${judge() ? 'AI 评审' : note()!.author === 'human' ? '我' : note()!.author} · ${fmt(note()!.t, tl()?.fps ?? 30)}${note()!.to !== undefined ? ` – ${note()!.to!.toFixed(2)} s` : ''}${note()!.layer ? ` · ${note()!.layer}` : ''}${STATE[note()!.review ?? ''] ?? (note()!.status === 'resolved' ? ' · 已解决' : '')}`}
          </Text>
          <IconButton icon="quote" label="引用" size="sm" onPress={() => quote({ kind: 'note', composition: composition(), id: note()!.id })} />
          <IconButton icon="x" label="关闭" size="sm" onPress={() => focused.set(null)} />
        </View>
        <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{note()!.text}</Text>
        <If when={note()!.changed}>
          <Text class={small} testID="note-changed">{`说完之后这里又改过 ${note()!.changed} 处，这条可能已经过时`}</Text>
        </If>
        <If when={note()!.resolution && !note()!.answer && !note()!.thread?.length}>
          <Text class={small}>{`处理：${note()!.resolution}`}</Text>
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
                  <Text class={`flex-1 ${small}`}>{r.author === 'agent' ? 'Agent' : '我'}</Text>
                </View>
                <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-foreground">{r.text}</Text>
                {r.commit ? (
                  <Chip
                    label={`看改动：${versions().find((c) => c.id === r.commit)?.message ?? '这次修改'}`}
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
            <Text class={`flex-1 ${small}`}>Agent 说改好了，你看呢？</Text>
            <Button label="好了" icon="check" variant="tonal" size="sm" onPress={() => reviewNote(note()!.id, 'accepted')} testID="review-accept" />
            <Button label="还不行" icon="x" variant="tonal" size="sm" onPress={() => following.set(true)} testID="review-reject" />
          </View>
        </If>
        <If when={note()!.review === 'accepted'}>
          <Text class={small} testID="review-accepted">
            {`你认可了这次修改${note()!.keep?.length ? `，记下了这 ${note()!.keep!.length} 处改动，Agent 之后改的时候会参考` : ''}`}
          </Text>
        </If>
        <If when={!judge() && (following() || note()!.status === 'open')}>
          <View class="flex-row items-center gap-(--space-2)">
            <View class="flex-1">
              <TextField
                value={followUp()}
                onChange={followUp.set}
                onSubmit={() => void follow(note())}
                label={following() ? '哪里还不行' : '追加评论'}
                placeholder={following() ? '哪里不好？比如：还是小，再大一点' : '接着说'}
                testID="note-follow"
              />
            </View>
            <IconButton icon="send" label="发送" size="sm" onPress={() => void follow(note())} testID="note-follow-send" />
          </View>
          {/* not sure how to say it: words said before, or ask the agent for a few ways to try */}
          <If when={following()}>
            <View class="flex-row flex-wrap items-center gap-(--space-2)">
              {badWords().map((w) => (
                <Chip label={w} onPress={() => followUp.set(followUp() ? `${followUp()}，${w}` : w)} testID={`follow-word-${w}`} />
              ))}
              <Button
                label="说不清？让 Agent 出几个方案"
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
              note()!.answer === 'agreed'
                ? `同意：记成了${note()!.verdict === 'good' ? '正例' : '反例'}${note()!.verdict === 'good' ? '' : '，等着修'}`
                : '不同意：下次评审不会再这样说'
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
                  label={answering() === 'agree' ? '同意，因为' : '不同意，因为'}
                  placeholder="可以不写"
                  testID="finding-why"
                />
              </View>
              <Button label="确定" icon="check" size="sm" onPress={() => answer(note())} testID="finding-submit" />
              <IconButton icon="x" label="取消" size="sm" onPress={() => answering.set(null)} />
            </View>
          </If>
          <If when={!answering()}>
            <View class="flex-row items-center gap-(--space-2)">
              <Text class={`flex-1 ${small}`}>{`AI 觉得这里${note()!.verdict === 'good' ? '好' : '不好'}，你同意吗？`}</Text>
              <Button label="同意" icon="check" variant="tonal" size="sm" onPress={() => answering.set('agree')} testID="finding-agree" />
              <Button label="不同意" icon="x" variant="tonal" size="sm" onPress={() => answering.set('disagree')} testID="finding-disagree" />
            </View>
          </If>
        </If>
        <If when={!judge() && note()!.status === 'open'}>
          <View class="flex-row justify-end">
            <Button label="解决" icon="check-check" variant="text" size="sm" onPress={() => resolveNote(note()!.id)} testID="resolve-note" />
          </View>
        </If>
      </View>
    </If>
  );
}

// ---- following up on a note: not fixed yet (with why), or one more thing
const following = signal(false);
const followUp = signal('');
effect(() => {
  focused();
  following.set(false);
  followUp.set('');
});
/** Things said before about what was wrong, to pick instead of typing. */
const badWords = computed(() =>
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
  await reviewNote(n.id, 'not_fixed', said || '还不行，但说不清该怎么调');
  following.set(false);
  followUp.set('');
  quote({ kind: 'note', composition: composition(), id: n.id });
  openSide('chat');
  await send(
    `这条批注还没改好${said ? `：${said}` : ''}。我说不清该怎么调。先读 trail，别回到我否定过的样子，给我 2 到 3 个方向不同的改法，每个存成一个版本（snapshot），说清楚各自改了什么，我来挑。`,
  );
}
async function follow(n: Note | null) {
  if (!n || !followUp().trim()) return;
  if (following() || n.review === 'waiting') await reviewNote(n.id, 'not_fixed', followUp());
  else await replyNote(n.id, followUp());
  following.set(false);
  followUp.set('');
}

// ---- answering a model's finding
const answering = signal<'agree' | 'disagree' | null>(null);
const why = signal('');
// an answer half given belongs to the finding it was started on
effect(() => {
  focused();
  answering.set(null);
  why.set('');
});
async function answer(n: Note | null) {
  const a = answering();
  if (!n || !a) return;
  await answerFinding(n.id, a, why());
  answering.set(null);
  why.set('');
}

// ---- the lanes: every lane draws the same window of time (zoom and the time at its left edge), so they stay in line
const zoom = signal(1);
const width = signal(0);
const left = signal(0);
const pps = computed(() => (Math.max(width() - 16, 100) / (timeline()?.duration || 1)) * zoom());
const extent = computed(() => (timeline()?.duration || 1) * pps() + 16);
/** Zooms, keeping the playhead where it is on screen when it can. */
function zoomTo(z: number) {
  const d = timeline()?.duration || 1;
  const next = Math.max(1, Math.min(24, z));
  zoom.set(next);
  left.set(Math.max(0, Math.min(d - d / next, playhead() - d / next / 2)));
}
/** Level of detail: the timeline frames one stretch (a component's, a scene's), or the whole video again. */
export function frameStretch(from: number, to: number) {
  const d = timeline()?.duration || 1;
  if (to <= from) return;
  const w = Math.min(d, (to - from) * 1.2);
  zoom.set(Math.max(1, d / w));
  left.set(Math.max(0, Math.min(d - w, from - (w - (to - from)) / 2)));
}
export function frameAll() {
  zoom.set(1);
  left.set(0);
}

// ---- comment mode: press and drag to brush a stretch (WeftCut's marquee, on time only); the preview follows the pointer
const GAP = 4; // mb-(--space-1) under every lane
const rows: { y: number; h: number }[] = [];
type Part = Timeline['tracks'][number]['parts'][number] & { track: string };
let brush: { x0: number; y0: number; t0: number; track?: number; dy0: number; part?: Part; moved: boolean } | null = null;
const fps = () => timeline()?.fps ?? 30;
/** Frame-exact: a mark names the frame a person saw. */
const snap = (t: number) => {
  const d = timeline()?.duration ?? 0;
  return +(Math.round(Math.max(0, Math.min(d, t)) * fps()) / fps()).toFixed(4);
};
const rowAt = (y: number) => {
  if (!rows.length) return undefined;
  const i = rows.findIndex((r) => y < r.y + r.h);
  return i < 0 ? rows.length - 1 : Math.max(0, i);
};
function brushStart(e: { pageX: number; pageY: number; locationY: number }, t: number, track?: number, part?: Part) {
  brush = { x0: e.pageX, y0: e.pageY, t0: snap(t), track, dy0: e.locationY, part, moved: false };
}
function brushMove(e: { pageX: number; pageY: number }) {
  const b = brush;
  const tl = timeline();
  if (!b || !tl) return;
  const dx = e.pageX - b.x0,
    dy = e.pageY - b.y0;
  if (!b.moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
  b.moved = true;
  const t = snap(b.t0 + dx / pps());
  const from = Math.min(b.t0, t),
    to = Math.max(b.t0, t);
  const r1 = b.track !== undefined && rows[b.track] ? (rowAt(rows[b.track].y + b.dy0 + dy) ?? b.track) : undefined;
  if (b.part && r1 === b.track) {
    // inside one element: part of its time
    const p = b.part;
    const f = Math.max(from, p.start),
      g = Math.min(to, p.end);
    selection.set({ scope: 'layer', scene: p.scene, layer: p.layer, track: p.track, from: f, to: Math.max(f, g), label: `组件 ${p.layer}` });
  } else if (to > from) {
    // a stretch of the film, and the layers in it on the tracks the drag covers
    const lo = Math.min(b.track ?? -1, r1 ?? -1),
      hi = Math.max(b.track ?? -1, r1 ?? -1);
    const layers =
      lo < 0 ? [] : [...new Set(tl.tracks.slice(lo, hi + 1).flatMap((x) => x.parts.filter((p) => p.start < to && p.end > from).map((p) => p.layer)))];
    selection.set({ scope: 'range', from, to, ...(layers.length ? { layers } : {}), label: layers.length ? `一段 · ${layers.join(' ')}` : '一段' });
  }
  seek(t);
}
function brushEnd() {
  const b = brush;
  brush = null;
  if (!b || b.moved) return;
  // a tap: on an element, pick it; anywhere else, let the selection go; either way, see that frame
  if (b.part) pickLayer(b.part.scene, b.part.layer);
  else selection.set(null);
  seek(b.t0);
}

/** A track row the brushed stretch takes layers from: its band is stronger than on the rows it only passes. */
const brushed = (track?: number) => {
  const s = selection();
  const t = track === undefined ? undefined : timeline()?.tracks[track];
  return !!t && s?.scope === 'range' && !!s.layers?.length && t.parts.some((p) => s.layers!.includes(p.layer));
};

let scrubFrom = { x: 0, page: 0 };
function Lane(props: {
  row: string;
  children?: JSX.Element | JSX.Element[] | null;
  testID?: string;
  scrub?: (x: number) => void;
  label?: string;
  /** A track's row, counted from the first track: a brush started here takes the layers of the rows it covers. */
  track?: number;
}) {
  return (
    <View
      class={`${props.row} relative mb-(--space-1) overflow-hidden bg-surface-container-lowest`}
      testID={props.testID}
      onLayout={props.track !== undefined ? (e) => (rows[props.track!] = { y: e.bounds.origin.y, h: e.bounds.size.height + GAP }) : undefined}
    >
      <View
        class="absolute inset-y-0"
        style={{ left: -left() * pps(), width: extent() }}
        onStartShouldSetResponder={() => true}
        // a scrub follows the pointer from where it went down: locationX stays in the view the finger went down on,
        // so after the first point it is the pointer's travel (pageX) that moves the playhead, not where it is now
        // over whichever mark or label lies under it
        onResponderGrant={(e) => {
          if (!props.scrub) return brushStart(e, e.locationX / pps(), props.track);
          scrubFrom = { x: e.locationX, page: e.pageX };
          props.scrub(e.locationX);
        }}
        onResponderMove={(e) => (props.scrub ? props.scrub(scrubFrom.x + e.pageX - scrubFrom.page) : brushMove(e))}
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

function Ruler(props: { pps: number; d: number }) {
  const r = computed(() => ticks(props.d, props.pps));
  const at = (x: number) => seek(Math.min(props.d - 1 / 30, x / props.pps));
  return (
    <Lane row={ROW.ruler} scrub={at} label="时间尺" testID="ruler">
      {r().out.map((k) => (
        <>
          <View class={`absolute bottom-0 w-px ${k.major ? 'h-3 bg-muted-foreground/60' : 'h-1.5 bg-muted-foreground/25'}`} style={{ left: k.x, pointerEvents: 'none' }} />
          {k.major ? (
            <Text
              class="absolute top-(--space-2) text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground"
              style={{ left: k.x + 4, pointerEvents: 'none' }}
            >
              {label(k.t, r().major)}
            </Text>
          ) : null}
        </>
      ))}
      <View class="absolute top-0 h-2.5 w-2.5 rounded-b-(--radius-sm) bg-destructive" style={{ left: playhead() * props.pps - HEAD / 2, pointerEvents: 'none' }} testID="playhead" />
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
      accessibilityLabel={props.end === 'from' ? '开始' : '结束'}
      testID={`range-${props.end}`}
    >
      <View class={`h-full w-1.5 bg-primary ${props.end === 'from' ? 'rounded-l-(--radius-sm)' : 'rounded-r-(--radius-sm)'}`} />
    </View>
  );
}

function Scenes(props: { tl: Timeline; pps: number }) {
  return (
    <Lane row={ROW.lane} testID="scenes-lane">
      {props.tl.scenes.map((s) => (
        <Press
          onPress={() => {
            seek(s.start);
            pickScene(s.id);
          }}
          selected={same(selection(), { scope: 'scene', scene: s.id })}
          class="absolute top-(--space-2) bottom-(--space-2) flex-row items-center gap-(--space-2) overflow-hidden group rounded-(--radius-full) bg-surface-container-high px-(--space-3) hover:bg-surface-container-highest selected:bg-primary"
          style={{ left: s.start * props.pps + 1, width: Math.max(8, (s.end - s.start) * props.pps - 2) }}
          accessibilityLabel={`场景 ${s.id}`}
          testID={`scene-${s.id}`}
        >
          <Text class="truncate text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-foreground group-selected:text-primary-foreground">
            {s.id}
          </Text>
        </Press>
      ))}
    </Lane>
  );
}

/** A model finding waiting for an answer says which way it leans (good or bad); answered and resolved ones go quiet. */
const waiting = (n: Note) => n.status === 'open' && !(n.author === 'judge' && n.answer);
const tint = (n: Note) => (!waiting(n) ? 'bg-muted opacity-60' : n.author !== 'judge' ? 'bg-primary-container' : n.verdict === 'good' ? 'bg-good' : 'bg-bad');
const ink = (n: Note): Tone =>
  !waiting(n) ? 'muted-foreground' : n.author !== 'judge' ? 'on-primary-container' : n.verdict === 'good' ? 'good-foreground' : 'bad-foreground';
const INK_TEXT: Partial<Record<Tone, string>> = {
  'muted-foreground': 'text-muted-foreground',
  'on-primary-container': 'text-on-primary-container',
  'good-foreground': 'text-good-foreground',
  'bad-foreground': 'text-bad-foreground',
};

/** Comments (notes) as chips over the stretch they are about: open ones in the accent, resolved ones quiet. */
function Comments(props: { notes: Note[]; pps: number; testID: string }) {
  return (
    <Lane row={ROW.lane} testID={props.testID}>
      {props.notes.map((n) => {
        const w = n.to !== undefined ? Math.max(22, (n.to - n.t) * props.pps) : 22;
        const open = n.status === 'open';
        return (
          <Press
            onPress={() => {
              focused.set(n.id);
              seek(n.t);
            }}
            selected={focused() === n.id}
            class={`absolute top-(--space-2) bottom-(--space-2) flex-row items-center gap-(--space-2) overflow-hidden rounded-(--radius-sm) px-(--space-2) ${tint(n)} selected:opacity-100`}
            style={{ left: n.t * props.pps, width: w }}
            accessibilityLabel={`批注：${n.text}`}
            testID={`note-${n.id}`}
          >
            <Icon name={n.author === 'judge' ? 'sparkles' : n.changed ? 'rotate-ccw-clock' : open ? 'message-square' : 'check'} size={16} tone={ink(n)} />
            {w > 60 ? <Text class={`truncate text-(length:--type-label-small) leading-(--type-label-small-line) ${INK_TEXT[ink(n)]}`}>{n.text}</Text> : null}
          </Press>
        );
      })}
    </Lane>
  );
}

/** Judged moments, stretches and scenes, as good and bad chips; judged tracks and layers sit on their blocks. */
function Verdicts(props: { tl: Timeline; pps: number }) {
  const span = (e: Example): Span | null => {
    if (e.scope === 'frame') return { t: e.t ?? 0 };
    if (e.scope === 'range') return { t: e.from ?? 0, to: e.to };
    if (e.scope === 'reference') return e.from !== undefined ? { t: e.from, to: e.to } : { t: e.t ?? 0 };
    if (e.scope === 'scene') {
      const s = props.tl.scenes.find((x) => x.id === e.scene);
      return s ? { t: s.start, to: s.end } : null;
    }
    return null;
  };
  return (
    <Lane row={ROW.lane} testID="verdicts-lane">
      {props.tl.examples.map((e) => {
        const s = span(e);
        if (!s) return null;
        const w = s.to !== undefined ? Math.max(22, (s.to - s.t) * props.pps) : 22;
        return (
          <Press
            onPress={() => seek(s.t)}
            class={`absolute top-(--space-2) bottom-(--space-2) flex-row items-center gap-(--space-2) overflow-hidden rounded-(--radius-sm) px-(--space-2) ${e.verdict === 'good' ? 'bg-good' : 'bg-bad'}`}
            style={{ left: s.t * props.pps, width: w }}
            accessibilityLabel={`${e.verdict === 'good' ? '正例' : '反例'}：${e.note}`}
            testID={`verdict-${e.id}`}
          >
            <Icon name={e.verdict === 'good' ? 'thumbs-up' : 'thumbs-down'} size={16} tone={e.verdict === 'good' ? 'good-foreground' : 'bad-foreground'} />
            {w > 60 ? (
              <Text
                class={`truncate text-(length:--type-label-small) leading-(--type-label-small-line) ${e.verdict === 'good' ? 'text-good-foreground' : 'text-bad-foreground'}`}
              >
                {e.note}
              </Text>
            ) : null}
          </Press>
        );
      })}
    </Lane>
  );
}

/** The element is the selection: all of it (filled) or part of its time (filled stretch inside it). */
const picked = (p: { scene: string; layer: string; start?: number; end?: number }) => {
  const s = selection();
  return !!s && s.scope === 'layer' && s.scene === p.scene && s.layer === p.layer && !partial(p);
};
const partial = (p: { scene: string; layer: string; start?: number; end?: number }) => {
  const s = selection();
  if (p.start === undefined || p.end === undefined || !s || s.scope !== 'layer' || s.scene !== p.scene || s.layer !== p.layer || s.from === undefined)
    return false;
  return s.from > p.start + 1e-3 || (s.to ?? s.from) < p.end - 1e-3;
};

function Track(props: { tl: Timeline; t: Timeline['tracks'][number]; pps: number; index: number }) {
  const t = props.t;
  const judged = (scene: string, layer: string) =>
    props.tl.examples.filter((e) => e.track === t.track || (e.scope === 'layer' && e.scene === scene && e.layer === layer));
  return (
    <Lane row={ROW.track} testID={`track-${t.track}`} track={props.index}>
      {t.parts.map((p) => {
        const marks = judged(p.scene, p.layer);
        return (
          <View
            onStartShouldSetResponder={() => true}
            onResponderGrant={(e) => brushStart(e, p.start + e.locationX / props.pps, props.index, { ...p, track: t.track })}
            onResponderMove={brushMove}
            onResponderRelease={brushEnd}
            onResponderTerminate={brushEnd}
            class={`absolute top-(--space-2) bottom-(--space-2) justify-center gap-(--space-1) overflow-hidden group rounded-(--radius-sm) px-(--space-3) hover:opacity-90 ${picked(p) ? 'bg-primary' : (TYPE_TINT[t.type] ?? TYPE_TINT.rect)}`}
            style={{ left: p.start * props.pps + 1, width: Math.max(6, (p.end - p.start) * props.pps - 2) }}
            accessibilityLabel={`片段 ${p.layer}`}
            testID={`part-${p.scene}-${p.layer}`}
          >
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
              {marks.map((e) => (
                <View class={`h-2 w-2 rounded-(--radius-full) ${e.verdict === 'good' ? 'bg-good-strong' : 'bg-destructive'}`} />
              ))}
            </View>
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

export function TimelinePanel() {
  const tl = timeline;
  const d = computed(() => tl()?.duration || 1);
  // the window's left edge stays inside the video as the zoom changes
  const maxLeft = computed(() => Math.max(0, d() - d() / zoom()));
  // people's comments and the model's findings each get a lane
  // like a document's comments: settled ones leave the track unless asked for; waiting ones stay until reviewed
  const everyone = computed(() => (tl()?.notes ?? []).filter((n) => n.author !== 'judge' && !n.lost));
  const live = (n: Note) => n.status === 'open' || n.review === 'waiting';
  const people = computed(() => everyone().filter((n) => showResolved() || live(n)));
  const settled = computed(() => everyone().filter((n) => !live(n)).length);
  const findings = computed(() => (tl()?.notes ?? []).filter((n) => n.author === 'judge'));
  return (
    <Panel testID="timeline">
      <Bar />
      <If when={tl()}>
        <View class="relative flex-1" onLayout={(e) => areaH.set(e.bounds.size.height)}>
          {/* the ruler family stays put; the tracks scroll under it */}
          <View class="flex-row">
            <View class={`${HEADER} mr-(--space-1) bg-surface-container`}>
              <Press
                onPress={() => {
                  pickComposition();
                  frameAll();
                }}
                selected={same(selection(), { scope: 'composition' })}
                class={`${ROW.ruler} mb-(--space-1) flex-row items-center gap-(--space-2) px-(--space-4) hover:bg-surface-container-highest selected:bg-secondary-container`}
                accessibilityLabel="选中整段"
                testID="select-composition"
              >
                <Icon name="film" size={16} tone="muted-foreground" />
                <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{`整段 · ${d().toFixed(1)} s`}</Text>
              </Press>
              <HeaderCell title="场景" icon="clapperboard" row={ROW.lane} />
              <HeaderCell
                title={`批注 ${everyone().filter(live).length || ''}${settled() ? ` · ${showResolved() ? '收起' : '显示'}已解决 ${settled()}` : ''}`}
                icon="message-square"
                row={ROW.lane}
                onPress={settled() ? () => showResolved.set(!showResolved()) : undefined}
                selected={showResolved()}
                testID="show-resolved"
              />
              <HeaderCell title={`AI 评审 ${findings().filter((n) => !n.answer && n.status === 'open').length || ''}`} icon="sparkles" row={ROW.lane} />
              <HeaderCell title="评价" icon="thumbs-up" row={ROW.lane} />
            </View>
            <View class="flex-1" onLayout={(e) => width.set(e.bounds.size.width)}>
              <Ruler pps={pps()} d={d()} />
              <Scenes tl={tl()!} pps={pps()} />
              <Comments notes={people()} pps={pps()} testID="comments-lane" />
              <Comments notes={findings()} pps={pps()} testID="findings-lane" />
              <Verdicts tl={tl()!} pps={pps()} />
            </View>
          </View>
          <Scroll class="flex-1">
            <View class="flex-row">
              <View class={`${HEADER} mr-(--space-1) bg-surface-container`}>
                {tl()!.tracks.map((t) => (
                  <HeaderCell
                    title={t.track}
                    icon={TYPE_ICON[t.type] ?? 'box'}
                    row={ROW.track}
                    onPress={() => pickTrack(t.track)}
                    selected={same(selection(), { scope: 'track', track: t.track })}
                    testID={`track-header-${t.track}`}
                  />
                ))}
              </View>
              <View class="flex-1">
                {tl()!.tracks.map((t, i) => (
                  <Track tl={tl()!} t={t} pps={pps()} index={i} />
                ))}
              </View>
            </View>
          </Scroll>
          <If when={zoom() > 1}>
            <View class="h-6 flex-row items-center pr-(--space-4)" style={{ paddingLeft: 160 }}>
              <Slider
                value={Math.min(left(), maxLeft())}
                min={0}
                max={Math.max(maxLeft(), 0.01)}
                step={1 / 30}
                onChange={({ value }) => left.set(value as number)}
                accessibilityLabel="时间线位置"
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
              style={{ left: 160 + 2 + (playhead() - left()) * pps(), pointerEvents: 'none' }}
              testID="playhead-line"
            />
          </If>
          <NoteCard />
        </View>
      </If>
    </Panel>
  );
}
