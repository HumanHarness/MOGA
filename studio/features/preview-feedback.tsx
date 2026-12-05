// The feedback card for what is picked on the preview: its range bar (the stretch it is about, by frames), and the
// card itself with thumbs, words, tags and dimensions. Shown at the head of the feedback panel (features/comments.tsx).
// Split from preview.tsx.
import { TOUCH } from '../ui/touch';
import { spot } from '../ui/spot';
import { inContent } from '../ui/zoom';
import { scrubCursor } from '../ui/cursors';
import { computed, signal, Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { SplitButton } from '../ui/select';
import { Button, Hint, IconButton, VerdictSplit } from '../ui/button';
import { Chip } from '../ui/chip';
import { composition, dimensions, sendKey, phrases, selection, timeline, duration, afterSaying, setAfterSaying, type AfterSaying } from '../store';
import { Icon } from '../ui/icon';
import { TextField } from '../ui/field';
import {
  canSubmit,
  create,
  draft,
  judge,
  levels,
  offered,
  offeredTags,
  pick,
  picked,
  quoteSelection,
  scores,
  life,
  setEnd,
  solo,
  span,
  submit,
  tag,
  tagged,
  writing,
  AFTER,
} from './feedback';
import { t as tr } from 'nsh/i18n';
import { bind, here, scoped } from '../scope';

/** By the picked component: its levels (component, asset, scene, whole video), the stretch the feedback is about,
 * and the comment or judgement. */
/** The stretch a piece of feedback is about, chosen on the card itself (there may be no timeline on screen): the film
 * as a track, the picked elements' time on it as a band, and an M3 range slider's two handles, each with its time
 * over it. Dragging a handle moves that end and the preview with it, so it lands where the problem starts or stops:
 * by frames; held with Shift, by whole seconds; held with Option (Alt), eight times finer, still by frames. From a
 * moment, the drag's direction says which end it pulls out; a press on the track moves the nearer end there. The
 * keys do the same to the playhead (arrows a frame, Shift a second) and I / O set an end there. */
/** From a handle's centre to the track: half its 4 px width and M3E's 6 px gap. */
export const GAP = 8;
/** `compact`: a short bar for the selection toolbar, its ends' times shown above it only while one is dragged; `fill`
 * lets it take the width its row leaves. */
export function RangeBar(props: { compact?: boolean; fill?: boolean; id?: string } = {}) {
  const id = props.id ?? 'card-range';
  const width = signal(0);
  const fps = () => timeline()?.fps || 30;
  const d = () => duration() || 1;
  // the whole film; compact, the stretch and as much again on either side, held still while an end is dragged
  const held = signal<{ lo: number; hi: number } | null>(null);
  const around = () => {
    if (!props.compact) return { lo: 0, hi: d() };
    const { from, to } = span();
    const pad = Math.max(1, to - from);
    return { lo: Math.max(0, from - pad), hi: Math.min(d(), to + pad) };
  };
  const win = () => held() ?? around();
  const x = (t: number) => ((t - win().lo) / Math.max(1e-3, win().hi - win().lo)) * width();
  const tOf = (px: number) => (px / Math.max(1, width())) * (win().hi - win().lo);
  const dragging = signal<'from' | 'to' | null>(null);
  const mode = signal<'frames' | 'seconds' | 'fine'>('frames');
  let x0 = 0;
  let t0 = 0;
  let which: 'from' | 'to' = 'from';
  const snap = (t: number) => (mode() === 'seconds' ? Math.round(t) : Math.round(t * fps()) / fps());
  /** An end's time as the timeline shows it: seconds to the hundredth and the frame. */
  const stamp = (t: number) => `${t.toFixed(2)} s · f${Math.round(t * fps())}`;
  const done = () => {
    dragging.set(null);
    held.set(null);
  };
  const handle = (end: 'from' | 'to') => (
    <View
      ref={spot(`${id}-${end}`)}
      class="absolute top-0 bottom-0 w-6 -ml-(--space-4) items-center justify-center"
      // dragged, an end moves time (the preview follows it): the hand, as on the play bar
      style={{ left: x(span()[end]), cursor: scrubCursor(dragging() === end) }}
      onStartShouldSetResponder={() => true}
      onResponderGrant={(e) => {
        held.set(around());
        x0 = inContent(e).pageX;
        t0 = span()[end];
        which = end;
        mode.set(e.modifiers?.shift ? 'seconds' : e.modifiers?.alt ? 'fine' : 'frames');
        dragging.set(end);
      }}
      onResponderMove={(e) => {
        const dt = tOf(inContent(e).pageX - x0) / (mode() === 'fine' ? 8 : 1);
        // from a moment both handles sit together: the drag's direction says which end it pulls out
        if (span().from === span().to && dt) which = dt < 0 ? 'from' : 'to';
        if (dragging() !== which) dragging.set(which);
        setEnd(which, snap(t0 + dt));
      }}
      onResponderRelease={done}
      onResponderTerminate={done}
      accessibilityLabel={tr('range.handle', { end: end === 'from' ? tr('timeline.from') : tr('timeline.to'), at: stamp(span()[end]) })}
      testID={`${id}-${end}`}
    >
      <View class={`${props.compact ? 'h-8' : 'h-11'} rounded-(--radius-full) bg-primary`} style={{ width: dragging() === end ? 2 : 4 }} />
    </View>
  );
  // each end's time over its handle, kept inside the card and clear of the other end's (a short stretch on a narrow
  // card pushes them apart); the one being dragged stands out, and says how it snaps
  const W = 120;
  const places = () => {
    const room = width() - W;
    let from = Math.max(0, Math.min(room, x(span().from) - (W - 12)));
    let to = Math.max(0, Math.min(room, x(span().to) - 12));
    if (!both() && to < from + W) {
      to = Math.min(room, from + W);
      from = Math.max(0, Math.min(from, to - W));
    }
    return { from, to };
  };
  const label = (end: 'from' | 'to') => {
    return (
      <View class={`absolute top-0 w-30 ${end === 'from' ? 'items-end' : 'items-start'}`} style={{ left: places()[end] }}>
        <View class={`h-6 justify-center rounded-(--radius-sm) px-(--space-2) ${dragging() === end ? 'bg-inverse-surface' : ''}`}>
          <Text
            class={`tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) ${dragging() === end ? 'text-inverse-on-surface' : 'text-muted-foreground'}`}
            testID={`${id}-${end}-time`}
          >
            {stamp(span()[end])}
          </Text>
        </View>
      </View>
    );
  };
  const both = () => span().from === span().to;
  /** A stretch of track from a to b (px): active between the handles, else inactive with the elements' time inside. */
  const seg = (a: number, b: number, active: boolean) => {
    const w = b - a;
    if (w <= 0) return null;
    const outerL = a <= 0,
      outerR = b >= width();
    const l = life();
    return (
      <View
        class={`absolute h-4 overflow-hidden ${outerL ? 'rounded-l-(--radius-sm)' : 'rounded-l-(--radius-xs)'} ${outerR ? 'rounded-r-(--radius-sm)' : 'rounded-r-(--radius-xs)'} ${active ? 'bg-primary' : 'bg-surface-container-highest'}`}
        style={{ left: a, width: w }}
      >
        {!active && l ? (
          <View class="absolute top-0 bottom-0 bg-secondary-container" style={{ left: x(l.start) - a, width: Math.max(2, x(l.end) - x(l.start)) }} />
        ) : null}
      </View>
    );
  };
  return (
    // how to drag it, on a pause over the bar rather than always in sight
    <View class={props.compact ? (props.fill ? 'relative w-full' : 'relative w-40') : 'gap-(--space-1)'} tooltip={<Hint>{tr('range.hint')}</Hint>}>
      <If when={!props.compact || dragging()}>
        <View class={props.compact ? 'absolute inset-x-0 -top-(--space-8) h-6' : 'h-6'}>
          {label('from')}
          <If when={!both()}>{label('to')}</If>
        </View>
      </If>
      <View
        class={`${props.compact && !TOUCH ? 'h-10' : 'h-11'} justify-center`}
        onLayout={bind((e) => width.set(e.bounds.size.width))}
        onStartShouldSetResponder={() => true}
        onResponderGrant={(e) => {
          const t = snap(win().lo + tOf(e.locationX));
          const { from, to } = span();
          setEnd(Math.abs(t - from) <= Math.abs(t - to) ? 'from' : 'to', t);
        }}
        accessibilityLabel={tr('range.label')}
        testID={id}
      >
        {/* M3 Expressive's range slider: the track is cut around each handle, a gap on either side of it, so an end
            sits exactly on its time. Outer ends are half its height round, the ends at a handle extra-small (radius-full beside a small corner would scale the small one to nothing); the picked elements'
            time shows inside the inactive track */}
        {seg(0, x(span().from) - GAP, false)}
        <If when={!both()}>{seg(x(span().from) + GAP, x(span().to) - GAP, true)}</If>
        {seg(x(span().to) + GAP, width(), false)}
        {handle('from')}
        {handle('to')}
      </View>
    </View>
  );
}

/** What is said about the picked part: the card at the head of the feedback panel (features/comments.tsx), so the
 * preview keeps its whole width. It says when and what, and takes thumbs, words, tags and dimensions. */
/** The card's path and elements, opened from its one-line chip. */
const pathOpen = scoped(false);
export function FeedbackCard() {
  const isSolo = computed(() => !!solo() && solo() === selection()?.layer);
  const elements = computed(() => {
    const s = selection();
    return s && (s.scope === 'range' || s.scope === 'layer') && s.layers && (s.scope === 'range' || s.layers.length > 1) ? s.layers : [];
  });
  // the innermost level, and the elements a stretch takes when that level is not already them
  const summary = computed(() => {
    const ls = levels();
    const l = ls.find((x) => x.active) ?? ls[0];
    if (!l) return '';
    const names = l.key !== 'layers' && elements().length ? ` · ${elements().join(tr('common.list_sep'))}` : '';
    return `${l.detail} ${l.label}${names}`;
  });
  return (
    <View class="gap-(--space-5)" testID="feedback-card">
      <View class="gap-(--space-4)">
        {/* what it is about, in one chip on one line beside ✕ (the time shows over the range bar below); pressed, it
            opens the whole path and every element in it */}
        <View class="flex-row items-center gap-(--space-2)">
          <Press
            onPress={() => pathOpen.set(!pathOpen())}
            selected={pathOpen()}
            class="h-8 min-w-0 flex-1 flex-row items-center gap-(--space-2) rounded-(--radius-sm) bg-secondary-container px-(--space-3) hover:bg-accent"
            accessibilityLabel={summary()}
            accessibilityState={{ expanded: pathOpen() }}
            testID="card-path"
          >
            <Text class="min-w-0 flex-1 truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-on-secondary-container">
              {summary()}
            </Text>
            <Icon name={pathOpen() ? 'chevron-up' : 'chevron-down'} size={16} tone="on-secondary-container" />
          </Press>
          <IconButton
            icon="x"
            label={selection() ? tr('shortcut.clear') : tr('rail.close')}
            size="sm"
            onPress={() => {
              selection.set(null);
              writing.set(null);
            }}
            testID="card-close"
          />
        </View>
        <If when={pathOpen()}>
          <View class="gap-(--space-3)" testID="card-path-open">
            <View class="flex-row flex-wrap items-center gap-(--space-2)">
              {levels().map((l, i) => (
                <>
                  {i ? <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">›</Text> : null}
                  <Press
                    onPress={l.go}
                    selected={l.active}
                    class="h-8 min-w-0 max-w-full flex-row items-center gap-(--space-2) rounded-(--radius-sm) px-(--space-3) hover:bg-accent selected:bg-secondary-container"
                    accessibilityLabel={`${l.detail} ${l.label}`}
                    testID={`level-${l.key}`}
                  >
                    <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">{l.detail}</Text>
                    {/* many elements' names give way here: the line below lists them all */}
                    <Text class="min-w-0 shrink truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">
                      {l.label}
                    </Text>
                  </Press>
                </>
              ))}
            </View>
            {/* what in it, by name: a stretch brushed over elements, or several picked together (a bare stretch has none) */}
            <If when={elements().length}>
              <View class="flex-row items-start gap-(--space-3) px-(--space-3)">
                <Icon name="layers" size={16} tone="muted-foreground" />
                <Text class="min-w-0 flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground" testID="feedback-elements">
                  {elements().join(tr('common.list_sep'))}
                </Text>
              </View>
            </If>
          </View>
        </If>
        <RangeBar />
        {/* looking at it and handing it on: alone on the preview, or quoted into the chat. Quoting says nothing about it,
            so it sits here, apart from what is said below */}
        <View class="flex-row flex-wrap items-center gap-(--space-3)">
          <If when={selection()?.layer}>
            <Button
              label={isSolo() ? tr('preview.see_all') : tr('preview.solo')}
              icon="scan"
              variant={isSolo() ? 'filled' : 'tonal'}
              onPress={() => {
                // the timeline and the playhead stay where they are: only the preview changes
                solo.set(isSolo() ? null : selection()!.layer!);
              }}
              testID="solo"
            />
          </If>
          <View class="flex-1" />
          <If when={composition()}>
            <Button label={tr('preview.quote_to_chat')} icon="quote" variant="outlined" onPress={() => quoteSelection(selection())} testID="card-quote" />
          </If>
        </View>
      </View>
      {/* saying something about it: the field always open, thumbs and 发表 under it; 发表 appears once there is something to post */}
      <View class="gap-(--space-4)" testID="feedback-say">
        {/* the words take a line of their own and may run to several lines; thumbs and 记下 go under them */}
        <TextField
          multiline
          value={draft()}
          onChange={draft.set}
          sendKey={sendKey()}
          onSubmit={() => void submit()}
          label={writing() === 'good' || writing() === 'bad' ? tr('preview.write_reason') : tr('preview.write_comment')}
          placeholder={
            writing() === 'good' ? tr('preview.good_placeholder') : writing() === 'bad' ? tr('preview.bad_placeholder') : tr('preview.comment_placeholder')
          }
          testID="feedback-draft"
        />
        <View class="flex-row items-center gap-(--space-3)">
          <VerdictSplit
            value={writing() === 'good' || writing() === 'bad' ? (writing() as 'good' | 'bad') : null}
            onChange={judge}
            labels={{ good: tr('common.good'), bad: tr('common.bad') }}
            testIDs={{ good: 'card-good', bad: 'card-bad' }}
          />
          <View class="flex-1" />
          <If when={canSubmit()}>
            <SplitButton
              label={AFTER[afterSaying()].button}
              icon={AFTER[afterSaying()].icon}
              onPress={() => void submit()}
              items={(Object.keys(AFTER) as AfterSaying[]).map((k) => ({ value: k, title: AFTER[k].title }))}
              value={afterSaying()}
              onChange={(v) => setAfterSaying(v as AfterSaying)}
              menuLabel={tr('after.label')}
              testID="feedback-submit"
              menuTestID="feedback-after"
            />
          </If>
        </View>
        {/* what it is (tags) and how good (dimensions, scored by dragging), always in sight; + makes either on the spot */}
        <View class="flex-row flex-wrap items-center gap-(--space-3)" testID="tags-dimensions">
          <CreateChip />
          {tagged().map((t) => (
            <Chip label={t} icon="hash" tone="primary" onRemove={() => tagged.set(tagged().filter((x) => x !== t))} testID={`tagged-${t}`} />
          ))}
          {dimensions().map((d) => (
            <DimensionChip id={d.id} name={d.name} />
          ))}
          {offeredTags().map((o) => (
            <Chip
              label={o.fresh ? tr('preview.new_tag', { tag: o.tag }) : o.tag}
              icon="hash"
              tone="raised"
              onPress={() => tag(o.tag)}
              testID={`tag-${o.tag}`}
            />
          ))}
        </View>
        {/* reusable phrases: the ones picked, then those that fit the typing */}
        <If when={picked().length || offered().length}>
          <View class="flex-row flex-wrap gap-(--space-3)" testID="phrases">
            {picked().map((id) => (
              <Chip
                label={phrases().find((p) => p.id === id)?.text ?? id}
                icon="quote"
                tone={writing() === 'good' ? 'good' : writing() === 'bad' ? 'bad' : 'raised'}
                onRemove={() => picked.set(picked().filter((x) => x !== id))}
              />
            ))}
            {offered().map((p) => (
              <Chip label={`${p.text} · ${p.uses}`} icon="plus" tone="raised" onPress={() => pick(p.id)} testID={`phrase-${p.text}`} />
            ))}
          </View>
        </If>
      </View>
    </View>
  );
}

/**
 * The + at the head of the tags and dimensions: pressed, it becomes a chip one types into, ending in a split button
 * that makes what is typed a tag (on this mark) or a dimension (for the library); Enter makes it, Escape or x leaves.
 */
export const creating = scoped(false);
export const createKind = scoped<'tag' | 'dimension'>('tag');
export const createText = scoped('');
export function CreateChip() {
  // the words first, then which it becomes: one press on 建标签 or 建维度 makes it
  const done = async (kind: 'tag' | 'dimension') => {
    if (!createText().trim()) return;
    const w = here();
    createKind.set(kind);
    await create(kind, createText());
    w.run(() => {
      createText.set('');
      creating.set(false);
    });
  };
  const close = () => {
    createText.set('');
    creating.set(false);
  };
  return (
    <>
      <If when={creating()}>
        {/* the field, the two halves and ✕ stand as tall as one another (40 px; 44 on a touch screen) */}
        <View class="flex-row items-center gap-(--space-2)" testID="create-chip">
          <View
            class={`${TOUCH ? 'h-11' : 'h-10'} w-44 flex-row items-center gap-(--space-2) rounded-(--radius-sm) bg-surface-container-highest pl-(--space-3)`}
          >
            <Icon name="plus" size={16} tone="muted-foreground" />
            <View class="flex-1">
              <TextField
                bare
                autoFocus
                value={createText()}
                onChange={createText.set}
                onSubmit={() => void done(createKind())}
                onEscape={close}
                label={tr('preview.create')}
                placeholder={createKind() === 'tag' ? tr('preview.tag_placeholder') : tr('preview.dimension_placeholder')}
                testID="create-input"
              />
            </View>
          </View>
          <View class="flex-row items-center gap-(--space-1)">
            <Button
              split
              variant="tonal"
              size={TOUCH ? 'lg' : undefined}
              label={tr('preview.make_tag')}
              onPress={() => void done('tag')}
              disabled={!createText().trim()}
              testID="create-submit"
            />
            <Button
              split="end"
              variant="tonal"
              size={TOUCH ? 'lg' : undefined}
              label={tr('preview.make_dimension')}
              onPress={() => void done('dimension')}
              disabled={!createText().trim()}
              testID="create-submit-dimension"
            />
          </View>
          <IconButton icon="x" label={tr('common.cancel')} size={TOUCH ? 'lg' : undefined} onPress={close} testID="create-cancel" />
        </View>
      </If>
      <If when={!creating()}>
        <IconButton
          icon="plus"
          label={tr('preview.create')}
          variant="tonal"
          size={TOUCH ? 'lg' : undefined}
          onPress={() => creating.set(true)}
          testID="create-open"
        />
      </If>
    </>
  );
}

/**
 * A dimension as a chip. Press and drag sideways to score it: every STEP pixels is one point, the score shows while the
 * finger moves, and it holds on release. Unscored it starts from the middle; a tap on a scored chip clears it.
 */
export const STEP = 20;
export function DimensionChip(props: { id: string; name: string }) {
  const live = signal<number | null>(null);
  let x0 = 0;
  let from = 3;
  let moved = false;
  const score = () => live() ?? scores()[props.id];
  const set = (n: number | undefined) => {
    const { [props.id]: _cur, ...rest } = scores();
    scores.set(n === undefined ? rest : { ...rest, [props.id]: n });
  };
  const end = () => {
    if (live() !== null) set(live()!);
    else if (!moved && scores()[props.id] !== undefined) set(undefined);
    live.set(null);
  };
  return (
    <View
      onStartShouldSetResponder={() => true}
      onResponderGrant={(e) => {
        x0 = inContent(e).pageX;
        from = scores()[props.id] ?? 3;
        moved = false;
      }}
      onResponderMove={(e) => {
        const dx = inContent(e).pageX - x0;
        if (!moved && Math.abs(dx) < 4) return;
        moved = true;
        live.set(Math.max(1, Math.min(5, from + Math.round(dx / STEP))));
      }}
      onResponderRelease={end}
      onResponderTerminate={end}
      accessibilityLabel={tr('preview.rate', { name: props.name, score: score() ?? tr('preview.unrated') })}
      testID={`rate-${props.id}`}
      class={`${TOUCH ? 'h-11' : 'h-8'} flex-row items-center gap-(--space-2) rounded-(--radius-sm) px-(--space-3) select-none ${
        live() !== null ? 'bg-primary' : score() !== undefined ? 'bg-primary-container' : 'bg-surface-container-highest'
      }`}
    >
      <Text
        class={`text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium ${
          live() !== null ? 'text-primary-foreground' : score() !== undefined ? 'text-on-primary-container' : 'text-foreground'
        }`}
      >
        {props.name}
      </Text>
      {/* its number, nothing until it has one; while dragging, the five steps so the next one is in sight */}
      <If when={live() !== null}>
        <View class="flex-row items-center gap-(--space-1)">
          {[1, 2, 3, 4, 5].map((n) => (
            <View class={`h-3 w-1 rounded-(--radius-full) bg-primary-foreground ${n <= (live() ?? 0) ? '' : 'opacity-30'}`} />
          ))}
        </View>
      </If>
      <If when={score() !== undefined}>
        <Text
          class={`text-(length:--type-body-medium) leading-(--type-body-medium-line) font-semibold tabular-nums ${live() !== null ? 'text-primary-foreground' : 'text-on-primary-container'}`}
          testID={`rate-${props.id}-score`}
        >
          {String(score())}
        </Text>
      </If>
    </View>
  );
}

/** Whether a tab is open: a new project has none, and its preview says so rather than show an empty stage. */
