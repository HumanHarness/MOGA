import TerminalCardBlockShown from './block-shown.tsx';

export const params = {
  label: { type: 'string', default: 'TERMINAL · 在终端里运行', group: 'Text', translate: true },
  command: { type: 'string', default: 'moga hub_import @moga/industrial-ui', group: 'Text' },
  line: { type: 'string', default: '$ moga hub_import @moga/industrial-ui', group: 'Text' },
  lead: { type: 'number', default: 2, group: 'Text' },
  outs: { type: 'list', default: ['✓ industrial-ui  已导入 16 个部件'], group: 'Text', translate: true },
  typeAt: { type: 'number', default: 0.5, min: 0, group: 'Timing' },
  cps: { type: 'number', default: 16, min: 4, max: 40, group: 'Timing' },
  zoom: { type: 'number', default: 1, min: 0.3, max: 3, group: 'Look' },
  boxW: { type: 'number', default: 1300, group: 'Box' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
  bar: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  barText: { type: 'color', default: 'light-dark(#FFFFFF, #161616)', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <Path
      id="block-corner"
      d="M-1,0H0V1Z"
      fill="#fff"
      off={true}
      opacity={(t) => (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0) / 0.36, 0, 1)) < 1 ? 0 : 1)}
      scale={(t) => 26 * zoom}
      x={(t) => boxW}
    />
    <TerminalCardBlockShown
      id="block-shown"
      bar={bar}
      barText={barText}
      boxW={boxW}
      command={command}
      cps={cps}
      label={label}
      lead={lead}
      line={line}
      matte={ref('block-corner')}
      matteMode="inverse"
      outs={outs}
      signal={signal}
      typeAt={typeAt}
      zoom={zoom}
    />
  </Group>
);
