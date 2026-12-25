import ShowcaseRing0 from './ring-0.tsx';
import ShowcaseRing1 from './ring-1.tsx';
import ShowcaseRing2 from './ring-2.tsx';

export default () => (
  <Group id="root">
    <ShowcaseRing0 id="ring-0@time" duration={4.8} offset={0} time={(t) => min(t + 0, 4.4999)} />
    <ShowcaseRing1 id="ring-1@time" duration={4.8} offset={0} time={(t) => min(t + 0, 4.4999)} />
    <ShowcaseRing2 id="ring-2@time" duration={4.8} offset={0} time={(t) => min(t + 0, 4.4999)} />
  </Group>
);
