// <expressive-shape> (examples/components/components/expressive-shape), written by generate/shapes.ts: an M3
// Expressive shape morphing through a sequence of them. `step` says where it is: 0 is the first shape, 1 the second,
// and a spring keyframed on `step` swings it a little past and back. `turn` turns it that many degrees a step, so
// each morph also spins.
//
// The shapes are the stage's preview (cookie-9 to sunny), the stage's 120-point outlines in one <Morph>; another
// sequence is another run of generate/shapes.ts, since a path cannot be chosen by a string. `step` and `grow` (the stage's
// `scale`, renamed in engine/convert-core.ts) below 0 run on the element's own clock as the stage's preview keys them: it springs in at 0.87 s and morphs at 1.4 s. It
// draws in a box `size` wide (the stage's element box).
// prettier-ignore
export const meta = {"preview":{"duration":4}};

export const params = {
  step: { type: 'number', default: -1, min: -1, group: 'Shape' },
  turn: { type: 'number', default: 90, group: 'Shape' },
  grow: { type: 'number', default: -1, min: -1, group: 'Shape' },
  size: { type: 'number', default: 480, min: 0, group: 'Shape' },
  color: { type: 'color', default: '{md.sys.color.tertiary}', group: 'Look' },
};

export default () => (
  <Layer id="expressive-shape" scale={(t) => (size / 100) * (grow >= 0 ? grow : max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 0.867)))}>
    <Morph
      id="shape"
      fill={color}
      progress={(t) => (step >= 0 ? step : ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1.4))}
      rotate={(t) => turn * (step >= 0 ? step : ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1.4))}
    >
      <Path
        id="shape-cookie-9"
        d="M-0.0 -50.0L2.6 -49.8L5.3 -49.1L7.8 -48.0L10.1 -46.5L12.3 -44.7L14.4 -43.5L16.7 -42.6L19.2 -42.1L21.9 -41.9L24.6 -41.7L27.3 -41.0L29.7 -39.9L32.0 -38.5L33.9 -36.7L35.6 -34.6L36.9 -32.2L37.8 -29.6L38.3 -26.8L39.1 -24.4L40.2 -22.2L41.6 -20.2L43.3 -18.3L45.4 -16.4L47.1 -14.3L48.5 -12.0L49.4 -9.5L49.9 -6.9L50.0 -4.2L49.7 -1.6L48.9 1.0L47.7 3.5L46.5 5.9L45.8 8.3L45.4 10.7L45.4 13.2L45.8 15.9L45.9 18.7L45.7 21.4L45.0 23.9L43.9 26.4L42.4 28.6L40.6 30.5L38.5 32.2L36.1 33.5L33.5 34.5L31.3 35.8L29.3 37.3L27.6 39.1L26.1 41.3L24.6 43.7L22.8 45.7L20.6 47.4L18.3 48.7L15.8 49.5L13.1 50.0L10.4 50.0L7.7 49.5L5.0 48.7L2.5 48.0L-0.0 47.9L-2.5 48.1L-5.0 48.7L-7.7 49.5L-10.4 50.0L-13.1 50.0L-15.8 49.5L-18.3 48.6L-20.6 47.4L-22.8 45.7L-24.6 43.6L-26.1 41.3L-27.7 39.1L-29.4 37.3L-31.3 35.8L-33.5 34.5L-36.1 33.5L-38.5 32.2L-40.6 30.5L-42.4 28.6L-43.9 26.4L-45.0 23.9L-45.7 21.4L-45.9 18.7L-45.8 15.9L-45.4 13.2L-45.4 10.7L-45.8 8.3L-46.5 5.9L-47.7 3.5L-48.9 1.0L-49.7 -1.6L-50.0 -4.2L-49.9 -6.9L-49.4 -9.5L-48.5 -12.0L-47.1 -14.3L-45.4 -16.4L-43.4 -18.3L-41.6 -20.2L-40.2 -22.2L-39.1 -24.4L-38.3 -26.8L-37.8 -29.6L-36.9 -32.2L-35.6 -34.5L-33.9 -36.6L-32.0 -38.4L-29.8 -39.9L-27.3 -41.0L-24.7 -41.7L-21.9 -41.9L-19.2 -42.1L-16.8 -42.6L-14.5 -43.5L-12.3 -44.7L-10.1 -46.4L-7.8 -48.0L-5.3 -49.1L-2.7 -49.8Z"
      />
      <Path
        id="shape-sunny"
        d="M0.0 -50.0L2.6 -49.6L5.1 -48.1L7.3 -46.2L9.4 -44.3L11.4 -42.6L13.3 -41.0L15.2 -39.5L17.2 -38.7L19.6 -38.4L22.1 -38.2L24.7 -38.0L27.5 -37.8L30.4 -37.6L33.2 -36.9L35.4 -35.4L36.9 -33.2L37.6 -30.5L37.8 -27.5L38.0 -24.7L38.2 -22.1L38.4 -19.6L38.7 -17.2L39.5 -15.2L40.9 -13.3L42.6 -11.4L44.3 -9.5L46.2 -7.3L48.1 -5.1L49.5 -2.6L50.0 -0.0L49.6 2.6L48.1 5.0L46.2 7.3L44.4 9.4L42.6 11.4L41.0 13.3L39.5 15.1L38.7 17.2L38.4 19.5L38.2 22.0L38.0 24.6L37.8 27.4L37.6 30.4L36.9 33.2L35.4 35.3L33.2 36.9L30.5 37.6L27.5 37.8L24.7 38.0L22.1 38.2L19.6 38.4L17.3 38.7L15.2 39.5L13.3 40.9L11.4 42.6L9.5 44.3L7.3 46.2L5.1 48.1L2.6 49.5L0.0 50.0L-2.6 49.6L-5.0 48.1L-7.3 46.2L-9.4 44.4L-11.4 42.6L-13.3 41.0L-15.2 39.5L-17.2 38.7L-19.5 38.4L-22.1 38.2L-24.7 38.0L-27.5 37.8L-30.4 37.6L-33.2 36.9L-35.4 35.4L-36.9 33.2L-37.6 30.4L-37.8 27.5L-38.0 24.7L-38.2 22.0L-38.4 19.5L-38.7 17.2L-39.5 15.1L-41.0 13.3L-42.6 11.4L-44.4 9.4L-46.2 7.3L-48.1 5.0L-49.6 2.6L-50.0 -0.0L-49.5 -2.6L-48.1 -5.1L-46.2 -7.4L-44.3 -9.5L-42.6 -11.5L-40.9 -13.3L-39.5 -15.2L-38.7 -17.3L-38.4 -19.6L-38.2 -22.1L-38.0 -24.7L-37.8 -27.5L-37.6 -30.5L-36.9 -33.2L-35.3 -35.4L-33.2 -36.9L-30.4 -37.6L-27.4 -37.8L-24.6 -38.0L-22.0 -38.2L-19.5 -38.4L-17.2 -38.7L-15.1 -39.5L-13.3 -41.0L-11.4 -42.6L-9.4 -44.4L-7.3 -46.2L-5.0 -48.1L-2.6 -49.6Z"
      />
    </Morph>
    <Draw id="draw" in={[ref('shape')]} />
    <Output id="out" in={ref('draw')} />
  </Layer>
);
