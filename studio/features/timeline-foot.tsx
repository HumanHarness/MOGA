// The timeline panel's bottom bar (#1827), fixed under the rows as After Effects has it. Under the row headers: two
// switches that show or hide the state columns (visible, solo, lock, sound, a track's sync) and the property columns
// (3D, motion blur, parent). Under the lanes: a scrollbar over the composition's time, its thumb the stretch the lanes
// show, then zoom out, the zoom slider, zoom in and fit (timeline-view.ts).
// Design: docs/decisions/timeline.md §7.8, §7.16.
import { signal, View, type GestureResponderEvent } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { scoped } from '../scope';
import { IconButton } from '../ui/button';
import { Slider } from '../ui/scrub';
import { inContent } from '../ui/zoom';
import { GAP, headWidth } from './timeline-gap';
import { rows } from './timeline-rows';
import { fitted, fitTime, scrollTimeTo, setZoomLevel, shownLength, timeLength, viewFrom, zoomLevel, zoomTimeIn, zoomTimeOut } from './timeline-view';

/** Which switch columns the row headers show, on this device. */
export const shownColumns = scoped({ states: true, props: true });

/** The bar's height (px). */
const FOOT = 32;
/** The thumb's least width (px), so a long composition zoomed in still has one to hold. */
const THUMB_MIN = 16;

/** The scrollbar over the composition's time: the thumb is the stretch the lanes show; dragged, it scrolls them; a
 * press on the track either side of it centres the shown stretch there. */
function TimeScrollbar() {
  const track = signal(0);
  const held = signal(false);
  let x0 = 0;
  let from0 = 0;
  const per = () => timeLength() / Math.max(1, track());
  const thumbW = () => Math.max(THUMB_MIN, (shownLength() / timeLength()) * track());
  // the thumb's left, kept inside the track however small the stretch shown
  const thumbX = () => (viewFrom() / Math.max(1e-9, timeLength() - shownLength())) * Math.max(0, track() - thumbW()) || 0;
  return (
    <View
      class="relative h-3 flex-1 rounded-(--radius-full) bg-surface-container"
      onLayout={(e) => track.set(e.bounds.size.width)}
      onStartShouldSetResponder={() => !fitted()}
      onResponderGrant={(e: GestureResponderEvent) => {
        held.set(true);
        const lx = e.locationX;
        // on the track beside the thumb: the shown stretch centred there, and the drag goes on from it
        if (lx < thumbX() || lx > thumbX() + thumbW()) scrollTimeTo(lx * per() - shownLength() / 2);
        x0 = inContent(e).pageX;
        from0 = viewFrom();
      }}
      onResponderMove={(e: GestureResponderEvent) => {
        const room = Math.max(1, track() - thumbW());
        scrollTimeTo(from0 + ((inContent(e).pageX - x0) / room) * (timeLength() - shownLength()));
      }}
      onResponderRelease={() => held.set(false)}
      onResponderTerminate={() => held.set(false)}
      accessibilityLabel={tr('timeline.time_scroll')}
      testID="timeline-time-scroll"
    >
      <If when={!fitted()}>
        <View
          class={`absolute top-0 bottom-0 rounded-(--radius-full) ${held() ? 'bg-primary' : 'bg-outline hover:bg-primary/70'}`}
          style={{ left: thumbX(), width: thumbW(), pointerEvents: 'none' }}
          testID="timeline-time-thumb"
        />
      </If>
    </View>
  );
}

/** The bar along the panel's bottom: the column switches under the row headers, the scrollbar and the zoom under the
 * lanes. */
export function TimelineFoot() {
  const cols = () => shownColumns();
  const tsx = () => rows()?.rows.some((r) => !!r.tsx) ?? false;
  return (
    <View class="flex-row items-center pt-(--space-1)" style={{ height: FOOT }} testID="timeline-foot">
      <View class="flex-row items-center gap-(--space-1)" style={{ width: headWidth() }}>
        <IconButton
          icon="eye"
          label={cols().states ? tr('timeline.columns_states_hide') : tr('timeline.columns_states_show')}
          size="sm"
          selected={cols().states}
          onPress={() => shownColumns.set({ ...cols(), states: !cols().states })}
          testID="timeline-columns-states"
        />
        <If when={tsx()}>
          <IconButton
            icon="box"
            label={cols().props ? tr('timeline.columns_props_hide') : tr('timeline.columns_props_show')}
            size="sm"
            selected={cols().props}
            onPress={() => shownColumns.set({ ...cols(), props: !cols().props })}
            testID="timeline-columns-props"
          />
        </If>
      </View>
      <View style={{ width: GAP }} />
      <View class="flex-1 flex-row items-center gap-(--space-2)">
        <TimeScrollbar />
        <View class="flex-row items-center">
          <IconButton icon="zoom-out" label={tr('timeline.zoom_out')} size="sm" onPress={zoomTimeOut} disabled={fitted()} testID="timeline-zoom-out" />
          <View style={{ width: 112 }}>
            <Slider value={zoomLevel()} min={0} max={1} step={0.001} onChange={setZoomLevel} label={tr('timeline.zoom')} size="sm" testID="timeline-zoom" />
          </View>
          <IconButton icon="zoom-in" label={tr('timeline.zoom_in')} size="sm" onPress={zoomTimeIn} disabled={zoomLevel() >= 1} testID="timeline-zoom-in" />
          <IconButton icon="maximize" label={tr('timeline.zoom_fit')} size="sm" onPress={fitTime} disabled={fitted()} testID="timeline-zoom-fit" />
        </View>
      </View>
    </View>
  );
}
