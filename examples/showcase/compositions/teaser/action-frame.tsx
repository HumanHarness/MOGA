import TeaserActionFootageIdle from './action-footage-idle.tsx';
import TeaserPanel from './panel.tsx';
import TeaserActionGrainIdle from './action-grain-idle.tsx';

export default () => (
  <Group id="action-world">
    <Camera
      id="camera"
      duration={3.1667}
      x={960}
      y={540}
      zoom={[
        { at: 0, value: 1.04 },
        { at: 2.667, value: 1 },
      ]}
    />
    <Rect id="action-ground" duration={3.1667} fill="#000000" fixed={true} h={1080} w={1920} x={960} y={540} />
    <TeaserActionFootageIdle id="action-footage@idle" duration={3.1667} y={(t) => sin((t + 5.3333 - 5.3333 + 0) * 1.884956 + 14) * 6} />
    <Layer id="action-shade@idle" duration={3.1667} y={(t) => sin((t + 5.3333 - 5.3333 + 0) * 1.884956 + 12) * 6}>
      <Rect id="action-shade" fill="{md.sys.color.scrim}" h={1080} opacity={0.7367} w={1920} x={960} y={540} />
      <Draw id="action-shade@idle-draw" in={[ref('action-shade')]} />
      <Output id="action-shade@idle-out" in={ref('action-shade@idle-draw')} />
    </Layer>
    <TeaserPanel
      id="panel"
      duration={3.1667}
      opacity={[
        { at: 0, value: 0 },
        { at: 0.5, value: 1, ease: '{video.motion.ease.fade}' },
      ]}
      scale={[
        { at: 0, value: 0.6 },
        { at: 0.6, value: 1, ease: '{video.motion.ease.pop}' },
      ]}
      x={960}
      y={520}
    />
    <Text
      id="ask"
      align="center"
      color="{md.sys.color.on-secondary-fixed}"
      duration={3.1667}
      font="flex"
      size={72}
      text="一句话，组一支小队"
      typed={[
        { at: 0, value: 0 },
        { at: 0.266667, value: 0 },
        { at: 0.366667, value: 1 },
        { at: 0.4, value: 1.1667 },
        { at: 0.433333, value: 2 },
        { at: 0.466667, value: 2.3333 },
        { at: 0.5, value: 3.1667 },
        { at: 0.566667, value: 3.8333 },
        { at: 0.6, value: 4 },
        { at: 0.633333, value: 4 },
        { at: 0.666667, value: 4.3333 },
        { at: 0.733333, value: 6 },
        { at: 0.833333, value: 7 },
        { at: 0.866667, value: 7 },
        { at: 0.9, value: 7.1667 },
        { at: 0.933333, value: 8 },
        { at: 1.033333, value: 9 },
        { at: 2.633333, value: 9 },
      ]}
      weight={700}
      x={960}
      y={450}
    />
    <Row
      id="cta"
      align="center"
      duration={3.1667}
      fill={[
        { at: 0, value: 'rgba(78, 94, 140, 1)' },
        { at: 1.4, value: 'rgba(78, 94, 140, 1)' },
        { at: 1.433333, value: 'rgba(88, 103, 147, 1)' },
        { at: 1.466667, value: 'rgba(94, 108, 151, 1)' },
        { at: 1.5, value: 'rgba(95, 109, 151, 1)' },
        { at: 1.666667, value: 'rgba(95, 109, 151, 1)' },
        { at: 1.733333, value: 'rgba(82, 98, 143, 1)' },
        { at: 1.766667, value: 'rgba(79, 95, 141, 1)' },
        { at: 1.8, value: 'rgba(78, 94, 140, 1)' },
        { at: 2.633333, value: 'rgba(78, 94, 140, 1)' },
      ]}
      gap={12}
      h={96}
      paddingX={48}
      radius={[
        { at: 0, value: 48 },
        { at: 1.4, value: 48 },
        { at: 1.433333, value: 28.52 },
        { at: 1.466667, value: 18.68 },
        { at: 1.5, value: 16.48 },
        { at: 1.533333, value: 16.08 },
        { at: 1.666667, value: 16 },
        { at: 1.7, value: 27.96 },
        { at: 1.733333, value: 40.23 },
        { at: 1.766667, value: 45.79 },
        { at: 1.8, value: 47.59 },
        { at: 1.833333, value: 48.01 },
        { at: 1.866667, value: 48.05 },
        { at: 2.4, value: 48 },
        { at: 2.633333, value: 48 },
      ]}
      scale={[
        { at: 0.9, value: 0 },
        { at: 1.5, value: 1.5, ease: '{video.motion.ease.pop}' },
      ]}
      x={960}
      y={600}
    >
      <Text id="label" color="rgba(249, 248, 255, 1)" font="flex" lineHeight={1.3333} size={24} text="建一个技术小队" weight={400} />
    </Row>
    <Layer
      id="pointer"
      duration={3.1667}
      opacity={[
        { at: 0, value: 0 },
        { at: 0.2, value: 0 },
        { at: 0.233333, value: 0.1289 },
        { at: 0.266667, value: 0.2489 },
        { at: 0.3, value: 0.36 },
        { at: 0.333333, value: 0.4622 },
        { at: 0.366667, value: 0.5556 },
        { at: 0.4, value: 0.64 },
        { at: 0.433333, value: 0.7156 },
        { at: 0.466667, value: 0.7822 },
        { at: 0.5, value: 0.84 },
        { at: 0.533333, value: 0.8889 },
        { at: 0.566667, value: 0.9289 },
        { at: 0.6, value: 0.96 },
        { at: 0.633333, value: 0.9822 },
        { at: 0.666667, value: 0.9956 },
        { at: 0.7, value: 1 },
        { at: 2.633333, value: 1 },
      ]}
      scale={[
        { at: 0, value: 1 },
        { at: 1.4, value: 1 },
        { at: 1.433333, value: 0.9327 },
        { at: 1.466667, value: 0.8637 },
        { at: 1.5, value: 0.8324 },
        { at: 1.533333, value: 0.8223 },
        { at: 1.566667, value: 0.8873 },
        { at: 1.6, value: 0.9562 },
        { at: 1.633333, value: 0.9876 },
        { at: 1.666667, value: 0.9977 },
        { at: 1.7, value: 1 },
        { at: 2.1, value: 1 },
        { at: 2.633333, value: 1 },
      ]}
      x={[
        { at: 0, value: 1500 },
        { at: 0.533333, value: 1500 },
        { at: 0.566667, value: 1499.95 },
        { at: 0.6, value: 1498.51 },
        { at: 0.633333, value: 1492.94 },
        { at: 0.666667, value: 1480.4 },
        { at: 0.7, value: 1458.08 },
        { at: 0.733333, value: 1423.15 },
        { at: 0.766667, value: 1372.8 },
        { at: 0.8, value: 1304.19 },
        { at: 0.833333, value: 1215.79 },
        { at: 0.866667, value: 1136.31 },
        { at: 0.9, value: 1076.58 },
        { at: 0.933333, value: 1033.79 },
        { at: 0.966667, value: 1005.1 },
        { at: 1, value: 987.7 },
        { at: 1.033333, value: 978.76 },
        { at: 1.066667, value: 975.47 },
        { at: 1.1, value: 975 },
        { at: 2, value: 975 },
        { at: 2.033333, value: 975.24 },
        { at: 2.066667, value: 976.94 },
        { at: 2.1, value: 981.56 },
        { at: 2.133333, value: 990.56 },
        { at: 2.166667, value: 1005.38 },
        { at: 2.233333, value: 1049.62 },
        { at: 2.266667, value: 1064.44 },
        { at: 2.3, value: 1073.44 },
        { at: 2.333333, value: 1078.06 },
        { at: 2.366667, value: 1079.76 },
        { at: 2.4, value: 1080 },
        { at: 2.633333, value: 1080 },
      ]}
      y={[
        { at: 0, value: 900 },
        { at: 0.533333, value: 900 },
        { at: 0.566667, value: 899.97 },
        { at: 0.6, value: 899.19 },
        { at: 0.633333, value: 896.17 },
        { at: 0.666667, value: 889.36 },
        { at: 0.7, value: 877.24 },
        { at: 0.733333, value: 858.28 },
        { at: 0.766667, value: 830.95 },
        { at: 0.8, value: 793.71 },
        { at: 0.833333, value: 745.71 },
        { at: 0.866667, value: 702.57 },
        { at: 0.9, value: 670.14 },
        { at: 0.933333, value: 646.91 },
        { at: 0.966667, value: 631.34 },
        { at: 1, value: 621.89 },
        { at: 1.033333, value: 617.04 },
        { at: 1.066667, value: 615.26 },
        { at: 1.1, value: 615 },
        { at: 2, value: 615 },
        { at: 2.033333, value: 615.24 },
        { at: 2.066667, value: 616.94 },
        { at: 2.1, value: 621.56 },
        { at: 2.133333, value: 630.56 },
        { at: 2.166667, value: 645.38 },
        { at: 2.233333, value: 689.62 },
        { at: 2.266667, value: 704.44 },
        { at: 2.3, value: 713.44 },
        { at: 2.333333, value: 718.06 },
        { at: 2.366667, value: 719.76 },
        { at: 2.4, value: 720 },
        { at: 2.633333, value: 720 },
      ]}
    >
      <Path
        id="path"
        d="M3 3 L3 47 L15 36 L23 54 L31 50 L23 33 L39 33 Z"
        fill="{md.sys.color.secondary-fixed}"
        stroke="{md.sys.color.on-secondary-fixed}"
        strokeWidth={3}
        x={-21}
        y={-29}
      />
      <Draw id="pointer-draw" in={[ref('path')]} />
      <Output id="pointer-out" in={ref('pointer-draw')} />
    </Layer>
    <TeaserActionGrainIdle id="action-grain@idle" duration={3.1667} y={(t) => sin((t + 5.3333 - 5.3333 + 0) * 1.884956 + 12) * 6} />
  </Group>
);
