import TerminalCardBlock from './block.tsx';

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
  boxW: { type: 'number', default: 1300, group: 'Box' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  ink2: { type: 'color', default: 'light-dark(#55554F, #A8A8A8)', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
  bar: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  barText: { type: 'color', default: 'light-dark(#FFFFFF, #161616)', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <TerminalCardBlock
      id="block"
      bar={bar}
      barText={barText}
      boxW={boxW}
      clip={true}
      command={command}
      cps={cps}
      h={(t) => 170 * zoom}
      label={label}
      lead={lead}
      line={line}
      outs={outs}
      signal={signal}
      typeAt={typeAt}
      w={(t) => ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0) / 0.36, 0, 1)) * boxW}
      zoom={zoom}
    />
    <Text
      id="quote-label"
      color={ink2}
      font="'IU Saira', 'Noto Sans SC'"
      letterSpacing={0.14}
      lineHeight={1.574}
      opacity={(t) => ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (typeAt + len(command) / clamp(cps, 4, 40) + 1.1) - 0.3) / 0.3, 0, 1))}
      size={(t) => max(24 * zoom, 20)}
      stretch={125}
      text={quoteLabel}
      upper={true}
      weight={600}
      when={!empty(quote)}
      x={(t) => size('quote-label').w / 2}
      y={(t) => 170 * zoom + 46 * zoom + max(24 * zoom, 20) * (cjk(quoteLabel) ? 0.812 : 0.787)}
    />
    <Rect
      id="quote-caret"
      fill={signal}
      h={(t) => 62 * zoom}
      opacity={(t) => (t >= typeAt + len(command) / clamp(cps, 4, 40) + 1.1 - 0.3 ? 1 : 0)}
      w={(t) => 12 * zoom}
      when={!empty(quote)}
      x={(t) => 6 * zoom}
      y={(t) => 170 * zoom + 46 * zoom + max(24 * zoom, 20) * (cjk(quoteLabel) ? 1.599 : 1.574) + 10 * zoom + 76 * zoom * 1.16 - 31 * zoom}
    />
    <Text
      id="quote"
      color={ink}
      font="'Noto Sans SC', 'IU Saira'"
      lineHeight={1.448}
      size={(t) => 76 * zoom}
      text={quote}
      typed={(t) => clamp(floor((t - (typeAt + len(command) / clamp(cps, 4, 40) + 1.1)) * min(clamp(cps, 4, 40), 12)), 0, len(quote))}
      weight={900}
      when={!empty(quote)}
      x={(t) => 22 * zoom + size('quote').w / 2}
      y={(t) => 170 * zoom + 46 * zoom + max(24 * zoom, 20) * (cjk(quoteLabel) ? 1.599 : 1.574) + 10 * zoom + 76 * zoom * 0.724}
    />
  </Group>
);
