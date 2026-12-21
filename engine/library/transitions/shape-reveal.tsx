// <shape-reveal> (examples/transitions/components/shape-reveal), written by generate/shape-reveal.ts: an M3 Expressive
// shape (a cookie, a clover, a burst, a flower) grows from a point and turns as it swells until it fills the frame; the
// cut happens under it, then a hole opens in it from the same point, in another shape, morphing toward a circle as it
// grows, and the new shot shows through. With shape and hole both `circle` it is an iris in and out. Place it over
// the whole frame, on top, centred on the cut (about 1.2 s, the cut at its middle).
//
// Each outline is the stage's radiusAt sampled at 144 angles at radius 100, scaled to the stage's radius and turned
// by its turn; a <Morph> takes it toward the circle as the stage blends it. Two layers, the second colour under the
// main one, each the stage's 78 % of a phase: the under one leads on the way in and trails on the way out. The hole is
// a padded frame <Subtract>ing the shape. Motion blur is the engine's 180° shutter on the growing cover (the stage
// blurs each edge by how far it moved). `fromX`, `fromY` are the stage's `x`, `y` (renamed in
// engine/convert-core.ts); `spin` is in degrees. `progress` below 0 runs on the element's clock; keyed 0 → 1 it
// covers and 1 → 2 it uncovers.
// prettier-ignore
export const meta = {"preview":{"duration":2.4}};
export const params = {
  shape: { type: 'string', default: 'cookie', group: 'Look' },
  hole: { type: 'string', default: 'flower', group: 'Look' },
  fromX: { type: 'number', default: 0.5, min: 0, max: 1, group: 'Look' },
  fromY: { type: 'number', default: 0.5, min: 0, max: 1, group: 'Look' },
  spin: { type: 'number', default: 90, group: 'Look' },
  palette: { type: 'string', default: 'tertiary', group: 'Look' },
  hold: { type: 'number', default: 0.06, min: 0, max: 0.5, group: 'Timing' },
  progress: { type: 'number', default: -1, min: -1, max: 2, group: 'Timing' },
};

