// <terminal-card> (examples/industrial-ui/components/terminal-card): a dark block that opens like a shutter, a command
// typed into it a character a frame at `cps`, its answer lines (`outs`) after it in the accent; then, if there is
// one, a quote typed large under it. Anchored at the top left of its box (`boxW` wide). The converter writes the
// prompt and command as one `line` (`lead` characters of it the prompt and its space).
import TerminalCardExit from './terminal-card/exit.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":4}};

export const params = {
  label: { type: 'string', default: 'TERMINAL · 在终端里运行', group: 'Text', translate: true },
  command: { type: 'string', default: 'moga hub_import @moga/industrial-ui', group: 'Text' },
  line: { type: 'string', default: '$ moga hub_import @moga/industrial-ui', group: 'Text' },
  lead: { type: 'number', default: 2, group: 'Text' },
  outs: { type: 'list', default: ['✓ industrial-ui  已导入 16 个部件'], group: 'Text', translate: true },
  quoteLabel: { type: 'string', default: '// THEN TELL YOUR AGENT 然后对 AI 说', group: 'Text', translate: true },
  quote: { type: 'string', default: '', group: 'Text', translate: true },
  typeAt: { type: 'number', default: 0.5, min: 0, group: 'Timing' },
  cps: { type: 'number', default: 16, min: 4, max: 40, group: 'Timing' },
  zoom: { type: 'number', default: 1, min: 0.3, max: 3, group: 'Look' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  boxW: { type: 'number', default: 1300, group: 'Box' },
  boxH: { type: 'number', default: 420, group: 'Box' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  ink2: { type: 'color', default: 'light-dark(#55554F, #A8A8A8)', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
  bar: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  barText: { type: 'color', default: 'light-dark(#FFFFFF, #161616)', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <TerminalCardExit
      id="exit"
      bar={bar}
      barText={barText}
      boxH={boxH}
      boxW={boxW}
      clip={true}
      command={command}
      cps={cps}
      exit={exit}
      h={(t) => 3 * boxH}
      ink={ink}
      ink2={ink2}
      label={label}
      lead={lead}
      line={line}
      outs={outs}
      quote={quote}
      quoteLabel={quoteLabel}
      signal={signal}
      typeAt={typeAt}
      w={(t) => {
        const k =
          exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
        const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
        return 2 * boxW - left;
      }}
      x={(t) => {
        const k =
          exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
        const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
        return -boxW / 2 + left - (exit === 'wipe' ? k * 24 : 0);
      }}
      y={(t) => -boxH / 2 - boxH}
      zoom={zoom}
    />
  </Group>
);
