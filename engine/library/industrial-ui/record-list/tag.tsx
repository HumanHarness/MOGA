export const params = {
  tag: { type: 'string', default: '' },
  index: { type: 'number', default: 0 },
  current: { type: 'number', default: 0, group: 'Look' },
  zoom: { type: 'number', default: 1, min: 0.3, max: 3, group: 'Look' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
  onSignal: { type: 'color', default: '#161616', group: 'Colour' },
  tagBg: { type: 'color', default: 'light-dark(#161616, #3A3A3A)', group: 'Colour' },
  tagFg: { type: 'color', default: 'light-dark(#FFFFFF, #EDEDED)', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <Path id="tag-corner" d="M0,-1V0H-1Z" fill="#fff" off={true} scale={(t) => 7 * zoom} x={(t) => 96 * zoom} y={(t) => 26 * zoom} />
    <Layer id="tag-shown" matte={ref('tag-corner')} matteMode="inverse">
      <Rect
        id="tag-ground"
        fill={tagBg}
        h={(t) => 26 * zoom}
        opacity={(t) => (abs(current - index) < 0.5 ? 0 : 1)}
        w={(t) => 96 * zoom}
        x={(t) => 48 * zoom}
        y={(t) => 13 * zoom}
      />
      <Text
        id="tag-text"
        color={tagFg}
        font="IU Saira"
        lineHeight={1.574}
        opacity={(t) => (abs(current - index) < 0.5 ? 0 : 1)}
        size={(t) => max(20 * zoom, 20)}
        stretch={112}
        text={tag}
        weight={700}
        x={(t) => 8 * zoom + size('tag-text').w / 2}
        y={(t) => 4 * zoom + size('tag-text').h / 2}
      />
      <Rect
        id="tag-ground-on"
        fill={signal}
        h={(t) => 26 * zoom}
        opacity={(t) => (abs(current - index) < 0.5 ? 1 : 0)}
        w={(t) => 96 * zoom}
        x={(t) => 48 * zoom}
        y={(t) => 13 * zoom}
      />
      <Text
        id="tag-text-on"
        color={onSignal}
        font="IU Saira"
        lineHeight={1.574}
        opacity={(t) => (abs(current - index) < 0.5 ? 1 : 0)}
        size={(t) => max(20 * zoom, 20)}
        stretch={112}
        text={tag}
        weight={700}
        x={(t) => 8 * zoom + size('tag-text-on').w / 2}
        y={(t) => 4 * zoom + size('tag-text-on').h / 2}
      />
      <Draw id="draw" in={[ref('tag-ground'), ref('tag-text'), ref('tag-ground-on'), ref('tag-text-on')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
  </Group>
);
