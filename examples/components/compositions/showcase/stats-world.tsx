import ShowcaseTile from './tile.tsx';
import ShowcaseTile2 from './tile2.tsx';
import ShowcaseBadge from './badge.tsx';
import ShowcaseBadge2 from './badge2.tsx';

export default () => (
  <Group id="root">
    <Text
      id="stats-title"
      align="center"
      color="{md.sys.color.on-surface}"
      duration={4.5}
      size={48}
      split="words"
      stagger={0.0333}
      text="A number that counts on M3E springs"
      unitBlur={[
        { at: 0.166667, value: 10 },
        { at: 1.091667, value: 0, spring: { stiffness: 100, damping: 1 } },
      ]}
      unitOpacity={[
        { at: 0.166667, value: 0 },
        { at: 1.091667, value: 1, spring: { stiffness: 100, damping: 1 } },
      ]}
      unitY={[
        { at: 0.166667, value: 14 },
        { at: 1.091667, value: 0, spring: { stiffness: 100, damping: 1 } },
      ]}
      weight={700}
      x={960}
      y={150}
    />
    <ShowcaseTile id="tile@time" duration={4.5} offset={0} time={(t) => min(t + 0, 3.9999)} />
    <ShowcaseTile2 id="tile2@time" duration={4.5} offset={0} time={(t) => min(t + 0, 3.9999)} />
    <ShowcaseBadge id="badge@time" duration={4.5} offset={0} time={(t) => min(t + 0, 3.9999)} />
    <ShowcaseBadge2 id="badge2@time" duration={4.5} offset={0} time={(t) => min(t + 0, 3.9999)} />
  </Group>
);
