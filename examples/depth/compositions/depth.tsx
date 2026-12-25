export const meta = { title: 'Depth' };

export default (
  <Composition
    id="depth"
    background="{md.sys.color.surface}"
    duration={12}
    fps={30}
    height={1080}
    seed="classic-blue"
    theme="dark"
    variant="tonal-spot"
    width={1920}
  >
    <Camera
      id="camera"
      aperture={34}
      focusDistance={[
        { at: 2.8, value: depthOf('title') },
        { at: 4, value: depthOf('hero'), ease: 'inOutCubic' },
        { at: 9.8, value: depthOf('hero') },
        { at: 10.8, value: depthOf('caption'), ease: 'inOutCubic' },
      ]}
      lens={1200}
      x={[
        { at: 0, value: 900 },
        { at: 4.4, value: 1020, ease: 'inOutCubic' },
        { at: 7.6, value: 920, ease: 'inOutCubic' },
        { at: 12, value: 1000, ease: 'inOutCubic' },
      ]}
      y={540}
      z={[
        { at: 4.4, value: 1200 },
        { at: 7.8, value: -300, ease: 'inOutCubic' },
        { at: 12, value: -500, ease: 'outCubic' },
      ]}
    />
    <Rect id="dot0" fill="{md.sys.color.primary}" h={15} opacity={0.51} radius={7.5} w={15} x={1745} y={-743} z={-2291} />
    <Rect id="dot1" fill="{md.sys.color.tertiary}" h={12} opacity={0.47} radius={6} w={12} x={999} y={-848} z={-2626} />
    <Rect id="dot2" fill="{md.sys.color.secondary}" h={13} opacity={0.35} radius={6.5} w={13} x={567} y={1521} z={-259} />
    <Rect id="dot3" fill="{md.sys.color.on-surface}" h={29} opacity={0.46} radius={14.5} w={29} x={3288} y={771} z={-1486} />
    <Rect id="dot4" fill="{md.sys.color.primary}" h={11} opacity={0.36} radius={5.5} w={11} x={2824} y={-91} z={-7510} />
    <Rect id="dot5" fill="{md.sys.color.tertiary}" h={19} opacity={0.53} radius={9.5} w={19} x={2604} y={-418} z={-642} />
    <Rect id="dot6" fill="{md.sys.color.secondary}" h={21} opacity={0.32} radius={10.5} w={21} x={1208} y={-772} z={-4811} />
    <Rect id="dot7" fill="{md.sys.color.on-surface}" h={30} opacity={0.53} radius={15} w={30} x={583} y={-18} z={-1348} />
    <Rect id="dot8" fill="{md.sys.color.primary}" h={19} opacity={0.4} radius={9.5} w={19} x={2491} y={1137} z={-3325} />
    <Rect id="dot9" fill="{md.sys.color.tertiary}" h={26} opacity={0.42} radius={13} w={26} x={2911} y={1228} z={-4295} />
    <Rect id="dot10" fill="{md.sys.color.secondary}" h={14} opacity={0.36} radius={7} w={14} x={534} y={1311} z={-7541} />
    <Rect id="dot11" fill="{md.sys.color.on-surface}" h={11} opacity={0.53} radius={5.5} w={11} x={1835} y={1334} z={-3612} />
    <Rect id="dot12" fill="{md.sys.color.primary}" h={19} opacity={0.53} radius={9.5} w={19} x={1976} y={823} z={-6704} />
    <Rect id="dot13" fill="{md.sys.color.tertiary}" h={35} opacity={0.57} radius={17.5} w={35} x={3272} y={462} z={-3350} />
    <Rect id="dot14" fill="{md.sys.color.secondary}" h={31} opacity={0.63} radius={15.5} w={31} x={1725} y={2019} z={-185} />
    <Rect id="dot15" fill="{md.sys.color.on-surface}" h={22} opacity={0.48} radius={11} w={22} x={1837} y={-892} z={-1977} />
    <Rect id="dot16" fill="{md.sys.color.primary}" h={14} opacity={0.35} radius={7} w={14} x={-1333} y={1345} z={-1044} />
    <Rect id="dot17" fill="{md.sys.color.tertiary}" h={22} opacity={0.48} radius={11} w={22} x={2891} y={-718} z={-1681} />
    <Rect id="dot18" fill="{md.sys.color.secondary}" h={37} opacity={0.41} radius={18.5} w={37} x={2620} y={1632} z={-4096} />
    <Rect id="dot19" fill="{md.sys.color.on-surface}" h={21} opacity={0.36} radius={10.5} w={21} x={2958} y={1913} z={-3022} />
    <Rect id="dot20" fill="{md.sys.color.primary}" h={17} opacity={0.54} radius={8.5} w={17} x={-427} y={495} z={-1110} />
    <Rect id="dot21" fill="{md.sys.color.tertiary}" h={10} opacity={0.53} radius={5} w={10} x={539} y={148} z={-1802} />
    <Rect id="dot22" fill="{md.sys.color.secondary}" h={31} opacity={0.57} radius={15.5} w={31} x={1041} y={893} z={-7325} />
    <Rect id="dot23" fill="{md.sys.color.on-surface}" h={37} opacity={0.62} radius={18.5} w={37} x={2416} y={1664} z={-132} />
    <Rect id="dot24" fill="{md.sys.color.primary}" h={22} opacity={0.32} radius={11} w={22} x={-1102} y={943} z={-2839} />
    <Rect id="dot25" fill="{md.sys.color.tertiary}" h={16} opacity={0.32} radius={8} w={16} x={-796} y={60} z={-239} />
    <Rect id="dot26" fill="{md.sys.color.secondary}" h={15} opacity={0.31} radius={7.5} w={15} x={-1112} y={131} z={298} />
    <Rect id="dot27" fill="{md.sys.color.on-surface}" h={28} opacity={0.44} radius={14} w={28} x={-868} y={-203} z={-6695} />
    <Rect id="dot28" fill="{md.sys.color.primary}" h={14} opacity={0.49} radius={7} w={14} x={2774} y={2019} z={-2613} />
    <Rect id="dot29" fill="{md.sys.color.tertiary}" h={13} opacity={0.41} radius={6.5} w={13} x={-1109} y={68} z={-3571} />
    <Rect id="dot30" fill="{md.sys.color.secondary}" h={15} opacity={0.51} radius={7.5} w={15} x={-1520} y={1893} z={-6331} />
    <Rect id="dot31" fill="{md.sys.color.on-surface}" h={26} opacity={0.69} radius={13} w={26} x={-1499} y={624} z={-873} />
    <Rect id="dot32" fill="{md.sys.color.primary}" h={31} opacity={0.37} radius={15.5} w={31} x={-282} y={140} z={-6607} />
    <Rect id="dot33" fill="{md.sys.color.tertiary}" h={26} opacity={0.39} radius={13} w={26} x={2411} y={29} z={-5876} />
    <Rect id="dot34" fill="{md.sys.color.secondary}" h={40} opacity={0.63} radius={20} w={40} x={2794} y={1458} z={-6192} />
    <Rect id="dot35" fill="{md.sys.color.on-surface}" h={17} opacity={0.31} radius={8.5} w={17} x={1052} y={107} z={-5619} />
    <Group id="shot1">
      <Text
        id="title"
        align="center"
        color="{md.sys.color.on-surface}"
        duration={7.4}
        opacity={[
          { at: 0, value: 0 },
          { at: 0.6, value: 1, ease: 'outCubic' },
        ]}
        size={128}
        text="Depth, not layers"
        weight={700}
        x={960}
        y={490}
      />
      <Text
        id="sub"
        align="center"
        color="{md.sys.color.on-surface-variant}"
        duration={7.1}
        opacity={[
          { at: 0, value: 0 },
          { at: 0.6, value: 1, ease: 'outCubic' },
        ]}
        size={40}
        start={0.3}
        text="every element lives at a z you can animate"
        weight={500}
        x={960}
        y={610}
        z={-40}
      />
    </Group>
    <Group id="shot2">
      <Rect
        id="reach"
        duration={7.4}
        fill="{md.sys.color.surface-container-highest}"
        h={340}
        opacity={[
          { at: 0, value: 0 },
          { at: 0.7, value: 1, ease: 'outCubic' },
        ]}
        radius={32}
        start={4.6}
        w={560}
        x={200}
        y={[
          { at: 0, value: 800 },
          { at: 1, value: 600, ease: 'outCubic' },
        ]}
        z={-2000}
      />
      <Text
        id="reach-k"
        align="center"
        color="{md.sys.color.on-surface-variant}"
        duration={7.4}
        opacity={[
          { at: 0, value: 0 },
          { at: 0.7, value: 1, ease: 'outCubic' },
        ]}
        size={48}
        start={4.6}
        text="Reach"
        weight={600}
        x={90}
        y={[
          { at: 0, value: 690 },
          { at: 1, value: 490, ease: 'outCubic' },
        ]}
        z={-2000}
      />
      <Text
        id="reach-v"
        align="center"
        color="{md.sys.color.on-surface}"
        duration={7.4}
        opacity={[
          { at: 0, value: 0 },
          { at: 0.7, value: 1, ease: 'outCubic' },
        ]}
        size={112}
        start={4.6}
        text="2.4M"
        weight={700}
        x={140}
        y={[
          { at: 0, value: 820 },
          { at: 1, value: 620, ease: 'outCubic' },
        ]}
        z={-2000}
      />
      <Rect
        id="retention"
        duration={7.133333}
        fill="{md.sys.color.surface-container-highest}"
        h={340}
        opacity={[
          { at: 0, value: 0 },
          { at: 0.7, value: 1, ease: 'outCubic' },
        ]}
        radius={32}
        start={4.866667}
        w={560}
        x={960}
        y={[
          { at: 0, value: 800 },
          { at: 1, value: 600, ease: 'outCubic' },
        ]}
        z={-2350}
      />
      <Text
        id="retention-k"
        align="center"
        color="{md.sys.color.on-surface-variant}"
        duration={7.133333}
        opacity={[
          { at: 0, value: 0 },
          { at: 0.7, value: 1, ease: 'outCubic' },
        ]}
        size={48}
        start={4.866667}
        text="Retention"
        weight={600}
        x={850}
        y={[
          { at: 0, value: 690 },
          { at: 1, value: 490, ease: 'outCubic' },
        ]}
        z={-2350}
      />
      <Text
        id="retention-v"
        align="center"
        color="{md.sys.color.on-surface}"
        duration={7.133333}
        opacity={[
          { at: 0, value: 0 },
          { at: 0.7, value: 1, ease: 'outCubic' },
        ]}
        size={112}
        start={4.866667}
        text="68%"
        weight={700}
        x={900}
        y={[
          { at: 0, value: 820 },
          { at: 1, value: 620, ease: 'outCubic' },
        ]}
        z={-2350}
      />
      <Rect
        id="growth"
        duration={6.9}
        fill="{md.sys.color.surface-container-highest}"
        h={340}
        opacity={[
          { at: 0, value: 0 },
          { at: 0.7, value: 1, ease: 'outCubic' },
        ]}
        radius={32}
        start={5.1}
        w={560}
        x={1720}
        y={[
          { at: 0, value: 800 },
          { at: 1, value: 600, ease: 'outCubic' },
        ]}
        z={-2700}
      />
      <Text
        id="growth-k"
        align="center"
        color="{md.sys.color.on-surface-variant}"
        duration={6.9}
        opacity={[
          { at: 0, value: 0 },
          { at: 0.7, value: 1, ease: 'outCubic' },
        ]}
        size={48}
        start={5.1}
        text="Growth"
        weight={600}
        x={1610}
        y={[
          { at: 0, value: 690 },
          { at: 1, value: 490, ease: 'outCubic' },
        ]}
        z={-2700}
      />
      <Text
        id="growth-v"
        align="center"
        color="{md.sys.color.on-surface}"
        duration={6.9}
        opacity={[
          { at: 0, value: 0 },
          { at: 0.7, value: 1, ease: 'outCubic' },
        ]}
        size={112}
        start={5.1}
        text="+32%"
        weight={700}
        x={1660}
        y={[
          { at: 0, value: 820 },
          { at: 1, value: 620, ease: 'outCubic' },
        ]}
        z={-2700}
      />
    </Group>
    <Layer id="shot3" duration={2.8} start={9.2}>
      <Text
        id="caption"
        align="center"
        color="{md.sys.color.on-surface}"
        opacity={[
          { at: 0, value: 0 },
          { at: 0.8, value: 1, ease: 'outCubic' },
        ]}
        size={150}
        text="z is just a number you animate"
        weight={700}
        x={960}
        y={-180}
        z={-3000}
      />
      <Draw id="shot3-draw" in={[ref('caption')]} />
      <Output id="shot3-out" in={ref('shot3-draw')} />
    </Layer>
    <Rect
      id="hero-card"
      fill="{md.sys.color.primary}"
      h={330}
      radius={40}
      w={600}
      x={[
        { at: 4.6, value: 1380 },
        { at: 6.8, value: 1080, ease: 'inOutCubic' },
        { at: 9.6, value: 900, ease: 'inOutCubic' },
      ]}
      y={[
        { at: 4.6, value: 380 },
        { at: 9.6, value: 670, ease: 'inOutCubic' },
      ]}
      z={[
        { at: 4.6, value: -3000 },
        { at: 9.6, value: -1650, ease: 'inOutCubic' },
      ]}
    />
    <Text
      id="hero"
      align="center"
      color="{md.sys.color.on-primary}"
      size={92}
      text="Hero card"
      weight={700}
      x={[
        { at: 4.6, value: 1380 },
        { at: 6.8, value: 1080, ease: 'inOutCubic' },
        { at: 9.6, value: 900, ease: 'inOutCubic' },
      ]}
      y={[
        { at: 4.6, value: 380 },
        { at: 9.6, value: 670, ease: 'inOutCubic' },
      ]}
      z={[
        { at: 4.6, value: -3000 },
        { at: 9.6, value: -1650, ease: 'inOutCubic' },
      ]}
    />
  </Composition>
);
