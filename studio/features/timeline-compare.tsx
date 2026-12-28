// The timeline panel while its tab compares two versions (docs/decisions/timeline.md#compare): the rows of the version
// after the change, with what it removed at its old place, each changed layer or clip marked with what happened to it
// and where it was. Nothing here edits: the panel's own lanes and headers, which do, are not drawn. Its state is
// compare-timeline.ts, its header timeline-compare-header.tsx.
import {
  Canvas,
  Scroll,
  Text,
  untracked,
  View,
  type GestureResponderEvent,
  type JSX,
  type PinchEvent,
  type ScrollRef,
  type ViewRef,
  type WheelEvent,
} from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import type { RowClip } from '../../core/timeline-edit-rpc.ts';
import { valueOf } from '../../core/tsx-values.ts';
import { bind } from '../scope';
import { playhead } from '../store';
import { IconButton } from '../ui/button';
import { Icon } from '../ui/icon';
import { LOOK, type Look } from '../ui/labels';
import { MiddleText } from '../ui/middle-text';
import { Empty } from '../ui/surface';
import { inContent } from '../ui/zoom';
import { layerName } from './labels';
import { markSpan, oldSpan, type Mark, type MarkField, type MarkRow, type Span } from './compare-marks';
import { askedRows, compareState, laneRows, contentShifts, marked, readCompared, shifts } from './compare-rows';
import { compareShown, drawing, hiddenKinds, inOrder, laidRows, look, looked, onlyChanges, openInside, openValues, toggled } from './compare-timeline';
import { fieldName, fieldText, KIND_ICON, KIND_LOOK, kindName, seconds, stampOf, wordsOf } from './compare-mark-words';
import { target } from './diff-status';
import { diffHovered } from './element-hover';
import { revertUnits, takenBack } from './element-revert';
import { seek } from './feedback';
import { openCompare } from './review';
import { LaneTrack } from './timeline-folder';
import { GAP, HeaderGap, headWidth } from './timeline-gap';
import { hatch } from './timeline-hold';
import { iconOfClip, iconOfRow, labelOfClip, lookOfRow } from './timeline-looks';
import { TimeRuler } from './timeline-ruler';
import { PastEndBand } from './timeline-range';
import { TREE_STEP } from './timeline-tree';
import { TimelineFoot } from './timeline-foot';
import { lanesRoom, pps, scrollPx, scrollTimeBy, shownLength, timeLength, timeWheel, viewFrom, zoomBy } from './timeline-view';

/** A clip's height, a row's with one, how far one sits down under the rail of its old place, and a row's with the
 * version before over the version after (px). */
const CLIP = 28;
const ROW = 32;
const RAIL = 6;
const RAIL_ROW = 40;
const TWO = 56;
const HALF = 24;
/** What a value row takes (px). */
const VALUE = 28;
/** A bar's least width, and one's that says what is gone, which may take no time once a cut is closed (px). */
const LEAST = 3;
const GONE = 24;

