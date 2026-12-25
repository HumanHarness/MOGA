import TeaserShadowShown2 from './shadow-shown-2.tsx';

export default () => (
  <Group id="root">
    <Group id="shadow">
      <Rect id="cut" duration={3.0667} fill="#fff" h={520} off={true} radius={28} w={420} />
      <TeaserShadowShown2 id="shadow-shown" duration={3.0667} matte={ref('cut')} matteMode="inverse" />
    </Group>
    <Rect id="box" duration={3.0667} fill="{md.sys.color.tertiary}" h={520} radius={28} w={420} />
  </Group>
);
