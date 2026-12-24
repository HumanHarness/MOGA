export const params = {
  text: { type: 'string', default: 'Live preview', group: 'Text', translate: true },
  tx: { type: 'number', default: 900, group: 'Points' },
  lx: { type: 'number', default: 1180, group: 'Points' },
  look: { type: 'string', default: 'pill', group: 'Look' },
  accent: { type: 'color', default: '{md.sys.color.primary}', group: 'Look' },
  onAccent: { type: 'color', default: '{md.sys.color.on-primary}', group: 'Look' },
  size: { type: 'number', default: 1, min: 0.4, max: 4, group: 'Look' },
  height: { type: 'number', default: 1080, min: 1, group: 'Box' },
};

export default () => (
  <Group id="root">
    {/* pill */}
    <Layer id="pill" when={look === 'pill'}>
      <Row
        id="pill-row"
        fill={accent}
        paddingX={(t) => {
          const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
          return 22 * sc;
        }}
        paddingY={(t) => {
          const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
          return 11 * sc;
        }}
        radius={(t) => {
          const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
          return 9999;
        }}
        x={(t) => {
          return ((lx >= tx ? 1 : -1) * size('pill-row').w) / 2;
        }}
      >
        <Text
          id="pill-text"
          color={onAccent}
          font="flex"
          size={(t) => {
            const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
            return 28 * sc;
          }}
          text={text}
          weight={600}
        />
      </Row>
      <Draw id="draw" in={[ref('pill-row')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    {/* card */}
    <Layer id="card" when={look === 'card'}>
      <Rect
        id="card-shadow"
        blur={14}
        fill="rgba(0, 0, 0, 0.354)"
        h={(t) => size('card-row').h}
        radius={(t) => {
          const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
          return 14 * sc;
        }}
        w={(t) => size('card-row').w}
        x={(t) => {
          return ((lx >= tx ? 1 : -1) * size('card-row').w) / 2;
        }}
        y={10}
      />
      <Rect
        id="card-ring"
        h={(t) => size('card-row').h + 1}
        radius={(t) => {
          const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
          return 14 * sc + 0.5;
        }}
        stroke="{md.sys.color.outline-variant}"
        strokeWidth={1}
        w={(t) => size('card-row').w + 1}
        x={(t) => {
          return ((lx >= tx ? 1 : -1) * size('card-row').w) / 2;
        }}
      />
      <Row
        id="card-row"
        fill="{md.sys.color.surface-container-highest}"
        paddingX={(t) => {
          const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
          return 20 * sc;
        }}
        paddingY={(t) => {
          const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
          return 11 * sc;
        }}
        radius={(t) => {
          const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
          return 14 * sc;
        }}
        x={(t) => {
          return ((lx >= tx ? 1 : -1) * size('card-row').w) / 2;
        }}
      >
        <Text
          id="card-text"
          color="{md.sys.color.on-surface}"
          font="flex"
          size={(t) => {
            const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
            return 28 * sc;
          }}
          text={text}
          weight={600}
        />
      </Row>
      <Draw id="draw" in={[ref('card-shadow'), ref('card-ring'), ref('card-row')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    {/* tag */}
    <Layer id="tag" when={look === 'tag'}>
      <Row
        id="tag-row"
        paddingX={(t) => {
          const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
          return 0 * sc;
        }}
        paddingY={(t) => {
          const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
          return 0;
        }}
        radius={(t) => {
          const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
          return 9999;
        }}
        x={(t) => {
          return ((lx >= tx ? 1 : -1) * size('tag-row').w) / 2;
        }}
      >
        <Text
          id="tag-text"
          color="{md.sys.color.on-surface}"
          font="flex"
          size={(t) => {
            const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
            return 28 * sc;
          }}
          text={text}
          weight={600}
        />
      </Row>
      <Draw id="draw" in={[ref('tag-row')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
  </Group>
);
