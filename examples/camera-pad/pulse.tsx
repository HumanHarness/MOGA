export const params = {
  radius: { type: 'number', default: 128, min: 20, max: 300 },
  spread: { type: 'number', default: 200, min: 0, max: 400 },
};

export default () => (
  <Group id="body">
    <Ellipse id="halo" w={radius * 2} h={radius * 2} fill="#7765df" />
    <Ellipse id="core" w={radius * 1.4} h={radius * 1.4} fill="#171631" />
    <Ellipse id="left" x={-spread} w={48} h={48} fill="#75ead2" />
    <Ellipse id="right" x={spread} w={48} h={48} fill="#75ead2" />
  </Group>
);
