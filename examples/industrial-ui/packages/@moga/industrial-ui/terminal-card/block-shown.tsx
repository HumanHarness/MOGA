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
    <Rect id="block-ground" fill={bar} h={(t) => 170 * zoom} w={(t) => boxW} x={(t) => boxW / 2} y={(t) => (170 * zoom) / 2} />
    <Text
      id="label"
      color={barText}
      font="'IU Saira', 'Noto Sans SC'"
      letterSpacing={0.14}
      lineHeight={1.574}
      opacity={0.6}
      size={(t) => max(20 * zoom, 20)}
      stretch={125}
      text={label}
      upper={true}
      weight={600}
      x={(t) => 30 * zoom + size('label').w / 2}
      y={(t) => 22 * zoom + max(20 * zoom, 20) * (cjk(label) ? 0.812 : 0.787)}
    />
    <Text
      id="line"
      color={barText}
      font="mono"
      lineHeight={1.32}
      size={(t) => 32 * zoom}
      text={line}
      typed={(t) => lead + clamp(floor((t - typeAt) * clamp(cps, 4, 40)), 0, len(command))}
      x={(t) => 30 * zoom + size('line').w / 2}
      y={(t) => 22 * zoom + max(20 * zoom, 20) * (cjk(label) ? 1.599 : 1.574) + 22 * zoom + 32 * zoom * 0.66}
    />
    <Rect
      id="caret"
      fill={barText}
      h={(t) => 28 * zoom}
      opacity={(t) => (t < typeAt + len(command) / clamp(cps, 4, 40) + 0.3 ? 1 : 0)}
      w={(t) => 14 * zoom}
      x={(t) => 30 * zoom + size('line').w + 7 * zoom}
      y={(t) => 22 * zoom + max(20 * zoom, 20) * (cjk(label) ? 1.599 : 1.574) + 22 * zoom + 32 * zoom * 1.02 + 32 * zoom * 0.12 - 14 * zoom}
    />
    {outs.map((out, i) => (
      <Text
        id="out"
        color={signal}
        font="mono"
        lineHeight={1.32}
        opacity={(t) => (t >= typeAt + len(command) / clamp(cps, 4, 40) + 0.35 + i * 0.1 ? 1 : 0)}
        size={(t) => max(28 * zoom, 20)}
        text={out}
        x={(t) => 30 * zoom + size('out').w / 2}
        y={(t) =>
          22 * zoom + max(20 * zoom, 20) * (cjk(label) ? 1.599 : 1.574) + 22 * zoom + 32 * zoom * 1.32 + 12 * zoom + (i + 0.5) * max(28 * zoom, 20) * 1.32
        }
      />
    ))}
  </Group>
);
