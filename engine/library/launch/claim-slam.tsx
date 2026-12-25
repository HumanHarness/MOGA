// <claim-slam> (examples/launch/components/claim-slam): a launch claim hit out one phrase at a time ("Faster. Simpler.
// Yours."): each phrase fills the frame and slams in from in front of it, sharp, with a jolt of the camera, on its own
// beat; the ground flips to the primary colour on every other hit (`flip`), so each lands as a cut. The last phrase
// holds with a slow push, then leaves (`exit`) `hold` seconds after it landed, or so it is gone at the element's end.
//
// `phrases` is the claim split after . ! ? or at | (the converter splits the stage's `text`). Every phrase is set the
// same size: 300 px at 1080p, or smaller so the widest (measured by the unseen `measure` column) fills 84 % of the
// width. The box clips, as the stage's does.
import ClaimSlamClaim from './claim-slam/claim.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":3}};

export const params = {
  phrases: { type: 'list', default: ['Faster.', 'Simpler.', 'Yours.'], group: 'Text' },
  beat: { type: 'number', default: 0.6, min: 0.25, group: 'Timing' },
  flip: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
};

export default () => (
  <Group id="root">
    <ClaimSlamClaim
      id="claim"
      beat={beat}
      clip={true}
      delay={delay}
      exit={exit}
      flip={flip}
      h={1080}
      hold={hold}
      phrases={phrases}
      w={1920}
      x={-960}
      y={-540}
    />
  </Group>
);
