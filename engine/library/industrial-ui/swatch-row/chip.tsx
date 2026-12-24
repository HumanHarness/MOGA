export const params = { colour: { type: 'string', default: '' }, index: { type: 'number', default: 0 }, side: { type: 'number', default: 140, group: 'Box' } };

export default () => (
  <Group id="root">
    <Path
      id="chip-corner"
      d="M0,-1V0H-1Z"
      fill="#fff"
      off={true}
      scale={(t) => side * 0.14 * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - index * 0.1) / 0.45, 0, 1))}
      x={(t) => side}
      y={(t) => side * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - index * 0.1) / 0.45, 0, 1))}
    />
    <Rect
      id="chip-fill"
      fill={colour}
      h={(t) => side * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - index * 0.1) / 0.45, 0, 1))}
      matte={ref('chip-corner')}
      matteMode="inverse"
      w={(t) => side}
      x={(t) => side / 2}
      y={(t) => (side * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - index * 0.1) / 0.45, 0, 1))) / 2}
    />
  </Group>
);
