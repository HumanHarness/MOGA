// The curve area under the timeline's lanes: one curve panel (curve-area.tsx) per value of the keyframes picked when
// the floating toolbar's 曲线 was pressed, stacked, each with its element's and value's names and a close in its head. Their time runs
// with the lanes point for point (the same left edge and width, the whole composition), so a keyframe's point on a
// plot sits under its diamond on the lane. Each writes to its own element (set_param on it), whatever is picked in the
// preview. A value that loses its move, or an element that goes, drops out; with none left the area shuts.
// Design: docs/decisions/timeline.md#keyframe-rows (floating toolbar).
import { computed, Scroll, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { here, scoped, type Win } from '../scope';
import { playhead, timelineComposition } from '../store';
import { CurvePanel } from './curve-area';
import type { CurveSource } from './curve-source';
import { keyParams, rows } from './timeline-rows';

/** The values the area shows, in order; empty: shut. */
export const laneCurves = scoped<readonly { element: string; name: string }[]>([]);
/** Each plot's height: lower than the preview's, so a few fit under the lanes, and never under PLOT_MIN. */
const PLOT_H = 132;
const PLOT_MIN = 80;
/** A panel's row of controls, over its plot. */
const HEAD_H = 48;

/** The source of one panel: element `element`'s value `name`, on the lanes' time from `left`, `width` points wide. */
function laneSource(
  element: string,
  name: string,
  lane: { left: () => number; width: () => number; length: () => number; room: () => number },
  w: Win,
): CurveSource {
  const cur = computed(() => {
    const p = keyParams()[element];
    const x = p?.params.find((q) => q.name === name);
    return p && x?.stops && x.stops.length > 1 ? { p: { ...p, keys: p.keys ?? [] }, x, key: `${element}#${name}` } : null;
  });
  const whole = () => ({ from: 0, to: lane.length() });
  return {
    cur,
    target: () => {
      const c = timelineComposition();
      return c ? { composition: c, layer: element } : null;
    },
    tuned: () => undefined,
    track: () => ({ x: lane.left(), w: lane.width() }),
    view: whole,
    full: whole,
    // the lanes show the whole composition and do not zoom, so neither does the plot's time
    setView: () => {},
    seek: (t) => playhead.set(t),
    // as tall as the room under the lanes lets one panel be, within a least and a most
    height: () => Math.round(Math.max(PLOT_MIN, Math.min(PLOT_H, lane.room() - HEAD_H))),
    grip: false,
    title: () => {
      const r = rows()?.rows.find((x) => x.id === element);
      const x = keyParams()[element]?.params.find((q) => q.name === name);
      return tr('timeline.curve_of', { layer: r?.name ?? r?.label ?? element, value: x?.label ?? name });
    },
    close: {
      label: tr('timeline.curves_close'),
      testID: `timeline-curve-close-${element}-${name}`,
      run: () => w.run(() => laneCurves.set(laneCurves().filter((c) => c.element !== element || c.name !== name))),
    },
  };
}

/** The stacked panels, under the lanes. `left` and `width` are where the lanes run on the panel, `length` the seconds
 * they span, `room` how tall the area may grow before the stack scrolls (the lanes keep the rest). */
export function LaneCurves(props: { left: () => number; width: () => number; length: () => number; room: () => number }) {
  const w = here();
  // only values still there: an element removed or a value left with one keyframe drops out
  const shown = () =>
    laneCurves().filter((c) => {
      const stops = keyParams()[c.element]?.params.find((x) => x.name === c.name)?.stops;
      return !!stops && stops.length > 1;
    });
  return (
    <If when={shown().length > 0}>
      <View class="pt-(--space-1)" testID="timeline-curves">
        <Scroll style={{ maxHeight: props.room() }}>
          <View class="gap-(--space-2)">
            <Each of={shown()} key={(c) => `${c.element}#${c.name}`}>
              {(c) => (
                <View testID={`timeline-curve-${c().element}-${c().name}`}>
                  <CurvePanel src={laneSource(c().element, c().name, props, w)} />
                </View>
              )}
            </Each>
          </View>
        </Scroll>
      </View>
    </If>
  );
}
