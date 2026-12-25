export default () => (
  <Group id="root">
    <Star id="hole" fill="#000" inner={0.45} off={true} points={5} radius={130} rotate={(t) => t * 45} />
    <Repeat id="stripes" columns={1} count={9} gap={30} matte={ref('hole')}>
      <Rect id="stripe" fill="#f5c26b" h={16} w={300} />
    </Repeat>
  </Group>
);
