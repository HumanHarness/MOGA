// The gap between the timeline panel's row headers and its lanes (timeline-panel.tsx): dragged sideways, it sizes the
// headers, kept per device.
import { signal, View, type GestureResponderEvent } from 'nsh';
import { scoped } from '../scope';
import { DIVIDER } from '../ui/cursors';
import { inContent } from '../ui/zoom';

/** The gap between the row headers and the lanes, dragged to size the headers. */
export const GAP = 8;
const HEAD_MIN = 232;
const HEAD_MAX = 520;
/** How wide the row headers are, on this device. */
export const headWidth = scoped(352);

/** The gap between the row headers and the lanes: dragged sideways, it sizes the headers. */
export function HeaderGap() {
  let x0 = 0;
  let w0 = 0;
  const held = signal(false);
  return (
    <View
      class={`rounded-(--radius-xs) ${held() ? 'bg-surface-container-highest' : 'hover:bg-surface-container-high'}`}
      style={{ width: GAP, cursor: DIVIDER }}
      onStartShouldSetResponder={() => true}
      onResponderGrant={(e: GestureResponderEvent) => {
        x0 = inContent(e).pageX;
        w0 = headWidth();
        held.set(true);
      }}
      onResponderMove={(e: GestureResponderEvent) => headWidth.set(Math.max(HEAD_MIN, Math.min(HEAD_MAX, w0 + inContent(e).pageX - x0)))}
      onResponderRelease={() => held.set(false)}
      onResponderTerminate={() => held.set(false)}
      testID="timeline-gap"
    />
  );
}
