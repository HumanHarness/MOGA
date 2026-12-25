import TeaserShadowShown4 from './shadow-shown-4.tsx';

export default () => (
  <Group id="root">
    <Group id="shadow">
      <Rect id="cut" duration={3.1667} fill="#fff" h={400} off={true} radius={48} w={1040} />
      <TeaserShadowShown4 id="shadow-shown" duration={3.1667} matte={ref('cut')} matteMode="inverse" />
    </Group>
    <Rect id="box" duration={3.1667} fill="{md.sys.color.secondary-fixed}" h={400} radius={48} w={1040} />
  </Group>
);
