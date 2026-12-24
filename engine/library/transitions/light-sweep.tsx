// <light-sweep> (examples/transitions/components/light-sweep): a band of light crosses the frame at a slant. Ahead of
// it the picture is untouched; under it the picture burns bright and soft; at the cut the band is widest and the frame
// flashes to the scheme's lightest surface for a frame or two; then it carries on out the far side over the new shot.
// Light edged with a tint of the primary colour, so it reads on a light ground as well as a dark one. Place it over the
// whole frame, on top, centred on the cut (about 1.2 s, the cut at its middle).
//
// The stage's backdrop filter (brightness, saturate, blur of what is under the band; brightness 1.1 → 1.8 is about 0.14 → 0.85 stops of exposure) is a <Grade> holding the band: it
// grades only what is behind its shapes. Its core, a gradient of the primary at 22% and the bright surface at 92%, is
// two gradients here (the format has no color-mix). Motion blur is the engine's 180° shutter (the stage's default).
// `progress` below 0 runs on the element's clock; keyed 0 → 1 it covers and 1 → 2 it uncovers.
// The frame group does not clip: a clipped group is drawn on its own, so a <Grade> inside it would see nothing behind.
import LightSweepFrame from './light-sweep/frame.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":2.4}};

export const params = {
  angle: { type: 'number', default: 18, min: -60, max: 60, group: 'Look' },
  width: { type: 'number', default: 0.35, min: 0.05, max: 1, group: 'Look' },
  flash: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  hold: { type: 'number', default: 0.04, min: 0, max: 0.5, group: 'Timing' },
  progress: { type: 'number', default: -1, min: -1, max: 2, group: 'Timing' },
};

export default () => (
  <Group id="root">
    <LightSweepFrame id="frame" angle={angle} flash={flash} hold={hold} progress={progress} width={width} x={-960} y={-540} />
  </Group>
);