const x = (t: number) => t * pps();
const placed = (s: Span, least = LEAST) => ({ left: x(s.start), width: Math.max(least, x(s.end) - x(s.start) - 1) });
export function ComparePane() {
  const width = () => x(timeLength());
  const inView = (t: number) => t >= viewFrom() && t <= viewFrom() + shownLength();
  const wheel = (e: WheelEvent) => {
    const m = timeWheel(e);
    if (!m) return;
    if ('zoom' in m) zoomBy(m.zoom, Math.max(0, Math.min(lanesRoom(), e.position.x - headWidth() - GAP)));
    else scrollTimeBy(m.scroll);
  };
  return (
    <>
      <Each of={[askedRows()]} key={(k: string) => k}>
        {(key: () => string) => {
          void readCompared(untracked(key));
          return null;
        }}
      </Each>
      <If
        when={compareState() === 'ready'}
        else={<Empty icon="git-compare" title={compareState() === 'failed' ? tr('compare.failed') : tr('common.loading')} body="" />}
      >
        <View class="flex-1 px-(--space-2) py-(--space-1)" testID="timeline-compare">
          <View class="flex-row items-stretch pb-(--space-1)">
            <View style={{ width: headWidth() + GAP }} />
            <TimeRuler length={timeLength} fps={() => laneRows()?.fps ?? 30} width={width} x={x} scroll={scrollPx} bar={<ChangeStrip />} />
          </View>
          <View
            class="flex-1"
            onWheel={bind(wheel)}
            onPinch={bind((e: PinchEvent) => zoomBy(1 + e.delta, e.position.x - headWidth() - GAP))}
            onMouseLeave={() => diffHovered.set(null)}
          >
            <View class="absolute top-0 bottom-0 left-0 rounded-(--radius-sm) bg-surface-container" style={{ width: headWidth(), pointerEvents: 'none' }} />
            <Scroll
              class="flex-1"
              ref={bind((r: ScrollRef) => (laidRows().view = r))}
              onScroll={bind((e) => (laidRows().offset = e.offset.y))}
              testID="timeline-compare-scroll"
            >
              <View class="flex-row">
                <View style={{ width: headWidth() }}>
                  <Each of={compareShown().rows} key={rowId}>
                    {(row: () => MarkRow) => <RowHead row={row()} />}
                  </Each>
                  <LeftOut />
                </View>
                <HeaderGap />
                <View class="flex-1 overflow-hidden" onLayout={(e) => lanesRoom.set(e.bounds.size.width)}>
                  <View class="relative" style={{ width: width(), marginLeft: -scrollPx() }} testID="timeline-compare-lanes">
                    <Each of={compareShown().rows} key={rowId}>
                      {(row: () => MarkRow) => <RowLane row={row()} />}
                    </Each>
                    <ShiftBands />
                    <PastEndBand x={x} testID="timeline-compare-past-end" />
                  </View>
                </View>
              </View>
            </Scroll>
            <If when={inView(playhead())}>
              <View
                class="absolute top-0 bottom-0 w-px bg-primary"
                style={{ left: headWidth() + GAP + x(playhead()) - scrollPx(), pointerEvents: 'none' }}
                testID="timeline-compare-playhead"
              />
            </If>
          </View>
          <TimelineFoot columns={false} />
        </View>
      </If>
    </>
  );
}

const rowId = (r: MarkRow) => r.row.id;
const isTrack = (r: MarkRow) => !r.row.layer;

/** Where the shifts are on the clock after the change. */
const shiftPlaces = () => {
  let sum = 0;
  return shifts().map((s) => {
    const at = s.at + sum;
    sum += s.by;
    return { at, by: s.by };
  });
};
/** Time put in as a band down the lanes, time cut out as a line. */
function ShiftBands() {
  return (
    <>
      {shiftPlaces().map((s) => (
        <View
          class={`absolute top-0 bottom-0 ${s.by > 0 ? 'bg-label-green/12' : 'w-0.5 bg-label-red'}`}
          style={{ left: x(s.at), ...(s.by > 0 ? { width: x(s.by) } : {}), pointerEvents: 'none' }}
          testID={s.by > 0 ? 'timeline-compare-inserted' : 'timeline-compare-cut'}
        />
      ))}
    </>
  );
}

/** Under the ruler: where the changes are, each in its kind's colour, pressed to look at it; and what time was put in
 * or cut out. */
