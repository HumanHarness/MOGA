// <whip-blur> (examples/transitions/components/whip-blur): the smear of a whip pan. Over whatever moves under it (best
// a push between the two shots, or a camera pan), the picture blurs, hardest at the cut, and streaks of light race
// across in the direction of travel, so the cut disappears into the motion. Place it over the whole frame, on top,
// centred on the cut (about 1.2 s, the cut at its middle).
//
// The stage's backdrop filter (blur, brightness) is a <Grade> holding a frame-sized rectangle: it grades only what is
// behind it (brightness 1 → 1.12 is about 0.16 stops). The streaks are a <Repeat>, each copy placed by its index from
// the stage's seeded `hash`, so every render matches; their colour is the film's ink at 35%: dark on a light film, light
// on a dark one (the stage mixes its surface-bright 70% there; the format has no color-mix, and a gradient cannot
// change colour by theme). `progress` below 0 runs on the
// element's clock; keyed 0 → 1 it covers and 1 → 2 it uncovers.
// The frame group does not clip: a clipped group is drawn on its own, so a <Grade> inside it would see nothing behind.
import WhipBlurFrame from './whip-blur/frame.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":2.4}};

export const params = {
  direction: { type: 'string', default: 'left', group: 'Look' },
  strength: { type: 'number', default: 1, min: 0, max: 2, group: 'Look' },
  streaks: { type: 'number', default: 10, min: 0, max: 30, group: 'Look' },
  seed: { type: 'number', default: 3, group: 'Look' },
  hold: { type: 'number', default: 0.03, min: 0, max: 0.5, group: 'Timing' },
  progress: { type: 'number', default: -1, min: -1, max: 2, group: 'Timing' },
};

export default () => (
  <Group id="root">
    <WhipBlurFrame id="frame" direction={direction} hold={hold} progress={progress} seed={seed} streaks={streaks} strength={strength} x={-960} y={-540} />
  </Group>
);
