// Converted by engine/convert.ts from examples/sample, composition "el-panel-review". Do not edit; edit the source and convert again.
import ElPanelReviewLgM from "./el-panel-review/lg-m.tsx";
import ElPanelReviewFxL from "./el-panel-review/fx-l.tsx";

export default (
  <Composition
    id="el-panel-review"
    background="transparent"
    duration={7}
    fps={60}
    height={1080}
    seed="classic-blue"
    variant="tonal-spot"
    width={1920}
  >
    <Rect
      id="stage"
      fill="{md.sys.color.surface-container-high}"
      h={620}
      opacity={[{at: 0.1, value: 0}, {at: 0.333, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
      radius={32}
      scale={[{at: 0.1, value: 0.85}, {at: 0.537, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      w={1100}
      x={720}
      y={400}
    />
    <Rect
      id="frame"
      fill="{md.sys.color.surface-container-lowest}"
      h={560}
      opacity={[{at: 0.2, value: 0}, {at: 0.433, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
      radius={22}
      scale={[{at: 0.2, value: 0.85}, {at: 0.637, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      w={1040}
      x={720}
      y={400}
    />
    <Group id="lg@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 0.01}, {at: 1.333333, value: 0}, {at: 1.35, value: 100000}, {at: 6.983333, value: 100000}]}
        off={true}
        w={[{at: 0, value: 0.01}, {at: 1.333333, value: 0}, {at: 1.35, value: 100000}, {at: 6.983333, value: 100000}]}
        x={[{at: 0, value: -99999}, {at: 1.333333, value: -99999}, {at: 1.35, value: 0}, {at: 6.983333, value: 0}]}
        y={[{at: 0, value: -99999}, {at: 1.333333, value: -99999}, {at: 1.35, value: 0}, {at: 6.983333, value: 0}]}
      />
      <Rect
        id="lg"
        fill="{md.sys.color.primary-container}"
        h={200}
        matte={ref("box")}
        opacity={[{at: 0.35, value: 0}, {at: 0.583, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
        radius={50}
        scale={[{at: 0.35, value: 0.85}, {at: 0.787, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
        w={200}
        x={430}
        y={[{at: 4.45, value: 462}, {at: 4.887, value: 410, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      />
    </Group>
    <ElPanelReviewLgM
      id="lg-m"
      opacity={[{at: 1.416667, value: 0}, {at: 1.916667, value: 1, ease: "out(2)"}]}
      scale={[{at: 1.416667, value: 0.6}, {at: 2.016667, value: 1, ease: "outBack(1.4)"}]}
      x={430}
      y={[{at: 4.45, value: 462}, {at: 4.887, value: 410, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
    />
    <Text
      id="st-t"
      align="left"
      color="{md.sys.color.on-surface}"
      font="flex"
      size={72}
      split="chars"
      stagger={0.05}
      text="你的审美"
      unitOpacity={[{at: 0.5, value: 0}, {at: 0.9, value: 1, ease: "out(3)"}]}
      unitY={[{at: 0.5, value: 24}, {at: 0.9, value: 0, ease: "out(3)"}]}
      w={440}
      weight={700}
      x={800}
      y={370}
    />
    <Text
      id="st-s"
      align="left"
      color="{md.sys.color.on-surface-variant}"
      font="flex"
      size={40}
      split="chars"
      stagger={0.04}
      text="AI 记得住"
      unitBlur={[{at: 0.75, value: 10}, {at: 1.675, value: 0, spring: {stiffness: 100, damping: 1}}]}
      unitOpacity={[{at: 0.75, value: 0}, {at: 1.675, value: 1, spring: {stiffness: 100, damping: 1}}]}
      unitY={[{at: 0.75, value: 14}, {at: 1.675, value: 0, spring: {stiffness: 100, damping: 1}}]}
      w={440}
      weight={500}
      x={800}
      y={454}
    />
    <Rect
      id="tl"
      fill="{md.sys.color.surface-container-low}"
      h={120}
      opacity={[{at: 0.3, value: 0}, {at: 0.533, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
      radius={32}
      scale={[{at: 0.3, value: 0.85}, {at: 0.737, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      w={1100}
      x={720}
      y={850}
    />
    <Rect
      id="pb"
      fill="{md.sys.color.primary-container}"
      h={56}
      radius={9999}
      scale={[{at: 0.4, value: 0}, {at: 1, value: 1, ease: "outBack(1.4)"}]}
      w={56}
      x={250}
      y={850}
    />
    <Layer id="pb-i" opacity={[{at: 0.45, value: 0}, {at: 0.95, value: 1, ease: "out(2)"}]} x={252} y={850}>
      <Path id="path" d="M9 5 L22 14 L9 23 Z" fill="{md.sys.color.on-primary-container}" x={-14} y={-14} />
      <Draw id="draw" in={[ref("path")]} />
      <Output id="out" in={ref("draw")} />
    </Layer>
    <Rect
      id="pbar"
      fill="{md.sys.color.surface-container-highest}"
      h={12}
      radius={6}
      w={[{at: 0.45, value: 0}, {at: 0.812, value: 870, spring: "{md.sys.motion.spring.expressive.spatial.fast}"}]}
      x={765}
      y={850}
    />
    <Rect
      id="ph"
      fill="{md.sys.color.primary}"
      h={48}
      opacity={[{at: 0.45, value: 0}, {at: 0.95, value: 1, ease: "out(2)"}]}
      radius={3}
      w={6}
      x={[{at: 0.5, value: 330}, {at: 1.6, value: 640, ease: "inOutSine"}]}
      y={850}
    />
    <Rect
      id="mk"
      fill="{md.sys.color.tertiary}"
      h={52}
      radius={9999}
      scale={[{at: 1.7, value: 0}, {at: 2.3, value: 1, ease: "outBack(1.4)"}]}
      w={52}
      x={640}
      y={790}
    />
    <Layer
      id="mk-i"
      opacity={[{at: 4.55, value: 1}, {at: 4.95, value: 0, ease: "inOutSine"}]}
      scale={[{at: 1.783333, value: 0}, {at: 2.383333, value: 1, ease: "outBack(1.4)"}]}
      x={640}
      y={790}
    >
      <Path
        id="path"
        d="M14 2 L16.5 11.5 L26 14 L16.5 16.5 L14 26 L11.5 16.5 L2 14 L11.5 11.5 Z"
        fill="{md.sys.color.on-tertiary}"
        x={-14}
        y={-14}
      />
      <Draw id="draw" in={[ref("path")]} />
      <Output id="out" in={ref("draw")} />
    </Layer>
    <Rect
      id="mk-ok"
      fill="{md.sys.color.primary}"
      h={52}
      radius={9999}
      scale={[{at: 4.6, value: 0}, {at: 5.2, value: 1, ease: "outBack(1.4)"}]}
      w={52}
      x={640}
      y={790}
    />
    <Layer id="mk-k" x={640} y={790}>
      <Path
        id="path"
        d="M13 27 L23 37 L41 17"
        stroke="{md.sys.color.on-primary}"
        strokeWidth={5}
        trimEnd={[{at: 4.7, value: 0}, {at: 4.95, value: 1, ease: "outQuad"}]}
        x={-26}
        y={-26}
      />
      <Draw id="draw" in={[ref("path")]} />
      <Output id="out" in={ref("draw")} />
    </Layer>
    <Rect
      id="g-ok"
      fill="{md.sys.color.tertiary}"
      h={3}
      opacity={[{at: 5.35, value: 1}, {at: 5.75, value: 0, ease: "inOutSine"}]}
      radius={2}
      w={[{at: 2.35, value: 0}, {at: 2.712, value: 980, spring: "{md.sys.motion.spring.expressive.spatial.fast}"}]}
      x={750}
      y={410}
    />
    <Rect
      id="g-bad"
      fill="{md.sys.color.error}"
      h={3}
      opacity={[{at: 4.8, value: 1}, {at: 5.2, value: 0, ease: "inOutSine"}]}
      radius={2}
      w={[{at: 2.5, value: 0}, {at: 2.862, value: 980, spring: "{md.sys.motion.spring.expressive.spatial.fast}"}]}
      x={750}
      y={[{at: 4.45, value: 462}, {at: 4.887, value: 410, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
    />
    <Rect
      id="dim"
      fill="{md.sys.color.error}"
      h={40}
      opacity={[{at: 4.45, value: 1}, {at: 4.85, value: 0, ease: "inOutSine"}]}
      radius={12}
      scale={[{at: 2.65, value: 0}, {at: 3.25, value: 1, ease: "outBack(1.4)"}]}
      w={76}
      x={1150}
      y={436}
    />
    <Text
      id="dim-t"
      align="center"
      color="{md.sys.color.on-error}"
      font="flex"
      opacity={[{at: 2.7, value: 0}, {at: 3.2, value: 1, ease: "out(2)"}, {at: 4.45, value: 1}, {at: 4.85, value: 0, ease: "inOutSine"}]}
      size={26}
      text="52"
      weight={700}
      x={1150}
      y={436}
    />
    <Rect
      id="cm"
      fill="{md.sys.color.surface-container-low}"
      h={420}
      opacity={[{at: 1.85, value: 0}, {at: 2.083, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
      radius={32}
      scale={[{at: 1.85, value: 0.85}, {at: 2.287, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      w={560}
      x={1560}
      y={450}
    />
    <Rect
      id="av"
      fill="{md.sys.color.tertiary-container}"
      h={52}
      radius={9999}
      scale={[{at: 2.016667, value: 0}, {at: 2.616667, value: 1, ease: "outBack(1.4)"}]}
      w={52}
      x={1340}
      y={300}
    />
    <Layer
      id="av-i"
      scale={[{at: 2.016667, value: 0}, {at: 2.616667, value: 1, ease: "outBack(1.4)"}]}
      x={1340}
      y={300}
    >
      <Path
        id="path"
        d="M14 2 L16.5 11.5 L26 14 L16.5 16.5 L14 26 L11.5 16.5 L2 14 L11.5 11.5 Z"
        fill="{md.sys.color.on-tertiary-container}"
        x={-14}
        y={-14}
      />
      <Draw id="draw" in={[ref("path")]} />
      <Output id="out" in={ref("draw")} />
    </Layer>
    <Text
      id="cm-n"
      align="left"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 2.083333, value: 0}, {at: 2.583333, value: 1, ease: "out(2)"}]}
      size={28}
      text="AI 评审"
      w={200}
      weight={700}
      x={1480}
      y={300}
    />
    <Text
      id="cm-tm"
      align="left"
      color="{md.sys.color.on-surface-variant}"
      font="mono"
      opacity={[{at: 2.083333, value: 0}, {at: 2.583333, value: 1, ease: "out(2)"}]}
      size={26}
      text="1.20 s"
      w={110}
      weight={400}
      x={1755}
      y={300}
    />
    <Text
      id="cm-b1"
      align="left"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 2.166667, value: 0}, {at: 2.666667, value: 1, ease: "out(2)"}]}
      size={32}
      text="标志比标题低了 52 px，"
      w={488}
      weight={500}
      x={1560}
      y={380}
    />
    <Text
      id="cm-b2"
      align="left"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 2.233333, value: 0}, {at: 2.733333, value: 1, ease: "out(2)"}]}
      size={32}
      text="两边没在一条线上。"
      w={488}
      weight={500}
      x={1560}
      y={430}
    />
    <Rect
      id="cm-c"
      fill="{md.sys.color.secondary-container}"
      h={48}
      radius={14}
      scale={[{at: 2.3, value: 0}, {at: 2.9, value: 1, ease: "outBack(1.4)"}]}
      w={328}
      x={1480}
      y={494}
    />
    <Text
      id="cm-ct"
      align="center"
      color="{md.sys.color.on-secondary-container}"
      font="flex"
      scale={[{at: 2.3, value: 0}, {at: 2.9, value: 1, ease: "outBack(1.4)"}]}
      size={24}
      text="logo  ›  合成 intro"
      weight={600}
      x={1480}
      y={494}
    />
    <Rect
      id="no"
      fill="{md.sys.color.surface-container-high}"
      h={68}
      opacity={[{at: 3.85, value: 1}, {at: 4.25, value: 0, ease: "inOutSine"}]}
      radius={9999}
      scale={[{at: 2.366667, value: 0}, {at: 2.966667, value: 1, ease: "outBack(1.4)"}]}
      w={200}
      x={1416}
      y={590}
    />
    <Text
      id="no-t"
      align="center"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 2.366667, value: 0}, {at: 2.866667, value: 1, ease: "out(2)"}, {at: 3.85, value: 1}, {at: 4.25, value: 0, ease: "inOutSine"}]}
      size={28}
      text="不同意"
      weight={600}
      x={1416}
      y={590}
    />
    <Rect
      id="ok"
      fill="{md.sys.color.primary}"
      h={68}
      opacity={[{at: 3.85, value: 1}, {at: 4.25, value: 0, ease: "inOutSine"}]}
      radius={9999}
      scale={[{at: 0, value: 0}, {at: 2.433333, value: 0}, {at: 2.45, value: 0.1178}, {at: 2.466667, value: 0.227}, {at: 2.483333, value: 0.3278}, {at: 2.5, value: 0.4206}, {at: 2.516667, value: 0.5057}, {at: 2.533333, value: 0.5833}, {at: 2.55, value: 0.6539}, {at: 2.566667, value: 0.7177}, {at: 2.583333, value: 0.775}, {at: 2.6, value: 0.8261}, {at: 2.616667, value: 0.8714}, {at: 2.633333, value: 0.9111}, {at: 2.65, value: 0.9456}, {at: 2.666667, value: 0.9751}, {at: 2.683333, value: 1}, {at: 2.7, value: 1.0206}, {at: 2.716667, value: 1.0371}, {at: 2.733333, value: 1.05}, {at: 2.75, value: 1.0595}, {at: 2.766667, value: 1.0658}, {at: 2.783333, value: 1.0694}, {at: 2.8, value: 1.0706}, {at: 2.816667, value: 1.0695}, {at: 2.833333, value: 1.0667}, {at: 2.85, value: 1.0622}, {at: 2.883333, value: 1.05}, {at: 2.933333, value: 1.0278}, {at: 2.966667, value: 1.014}, {at: 2.983333, value: 1.0083}, {at: 3, value: 1.0039}, {at: 3.016667, value: 1.001}, {at: 3.033333, value: 1}, {at: 3.6, value: 1}, {at: 3.616667, value: 0.9933}, {at: 3.65, value: 0.9703}, {at: 3.666667, value: 0.9621}, {at: 3.683333, value: 0.9567}, {at: 3.7, value: 0.9597}, {at: 3.733333, value: 0.9799}, {at: 3.75, value: 0.9879}, {at: 3.766667, value: 0.9933}, {at: 3.783333, value: 0.9965}, {at: 3.8, value: 0.9984}, {at: 3.833333, value: 0.9998}, {at: 6.983333, value: 1}]}
      w={200}
      x={1704}
      y={590}
    />
    <Group id="ok-r@clip">
      <Rect id="box" fill="#fff" h={68} off={true} radius={34} w={200} x={1704} y={590} />
      <Rect
        id="ok-r"
        fill="{md.sys.color.on-primary}"
        h={480}
        matte={ref("box")}
        opacity={[{at: 3.6, value: 0}, {at: 3.75, value: 0.24, spring: "{md.sys.motion.spring.standard.effects.fast}"}, {at: 3.8, value: 0.24}, {at: 4.129, value: 0, spring: "{md.sys.motion.spring.standard.effects.slow}"}]}
        radius={240}
        scale={[{at: 3.6, value: 0.08}, {at: 4.087, value: 1, spring: "{md.sys.motion.spring.standard.spatial.slow}"}]}
        w={480}
        x={1714}
        y={594}
      />
    </Group>
    <Text
      id="ok-t"
      align="center"
      color="{md.sys.color.on-primary}"
      font="flex"
      opacity={[{at: 2.433333, value: 0}, {at: 2.933333, value: 1, ease: "out(2)"}, {at: 3.85, value: 1}, {at: 4.25, value: 0, ease: "inOutSine"}]}
      size={28}
      text="同意"
      weight={600}
      x={1704}
      y={590}
    />
    <ElPanelReviewFxL
      id="fx-l"
      opacity={[{at: 3.9, value: 0}, {at: 4.4, value: 1, ease: "out(2)"}, {at: 4.5, value: 1}, {at: 4.9, value: 0, ease: "inOutSine"}]}
      x={1340}
      y={590}
    />
    <Text
      id="fx-t"
      align="left"
      color="{md.sys.color.on-surface-variant}"
      font="flex"
      opacity={[{at: 3.916667, value: 0}, {at: 4.416667, value: 1, ease: "out(2)"}, {at: 4.5, value: 1}, {at: 4.9, value: 0, ease: "inOutSine"}]}
      size={28}
      text="正在改"
      w={300}
      weight={500}
      x={1530}
      y={590}
    />
    <Rect
      id="fx-c"
      fill="{md.sys.color.primary}"
      h={44}
      radius={9999}
      scale={[{at: 4.55, value: 0}, {at: 5.15, value: 1, ease: "outBack(1.4)"}]}
      w={44}
      x={1340}
      y={590}
    />
    <Layer id="fx-k" x={1340} y={590}>
      <Path
        id="path"
        d="M11 23 L19 31 L34 14"
        stroke="{md.sys.color.on-primary}"
        strokeWidth={4}
        trimEnd={[{at: 4.65, value: 0}, {at: 4.9, value: 1, ease: "outQuad"}]}
        x={-22}
        y={-22}
      />
      <Draw id="draw" in={[ref("path")]} />
      <Output id="out" in={ref("draw")} />
    </Layer>
    <Text
      id="fx-d"
      align="left"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 4.6, value: 0}, {at: 5.1, value: 1, ease: "out(2)"}]}
      size={28}
      text="改好了，标志上移 52 px"
      w={420}
      weight={600}
      x={1590}
      y={590}
    />
    <Layer
      id="ptr"
      opacity={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.216667, value: 0.0656}, {at: 0.25, value: 0.19}, {at: 0.283333, value: 0.3056}, {at: 0.316667, value: 0.4122}, {at: 0.35, value: 0.51}, {at: 0.383333, value: 0.5989}, {at: 0.416667, value: 0.6789}, {at: 0.45, value: 0.75}, {at: 0.483333, value: 0.8122}, {at: 0.5, value: 0.84}, {at: 0.533333, value: 0.8889}, {at: 0.566667, value: 0.9289}, {at: 0.583333, value: 0.9456}, {at: 0.616667, value: 0.9722}, {at: 0.65, value: 0.99}, {at: 0.683333, value: 0.9989}, {at: 6.983333, value: 1}]}
      scale={[{at: 0, value: 1}, {at: 3.6, value: 1}, {at: 3.616667, value: 0.9758}, {at: 3.633333, value: 0.9327}, {at: 3.65, value: 0.8932}, {at: 3.666667, value: 0.8637}, {at: 3.683333, value: 0.8651}, {at: 3.7, value: 0.8951}, {at: 3.716667, value: 0.9292}, {at: 3.733333, value: 0.9568}, {at: 3.75, value: 0.9758}, {at: 3.766667, value: 0.9876}, {at: 3.783333, value: 0.9942}, {at: 3.8, value: 0.9977}, {at: 3.816667, value: 0.9994}, {at: 3.866667, value: 1.0003}, {at: 6.983333, value: 1}]}
      x={[{at: 0, value: 1026.6}, {at: 2.95, value: 1026.6}, {at: 2.966667, value: 1026.7}, {at: 2.983333, value: 1027.17}, {at: 3, value: 1028.27}, {at: 3.016667, value: 1030.29}, {at: 3.033333, value: 1033.51}, {at: 3.05, value: 1038.21}, {at: 3.066667, value: 1044.66}, {at: 3.083333, value: 1053.14}, {at: 3.1, value: 1063.93}, {at: 3.116667, value: 1077.31}, {at: 3.133333, value: 1093.56}, {at: 3.15, value: 1112.96}, {at: 3.166667, value: 1135.77}, {at: 3.183333, value: 1162.29}, {at: 3.2, value: 1192.79}, {at: 3.216667, value: 1227.55}, {at: 3.233333, value: 1266.85}, {at: 3.25, value: 1310.96}, {at: 3.266667, value: 1360.17}, {at: 3.283333, value: 1412.43}, {at: 3.3, value: 1460.07}, {at: 3.316667, value: 1502.7}, {at: 3.333333, value: 1540.6}, {at: 3.35, value: 1574.04}, {at: 3.366667, value: 1603.31}, {at: 3.383333, value: 1628.69}, {at: 3.4, value: 1650.44}, {at: 3.416667, value: 1668.86}, {at: 3.433333, value: 1684.21}, {at: 3.45, value: 1696.78}, {at: 3.466667, value: 1706.85}, {at: 3.483333, value: 1714.69}, {at: 3.5, value: 1720.58}, {at: 3.516667, value: 1724.8}, {at: 3.533333, value: 1727.63}, {at: 3.55, value: 1729.35}, {at: 3.566667, value: 1730.23}, {at: 3.583333, value: 1730.55}, {at: 3.6, value: 1730.6}, {at: 6.983333, value: 1730.6}]}
      y={[{at: 0, value: 1109.5}, {at: 2.95, value: 1109.5}, {at: 2.966667, value: 1109.43}, {at: 2.983333, value: 1109.11}, {at: 3, value: 1108.36}, {at: 3.016667, value: 1106.98}, {at: 3.033333, value: 1104.79}, {at: 3.05, value: 1101.59}, {at: 3.066667, value: 1097.19}, {at: 3.083333, value: 1091.4}, {at: 3.1, value: 1084.05}, {at: 3.116667, value: 1074.92}, {at: 3.133333, value: 1063.84}, {at: 3.15, value: 1050.62}, {at: 3.166667, value: 1035.06}, {at: 3.183333, value: 1016.98}, {at: 3.2, value: 996.19}, {at: 3.216667, value: 972.49}, {at: 3.233333, value: 945.69}, {at: 3.25, value: 915.62}, {at: 3.266667, value: 882.07}, {at: 3.283333, value: 846.44}, {at: 3.3, value: 813.95}, {at: 3.316667, value: 784.89}, {at: 3.333333, value: 759.05}, {at: 3.35, value: 736.24}, {at: 3.366667, value: 716.29}, {at: 3.383333, value: 698.99}, {at: 3.4, value: 684.15}, {at: 3.416667, value: 671.6}, {at: 3.433333, value: 661.13}, {at: 3.45, value: 652.56}, {at: 3.466667, value: 645.69}, {at: 3.483333, value: 640.35}, {at: 3.5, value: 636.33}, {at: 3.516667, value: 633.45}, {at: 3.533333, value: 631.52}, {at: 3.55, value: 630.35}, {at: 3.566667, value: 629.75}, {at: 3.583333, value: 629.53}, {at: 3.6, value: 629.5}, {at: 6.983333, value: 629.5}]}
    >
      <Path
        id="path"
        d="M10 6 L10 74 L27 59 L39 86 L52 80 L41 54 L63 54 Z"
        fill="{md.sys.color.on-surface}"
        stroke="{md.sys.color.surface}"
        strokeWidth={5}
        x={-38}
        y={-47}
      />
      <Draw id="draw" in={[ref("path")]} />
      <Output id="out" in={ref("draw")} />
    </Layer>
    <Rect
      id="ptr-tag"
      fill="{md.sys.color.primary}"
      h={46}
      opacity={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.216667, value: 0.0656}, {at: 0.25, value: 0.19}, {at: 0.283333, value: 0.3056}, {at: 0.316667, value: 0.4122}, {at: 0.35, value: 0.51}, {at: 0.383333, value: 0.5989}, {at: 0.416667, value: 0.6789}, {at: 0.45, value: 0.75}, {at: 0.483333, value: 0.8122}, {at: 0.5, value: 0.84}, {at: 0.533333, value: 0.8889}, {at: 0.566667, value: 0.9289}, {at: 0.583333, value: 0.9456}, {at: 0.616667, value: 0.9722}, {at: 0.65, value: 0.99}, {at: 0.683333, value: 0.9989}, {at: 6.983333, value: 1}]}
      radius={14}
      w={60}
      x={[{at: 0, value: 1082.6}, {at: 2.95, value: 1082.6}, {at: 2.966667, value: 1082.7}, {at: 2.983333, value: 1083.17}, {at: 3, value: 1084.27}, {at: 3.016667, value: 1086.29}, {at: 3.033333, value: 1089.51}, {at: 3.05, value: 1094.21}, {at: 3.066667, value: 1100.66}, {at: 3.083333, value: 1109.14}, {at: 3.1, value: 1119.93}, {at: 3.116667, value: 1133.31}, {at: 3.133333, value: 1149.56}, {at: 3.15, value: 1168.96}, {at: 3.166667, value: 1191.77}, {at: 3.183333, value: 1218.29}, {at: 3.2, value: 1248.79}, {at: 3.216667, value: 1283.55}, {at: 3.233333, value: 1322.85}, {at: 3.25, value: 1366.96}, {at: 3.266667, value: 1416.17}, {at: 3.283333, value: 1468.43}, {at: 3.3, value: 1516.07}, {at: 3.316667, value: 1558.7}, {at: 3.333333, value: 1596.6}, {at: 3.35, value: 1630.04}, {at: 3.366667, value: 1659.31}, {at: 3.383333, value: 1684.69}, {at: 3.4, value: 1706.44}, {at: 3.416667, value: 1724.86}, {at: 3.433333, value: 1740.21}, {at: 3.45, value: 1752.78}, {at: 3.466667, value: 1762.85}, {at: 3.483333, value: 1770.69}, {at: 3.5, value: 1776.58}, {at: 3.516667, value: 1780.8}, {at: 3.533333, value: 1783.63}, {at: 3.55, value: 1785.35}, {at: 3.566667, value: 1786.23}, {at: 3.583333, value: 1786.55}, {at: 3.6, value: 1786.6}, {at: 6.983333, value: 1786.6}]}
      y={[{at: 0, value: 1167.5}, {at: 2.95, value: 1167.5}, {at: 2.966667, value: 1167.43}, {at: 2.983333, value: 1167.11}, {at: 3, value: 1166.36}, {at: 3.016667, value: 1164.98}, {at: 3.033333, value: 1162.79}, {at: 3.05, value: 1159.59}, {at: 3.066667, value: 1155.19}, {at: 3.083333, value: 1149.4}, {at: 3.1, value: 1142.05}, {at: 3.116667, value: 1132.92}, {at: 3.133333, value: 1121.84}, {at: 3.15, value: 1108.62}, {at: 3.166667, value: 1093.06}, {at: 3.183333, value: 1074.98}, {at: 3.2, value: 1054.19}, {at: 3.216667, value: 1030.49}, {at: 3.233333, value: 1003.69}, {at: 3.25, value: 973.62}, {at: 3.266667, value: 940.07}, {at: 3.283333, value: 904.44}, {at: 3.3, value: 871.95}, {at: 3.316667, value: 842.89}, {at: 3.333333, value: 817.05}, {at: 3.35, value: 794.24}, {at: 3.366667, value: 774.29}, {at: 3.383333, value: 756.99}, {at: 3.4, value: 742.15}, {at: 3.416667, value: 729.6}, {at: 3.433333, value: 719.13}, {at: 3.45, value: 710.56}, {at: 3.466667, value: 703.69}, {at: 3.483333, value: 698.35}, {at: 3.5, value: 694.33}, {at: 3.516667, value: 691.45}, {at: 3.533333, value: 689.52}, {at: 3.55, value: 688.35}, {at: 3.566667, value: 687.75}, {at: 3.583333, value: 687.53}, {at: 3.6, value: 687.5}, {at: 6.983333, value: 687.5}]}
    />
    <Text
      id="ptr-tagt"
      align="center"
      color="{md.sys.color.on-primary}"
      font="flex"
      opacity={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.216667, value: 0.0656}, {at: 0.25, value: 0.19}, {at: 0.283333, value: 0.3056}, {at: 0.316667, value: 0.4122}, {at: 0.35, value: 0.51}, {at: 0.383333, value: 0.5989}, {at: 0.416667, value: 0.6789}, {at: 0.45, value: 0.75}, {at: 0.483333, value: 0.8122}, {at: 0.5, value: 0.84}, {at: 0.533333, value: 0.8889}, {at: 0.566667, value: 0.9289}, {at: 0.583333, value: 0.9456}, {at: 0.616667, value: 0.9722}, {at: 0.65, value: 0.99}, {at: 0.683333, value: 0.9989}, {at: 6.983333, value: 1}]}
      size={28}
      text="你"
      weight={600}
      x={[{at: 0, value: 1082.6}, {at: 2.95, value: 1082.6}, {at: 2.966667, value: 1082.7}, {at: 2.983333, value: 1083.17}, {at: 3, value: 1084.27}, {at: 3.016667, value: 1086.29}, {at: 3.033333, value: 1089.51}, {at: 3.05, value: 1094.21}, {at: 3.066667, value: 1100.66}, {at: 3.083333, value: 1109.14}, {at: 3.1, value: 1119.93}, {at: 3.116667, value: 1133.31}, {at: 3.133333, value: 1149.56}, {at: 3.15, value: 1168.96}, {at: 3.166667, value: 1191.77}, {at: 3.183333, value: 1218.29}, {at: 3.2, value: 1248.79}, {at: 3.216667, value: 1283.55}, {at: 3.233333, value: 1322.85}, {at: 3.25, value: 1366.96}, {at: 3.266667, value: 1416.17}, {at: 3.283333, value: 1468.43}, {at: 3.3, value: 1516.07}, {at: 3.316667, value: 1558.7}, {at: 3.333333, value: 1596.6}, {at: 3.35, value: 1630.04}, {at: 3.366667, value: 1659.31}, {at: 3.383333, value: 1684.69}, {at: 3.4, value: 1706.44}, {at: 3.416667, value: 1724.86}, {at: 3.433333, value: 1740.21}, {at: 3.45, value: 1752.78}, {at: 3.466667, value: 1762.85}, {at: 3.483333, value: 1770.69}, {at: 3.5, value: 1776.58}, {at: 3.516667, value: 1780.8}, {at: 3.533333, value: 1783.63}, {at: 3.55, value: 1785.35}, {at: 3.566667, value: 1786.23}, {at: 3.583333, value: 1786.55}, {at: 3.6, value: 1786.6}, {at: 6.983333, value: 1786.6}]}
      y={[{at: 0, value: 1167.5}, {at: 2.95, value: 1167.5}, {at: 2.966667, value: 1167.43}, {at: 2.983333, value: 1167.11}, {at: 3, value: 1166.36}, {at: 3.016667, value: 1164.98}, {at: 3.033333, value: 1162.79}, {at: 3.05, value: 1159.59}, {at: 3.066667, value: 1155.19}, {at: 3.083333, value: 1149.4}, {at: 3.1, value: 1142.05}, {at: 3.116667, value: 1132.92}, {at: 3.133333, value: 1121.84}, {at: 3.15, value: 1108.62}, {at: 3.166667, value: 1093.06}, {at: 3.183333, value: 1074.98}, {at: 3.2, value: 1054.19}, {at: 3.216667, value: 1030.49}, {at: 3.233333, value: 1003.69}, {at: 3.25, value: 973.62}, {at: 3.266667, value: 940.07}, {at: 3.283333, value: 904.44}, {at: 3.3, value: 871.95}, {at: 3.316667, value: 842.89}, {at: 3.333333, value: 817.05}, {at: 3.35, value: 794.24}, {at: 3.366667, value: 774.29}, {at: 3.383333, value: 756.99}, {at: 3.4, value: 742.15}, {at: 3.416667, value: 729.6}, {at: 3.433333, value: 719.13}, {at: 3.45, value: 710.56}, {at: 3.466667, value: 703.69}, {at: 3.483333, value: 698.35}, {at: 3.5, value: 694.33}, {at: 3.516667, value: 691.45}, {at: 3.533333, value: 689.52}, {at: 3.55, value: 688.35}, {at: 3.566667, value: 687.75}, {at: 3.583333, value: 687.53}, {at: 3.6, value: 687.5}, {at: 6.983333, value: 687.5}]}
    />
  </Composition>
);