export default () => (
  <Group id="frame" x={-960} y={-540}>
    <Group
      id="cover-1"
      x={clamp(fromX, 0, 1) * 1920}
      y={clamp(fromY, 0, 1) * 1080}
      opacity={(t) => {
        const L = duration > 0 ? duration : 1.2;
        const hd = clamp(hold, 0, L * 0.6);
        const half = (L - hd) / 2;
        const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
        const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
        const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0.22) / 0.78, 0, 1), 1);
        const turn = reveal <= 0 ? spin * (g - 1) * -1 : -spin * g * -1;
        const cx = clamp(fromX, 0, 1) * 1920;
        const cy = clamp(fromY, 0, 1) * 1080;
        const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
        return reveal <= 0 && g > 0 ? 1 : 0;
      }}
      scale={(t) => {
        const L = duration > 0 ? duration : 1.2;
        const hd = clamp(hold, 0, L * 0.6);
        const half = (L - hd) / 2;
        const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
        const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
        const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0.22) / 0.78, 0, 1), 1);
        const turn = reveal <= 0 ? spin * (g - 1) * -1 : -spin * g * -1;
        const cx = clamp(fromX, 0, 1) * 1920;
        const cy = clamp(fromY, 0, 1) * 1080;
        const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
        return (far * g) / 100;
      }}
      rotate={(t) => {
        const L = duration > 0 ? duration : 1.2;
        const hd = clamp(hold, 0, L * 0.6);
        const half = (L - hd) / 2;
        const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
        const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
        const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0.22) / 0.78, 0, 1), 1);
        const turn = reveal <= 0 ? spin * (g - 1) * -1 : -spin * g * -1;
        const cx = clamp(fromX, 0, 1) * 1920;
        const cy = clamp(fromY, 0, 1) * 1080;
        const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
        return turn;
      }}
      motionBlur={180}
    >
      <Union
        id="cover-1-cookie"
        when={shape === 'cookie'}
        fill={
          palette === 'tertiary'
            ? '{md.sys.color.tertiary-container}'
            : palette === 'secondary'
              ? '{md.sys.color.secondary-container}'
              : palette === 'inverse'
                ? '{md.sys.color.primary}'
                : palette === 'surface'
                  ? '{md.sys.color.surface-container}'
                  : '{md.sys.color.primary-container}'
        }
      >
        <Morph
          id="cover-1-cookie-morph"
          progress={(t) => {
            const L = duration > 0 ? duration : 1.2;
            const hd = clamp(hold, 0, L * 0.6);
            const half = (L - hd) / 2;
            const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
            const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
            const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0.22) / 0.78, 0, 1), 1);
            const turn = reveal <= 0 ? spin * (g - 1) * -1 : -spin * g * -1;
            const cx = clamp(fromX, 0, 1) * 1920;
            const cy = clamp(fromY, 0, 1) * 1080;
            const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
            return g * g;
          }}
        >
          <Path
            id="cover-1-cookie-morph-shape"
            d="M100.0 0.0L99.1 4.3L96.7 8.5L93.0 12.2L88.6 15.6L84.1 18.7L80.1 21.5L77.0 24.3L75.2 27.4L74.6 30.9L75.2 35.0L76.4 39.8L77.9 45.0L79.1 50.4L79.5 55.7L78.7 60.4L76.6 64.3L73.2 67.0L68.6 68.6L63.4 69.2L57.9 68.9L52.5 68.4L47.6 67.9L43.4 68.1L40.0 69.3L37.3 71.6L35.0 75.2L33.0 79.6L30.8 84.6L28.2 89.5L25.1 93.8L21.5 96.9L17.4 98.5L13.0 98.4L8.5 96.7L4.1 93.7L0.0 90.0L-3.8 86.1L-7.2 82.6L-10.5 80.1L-13.9 78.8L-17.5 78.8L-21.5 80.1L-25.9 82.2L-30.8 84.6L-35.9 86.7L-41.0 88.0L-45.8 88.0L-50.0 86.6L-53.3 83.7L-55.7 79.5L-57.1 74.4L-57.9 68.9L-58.2 63.5L-58.6 58.6L-59.5 54.6L-61.3 51.4L-64.1 49.2L-67.9 47.6L-72.7 46.3L-77.9 45.0L-83.2 43.3L-88.0 41.0L-91.7 38.0L-94.0 34.2L-94.6 29.8L-93.8 25.1L-91.6 20.3L-88.6 15.6L-85.4 11.2L-82.6 7.2L-80.7 3.5L-80.0 0.0L-80.7 -3.5L-82.6 -7.2L-85.4 -11.2L-88.6 -15.6L-91.6 -20.3L-93.8 -25.1L-94.6 -29.8L-94.0 -34.2L-91.7 -38.0L-88.0 -41.0L-83.2 -43.3L-77.9 -45.0L-72.7 -46.3L-67.9 -47.6L-64.1 -49.2L-61.3 -51.4L-59.5 -54.6L-58.6 -58.6L-58.2 -63.5L-57.9 -68.9L-57.1 -74.4L-55.7 -79.5L-53.3 -83.7L-50.0 -86.6L-45.8 -88.0L-41.0 -88.0L-35.9 -86.7L-30.8 -84.6L-25.9 -82.2L-21.5 -80.1L-17.5 -78.8L-13.9 -78.8L-10.5 -80.1L-7.2 -82.6L-3.8 -86.1L-0.0 -90.0L4.1 -93.7L8.5 -96.7L13.0 -98.4L17.4 -98.5L21.5 -96.9L25.1 -93.8L28.2 -89.5L30.8 -84.6L33.0 -79.6L35.0 -75.2L37.3 -71.6L40.0 -69.3L43.4 -68.1L47.6 -67.9L52.5 -68.4L57.9 -68.9L63.4 -69.2L68.6 -68.6L73.2 -67.0L76.6 -64.3L78.7 -60.4L79.5 -55.7L79.1 -50.4L77.9 -45.0L76.4 -39.8L75.2 -35.0L74.6 -30.9L75.2 -27.4L77.0 -24.3L80.1 -21.5L84.1 -18.7L88.6 -15.6L93.0 -12.2L96.7 -8.5L99.1 -4.3Z"
          />
          <Path
            id="cover-1-cookie-morph-round"
            d="M100.0 0.0L99.9 4.4L99.6 8.7L99.1 13.1L98.5 17.4L97.6 21.6L96.6 25.9L95.4 30.1L94.0 34.2L92.4 38.3L90.6 42.3L88.7 46.2L86.6 50.0L84.3 53.7L81.9 57.4L79.3 60.9L76.6 64.3L73.7 67.6L70.7 70.7L67.6 73.7L64.3 76.6L60.9 79.3L57.4 81.9L53.7 84.3L50.0 86.6L46.2 88.7L42.3 90.6L38.3 92.4L34.2 94.0L30.1 95.4L25.9 96.6L21.6 97.6L17.4 98.5L13.1 99.1L8.7 99.6L4.4 99.9L0.0 100.0L-4.4 99.9L-8.7 99.6L-13.1 99.1L-17.4 98.5L-21.6 97.6L-25.9 96.6L-30.1 95.4L-34.2 94.0L-38.3 92.4L-42.3 90.6L-46.2 88.7L-50.0 86.6L-53.7 84.3L-57.4 81.9L-60.9 79.3L-64.3 76.6L-67.6 73.7L-70.7 70.7L-73.7 67.6L-76.6 64.3L-79.3 60.9L-81.9 57.4L-84.3 53.7L-86.6 50.0L-88.7 46.2L-90.6 42.3L-92.4 38.3L-94.0 34.2L-95.4 30.1L-96.6 25.9L-97.6 21.6L-98.5 17.4L-99.1 13.1L-99.6 8.7L-99.9 4.4L-100.0 0.0L-99.9 -4.4L-99.6 -8.7L-99.1 -13.1L-98.5 -17.4L-97.6 -21.6L-96.6 -25.9L-95.4 -30.1L-94.0 -34.2L-92.4 -38.3L-90.6 -42.3L-88.7 -46.2L-86.6 -50.0L-84.3 -53.7L-81.9 -57.4L-79.3 -60.9L-76.6 -64.3L-73.7 -67.6L-70.7 -70.7L-67.6 -73.7L-64.3 -76.6L-60.9 -79.3L-57.4 -81.9L-53.7 -84.3L-50.0 -86.6L-46.2 -88.7L-42.3 -90.6L-38.3 -92.4L-34.2 -94.0L-30.1 -95.4L-25.9 -96.6L-21.6 -97.6L-17.4 -98.5L-13.1 -99.1L-8.7 -99.6L-4.4 -99.9L-0.0 -100.0L4.4 -99.9L8.7 -99.6L13.1 -99.1L17.4 -98.5L21.6 -97.6L25.9 -96.6L30.1 -95.4L34.2 -94.0L38.3 -92.4L42.3 -90.6L46.2 -88.7L50.0 -86.6L53.7 -84.3L57.4 -81.9L60.9 -79.3L64.3 -76.6L67.6 -73.7L70.7 -70.7L73.7 -67.6L76.6 -64.3L79.3 -60.9L81.9 -57.4L84.3 -53.7L86.6 -50.0L88.7 -46.2L90.6 -42.3L92.4 -38.3L94.0 -34.2L95.4 -30.1L96.6 -25.9L97.6 -21.6L98.5 -17.4L99.1 -13.1L99.6 -8.7L99.9 -4.4Z"
          />
        </Morph>
      </Union>
      <Union
        id="cover-1-clover"
        when={shape === 'clover'}
        fill={
          palette === 'tertiary'
            ? '{md.sys.color.tertiary-container}'
            : palette === 'secondary'
              ? '{md.sys.color.secondary-container}'
              : palette === 'inverse'
                ? '{md.sys.color.primary}'
                : palette === 'surface'
                  ? '{md.sys.color.surface-container}'
                  : '{md.sys.color.primary-container}'
        }
      >
        <Morph
          id="cover-1-clover-morph"
          progress={(t) => {
            const L = duration > 0 ? duration : 1.2;
            const hd = clamp(hold, 0, L * 0.6);
            const half = (L - hd) / 2;
            const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
            const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
            const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0.22) / 0.78, 0, 1), 1);
            const turn = reveal <= 0 ? spin * (g - 1) * -1 : -spin * g * -1;
            const cx = clamp(fromX, 0, 1) * 1920;
            const cy = clamp(fromY, 0, 1) * 1080;
            const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
            return g * g;
          }}
        >
          <Path
            id="cover-1-clover-morph-shape"
            d="M100.0 0.0L99.8 4.4L99.2 8.7L98.2 12.9L96.8 17.1L95.1 21.1L93.0 24.9L90.5 28.5L87.8 32.0L84.8 35.1L81.6 38.0L78.1 40.7L74.5 43.0L70.7 45.0L66.8 46.8L62.9 48.2L58.9 49.4L54.9 50.3L50.9 50.9L50.3 54.9L49.4 58.9L48.2 62.9L46.8 66.8L45.0 70.7L43.0 74.5L40.7 78.1L38.0 81.6L35.1 84.8L32.0 87.8L28.5 90.5L24.9 93.0L21.1 95.1L17.1 96.8L12.9 98.2L8.7 99.2L4.4 99.8L0.0 100.0L-4.4 99.8L-8.7 99.2L-12.9 98.2L-17.1 96.8L-21.1 95.1L-24.9 93.0L-28.5 90.5L-32.0 87.8L-35.1 84.8L-38.0 81.6L-40.7 78.1L-43.0 74.5L-45.0 70.7L-46.8 66.8L-48.2 62.9L-49.4 58.9L-50.3 54.9L-50.9 50.9L-54.9 50.3L-58.9 49.4L-62.9 48.2L-66.8 46.8L-70.7 45.0L-74.5 43.0L-78.1 40.7L-81.6 38.0L-84.8 35.1L-87.8 32.0L-90.5 28.5L-93.0 24.9L-95.1 21.1L-96.8 17.1L-98.2 12.9L-99.2 8.7L-99.8 4.4L-100.0 0.0L-99.8 -4.4L-99.2 -8.7L-98.2 -12.9L-96.8 -17.1L-95.1 -21.1L-93.0 -24.9L-90.5 -28.5L-87.8 -32.0L-84.8 -35.1L-81.6 -38.0L-78.1 -40.7L-74.5 -43.0L-70.7 -45.0L-66.8 -46.8L-62.9 -48.2L-58.9 -49.4L-54.9 -50.3L-50.9 -50.9L-50.3 -54.9L-49.4 -58.9L-48.2 -62.9L-46.8 -66.8L-45.0 -70.7L-43.0 -74.5L-40.7 -78.1L-38.0 -81.6L-35.1 -84.8L-32.0 -87.8L-28.5 -90.5L-24.9 -93.0L-21.1 -95.1L-17.1 -96.8L-12.9 -98.2L-8.7 -99.2L-4.4 -99.8L-0.0 -100.0L4.4 -99.8L8.7 -99.2L12.9 -98.2L17.1 -96.8L21.1 -95.1L24.9 -93.0L28.5 -90.5L32.0 -87.8L35.1 -84.8L38.0 -81.6L40.7 -78.1L43.0 -74.5L45.0 -70.7L46.8 -66.8L48.2 -62.9L49.4 -58.9L50.3 -54.9L50.9 -50.9L54.9 -50.3L58.9 -49.4L62.9 -48.2L66.8 -46.8L70.7 -45.0L74.5 -43.0L78.1 -40.7L81.6 -38.0L84.8 -35.1L87.8 -32.0L90.5 -28.5L93.0 -24.9L95.1 -21.1L96.8 -17.1L98.2 -12.9L99.2 -8.7L99.8 -4.4Z"
          />
          <Path
            id="cover-1-clover-morph-round"
            d="M100.0 0.0L99.9 4.4L99.6 8.7L99.1 13.1L98.5 17.4L97.6 21.6L96.6 25.9L95.4 30.1L94.0 34.2L92.4 38.3L90.6 42.3L88.7 46.2L86.6 50.0L84.3 53.7L81.9 57.4L79.3 60.9L76.6 64.3L73.7 67.6L70.7 70.7L67.6 73.7L64.3 76.6L60.9 79.3L57.4 81.9L53.7 84.3L50.0 86.6L46.2 88.7L42.3 90.6L38.3 92.4L34.2 94.0L30.1 95.4L25.9 96.6L21.6 97.6L17.4 98.5L13.1 99.1L8.7 99.6L4.4 99.9L0.0 100.0L-4.4 99.9L-8.7 99.6L-13.1 99.1L-17.4 98.5L-21.6 97.6L-25.9 96.6L-30.1 95.4L-34.2 94.0L-38.3 92.4L-42.3 90.6L-46.2 88.7L-50.0 86.6L-53.7 84.3L-57.4 81.9L-60.9 79.3L-64.3 76.6L-67.6 73.7L-70.7 70.7L-73.7 67.6L-76.6 64.3L-79.3 60.9L-81.9 57.4L-84.3 53.7L-86.6 50.0L-88.7 46.2L-90.6 42.3L-92.4 38.3L-94.0 34.2L-95.4 30.1L-96.6 25.9L-97.6 21.6L-98.5 17.4L-99.1 13.1L-99.6 8.7L-99.9 4.4L-100.0 0.0L-99.9 -4.4L-99.6 -8.7L-99.1 -13.1L-98.5 -17.4L-97.6 -21.6L-96.6 -25.9L-95.4 -30.1L-94.0 -34.2L-92.4 -38.3L-90.6 -42.3L-88.7 -46.2L-86.6 -50.0L-84.3 -53.7L-81.9 -57.4L-79.3 -60.9L-76.6 -64.3L-73.7 -67.6L-70.7 -70.7L-67.6 -73.7L-64.3 -76.6L-60.9 -79.3L-57.4 -81.9L-53.7 -84.3L-50.0 -86.6L-46.2 -88.7L-42.3 -90.6L-38.3 -92.4L-34.2 -94.0L-30.1 -95.4L-25.9 -96.6L-21.6 -97.6L-17.4 -98.5L-13.1 -99.1L-8.7 -99.6L-4.4 -99.9L-0.0 -100.0L4.4 -99.9L8.7 -99.6L13.1 -99.1L17.4 -98.5L21.6 -97.6L25.9 -96.6L30.1 -95.4L34.2 -94.0L38.3 -92.4L42.3 -90.6L46.2 -88.7L50.0 -86.6L53.7 -84.3L57.4 -81.9L60.9 -79.3L64.3 -76.6L67.6 -73.7L70.7 -70.7L73.7 -67.6L76.6 -64.3L79.3 -60.9L81.9 -57.4L84.3 -53.7L86.6 -50.0L88.7 -46.2L90.6 -42.3L92.4 -38.3L94.0 -34.2L95.4 -30.1L96.6 -25.9L97.6 -21.6L98.5 -17.4L99.1 -13.1L99.6 -8.7L99.9 -4.4Z"
          />
        </Morph>
      </Union>
      <Union
        id="cover-1-burst"
        when={shape === 'burst'}
        fill={
          palette === 'tertiary'
            ? '{md.sys.color.tertiary-container}'
            : palette === 'secondary'
              ? '{md.sys.color.secondary-container}'
              : palette === 'inverse'
                ? '{md.sys.color.primary}'
                : palette === 'surface'
                  ? '{md.sys.color.surface-container}'
                  : '{md.sys.color.primary-container}'
        }
      >
        <Morph
          id="cover-1-burst-morph"
          progress={(t) => {
            const L = duration > 0 ? duration : 1.2;
            const hd = clamp(hold, 0, L * 0.6);
            const half = (L - hd) / 2;
            const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
            const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
            const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0.22) / 0.78, 0, 1), 1);
            const turn = reveal <= 0 ? spin * (g - 1) * -1 : -spin * g * -1;
            const cx = clamp(fromX, 0, 1) * 1920;
            const cy = clamp(fromY, 0, 1) * 1080;
            const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
            return g * g;
          }}
        >
          <Path
            id="cover-1-burst-morph-shape"
            d="M100.0 0.0L96.0 4.2L85.7 7.5L73.5 9.7L64.0 11.3L59.3 13.1L58.0 15.5L57.9 18.3L61.1 22.2L68.5 28.4L77.9 36.3L85.2 44.4L86.6 50.0L81.0 51.6L70.4 49.3L58.8 45.1L49.8 41.8L44.7 41.0L42.4 42.4L41.0 44.7L41.8 49.8L45.1 58.8L49.3 70.4L51.6 81.0L50.0 86.6L44.4 85.2L36.3 77.9L28.4 68.5L22.2 61.1L18.3 57.9L15.5 58.0L13.1 59.3L11.3 64.0L9.7 73.5L7.5 85.7L4.2 96.0L0.0 100.0L-4.2 96.0L-7.5 85.7L-9.7 73.5L-11.3 64.0L-13.1 59.3L-15.5 58.0L-18.3 57.9L-22.2 61.1L-28.4 68.5L-36.3 77.9L-44.4 85.2L-50.0 86.6L-51.6 81.0L-49.3 70.4L-45.1 58.8L-41.8 49.8L-41.0 44.7L-42.4 42.4L-44.7 41.0L-49.8 41.8L-58.8 45.1L-70.4 49.3L-81.0 51.6L-86.6 50.0L-85.2 44.4L-77.9 36.3L-68.5 28.4L-61.1 22.2L-57.9 18.3L-58.0 15.5L-59.3 13.1L-64.0 11.3L-73.5 9.7L-85.7 7.5L-96.0 4.2L-100.0 0.0L-96.0 -4.2L-85.7 -7.5L-73.5 -9.7L-64.0 -11.3L-59.3 -13.1L-58.0 -15.5L-57.9 -18.3L-61.1 -22.2L-68.5 -28.4L-77.9 -36.3L-85.2 -44.4L-86.6 -50.0L-81.0 -51.6L-70.4 -49.3L-58.8 -45.1L-49.8 -41.8L-44.7 -41.0L-42.4 -42.4L-41.0 -44.7L-41.8 -49.8L-45.1 -58.8L-49.3 -70.4L-51.6 -81.0L-50.0 -86.6L-44.4 -85.2L-36.3 -77.9L-28.4 -68.5L-22.2 -61.1L-18.3 -57.9L-15.5 -58.0L-13.1 -59.3L-11.3 -64.0L-9.7 -73.5L-7.5 -85.7L-4.2 -96.0L-0.0 -100.0L4.2 -96.0L7.5 -85.7L9.7 -73.5L11.3 -64.0L13.1 -59.3L15.5 -58.0L18.3 -57.9L22.2 -61.1L28.4 -68.5L36.3 -77.9L44.4 -85.2L50.0 -86.6L51.6 -81.0L49.3 -70.4L45.1 -58.8L41.8 -49.8L41.0 -44.7L42.4 -42.4L44.7 -41.0L49.8 -41.8L58.8 -45.1L70.4 -49.3L81.0 -51.6L86.6 -50.0L85.2 -44.4L77.9 -36.3L68.5 -28.4L61.1 -22.2L57.9 -18.3L58.0 -15.5L59.3 -13.1L64.0 -11.3L73.5 -9.7L85.7 -7.5L96.0 -4.2Z"
          />
          <Path
            id="cover-1-burst-morph-round"
            d="M100.0 0.0L99.9 4.4L99.6 8.7L99.1 13.1L98.5 17.4L97.6 21.6L96.6 25.9L95.4 30.1L94.0 34.2L92.4 38.3L90.6 42.3L88.7 46.2L86.6 50.0L84.3 53.7L81.9 57.4L79.3 60.9L76.6 64.3L73.7 67.6L70.7 70.7L67.6 73.7L64.3 76.6L60.9 79.3L57.4 81.9L53.7 84.3L50.0 86.6L46.2 88.7L42.3 90.6L38.3 92.4L34.2 94.0L30.1 95.4L25.9 96.6L21.6 97.6L17.4 98.5L13.1 99.1L8.7 99.6L4.4 99.9L0.0 100.0L-4.4 99.9L-8.7 99.6L-13.1 99.1L-17.4 98.5L-21.6 97.6L-25.9 96.6L-30.1 95.4L-34.2 94.0L-38.3 92.4L-42.3 90.6L-46.2 88.7L-50.0 86.6L-53.7 84.3L-57.4 81.9L-60.9 79.3L-64.3 76.6L-67.6 73.7L-70.7 70.7L-73.7 67.6L-76.6 64.3L-79.3 60.9L-81.9 57.4L-84.3 53.7L-86.6 50.0L-88.7 46.2L-90.6 42.3L-92.4 38.3L-94.0 34.2L-95.4 30.1L-96.6 25.9L-97.6 21.6L-98.5 17.4L-99.1 13.1L-99.6 8.7L-99.9 4.4L-100.0 0.0L-99.9 -4.4L-99.6 -8.7L-99.1 -13.1L-98.5 -17.4L-97.6 -21.6L-96.6 -25.9L-95.4 -30.1L-94.0 -34.2L-92.4 -38.3L-90.6 -42.3L-88.7 -46.2L-86.6 -50.0L-84.3 -53.7L-81.9 -57.4L-79.3 -60.9L-76.6 -64.3L-73.7 -67.6L-70.7 -70.7L-67.6 -73.7L-64.3 -76.6L-60.9 -79.3L-57.4 -81.9L-53.7 -84.3L-50.0 -86.6L-46.2 -88.7L-42.3 -90.6L-38.3 -92.4L-34.2 -94.0L-30.1 -95.4L-25.9 -96.6L-21.6 -97.6L-17.4 -98.5L-13.1 -99.1L-8.7 -99.6L-4.4 -99.9L-0.0 -100.0L4.4 -99.9L8.7 -99.6L13.1 -99.1L17.4 -98.5L21.6 -97.6L25.9 -96.6L30.1 -95.4L34.2 -94.0L38.3 -92.4L42.3 -90.6L46.2 -88.7L50.0 -86.6L53.7 -84.3L57.4 -81.9L60.9 -79.3L64.3 -76.6L67.6 -73.7L70.7 -70.7L73.7 -67.6L76.6 -64.3L79.3 -60.9L81.9 -57.4L84.3 -53.7L86.6 -50.0L88.7 -46.2L90.6 -42.3L92.4 -38.3L94.0 -34.2L95.4 -30.1L96.6 -25.9L97.6 -21.6L98.5 -17.4L99.1 -13.1L99.6 -8.7L99.9 -4.4Z"
          />
        </Morph>
      </Union>
      <Union
        id="cover-1-flower"
        when={shape === 'flower'}
        fill={
          palette === 'tertiary'
            ? '{md.sys.color.tertiary-container}'
            : palette === 'secondary'
              ? '{md.sys.color.secondary-container}'
              : palette === 'inverse'
                ? '{md.sys.color.primary}'
                : palette === 'surface'
                  ? '{md.sys.color.surface-container}'
                  : '{md.sys.color.primary-container}'
        }
      >
        <Morph
          id="cover-1-flower-morph"
          progress={(t) => {
            const L = duration > 0 ? duration : 1.2;
            const hd = clamp(hold, 0, L * 0.6);
            const half = (L - hd) / 2;
            const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
            const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
            const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0.22) / 0.78, 0, 1), 1);
            const turn = reveal <= 0 ? spin * (g - 1) * -1 : -spin * g * -1;
            const cx = clamp(fromX, 0, 1) * 1920;
            const cy = clamp(fromY, 0, 1) * 1080;
            const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
            return g * g;
          }}
        >
          <Path
            id="cover-1-flower-morph-shape"
            d="M100.0 0.0L99.2 4.3L96.7 8.5L92.8 12.2L87.6 15.5L81.7 18.1L75.3 20.2L69.0 21.7L63.0 22.9L57.7 23.9L53.4 24.9L50.3 26.2L48.5 28.0L47.9 30.5L48.3 33.8L49.5 38.0L51.3 43.1L53.3 48.8L55.2 55.2L56.5 61.7L57.2 68.2L57.0 74.2L55.7 79.5L53.3 83.7L50.0 86.6L45.8 88.0L41.0 88.0L35.8 86.4L30.4 83.6L25.2 79.8L20.2 75.3L15.6 70.6L11.6 66.0L8.2 61.9L5.1 58.7L2.5 56.7L0.0 56.0L-2.5 56.7L-5.1 58.7L-8.2 61.9L-11.6 66.0L-15.6 70.6L-20.2 75.3L-25.2 79.8L-30.4 83.6L-35.8 86.4L-41.0 88.0L-45.8 88.0L-50.0 86.6L-53.3 83.7L-55.7 79.5L-57.0 74.2L-57.2 68.2L-56.5 61.7L-55.2 55.2L-53.3 48.8L-51.3 43.1L-49.5 38.0L-48.3 33.8L-47.9 30.5L-48.5 28.0L-50.3 26.2L-53.4 24.9L-57.7 23.9L-63.0 22.9L-69.0 21.7L-75.3 20.2L-81.7 18.1L-87.6 15.5L-92.8 12.2L-96.7 8.5L-99.2 4.3L-100.0 0.0L-99.2 -4.3L-96.7 -8.5L-92.8 -12.2L-87.6 -15.5L-81.7 -18.1L-75.3 -20.2L-69.0 -21.7L-63.0 -22.9L-57.7 -23.9L-53.4 -24.9L-50.3 -26.2L-48.5 -28.0L-47.9 -30.5L-48.3 -33.8L-49.5 -38.0L-51.3 -43.1L-53.3 -48.8L-55.2 -55.2L-56.5 -61.7L-57.2 -68.2L-57.0 -74.2L-55.7 -79.5L-53.3 -83.7L-50.0 -86.6L-45.8 -88.0L-41.0 -88.0L-35.8 -86.4L-30.4 -83.6L-25.2 -79.8L-20.2 -75.3L-15.6 -70.6L-11.6 -66.0L-8.2 -61.9L-5.1 -58.7L-2.5 -56.7L-0.0 -56.0L2.5 -56.7L5.1 -58.7L8.2 -61.9L11.6 -66.0L15.6 -70.6L20.2 -75.3L25.2 -79.8L30.4 -83.6L35.8 -86.4L41.0 -88.0L45.8 -88.0L50.0 -86.6L53.3 -83.7L55.7 -79.5L57.0 -74.2L57.2 -68.2L56.5 -61.7L55.2 -55.2L53.3 -48.8L51.3 -43.1L49.5 -38.0L48.3 -33.8L47.9 -30.5L48.5 -28.0L50.3 -26.2L53.4 -24.9L57.7 -23.9L63.0 -22.9L69.0 -21.7L75.3 -20.2L81.7 -18.1L87.6 -15.5L92.8 -12.2L96.7 -8.5L99.2 -4.3Z"
          />
          <Path
            id="cover-1-flower-morph-round"
            d="M100.0 0.0L99.9 4.4L99.6 8.7L99.1 13.1L98.5 17.4L97.6 21.6L96.6 25.9L95.4 30.1L94.0 34.2L92.4 38.3L90.6 42.3L88.7 46.2L86.6 50.0L84.3 53.7L81.9 57.4L79.3 60.9L76.6 64.3L73.7 67.6L70.7 70.7L67.6 73.7L64.3 76.6L60.9 79.3L57.4 81.9L53.7 84.3L50.0 86.6L46.2 88.7L42.3 90.6L38.3 92.4L34.2 94.0L30.1 95.4L25.9 96.6L21.6 97.6L17.4 98.5L13.1 99.1L8.7 99.6L4.4 99.9L0.0 100.0L-4.4 99.9L-8.7 99.6L-13.1 99.1L-17.4 98.5L-21.6 97.6L-25.9 96.6L-30.1 95.4L-34.2 94.0L-38.3 92.4L-42.3 90.6L-46.2 88.7L-50.0 86.6L-53.7 84.3L-57.4 81.9L-60.9 79.3L-64.3 76.6L-67.6 73.7L-70.7 70.7L-73.7 67.6L-76.6 64.3L-79.3 60.9L-81.9 57.4L-84.3 53.7L-86.6 50.0L-88.7 46.2L-90.6 42.3L-92.4 38.3L-94.0 34.2L-95.4 30.1L-96.6 25.9L-97.6 21.6L-98.5 17.4L-99.1 13.1L-99.6 8.7L-99.9 4.4L-100.0 0.0L-99.9 -4.4L-99.6 -8.7L-99.1 -13.1L-98.5 -17.4L-97.6 -21.6L-96.6 -25.9L-95.4 -30.1L-94.0 -34.2L-92.4 -38.3L-90.6 -42.3L-88.7 -46.2L-86.6 -50.0L-84.3 -53.7L-81.9 -57.4L-79.3 -60.9L-76.6 -64.3L-73.7 -67.6L-70.7 -70.7L-67.6 -73.7L-64.3 -76.6L-60.9 -79.3L-57.4 -81.9L-53.7 -84.3L-50.0 -86.6L-46.2 -88.7L-42.3 -90.6L-38.3 -92.4L-34.2 -94.0L-30.1 -95.4L-25.9 -96.6L-21.6 -97.6L-17.4 -98.5L-13.1 -99.1L-8.7 -99.6L-4.4 -99.9L-0.0 -100.0L4.4 -99.9L8.7 -99.6L13.1 -99.1L17.4 -98.5L21.6 -97.6L25.9 -96.6L30.1 -95.4L34.2 -94.0L38.3 -92.4L42.3 -90.6L46.2 -88.7L50.0 -86.6L53.7 -84.3L57.4 -81.9L60.9 -79.3L64.3 -76.6L67.6 -73.7L70.7 -70.7L73.7 -67.6L76.6 -64.3L79.3 -60.9L81.9 -57.4L84.3 -53.7L86.6 -50.0L88.7 -46.2L90.6 -42.3L92.4 -38.3L94.0 -34.2L95.4 -30.1L96.6 -25.9L97.6 -21.6L98.5 -17.4L99.1 -13.1L99.6 -8.7L99.9 -4.4Z"
          />
        </Morph>
      </Union>
      <Union
        id="cover-1-circle"
        when={!(shape === 'cookie' || shape === 'clover' || shape === 'burst' || shape === 'flower')}
        fill={
          palette === 'tertiary'
            ? '{md.sys.color.tertiary-container}'
            : palette === 'secondary'
              ? '{md.sys.color.secondary-container}'
              : palette === 'inverse'
                ? '{md.sys.color.primary}'
                : palette === 'surface'
                  ? '{md.sys.color.surface-container}'
                  : '{md.sys.color.primary-container}'
        }
      >
        <Morph
          id="cover-1-circle-morph"
          progress={(t) => {
            const L = duration > 0 ? duration : 1.2;
            const hd = clamp(hold, 0, L * 0.6);
            const half = (L - hd) / 2;
            const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
            const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
            const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0.22) / 0.78, 0, 1), 1);
            const turn = reveal <= 0 ? spin * (g - 1) * -1 : -spin * g * -1;
            const cx = clamp(fromX, 0, 1) * 1920;
            const cy = clamp(fromY, 0, 1) * 1080;
            const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
            return g * g;
          }}
        >
          <Path
            id="cover-1-circle-morph-shape"
            d="M100.0 0.0L99.9 4.4L99.6 8.7L99.1 13.1L98.5 17.4L97.6 21.6L96.6 25.9L95.4 30.1L94.0 34.2L92.4 38.3L90.6 42.3L88.7 46.2L86.6 50.0L84.3 53.7L81.9 57.4L79.3 60.9L76.6 64.3L73.7 67.6L70.7 70.7L67.6 73.7L64.3 76.6L60.9 79.3L57.4 81.9L53.7 84.3L50.0 86.6L46.2 88.7L42.3 90.6L38.3 92.4L34.2 94.0L30.1 95.4L25.9 96.6L21.6 97.6L17.4 98.5L13.1 99.1L8.7 99.6L4.4 99.9L0.0 100.0L-4.4 99.9L-8.7 99.6L-13.1 99.1L-17.4 98.5L-21.6 97.6L-25.9 96.6L-30.1 95.4L-34.2 94.0L-38.3 92.4L-42.3 90.6L-46.2 88.7L-50.0 86.6L-53.7 84.3L-57.4 81.9L-60.9 79.3L-64.3 76.6L-67.6 73.7L-70.7 70.7L-73.7 67.6L-76.6 64.3L-79.3 60.9L-81.9 57.4L-84.3 53.7L-86.6 50.0L-88.7 46.2L-90.6 42.3L-92.4 38.3L-94.0 34.2L-95.4 30.1L-96.6 25.9L-97.6 21.6L-98.5 17.4L-99.1 13.1L-99.6 8.7L-99.9 4.4L-100.0 0.0L-99.9 -4.4L-99.6 -8.7L-99.1 -13.1L-98.5 -17.4L-97.6 -21.6L-96.6 -25.9L-95.4 -30.1L-94.0 -34.2L-92.4 -38.3L-90.6 -42.3L-88.7 -46.2L-86.6 -50.0L-84.3 -53.7L-81.9 -57.4L-79.3 -60.9L-76.6 -64.3L-73.7 -67.6L-70.7 -70.7L-67.6 -73.7L-64.3 -76.6L-60.9 -79.3L-57.4 -81.9L-53.7 -84.3L-50.0 -86.6L-46.2 -88.7L-42.3 -90.6L-38.3 -92.4L-34.2 -94.0L-30.1 -95.4L-25.9 -96.6L-21.6 -97.6L-17.4 -98.5L-13.1 -99.1L-8.7 -99.6L-4.4 -99.9L-0.0 -100.0L4.4 -99.9L8.7 -99.6L13.1 -99.1L17.4 -98.5L21.6 -97.6L25.9 -96.6L30.1 -95.4L34.2 -94.0L38.3 -92.4L42.3 -90.6L46.2 -88.7L50.0 -86.6L53.7 -84.3L57.4 -81.9L60.9 -79.3L64.3 -76.6L67.6 -73.7L70.7 -70.7L73.7 -67.6L76.6 -64.3L79.3 -60.9L81.9 -57.4L84.3 -53.7L86.6 -50.0L88.7 -46.2L90.6 -42.3L92.4 -38.3L94.0 -34.2L95.4 -30.1L96.6 -25.9L97.6 -21.6L98.5 -17.4L99.1 -13.1L99.6 -8.7L99.9 -4.4Z"
          />
          <Path
            id="cover-1-circle-morph-round"
            d="M100.0 0.0L99.9 4.4L99.6 8.7L99.1 13.1L98.5 17.4L97.6 21.6L96.6 25.9L95.4 30.1L94.0 34.2L92.4 38.3L90.6 42.3L88.7 46.2L86.6 50.0L84.3 53.7L81.9 57.4L79.3 60.9L76.6 64.3L73.7 67.6L70.7 70.7L67.6 73.7L64.3 76.6L60.9 79.3L57.4 81.9L53.7 84.3L50.0 86.6L46.2 88.7L42.3 90.6L38.3 92.4L34.2 94.0L30.1 95.4L25.9 96.6L21.6 97.6L17.4 98.5L13.1 99.1L8.7 99.6L4.4 99.9L0.0 100.0L-4.4 99.9L-8.7 99.6L-13.1 99.1L-17.4 98.5L-21.6 97.6L-25.9 96.6L-30.1 95.4L-34.2 94.0L-38.3 92.4L-42.3 90.6L-46.2 88.7L-50.0 86.6L-53.7 84.3L-57.4 81.9L-60.9 79.3L-64.3 76.6L-67.6 73.7L-70.7 70.7L-73.7 67.6L-76.6 64.3L-79.3 60.9L-81.9 57.4L-84.3 53.7L-86.6 50.0L-88.7 46.2L-90.6 42.3L-92.4 38.3L-94.0 34.2L-95.4 30.1L-96.6 25.9L-97.6 21.6L-98.5 17.4L-99.1 13.1L-99.6 8.7L-99.9 4.4L-100.0 0.0L-99.9 -4.4L-99.6 -8.7L-99.1 -13.1L-98.5 -17.4L-97.6 -21.6L-96.6 -25.9L-95.4 -30.1L-94.0 -34.2L-92.4 -38.3L-90.6 -42.3L-88.7 -46.2L-86.6 -50.0L-84.3 -53.7L-81.9 -57.4L-79.3 -60.9L-76.6 -64.3L-73.7 -67.6L-70.7 -70.7L-67.6 -73.7L-64.3 -76.6L-60.9 -79.3L-57.4 -81.9L-53.7 -84.3L-50.0 -86.6L-46.2 -88.7L-42.3 -90.6L-38.3 -92.4L-34.2 -94.0L-30.1 -95.4L-25.9 -96.6L-21.6 -97.6L-17.4 -98.5L-13.1 -99.1L-8.7 -99.6L-4.4 -99.9L-0.0 -100.0L4.4 -99.9L8.7 -99.6L13.1 -99.1L17.4 -98.5L21.6 -97.6L25.9 -96.6L30.1 -95.4L34.2 -94.0L38.3 -92.4L42.3 -90.6L46.2 -88.7L50.0 -86.6L53.7 -84.3L57.4 -81.9L60.9 -79.3L64.3 -76.6L67.6 -73.7L70.7 -70.7L73.7 -67.6L76.6 -64.3L79.3 -60.9L81.9 -57.4L84.3 -53.7L86.6 -50.0L88.7 -46.2L90.6 -42.3L92.4 -38.3L94.0 -34.2L95.4 -30.1L96.6 -25.9L97.6 -21.6L98.5 -17.4L99.1 -13.1L99.6 -8.7L99.9 -4.4Z"
          />
        </Morph>
      </Union>
    </Group>
    <Subtract
      id="hole-1-cookie"
      when={hole === 'cookie'}
      fill={
        palette === 'tertiary'
          ? '{md.sys.color.tertiary-container}'
          : palette === 'secondary'
            ? '{md.sys.color.secondary-container}'
            : palette === 'inverse'
              ? '{md.sys.color.primary}'
              : palette === 'surface'
                ? '{md.sys.color.surface-container}'
                : '{md.sys.color.primary-container}'
      }
      opacity={(t) => {
        const L = duration > 0 ? duration : 1.2;
        const hd = clamp(hold, 0, L * 0.6);
        const half = (L - hd) / 2;
        const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
        const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
        const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0.22) / 0.78, 0, 1), 1);
        const turn = reveal <= 0 ? spin * (g - 1) * -1 : -spin * g * -1;
        const cx = clamp(fromX, 0, 1) * 1920;
        const cy = clamp(fromY, 0, 1) * 1080;
        const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
        return reveal > 0 && g < 1 ? 1 : 0;
      }}
    >
      <Rect id="hole-1-cookie-frame" x={960} y={540} w={1920 * 1.4} h={1080 + 1920 * 0.4} />
      <Group
        id="hole-1-cookie-at"
        x={clamp(fromX, 0, 1) * 1920}
        y={clamp(fromY, 0, 1) * 1080}
        scale={(t) => {
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0.22) / 0.78, 0, 1), 1);
          const turn = reveal <= 0 ? spin * (g - 1) * -1 : -spin * g * -1;
          const cx = clamp(fromX, 0, 1) * 1920;
          const cy = clamp(fromY, 0, 1) * 1080;
          const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
          return (far * g) / 100;
        }}
        rotate={(t) => {
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0.22) / 0.78, 0, 1), 1);
          const turn = reveal <= 0 ? spin * (g - 1) * -1 : -spin * g * -1;
          const cx = clamp(fromX, 0, 1) * 1920;
          const cy = clamp(fromY, 0, 1) * 1080;
          const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
          return turn;
        }}
      >
        <Morph
          id="hole-1-cookie-morph"
          progress={(t) => {
            const L = duration > 0 ? duration : 1.2;
            const hd = clamp(hold, 0, L * 0.6);
            const half = (L - hd) / 2;
            const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
            const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
            const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0.22) / 0.78, 0, 1), 1);
            const turn = reveal <= 0 ? spin * (g - 1) * -1 : -spin * g * -1;
            const cx = clamp(fromX, 0, 1) * 1920;
            const cy = clamp(fromY, 0, 1) * 1080;
            const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
            return g;
          }}
        >
          <Path
            id="hole-1-cookie-morph-shape"
            d="M100.0 0.0L99.1 4.3L96.7 8.5L93.0 12.2L88.6 15.6L84.1 18.7L80.1 21.5L77.0 24.3L75.2 27.4L74.6 30.9L75.2 35.0L76.4 39.8L77.9 45.0L79.1 50.4L79.5 55.7L78.7 60.4L76.6 64.3L73.2 67.0L68.6 68.6L63.4 69.2L57.9 68.9L52.5 68.4L47.6 67.9L43.4 68.1L40.0 69.3L37.3 71.6L35.0 75.2L33.0 79.6L30.8 84.6L28.2 89.5L25.1 93.8L21.5 96.9L17.4 98.5L13.0 98.4L8.5 96.7L4.1 93.7L0.0 90.0L-3.8 86.1L-7.2 82.6L-10.5 80.1L-13.9 78.8L-17.5 78.8L-21.5 80.1L-25.9 82.2L-30.8 84.6L-35.9 86.7L-41.0 88.0L-45.8 88.0L-50.0 86.6L-53.3 83.7L-55.7 79.5L-57.1 74.4L-57.9 68.9L-58.2 63.5L-58.6 58.6L-59.5 54.6L-61.3 51.4L-64.1 49.2L-67.9 47.6L-72.7 46.3L-77.9 45.0L-83.2 43.3L-88.0 41.0L-91.7 38.0L-94.0 34.2L-94.6 29.8L-93.8 25.1L-91.6 20.3L-88.6 15.6L-85.4 11.2L-82.6 7.2L-80.7 3.5L-80.0 0.0L-80.7 -3.5L-82.6 -7.2L-85.4 -11.2L-88.6 -15.6L-91.6 -20.3L-93.8 -25.1L-94.6 -29.8L-94.0 -34.2L-91.7 -38.0L-88.0 -41.0L-83.2 -43.3L-77.9 -45.0L-72.7 -46.3L-67.9 -47.6L-64.1 -49.2L-61.3 -51.4L-59.5 -54.6L-58.6 -58.6L-58.2 -63.5L-57.9 -68.9L-57.1 -74.4L-55.7 -79.5L-53.3 -83.7L-50.0 -86.6L-45.8 -88.0L-41.0 -88.0L-35.9 -86.7L-30.8 -84.6L-25.9 -82.2L-21.5 -80.1L-17.5 -78.8L-13.9 -78.8L-10.5 -80.1L-7.2 -82.6L-3.8 -86.1L-0.0 -90.0L4.1 -93.7L8.5 -96.7L13.0 -98.4L17.4 -98.5L21.5 -96.9L25.1 -93.8L28.2 -89.5L30.8 -84.6L33.0 -79.6L35.0 -75.2L37.3 -71.6L40.0 -69.3L43.4 -68.1L47.6 -67.9L52.5 -68.4L57.9 -68.9L63.4 -69.2L68.6 -68.6L73.2 -67.0L76.6 -64.3L78.7 -60.4L79.5 -55.7L79.1 -50.4L77.9 -45.0L76.4 -39.8L75.2 -35.0L74.6 -30.9L75.2 -27.4L77.0 -24.3L80.1 -21.5L84.1 -18.7L88.6 -15.6L93.0 -12.2L96.7 -8.5L99.1 -4.3Z"
          />
          <Path
            id="hole-1-cookie-morph-round"
            d="M100.0 0.0L99.9 4.4L99.6 8.7L99.1 13.1L98.5 17.4L97.6 21.6L96.6 25.9L95.4 30.1L94.0 34.2L92.4 38.3L90.6 42.3L88.7 46.2L86.6 50.0L84.3 53.7L81.9 57.4L79.3 60.9L76.6 64.3L73.7 67.6L70.7 70.7L67.6 73.7L64.3 76.6L60.9 79.3L57.4 81.9L53.7 84.3L50.0 86.6L46.2 88.7L42.3 90.6L38.3 92.4L34.2 94.0L30.1 95.4L25.9 96.6L21.6 97.6L17.4 98.5L13.1 99.1L8.7 99.6L4.4 99.9L0.0 100.0L-4.4 99.9L-8.7 99.6L-13.1 99.1L-17.4 98.5L-21.6 97.6L-25.9 96.6L-30.1 95.4L-34.2 94.0L-38.3 92.4L-42.3 90.6L-46.2 88.7L-50.0 86.6L-53.7 84.3L-57.4 81.9L-60.9 79.3L-64.3 76.6L-67.6 73.7L-70.7 70.7L-73.7 67.6L-76.6 64.3L-79.3 60.9L-81.9 57.4L-84.3 53.7L-86.6 50.0L-88.7 46.2L-90.6 42.3L-92.4 38.3L-94.0 34.2L-95.4 30.1L-96.6 25.9L-97.6 21.6L-98.5 17.4L-99.1 13.1L-99.6 8.7L-99.9 4.4L-100.0 0.0L-99.9 -4.4L-99.6 -8.7L-99.1 -13.1L-98.5 -17.4L-97.6 -21.6L-96.6 -25.9L-95.4 -30.1L-94.0 -34.2L-92.4 -38.3L-90.6 -42.3L-88.7 -46.2L-86.6 -50.0L-84.3 -53.7L-81.9 -57.4L-79.3 -60.9L-76.6 -64.3L-73.7 -67.6L-70.7 -70.7L-67.6 -73.7L-64.3 -76.6L-60.9 -79.3L-57.4 -81.9L-53.7 -84.3L-50.0 -86.6L-46.2 -88.7L-42.3 -90.6L-38.3 -92.4L-34.2 -94.0L-30.1 -95.4L-25.9 -96.6L-21.6 -97.6L-17.4 -98.5L-13.1 -99.1L-8.7 -99.6L-4.4 -99.9L-0.0 -100.0L4.4 -99.9L8.7 -99.6L13.1 -99.1L17.4 -98.5L21.6 -97.6L25.9 -96.6L30.1 -95.4L34.2 -94.0L38.3 -92.4L42.3 -90.6L46.2 -88.7L50.0 -86.6L53.7 -84.3L57.4 -81.9L60.9 -79.3L64.3 -76.6L67.6 -73.7L70.7 -70.7L73.7 -67.6L76.6 -64.3L79.3 -60.9L81.9 -57.4L84.3 -53.7L86.6 -50.0L88.7 -46.2L90.6 -42.3L92.4 -38.3L94.0 -34.2L95.4 -30.1L96.6 -25.9L97.6 -21.6L98.5 -17.4L99.1 -13.1L99.6 -8.7L99.9 -4.4Z"
          />
        </Morph>
      </Group>
    </Subtract>
    <Subtract
      id="hole-1-clover"
      when={hole === 'clover'}
      fill={
        palette === 'tertiary'
          ? '{md.sys.color.tertiary-container}'
          : palette === 'secondary'
            ? '{md.sys.color.secondary-container}'
            : palette === 'inverse'
              ? '{md.sys.color.primary}'
              : palette === 'surface'
                ? '{md.sys.color.surface-container}'
                : '{md.sys.color.primary-container}'
      }
      opacity={(t) => {
        const L = duration > 0 ? duration : 1.2;
        const hd = clamp(hold, 0, L * 0.6);
        const half = (L - hd) / 2;
        const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
        const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
        const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0.22) / 0.78, 0, 1), 1);
        const turn = reveal <= 0 ? spin * (g - 1) * -1 : -spin * g * -1;
        const cx = clamp(fromX, 0, 1) * 1920;
        const cy = clamp(fromY, 0, 1) * 1080;
        const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
        return reveal > 0 && g < 1 ? 1 : 0;
      }}
    >
      <Rect id="hole-1-clover-frame" x={960} y={540} w={1920 * 1.4} h={1080 + 1920 * 0.4} />
      <Group
        id="hole-1-clover-at"
        x={clamp(fromX, 0, 1) * 1920}
        y={clamp(fromY, 0, 1) * 1080}
        scale={(t) => {
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0.22) / 0.78, 0, 1), 1);
          const turn = reveal <= 0 ? spin * (g - 1) * -1 : -spin * g * -1;
          const cx = clamp(fromX, 0, 1) * 1920;
          const cy = clamp(fromY, 0, 1) * 1080;
          const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
          return (far * g) / 100;
        }}
        rotate={(t) => {
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0.22) / 0.78, 0, 1), 1);
          const turn = reveal <= 0 ? spin * (g - 1) * -1 : -spin * g * -1;
          const cx = clamp(fromX, 0, 1) * 1920;
          const cy = clamp(fromY, 0, 1) * 1080;
          const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
          return turn;
        }}
      >
        <Morph
          id="hole-1-clover-morph"
          progress={(t) => {
            const L = duration > 0 ? duration : 1.2;
            const hd = clamp(hold, 0, L * 0.6);
            const half = (L - hd) / 2;
            const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
            const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
            const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0.22) / 0.78, 0, 1), 1);
            const turn = reveal <= 0 ? spin * (g - 1) * -1 : -spin * g * -1;
            const cx = clamp(fromX, 0, 1) * 1920;
            const cy = clamp(fromY, 0, 1) * 1080;
            const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
            return g;
          }}
        >
          <Path
            id="hole-1-clover-morph-shape"
            d="M100.0 0.0L99.8 4.4L99.2 8.7L98.2 12.9L96.8 17.1L95.1 21.1L93.0 24.9L90.5 28.5L87.8 32.0L84.8 35.1L81.6 38.0L78.1 40.7L74.5 43.0L70.7 45.0L66.8 46.8L62.9 48.2L58.9 49.4L54.9 50.3L50.9 50.9L50.3 54.9L49.4 58.9L48.2 62.9L46.8 66.8L45.0 70.7L43.0 74.5L40.7 78.1L38.0 81.6L35.1 84.8L32.0 87.8L28.5 90.5L24.9 93.0L21.1 95.1L17.1 96.8L12.9 98.2L8.7 99.2L4.4 99.8L0.0 100.0L-4.4 99.8L-8.7 99.2L-12.9 98.2L-17.1 96.8L-21.1 95.1L-24.9 93.0L-28.5 90.5L-32.0 87.8L-35.1 84.8L-38.0 81.6L-40.7 78.1L-43.0 74.5L-45.0 70.7L-46.8 66.8L-48.2 62.9L-49.4 58.9L-50.3 54.9L-50.9 50.9L-54.9 50.3L-58.9 49.4L-62.9 48.2L-66.8 46.8L-70.7 45.0L-74.5 43.0L-78.1 40.7L-81.6 38.0L-84.8 35.1L-87.8 32.0L-90.5 28.5L-93.0 24.9L-95.1 21.1L-96.8 17.1L-98.2 12.9L-99.2 8.7L-99.8 4.4L-100.0 0.0L-99.8 -4.4L-99.2 -8.7L-98.2 -12.9L-96.8 -17.1L-95.1 -21.1L-93.0 -24.9L-90.5 -28.5L-87.8 -32.0L-84.8 -35.1L-81.6 -38.0L-78.1 -40.7L-74.5 -43.0L-70.7 -45.0L-66.8 -46.8L-62.9 -48.2L-58.9 -49.4L-54.9 -50.3L-50.9 -50.9L-50.3 -54.9L-49.4 -58.9L-48.2 -62.9L-46.8 -66.8L-45.0 -70.7L-43.0 -74.5L-40.7 -78.1L-38.0 -81.6L-35.1 -84.8L-32.0 -87.8L-28.5 -90.5L-24.9 -93.0L-21.1 -95.1L-17.1 -96.8L-12.9 -98.2L-8.7 -99.2L-4.4 -99.8L-0.0 -100.0L4.4 -99.8L8.7 -99.2L12.9 -98.2L17.1 -96.8L21.1 -95.1L24.9 -93.0L28.5 -90.5L32.0 -87.8L35.1 -84.8L38.0 -81.6L40.7 -78.1L43.0 -74.5L45.0 -70.7L46.8 -66.8L48.2 -62.9L49.4 -58.9L50.3 -54.9L50.9 -50.9L54.9 -50.3L58.9 -49.4L62.9 -48.2L66.8 -46.8L70.7 -45.0L74.5 -43.0L78.1 -40.7L81.6 -38.0L84.8 -35.1L87.8 -32.0L90.5 -28.5L93.0 -24.9L95.1 -21.1L96.8 -17.1L98.2 -12.9L99.2 -8.7L99.8 -4.4Z"
          />
          <Path
            id="hole-1-clover-morph-round"
            d="M100.0 0.0L99.9 4.4L99.6 8.7L99.1 13.1L98.5 17.4L97.6 21.6L96.6 25.9L95.4 30.1L94.0 34.2L92.4 38.3L90.6 42.3L88.7 46.2L86.6 50.0L84.3 53.7L81.9 57.4L79.3 60.9L76.6 64.3L73.7 67.6L70.7 70.7L67.6 73.7L64.3 76.6L60.9 79.3L57.4 81.9L53.7 84.3L50.0 86.6L46.2 88.7L42.3 90.6L38.3 92.4L34.2 94.0L30.1 95.4L25.9 96.6L21.6 97.6L17.4 98.5L13.1 99.1L8.7 99.6L4.4 99.9L0.0 100.0L-4.4 99.9L-8.7 99.6L-13.1 99.1L-17.4 98.5L-21.6 97.6L-25.9 96.6L-30.1 95.4L-34.2 94.0L-38.3 92.4L-42.3 90.6L-46.2 88.7L-50.0 86.6L-53.7 84.3L-57.4 81.9L-60.9 79.3L-64.3 76.6L-67.6 73.7L-70.7 70.7L-73.7 67.6L-76.6 64.3L-79.3 60.9L-81.9 57.4L-84.3 53.7L-86.6 50.0L-88.7 46.2L-90.6 42.3L-92.4 38.3L-94.0 34.2L-95.4 30.1L-96.6 25.9L-97.6 21.6L-98.5 17.4L-99.1 13.1L-99.6 8.7L-99.9 4.4L-100.0 0.0L-99.9 -4.4L-99.6 -8.7L-99.1 -13.1L-98.5 -17.4L-97.6 -21.6L-96.6 -25.9L-95.4 -30.1L-94.0 -34.2L-92.4 -38.3L-90.6 -42.3L-88.7 -46.2L-86.6 -50.0L-84.3 -53.7L-81.9 -57.4L-79.3 -60.9L-76.6 -64.3L-73.7 -67.6L-70.7 -70.7L-67.6 -73.7L-64.3 -76.6L-60.9 -79.3L-57.4 -81.9L-53.7 -84.3L-50.0 -86.6L-46.2 -88.7L-42.3 -90.6L-38.3 -92.4L-34.2 -94.0L-30.1 -95.4L-25.9 -96.6L-21.6 -97.6L-17.4 -98.5L-13.1 -99.1L-8.7 -99.6L-4.4 -99.9L-0.0 -100.0L4.4 -99.9L8.7 -99.6L13.1 -99.1L17.4 -98.5L21.6 -97.6L25.9 -96.6L30.1 -95.4L34.2 -94.0L38.3 -92.4L42.3 -90.6L46.2 -88.7L50.0 -86.6L53.7 -84.3L57.4 -81.9L60.9 -79.3L64.3 -76.6L67.6 -73.7L70.7 -70.7L73.7 -67.6L76.6 -64.3L79.3 -60.9L81.9 -57.4L84.3 -53.7L86.6 -50.0L88.7 -46.2L90.6 -42.3L92.4 -38.3L94.0 -34.2L95.4 -30.1L96.6 -25.9L97.6 -21.6L98.5 -17.4L99.1 -13.1L99.6 -8.7L99.9 -4.4Z"
          />
        </Morph>
      </Group>
    </Subtract>
    <Subtract
      id="hole-1-burst"
      when={hole === 'burst'}
      fill={
        palette === 'tertiary'
          ? '{md.sys.color.tertiary-container}'
          : palette === 'secondary'
            ? '{md.sys.color.secondary-container}'
            : palette === 'inverse'
              ? '{md.sys.color.primary}'
              : palette === 'surface'
                ? '{md.sys.color.surface-container}'
                : '{md.sys.color.primary-container}'
      }
      opacity={(t) => {
        const L = duration > 0 ? duration : 1.2;
        const hd = clamp(hold, 0, L * 0.6);
        const half = (L - hd) / 2;
        const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
        const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
        const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0.22) / 0.78, 0, 1), 1);
        const turn = reveal <= 0 ? spin * (g - 1) * -1 : -spin * g * -1;
        const cx = clamp(fromX, 0, 1) * 1920;
        const cy = clamp(fromY, 0, 1) * 1080;
        const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
        return reveal > 0 && g < 1 ? 1 : 0;
      }}
    >
      <Rect id="hole-1-burst-frame" x={960} y={540} w={1920 * 1.4} h={1080 + 1920 * 0.4} />
      <Group
        id="hole-1-burst-at"
        x={clamp(fromX, 0, 1) * 1920}
        y={clamp(fromY, 0, 1) * 1080}
        scale={(t) => {
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0.22) / 0.78, 0, 1), 1);
          const turn = reveal <= 0 ? spin * (g - 1) * -1 : -spin * g * -1;
          const cx = clamp(fromX, 0, 1) * 1920;
          const cy = clamp(fromY, 0, 1) * 1080;
          const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
          return (far * g) / 100;
        }}
        rotate={(t) => {
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0.22) / 0.78, 0, 1), 1);
          const turn = reveal <= 0 ? spin * (g - 1) * -1 : -spin * g * -1;
          const cx = clamp(fromX, 0, 1) * 1920;
          const cy = clamp(fromY, 0, 1) * 1080;
          const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
          return turn;
        }}
      >
        <Morph
          id="hole-1-burst-morph"
          progress={(t) => {
            const L = duration > 0 ? duration : 1.2;
            const hd = clamp(hold, 0, L * 0.6);
            const half = (L - hd) / 2;
            const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
            const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
            const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0.22) / 0.78, 0, 1), 1);
            const turn = reveal <= 0 ? spin * (g - 1) * -1 : -spin * g * -1;
            const cx = clamp(fromX, 0, 1) * 1920;
            const cy = clamp(fromY, 0, 1) * 1080;
            const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
            return g;
          }}
        >
          <Path
            id="hole-1-burst-morph-shape"
            d="M100.0 0.0L96.0 4.2L85.7 7.5L73.5 9.7L64.0 11.3L59.3 13.1L58.0 15.5L57.9 18.3L61.1 22.2L68.5 28.4L77.9 36.3L85.2 44.4L86.6 50.0L81.0 51.6L70.4 49.3L58.8 45.1L49.8 41.8L44.7 41.0L42.4 42.4L41.0 44.7L41.8 49.8L45.1 58.8L49.3 70.4L51.6 81.0L50.0 86.6L44.4 85.2L36.3 77.9L28.4 68.5L22.2 61.1L18.3 57.9L15.5 58.0L13.1 59.3L11.3 64.0L9.7 73.5L7.5 85.7L4.2 96.0L0.0 100.0L-4.2 96.0L-7.5 85.7L-9.7 73.5L-11.3 64.0L-13.1 59.3L-15.5 58.0L-18.3 57.9L-22.2 61.1L-28.4 68.5L-36.3 77.9L-44.4 85.2L-50.0 86.6L-51.6 81.0L-49.3 70.4L-45.1 58.8L-41.8 49.8L-41.0 44.7L-42.4 42.4L-44.7 41.0L-49.8 41.8L-58.8 45.1L-70.4 49.3L-81.0 51.6L-86.6 50.0L-85.2 44.4L-77.9 36.3L-68.5 28.4L-61.1 22.2L-57.9 18.3L-58.0 15.5L-59.3 13.1L-64.0 11.3L-73.5 9.7L-85.7 7.5L-96.0 4.2L-100.0 0.0L-96.0 -4.2L-85.7 -7.5L-73.5 -9.7L-64.0 -11.3L-59.3 -13.1L-58.0 -15.5L-57.9 -18.3L-61.1 -22.2L-68.5 -28.4L-77.9 -36.3L-85.2 -44.4L-86.6 -50.0L-81.0 -51.6L-70.4 -49.3L-58.8 -45.1L-49.8 -41.8L-44.7 -41.0L-42.4 -42.4L-41.0 -44.7L-41.8 -49.8L-45.1 -58.8L-49.3 -70.4L-51.6 -81.0L-50.0 -86.6L-44.4 -85.2L-36.3 -77.9L-28.4 -68.5L-22.2 -61.1L-18.3 -57.9L-15.5 -58.0L-13.1 -59.3L-11.3 -64.0L-9.7 -73.5L-7.5 -85.7L-4.2 -96.0L-0.0 -100.0L4.2 -96.0L7.5 -85.7L9.7 -73.5L11.3 -64.0L13.1 -59.3L15.5 -58.0L18.3 -57.9L22.2 -61.1L28.4 -68.5L36.3 -77.9L44.4 -85.2L50.0 -86.6L51.6 -81.0L49.3 -70.4L45.1 -58.8L41.8 -49.8L41.0 -44.7L42.4 -42.4L44.7 -41.0L49.8 -41.8L58.8 -45.1L70.4 -49.3L81.0 -51.6L86.6 -50.0L85.2 -44.4L77.9 -36.3L68.5 -28.4L61.1 -22.2L57.9 -18.3L58.0 -15.5L59.3 -13.1L64.0 -11.3L73.5 -9.7L85.7 -7.5L96.0 -4.2Z"
          />
          <Path
            id="hole-1-burst-morph-round"
            d="M100.0 0.0L99.9 4.4L99.6 8.7L99.1 13.1L98.5 17.4L97.6 21.6L96.6 25.9L95.4 30.1L94.0 34.2L92.4 38.3L90.6 42.3L88.7 46.2L86.6 50.0L84.3 53.7L81.9 57.4L79.3 60.9L76.6 64.3L73.7 67.6L70.7 70.7L67.6 73.7L64.3 76.6L60.9 79.3L57.4 81.9L53.7 84.3L50.0 86.6L46.2 88.7L42.3 90.6L38.3 92.4L34.2 94.0L30.1 95.4L25.9 96.6L21.6 97.6L17.4 98.5L13.1 99.1L8.7 99.6L4.4 99.9L0.0 100.0L-4.4 99.9L-8.7 99.6L-13.1 99.1L-17.4 98.5L-21.6 97.6L-25.9 96.6L-30.1 95.4L-34.2 94.0L-38.3 92.4L-42.3 90.6L-46.2 88.7L-50.0 86.6L-53.7 84.3L-57.4 81.9L-60.9 79.3L-64.3 76.6L-67.6 73.7L-70.7 70.7L-73.7 67.6L-76.6 64.3L-79.3 60.9L-81.9 57.4L-84.3 53.7L-86.6 50.0L-88.7 46.2L-90.6 42.3L-92.4 38.3L-94.0 34.2L-95.4 30.1L-96.6 25.9L-97.6 21.6L-98.5 17.4L-99.1 13.1L-99.6 8.7L-99.9 4.4L-100.0 0.0L-99.9 -4.4L-99.6 -8.7L-99.1 -13.1L-98.5 -17.4L-97.6 -21.6L-96.6 -25.9L-95.4 -30.1L-94.0 -34.2L-92.4 -38.3L-90.6 -42.3L-88.7 -46.2L-86.6 -50.0L-84.3 -53.7L-81.9 -57.4L-79.3 -60.9L-76.6 -64.3L-73.7 -67.6L-70.7 -70.7L-67.6 -73.7L-64.3 -76.6L-60.9 -79.3L-57.4 -81.9L-53.7 -84.3L-50.0 -86.6L-46.2 -88.7L-42.3 -90.6L-38.3 -92.4L-34.2 -94.0L-30.1 -95.4L-25.9 -96.6L-21.6 -97.6L-17.4 -98.5L-13.1 -99.1L-8.7 -99.6L-4.4 -99.9L-0.0 -100.0L4.4 -99.9L8.7 -99.6L13.1 -99.1L17.4 -98.5L21.6 -97.6L25.9 -96.6L30.1 -95.4L34.2 -94.0L38.3 -92.4L42.3 -90.6L46.2 -88.7L50.0 -86.6L53.7 -84.3L57.4 -81.9L60.9 -79.3L64.3 -76.6L67.6 -73.7L70.7 -70.7L73.7 -67.6L76.6 -64.3L79.3 -60.9L81.9 -57.4L84.3 -53.7L86.6 -50.0L88.7 -46.2L90.6 -42.3L92.4 -38.3L94.0 -34.2L95.4 -30.1L96.6 -25.9L97.6 -21.6L98.5 -17.4L99.1 -13.1L99.6 -8.7L99.9 -4.4Z"
          />
        </Morph>
      </Group>
    </Subtract>
    <Subtract
      id="hole-1-flower"
      when={hole === 'flower'}
      fill={
        palette === 'tertiary'
          ? '{md.sys.color.tertiary-container}'
          : palette === 'secondary'
            ? '{md.sys.color.secondary-container}'
            : palette === 'inverse'
              ? '{md.sys.color.primary}'
              : palette === 'surface'
                ? '{md.sys.color.surface-container}'
                : '{md.sys.color.primary-container}'
      }
      opacity={(t) => {
        const L = duration > 0 ? duration : 1.2;
        const hd = clamp(hold, 0, L * 0.6);
        const half = (L - hd) / 2;
        const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
        const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
        const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0.22) / 0.78, 0, 1), 1);
        const turn = reveal <= 0 ? spin * (g - 1) * -1 : -spin * g * -1;
        const cx = clamp(fromX, 0, 1) * 1920;
        const cy = clamp(fromY, 0, 1) * 1080;
        const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
        return reveal > 0 && g < 1 ? 1 : 0;
      }}
    >
      <Rect id="hole-1-flower-frame" x={960} y={540} w={1920 * 1.4} h={1080 + 1920 * 0.4} />
      <Group
        id="hole-1-flower-at"
        x={clamp(fromX, 0, 1) * 1920}
        y={clamp(fromY, 0, 1) * 1080}
        scale={(t) => {
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0.22) / 0.78, 0, 1), 1);
          const turn = reveal <= 0 ? spin * (g - 1) * -1 : -spin * g * -1;
          const cx = clamp(fromX, 0, 1) * 1920;
          const cy = clamp(fromY, 0, 1) * 1080;
          const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
          return (far * g) / 100;
        }}
        rotate={(t) => {
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0.22) / 0.78, 0, 1), 1);
          const turn = reveal <= 0 ? spin * (g - 1) * -1 : -spin * g * -1;
          const cx = clamp(fromX, 0, 1) * 1920;
          const cy = clamp(fromY, 0, 1) * 1080;
          const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
          return turn;
        }}
      >
        <Morph
          id="hole-1-flower-morph"
          progress={(t) => {
            const L = duration > 0 ? duration : 1.2;
            const hd = clamp(hold, 0, L * 0.6);
            const half = (L - hd) / 2;
            const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
            const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
            const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0.22) / 0.78, 0, 1), 1);
            const turn = reveal <= 0 ? spin * (g - 1) * -1 : -spin * g * -1;
            const cx = clamp(fromX, 0, 1) * 1920;
            const cy = clamp(fromY, 0, 1) * 1080;
            const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
            return g;
          }}
        >
          <Path
            id="hole-1-flower-morph-shape"
            d="M100.0 0.0L99.2 4.3L96.7 8.5L92.8 12.2L87.6 15.5L81.7 18.1L75.3 20.2L69.0 21.7L63.0 22.9L57.7 23.9L53.4 24.9L50.3 26.2L48.5 28.0L47.9 30.5L48.3 33.8L49.5 38.0L51.3 43.1L53.3 48.8L55.2 55.2L56.5 61.7L57.2 68.2L57.0 74.2L55.7 79.5L53.3 83.7L50.0 86.6L45.8 88.0L41.0 88.0L35.8 86.4L30.4 83.6L25.2 79.8L20.2 75.3L15.6 70.6L11.6 66.0L8.2 61.9L5.1 58.7L2.5 56.7L0.0 56.0L-2.5 56.7L-5.1 58.7L-8.2 61.9L-11.6 66.0L-15.6 70.6L-20.2 75.3L-25.2 79.8L-30.4 83.6L-35.8 86.4L-41.0 88.0L-45.8 88.0L-50.0 86.6L-53.3 83.7L-55.7 79.5L-57.0 74.2L-57.2 68.2L-56.5 61.7L-55.2 55.2L-53.3 48.8L-51.3 43.1L-49.5 38.0L-48.3 33.8L-47.9 30.5L-48.5 28.0L-50.3 26.2L-53.4 24.9L-57.7 23.9L-63.0 22.9L-69.0 21.7L-75.3 20.2L-81.7 18.1L-87.6 15.5L-92.8 12.2L-96.7 8.5L-99.2 4.3L-100.0 0.0L-99.2 -4.3L-96.7 -8.5L-92.8 -12.2L-87.6 -15.5L-81.7 -18.1L-75.3 -20.2L-69.0 -21.7L-63.0 -22.9L-57.7 -23.9L-53.4 -24.9L-50.3 -26.2L-48.5 -28.0L-47.9 -30.5L-48.3 -33.8L-49.5 -38.0L-51.3 -43.1L-53.3 -48.8L-55.2 -55.2L-56.5 -61.7L-57.2 -68.2L-57.0 -74.2L-55.7 -79.5L-53.3 -83.7L-50.0 -86.6L-45.8 -88.0L-41.0 -88.0L-35.8 -86.4L-30.4 -83.6L-25.2 -79.8L-20.2 -75.3L-15.6 -70.6L-11.6 -66.0L-8.2 -61.9L-5.1 -58.7L-2.5 -56.7L-0.0 -56.0L2.5 -56.7L5.1 -58.7L8.2 -61.9L11.6 -66.0L15.6 -70.6L20.2 -75.3L25.2 -79.8L30.4 -83.6L35.8 -86.4L41.0 -88.0L45.8 -88.0L50.0 -86.6L53.3 -83.7L55.7 -79.5L57.0 -74.2L57.2 -68.2L56.5 -61.7L55.2 -55.2L53.3 -48.8L51.3 -43.1L49.5 -38.0L48.3 -33.8L47.9 -30.5L48.5 -28.0L50.3 -26.2L53.4 -24.9L57.7 -23.9L63.0 -22.9L69.0 -21.7L75.3 -20.2L81.7 -18.1L87.6 -15.5L92.8 -12.2L96.7 -8.5L99.2 -4.3Z"
          />
          <Path
            id="hole-1-flower-morph-round"
            d="M100.0 0.0L99.9 4.4L99.6 8.7L99.1 13.1L98.5 17.4L97.6 21.6L96.6 25.9L95.4 30.1L94.0 34.2L92.4 38.3L90.6 42.3L88.7 46.2L86.6 50.0L84.3 53.7L81.9 57.4L79.3 60.9L76.6 64.3L73.7 67.6L70.7 70.7L67.6 73.7L64.3 76.6L60.9 79.3L57.4 81.9L53.7 84.3L50.0 86.6L46.2 88.7L42.3 90.6L38.3 92.4L34.2 94.0L30.1 95.4L25.9 96.6L21.6 97.6L17.4 98.5L13.1 99.1L8.7 99.6L4.4 99.9L0.0 100.0L-4.4 99.9L-8.7 99.6L-13.1 99.1L-17.4 98.5L-21.6 97.6L-25.9 96.6L-30.1 95.4L-34.2 94.0L-38.3 92.4L-42.3 90.6L-46.2 88.7L-50.0 86.6L-53.7 84.3L-57.4 81.9L-60.9 79.3L-64.3 76.6L-67.6 73.7L-70.7 70.7L-73.7 67.6L-76.6 64.3L-79.3 60.9L-81.9 57.4L-84.3 53.7L-86.6 50.0L-88.7 46.2L-90.6 42.3L-92.4 38.3L-94.0 34.2L-95.4 30.1L-96.6 25.9L-97.6 21.6L-98.5 17.4L-99.1 13.1L-99.6 8.7L-99.9 4.4L-100.0 0.0L-99.9 -4.4L-99.6 -8.7L-99.1 -13.1L-98.5 -17.4L-97.6 -21.6L-96.6 -25.9L-95.4 -30.1L-94.0 -34.2L-92.4 -38.3L-90.6 -42.3L-88.7 -46.2L-86.6 -50.0L-84.3 -53.7L-81.9 -57.4L-79.3 -60.9L-76.6 -64.3L-73.7 -67.6L-70.7 -70.7L-67.6 -73.7L-64.3 -76.6L-60.9 -79.3L-57.4 -81.9L-53.7 -84.3L-50.0 -86.6L-46.2 -88.7L-42.3 -90.6L-38.3 -92.4L-34.2 -94.0L-30.1 -95.4L-25.9 -96.6L-21.6 -97.6L-17.4 -98.5L-13.1 -99.1L-8.7 -99.6L-4.4 -99.9L-0.0 -100.0L4.4 -99.9L8.7 -99.6L13.1 -99.1L17.4 -98.5L21.6 -97.6L25.9 -96.6L30.1 -95.4L34.2 -94.0L38.3 -92.4L42.3 -90.6L46.2 -88.7L50.0 -86.6L53.7 -84.3L57.4 -81.9L60.9 -79.3L64.3 -76.6L67.6 -73.7L70.7 -70.7L73.7 -67.6L76.6 -64.3L79.3 -60.9L81.9 -57.4L84.3 -53.7L86.6 -50.0L88.7 -46.2L90.6 -42.3L92.4 -38.3L94.0 -34.2L95.4 -30.1L96.6 -25.9L97.6 -21.6L98.5 -17.4L99.1 -13.1L99.6 -8.7L99.9 -4.4Z"
          />
        </Morph>
      </Group>
    </Subtract>
    <Subtract
      id="hole-1-circle"
      when={!(hole === 'cookie' || hole === 'clover' || hole === 'burst' || hole === 'flower')}
      fill={
        palette === 'tertiary'
          ? '{md.sys.color.tertiary-container}'
          : palette === 'secondary'
            ? '{md.sys.color.secondary-container}'
            : palette === 'inverse'
              ? '{md.sys.color.primary}'
              : palette === 'surface'
                ? '{md.sys.color.surface-container}'
                : '{md.sys.color.primary-container}'
      }
      opacity={(t) => {
        const L = duration > 0 ? duration : 1.2;
        const hd = clamp(hold, 0, L * 0.6);
        const half = (L - hd) / 2;
        const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
        const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
        const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0.22) / 0.78, 0, 1), 1);
        const turn = reveal <= 0 ? spin * (g - 1) * -1 : -spin * g * -1;
        const cx = clamp(fromX, 0, 1) * 1920;
        const cy = clamp(fromY, 0, 1) * 1080;
        const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
        return reveal > 0 && g < 1 ? 1 : 0;
      }}
    >
      <Rect id="hole-1-circle-frame" x={960} y={540} w={1920 * 1.4} h={1080 + 1920 * 0.4} />
      <Group
        id="hole-1-circle-at"
        x={clamp(fromX, 0, 1) * 1920}
        y={clamp(fromY, 0, 1) * 1080}
        scale={(t) => {
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0.22) / 0.78, 0, 1), 1);
          const turn = reveal <= 0 ? spin * (g - 1) * -1 : -spin * g * -1;
          const cx = clamp(fromX, 0, 1) * 1920;
          const cy = clamp(fromY, 0, 1) * 1080;
          const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
          return (far * g) / 100;
        }}
        rotate={(t) => {
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0.22) / 0.78, 0, 1), 1);
          const turn = reveal <= 0 ? spin * (g - 1) * -1 : -spin * g * -1;
          const cx = clamp(fromX, 0, 1) * 1920;
          const cy = clamp(fromY, 0, 1) * 1080;
          const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
          return turn;
        }}
      >
        <Morph
          id="hole-1-circle-morph"
          progress={(t) => {
            const L = duration > 0 ? duration : 1.2;
            const hd = clamp(hold, 0, L * 0.6);
            const half = (L - hd) / 2;
            const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
            const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
            const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0.22) / 0.78, 0, 1), 1);
            const turn = reveal <= 0 ? spin * (g - 1) * -1 : -spin * g * -1;
            const cx = clamp(fromX, 0, 1) * 1920;
            const cy = clamp(fromY, 0, 1) * 1080;
            const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
            return g;
          }}
        >
          <Path
            id="hole-1-circle-morph-shape"
            d="M100.0 0.0L99.9 4.4L99.6 8.7L99.1 13.1L98.5 17.4L97.6 21.6L96.6 25.9L95.4 30.1L94.0 34.2L92.4 38.3L90.6 42.3L88.7 46.2L86.6 50.0L84.3 53.7L81.9 57.4L79.3 60.9L76.6 64.3L73.7 67.6L70.7 70.7L67.6 73.7L64.3 76.6L60.9 79.3L57.4 81.9L53.7 84.3L50.0 86.6L46.2 88.7L42.3 90.6L38.3 92.4L34.2 94.0L30.1 95.4L25.9 96.6L21.6 97.6L17.4 98.5L13.1 99.1L8.7 99.6L4.4 99.9L0.0 100.0L-4.4 99.9L-8.7 99.6L-13.1 99.1L-17.4 98.5L-21.6 97.6L-25.9 96.6L-30.1 95.4L-34.2 94.0L-38.3 92.4L-42.3 90.6L-46.2 88.7L-50.0 86.6L-53.7 84.3L-57.4 81.9L-60.9 79.3L-64.3 76.6L-67.6 73.7L-70.7 70.7L-73.7 67.6L-76.6 64.3L-79.3 60.9L-81.9 57.4L-84.3 53.7L-86.6 50.0L-88.7 46.2L-90.6 42.3L-92.4 38.3L-94.0 34.2L-95.4 30.1L-96.6 25.9L-97.6 21.6L-98.5 17.4L-99.1 13.1L-99.6 8.7L-99.9 4.4L-100.0 0.0L-99.9 -4.4L-99.6 -8.7L-99.1 -13.1L-98.5 -17.4L-97.6 -21.6L-96.6 -25.9L-95.4 -30.1L-94.0 -34.2L-92.4 -38.3L-90.6 -42.3L-88.7 -46.2L-86.6 -50.0L-84.3 -53.7L-81.9 -57.4L-79.3 -60.9L-76.6 -64.3L-73.7 -67.6L-70.7 -70.7L-67.6 -73.7L-64.3 -76.6L-60.9 -79.3L-57.4 -81.9L-53.7 -84.3L-50.0 -86.6L-46.2 -88.7L-42.3 -90.6L-38.3 -92.4L-34.2 -94.0L-30.1 -95.4L-25.9 -96.6L-21.6 -97.6L-17.4 -98.5L-13.1 -99.1L-8.7 -99.6L-4.4 -99.9L-0.0 -100.0L4.4 -99.9L8.7 -99.6L13.1 -99.1L17.4 -98.5L21.6 -97.6L25.9 -96.6L30.1 -95.4L34.2 -94.0L38.3 -92.4L42.3 -90.6L46.2 -88.7L50.0 -86.6L53.7 -84.3L57.4 -81.9L60.9 -79.3L64.3 -76.6L67.6 -73.7L70.7 -70.7L73.7 -67.6L76.6 -64.3L79.3 -60.9L81.9 -57.4L84.3 -53.7L86.6 -50.0L88.7 -46.2L90.6 -42.3L92.4 -38.3L94.0 -34.2L95.4 -30.1L96.6 -25.9L97.6 -21.6L98.5 -17.4L99.1 -13.1L99.6 -8.7L99.9 -4.4Z"
          />
          <Path
            id="hole-1-circle-morph-round"
            d="M100.0 0.0L99.9 4.4L99.6 8.7L99.1 13.1L98.5 17.4L97.6 21.6L96.6 25.9L95.4 30.1L94.0 34.2L92.4 38.3L90.6 42.3L88.7 46.2L86.6 50.0L84.3 53.7L81.9 57.4L79.3 60.9L76.6 64.3L73.7 67.6L70.7 70.7L67.6 73.7L64.3 76.6L60.9 79.3L57.4 81.9L53.7 84.3L50.0 86.6L46.2 88.7L42.3 90.6L38.3 92.4L34.2 94.0L30.1 95.4L25.9 96.6L21.6 97.6L17.4 98.5L13.1 99.1L8.7 99.6L4.4 99.9L0.0 100.0L-4.4 99.9L-8.7 99.6L-13.1 99.1L-17.4 98.5L-21.6 97.6L-25.9 96.6L-30.1 95.4L-34.2 94.0L-38.3 92.4L-42.3 90.6L-46.2 88.7L-50.0 86.6L-53.7 84.3L-57.4 81.9L-60.9 79.3L-64.3 76.6L-67.6 73.7L-70.7 70.7L-73.7 67.6L-76.6 64.3L-79.3 60.9L-81.9 57.4L-84.3 53.7L-86.6 50.0L-88.7 46.2L-90.6 42.3L-92.4 38.3L-94.0 34.2L-95.4 30.1L-96.6 25.9L-97.6 21.6L-98.5 17.4L-99.1 13.1L-99.6 8.7L-99.9 4.4L-100.0 0.0L-99.9 -4.4L-99.6 -8.7L-99.1 -13.1L-98.5 -17.4L-97.6 -21.6L-96.6 -25.9L-95.4 -30.1L-94.0 -34.2L-92.4 -38.3L-90.6 -42.3L-88.7 -46.2L-86.6 -50.0L-84.3 -53.7L-81.9 -57.4L-79.3 -60.9L-76.6 -64.3L-73.7 -67.6L-70.7 -70.7L-67.6 -73.7L-64.3 -76.6L-60.9 -79.3L-57.4 -81.9L-53.7 -84.3L-50.0 -86.6L-46.2 -88.7L-42.3 -90.6L-38.3 -92.4L-34.2 -94.0L-30.1 -95.4L-25.9 -96.6L-21.6 -97.6L-17.4 -98.5L-13.1 -99.1L-8.7 -99.6L-4.4 -99.9L-0.0 -100.0L4.4 -99.9L8.7 -99.6L13.1 -99.1L17.4 -98.5L21.6 -97.6L25.9 -96.6L30.1 -95.4L34.2 -94.0L38.3 -92.4L42.3 -90.6L46.2 -88.7L50.0 -86.6L53.7 -84.3L57.4 -81.9L60.9 -79.3L64.3 -76.6L67.6 -73.7L70.7 -70.7L73.7 -67.6L76.6 -64.3L79.3 -60.9L81.9 -57.4L84.3 -53.7L86.6 -50.0L88.7 -46.2L90.6 -42.3L92.4 -38.3L94.0 -34.2L95.4 -30.1L96.6 -25.9L97.6 -21.6L98.5 -17.4L99.1 -13.1L99.6 -8.7L99.9 -4.4Z"
          />
        </Morph>
      </Group>
    </Subtract>
    <Group
      id="cover-0"
      x={clamp(fromX, 0, 1) * 1920}
      y={clamp(fromY, 0, 1) * 1080}
      opacity={(t) => {
        const L = duration > 0 ? duration : 1.2;
        const hd = clamp(hold, 0, L * 0.6);
        const half = (L - hd) / 2;
        const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
        const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
        const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0.22) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0) / 0.78, 0, 1), 1);
        const turn = reveal <= 0 ? spin * (g - 1) * 1 : -spin * g * 1;
        const cx = clamp(fromX, 0, 1) * 1920;
        const cy = clamp(fromY, 0, 1) * 1080;
        const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
        return reveal <= 0 && g > 0 ? 1 : 0;
      }}
      scale={(t) => {
        const L = duration > 0 ? duration : 1.2;
        const hd = clamp(hold, 0, L * 0.6);
        const half = (L - hd) / 2;
        const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
        const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
        const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0.22) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0) / 0.78, 0, 1), 1);
        const turn = reveal <= 0 ? spin * (g - 1) * 1 : -spin * g * 1;
        const cx = clamp(fromX, 0, 1) * 1920;
        const cy = clamp(fromY, 0, 1) * 1080;
        const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
        return (far * g) / 100;
      }}
      rotate={(t) => {
        const L = duration > 0 ? duration : 1.2;
        const hd = clamp(hold, 0, L * 0.6);
        const half = (L - hd) / 2;
        const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
        const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
        const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0.22) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0) / 0.78, 0, 1), 1);
        const turn = reveal <= 0 ? spin * (g - 1) * 1 : -spin * g * 1;
        const cx = clamp(fromX, 0, 1) * 1920;
        const cy = clamp(fromY, 0, 1) * 1080;
        const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
        return turn;
      }}
      motionBlur={180}
    >
      <Union
        id="cover-0-cookie"
        when={shape === 'cookie'}
        fill={
          palette === 'tertiary'
            ? '{md.sys.color.tertiary}'
            : palette === 'secondary'
              ? '{md.sys.color.secondary}'
              : palette === 'inverse'
                ? '{md.sys.color.inverse-surface}'
                : palette === 'surface'
                  ? '{md.sys.color.surface-container-highest}'
                  : '{md.sys.color.primary}'
        }
      >
        <Morph
          id="cover-0-cookie-morph"
          progress={(t) => {
            const L = duration > 0 ? duration : 1.2;
            const hd = clamp(hold, 0, L * 0.6);
            const half = (L - hd) / 2;
            const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
            const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
            const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0.22) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0) / 0.78, 0, 1), 1);
            const turn = reveal <= 0 ? spin * (g - 1) * 1 : -spin * g * 1;
            const cx = clamp(fromX, 0, 1) * 1920;
            const cy = clamp(fromY, 0, 1) * 1080;
            const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
            return g * g;
          }}
        >
          <Path
            id="cover-0-cookie-morph-shape"
            d="M100.0 0.0L99.1 4.3L96.7 8.5L93.0 12.2L88.6 15.6L84.1 18.7L80.1 21.5L77.0 24.3L75.2 27.4L74.6 30.9L75.2 35.0L76.4 39.8L77.9 45.0L79.1 50.4L79.5 55.7L78.7 60.4L76.6 64.3L73.2 67.0L68.6 68.6L63.4 69.2L57.9 68.9L52.5 68.4L47.6 67.9L43.4 68.1L40.0 69.3L37.3 71.6L35.0 75.2L33.0 79.6L30.8 84.6L28.2 89.5L25.1 93.8L21.5 96.9L17.4 98.5L13.0 98.4L8.5 96.7L4.1 93.7L0.0 90.0L-3.8 86.1L-7.2 82.6L-10.5 80.1L-13.9 78.8L-17.5 78.8L-21.5 80.1L-25.9 82.2L-30.8 84.6L-35.9 86.7L-41.0 88.0L-45.8 88.0L-50.0 86.6L-53.3 83.7L-55.7 79.5L-57.1 74.4L-57.9 68.9L-58.2 63.5L-58.6 58.6L-59.5 54.6L-61.3 51.4L-64.1 49.2L-67.9 47.6L-72.7 46.3L-77.9 45.0L-83.2 43.3L-88.0 41.0L-91.7 38.0L-94.0 34.2L-94.6 29.8L-93.8 25.1L-91.6 20.3L-88.6 15.6L-85.4 11.2L-82.6 7.2L-80.7 3.5L-80.0 0.0L-80.7 -3.5L-82.6 -7.2L-85.4 -11.2L-88.6 -15.6L-91.6 -20.3L-93.8 -25.1L-94.6 -29.8L-94.0 -34.2L-91.7 -38.0L-88.0 -41.0L-83.2 -43.3L-77.9 -45.0L-72.7 -46.3L-67.9 -47.6L-64.1 -49.2L-61.3 -51.4L-59.5 -54.6L-58.6 -58.6L-58.2 -63.5L-57.9 -68.9L-57.1 -74.4L-55.7 -79.5L-53.3 -83.7L-50.0 -86.6L-45.8 -88.0L-41.0 -88.0L-35.9 -86.7L-30.8 -84.6L-25.9 -82.2L-21.5 -80.1L-17.5 -78.8L-13.9 -78.8L-10.5 -80.1L-7.2 -82.6L-3.8 -86.1L-0.0 -90.0L4.1 -93.7L8.5 -96.7L13.0 -98.4L17.4 -98.5L21.5 -96.9L25.1 -93.8L28.2 -89.5L30.8 -84.6L33.0 -79.6L35.0 -75.2L37.3 -71.6L40.0 -69.3L43.4 -68.1L47.6 -67.9L52.5 -68.4L57.9 -68.9L63.4 -69.2L68.6 -68.6L73.2 -67.0L76.6 -64.3L78.7 -60.4L79.5 -55.7L79.1 -50.4L77.9 -45.0L76.4 -39.8L75.2 -35.0L74.6 -30.9L75.2 -27.4L77.0 -24.3L80.1 -21.5L84.1 -18.7L88.6 -15.6L93.0 -12.2L96.7 -8.5L99.1 -4.3Z"
          />
          <Path
            id="cover-0-cookie-morph-round"
            d="M100.0 0.0L99.9 4.4L99.6 8.7L99.1 13.1L98.5 17.4L97.6 21.6L96.6 25.9L95.4 30.1L94.0 34.2L92.4 38.3L90.6 42.3L88.7 46.2L86.6 50.0L84.3 53.7L81.9 57.4L79.3 60.9L76.6 64.3L73.7 67.6L70.7 70.7L67.6 73.7L64.3 76.6L60.9 79.3L57.4 81.9L53.7 84.3L50.0 86.6L46.2 88.7L42.3 90.6L38.3 92.4L34.2 94.0L30.1 95.4L25.9 96.6L21.6 97.6L17.4 98.5L13.1 99.1L8.7 99.6L4.4 99.9L0.0 100.0L-4.4 99.9L-8.7 99.6L-13.1 99.1L-17.4 98.5L-21.6 97.6L-25.9 96.6L-30.1 95.4L-34.2 94.0L-38.3 92.4L-42.3 90.6L-46.2 88.7L-50.0 86.6L-53.7 84.3L-57.4 81.9L-60.9 79.3L-64.3 76.6L-67.6 73.7L-70.7 70.7L-73.7 67.6L-76.6 64.3L-79.3 60.9L-81.9 57.4L-84.3 53.7L-86.6 50.0L-88.7 46.2L-90.6 42.3L-92.4 38.3L-94.0 34.2L-95.4 30.1L-96.6 25.9L-97.6 21.6L-98.5 17.4L-99.1 13.1L-99.6 8.7L-99.9 4.4L-100.0 0.0L-99.9 -4.4L-99.6 -8.7L-99.1 -13.1L-98.5 -17.4L-97.6 -21.6L-96.6 -25.9L-95.4 -30.1L-94.0 -34.2L-92.4 -38.3L-90.6 -42.3L-88.7 -46.2L-86.6 -50.0L-84.3 -53.7L-81.9 -57.4L-79.3 -60.9L-76.6 -64.3L-73.7 -67.6L-70.7 -70.7L-67.6 -73.7L-64.3 -76.6L-60.9 -79.3L-57.4 -81.9L-53.7 -84.3L-50.0 -86.6L-46.2 -88.7L-42.3 -90.6L-38.3 -92.4L-34.2 -94.0L-30.1 -95.4L-25.9 -96.6L-21.6 -97.6L-17.4 -98.5L-13.1 -99.1L-8.7 -99.6L-4.4 -99.9L-0.0 -100.0L4.4 -99.9L8.7 -99.6L13.1 -99.1L17.4 -98.5L21.6 -97.6L25.9 -96.6L30.1 -95.4L34.2 -94.0L38.3 -92.4L42.3 -90.6L46.2 -88.7L50.0 -86.6L53.7 -84.3L57.4 -81.9L60.9 -79.3L64.3 -76.6L67.6 -73.7L70.7 -70.7L73.7 -67.6L76.6 -64.3L79.3 -60.9L81.9 -57.4L84.3 -53.7L86.6 -50.0L88.7 -46.2L90.6 -42.3L92.4 -38.3L94.0 -34.2L95.4 -30.1L96.6 -25.9L97.6 -21.6L98.5 -17.4L99.1 -13.1L99.6 -8.7L99.9 -4.4Z"
          />
        </Morph>
      </Union>
      <Union
        id="cover-0-clover"
        when={shape === 'clover'}
        fill={
          palette === 'tertiary'
            ? '{md.sys.color.tertiary}'
            : palette === 'secondary'
              ? '{md.sys.color.secondary}'
              : palette === 'inverse'
                ? '{md.sys.color.inverse-surface}'
                : palette === 'surface'
                  ? '{md.sys.color.surface-container-highest}'
                  : '{md.sys.color.primary}'
        }
      >
        <Morph
          id="cover-0-clover-morph"
          progress={(t) => {
            const L = duration > 0 ? duration : 1.2;
            const hd = clamp(hold, 0, L * 0.6);
            const half = (L - hd) / 2;
            const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
            const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
            const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0.22) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0) / 0.78, 0, 1), 1);
            const turn = reveal <= 0 ? spin * (g - 1) * 1 : -spin * g * 1;
            const cx = clamp(fromX, 0, 1) * 1920;
            const cy = clamp(fromY, 0, 1) * 1080;
            const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
            return g * g;
          }}
        >
          <Path
            id="cover-0-clover-morph-shape"
            d="M100.0 0.0L99.8 4.4L99.2 8.7L98.2 12.9L96.8 17.1L95.1 21.1L93.0 24.9L90.5 28.5L87.8 32.0L84.8 35.1L81.6 38.0L78.1 40.7L74.5 43.0L70.7 45.0L66.8 46.8L62.9 48.2L58.9 49.4L54.9 50.3L50.9 50.9L50.3 54.9L49.4 58.9L48.2 62.9L46.8 66.8L45.0 70.7L43.0 74.5L40.7 78.1L38.0 81.6L35.1 84.8L32.0 87.8L28.5 90.5L24.9 93.0L21.1 95.1L17.1 96.8L12.9 98.2L8.7 99.2L4.4 99.8L0.0 100.0L-4.4 99.8L-8.7 99.2L-12.9 98.2L-17.1 96.8L-21.1 95.1L-24.9 93.0L-28.5 90.5L-32.0 87.8L-35.1 84.8L-38.0 81.6L-40.7 78.1L-43.0 74.5L-45.0 70.7L-46.8 66.8L-48.2 62.9L-49.4 58.9L-50.3 54.9L-50.9 50.9L-54.9 50.3L-58.9 49.4L-62.9 48.2L-66.8 46.8L-70.7 45.0L-74.5 43.0L-78.1 40.7L-81.6 38.0L-84.8 35.1L-87.8 32.0L-90.5 28.5L-93.0 24.9L-95.1 21.1L-96.8 17.1L-98.2 12.9L-99.2 8.7L-99.8 4.4L-100.0 0.0L-99.8 -4.4L-99.2 -8.7L-98.2 -12.9L-96.8 -17.1L-95.1 -21.1L-93.0 -24.9L-90.5 -28.5L-87.8 -32.0L-84.8 -35.1L-81.6 -38.0L-78.1 -40.7L-74.5 -43.0L-70.7 -45.0L-66.8 -46.8L-62.9 -48.2L-58.9 -49.4L-54.9 -50.3L-50.9 -50.9L-50.3 -54.9L-49.4 -58.9L-48.2 -62.9L-46.8 -66.8L-45.0 -70.7L-43.0 -74.5L-40.7 -78.1L-38.0 -81.6L-35.1 -84.8L-32.0 -87.8L-28.5 -90.5L-24.9 -93.0L-21.1 -95.1L-17.1 -96.8L-12.9 -98.2L-8.7 -99.2L-4.4 -99.8L-0.0 -100.0L4.4 -99.8L8.7 -99.2L12.9 -98.2L17.1 -96.8L21.1 -95.1L24.9 -93.0L28.5 -90.5L32.0 -87.8L35.1 -84.8L38.0 -81.6L40.7 -78.1L43.0 -74.5L45.0 -70.7L46.8 -66.8L48.2 -62.9L49.4 -58.9L50.3 -54.9L50.9 -50.9L54.9 -50.3L58.9 -49.4L62.9 -48.2L66.8 -46.8L70.7 -45.0L74.5 -43.0L78.1 -40.7L81.6 -38.0L84.8 -35.1L87.8 -32.0L90.5 -28.5L93.0 -24.9L95.1 -21.1L96.8 -17.1L98.2 -12.9L99.2 -8.7L99.8 -4.4Z"
          />
          <Path
            id="cover-0-clover-morph-round"
            d="M100.0 0.0L99.9 4.4L99.6 8.7L99.1 13.1L98.5 17.4L97.6 21.6L96.6 25.9L95.4 30.1L94.0 34.2L92.4 38.3L90.6 42.3L88.7 46.2L86.6 50.0L84.3 53.7L81.9 57.4L79.3 60.9L76.6 64.3L73.7 67.6L70.7 70.7L67.6 73.7L64.3 76.6L60.9 79.3L57.4 81.9L53.7 84.3L50.0 86.6L46.2 88.7L42.3 90.6L38.3 92.4L34.2 94.0L30.1 95.4L25.9 96.6L21.6 97.6L17.4 98.5L13.1 99.1L8.7 99.6L4.4 99.9L0.0 100.0L-4.4 99.9L-8.7 99.6L-13.1 99.1L-17.4 98.5L-21.6 97.6L-25.9 96.6L-30.1 95.4L-34.2 94.0L-38.3 92.4L-42.3 90.6L-46.2 88.7L-50.0 86.6L-53.7 84.3L-57.4 81.9L-60.9 79.3L-64.3 76.6L-67.6 73.7L-70.7 70.7L-73.7 67.6L-76.6 64.3L-79.3 60.9L-81.9 57.4L-84.3 53.7L-86.6 50.0L-88.7 46.2L-90.6 42.3L-92.4 38.3L-94.0 34.2L-95.4 30.1L-96.6 25.9L-97.6 21.6L-98.5 17.4L-99.1 13.1L-99.6 8.7L-99.9 4.4L-100.0 0.0L-99.9 -4.4L-99.6 -8.7L-99.1 -13.1L-98.5 -17.4L-97.6 -21.6L-96.6 -25.9L-95.4 -30.1L-94.0 -34.2L-92.4 -38.3L-90.6 -42.3L-88.7 -46.2L-86.6 -50.0L-84.3 -53.7L-81.9 -57.4L-79.3 -60.9L-76.6 -64.3L-73.7 -67.6L-70.7 -70.7L-67.6 -73.7L-64.3 -76.6L-60.9 -79.3L-57.4 -81.9L-53.7 -84.3L-50.0 -86.6L-46.2 -88.7L-42.3 -90.6L-38.3 -92.4L-34.2 -94.0L-30.1 -95.4L-25.9 -96.6L-21.6 -97.6L-17.4 -98.5L-13.1 -99.1L-8.7 -99.6L-4.4 -99.9L-0.0 -100.0L4.4 -99.9L8.7 -99.6L13.1 -99.1L17.4 -98.5L21.6 -97.6L25.9 -96.6L30.1 -95.4L34.2 -94.0L38.3 -92.4L42.3 -90.6L46.2 -88.7L50.0 -86.6L53.7 -84.3L57.4 -81.9L60.9 -79.3L64.3 -76.6L67.6 -73.7L70.7 -70.7L73.7 -67.6L76.6 -64.3L79.3 -60.9L81.9 -57.4L84.3 -53.7L86.6 -50.0L88.7 -46.2L90.6 -42.3L92.4 -38.3L94.0 -34.2L95.4 -30.1L96.6 -25.9L97.6 -21.6L98.5 -17.4L99.1 -13.1L99.6 -8.7L99.9 -4.4Z"
          />
        </Morph>
      </Union>
      <Union
        id="cover-0-burst"
        when={shape === 'burst'}
        fill={
          palette === 'tertiary'
            ? '{md.sys.color.tertiary}'
            : palette === 'secondary'
              ? '{md.sys.color.secondary}'
              : palette === 'inverse'
                ? '{md.sys.color.inverse-surface}'
                : palette === 'surface'
                  ? '{md.sys.color.surface-container-highest}'
                  : '{md.sys.color.primary}'
        }
      >
        <Morph
          id="cover-0-burst-morph"
          progress={(t) => {
            const L = duration > 0 ? duration : 1.2;
            const hd = clamp(hold, 0, L * 0.6);
            const half = (L - hd) / 2;
            const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
            const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
            const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0.22) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0) / 0.78, 0, 1), 1);
            const turn = reveal <= 0 ? spin * (g - 1) * 1 : -spin * g * 1;
            const cx = clamp(fromX, 0, 1) * 1920;
            const cy = clamp(fromY, 0, 1) * 1080;
            const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
            return g * g;
          }}
        >
          <Path
            id="cover-0-burst-morph-shape"
            d="M100.0 0.0L96.0 4.2L85.7 7.5L73.5 9.7L64.0 11.3L59.3 13.1L58.0 15.5L57.9 18.3L61.1 22.2L68.5 28.4L77.9 36.3L85.2 44.4L86.6 50.0L81.0 51.6L70.4 49.3L58.8 45.1L49.8 41.8L44.7 41.0L42.4 42.4L41.0 44.7L41.8 49.8L45.1 58.8L49.3 70.4L51.6 81.0L50.0 86.6L44.4 85.2L36.3 77.9L28.4 68.5L22.2 61.1L18.3 57.9L15.5 58.0L13.1 59.3L11.3 64.0L9.7 73.5L7.5 85.7L4.2 96.0L0.0 100.0L-4.2 96.0L-7.5 85.7L-9.7 73.5L-11.3 64.0L-13.1 59.3L-15.5 58.0L-18.3 57.9L-22.2 61.1L-28.4 68.5L-36.3 77.9L-44.4 85.2L-50.0 86.6L-51.6 81.0L-49.3 70.4L-45.1 58.8L-41.8 49.8L-41.0 44.7L-42.4 42.4L-44.7 41.0L-49.8 41.8L-58.8 45.1L-70.4 49.3L-81.0 51.6L-86.6 50.0L-85.2 44.4L-77.9 36.3L-68.5 28.4L-61.1 22.2L-57.9 18.3L-58.0 15.5L-59.3 13.1L-64.0 11.3L-73.5 9.7L-85.7 7.5L-96.0 4.2L-100.0 0.0L-96.0 -4.2L-85.7 -7.5L-73.5 -9.7L-64.0 -11.3L-59.3 -13.1L-58.0 -15.5L-57.9 -18.3L-61.1 -22.2L-68.5 -28.4L-77.9 -36.3L-85.2 -44.4L-86.6 -50.0L-81.0 -51.6L-70.4 -49.3L-58.8 -45.1L-49.8 -41.8L-44.7 -41.0L-42.4 -42.4L-41.0 -44.7L-41.8 -49.8L-45.1 -58.8L-49.3 -70.4L-51.6 -81.0L-50.0 -86.6L-44.4 -85.2L-36.3 -77.9L-28.4 -68.5L-22.2 -61.1L-18.3 -57.9L-15.5 -58.0L-13.1 -59.3L-11.3 -64.0L-9.7 -73.5L-7.5 -85.7L-4.2 -96.0L-0.0 -100.0L4.2 -96.0L7.5 -85.7L9.7 -73.5L11.3 -64.0L13.1 -59.3L15.5 -58.0L18.3 -57.9L22.2 -61.1L28.4 -68.5L36.3 -77.9L44.4 -85.2L50.0 -86.6L51.6 -81.0L49.3 -70.4L45.1 -58.8L41.8 -49.8L41.0 -44.7L42.4 -42.4L44.7 -41.0L49.8 -41.8L58.8 -45.1L70.4 -49.3L81.0 -51.6L86.6 -50.0L85.2 -44.4L77.9 -36.3L68.5 -28.4L61.1 -22.2L57.9 -18.3L58.0 -15.5L59.3 -13.1L64.0 -11.3L73.5 -9.7L85.7 -7.5L96.0 -4.2Z"
          />
          <Path
            id="cover-0-burst-morph-round"
            d="M100.0 0.0L99.9 4.4L99.6 8.7L99.1 13.1L98.5 17.4L97.6 21.6L96.6 25.9L95.4 30.1L94.0 34.2L92.4 38.3L90.6 42.3L88.7 46.2L86.6 50.0L84.3 53.7L81.9 57.4L79.3 60.9L76.6 64.3L73.7 67.6L70.7 70.7L67.6 73.7L64.3 76.6L60.9 79.3L57.4 81.9L53.7 84.3L50.0 86.6L46.2 88.7L42.3 90.6L38.3 92.4L34.2 94.0L30.1 95.4L25.9 96.6L21.6 97.6L17.4 98.5L13.1 99.1L8.7 99.6L4.4 99.9L0.0 100.0L-4.4 99.9L-8.7 99.6L-13.1 99.1L-17.4 98.5L-21.6 97.6L-25.9 96.6L-30.1 95.4L-34.2 94.0L-38.3 92.4L-42.3 90.6L-46.2 88.7L-50.0 86.6L-53.7 84.3L-57.4 81.9L-60.9 79.3L-64.3 76.6L-67.6 73.7L-70.7 70.7L-73.7 67.6L-76.6 64.3L-79.3 60.9L-81.9 57.4L-84.3 53.7L-86.6 50.0L-88.7 46.2L-90.6 42.3L-92.4 38.3L-94.0 34.2L-95.4 30.1L-96.6 25.9L-97.6 21.6L-98.5 17.4L-99.1 13.1L-99.6 8.7L-99.9 4.4L-100.0 0.0L-99.9 -4.4L-99.6 -8.7L-99.1 -13.1L-98.5 -17.4L-97.6 -21.6L-96.6 -25.9L-95.4 -30.1L-94.0 -34.2L-92.4 -38.3L-90.6 -42.3L-88.7 -46.2L-86.6 -50.0L-84.3 -53.7L-81.9 -57.4L-79.3 -60.9L-76.6 -64.3L-73.7 -67.6L-70.7 -70.7L-67.6 -73.7L-64.3 -76.6L-60.9 -79.3L-57.4 -81.9L-53.7 -84.3L-50.0 -86.6L-46.2 -88.7L-42.3 -90.6L-38.3 -92.4L-34.2 -94.0L-30.1 -95.4L-25.9 -96.6L-21.6 -97.6L-17.4 -98.5L-13.1 -99.1L-8.7 -99.6L-4.4 -99.9L-0.0 -100.0L4.4 -99.9L8.7 -99.6L13.1 -99.1L17.4 -98.5L21.6 -97.6L25.9 -96.6L30.1 -95.4L34.2 -94.0L38.3 -92.4L42.3 -90.6L46.2 -88.7L50.0 -86.6L53.7 -84.3L57.4 -81.9L60.9 -79.3L64.3 -76.6L67.6 -73.7L70.7 -70.7L73.7 -67.6L76.6 -64.3L79.3 -60.9L81.9 -57.4L84.3 -53.7L86.6 -50.0L88.7 -46.2L90.6 -42.3L92.4 -38.3L94.0 -34.2L95.4 -30.1L96.6 -25.9L97.6 -21.6L98.5 -17.4L99.1 -13.1L99.6 -8.7L99.9 -4.4Z"
          />
        </Morph>
      </Union>
      <Union
        id="cover-0-flower"
        when={shape === 'flower'}
        fill={
          palette === 'tertiary'
            ? '{md.sys.color.tertiary}'
            : palette === 'secondary'
              ? '{md.sys.color.secondary}'
              : palette === 'inverse'
                ? '{md.sys.color.inverse-surface}'
                : palette === 'surface'
                  ? '{md.sys.color.surface-container-highest}'
                  : '{md.sys.color.primary}'
        }
      >
        <Morph
          id="cover-0-flower-morph"
          progress={(t) => {
            const L = duration > 0 ? duration : 1.2;
            const hd = clamp(hold, 0, L * 0.6);
            const half = (L - hd) / 2;
            const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
            const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
            const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0.22) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0) / 0.78, 0, 1), 1);
            const turn = reveal <= 0 ? spin * (g - 1) * 1 : -spin * g * 1;
            const cx = clamp(fromX, 0, 1) * 1920;
            const cy = clamp(fromY, 0, 1) * 1080;
            const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
            return g * g;
          }}
        >
          <Path
            id="cover-0-flower-morph-shape"
            d="M100.0 0.0L99.2 4.3L96.7 8.5L92.8 12.2L87.6 15.5L81.7 18.1L75.3 20.2L69.0 21.7L63.0 22.9L57.7 23.9L53.4 24.9L50.3 26.2L48.5 28.0L47.9 30.5L48.3 33.8L49.5 38.0L51.3 43.1L53.3 48.8L55.2 55.2L56.5 61.7L57.2 68.2L57.0 74.2L55.7 79.5L53.3 83.7L50.0 86.6L45.8 88.0L41.0 88.0L35.8 86.4L30.4 83.6L25.2 79.8L20.2 75.3L15.6 70.6L11.6 66.0L8.2 61.9L5.1 58.7L2.5 56.7L0.0 56.0L-2.5 56.7L-5.1 58.7L-8.2 61.9L-11.6 66.0L-15.6 70.6L-20.2 75.3L-25.2 79.8L-30.4 83.6L-35.8 86.4L-41.0 88.0L-45.8 88.0L-50.0 86.6L-53.3 83.7L-55.7 79.5L-57.0 74.2L-57.2 68.2L-56.5 61.7L-55.2 55.2L-53.3 48.8L-51.3 43.1L-49.5 38.0L-48.3 33.8L-47.9 30.5L-48.5 28.0L-50.3 26.2L-53.4 24.9L-57.7 23.9L-63.0 22.9L-69.0 21.7L-75.3 20.2L-81.7 18.1L-87.6 15.5L-92.8 12.2L-96.7 8.5L-99.2 4.3L-100.0 0.0L-99.2 -4.3L-96.7 -8.5L-92.8 -12.2L-87.6 -15.5L-81.7 -18.1L-75.3 -20.2L-69.0 -21.7L-63.0 -22.9L-57.7 -23.9L-53.4 -24.9L-50.3 -26.2L-48.5 -28.0L-47.9 -30.5L-48.3 -33.8L-49.5 -38.0L-51.3 -43.1L-53.3 -48.8L-55.2 -55.2L-56.5 -61.7L-57.2 -68.2L-57.0 -74.2L-55.7 -79.5L-53.3 -83.7L-50.0 -86.6L-45.8 -88.0L-41.0 -88.0L-35.8 -86.4L-30.4 -83.6L-25.2 -79.8L-20.2 -75.3L-15.6 -70.6L-11.6 -66.0L-8.2 -61.9L-5.1 -58.7L-2.5 -56.7L-0.0 -56.0L2.5 -56.7L5.1 -58.7L8.2 -61.9L11.6 -66.0L15.6 -70.6L20.2 -75.3L25.2 -79.8L30.4 -83.6L35.8 -86.4L41.0 -88.0L45.8 -88.0L50.0 -86.6L53.3 -83.7L55.7 -79.5L57.0 -74.2L57.2 -68.2L56.5 -61.7L55.2 -55.2L53.3 -48.8L51.3 -43.1L49.5 -38.0L48.3 -33.8L47.9 -30.5L48.5 -28.0L50.3 -26.2L53.4 -24.9L57.7 -23.9L63.0 -22.9L69.0 -21.7L75.3 -20.2L81.7 -18.1L87.6 -15.5L92.8 -12.2L96.7 -8.5L99.2 -4.3Z"
          />
          <Path
            id="cover-0-flower-morph-round"
            d="M100.0 0.0L99.9 4.4L99.6 8.7L99.1 13.1L98.5 17.4L97.6 21.6L96.6 25.9L95.4 30.1L94.0 34.2L92.4 38.3L90.6 42.3L88.7 46.2L86.6 50.0L84.3 53.7L81.9 57.4L79.3 60.9L76.6 64.3L73.7 67.6L70.7 70.7L67.6 73.7L64.3 76.6L60.9 79.3L57.4 81.9L53.7 84.3L50.0 86.6L46.2 88.7L42.3 90.6L38.3 92.4L34.2 94.0L30.1 95.4L25.9 96.6L21.6 97.6L17.4 98.5L13.1 99.1L8.7 99.6L4.4 99.9L0.0 100.0L-4.4 99.9L-8.7 99.6L-13.1 99.1L-17.4 98.5L-21.6 97.6L-25.9 96.6L-30.1 95.4L-34.2 94.0L-38.3 92.4L-42.3 90.6L-46.2 88.7L-50.0 86.6L-53.7 84.3L-57.4 81.9L-60.9 79.3L-64.3 76.6L-67.6 73.7L-70.7 70.7L-73.7 67.6L-76.6 64.3L-79.3 60.9L-81.9 57.4L-84.3 53.7L-86.6 50.0L-88.7 46.2L-90.6 42.3L-92.4 38.3L-94.0 34.2L-95.4 30.1L-96.6 25.9L-97.6 21.6L-98.5 17.4L-99.1 13.1L-99.6 8.7L-99.9 4.4L-100.0 0.0L-99.9 -4.4L-99.6 -8.7L-99.1 -13.1L-98.5 -17.4L-97.6 -21.6L-96.6 -25.9L-95.4 -30.1L-94.0 -34.2L-92.4 -38.3L-90.6 -42.3L-88.7 -46.2L-86.6 -50.0L-84.3 -53.7L-81.9 -57.4L-79.3 -60.9L-76.6 -64.3L-73.7 -67.6L-70.7 -70.7L-67.6 -73.7L-64.3 -76.6L-60.9 -79.3L-57.4 -81.9L-53.7 -84.3L-50.0 -86.6L-46.2 -88.7L-42.3 -90.6L-38.3 -92.4L-34.2 -94.0L-30.1 -95.4L-25.9 -96.6L-21.6 -97.6L-17.4 -98.5L-13.1 -99.1L-8.7 -99.6L-4.4 -99.9L-0.0 -100.0L4.4 -99.9L8.7 -99.6L13.1 -99.1L17.4 -98.5L21.6 -97.6L25.9 -96.6L30.1 -95.4L34.2 -94.0L38.3 -92.4L42.3 -90.6L46.2 -88.7L50.0 -86.6L53.7 -84.3L57.4 -81.9L60.9 -79.3L64.3 -76.6L67.6 -73.7L70.7 -70.7L73.7 -67.6L76.6 -64.3L79.3 -60.9L81.9 -57.4L84.3 -53.7L86.6 -50.0L88.7 -46.2L90.6 -42.3L92.4 -38.3L94.0 -34.2L95.4 -30.1L96.6 -25.9L97.6 -21.6L98.5 -17.4L99.1 -13.1L99.6 -8.7L99.9 -4.4Z"
          />
        </Morph>
      </Union>
      <Union
        id="cover-0-circle"
        when={!(shape === 'cookie' || shape === 'clover' || shape === 'burst' || shape === 'flower')}
        fill={
          palette === 'tertiary'
            ? '{md.sys.color.tertiary}'
            : palette === 'secondary'
              ? '{md.sys.color.secondary}'
              : palette === 'inverse'
                ? '{md.sys.color.inverse-surface}'
                : palette === 'surface'
                  ? '{md.sys.color.surface-container-highest}'
                  : '{md.sys.color.primary}'
        }
      >
        <Morph
          id="cover-0-circle-morph"
          progress={(t) => {
            const L = duration > 0 ? duration : 1.2;
            const hd = clamp(hold, 0, L * 0.6);
            const half = (L - hd) / 2;
            const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
            const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
            const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0.22) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0) / 0.78, 0, 1), 1);
            const turn = reveal <= 0 ? spin * (g - 1) * 1 : -spin * g * 1;
            const cx = clamp(fromX, 0, 1) * 1920;
            const cy = clamp(fromY, 0, 1) * 1080;
            const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
            return g * g;
          }}
        >
          <Path
            id="cover-0-circle-morph-shape"
            d="M100.0 0.0L99.9 4.4L99.6 8.7L99.1 13.1L98.5 17.4L97.6 21.6L96.6 25.9L95.4 30.1L94.0 34.2L92.4 38.3L90.6 42.3L88.7 46.2L86.6 50.0L84.3 53.7L81.9 57.4L79.3 60.9L76.6 64.3L73.7 67.6L70.7 70.7L67.6 73.7L64.3 76.6L60.9 79.3L57.4 81.9L53.7 84.3L50.0 86.6L46.2 88.7L42.3 90.6L38.3 92.4L34.2 94.0L30.1 95.4L25.9 96.6L21.6 97.6L17.4 98.5L13.1 99.1L8.7 99.6L4.4 99.9L0.0 100.0L-4.4 99.9L-8.7 99.6L-13.1 99.1L-17.4 98.5L-21.6 97.6L-25.9 96.6L-30.1 95.4L-34.2 94.0L-38.3 92.4L-42.3 90.6L-46.2 88.7L-50.0 86.6L-53.7 84.3L-57.4 81.9L-60.9 79.3L-64.3 76.6L-67.6 73.7L-70.7 70.7L-73.7 67.6L-76.6 64.3L-79.3 60.9L-81.9 57.4L-84.3 53.7L-86.6 50.0L-88.7 46.2L-90.6 42.3L-92.4 38.3L-94.0 34.2L-95.4 30.1L-96.6 25.9L-97.6 21.6L-98.5 17.4L-99.1 13.1L-99.6 8.7L-99.9 4.4L-100.0 0.0L-99.9 -4.4L-99.6 -8.7L-99.1 -13.1L-98.5 -17.4L-97.6 -21.6L-96.6 -25.9L-95.4 -30.1L-94.0 -34.2L-92.4 -38.3L-90.6 -42.3L-88.7 -46.2L-86.6 -50.0L-84.3 -53.7L-81.9 -57.4L-79.3 -60.9L-76.6 -64.3L-73.7 -67.6L-70.7 -70.7L-67.6 -73.7L-64.3 -76.6L-60.9 -79.3L-57.4 -81.9L-53.7 -84.3L-50.0 -86.6L-46.2 -88.7L-42.3 -90.6L-38.3 -92.4L-34.2 -94.0L-30.1 -95.4L-25.9 -96.6L-21.6 -97.6L-17.4 -98.5L-13.1 -99.1L-8.7 -99.6L-4.4 -99.9L-0.0 -100.0L4.4 -99.9L8.7 -99.6L13.1 -99.1L17.4 -98.5L21.6 -97.6L25.9 -96.6L30.1 -95.4L34.2 -94.0L38.3 -92.4L42.3 -90.6L46.2 -88.7L50.0 -86.6L53.7 -84.3L57.4 -81.9L60.9 -79.3L64.3 -76.6L67.6 -73.7L70.7 -70.7L73.7 -67.6L76.6 -64.3L79.3 -60.9L81.9 -57.4L84.3 -53.7L86.6 -50.0L88.7 -46.2L90.6 -42.3L92.4 -38.3L94.0 -34.2L95.4 -30.1L96.6 -25.9L97.6 -21.6L98.5 -17.4L99.1 -13.1L99.6 -8.7L99.9 -4.4Z"
          />
          <Path
            id="cover-0-circle-morph-round"
            d="M100.0 0.0L99.9 4.4L99.6 8.7L99.1 13.1L98.5 17.4L97.6 21.6L96.6 25.9L95.4 30.1L94.0 34.2L92.4 38.3L90.6 42.3L88.7 46.2L86.6 50.0L84.3 53.7L81.9 57.4L79.3 60.9L76.6 64.3L73.7 67.6L70.7 70.7L67.6 73.7L64.3 76.6L60.9 79.3L57.4 81.9L53.7 84.3L50.0 86.6L46.2 88.7L42.3 90.6L38.3 92.4L34.2 94.0L30.1 95.4L25.9 96.6L21.6 97.6L17.4 98.5L13.1 99.1L8.7 99.6L4.4 99.9L0.0 100.0L-4.4 99.9L-8.7 99.6L-13.1 99.1L-17.4 98.5L-21.6 97.6L-25.9 96.6L-30.1 95.4L-34.2 94.0L-38.3 92.4L-42.3 90.6L-46.2 88.7L-50.0 86.6L-53.7 84.3L-57.4 81.9L-60.9 79.3L-64.3 76.6L-67.6 73.7L-70.7 70.7L-73.7 67.6L-76.6 64.3L-79.3 60.9L-81.9 57.4L-84.3 53.7L-86.6 50.0L-88.7 46.2L-90.6 42.3L-92.4 38.3L-94.0 34.2L-95.4 30.1L-96.6 25.9L-97.6 21.6L-98.5 17.4L-99.1 13.1L-99.6 8.7L-99.9 4.4L-100.0 0.0L-99.9 -4.4L-99.6 -8.7L-99.1 -13.1L-98.5 -17.4L-97.6 -21.6L-96.6 -25.9L-95.4 -30.1L-94.0 -34.2L-92.4 -38.3L-90.6 -42.3L-88.7 -46.2L-86.6 -50.0L-84.3 -53.7L-81.9 -57.4L-79.3 -60.9L-76.6 -64.3L-73.7 -67.6L-70.7 -70.7L-67.6 -73.7L-64.3 -76.6L-60.9 -79.3L-57.4 -81.9L-53.7 -84.3L-50.0 -86.6L-46.2 -88.7L-42.3 -90.6L-38.3 -92.4L-34.2 -94.0L-30.1 -95.4L-25.9 -96.6L-21.6 -97.6L-17.4 -98.5L-13.1 -99.1L-8.7 -99.6L-4.4 -99.9L-0.0 -100.0L4.4 -99.9L8.7 -99.6L13.1 -99.1L17.4 -98.5L21.6 -97.6L25.9 -96.6L30.1 -95.4L34.2 -94.0L38.3 -92.4L42.3 -90.6L46.2 -88.7L50.0 -86.6L53.7 -84.3L57.4 -81.9L60.9 -79.3L64.3 -76.6L67.6 -73.7L70.7 -70.7L73.7 -67.6L76.6 -64.3L79.3 -60.9L81.9 -57.4L84.3 -53.7L86.6 -50.0L88.7 -46.2L90.6 -42.3L92.4 -38.3L94.0 -34.2L95.4 -30.1L96.6 -25.9L97.6 -21.6L98.5 -17.4L99.1 -13.1L99.6 -8.7L99.9 -4.4Z"
          />
        </Morph>
      </Union>
    </Group>
    <Subtract
      id="hole-0-cookie"
      when={hole === 'cookie'}
      fill={
        palette === 'tertiary'
          ? '{md.sys.color.tertiary}'
          : palette === 'secondary'
            ? '{md.sys.color.secondary}'
            : palette === 'inverse'
              ? '{md.sys.color.inverse-surface}'
              : palette === 'surface'
                ? '{md.sys.color.surface-container-highest}'
                : '{md.sys.color.primary}'
      }
      opacity={(t) => {
        const L = duration > 0 ? duration : 1.2;
        const hd = clamp(hold, 0, L * 0.6);
        const half = (L - hd) / 2;
        const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
        const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
        const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0.22) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0) / 0.78, 0, 1), 1);
        const turn = reveal <= 0 ? spin * (g - 1) * 1 : -spin * g * 1;
        const cx = clamp(fromX, 0, 1) * 1920;
        const cy = clamp(fromY, 0, 1) * 1080;
        const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
        return reveal > 0 && g < 1 ? 1 : 0;
      }}
    >
      <Rect id="hole-0-cookie-frame" x={960} y={540} w={1920 * 1.4} h={1080 + 1920 * 0.4} />
      <Group
        id="hole-0-cookie-at"
        x={clamp(fromX, 0, 1) * 1920}
        y={clamp(fromY, 0, 1) * 1080}
        scale={(t) => {
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0.22) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0) / 0.78, 0, 1), 1);
          const turn = reveal <= 0 ? spin * (g - 1) * 1 : -spin * g * 1;
          const cx = clamp(fromX, 0, 1) * 1920;
          const cy = clamp(fromY, 0, 1) * 1080;
          const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
          return (far * g) / 100;
        }}
        rotate={(t) => {
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0.22) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0) / 0.78, 0, 1), 1);
          const turn = reveal <= 0 ? spin * (g - 1) * 1 : -spin * g * 1;
          const cx = clamp(fromX, 0, 1) * 1920;
          const cy = clamp(fromY, 0, 1) * 1080;
          const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
          return turn;
        }}
      >
        <Morph
          id="hole-0-cookie-morph"
          progress={(t) => {
            const L = duration > 0 ? duration : 1.2;
            const hd = clamp(hold, 0, L * 0.6);
            const half = (L - hd) / 2;
            const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
            const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
            const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0.22) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0) / 0.78, 0, 1), 1);
            const turn = reveal <= 0 ? spin * (g - 1) * 1 : -spin * g * 1;
            const cx = clamp(fromX, 0, 1) * 1920;
            const cy = clamp(fromY, 0, 1) * 1080;
            const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
            return g;
          }}
        >
          <Path
            id="hole-0-cookie-morph-shape"
            d="M100.0 0.0L99.1 4.3L96.7 8.5L93.0 12.2L88.6 15.6L84.1 18.7L80.1 21.5L77.0 24.3L75.2 27.4L74.6 30.9L75.2 35.0L76.4 39.8L77.9 45.0L79.1 50.4L79.5 55.7L78.7 60.4L76.6 64.3L73.2 67.0L68.6 68.6L63.4 69.2L57.9 68.9L52.5 68.4L47.6 67.9L43.4 68.1L40.0 69.3L37.3 71.6L35.0 75.2L33.0 79.6L30.8 84.6L28.2 89.5L25.1 93.8L21.5 96.9L17.4 98.5L13.0 98.4L8.5 96.7L4.1 93.7L0.0 90.0L-3.8 86.1L-7.2 82.6L-10.5 80.1L-13.9 78.8L-17.5 78.8L-21.5 80.1L-25.9 82.2L-30.8 84.6L-35.9 86.7L-41.0 88.0L-45.8 88.0L-50.0 86.6L-53.3 83.7L-55.7 79.5L-57.1 74.4L-57.9 68.9L-58.2 63.5L-58.6 58.6L-59.5 54.6L-61.3 51.4L-64.1 49.2L-67.9 47.6L-72.7 46.3L-77.9 45.0L-83.2 43.3L-88.0 41.0L-91.7 38.0L-94.0 34.2L-94.6 29.8L-93.8 25.1L-91.6 20.3L-88.6 15.6L-85.4 11.2L-82.6 7.2L-80.7 3.5L-80.0 0.0L-80.7 -3.5L-82.6 -7.2L-85.4 -11.2L-88.6 -15.6L-91.6 -20.3L-93.8 -25.1L-94.6 -29.8L-94.0 -34.2L-91.7 -38.0L-88.0 -41.0L-83.2 -43.3L-77.9 -45.0L-72.7 -46.3L-67.9 -47.6L-64.1 -49.2L-61.3 -51.4L-59.5 -54.6L-58.6 -58.6L-58.2 -63.5L-57.9 -68.9L-57.1 -74.4L-55.7 -79.5L-53.3 -83.7L-50.0 -86.6L-45.8 -88.0L-41.0 -88.0L-35.9 -86.7L-30.8 -84.6L-25.9 -82.2L-21.5 -80.1L-17.5 -78.8L-13.9 -78.8L-10.5 -80.1L-7.2 -82.6L-3.8 -86.1L-0.0 -90.0L4.1 -93.7L8.5 -96.7L13.0 -98.4L17.4 -98.5L21.5 -96.9L25.1 -93.8L28.2 -89.5L30.8 -84.6L33.0 -79.6L35.0 -75.2L37.3 -71.6L40.0 -69.3L43.4 -68.1L47.6 -67.9L52.5 -68.4L57.9 -68.9L63.4 -69.2L68.6 -68.6L73.2 -67.0L76.6 -64.3L78.7 -60.4L79.5 -55.7L79.1 -50.4L77.9 -45.0L76.4 -39.8L75.2 -35.0L74.6 -30.9L75.2 -27.4L77.0 -24.3L80.1 -21.5L84.1 -18.7L88.6 -15.6L93.0 -12.2L96.7 -8.5L99.1 -4.3Z"
          />
          <Path
            id="hole-0-cookie-morph-round"
            d="M100.0 0.0L99.9 4.4L99.6 8.7L99.1 13.1L98.5 17.4L97.6 21.6L96.6 25.9L95.4 30.1L94.0 34.2L92.4 38.3L90.6 42.3L88.7 46.2L86.6 50.0L84.3 53.7L81.9 57.4L79.3 60.9L76.6 64.3L73.7 67.6L70.7 70.7L67.6 73.7L64.3 76.6L60.9 79.3L57.4 81.9L53.7 84.3L50.0 86.6L46.2 88.7L42.3 90.6L38.3 92.4L34.2 94.0L30.1 95.4L25.9 96.6L21.6 97.6L17.4 98.5L13.1 99.1L8.7 99.6L4.4 99.9L0.0 100.0L-4.4 99.9L-8.7 99.6L-13.1 99.1L-17.4 98.5L-21.6 97.6L-25.9 96.6L-30.1 95.4L-34.2 94.0L-38.3 92.4L-42.3 90.6L-46.2 88.7L-50.0 86.6L-53.7 84.3L-57.4 81.9L-60.9 79.3L-64.3 76.6L-67.6 73.7L-70.7 70.7L-73.7 67.6L-76.6 64.3L-79.3 60.9L-81.9 57.4L-84.3 53.7L-86.6 50.0L-88.7 46.2L-90.6 42.3L-92.4 38.3L-94.0 34.2L-95.4 30.1L-96.6 25.9L-97.6 21.6L-98.5 17.4L-99.1 13.1L-99.6 8.7L-99.9 4.4L-100.0 0.0L-99.9 -4.4L-99.6 -8.7L-99.1 -13.1L-98.5 -17.4L-97.6 -21.6L-96.6 -25.9L-95.4 -30.1L-94.0 -34.2L-92.4 -38.3L-90.6 -42.3L-88.7 -46.2L-86.6 -50.0L-84.3 -53.7L-81.9 -57.4L-79.3 -60.9L-76.6 -64.3L-73.7 -67.6L-70.7 -70.7L-67.6 -73.7L-64.3 -76.6L-60.9 -79.3L-57.4 -81.9L-53.7 -84.3L-50.0 -86.6L-46.2 -88.7L-42.3 -90.6L-38.3 -92.4L-34.2 -94.0L-30.1 -95.4L-25.9 -96.6L-21.6 -97.6L-17.4 -98.5L-13.1 -99.1L-8.7 -99.6L-4.4 -99.9L-0.0 -100.0L4.4 -99.9L8.7 -99.6L13.1 -99.1L17.4 -98.5L21.6 -97.6L25.9 -96.6L30.1 -95.4L34.2 -94.0L38.3 -92.4L42.3 -90.6L46.2 -88.7L50.0 -86.6L53.7 -84.3L57.4 -81.9L60.9 -79.3L64.3 -76.6L67.6 -73.7L70.7 -70.7L73.7 -67.6L76.6 -64.3L79.3 -60.9L81.9 -57.4L84.3 -53.7L86.6 -50.0L88.7 -46.2L90.6 -42.3L92.4 -38.3L94.0 -34.2L95.4 -30.1L96.6 -25.9L97.6 -21.6L98.5 -17.4L99.1 -13.1L99.6 -8.7L99.9 -4.4Z"
          />
        </Morph>
      </Group>
    </Subtract>
    <Subtract
      id="hole-0-clover"
      when={hole === 'clover'}
      fill={
        palette === 'tertiary'
          ? '{md.sys.color.tertiary}'
          : palette === 'secondary'
            ? '{md.sys.color.secondary}'
            : palette === 'inverse'
              ? '{md.sys.color.inverse-surface}'
              : palette === 'surface'
                ? '{md.sys.color.surface-container-highest}'
                : '{md.sys.color.primary}'
      }
      opacity={(t) => {
        const L = duration > 0 ? duration : 1.2;
        const hd = clamp(hold, 0, L * 0.6);
        const half = (L - hd) / 2;
        const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
        const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
        const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0.22) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0) / 0.78, 0, 1), 1);
        const turn = reveal <= 0 ? spin * (g - 1) * 1 : -spin * g * 1;
        const cx = clamp(fromX, 0, 1) * 1920;
        const cy = clamp(fromY, 0, 1) * 1080;
        const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
        return reveal > 0 && g < 1 ? 1 : 0;
      }}
    >
      <Rect id="hole-0-clover-frame" x={960} y={540} w={1920 * 1.4} h={1080 + 1920 * 0.4} />
      <Group
        id="hole-0-clover-at"
        x={clamp(fromX, 0, 1) * 1920}
        y={clamp(fromY, 0, 1) * 1080}
        scale={(t) => {
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0.22) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0) / 0.78, 0, 1), 1);
          const turn = reveal <= 0 ? spin * (g - 1) * 1 : -spin * g * 1;
          const cx = clamp(fromX, 0, 1) * 1920;
          const cy = clamp(fromY, 0, 1) * 1080;
          const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
          return (far * g) / 100;
        }}
        rotate={(t) => {
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0.22) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0) / 0.78, 0, 1), 1);
          const turn = reveal <= 0 ? spin * (g - 1) * 1 : -spin * g * 1;
          const cx = clamp(fromX, 0, 1) * 1920;
          const cy = clamp(fromY, 0, 1) * 1080;
          const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
          return turn;
        }}
      >
        <Morph
          id="hole-0-clover-morph"
          progress={(t) => {
            const L = duration > 0 ? duration : 1.2;
            const hd = clamp(hold, 0, L * 0.6);
            const half = (L - hd) / 2;
            const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
            const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
            const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0.22) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0) / 0.78, 0, 1), 1);
            const turn = reveal <= 0 ? spin * (g - 1) * 1 : -spin * g * 1;
            const cx = clamp(fromX, 0, 1) * 1920;
            const cy = clamp(fromY, 0, 1) * 1080;
            const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
            return g;
          }}
        >
          <Path
            id="hole-0-clover-morph-shape"
            d="M100.0 0.0L99.8 4.4L99.2 8.7L98.2 12.9L96.8 17.1L95.1 21.1L93.0 24.9L90.5 28.5L87.8 32.0L84.8 35.1L81.6 38.0L78.1 40.7L74.5 43.0L70.7 45.0L66.8 46.8L62.9 48.2L58.9 49.4L54.9 50.3L50.9 50.9L50.3 54.9L49.4 58.9L48.2 62.9L46.8 66.8L45.0 70.7L43.0 74.5L40.7 78.1L38.0 81.6L35.1 84.8L32.0 87.8L28.5 90.5L24.9 93.0L21.1 95.1L17.1 96.8L12.9 98.2L8.7 99.2L4.4 99.8L0.0 100.0L-4.4 99.8L-8.7 99.2L-12.9 98.2L-17.1 96.8L-21.1 95.1L-24.9 93.0L-28.5 90.5L-32.0 87.8L-35.1 84.8L-38.0 81.6L-40.7 78.1L-43.0 74.5L-45.0 70.7L-46.8 66.8L-48.2 62.9L-49.4 58.9L-50.3 54.9L-50.9 50.9L-54.9 50.3L-58.9 49.4L-62.9 48.2L-66.8 46.8L-70.7 45.0L-74.5 43.0L-78.1 40.7L-81.6 38.0L-84.8 35.1L-87.8 32.0L-90.5 28.5L-93.0 24.9L-95.1 21.1L-96.8 17.1L-98.2 12.9L-99.2 8.7L-99.8 4.4L-100.0 0.0L-99.8 -4.4L-99.2 -8.7L-98.2 -12.9L-96.8 -17.1L-95.1 -21.1L-93.0 -24.9L-90.5 -28.5L-87.8 -32.0L-84.8 -35.1L-81.6 -38.0L-78.1 -40.7L-74.5 -43.0L-70.7 -45.0L-66.8 -46.8L-62.9 -48.2L-58.9 -49.4L-54.9 -50.3L-50.9 -50.9L-50.3 -54.9L-49.4 -58.9L-48.2 -62.9L-46.8 -66.8L-45.0 -70.7L-43.0 -74.5L-40.7 -78.1L-38.0 -81.6L-35.1 -84.8L-32.0 -87.8L-28.5 -90.5L-24.9 -93.0L-21.1 -95.1L-17.1 -96.8L-12.9 -98.2L-8.7 -99.2L-4.4 -99.8L-0.0 -100.0L4.4 -99.8L8.7 -99.2L12.9 -98.2L17.1 -96.8L21.1 -95.1L24.9 -93.0L28.5 -90.5L32.0 -87.8L35.1 -84.8L38.0 -81.6L40.7 -78.1L43.0 -74.5L45.0 -70.7L46.8 -66.8L48.2 -62.9L49.4 -58.9L50.3 -54.9L50.9 -50.9L54.9 -50.3L58.9 -49.4L62.9 -48.2L66.8 -46.8L70.7 -45.0L74.5 -43.0L78.1 -40.7L81.6 -38.0L84.8 -35.1L87.8 -32.0L90.5 -28.5L93.0 -24.9L95.1 -21.1L96.8 -17.1L98.2 -12.9L99.2 -8.7L99.8 -4.4Z"
          />
          <Path
            id="hole-0-clover-morph-round"
            d="M100.0 0.0L99.9 4.4L99.6 8.7L99.1 13.1L98.5 17.4L97.6 21.6L96.6 25.9L95.4 30.1L94.0 34.2L92.4 38.3L90.6 42.3L88.7 46.2L86.6 50.0L84.3 53.7L81.9 57.4L79.3 60.9L76.6 64.3L73.7 67.6L70.7 70.7L67.6 73.7L64.3 76.6L60.9 79.3L57.4 81.9L53.7 84.3L50.0 86.6L46.2 88.7L42.3 90.6L38.3 92.4L34.2 94.0L30.1 95.4L25.9 96.6L21.6 97.6L17.4 98.5L13.1 99.1L8.7 99.6L4.4 99.9L0.0 100.0L-4.4 99.9L-8.7 99.6L-13.1 99.1L-17.4 98.5L-21.6 97.6L-25.9 96.6L-30.1 95.4L-34.2 94.0L-38.3 92.4L-42.3 90.6L-46.2 88.7L-50.0 86.6L-53.7 84.3L-57.4 81.9L-60.9 79.3L-64.3 76.6L-67.6 73.7L-70.7 70.7L-73.7 67.6L-76.6 64.3L-79.3 60.9L-81.9 57.4L-84.3 53.7L-86.6 50.0L-88.7 46.2L-90.6 42.3L-92.4 38.3L-94.0 34.2L-95.4 30.1L-96.6 25.9L-97.6 21.6L-98.5 17.4L-99.1 13.1L-99.6 8.7L-99.9 4.4L-100.0 0.0L-99.9 -4.4L-99.6 -8.7L-99.1 -13.1L-98.5 -17.4L-97.6 -21.6L-96.6 -25.9L-95.4 -30.1L-94.0 -34.2L-92.4 -38.3L-90.6 -42.3L-88.7 -46.2L-86.6 -50.0L-84.3 -53.7L-81.9 -57.4L-79.3 -60.9L-76.6 -64.3L-73.7 -67.6L-70.7 -70.7L-67.6 -73.7L-64.3 -76.6L-60.9 -79.3L-57.4 -81.9L-53.7 -84.3L-50.0 -86.6L-46.2 -88.7L-42.3 -90.6L-38.3 -92.4L-34.2 -94.0L-30.1 -95.4L-25.9 -96.6L-21.6 -97.6L-17.4 -98.5L-13.1 -99.1L-8.7 -99.6L-4.4 -99.9L-0.0 -100.0L4.4 -99.9L8.7 -99.6L13.1 -99.1L17.4 -98.5L21.6 -97.6L25.9 -96.6L30.1 -95.4L34.2 -94.0L38.3 -92.4L42.3 -90.6L46.2 -88.7L50.0 -86.6L53.7 -84.3L57.4 -81.9L60.9 -79.3L64.3 -76.6L67.6 -73.7L70.7 -70.7L73.7 -67.6L76.6 -64.3L79.3 -60.9L81.9 -57.4L84.3 -53.7L86.6 -50.0L88.7 -46.2L90.6 -42.3L92.4 -38.3L94.0 -34.2L95.4 -30.1L96.6 -25.9L97.6 -21.6L98.5 -17.4L99.1 -13.1L99.6 -8.7L99.9 -4.4Z"
          />
        </Morph>
      </Group>
    </Subtract>
    <Subtract
      id="hole-0-burst"
      when={hole === 'burst'}
      fill={
        palette === 'tertiary'
          ? '{md.sys.color.tertiary}'
          : palette === 'secondary'
            ? '{md.sys.color.secondary}'
            : palette === 'inverse'
              ? '{md.sys.color.inverse-surface}'
              : palette === 'surface'
                ? '{md.sys.color.surface-container-highest}'
                : '{md.sys.color.primary}'
      }
      opacity={(t) => {
        const L = duration > 0 ? duration : 1.2;
        const hd = clamp(hold, 0, L * 0.6);
        const half = (L - hd) / 2;
        const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
        const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
        const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0.22) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0) / 0.78, 0, 1), 1);
        const turn = reveal <= 0 ? spin * (g - 1) * 1 : -spin * g * 1;
        const cx = clamp(fromX, 0, 1) * 1920;
        const cy = clamp(fromY, 0, 1) * 1080;
        const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
        return reveal > 0 && g < 1 ? 1 : 0;
      }}
    >
      <Rect id="hole-0-burst-frame" x={960} y={540} w={1920 * 1.4} h={1080 + 1920 * 0.4} />
      <Group
        id="hole-0-burst-at"
        x={clamp(fromX, 0, 1) * 1920}
        y={clamp(fromY, 0, 1) * 1080}
        scale={(t) => {
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0.22) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0) / 0.78, 0, 1), 1);
          const turn = reveal <= 0 ? spin * (g - 1) * 1 : -spin * g * 1;
          const cx = clamp(fromX, 0, 1) * 1920;
          const cy = clamp(fromY, 0, 1) * 1080;
          const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
          return (far * g) / 100;
        }}
        rotate={(t) => {
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0.22) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0) / 0.78, 0, 1), 1);
          const turn = reveal <= 0 ? spin * (g - 1) * 1 : -spin * g * 1;
          const cx = clamp(fromX, 0, 1) * 1920;
          const cy = clamp(fromY, 0, 1) * 1080;
          const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
          return turn;
        }}
      >
        <Morph
          id="hole-0-burst-morph"
          progress={(t) => {
            const L = duration > 0 ? duration : 1.2;
            const hd = clamp(hold, 0, L * 0.6);
            const half = (L - hd) / 2;
            const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
            const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
            const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0.22) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0) / 0.78, 0, 1), 1);
            const turn = reveal <= 0 ? spin * (g - 1) * 1 : -spin * g * 1;
            const cx = clamp(fromX, 0, 1) * 1920;
            const cy = clamp(fromY, 0, 1) * 1080;
            const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
            return g;
          }}
        >
          <Path
            id="hole-0-burst-morph-shape"
            d="M100.0 0.0L96.0 4.2L85.7 7.5L73.5 9.7L64.0 11.3L59.3 13.1L58.0 15.5L57.9 18.3L61.1 22.2L68.5 28.4L77.9 36.3L85.2 44.4L86.6 50.0L81.0 51.6L70.4 49.3L58.8 45.1L49.8 41.8L44.7 41.0L42.4 42.4L41.0 44.7L41.8 49.8L45.1 58.8L49.3 70.4L51.6 81.0L50.0 86.6L44.4 85.2L36.3 77.9L28.4 68.5L22.2 61.1L18.3 57.9L15.5 58.0L13.1 59.3L11.3 64.0L9.7 73.5L7.5 85.7L4.2 96.0L0.0 100.0L-4.2 96.0L-7.5 85.7L-9.7 73.5L-11.3 64.0L-13.1 59.3L-15.5 58.0L-18.3 57.9L-22.2 61.1L-28.4 68.5L-36.3 77.9L-44.4 85.2L-50.0 86.6L-51.6 81.0L-49.3 70.4L-45.1 58.8L-41.8 49.8L-41.0 44.7L-42.4 42.4L-44.7 41.0L-49.8 41.8L-58.8 45.1L-70.4 49.3L-81.0 51.6L-86.6 50.0L-85.2 44.4L-77.9 36.3L-68.5 28.4L-61.1 22.2L-57.9 18.3L-58.0 15.5L-59.3 13.1L-64.0 11.3L-73.5 9.7L-85.7 7.5L-96.0 4.2L-100.0 0.0L-96.0 -4.2L-85.7 -7.5L-73.5 -9.7L-64.0 -11.3L-59.3 -13.1L-58.0 -15.5L-57.9 -18.3L-61.1 -22.2L-68.5 -28.4L-77.9 -36.3L-85.2 -44.4L-86.6 -50.0L-81.0 -51.6L-70.4 -49.3L-58.8 -45.1L-49.8 -41.8L-44.7 -41.0L-42.4 -42.4L-41.0 -44.7L-41.8 -49.8L-45.1 -58.8L-49.3 -70.4L-51.6 -81.0L-50.0 -86.6L-44.4 -85.2L-36.3 -77.9L-28.4 -68.5L-22.2 -61.1L-18.3 -57.9L-15.5 -58.0L-13.1 -59.3L-11.3 -64.0L-9.7 -73.5L-7.5 -85.7L-4.2 -96.0L-0.0 -100.0L4.2 -96.0L7.5 -85.7L9.7 -73.5L11.3 -64.0L13.1 -59.3L15.5 -58.0L18.3 -57.9L22.2 -61.1L28.4 -68.5L36.3 -77.9L44.4 -85.2L50.0 -86.6L51.6 -81.0L49.3 -70.4L45.1 -58.8L41.8 -49.8L41.0 -44.7L42.4 -42.4L44.7 -41.0L49.8 -41.8L58.8 -45.1L70.4 -49.3L81.0 -51.6L86.6 -50.0L85.2 -44.4L77.9 -36.3L68.5 -28.4L61.1 -22.2L57.9 -18.3L58.0 -15.5L59.3 -13.1L64.0 -11.3L73.5 -9.7L85.7 -7.5L96.0 -4.2Z"
          />
          <Path
            id="hole-0-burst-morph-round"
            d="M100.0 0.0L99.9 4.4L99.6 8.7L99.1 13.1L98.5 17.4L97.6 21.6L96.6 25.9L95.4 30.1L94.0 34.2L92.4 38.3L90.6 42.3L88.7 46.2L86.6 50.0L84.3 53.7L81.9 57.4L79.3 60.9L76.6 64.3L73.7 67.6L70.7 70.7L67.6 73.7L64.3 76.6L60.9 79.3L57.4 81.9L53.7 84.3L50.0 86.6L46.2 88.7L42.3 90.6L38.3 92.4L34.2 94.0L30.1 95.4L25.9 96.6L21.6 97.6L17.4 98.5L13.1 99.1L8.7 99.6L4.4 99.9L0.0 100.0L-4.4 99.9L-8.7 99.6L-13.1 99.1L-17.4 98.5L-21.6 97.6L-25.9 96.6L-30.1 95.4L-34.2 94.0L-38.3 92.4L-42.3 90.6L-46.2 88.7L-50.0 86.6L-53.7 84.3L-57.4 81.9L-60.9 79.3L-64.3 76.6L-67.6 73.7L-70.7 70.7L-73.7 67.6L-76.6 64.3L-79.3 60.9L-81.9 57.4L-84.3 53.7L-86.6 50.0L-88.7 46.2L-90.6 42.3L-92.4 38.3L-94.0 34.2L-95.4 30.1L-96.6 25.9L-97.6 21.6L-98.5 17.4L-99.1 13.1L-99.6 8.7L-99.9 4.4L-100.0 0.0L-99.9 -4.4L-99.6 -8.7L-99.1 -13.1L-98.5 -17.4L-97.6 -21.6L-96.6 -25.9L-95.4 -30.1L-94.0 -34.2L-92.4 -38.3L-90.6 -42.3L-88.7 -46.2L-86.6 -50.0L-84.3 -53.7L-81.9 -57.4L-79.3 -60.9L-76.6 -64.3L-73.7 -67.6L-70.7 -70.7L-67.6 -73.7L-64.3 -76.6L-60.9 -79.3L-57.4 -81.9L-53.7 -84.3L-50.0 -86.6L-46.2 -88.7L-42.3 -90.6L-38.3 -92.4L-34.2 -94.0L-30.1 -95.4L-25.9 -96.6L-21.6 -97.6L-17.4 -98.5L-13.1 -99.1L-8.7 -99.6L-4.4 -99.9L-0.0 -100.0L4.4 -99.9L8.7 -99.6L13.1 -99.1L17.4 -98.5L21.6 -97.6L25.9 -96.6L30.1 -95.4L34.2 -94.0L38.3 -92.4L42.3 -90.6L46.2 -88.7L50.0 -86.6L53.7 -84.3L57.4 -81.9L60.9 -79.3L64.3 -76.6L67.6 -73.7L70.7 -70.7L73.7 -67.6L76.6 -64.3L79.3 -60.9L81.9 -57.4L84.3 -53.7L86.6 -50.0L88.7 -46.2L90.6 -42.3L92.4 -38.3L94.0 -34.2L95.4 -30.1L96.6 -25.9L97.6 -21.6L98.5 -17.4L99.1 -13.1L99.6 -8.7L99.9 -4.4Z"
          />
        </Morph>
      </Group>
    </Subtract>
    <Subtract
      id="hole-0-flower"
      when={hole === 'flower'}
      fill={
        palette === 'tertiary'
          ? '{md.sys.color.tertiary}'
          : palette === 'secondary'
            ? '{md.sys.color.secondary}'
            : palette === 'inverse'
              ? '{md.sys.color.inverse-surface}'
              : palette === 'surface'
                ? '{md.sys.color.surface-container-highest}'
                : '{md.sys.color.primary}'
      }
      opacity={(t) => {
        const L = duration > 0 ? duration : 1.2;
        const hd = clamp(hold, 0, L * 0.6);
        const half = (L - hd) / 2;
        const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
        const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
        const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0.22) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0) / 0.78, 0, 1), 1);
        const turn = reveal <= 0 ? spin * (g - 1) * 1 : -spin * g * 1;
        const cx = clamp(fromX, 0, 1) * 1920;
        const cy = clamp(fromY, 0, 1) * 1080;
        const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
        return reveal > 0 && g < 1 ? 1 : 0;
      }}
    >
      <Rect id="hole-0-flower-frame" x={960} y={540} w={1920 * 1.4} h={1080 + 1920 * 0.4} />
      <Group
        id="hole-0-flower-at"
        x={clamp(fromX, 0, 1) * 1920}
        y={clamp(fromY, 0, 1) * 1080}
        scale={(t) => {
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0.22) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0) / 0.78, 0, 1), 1);
          const turn = reveal <= 0 ? spin * (g - 1) * 1 : -spin * g * 1;
          const cx = clamp(fromX, 0, 1) * 1920;
          const cy = clamp(fromY, 0, 1) * 1080;
          const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
          return (far * g) / 100;
        }}
        rotate={(t) => {
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0.22) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0) / 0.78, 0, 1), 1);
          const turn = reveal <= 0 ? spin * (g - 1) * 1 : -spin * g * 1;
          const cx = clamp(fromX, 0, 1) * 1920;
          const cy = clamp(fromY, 0, 1) * 1080;
          const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
          return turn;
        }}
      >
        <Morph
          id="hole-0-flower-morph"
          progress={(t) => {
            const L = duration > 0 ? duration : 1.2;
            const hd = clamp(hold, 0, L * 0.6);
            const half = (L - hd) / 2;
            const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
            const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
            const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0.22) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0) / 0.78, 0, 1), 1);
            const turn = reveal <= 0 ? spin * (g - 1) * 1 : -spin * g * 1;
            const cx = clamp(fromX, 0, 1) * 1920;
            const cy = clamp(fromY, 0, 1) * 1080;
            const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
            return g;
          }}
        >
          <Path
            id="hole-0-flower-morph-shape"
            d="M100.0 0.0L99.2 4.3L96.7 8.5L92.8 12.2L87.6 15.5L81.7 18.1L75.3 20.2L69.0 21.7L63.0 22.9L57.7 23.9L53.4 24.9L50.3 26.2L48.5 28.0L47.9 30.5L48.3 33.8L49.5 38.0L51.3 43.1L53.3 48.8L55.2 55.2L56.5 61.7L57.2 68.2L57.0 74.2L55.7 79.5L53.3 83.7L50.0 86.6L45.8 88.0L41.0 88.0L35.8 86.4L30.4 83.6L25.2 79.8L20.2 75.3L15.6 70.6L11.6 66.0L8.2 61.9L5.1 58.7L2.5 56.7L0.0 56.0L-2.5 56.7L-5.1 58.7L-8.2 61.9L-11.6 66.0L-15.6 70.6L-20.2 75.3L-25.2 79.8L-30.4 83.6L-35.8 86.4L-41.0 88.0L-45.8 88.0L-50.0 86.6L-53.3 83.7L-55.7 79.5L-57.0 74.2L-57.2 68.2L-56.5 61.7L-55.2 55.2L-53.3 48.8L-51.3 43.1L-49.5 38.0L-48.3 33.8L-47.9 30.5L-48.5 28.0L-50.3 26.2L-53.4 24.9L-57.7 23.9L-63.0 22.9L-69.0 21.7L-75.3 20.2L-81.7 18.1L-87.6 15.5L-92.8 12.2L-96.7 8.5L-99.2 4.3L-100.0 0.0L-99.2 -4.3L-96.7 -8.5L-92.8 -12.2L-87.6 -15.5L-81.7 -18.1L-75.3 -20.2L-69.0 -21.7L-63.0 -22.9L-57.7 -23.9L-53.4 -24.9L-50.3 -26.2L-48.5 -28.0L-47.9 -30.5L-48.3 -33.8L-49.5 -38.0L-51.3 -43.1L-53.3 -48.8L-55.2 -55.2L-56.5 -61.7L-57.2 -68.2L-57.0 -74.2L-55.7 -79.5L-53.3 -83.7L-50.0 -86.6L-45.8 -88.0L-41.0 -88.0L-35.8 -86.4L-30.4 -83.6L-25.2 -79.8L-20.2 -75.3L-15.6 -70.6L-11.6 -66.0L-8.2 -61.9L-5.1 -58.7L-2.5 -56.7L-0.0 -56.0L2.5 -56.7L5.1 -58.7L8.2 -61.9L11.6 -66.0L15.6 -70.6L20.2 -75.3L25.2 -79.8L30.4 -83.6L35.8 -86.4L41.0 -88.0L45.8 -88.0L50.0 -86.6L53.3 -83.7L55.7 -79.5L57.0 -74.2L57.2 -68.2L56.5 -61.7L55.2 -55.2L53.3 -48.8L51.3 -43.1L49.5 -38.0L48.3 -33.8L47.9 -30.5L48.5 -28.0L50.3 -26.2L53.4 -24.9L57.7 -23.9L63.0 -22.9L69.0 -21.7L75.3 -20.2L81.7 -18.1L87.6 -15.5L92.8 -12.2L96.7 -8.5L99.2 -4.3Z"
          />
          <Path
            id="hole-0-flower-morph-round"
            d="M100.0 0.0L99.9 4.4L99.6 8.7L99.1 13.1L98.5 17.4L97.6 21.6L96.6 25.9L95.4 30.1L94.0 34.2L92.4 38.3L90.6 42.3L88.7 46.2L86.6 50.0L84.3 53.7L81.9 57.4L79.3 60.9L76.6 64.3L73.7 67.6L70.7 70.7L67.6 73.7L64.3 76.6L60.9 79.3L57.4 81.9L53.7 84.3L50.0 86.6L46.2 88.7L42.3 90.6L38.3 92.4L34.2 94.0L30.1 95.4L25.9 96.6L21.6 97.6L17.4 98.5L13.1 99.1L8.7 99.6L4.4 99.9L0.0 100.0L-4.4 99.9L-8.7 99.6L-13.1 99.1L-17.4 98.5L-21.6 97.6L-25.9 96.6L-30.1 95.4L-34.2 94.0L-38.3 92.4L-42.3 90.6L-46.2 88.7L-50.0 86.6L-53.7 84.3L-57.4 81.9L-60.9 79.3L-64.3 76.6L-67.6 73.7L-70.7 70.7L-73.7 67.6L-76.6 64.3L-79.3 60.9L-81.9 57.4L-84.3 53.7L-86.6 50.0L-88.7 46.2L-90.6 42.3L-92.4 38.3L-94.0 34.2L-95.4 30.1L-96.6 25.9L-97.6 21.6L-98.5 17.4L-99.1 13.1L-99.6 8.7L-99.9 4.4L-100.0 0.0L-99.9 -4.4L-99.6 -8.7L-99.1 -13.1L-98.5 -17.4L-97.6 -21.6L-96.6 -25.9L-95.4 -30.1L-94.0 -34.2L-92.4 -38.3L-90.6 -42.3L-88.7 -46.2L-86.6 -50.0L-84.3 -53.7L-81.9 -57.4L-79.3 -60.9L-76.6 -64.3L-73.7 -67.6L-70.7 -70.7L-67.6 -73.7L-64.3 -76.6L-60.9 -79.3L-57.4 -81.9L-53.7 -84.3L-50.0 -86.6L-46.2 -88.7L-42.3 -90.6L-38.3 -92.4L-34.2 -94.0L-30.1 -95.4L-25.9 -96.6L-21.6 -97.6L-17.4 -98.5L-13.1 -99.1L-8.7 -99.6L-4.4 -99.9L-0.0 -100.0L4.4 -99.9L8.7 -99.6L13.1 -99.1L17.4 -98.5L21.6 -97.6L25.9 -96.6L30.1 -95.4L34.2 -94.0L38.3 -92.4L42.3 -90.6L46.2 -88.7L50.0 -86.6L53.7 -84.3L57.4 -81.9L60.9 -79.3L64.3 -76.6L67.6 -73.7L70.7 -70.7L73.7 -67.6L76.6 -64.3L79.3 -60.9L81.9 -57.4L84.3 -53.7L86.6 -50.0L88.7 -46.2L90.6 -42.3L92.4 -38.3L94.0 -34.2L95.4 -30.1L96.6 -25.9L97.6 -21.6L98.5 -17.4L99.1 -13.1L99.6 -8.7L99.9 -4.4Z"
          />
        </Morph>
      </Group>
    </Subtract>
    <Subtract
      id="hole-0-circle"
      when={!(hole === 'cookie' || hole === 'clover' || hole === 'burst' || hole === 'flower')}
      fill={
        palette === 'tertiary'
          ? '{md.sys.color.tertiary}'
          : palette === 'secondary'
            ? '{md.sys.color.secondary}'
            : palette === 'inverse'
              ? '{md.sys.color.inverse-surface}'
              : palette === 'surface'
                ? '{md.sys.color.surface-container-highest}'
                : '{md.sys.color.primary}'
      }
      opacity={(t) => {
        const L = duration > 0 ? duration : 1.2;
        const hd = clamp(hold, 0, L * 0.6);
        const half = (L - hd) / 2;
        const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
        const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
        const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0.22) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0) / 0.78, 0, 1), 1);
        const turn = reveal <= 0 ? spin * (g - 1) * 1 : -spin * g * 1;
        const cx = clamp(fromX, 0, 1) * 1920;
        const cy = clamp(fromY, 0, 1) * 1080;
        const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
        return reveal > 0 && g < 1 ? 1 : 0;
      }}
    >
      <Rect id="hole-0-circle-frame" x={960} y={540} w={1920 * 1.4} h={1080 + 1920 * 0.4} />
      <Group
        id="hole-0-circle-at"
        x={clamp(fromX, 0, 1) * 1920}
        y={clamp(fromY, 0, 1) * 1080}
        scale={(t) => {
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0.22) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0) / 0.78, 0, 1), 1);
          const turn = reveal <= 0 ? spin * (g - 1) * 1 : -spin * g * 1;
          const cx = clamp(fromX, 0, 1) * 1920;
          const cy = clamp(fromY, 0, 1) * 1080;
          const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
          return (far * g) / 100;
        }}
        rotate={(t) => {
          const L = duration > 0 ? duration : 1.2;
          const hd = clamp(hold, 0, L * 0.6);
          const half = (L - hd) / 2;
          const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
          const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
          const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0.22) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0) / 0.78, 0, 1), 1);
          const turn = reveal <= 0 ? spin * (g - 1) * 1 : -spin * g * 1;
          const cx = clamp(fromX, 0, 1) * 1920;
          const cy = clamp(fromY, 0, 1) * 1080;
          const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
          return turn;
        }}
      >
        <Morph
          id="hole-0-circle-morph"
          progress={(t) => {
            const L = duration > 0 ? duration : 1.2;
            const hd = clamp(hold, 0, L * 0.6);
            const half = (L - hd) / 2;
            const cover = progress >= 0 ? clamp(progress, 0, 1) : clamp(t / half, 0, 1);
            const reveal = progress >= 0 ? clamp(progress - 1, 0, 1) : clamp((t - half - hd) / half, 0, 1);
            const g = reveal <= 0 ? ease('inOutQuart', clamp((cover - 0.22) / 0.78, 0, 1), 1) : ease('inOutQuart', clamp((reveal - 0) / 0.78, 0, 1), 1);
            const turn = reveal <= 0 ? spin * (g - 1) * 1 : -spin * g * 1;
            const cx = clamp(fromX, 0, 1) * 1920;
            const cy = clamp(fromY, 0, 1) * 1080;
            const far = hypot(max(cx, 1920 - cx), max(cy, 1080 - cy)) / 0.7;
            return g;
          }}
        >
          <Path
            id="hole-0-circle-morph-shape"
            d="M100.0 0.0L99.9 4.4L99.6 8.7L99.1 13.1L98.5 17.4L97.6 21.6L96.6 25.9L95.4 30.1L94.0 34.2L92.4 38.3L90.6 42.3L88.7 46.2L86.6 50.0L84.3 53.7L81.9 57.4L79.3 60.9L76.6 64.3L73.7 67.6L70.7 70.7L67.6 73.7L64.3 76.6L60.9 79.3L57.4 81.9L53.7 84.3L50.0 86.6L46.2 88.7L42.3 90.6L38.3 92.4L34.2 94.0L30.1 95.4L25.9 96.6L21.6 97.6L17.4 98.5L13.1 99.1L8.7 99.6L4.4 99.9L0.0 100.0L-4.4 99.9L-8.7 99.6L-13.1 99.1L-17.4 98.5L-21.6 97.6L-25.9 96.6L-30.1 95.4L-34.2 94.0L-38.3 92.4L-42.3 90.6L-46.2 88.7L-50.0 86.6L-53.7 84.3L-57.4 81.9L-60.9 79.3L-64.3 76.6L-67.6 73.7L-70.7 70.7L-73.7 67.6L-76.6 64.3L-79.3 60.9L-81.9 57.4L-84.3 53.7L-86.6 50.0L-88.7 46.2L-90.6 42.3L-92.4 38.3L-94.0 34.2L-95.4 30.1L-96.6 25.9L-97.6 21.6L-98.5 17.4L-99.1 13.1L-99.6 8.7L-99.9 4.4L-100.0 0.0L-99.9 -4.4L-99.6 -8.7L-99.1 -13.1L-98.5 -17.4L-97.6 -21.6L-96.6 -25.9L-95.4 -30.1L-94.0 -34.2L-92.4 -38.3L-90.6 -42.3L-88.7 -46.2L-86.6 -50.0L-84.3 -53.7L-81.9 -57.4L-79.3 -60.9L-76.6 -64.3L-73.7 -67.6L-70.7 -70.7L-67.6 -73.7L-64.3 -76.6L-60.9 -79.3L-57.4 -81.9L-53.7 -84.3L-50.0 -86.6L-46.2 -88.7L-42.3 -90.6L-38.3 -92.4L-34.2 -94.0L-30.1 -95.4L-25.9 -96.6L-21.6 -97.6L-17.4 -98.5L-13.1 -99.1L-8.7 -99.6L-4.4 -99.9L-0.0 -100.0L4.4 -99.9L8.7 -99.6L13.1 -99.1L17.4 -98.5L21.6 -97.6L25.9 -96.6L30.1 -95.4L34.2 -94.0L38.3 -92.4L42.3 -90.6L46.2 -88.7L50.0 -86.6L53.7 -84.3L57.4 -81.9L60.9 -79.3L64.3 -76.6L67.6 -73.7L70.7 -70.7L73.7 -67.6L76.6 -64.3L79.3 -60.9L81.9 -57.4L84.3 -53.7L86.6 -50.0L88.7 -46.2L90.6 -42.3L92.4 -38.3L94.0 -34.2L95.4 -30.1L96.6 -25.9L97.6 -21.6L98.5 -17.4L99.1 -13.1L99.6 -8.7L99.9 -4.4Z"
          />
          <Path
            id="hole-0-circle-morph-round"
            d="M100.0 0.0L99.9 4.4L99.6 8.7L99.1 13.1L98.5 17.4L97.6 21.6L96.6 25.9L95.4 30.1L94.0 34.2L92.4 38.3L90.6 42.3L88.7 46.2L86.6 50.0L84.3 53.7L81.9 57.4L79.3 60.9L76.6 64.3L73.7 67.6L70.7 70.7L67.6 73.7L64.3 76.6L60.9 79.3L57.4 81.9L53.7 84.3L50.0 86.6L46.2 88.7L42.3 90.6L38.3 92.4L34.2 94.0L30.1 95.4L25.9 96.6L21.6 97.6L17.4 98.5L13.1 99.1L8.7 99.6L4.4 99.9L0.0 100.0L-4.4 99.9L-8.7 99.6L-13.1 99.1L-17.4 98.5L-21.6 97.6L-25.9 96.6L-30.1 95.4L-34.2 94.0L-38.3 92.4L-42.3 90.6L-46.2 88.7L-50.0 86.6L-53.7 84.3L-57.4 81.9L-60.9 79.3L-64.3 76.6L-67.6 73.7L-70.7 70.7L-73.7 67.6L-76.6 64.3L-79.3 60.9L-81.9 57.4L-84.3 53.7L-86.6 50.0L-88.7 46.2L-90.6 42.3L-92.4 38.3L-94.0 34.2L-95.4 30.1L-96.6 25.9L-97.6 21.6L-98.5 17.4L-99.1 13.1L-99.6 8.7L-99.9 4.4L-100.0 0.0L-99.9 -4.4L-99.6 -8.7L-99.1 -13.1L-98.5 -17.4L-97.6 -21.6L-96.6 -25.9L-95.4 -30.1L-94.0 -34.2L-92.4 -38.3L-90.6 -42.3L-88.7 -46.2L-86.6 -50.0L-84.3 -53.7L-81.9 -57.4L-79.3 -60.9L-76.6 -64.3L-73.7 -67.6L-70.7 -70.7L-67.6 -73.7L-64.3 -76.6L-60.9 -79.3L-57.4 -81.9L-53.7 -84.3L-50.0 -86.6L-46.2 -88.7L-42.3 -90.6L-38.3 -92.4L-34.2 -94.0L-30.1 -95.4L-25.9 -96.6L-21.6 -97.6L-17.4 -98.5L-13.1 -99.1L-8.7 -99.6L-4.4 -99.9L-0.0 -100.0L4.4 -99.9L8.7 -99.6L13.1 -99.1L17.4 -98.5L21.6 -97.6L25.9 -96.6L30.1 -95.4L34.2 -94.0L38.3 -92.4L42.3 -90.6L46.2 -88.7L50.0 -86.6L53.7 -84.3L57.4 -81.9L60.9 -79.3L64.3 -76.6L67.6 -73.7L70.7 -70.7L73.7 -67.6L76.6 -64.3L79.3 -60.9L81.9 -57.4L84.3 -53.7L86.6 -50.0L88.7 -46.2L90.6 -42.3L92.4 -38.3L94.0 -34.2L95.4 -30.1L96.6 -25.9L97.6 -21.6L98.5 -17.4L99.1 -13.1L99.6 -8.7L99.9 -4.4Z"
          />
        </Morph>
      </Group>
    </Subtract>
  </Group>
);
