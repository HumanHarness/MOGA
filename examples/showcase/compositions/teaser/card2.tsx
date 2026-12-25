import TeaserShadowShown2 from './shadow-shown-2.tsx';

export default () => (
  <Group id="root">
    <Group id="shadow">
      <Rect id="cut" duration={3.0667} fill="#fff" h={560} off={true} radius={40} w={420} />
      <TeaserShadowShown2 id="shadow-shown" duration={3.0667} matte={ref('cut')} matteMode="inverse" />
    </Group>
    <Video id="picture" duration={3.0667} fit="cover" h={560} offset={0.2} radius={40} speed={1} src="media/office.mp4" w={420} />
  </Group>
);
