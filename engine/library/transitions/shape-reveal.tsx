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
import ShapeRevealFrame from './shape-reveal/frame.tsx';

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
  <Group id="root">
    <ShapeRevealFrame
      id="frame"
      fromX={fromX}
      fromY={fromY}
      hold={hold}
      hole={hole}
      palette={palette}
      progress={progress}
      shape={shape}
      spin={spin}
      x={-960}
      y={-540}
    />
  </Group>
);
