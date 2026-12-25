// <cursor-click> (examples/product-ui/components/cursor-click): a pointer that glides from stop to stop on a soft
// arc and clicks where it is told: it dips as it presses and a ring spreads from the tip. `look: touch` swaps the arrow
// for a fingertip. It is laid over its `width` × `height` box (the stage's element box), its stops in that box's
// pixels from its top left corner.
//
// Each stop is a string, "960 540" or "960 540 click"; `at` is when the pointer gets there, one for each stop, which
// the converter works out where the stage leaves them out (`listed` in engine/convert.ts). The tip is where the stop
// whose segment holds the time puts it (`sum` over the stops, each adding only its own while it is on). The press dips
// on the stage's felt spring (bounce 0.25, half a second); a click's press only shows while it settles, so two clicks
// closer than about half a second add their dips. Its shadows are black at the opacity that darkens in linear light as
// the stage's sRGB blend does, and the ring's fill its colour at 0.27 (the stage mixes 18 % in sRGB).
import CursorClickBox from './cursor-click/box.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":3.6}};

export const params = {
  stops: { type: 'list', default: ['700 420', '1180 520 click', '1240 760 click'], group: 'Path' },
  at: { type: 'list', default: ['0.4', '1.6', '2.8'], group: 'Path' },
  move: { type: 'number', default: 0.8, min: 0.15, max: 4, group: 'Timing' },
  look: { type: 'string', default: 'arrow', group: 'Look' },
  size: { type: 'number', default: 1, min: 0.4, max: 4, group: 'Look' },
  ring: { type: 'color', default: '{md.sys.color.primary}', group: 'Look' },
  width: { type: 'number', default: 1920, min: 1, group: 'Box' },
  height: { type: 'number', default: 1080, min: 1, group: 'Box' },
};

export default () => (
  <Group id="root">
    <CursorClickBox
      id="box"
      at={at}
      height={height}
      look={look}
      move={move}
      ring={ring}
      size={size}
      stops={stops}
      x={(t) => -width / 2}
      y={(t) => -height / 2}
    />
  </Group>
);
