import ShowcaseStrap from './strap.tsx';
import ShowcaseSubs from './subs.tsx';

export default () => (
  <Group id="root">
    <Rect id="picture" duration={7.9} fill="{md.sys.color.surface-container}" h={1080} w={1920} x={960} y={540} />
    <Rect id="speaker" duration={7.9} fill="{md.sys.color.tertiary-container}" h={560} radius={9999} w={560} x={1180} y={520} />
    <ShowcaseStrap id="strap@time" duration={7.9} offset={0} time={(t) => min(t + 0, 7.4999)} />
    <ShowcaseSubs id="subs" duration={7.9} x={960} y={540} />
  </Group>
);
