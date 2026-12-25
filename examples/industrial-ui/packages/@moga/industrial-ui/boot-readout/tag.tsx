export const params = {
  tag: { type: 'string', default: '' },
  zoom: { type: 'number', default: 1, min: 0.3, max: 3, group: 'Look' },
  tagBg: { type: 'color', default: 'light-dark(#161616, #3A3A3A)', group: 'Colour' },
  tagFg: { type: 'color', default: 'light-dark(#FFFFFF, #EDEDED)', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <Path id="tag-corner" d="M0,-1V0H-1Z" fill="#fff" off={true} scale={(t) => 6 * zoom} x={(t) => 32 * zoom} y={(t) => 20 * zoom} />
    <Layer id="tag-shown" matte={ref('tag-corner')} matteMode="inverse">
      <Rect id="tag-ground" fill={tagBg} h={(t) => 20 * zoom} w={(t) => 32 * zoom} x={(t) => 16 * zoom} y={(t) => 10 * zoom} />
      <Text
        id="tag-text"
        color={tagFg}
        font="IU Saira"
        lineHeight={1.574}
        size={(t) => max(20 * zoom, 20)}
        stretch={112}
        text={tag}
        weight={700}
        x={(t) => 16 * zoom}
        y={(t) => 10 * zoom}
      />
      <Draw id="draw" in={[ref('tag-ground'), ref('tag-text')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
  </Group>
);
