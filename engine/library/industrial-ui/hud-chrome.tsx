// <hud-chrome> (examples/industrial-ui/components/hud-chrome): the frame a whole film sits in, as a machine's
// operating screen. A hairline border 48 px in from the edges, drawn out from the corners; the film's name, chapter and
// section at the top left; its date, tempo and metre at the top right; along the bottom a running timecode, the phase,
// a ruler of beats with a playhead, the bar number and four beat lights; under it all faint contour lines (or a grid
// or hatching). Every number is real: the timecode and bars count from the film's clock (`clock` + the element's
// time) at `bpm`. Sizes are at 1080p, in a 1920 × 1080 box centred where it is placed.
//
// The contours are the stage's for its default seed (7) at 1920 × 1080, written out as one path: another seed draws
// none until a path can come from a parameter. The colours are the pack's palette, which engine/convert.ts works out
// per instance (kit.ts palette(theme, accent, paper)): `groundLine`, `frameLine` and `tickLine` are the ink at the
// stage's opacities. `rate` is the film's frame rate (the converter passes it). Generated: the counters are one Text a digit, so they keep their leading zeros.
import HudChromeExit from './hud-chrome/exit.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":3}};

export const params = {
  title: { type: 'string', default: '// INDUSTRIAL-UI', group: 'Text', translate: true },
  code: { type: 'string', default: 'PV-001', group: 'Text' },
  chapter: { type: 'string', default: '00', group: 'Text' },
  section: { type: 'string', default: '', group: 'Text', translate: true },
  date: { type: 'string', default: '2026.12.04', group: 'Text' },
  bpm: { type: 'number', default: 115, min: 1, group: 'Clock' },
  meter: { type: 'number', default: 4, min: 1, max: 4, group: 'Clock' },
  phase: { type: 'number', default: 1, min: 0, group: 'Clock' },
  clock: { type: 'number', default: 0, min: 0, group: 'Clock' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  ground: { type: 'string', default: 'contours', group: 'Look' },
  seed: { type: 'number', default: 7, group: 'Look' },
  enter: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
  groundLine: { type: 'color', default: 'light-dark(rgba(22,22,22,0.13), rgba(237,237,237,0.13))', group: 'Colour' },
  frameLine: { type: 'color', default: 'light-dark(rgba(22,22,22,0.28), rgba(237,237,237,0.28))', group: 'Colour' },
  tickLine: { type: 'color', default: 'light-dark(rgba(22,22,22,0.55), rgba(237,237,237,0.55))', group: 'Colour' },
  hatchLine: { type: 'color', default: 'light-dark(rgba(22,22,22,0.22), rgba(237,237,237,0.22))', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <HudChromeExit
      id="exit"
      bpm={bpm}
      chapter={chapter}
      clip={true}
      clock={clock}
      code={code}
      date={date}
      enter={enter}
      exit={exit}
      frameLine={frameLine}
      ground={ground}
      groundLine={groundLine}
      h={1296}
      hatchLine={hatchLine}
      ink={ink}
      meter={meter}
      phase={phase}
      rate={rate}
      section={section}
      seed={seed}
      signal={signal}
      tickLine={tickLine}
      title={title}
      w={(t) => {
        const k = duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0;
        return 2304 - (exit === 'wipe' ? 1920 * max(0, k * 1.1 - 0.1) : 0);
      }}
      x={(t) => {
        const k = duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0;
        return -960 + (exit === 'wipe' ? 1920 * max(0, k * 1.1 - 0.1) - k * 24 : -192);
      }}
      y={-648}
    />
  </Group>
);
