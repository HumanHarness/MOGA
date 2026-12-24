// <unit-grid> (examples/data-motion/components/unit-grid): a share as cells of a grid, 73 of 100 filled. The empty grid
// ripples in from its top-left corner along its diagonals, then the filled cells pop their ink in reading order while
// the number beside it (or under it, in a tall box) counts with them; its label under the number. Keyframe `focus` to
// push it back. It fills a `width` × `height` box centred where it is placed (the stage's element box), its type
// scaled with the box (designed at 1600 × 900).
//
// The stage calls the share `value` and the start `start`: here they are `amount` and `delay` (`renamed` in
// engine/convert.ts). Each expression repeats the timeline: the grid ripples in `delay` seconds in, the cells fill
// from 0.55 s over up to 1.4 s (longer for more cells), the number fades up 0.3 s in and counts as they fill; it holds
// 1.5 s at least (or `hold` seconds) and leaves so it is gone at the element's end.
import UnitGridStage from './unit-grid/stage.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":4}};

export const params = {
  amount: { type: 'number', default: 73, min: 0, group: 'Data' },
  total: { type: 'number', default: 100, min: 1, max: 400, group: 'Data' },
  columns: { type: 'number', default: 10, min: 1, group: 'Look' },
  shape: { type: 'string', default: 'square', group: 'Look' },
  suffix: { type: 'string', default: '%', group: 'Text' },
  label: { type: 'string', default: 'of renders finish under a minute', group: 'Text', translate: true },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  focus: { type: 'number', default: 1, group: 'Look' },
  width: { type: 'number', default: 1600, min: 1, group: 'Box' },
  height: { type: 'number', default: 900, min: 1, group: 'Box' },
};

export default () => (
  <Group id="root">
    <UnitGridStage
      id="stage"
      amount={amount}
      blur={(t) => (1 - clamp(focus, 0, 1)) * 10 * max(0.25, min(width / 1600, height / 900))}
      columns={columns}
      delay={delay}
      exit={exit}
      focus={focus}
      height={height}
      hold={hold}
      label={label}
      scale={(t) => {
        const filled = clamp(floor(amount + 0.5), 0, max(1, min(400, floor(total + 0.5))));
        const spread = min(1.4, 0.4 + filled * 0.012);
        const landed = delay + 0.55 + spread + 0.5;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        const drift = clamp((t - landed) / max(1, out - landed + 1), 0, 1);
        return (1 + 0.015 * (0.5 - cos(PI * drift) / 2)) * (0.94 + 0.06 * clamp(focus, 0, 1));
      }}
      shape={shape}
      suffix={suffix}
      total={total}
      width={width}
      y={height * 0.05}
    />
  </Group>
);
