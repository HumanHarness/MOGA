// A split text's units over the preview's frame (docs/decisions/text-animators.md §5): while a picked text's 逐字动画
// group shows on the timeline, or one of its unit keyframes is picked, each unit's box as the engine drew it at the
// playhead (PreviewBox `units`), a faint tint with its place in the order the units start, the ones moving now a
// stronger tint of the primary colour. The DOM stage says no units, so nothing is drawn over it.
import { computed, Text, View } from 'nsh';
import { boundsOf } from '../../core/preview-boxes.ts';
import { isUnitValue, unitMarks } from '../../core/text-animator.ts';
import { playhead, selection } from '../store';
import { picksOf } from './feedback';
import { keyOf } from './key-pick';
import { keyPicked } from './key-picked';
import { keyParams, opened } from './timeline-rows';
import type { FollowedBox } from './stage-follow';
import { animatorFrom } from './units-header';

/** Whether a text's units are being worked on: its layer open with its animator listed, or a unit keyframe of it picked. */
function working(layer: string) {
  if (opened()[layer] && animatorFrom(keyParams()[layer])?.split) return true;
  for (const id of keyPicked()) {
    const k = keyOf(id);
    if (k.element === layer && isUnitValue(k.name)) return true;
  }
  return false;
}

/** How far above its box a unit's number sits (px). */
const LABEL = 14;

export function UnitsOnStage(props: { boxes: FollowedBox[] | null; k: number }) {
  const shown = computed(() => {
    const picks = picksOf(selection());
    return (props.boxes ?? []).flatMap((b) => {
      const quads = b.frame?.units ?? b.units;
      if (!quads?.length || !picks.some((p) => p.layer === b.layer) || !working(b.layer)) return [];
      const a = animatorFrom(keyParams()[b.layer]);
      const marks = a ? unitMarks(a.delays, a.times, a.start, playhead()) : [];
      return [{ layer: b.layer, units: quads.map((q, i) => ({ r: boundsOf([q]), order: marks[i]?.order ?? i + 1, moving: !!marks[i]?.moving })) }];
    });
  });
  return (
    <>
      {shown().map((t) =>
        t.units.map((u, i) => (
          <View
            class={`absolute rounded-(--radius-xs) ${u.moving ? 'bg-primary/30' : 'bg-primary/10'}`}
            style={{
              left: u.r.x0 * props.k,
              top: u.r.y0 * props.k,
              width: (u.r.x1 - u.r.x0) * props.k,
              height: (u.r.y1 - u.r.y0) * props.k,
              pointerEvents: 'none',
            }}
            testID={`stage-unit-${t.layer}-${i}`}
          >
            <Text
              style={{ top: -LABEL }}
              class={`absolute left-0 text-(length:--type-label-small) leading-(--type-label-small-line) tabular-nums ${u.moving ? 'text-primary' : 'text-primary/60'}`}
            >
              {String(u.order)}
            </Text>
          </View>
        )),
      )}
    </>
  );
}
