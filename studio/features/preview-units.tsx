// A split text's units over the preview's frame (docs/decisions/text-animators.md §5): while a picked text's 逐字动画
// group shows on the timeline, or one of its unit keyframes is picked, each unit's box as the engine drew it at the
// playhead (PreviewBox `units`): a thin edge with its place in the order the units start on a chip under it, the ones
// moving now in solid primary. Edges and chips are what a picked box is drawn with, so they read on any frame. The DOM stage says no units, so nothing is drawn over it.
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
import { Edge } from '../ui/pick-box';

/** Whether a text's units are being worked on: its layer open with its animator listed, or a unit keyframe of it picked. */
function working(layer: string) {
  if (opened()[layer] && animatorFrom(keyParams()[layer])?.split) return true;
  for (const id of keyPicked()) {
    const k = keyOf(id);
    if (k.element === layer && isUnitValue(k.name)) return true;
  }
  return false;
}

/** How far under its box a unit's number sits (px). */
const GAP = 2;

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
        t.units.map((u, i) => {
          const at = { x: u.r.x0 * props.k, y: u.r.y0 * props.k, w: (u.r.x1 - u.r.x0) * props.k, h: (u.r.y1 - u.r.y0) * props.k };
          return (
            <View class="absolute" style={{ left: 0, top: 0, pointerEvents: 'none' }}>
              {/* a thin edge, as a picked box's, so the glyphs under it keep their colour; the moving ones solid */}
              <Edge at={at} t={1} fill={u.moving ? 'bg-primary' : 'bg-primary/50'} />
              {/* its number on a chip under it, as a picked box's name sits on one above */}
              <View
                class={`absolute h-4 min-w-4 items-center justify-center rounded-(--radius-xs) px-(--space-1) ${u.moving ? 'bg-primary' : 'bg-primary/70'}`}
                style={{ left: at.x, top: at.y + at.h + GAP }}
                testID={`stage-unit-${t.layer}-${i}`}
              >
                <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) tabular-nums text-primary-foreground">{String(u.order)}</Text>
              </View>
            </View>
          );
        }),
      )}
    </>
  );
}
