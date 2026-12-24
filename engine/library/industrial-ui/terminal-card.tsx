// <terminal-card> (examples/industrial-ui/components/terminal-card): a dark block that opens like a shutter, a command
// typed into it a character a frame at `cps`, its answer lines (`outs`) after it in the accent; then, if there is
// one, a quote typed large under it. Anchored at the top left of its box (`boxW` wide). The converter writes the
// prompt and command as one `line` (`lead` characters of it the prompt and its space).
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
  <Group
    id="exit"
    opacity={(t) => {
      const k = exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
      const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
      return exit === 'fade' ? 1 - k : 1;
    }}
    x={(t) => {
      const k = exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
      const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
      return -boxW / 2 + left - (exit === 'wipe' ? k * 24 : 0);
    }}
    y={(t) => -boxH / 2 - boxH}
    w={(t) => {
      const k = exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
      const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
      return 2 * boxW - left;
    }}
    h={(t) => 3 * boxH}
    clip
  >
    <Group
      id="box"
      x={(t) => {
        const k =
          exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
        const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
        return -left;
      }}
      y={(t) => boxH}
    >
      <Group id="block" clip mask="inverse" w={(t) => ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0) / 0.36, 0, 1)) * boxW} h={(t) => 170 * zoom}>
        <Path
          id="block-corner"
          d="M-1,0H0V1Z"
          fill="#fff"
          opacity={(t) => (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0) / 0.36, 0, 1)) < 1 ? 0 : 1)}
          x={(t) => boxW}
          scale={(t) => 26 * zoom}
        />
        <Rect id="block-ground" fill={bar} x={(t) => boxW / 2} y={(t) => (170 * zoom) / 2} w={(t) => boxW} h={(t) => 170 * zoom} />
        <Text
          id="label"
          text={label}
          font="'IU Saira', 'Noto Sans SC'"
          weight={600}
          stretch={125}
          upper
          letterSpacing={0.14}
          size={(t) => max(20 * zoom, 20)}
          lineHeight={1.574}
          color={barText}
          opacity={0.6}
          x={(t) => 30 * zoom + size('label').w / 2}
          y={(t) => 22 * zoom + max(20 * zoom, 20) * (cjk(label) ? 0.812 : 0.787)}
        />
        <Text
          id="line"
          text={line}
          font="mono"
          size={(t) => 32 * zoom}
          lineHeight={1.32}
          color={barText}
          typed={(t) => lead + clamp(floor((t - typeAt) * clamp(cps, 4, 40)), 0, len(command))}
          x={(t) => 30 * zoom + size('line').w / 2}
          y={(t) => 22 * zoom + max(20 * zoom, 20) * (cjk(label) ? 1.599 : 1.574) + 22 * zoom + 32 * zoom * 0.66}
        />
        <Rect
          id="caret"
          fill={barText}
          w={(t) => 14 * zoom}
          h={(t) => 28 * zoom}
          x={(t) => 30 * zoom + size('line').w + 7 * zoom}
          y={(t) => 22 * zoom + max(20 * zoom, 20) * (cjk(label) ? 1.599 : 1.574) + 22 * zoom + 32 * zoom * 1.02 + 32 * zoom * 0.12 - 14 * zoom}
          opacity={(t) => (t < typeAt + len(command) / clamp(cps, 4, 40) + 0.3 ? 1 : 0)}
        />
        {outs.map((out, i) => (
          <Text
            id="out"
            text={out}
            font="mono"
            size={(t) => max(28 * zoom, 20)}
            lineHeight={1.32}
            color={signal}
            x={(t) => 30 * zoom + size('out').w / 2}
            y={(t) =>
              22 * zoom + max(20 * zoom, 20) * (cjk(label) ? 1.599 : 1.574) + 22 * zoom + 32 * zoom * 1.32 + 12 * zoom + (i + 0.5) * max(28 * zoom, 20) * 1.32
            }
            opacity={(t) => (t >= typeAt + len(command) / clamp(cps, 4, 40) + 0.35 + i * 0.1 ? 1 : 0)}
          />
        ))}
      </Group>
      <Text
        id="quote-label"
        when={!empty(quote)}
        text={quoteLabel}
        font="'IU Saira', 'Noto Sans SC'"
        weight={600}
        stretch={125}
        upper
        letterSpacing={0.14}
        size={(t) => max(24 * zoom, 20)}
        lineHeight={1.574}
        color={ink2}
        opacity={(t) => ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (typeAt + len(command) / clamp(cps, 4, 40) + 1.1) - 0.3) / 0.3, 0, 1))}
        x={(t) => size('quote-label').w / 2}
        y={(t) => 170 * zoom + 46 * zoom + max(24 * zoom, 20) * (cjk(quoteLabel) ? 0.812 : 0.787)}
      />
      <Rect
        id="quote-caret"
        when={!empty(quote)}
        fill={signal}
        w={(t) => 12 * zoom}
        h={(t) => 62 * zoom}
        x={(t) => 6 * zoom}
        y={(t) => 170 * zoom + 46 * zoom + max(24 * zoom, 20) * (cjk(quoteLabel) ? 1.599 : 1.574) + 10 * zoom + 76 * zoom * 1.16 - 31 * zoom}
        opacity={(t) => (t >= typeAt + len(command) / clamp(cps, 4, 40) + 1.1 - 0.3 ? 1 : 0)}
      />
      <Text
        id="quote"
        when={!empty(quote)}
        text={quote}
        font="'Noto Sans SC', 'IU Saira'"
        weight={900}
        size={(t) => 76 * zoom}
        lineHeight={1.448}
        color={ink}
        typed={(t) => clamp(floor((t - (typeAt + len(command) / clamp(cps, 4, 40) + 1.1)) * min(clamp(cps, 4, 40), 12)), 0, len(quote))}
        x={(t) => 22 * zoom + size('quote').w / 2}
        y={(t) => 170 * zoom + 46 * zoom + max(24 * zoom, 20) * (cjk(quoteLabel) ? 1.599 : 1.574) + 10 * zoom + 76 * zoom * 0.724}
      />
    </Group>
  </Group>
);
