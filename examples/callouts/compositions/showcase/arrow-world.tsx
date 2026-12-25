import ShowcaseArrowCard from './arrow-card.tsx';
import ShowcaseArrowEl from './arrow-el.tsx';

export default () => (
  <Group id="root">
    <ShowcaseArrowCard id="arrow-card@time" duration={4.3} offset={0} time={(t) => min(t + 0, 3.9999)} />
    <ShowcaseArrowEl id="arrow-el@time" duration={4.3} offset={0} time={(t) => min(t + 0, 3.9999)} />
  </Group>
);
