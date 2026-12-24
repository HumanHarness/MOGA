// <wipe-panels> (examples/transitions/components/wipe-panels): bands of colour slice across the frame at a slant, one
// after another, until the frame is covered; the cut happens under them, and they carry on out of the far side, the
// top band first, so each colour peels away before the new shot shows. Place it over the whole frame, on top, centred
// on the cut (about 1.2 s, the cut at its middle).
//
// The stage turns a rig 2.2 frames wide (`inset: -60%`) by the direction and the slant and slides each band along it:
// here the bands are 2.2 × 1920 by 2.2 × 1080, turned by `rotate` on their group. `progress` below 0 runs on the
// element's clock (covered at its middle for `hold` seconds); keyed 0 → 1 it covers and 1 → 2 it uncovers. Motion blur
// is the engine's, a 180° shutter (the stage's default `shutter`; `motionBlur` takes a fixed number), smeared along how
// far each band moves in the frame, keyed or not. The palette picks M3 roles,
// strongest on the top band.
import WipePanelsFrame from './wipe-panels/frame.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":2.4}};

export const params = {
  panels: { type: 'number', default: 3, min: 1, max: 4, group: 'Look' },
  direction: { type: 'string', default: 'right', group: 'Look' },
  angle: { type: 'number', default: 12, min: -45, max: 45, group: 'Look' },
  palette: { type: 'string', default: 'primary', group: 'Look' },
  hold: { type: 'number', default: 0.06, min: 0, max: 0.5, group: 'Timing' },
  progress: { type: 'number', default: -1, min: -1, max: 2, group: 'Timing' },
};

export default () => (
  <Group id="root">
    <WipePanelsFrame
      id="frame"
      angle={angle}
      clip={true}
      direction={direction}
      h={1080}
      hold={hold}
      palette={palette}
      panels={panels}
      progress={progress}
      w={1920}
      x={-960}
      y={-540}
    />
  </Group>
);
