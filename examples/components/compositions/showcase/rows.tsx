import StaggerList from '@moga/components/stagger-list.tsx';

export default () => (
  <Group id="root">
    <StaggerList
      id="rows"
      boxH={516}
      boxW={900}
      delay={0.8}
      duration={4.5}
      selected={[
        { at: 0, value: 0 },
        { at: 2, value: 0 },
        { at: 2.033333, value: 0.2973 },
        { at: 2.1, value: 1.3197 },
        { at: 2.133333, value: 1.6638 },
        { at: 2.166667, value: 1.8708 },
        { at: 2.233333, value: 2.0201 },
        { at: 3.2, value: 2 },
        { at: 3.233333, value: 2.1487 },
        { at: 3.3, value: 2.6598 },
        { at: 3.333333, value: 2.8319 },
        { at: 3.433333, value: 3.01 },
        { at: 4.466667, value: 3 },
      ]}
      x={960}
      y={620}
    />
  </Group>
);
