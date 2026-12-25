import ShowcaseTile0 from './tile-0.tsx';
import ShowcaseTile1 from './tile-1.tsx';
import ShowcaseTile2 from './tile-2.tsx';

export default () => (
  <Group id="root">
    <ShowcaseTile0 id="tile-0@time" duration={4.8} offset={0} time={(t) => min(t + 0, 4.4999)} />
    <ShowcaseTile1 id="tile-1@time" duration={4.8} offset={0} time={(t) => min(t + 0, 4.4999)} />
    <ShowcaseTile2 id="tile-2@time" duration={4.8} offset={0} time={(t) => min(t + 0, 4.4999)} />
  </Group>
);
