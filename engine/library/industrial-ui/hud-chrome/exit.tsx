import HudChromeBox from './box.tsx';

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
    <HudChromeBox
      id="box"
      bpm={bpm}
      chapter={chapter}
      clock={clock}
      code={code}
      date={date}
      enter={enter}
      frameLine={frameLine}
      ground={ground}
      groundLine={groundLine}
      hatchLine={hatchLine}
      ink={ink}
      meter={meter}
      opacity={(t) => {
        const k = duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0;
        return exit === 'fade' ? 1 - k : 1;
      }}
      phase={phase}
      rate={rate}
      section={section}
      seed={seed}
      signal={signal}
      tickLine={tickLine}
      title={title}
      x={(t) => {
        const k = duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0;
        return exit === 'wipe' ? 960 - 1920 * max(0, k * 1.1 - 0.1) : 1152;
      }}
      y={648}
    />
  </Group>
);
