import KeywordCaptions from '@moga/kinetic-type/keyword-captions.tsx';

export default () => (
  <Group id="root">
    <Rect id="picture" duration={6} fill="{md.sys.color.surface-container}" h={1080} w={1920} x={960} y={540} />
    <KeywordCaptions
      id="captions-el"
      duration={6}
      info={[
        '0,0.3,0,0',
        '0,0.6846,0,1',
        '0,1.0692,0,1',
        '0,1.4538,1,1',
        '1,2.2,0,0',
        '1,2.3923,0,0',
        '1,2.5846,0,0',
        '1,2.7769,0,0',
        '1,2.9692,0,0',
        '1,3.1615,0,0',
        '1,3.3538,1,0',
        '2,4,0,0',
        '2,4.3846,1,1',
      ]}
      spans={['0.3,2.2', '2.2,4', '4,6']}
      units={['One', 'element', 'per', 'caption', '每', '个', '词', '说', '到', '时', '弹出', 'Keywords', 'pop']}
      x={960}
      y={540}
    />
  </Group>
);