function ChangeStrip() {
  return (
    <View class="relative" style={{ height: shifts().length ? 26 : 10 }} accessibilityLabel={tr('compare.strip')} testID="timeline-compare-strip">
      {inOrder().map((m) => (
        <Press
          class={`absolute top-0 h-2 rounded-(--radius-full) ${LOOK[KIND_LOOK[m.kind!]!].solid} ${looked() === m.id ? '' : 'opacity-70 hover:opacity-100'}`}
          style={placed(markSpan(m, contentShifts()), 6)}
          onPress={() => look(m)}
          accessibilityLabel={sayMark(m)}
          testID={`timeline-compare-strip-${m.id}`}
        />
      ))}
      {shiftPlaces().map((s) => (
        <View
          class={`absolute rounded-(--radius-xs) px-(--space-1) ${s.by > 0 ? 'bg-label-green-container' : 'bg-label-red-container'}`}
          style={{ left: x(s.at), top: 10, pointerEvents: 'none' }}
        >
          <Text
            class={`tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) font-medium ${s.by > 0 ? 'text-on-label-green-container' : 'text-on-label-red-container'}`}
          >
            {s.by > 0 ? tr('compare.inserted', { by: seconds(s.by) }) : tr('compare.cut', { by: seconds(-s.by) })}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** What only 只看改动 leaves out of a layer composition, pressed to show it all. */
function LeftOut() {
  return (
    <If when={compareShown().left}>
      {(n) => (
        <Press
          class="h-8 flex-row items-center gap-(--space-2) rounded-(--radius-sm) px-(--space-3) hover:bg-surface-container-high"
          onPress={() => onlyChanges.set(false)}
          testID="timeline-compare-left-out"
        >
          <Icon name="chevron-down" size={14} tone="muted-foreground" />
          <Text class="tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">
            {tr('compare.left_out', { n: n() })}
          </Text>
        </Press>
      )}
    </If>
  );
}

const nameOf = (c: RowClip) => c.name ?? layerName(c.element);
const clipOf = (m: Mark) => (m.after ?? m.before)!.clip;
const sayMark = (m: Mark) => [nameOf(clipOf(m)), ...(m.kind ? [kindName(m.kind)] : []), ...wordsOf(m, trackName)].join(', ');
const trackName = (id: string) => {
  const r = marked().find((y) => y.row.id === id)?.row;
  return r?.name ?? r?.label ?? id;
};

// ---- how a row is laid out
/** Its old places are drawn: what moved, or is gone from a track or went to another. */
const railed = (r: MarkRow) => r.marks.filter((m) => m.before?.row === r.row.id && (m.moved || (isTrack(r) && (!m.after || m.from !== undefined))));
const shownKind = (m: Mark) => (m.kind && !(m.kind === 'follows' && hiddenKinds().has('follows')) ? m.kind : undefined);
/** Before over after in two lanes: a track always, a layer only when something happened to it. */
const inTwo = (r: MarkRow) => drawing() === 'two' && (isTrack(r) || !!shownKind(r.marks[0]!));
const heightOf = (r: MarkRow) => (inTwo(r) ? TWO : railed(r).length ? RAIL_ROW : ROW);
/** The row a mark is on: a clip that went to another track is on that one, though its old place is drawn on the first. */
const homeOf = (m: Mark) => (m.after ?? m.before)!.row;
/** The mark a row's chevron and 撤回此改动 are about: a layer's own, a track's the one looked at. */
const markFor = (r: MarkRow) => (isTrack(r) ? r.marks.find((m) => m.id === looked() && homeOf(m) === r.row.id) : r.marks[0]);
const valuesOf = (r: MarkRow) => {
  const m = markFor(r);
  return m && openValues().has(m.id) ? m.fields : [];
};
const lookedAt = (r: MarkRow) => markFor(r)?.id === looked() && looked() !== null;

/** Its kind's icon on its colour, over the layer's own. */
function Badge(props: { mark: Mark }) {
  return (
    <If when={shownKind(props.mark)}>
      {(k) => (
        <View
          class={`h-4 w-4 shrink-0 items-center justify-center rounded-(--radius-full) ${k() === 'follows' ? 'bg-muted-foreground' : LOOK[KIND_LOOK[k()]!].solid}`}
          testID={`timeline-compare-badge-${props.mark.id}-${k()}`}
        >
          <Icon name={KIND_ICON[k()]} size={10} tone="background" />
        </View>
      )}
    </If>
  );
}

function RowHead(props: { row: MarkRow }) {
  const r = () => props.row;
  const track = untracked(() => isTrack(props.row));
  const mark = () => markFor(r());
  const m0 = () => r().marks[0]!;
  const gone = () => !track && !m0().after;
  const inside = () => !track && marked().some((y) => y.row.layer?.group === r().row.id);
  const canOpen = () => !!mark()?.fields.length;
  const values = () => openValues().has(mark()?.id ?? '');
  const nested = () => mark()?.nested;
  const press = () => {
    if (!track) return look(m0());
    const first = r().marks.find((m) => m.kind && m.kind !== 'follows') ?? r().marks[0];
    if (first) look(first);
  };
  return (
    <View ref={bind((v: ViewRef | null) => (v ? laidRows().rows.set(rowId(untracked(r)), v) : laidRows().rows.delete(rowId(untracked(r)))))}>
      <View
        class={`flex-row items-center gap-(--space-1) rounded-(--radius-sm) pr-(--space-1) ${lookedAt(r()) ? 'bg-secondary-container' : 'hover:bg-surface-container-high'}`}
        style={{ height: heightOf(r()), paddingLeft: r().depth * TREE_STEP }}
        onMouseEnter={() => !track && diffHovered.set(r().row.id)}
        testID={`timeline-compare-row-${r().row.id}`}
      >
        <If
          when={canOpen()}
          else={
            <If when={inside() && !onlyChanges()} else={<View class="h-8 w-8" />}>
              <IconButton
                icon={openInside().has(r().row.id) ? 'chevron-down' : 'chevron-right'}
                label={openInside().has(r().row.id) ? tr('compare.close_rows') : tr('compare.open_rows')}
                size="sm"
                onPress={() => openInside.set(toggled(openInside(), r().row.id))}
                testID={`timeline-compare-inside-${r().row.id}`}
              />
            </If>
          }
        >
          <IconButton
            icon={values() ? 'chevron-down' : 'chevron-right'}
            label={values() ? tr('timeline.close_values') : tr('timeline.open_values')}
            size="sm"
            onPress={() => openValues.set(toggled(openValues(), mark()!.id))}
            testID={`timeline-compare-open-${r().row.id}`}
          />
        </If>
        <If when={inTwo(r())}>
          <View class="w-8 self-stretch justify-around">
            {[tr('compare.side_before'), tr('compare.side_after')].map((side) => (
              <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">{side}</Text>
            ))}
          </View>
        </If>
        <Press
          class="min-w-0 flex-1 flex-row items-center gap-(--space-2) self-stretch"
          onPress={press}
          accessibilityLabel={track ? trackName(r().row.id) : sayMark(m0())}
          testID={`timeline-compare-name-${r().row.id}`}
        >
          <If
            when={!track}
            else={
              <View class="h-5 min-w-6 items-center justify-center rounded-(--radius-xs) bg-surface-container-highest px-(--space-1)">
                <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-semibold text-foreground">{r().row.label}</Text>
              </View>
            }
          >
            <Badge mark={m0()} />
            <Icon name={iconOfRow(r().row)} size={16} tone={lookOfRow(r().row).ink} />
          </If>
          <View class="min-w-0 flex-1 flex-row">
            <MiddleText
              text={track ? (r().row.name ?? tr('timeline.track_untitled')) : (r().row.name ?? r().row.label)}
              class={`text-(length:--type-label-large) leading-(--type-label-large-line) ${gone() ? 'line-through text-muted-foreground' : !track && !shownKind(m0()) ? 'text-muted-foreground' : 'text-foreground'}`}
            />
          </View>
        </Press>
        <If when={nested()}>
          {(name) => (
            <IconButton
              icon="external-link"
              label={tr('compare.open_inside')}
              size="sm"
              onPress={() => {
                const t = target()!;
                openCompare({ from: t.from, to: t.to, title: t.title, composition: name(), ...(t.turn ? { turn: t.turn } : {}) });
              }}
              testID={`timeline-compare-nested-${mark()!.id}`}
            />
          )}
        </If>
        <If when={mark()?.units.length && mark()!.kind !== 'follows' ? mark() : null}>{(m) => <TakeBack mark={m()} />}</If>
      </View>
      {valuesOf(r()).map((f) => (
        <ValueHead field={f} />
      ))}
    </View>
  );
}

/** 撤回此改动 at a changed row's end, or 已撤回. */
function TakeBack(props: { mark: Mark }) {
  const name = () => nameOf(clipOf(props.mark));
  return (
    <If
      when={takenBack(props.mark.units)}
      else={
        <IconButton
          icon="undo-2"
          label={tr('review.revert_element_to', { name: name() })}
          hint={tr('review.revert_element')}
          size="sm"
          onPress={() => revertUnits(props.mark.units)}
          testID={`timeline-compare-revert-${props.mark.id}`}
        />
      }
    >
      <View class="flex-row items-center gap-(--space-1) px-(--space-2)" testID={`timeline-compare-reverted-${props.mark.id}`}>
        <Icon name="check" size={14} tone="muted-foreground" />
        <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">{tr('review.reverted')}</Text>
      </View>
    </If>
  );
}

function ValueHead(props: { field: MarkField }) {
  const small = 'min-w-0 shrink truncate tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line)';
  const side = (v: string | undefined, was: boolean): JSX.Element => {
    const color = /^"(#[0-9a-fA-F]{3,8})"$/.exec(v ?? '')?.[1];
    return color ? (
      <View class="h-4 w-4 shrink-0 rounded-(--radius-xs)" style={{ backgroundColor: color }} accessibilityLabel={color} />
    ) : (
      <Text class={`${small} ${was ? 'text-muted-foreground line-through' : 'text-foreground'}`}>{fieldText(v)}</Text>
    );
  };
  return (
    <View
      class="flex-row items-center gap-(--space-2) pr-(--space-2) pl-(--space-8)"
      style={{ height: VALUE }}
      testID={`timeline-compare-value-${props.field.attr}`}
    >
      <Text class={`${small} shrink-0 text-muted-foreground`}>{fieldName(props.field)}</Text>
      <View class="flex-1" />
      {side(props.field.before, true)}
      <Icon name="arrow-right" size={12} tone="muted-foreground" />
      {side(props.field.after, false)}
    </View>
  );
}

// ---- the lanes
function RowLane(props: { row: MarkRow }) {
  const r = () => props.row;
  const id = untracked(() => props.row.row.id);
  const track = untracked(() => isTrack(props.row));
  const top = () => (inTwo(r()) ? TWO - HALF - 2 : railed(r()).length ? RAIL_ROW - CLIP - 2 : (ROW - CLIP) / 2);
  const height = () => (inTwo(r()) ? HALF : CLIP);
  let x0 = 0;
  let t0 = 0;
  return (
    <View testID={`timeline-compare-lane-${id}`}>
      <View
        class="relative"
        style={{ height: heightOf(r()) }}
        // time follows a press or a drag on a lane's empty space, as on the ruler
        onStartShouldSetResponder={() => true}
        onResponderGrant={(e: GestureResponderEvent) => {
          x0 = inContent(e).pageX;
          t0 = e.locationX / pps();
          seek(t0);
        }}
        onResponderMove={(e: GestureResponderEvent) => seek(Math.min(timeLength(), t0 + (inContent(e).pageX - x0) / pps()))}
      >
        <LaneTrack />
        <If
          when={inTwo(r())}
          else={railed(r()).map((m) => (
            <Rail mark={m} />
          ))}
        >
          {r()
            .marks.filter((m) => m.before?.row === id)
            .map((m) => (
              <Bar mark={m} row={r()} side="before" top={2} height={HALF} />
            ))}
        </If>
        {r()
          .marks.filter((m) => m.after?.row === id)
          .map((m) => (
            <Bar mark={m} row={r()} side="after" top={top()} height={height()} />
          ))}
        {/* a removed layer's bar at its old place: a track says so with the rail alone */}
        <If when={!track && !inTwo(r()) && !r().marks[0]!.after}>
          <Bar mark={r().marks[0]!} row={r()} side="before" top={top()} height={height()} />
        </If>
      </View>
      {valuesOf(r()).map((f) => (
        <ValueLane field={f} mark={markFor(r())!} />
      ))}
    </View>
  );
}

/** Where it was, a thin bar over where it is. */
function Rail(props: { mark: Mark }) {
  const was = () => oldSpan(props.mark, contentShifts())!;
  const c = () => props.mark.before!.clip;
  const gone = () => !props.mark.after;
  return (
    <Press
      class={`absolute rounded-(--radius-full) ${gone() ? 'bg-label-red' : 'bg-muted-foreground/60'} hover:opacity-80`}
      style={{ top: 2, height: RAIL, ...placed(was(), gone() ? GONE : LEAST) }}
      onPress={() => look(props.mark)}
      accessibilityLabel={gone() ? sayMark(props.mark) : tr('compare.was_at', { name: nameOf(c()), from: stampOf(c().start), to: stampOf(c().end) })}
      testID={`timeline-compare-rail-${props.mark.id}`}
    />
  );
}

function Bar(props: { mark: Mark; row: MarkRow; side: 'before' | 'after'; top: number; height: number }) {
  const m = () => props.mark;
  const old = () => props.side === 'before';
  const gone = () => old() && !m().after;
  const c = () => (old() ? m().before! : m().after!).clip;
  const span = () => (old() ? oldSpan(m(), contentShifts())! : { start: c().start, end: c().end });
  const color = (): Look => (gone() ? LOOK.red : isTrack(props.row) ? LOOK[labelOfClip(c())] : lookOfRow(props.row.row));
  const picked = () => looked() === m().id;
  // on a track what the filter leaves out stays, dimmed, as a search has it; a kind left out by its count too
  const dim = () => {
    const k = m().kind;
    const left = !!k && hiddenKinds().has(k);
    return isTrack(props.row) ? (onlyChanges() && (!k || left)) || (left && k !== 'follows') : false;
  };
  const words = () => (old() && !gone() ? '' : wordsOf(m(), trackName).join(' · '));
  const ink = () => (picked() && !old() ? 'text-background' : color().on);
  return (
    <View
      class={`absolute overflow-hidden rounded-(--radius-xs) ${picked() && !old() ? color().solid : old() && !gone() ? color().pale : color().fillSoft} ${dim() ? 'opacity-40' : ''}`}
      style={{ top: props.top, height: props.height, ...placed(span(), gone() ? GONE : LEAST) }}
      onMouseEnter={() => diffHovered.set(m().id)}
      testID={`timeline-compare-${props.side}-${m().id}`}
    >
      <If when={gone()}>
        <Canvas class="absolute inset-0" draw={(cx, size) => hatch(cx, size.width, size.height, 'label-red')} />
      </If>
      <Press
        class="absolute inset-0 flex-row items-center gap-(--space-1) px-(--space-1)"
        onPress={() => look(m())}
        accessibilityLabel={old() && !gone() ? tr('compare.was_at', { name: nameOf(c()), from: stampOf(c().start), to: stampOf(c().end) }) : sayMark(m())}
        tooltip={<Text class="text-(length:--type-body-small) text-inverse-on-surface">{[nameOf(c()), words()].filter(Boolean).join(': ')}</Text>}
        testID={`timeline-compare-press-${props.side}-${m().id}`}
      >
        {/* one that starts left of the stretch shown keeps its name at the lanes' left edge */}
        <View style={{ width: Math.max(0, Math.min(scrollPx() - x(span().start), x(span().end) - x(span().start) - 64)) }} />
        <If when={!old() || gone()}>
          <Badge mark={m()} />
        </If>
        <If when={!shownKind(m()) || (old() && !gone())}>
          <Icon name={isTrack(props.row) ? iconOfClip(c()) : iconOfRow(props.row.row)} size={14} tone={picked() && !old() ? 'background' : color().onTone} />
        </If>
        <Text class={`shrink-0 text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium ${ink()} ${gone() ? 'line-through' : ''}`}>
          {nameOf(c())}
        </Text>
        <Text class={`min-w-0 shrink truncate tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) ${ink()}`}>{words()}</Text>
      </Press>
    </View>
  );
}

/** A value's keyframes on both sides: hollow where they were, solid where they are. */
function ValueLane(props: { field: MarkField; mark: Mark }) {
  const keys = (src: string | undefined) => {
    const v = src === undefined ? null : valueOf(src, laneRows()?.fps ?? 30);
    return v?.kind === 'keys' ? v.stops : [];
  };
  const from = (side: 'before' | 'after') => (side === 'before' ? (oldSpan(props.mark, contentShifts())?.start ?? 0) : (props.mark.after?.clip.start ?? 0));
  const row = (side: 'before' | 'after', top: number) =>
    keys(props.field[side]).map((k) => (
      <View
        class="absolute"
        style={{ left: x(from(side) + k.at) - 6, top, pointerEvents: 'none' }}
        accessibilityLabel={`${side === 'before' ? tr('compare.before') : tr('compare.after')} ${stampOf(from(side) + k.at)} ${String(k.value)}`}
        testID={`timeline-compare-key-${side}`}
      >
        <Icon name={side === 'before' ? 'diamond' : 'diamond-filled'} size={12} tone={side === 'before' ? 'muted-foreground' : 'primary'} />
      </View>
    ));
  return (
    <View class="relative" style={{ height: VALUE }}>
      {row('before', 1)}
      {row('after', 14)}
    </View>
  );
}
