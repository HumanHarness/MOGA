// A component: its declared parameters are the only tracks an instance shows, and the only values it takes.
export const params = {
  size: { type: 'number', default: 80, min: 0, max: 400, group: 'Shape' },
  spin: { type: 'number', default: 0, group: 'Motion' },
  color: { type: 'color', default: '#6b4f8a', group: 'Look' },
  label: { type: 'string', default: 'new', group: 'Look' },
};

export default () => (
  <Group id="root">
    <Ellipse id="disc" w={size * 2.4} h={size * 2.4} fill="#ffffff" stroke={color} strokeWidth={size / 12} />
    <Star id="star" points={8} radius={size} inner={0.72} fill={color} rotate={(t) => t * spin} />
    <Text id="label" text={label} y={size * 1.6} size={size / 3} color={color} />
  </Group>
);
