import ElPanelTasteF3 from "./el-panel-taste/f3.tsx";
import ElPanelTasteF2 from "./el-panel-taste/f2.tsx";
import ElPanelTasteF1 from "./el-panel-taste/f1.tsx";
import ElPanelTasteF0 from "./el-panel-taste/f0.tsx";
import ElPanelTasteFbUp from "./el-panel-taste/fb-up.tsx";
import ElPanelTasteFbDown from "./el-panel-taste/fb-down.tsx";
import ElPanelTasteRl0ClipShown from "./el-panel-taste/rl0-clip-shown.tsx";
import ElPanelTasteRl1ClipShown from "./el-panel-taste/rl1-clip-shown.tsx";
import ElPanelTasteRl2ClipShown from "./el-panel-taste/rl2-clip-shown.tsx";
import ElPanelTasteRl3ClipShown from "./el-panel-taste/rl3-clip-shown.tsx";

export const meta = {"title":"Panel: notes become a rule"};

export default (
  <Composition
    id="el-panel-taste"
    background="transparent"
    duration={12.5}
    fps={60}
    height={1080}
    seed="classic-blue"
    variant="tonal-spot"
    width={1920}
  >
    <ElPanelTasteF3
      id="f3"
      blur={[{at: 7.7, value: 9}, {at: 8.2, value: 6, ease: "inOutSine"}, {at: 8.9, value: 6}, {at: 9.4, value: 3, ease: "inOutSine"}, {at: 10.1, value: 3}, {at: 10.6, value: 0, ease: "inOutSine"}]}
      motionBlur={360}
      opacity={[{at: 6.666667, value: 0}, {at: 6.899667, value: 0.45, spring: "{md.sys.motion.spring.standard.effects.default}"}, {at: 7.7, value: 0.45}, {at: 8.2, value: 0.65, ease: "inOutSine"}, {at: 8.9, value: 0.65}, {at: 9.4, value: 0.85, ease: "inOutSine"}, {at: 10.1, value: 0.85}, {at: 10.6, value: 1, ease: "inOutSine"}]}
      scale={[{at: 6.666667, value: 0.468}, {at: 7.103667, value: 0.52, spring: "{md.sys.motion.spring.expressive.spatial.default}"}, {at: 7.7, value: 0.52}, {at: 8.2, value: 0.64, ease: "inOutCubic"}, {at: 8.9, value: 0.64}, {at: 9.4, value: 0.8, ease: "inOutCubic"}, {at: 10.1, value: 0.8}, {at: 10.6, value: 1, ease: "inOutCubic"}]}
      x={[{at: 6.666667, value: 830}, {at: 7.103667, value: 790, spring: "{md.sys.motion.spring.expressive.spatial.default}"}, {at: 7.7, value: 790}, {at: 8.2, value: 735, ease: "inOutCubic"}, {at: 8.9, value: 735}, {at: 9.4, value: 660, ease: "inOutCubic"}, {at: 10.1, value: 660}, {at: 10.6, value: 560, ease: "inOutCubic"}]}
      y={[{at: 6.666667, value: 155}, {at: 7.103667, value: 195, spring: "{md.sys.motion.spring.expressive.spatial.default}"}, {at: 7.7, value: 195}, {at: 8.2, value: 290, ease: "inOutCubic"}, {at: 8.9, value: 290}, {at: 9.4, value: 410, ease: "inOutCubic"}, {at: 10.1, value: 410}, {at: 10.6, value: 560, ease: "inOutCubic"}]}
    />
    <ElPanelTasteF2
      id="f2"
      blur={[{at: 7.7, value: 6}, {at: 8.2, value: 3, ease: "inOutSine"}, {at: 8.9, value: 3}, {at: 9.4, value: 0, ease: "inOutSine"}]}
      motionBlur={360}
      opacity={[{at: 6.533333, value: 0}, {at: 6.766333, value: 0.65, spring: "{md.sys.motion.spring.standard.effects.default}"}, {at: 7.7, value: 0.65}, {at: 8.2, value: 0.85, ease: "inOutSine"}, {at: 8.9, value: 0.85}, {at: 9.4, value: 1, ease: "inOutSine"}, {at: 10.1, value: 1}, {at: 10.6, value: 0, ease: "inOutSine"}]}
      scale={[{at: 6.533333, value: 0.576}, {at: 6.970333, value: 0.64, spring: "{md.sys.motion.spring.expressive.spatial.default}"}, {at: 7.7, value: 0.64}, {at: 8.2, value: 0.8, ease: "inOutCubic"}, {at: 8.9, value: 0.8}, {at: 9.4, value: 1, ease: "inOutCubic"}, {at: 10.1, value: 1}, {at: 10.6, value: 0.86, ease: "inOutCubic"}]}
      x={[{at: 6.533333, value: 775}, {at: 6.970333, value: 735, spring: "{md.sys.motion.spring.expressive.spatial.default}"}, {at: 7.7, value: 735}, {at: 8.2, value: 660, ease: "inOutCubic"}, {at: 8.9, value: 660}, {at: 9.4, value: 560, ease: "inOutCubic"}, {at: 10.1, value: 560}, {at: 10.6, value: 300, ease: "inOutCubic"}]}
      y={[{at: 6.533333, value: 250}, {at: 6.970333, value: 290, spring: "{md.sys.motion.spring.expressive.spatial.default}"}, {at: 7.7, value: 290}, {at: 8.2, value: 410, ease: "inOutCubic"}, {at: 8.9, value: 410}, {at: 9.4, value: 560, ease: "inOutCubic"}, {at: 10.1, value: 560}, {at: 10.6, value: 600, ease: "inOutCubic"}]}
    />
    <ElPanelTasteF1
      id="f1"
      blur={[{at: 7.7, value: 3}, {at: 8.2, value: 0, ease: "inOutSine"}]}
      motionBlur={360}
      opacity={[{at: 6.416667, value: 0}, {at: 6.649667, value: 0.85, spring: "{md.sys.motion.spring.standard.effects.default}"}, {at: 7.7, value: 0.85}, {at: 8.2, value: 1, ease: "inOutSine"}, {at: 8.9, value: 1}, {at: 9.4, value: 0, ease: "inOutSine"}]}
      scale={[{at: 6.416667, value: 0.72}, {at: 6.853667, value: 0.8, spring: "{md.sys.motion.spring.expressive.spatial.default}"}, {at: 7.7, value: 0.8}, {at: 8.2, value: 1, ease: "inOutCubic"}, {at: 8.9, value: 1}, {at: 9.4, value: 0.86, ease: "inOutCubic"}]}
      x={[{at: 6.416667, value: 700}, {at: 6.853667, value: 660, spring: "{md.sys.motion.spring.expressive.spatial.default}"}, {at: 7.7, value: 660}, {at: 8.2, value: 560, ease: "inOutCubic"}, {at: 8.9, value: 560}, {at: 9.4, value: 300, ease: "inOutCubic"}]}
      y={[{at: 6.416667, value: 370}, {at: 6.853667, value: 410, spring: "{md.sys.motion.spring.expressive.spatial.default}"}, {at: 7.7, value: 410}, {at: 8.2, value: 560, ease: "inOutCubic"}, {at: 8.9, value: 560}, {at: 9.4, value: 600, ease: "inOutCubic"}]}
    />
    <ElPanelTasteF0
      id="f0"
      motionBlur={360}
      opacity={[{at: 0.1, value: 0}, {at: 0.6, value: 1, ease: "out(2)"}, {at: 7.7, value: 1}, {at: 8.2, value: 0, ease: "inOutSine"}]}
      scale={[{at: 7.7, value: 1}, {at: 8.2, value: 0.86, ease: "inOutCubic"}]}
      x={[{at: 7.7, value: 560}, {at: 8.2, value: 300, ease: "inOutCubic"}]}
      y={[{at: 7.7, value: 560}, {at: 8.2, value: 600, ease: "inOutCubic"}]}
    />
    <Rect
      id="slot"
      fill="{md.sys.color.primary}"
      h={140}
      opacity={[{at: 6.3, value: 0}, {at: 6.8, value: 1, ease: "out(2)"}]}
      radius={9999}
      scale={[{at: 6.3, value: 0.6}, {at: 6.9, value: 1, ease: "outBack(1.4)"}]}
      w={12}
      x={136}
      y={540}
    />
    <Rect
      id="fb-card"
      fill="{md.sys.color.surface-container-low}"
      h={780}
      opacity={[{at: 0.5, value: 0}, {at: 0.733, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}, {at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      radius={32}
      scale={[{at: 0.5, value: 0.85}, {at: 0.937, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      w={760}
      x={1400}
      y={[{at: 5, value: 540}, {at: 5.4, value: 564, ease: "inOutCubic"}]}
    />
    <Rect
      id="fb-c0"
      fill="{md.sys.color.secondary-container}"
      h={48}
      opacity={[{at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      radius={14}
      scale={[{at: 0.616667, value: 0}, {at: 1.216667, value: 1, ease: "outBack(1.4)"}]}
      w={223}
      x={1167.5}
      y={[{at: 5, value: 206}, {at: 5.4, value: 230, ease: "inOutCubic"}]}
    />
    <Text
      id="fb-c0t"
      align="center"
      color="{md.sys.color.on-secondary-container}"
      font="flex"
      opacity={[{at: 0.616667, value: 0}, {at: 1.116667, value: 1, ease: "out(2)"}, {at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      size={26}
      text="layer headline"
      weight={600}
      x={1167.5}
      y={[{at: 5, value: 206}, {at: 5.4, value: 230, ease: "inOutCubic"}]}
    />
    <Text
      id="fb-c1"
      align="left"
      color="{md.sys.color.on-surface-variant}"
      font="flex"
      opacity={[{at: 0.683333, value: 0}, {at: 1.183333, value: 1, ease: "out(2)"}, {at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      size={26}
      text="›  scene team  ›  teaser"
      w={405}
      weight={500}
      x={1497.5}
      y={[{at: 5, value: 206}, {at: 5.4, value: 230, ease: "inOutCubic"}]}
    />
    <Layer
      id="fb-x"
      opacity={[{at: 0.683333, value: 0}, {at: 1.183333, value: 1, ease: "out(2)"}, {at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      x={1732}
      y={[{at: 5, value: 206}, {at: 5.4, value: 230, ease: "inOutCubic"}]}
    >
      <Path
        id="path"
        d="M6 6 L22 22 M22 6 L6 22"
        stroke="{md.sys.color.on-surface-variant}"
        strokeWidth={4}
        x={-14}
        y={-14}
      />
      <Draw id="fb-x-draw" in={[ref("path")]} />
      <Output id="fb-x-out" in={ref("fb-x-draw")} />
    </Layer>
    <Text
      id="fb-t"
      align="left"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 0.733333, value: 0}, {at: 1.233333, value: 1, ease: "out(2)"}, {at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      size={32}
      text="▣  4.10 s · f123"
      w={320}
      weight={600}
      x={1216}
      y={[{at: 5, value: 268}, {at: 5.4, value: 292, ease: "inOutCubic"}]}
    />
    <Rect
      id="fb-tr"
      fill="{md.sys.color.surface-container-highest}"
      h={24}
      opacity={[{at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      radius={12}
      w={[{at: 0.8, value: 0}, {at: 1.162, value: 688, spring: "{md.sys.motion.spring.expressive.spatial.fast}"}]}
      x={1400}
      y={[{at: 5, value: 326}, {at: 5.4, value: 350, ease: "inOutCubic"}]}
    />
    <Group id="fb-tr2@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 0.01}, {at: 1.65, value: 0.01}, {at: 1.666667, value: 100000}, {at: 12.483333, value: 100000}]}
        off={true}
        w={[{at: 0, value: 0.01}, {at: 1.65, value: 0.01}, {at: 1.666667, value: 100000}, {at: 12.483333, value: 100000}]}
        x={[{at: 0, value: -99999}, {at: 1.65, value: -99999}, {at: 1.666667, value: 0}, {at: 12.483333, value: 0}]}
        y={[{at: 0, value: -99999}, {at: 1.65, value: -99999}, {at: 1.666667, value: 0}, {at: 12.483333, value: 0}]}
      />
      <Rect
        id="fb-tr2"
        fill="{md.sys.color.primary}"
        h={24}
        matte={ref("box")}
        opacity={[{at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
        radius={12}
        scale={[{at: 0.866667, value: 0}, {at: 1.466667, value: 1, ease: "outBack(1.4)"}]}
        w={90}
        x={1339.2}
        y={[{at: 5, value: 326}, {at: 5.4, value: 350, ease: "inOutCubic"}]}
      />
    </Group>
    <Rect
      id="fb-hd"
      fill="{md.sys.color.primary}"
      h={52}
      opacity={[{at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      radius={4}
      scale={[{at: 0.866667, value: 0}, {at: 1.466667, value: 1, ease: "outBack(1.4)"}]}
      w={8}
      x={1285.2}
      y={[{at: 5, value: 326}, {at: 5.4, value: 350, ease: "inOutCubic"}]}
    />
    <Rect
      id="fb-b0"
      fill="{md.sys.color.surface-container-high}"
      h={64}
      opacity={[{at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      radius={9999}
      scale={[{at: 0.916667, value: 0}, {at: 1.516667, value: 1, ease: "outBack(1.4)"}]}
      w={155}
      x={1133.5}
      y={[{at: 5, value: 400}, {at: 5.4, value: 424, ease: "inOutCubic"}]}
    />
    <Layer
      id="fb-b0i"
      opacity={[{at: 0.916667, value: 0}, {at: 1.416667, value: 1, ease: "out(2)"}, {at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      x={1098}
      y={[{at: 5, value: 400}, {at: 5.4, value: 424, ease: "inOutCubic"}]}
    >
      <Path
        id="path"
        d="M4 10 V4 H10 M18 4 H24 V10 M24 18 V24 H18 M10 24 H4 V18"
        stroke="{md.sys.color.on-surface}"
        strokeWidth={3}
        x={-14}
        y={-14}
      />
      <Draw id="fb-b0i-draw" in={[ref("path")]} />
      <Output id="fb-b0i-out" in={ref("fb-b0i-draw")} />
    </Layer>
    <Text
      id="fb-b0t"
      align="center"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 0.916667, value: 0}, {at: 1.416667, value: 1, ease: "out(2)"}, {at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      size={26}
      text="Solo"
      weight={500}
      x={1152.52}
      y={[{at: 5, value: 400}, {at: 5.4, value: 424, ease: "inOutCubic"}]}
    />
    <Rect
      id="fb-b1"
      fill="{md.sys.color.surface-container-high}"
      h={64}
      opacity={[{at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      radius={9999}
      scale={[{at: 0.983333, value: 0}, {at: 1.583333, value: 1, ease: "outBack(1.4)"}]}
      w={256}
      x={1616}
      y={[{at: 5, value: 400}, {at: 5.4, value: 424, ease: "inOutCubic"}]}
    />
    <Layer
      id="fb-b1i"
      opacity={[{at: 0.983333, value: 0}, {at: 1.483333, value: 1, ease: "out(2)"}, {at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      x={1530}
      y={[{at: 5, value: 400}, {at: 5.4, value: 424, ease: "inOutCubic"}]}
    >
      <Path
        id="path"
        d="M4 8 H12 V16 L8 22 M16 8 H24 V16 L20 22"
        stroke="{md.sys.color.on-surface}"
        strokeWidth={3}
        x={-14}
        y={-14}
      />
      <Draw id="fb-b1i-draw" in={[ref("path")]} />
      <Output id="fb-b1i-out" in={ref("fb-b1i-draw")} />
    </Layer>
    <Text
      id="fb-b1t"
      align="center"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 0.983333, value: 0}, {at: 1.483333, value: 1, ease: "out(2)"}, {at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      size={26}
      text="Quote in chat"
      weight={500}
      x={1635.22}
      y={[{at: 5, value: 400}, {at: 5.4, value: 424, ease: "inOutCubic"}]}
    />
    <ElPanelTasteFbUp
      id="fb-up"
      opacity={[{at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      scale={[{at: 1.033333, value: 0}, {at: 1.633333, value: 1.7, ease: "outBack(1.4)"}]}
      x={1096}
      y={[{at: 5, value: 490}, {at: 5.4, value: 514, ease: "inOutCubic"}]}
    />
    <ElPanelTasteFbDown
      id="fb-down"
      opacity={[{at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      scale={[{at: 1.1, value: 0}, {at: 1.7, value: 1.7, ease: "outBack(1.4)"}]}
      x={1188}
      y={[{at: 5, value: 490}, {at: 5.4, value: 514, ease: "inOutCubic"}]}
    />
    <Rect
      id="fb-fo"
      fill="{md.sys.color.primary}"
      h={78}
      opacity={[{at: 1.7, value: 0}, {at: 1.85, value: 1, spring: "{md.sys.motion.spring.standard.effects.fast}"}, {at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      radius={22}
      w={694}
      x={1400}
      y={[{at: 5, value: 582}, {at: 5.4, value: 606, ease: "inOutCubic"}]}
    />
    <Rect
      id="fb-f"
      fill="{md.sys.color.surface-container-high}"
      h={72}
      opacity={[{at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      radius={20}
      scale={[{at: 1.166667, value: 0}, {at: 1.766667, value: 1, ease: "outBack(1.4)"}]}
      w={688}
      x={1400}
      y={[{at: 5, value: 582}, {at: 5.4, value: 606, ease: "inOutCubic"}]}
    />
    <Text
      id="fb-fph"
      align="left"
      color="{md.sys.color.on-surface-variant}"
      font="flex"
      opacity={[{at: 1.166667, value: 0}, {at: 1.666667, value: 1, ease: "out(2)"}, {at: 1.85, value: 1}, {at: 1.95, value: 0, ease: "outQuad"}, {at: 5, value: 0}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      size={26}
      text="What works, what doesn't"
      w={300}
      weight={400}
      x={1230}
      y={[{at: 5, value: 582}, {at: 5.4, value: 606, ease: "inOutCubic"}]}
    />
    <Text
      id="fb-fn"
      align="left"
      caret={[{at: 0, value: 1}, {at: 0.483333, value: 1}, {at: 0.5, value: 0}, {at: 0.983333, value: 0}, {at: 1, value: 1}, {at: 1.483333, value: 1}, {at: 1.5, value: 0}, {at: 1.9, value: 0}, {at: 1.916667, value: 1}, {at: 4.483333, value: 1}, {at: 4.5, value: 0}, {at: 4.983333, value: 0}, {at: 5, value: 1}, {at: 5.483333, value: 1}, {at: 5.5, value: 0}, {at: 5.983333, value: 0}, {at: 6, value: 1}, {at: 6.483333, value: 1}, {at: 6.5, value: 0}, {at: 6.983333, value: 0}, {at: 7, value: 1}, {at: 7.483333, value: 1}, {at: 7.5, value: 0}, {at: 7.983333, value: 0}, {at: 8, value: 1}, {at: 8.483333, value: 1}, {at: 8.5, value: 0}, {at: 8.983333, value: 0}, {at: 9, value: 1}, {at: 9.483333, value: 1}, {at: 9.5, value: 0}, {at: 9.983333, value: 0}, {at: 10, value: 1}, {at: 10.483333, value: 1}, {at: 10.5, value: 0}, {at: 10.983333, value: 0}, {at: 11, value: 1}, {at: 11.483333, value: 1}, {at: 11.5, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: 1}, {at: 12.483333, value: 1}]}
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 1.8, value: 0}, {at: 1.83, value: 1}, {at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      size={28}
      text="The title broke onto two lines"
      typed={[{at: 0, value: 0}, {at: 1.9, value: 0}, {at: 1.95, value: 1}, {at: 1.983333, value: 1}, {at: 2, value: 1.1961}, {at: 2.033333, value: 1.8627}, {at: 2.05, value: 2.0588}, {at: 2.083333, value: 2.7255}, {at: 2.1, value: 3}, {at: 2.116667, value: 3.2549}, {at: 2.15, value: 3.9216}, {at: 2.166667, value: 4}, {at: 2.2, value: 4}, {at: 2.216667, value: 4.1176}, {at: 2.25, value: 4.7843}, {at: 2.266667, value: 5}, {at: 2.283333, value: 5.3137}, {at: 2.316667, value: 5.9804}, {at: 2.333333, value: 6.1765}, {at: 2.366667, value: 6.8431}, {at: 2.383333, value: 7}, {at: 2.416667, value: 7}, {at: 2.433333, value: 7.0392}, {at: 2.466667, value: 7.7059}, {at: 2.483333, value: 8}, {at: 2.5, value: 8.2353}, {at: 2.533333, value: 8.902}, {at: 2.55, value: 9.098}, {at: 2.583333, value: 9.7647}, {at: 2.6, value: 10}, {at: 2.65, value: 10}, {at: 2.666667, value: 10.29}, {at: 2.7, value: 10.96}, {at: 2.716667, value: 11.16}, {at: 2.75, value: 11.82}, {at: 2.766667, value: 12.02}, {at: 2.8, value: 12.69}, {at: 2.816667, value: 13}, {at: 2.866667, value: 13}, {at: 2.883333, value: 13.22}, {at: 2.916667, value: 13.88}, {at: 2.933333, value: 14.08}, {at: 2.966667, value: 14.75}, {at: 2.983333, value: 15}, {at: 3, value: 15.27}, {at: 3.033333, value: 15.94}, {at: 3.05, value: 16}, {at: 3.083333, value: 16}, {at: 3.1, value: 16.14}, {at: 3.133333, value: 16.8}, {at: 3.15, value: 17}, {at: 3.2, value: 18}, {at: 3.216667, value: 18.2}, {at: 3.25, value: 18.86}, {at: 3.266667, value: 19}, {at: 3.3, value: 19}, {at: 3.316667, value: 19.06}, {at: 3.35, value: 19.73}, {at: 3.366667, value: 20}, {at: 3.383333, value: 20.25}, {at: 3.416667, value: 20.92}, {at: 3.433333, value: 21.12}, {at: 3.466667, value: 21.78}, {at: 3.483333, value: 22}, {at: 3.533333, value: 22}, {at: 3.55, value: 22.31}, {at: 3.583333, value: 22.98}, {at: 3.6, value: 23.18}, {at: 3.633333, value: 23.84}, {at: 3.65, value: 24.04}, {at: 3.683333, value: 24.71}, {at: 3.7, value: 25}, {at: 3.75, value: 25}, {at: 3.766667, value: 25.24}, {at: 3.8, value: 25.9}, {at: 3.816667, value: 26.1}, {at: 3.85, value: 26.76}, {at: 3.866667, value: 27}, {at: 3.883333, value: 27.29}, {at: 3.916667, value: 27.96}, {at: 3.933333, value: 28}, {at: 3.966667, value: 28}, {at: 3.983333, value: 28.16}, {at: 4.016667, value: 28.82}, {at: 4.033333, value: 29.02}, {at: 4.066667, value: 29.69}, {at: 4.083333, value: 30}, {at: 12.483333, value: 30}]}
      w={640}
      weight={500}
      x={1400}
      y={[{at: 5, value: 582}, {at: 5.4, value: 606, ease: "inOutCubic"}]}
    />
    <Rect
      id="fb-save"
      fill="{md.sys.color.primary}"
      h={72}
      opacity={[{at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      radius={9999}
      scale={[{at: 0, value: 0}, {at: 1.216667, value: 0}, {at: 1.233333, value: 0.1178}, {at: 1.25, value: 0.227}, {at: 1.266667, value: 0.3278}, {at: 1.283333, value: 0.4206}, {at: 1.3, value: 0.5057}, {at: 1.316667, value: 0.5833}, {at: 1.333333, value: 0.6539}, {at: 1.35, value: 0.7177}, {at: 1.366667, value: 0.775}, {at: 1.383333, value: 0.8261}, {at: 1.4, value: 0.8714}, {at: 1.416667, value: 0.9111}, {at: 1.433333, value: 0.9456}, {at: 1.45, value: 0.9751}, {at: 1.466667, value: 1}, {at: 1.483333, value: 1.0206}, {at: 1.5, value: 1.0371}, {at: 1.516667, value: 1.05}, {at: 1.533333, value: 1.0595}, {at: 1.55, value: 1.0658}, {at: 1.566667, value: 1.0694}, {at: 1.583333, value: 1.0706}, {at: 1.6, value: 1.0695}, {at: 1.616667, value: 1.0667}, {at: 1.633333, value: 1.0622}, {at: 1.666667, value: 1.05}, {at: 1.733333, value: 1.0206}, {at: 1.766667, value: 1.0083}, {at: 1.783333, value: 1.0039}, {at: 1.8, value: 1.001}, {at: 1.816667, value: 1}, {at: 4.4, value: 1}, {at: 4.416667, value: 0.9933}, {at: 4.45, value: 0.9703}, {at: 4.466667, value: 0.9621}, {at: 4.483333, value: 0.9567}, {at: 4.5, value: 0.9597}, {at: 4.533333, value: 0.9799}, {at: 4.55, value: 0.9879}, {at: 4.566667, value: 0.9933}, {at: 4.583333, value: 0.9965}, {at: 4.6, value: 0.9984}, {at: 4.65, value: 1}, {at: 5.016667, value: 1}, {at: 12.483333, value: 1}]}
      w={140}
      x={1674}
      y={[{at: 5, value: 490}, {at: 5.4, value: 514, ease: "inOutCubic"}]}
    />
    <Group id="fb-save-r@clip">
      <Rect id="box" fill="#fff" h={72} off={true} radius={36} w={140} x={1674} y={490} />
      <Rect
        id="fb-save-r"
        fill="{md.sys.color.on-primary}"
        h={320}
        matte={ref("box")}
        opacity={[{at: 4.4, value: 0}, {at: 4.55, value: 0.24, spring: "{md.sys.motion.spring.standard.effects.fast}"}, {at: 4.6, value: 0.24}, {at: 4.929, value: 0, spring: "{md.sys.motion.spring.standard.effects.slow}"}, {at: 5, value: 0}, {at: 5.4, value: 0, ease: "inOutSine"}]}
        radius={160}
        scale={[{at: 4.4, value: 0.08}, {at: 4.887, value: 1, spring: "{md.sys.motion.spring.standard.spatial.slow}"}]}
        w={320}
        x={1694}
        y={[{at: 5, value: 495}, {at: 5.4, value: 519, ease: "inOutCubic"}]}
      />
    </Group>
    <Layer
      id="fb-save-i"
      opacity={[{at: 1.216667, value: 0}, {at: 1.716667, value: 1, ease: "out(2)"}, {at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      x={1636}
      y={[{at: 5, value: 490}, {at: 5.4, value: 514, ease: "inOutCubic"}]}
    >
      <Path id="path" d="M4 15 L11 22 L24 7" stroke="{md.sys.color.on-primary}" strokeWidth={4} x={-14} y={-14} />
      <Draw id="fb-save-i-draw" in={[ref("path")]} />
      <Output id="fb-save-i-out" in={ref("fb-save-i-draw")} />
    </Layer>
    <Text
      id="fb-save-t"
      align="center"
      color="{md.sys.color.on-primary}"
      font="flex"
      opacity={[{at: 1.216667, value: 0}, {at: 1.716667, value: 1, ease: "out(2)"}, {at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      size={28}
      text="Save"
      weight={600}
      x={1688}
      y={[{at: 5, value: 490}, {at: 5.4, value: 514, ease: "inOutCubic"}]}
    />
    <Rect
      id="fb-dr0"
      fill="{md.sys.color.surface-container-high}"
      h={56}
      opacity={[{at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      radius={16}
      scale={[{at: 1.283333, value: 0}, {at: 1.883333, value: 1, ease: "outBack(1.4)"}]}
      w={56}
      x={1084}
      y={[{at: 5, value: 676}, {at: 5.4, value: 700, ease: "inOutCubic"}]}
    />
    <Layer
      id="fb-dr0i"
      opacity={[{at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      scale={[{at: 1.283333, value: 0}, {at: 1.883333, value: 1, ease: "outBack(1.4)"}]}
      x={1084}
      y={[{at: 5, value: 676}, {at: 5.4, value: 700, ease: "inOutCubic"}]}
    >
      <Path id="path" d="M12 2 V22 M2 12 H22" stroke="{md.sys.color.on-surface}" strokeWidth={3.5} x={-12} y={-12} />
      <Draw id="fb-dr0i-draw" in={[ref("path")]} />
      <Output id="fb-dr0i-out" in={ref("fb-dr0i-draw")} />
    </Layer>
    <Rect
      id="fb-dr1"
      fill="{md.sys.color.surface-container-highest}"
      h={56}
      opacity={[{at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      radius={16}
      scale={[{at: 1.333333, value: 0}, {at: 1.933333, value: 1, ease: "outBack(1.4)"}]}
      w={[{at: 0, value: 187}, {at: 3.033333, value: 187}, {at: 3.05, value: 191.7}, {at: 3.066667, value: 202.76}, {at: 3.083333, value: 216.7}, {at: 3.1, value: 231.21}, {at: 3.116667, value: 244.89}, {at: 3.133333, value: 256.94}, {at: 3.15, value: 267.05}, {at: 3.166667, value: 275.18}, {at: 3.183333, value: 281.47}, {at: 3.2, value: 286.15}, {at: 3.216667, value: 289.49}, {at: 3.233333, value: 291.76}, {at: 3.25, value: 293.22}, {at: 3.266667, value: 294.06}, {at: 3.283333, value: 294.48}, {at: 3.3, value: 294.61}, {at: 3.316667, value: 294.55}, {at: 3.4, value: 293.57}, {at: 3.433333, value: 293.28}, {at: 3.466667, value: 293.11}, {at: 3.533333, value: 292.98}, {at: 3.733333, value: 293}, {at: 3.75, value: 289.81}, {at: 3.766667, value: 282.3}, {at: 3.783333, value: 272.83}, {at: 3.8, value: 262.97}, {at: 3.816667, value: 253.68}, {at: 3.833333, value: 245.49}, {at: 3.85, value: 238.62}, {at: 3.866667, value: 233.1}, {at: 3.883333, value: 228.83}, {at: 3.9, value: 225.65}, {at: 3.916667, value: 223.38}, {at: 3.933333, value: 221.84}, {at: 3.95, value: 220.85}, {at: 3.966667, value: 220.28}, {at: 3.983333, value: 220}, {at: 4, value: 219.91}, {at: 4.033333, value: 220.06}, {at: 4.116667, value: 220.72}, {at: 4.2, value: 220.99}, {at: 5.066667, value: 221}, {at: 5.083333, value: 221}, {at: 5.283333, value: 221}, {at: 12.483333, value: 221}]}
      x={[{at: 3.033333, value: 1217.5}, {at: 3.470333, value: 1270.5, spring: "{md.sys.motion.spring.expressive.spatial.default}"}, {at: 3.733333, value: 1270.5}, {at: 4.170333, value: 1234.5, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      y={[{at: 5, value: 676}, {at: 5.4, value: 700, ease: "inOutCubic"}]}
    />
    <Text
      id="fb-dr1t"
      align="center"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 3.033333, value: 1}, {at: 3.183333, value: 0, spring: "{md.sys.motion.spring.standard.effects.fast}"}, {at: 5, value: 0}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      scale={[{at: 1.333333, value: 0}, {at: 1.933333, value: 1, ease: "outBack(1.4)"}]}
      size={26}
      text="Legibility"
      weight={500}
      x={1217.5}
      y={[{at: 5, value: 676}, {at: 5.4, value: 700, ease: "inOutCubic"}]}
    />
    <Rect
      id="fb-dr1d"
      fill="{md.sys.color.primary}"
      h={56}
      opacity={[{at: 3.033333, value: 0}, {at: 3.183333, value: 1, spring: "{md.sys.motion.spring.standard.effects.fast}"}, {at: 3.733333, value: 1}, {at: 3.883333, value: 0, spring: "{md.sys.motion.spring.standard.effects.fast}"}, {at: 5, value: 0}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      radius={16}
      scale={[{at: 1.333333, value: 0}, {at: 1.933333, value: 1, ease: "outBack(1.4)"}]}
      w={[{at: 0, value: 187}, {at: 3.033333, value: 187}, {at: 3.05, value: 191.7}, {at: 3.066667, value: 202.76}, {at: 3.083333, value: 216.7}, {at: 3.1, value: 231.21}, {at: 3.116667, value: 244.89}, {at: 3.133333, value: 256.94}, {at: 3.15, value: 267.05}, {at: 3.166667, value: 275.18}, {at: 3.183333, value: 281.47}, {at: 3.2, value: 286.15}, {at: 3.216667, value: 289.49}, {at: 3.233333, value: 291.76}, {at: 3.25, value: 293.22}, {at: 3.266667, value: 294.06}, {at: 3.283333, value: 294.48}, {at: 3.3, value: 294.61}, {at: 3.316667, value: 294.55}, {at: 3.4, value: 293.57}, {at: 3.433333, value: 293.28}, {at: 3.466667, value: 293.11}, {at: 3.533333, value: 292.98}, {at: 3.733333, value: 293}, {at: 3.75, value: 289.81}, {at: 3.766667, value: 282.3}, {at: 3.783333, value: 272.83}, {at: 3.8, value: 262.97}, {at: 3.816667, value: 253.68}, {at: 3.833333, value: 245.49}, {at: 3.85, value: 238.62}, {at: 3.866667, value: 233.1}, {at: 3.883333, value: 228.83}, {at: 3.9, value: 225.65}, {at: 3.916667, value: 223.38}, {at: 3.933333, value: 221.84}, {at: 3.95, value: 220.85}, {at: 3.966667, value: 220.28}, {at: 3.983333, value: 220}, {at: 4, value: 219.91}, {at: 4.033333, value: 220.06}, {at: 4.116667, value: 220.72}, {at: 4.2, value: 220.99}, {at: 5.066667, value: 221}, {at: 5.083333, value: 221}, {at: 5.283333, value: 221}, {at: 12.483333, value: 221}]}
      x={[{at: 3.033333, value: 1217.5}, {at: 3.470333, value: 1270.5, spring: "{md.sys.motion.spring.expressive.spatial.default}"}, {at: 3.733333, value: 1270.5}, {at: 4.170333, value: 1234.5, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      y={[{at: 5, value: 676}, {at: 5.4, value: 700, ease: "inOutCubic"}]}
    />
    <Rect
      id="fb-dr1s"
      fill="{md.sys.color.primary-container}"
      h={56}
      opacity={[{at: 3.733333, value: 0}, {at: 3.883333, value: 1, spring: "{md.sys.motion.spring.standard.effects.fast}"}, {at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      radius={16}
      scale={[{at: 0, value: 0}, {at: 1.333333, value: 0}, {at: 1.35, value: 0.1178}, {at: 1.366667, value: 0.227}, {at: 1.383333, value: 0.3278}, {at: 1.4, value: 0.4206}, {at: 1.416667, value: 0.5057}, {at: 1.433333, value: 0.5833}, {at: 1.45, value: 0.6539}, {at: 1.466667, value: 0.7177}, {at: 1.483333, value: 0.775}, {at: 1.5, value: 0.8261}, {at: 1.516667, value: 0.8714}, {at: 1.533333, value: 0.9111}, {at: 1.55, value: 0.9456}, {at: 1.566667, value: 0.9751}, {at: 1.583333, value: 1}, {at: 1.6, value: 1.0206}, {at: 1.616667, value: 1.0371}, {at: 1.633333, value: 1.05}, {at: 1.65, value: 1.0595}, {at: 1.666667, value: 1.0658}, {at: 1.683333, value: 1.0694}, {at: 1.7, value: 1.0706}, {at: 1.716667, value: 1.0695}, {at: 1.733333, value: 1.0667}, {at: 1.75, value: 1.0622}, {at: 1.783333, value: 1.05}, {at: 1.85, value: 1.0206}, {at: 1.883333, value: 1.0083}, {at: 1.9, value: 1.0039}, {at: 1.916667, value: 1.001}, {at: 1.933333, value: 1}, {at: 3.733333, value: 1}, {at: 3.75, value: 0.9933}, {at: 3.783333, value: 0.9703}, {at: 3.8, value: 0.9621}, {at: 3.816667, value: 0.9567}, {at: 3.833333, value: 0.9597}, {at: 3.866667, value: 0.9799}, {at: 3.883333, value: 0.9879}, {at: 3.9, value: 0.9933}, {at: 3.916667, value: 0.9965}, {at: 3.933333, value: 0.9984}, {at: 3.983333, value: 1}, {at: 4.35, value: 1}, {at: 12.483333, value: 1}]}
      w={[{at: 0, value: 187}, {at: 3.033333, value: 187}, {at: 3.05, value: 191.7}, {at: 3.066667, value: 202.76}, {at: 3.083333, value: 216.7}, {at: 3.1, value: 231.21}, {at: 3.116667, value: 244.89}, {at: 3.133333, value: 256.94}, {at: 3.15, value: 267.05}, {at: 3.166667, value: 275.18}, {at: 3.183333, value: 281.47}, {at: 3.2, value: 286.15}, {at: 3.216667, value: 289.49}, {at: 3.233333, value: 291.76}, {at: 3.25, value: 293.22}, {at: 3.266667, value: 294.06}, {at: 3.283333, value: 294.48}, {at: 3.3, value: 294.61}, {at: 3.316667, value: 294.55}, {at: 3.4, value: 293.57}, {at: 3.433333, value: 293.28}, {at: 3.466667, value: 293.11}, {at: 3.533333, value: 292.98}, {at: 3.733333, value: 293}, {at: 3.75, value: 289.81}, {at: 3.766667, value: 282.3}, {at: 3.783333, value: 272.83}, {at: 3.8, value: 262.97}, {at: 3.816667, value: 253.68}, {at: 3.833333, value: 245.49}, {at: 3.85, value: 238.62}, {at: 3.866667, value: 233.1}, {at: 3.883333, value: 228.83}, {at: 3.9, value: 225.65}, {at: 3.916667, value: 223.38}, {at: 3.933333, value: 221.84}, {at: 3.95, value: 220.85}, {at: 3.966667, value: 220.28}, {at: 3.983333, value: 220}, {at: 4, value: 219.91}, {at: 4.033333, value: 220.06}, {at: 4.116667, value: 220.72}, {at: 4.2, value: 220.99}, {at: 5.066667, value: 221}, {at: 5.083333, value: 221}, {at: 5.283333, value: 221}, {at: 12.483333, value: 221}]}
      x={[{at: 3.033333, value: 1217.5}, {at: 3.470333, value: 1270.5, spring: "{md.sys.motion.spring.expressive.spatial.default}"}, {at: 3.733333, value: 1270.5}, {at: 4.170333, value: 1234.5, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      y={[{at: 5, value: 676}, {at: 5.4, value: 700, ease: "inOutCubic"}]}
    />
    <Text
      id="fb-dr1td"
      align="center"
      color="{md.sys.color.on-primary}"
      font="flex"
      opacity={[{at: 3.033333, value: 0}, {at: 3.183333, value: 1, spring: "{md.sys.motion.spring.standard.effects.fast}"}, {at: 3.733333, value: 1}, {at: 3.883333, value: 0, spring: "{md.sys.motion.spring.standard.effects.fast}"}, {at: 5, value: 0}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      scale={[{at: 1.333333, value: 0}, {at: 1.933333, value: 1, ease: "outBack(1.4)"}]}
      size={26}
      text="Legibility"
      weight={500}
      x={1217.5}
      y={[{at: 5, value: 676}, {at: 5.4, value: 700, ease: "inOutCubic"}]}
    />
    <Text
      id="fb-dr1ts"
      align="center"
      color="{md.sys.color.on-primary-container}"
      font="flex"
      opacity={[{at: 3.733333, value: 0}, {at: 3.883333, value: 1, spring: "{md.sys.motion.spring.standard.effects.fast}"}, {at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      scale={[{at: 1.333333, value: 0}, {at: 1.933333, value: 1, ease: "outBack(1.4)"}]}
      size={26}
      text="Legibility"
      weight={500}
      x={1217.5}
      y={[{at: 5, value: 676}, {at: 5.4, value: 700, ease: "inOutCubic"}]}
    />
    <Rect
      id="fb-dr1k0"
      fill="{md.sys.color.on-primary}"
      h={22}
      opacity={[{at: 0, value: 0}, {at: 3.066667, value: 0}, {at: 3.083333, value: 0.0823}, {at: 3.1, value: 0.1826}, {at: 3.116667, value: 0.2438}, {at: 3.133333, value: 0.4738}, {at: 3.15, value: 0.7218}, {at: 3.166667, value: 0.8681}, {at: 3.183333, value: 0.9411}, {at: 3.2, value: 0.9747}, {at: 3.216667, value: 0.9894}, {at: 3.233333, value: 0.9957}, {at: 3.283333, value: 0.9997}, {at: 3.416667, value: 1}, {at: 3.733333, value: 1}, {at: 3.75, value: 0.7257}, {at: 3.766667, value: 0.3914}, {at: 3.783333, value: 0.1872}, {at: 3.8, value: 0.0839}, {at: 3.816667, value: 0.0361}, {at: 3.833333, value: 0.0151}, {at: 3.85, value: 0.0062}, {at: 3.866667, value: 0.0025}, {at: 4.116667, value: 0}, {at: 12.483333, value: 0}]}
      radius={3}
      scale={[{at: 1.333333, value: 0}, {at: 1.933333, value: 1, ease: "outBack(1.4)"}]}
      w={6}
      x={1312}
      y={[{at: 5, value: 676}, {at: 5.4, value: 700, ease: "inOutCubic"}]}
    />
    <Rect
      id="fb-dr1k1"
      fill="{md.sys.color.on-primary}"
      h={22}
      opacity={[{at: 0, value: 0}, {at: 3.066667, value: 0}, {at: 3.083333, value: 0.0823}, {at: 3.1, value: 0.1826}, {at: 3.116667, value: 0.2438}, {at: 3.133333, value: 0.4738}, {at: 3.15, value: 0.7218}, {at: 3.166667, value: 0.8681}, {at: 3.183333, value: 0.9411}, {at: 3.2, value: 0.9747}, {at: 3.216667, value: 0.9894}, {at: 3.233333, value: 0.9957}, {at: 3.283333, value: 0.9997}, {at: 3.416667, value: 1}, {at: 3.433333, value: 1}, {at: 3.45, value: 0.808}, {at: 3.466667, value: 0.574}, {at: 3.483333, value: 0.431}, {at: 3.5, value: 0.3587}, {at: 3.516667, value: 0.3252}, {at: 3.533333, value: 0.3105}, {at: 3.566667, value: 0.3017}, {at: 3.733333, value: 0.3}, {at: 3.75, value: 0.2177}, {at: 3.766667, value: 0.1174}, {at: 3.783333, value: 0.0562}, {at: 3.8, value: 0.0252}, {at: 3.816667, value: 0.0108}, {at: 3.833333, value: 0.0045}, {at: 3.866667, value: 0.0007}, {at: 4.1, value: 0}, {at: 12.483333, value: 0}]}
      radius={3}
      scale={[{at: 1.333333, value: 0}, {at: 1.933333, value: 1, ease: "outBack(1.4)"}]}
      w={6}
      x={1324}
      y={[{at: 5, value: 676}, {at: 5.4, value: 700, ease: "inOutCubic"}]}
    />
    <Rect
      id="fb-dr1k2"
      fill="{md.sys.color.on-primary}"
      h={22}
      opacity={[{at: 0, value: 0}, {at: 3.066667, value: 0}, {at: 3.083333, value: 0.0823}, {at: 3.1, value: 0.1826}, {at: 3.116667, value: 0.2438}, {at: 3.133333, value: 0.4738}, {at: 3.15, value: 0.7218}, {at: 3.166667, value: 0.8681}, {at: 3.183333, value: 0.9411}, {at: 3.2, value: 0.9747}, {at: 3.216667, value: 0.9894}, {at: 3.25, value: 0.9983}, {at: 3.283333, value: 0.9997}, {at: 3.3, value: 0.8079}, {at: 3.316667, value: 0.5739}, {at: 3.333333, value: 0.431}, {at: 3.35, value: 0.3587}, {at: 3.366667, value: 0.3252}, {at: 3.383333, value: 0.3105}, {at: 3.416667, value: 0.3017}, {at: 3.566667, value: 0.3}, {at: 3.733333, value: 0.3}, {at: 3.75, value: 0.2177}, {at: 3.766667, value: 0.1174}, {at: 3.783333, value: 0.0562}, {at: 3.8, value: 0.0252}, {at: 3.816667, value: 0.0108}, {at: 3.833333, value: 0.0045}, {at: 3.866667, value: 0.0007}, {at: 4.1, value: 0}, {at: 12.483333, value: 0}]}
      radius={3}
      scale={[{at: 1.333333, value: 0}, {at: 1.933333, value: 1, ease: "outBack(1.4)"}]}
      w={6}
      x={1336}
      y={[{at: 5, value: 676}, {at: 5.4, value: 700, ease: "inOutCubic"}]}
    />
    <Rect
      id="fb-dr1k3"
      fill="{md.sys.color.on-primary}"
      h={22}
      opacity={[{at: 0, value: 0}, {at: 3.066667, value: 0}, {at: 3.083333, value: 0.0823}, {at: 3.1, value: 0.1826}, {at: 3.116667, value: 0.2438}, {at: 3.133333, value: 0.2817}, {at: 3.15, value: 0.2958}, {at: 3.166667, value: 0.2992}, {at: 3.3, value: 0.3}, {at: 3.733333, value: 0.3}, {at: 3.75, value: 0.2177}, {at: 3.766667, value: 0.1174}, {at: 3.783333, value: 0.0562}, {at: 3.8, value: 0.0252}, {at: 3.816667, value: 0.0108}, {at: 3.833333, value: 0.0045}, {at: 3.866667, value: 0.0007}, {at: 4.1, value: 0}, {at: 12.483333, value: 0}]}
      radius={3}
      scale={[{at: 1.333333, value: 0}, {at: 1.933333, value: 1, ease: "outBack(1.4)"}]}
      w={6}
      x={1348}
      y={[{at: 5, value: 676}, {at: 5.4, value: 700, ease: "inOutCubic"}]}
    />
    <Rect
      id="fb-dr1k4"
      fill="{md.sys.color.on-primary}"
      h={22}
      opacity={[{at: 0, value: 0}, {at: 3.066667, value: 0}, {at: 3.083333, value: 0.0823}, {at: 3.1, value: 0.1826}, {at: 3.116667, value: 0.2438}, {at: 3.133333, value: 0.2817}, {at: 3.15, value: 0.2958}, {at: 3.166667, value: 0.2992}, {at: 3.3, value: 0.3}, {at: 3.733333, value: 0.3}, {at: 3.75, value: 0.2177}, {at: 3.766667, value: 0.1174}, {at: 3.783333, value: 0.0562}, {at: 3.8, value: 0.0252}, {at: 3.816667, value: 0.0108}, {at: 3.833333, value: 0.0045}, {at: 3.866667, value: 0.0007}, {at: 4.1, value: 0}, {at: 12.483333, value: 0}]}
      radius={3}
      scale={[{at: 1.333333, value: 0}, {at: 1.933333, value: 1, ease: "outBack(1.4)"}]}
      w={6}
      x={1360}
      y={[{at: 5, value: 676}, {at: 5.4, value: 700, ease: "inOutCubic"}]}
    />
    <Text
      id="fb-dr1n0"
      align="center"
      color="{md.sys.color.on-primary}"
      font="flex"
      opacity={[{at: 3.116667, value: 0}, {at: 3.146667, value: 1}, {at: 3.283333, value: 1}, {at: 3.313333, value: 0}, {at: 5, value: 0}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      scale={[{at: 1.333333, value: 0}, {at: 1.933333, value: 1, ease: "outBack(1.4)"}]}
      size={28}
      text="3"
      weight={700}
      x={1381}
      y={[{at: 5, value: 676}, {at: 5.4, value: 700, ease: "inOutCubic"}]}
    />
    <Text
      id="fb-dr1n1"
      align="center"
      color="{md.sys.color.on-primary}"
      font="flex"
      opacity={[{at: 3.283333, value: 0}, {at: 3.313333, value: 1}, {at: 3.433333, value: 1}, {at: 3.463333, value: 0}, {at: 5, value: 0}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      scale={[{at: 1.333333, value: 0}, {at: 1.933333, value: 1, ease: "outBack(1.4)"}]}
      size={28}
      text="2"
      weight={700}
      x={1381}
      y={[{at: 5, value: 676}, {at: 5.4, value: 700, ease: "inOutCubic"}]}
    />
    <Text
      id="fb-dr1n2"
      align="center"
      color="{md.sys.color.on-primary}"
      font="flex"
      opacity={[{at: 3.433333, value: 0}, {at: 3.463333, value: 1}, {at: 3.733333, value: 1}, {at: 3.763333, value: 0}, {at: 5, value: 0}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      scale={[{at: 1.333333, value: 0}, {at: 1.933333, value: 1, ease: "outBack(1.4)"}]}
      size={28}
      text="1"
      weight={700}
      x={1381}
      y={[{at: 5, value: 676}, {at: 5.4, value: 700, ease: "inOutCubic"}]}
    />
    <Text
      id="fb-dr1nf"
      align="center"
      color="{md.sys.color.on-primary-container}"
      font="flex"
      opacity={[{at: 3.733333, value: 0}, {at: 3.883333, value: 1, spring: "{md.sys.motion.spring.standard.effects.fast}"}, {at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      scale={[{at: 1.333333, value: 0}, {at: 1.933333, value: 1, ease: "outBack(1.4)"}]}
      size={28}
      text="1"
      weight={700}
      x={1317}
      y={[{at: 5, value: 676}, {at: 5.4, value: 700, ease: "inOutCubic"}]}
    />
    <Rect
      id="fb-dr2"
      fill="{md.sys.color.surface-container-highest}"
      h={56}
      opacity={[{at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      radius={16}
      scale={[{at: 1.383333, value: 0}, {at: 1.983333, value: 1, ease: "outBack(1.4)"}]}
      w={125}
      x={[{at: 0, value: 1385.5}, {at: 3.033333, value: 1385.5}, {at: 3.05, value: 1390.2}, {at: 3.066667, value: 1401.26}, {at: 3.083333, value: 1415.2}, {at: 3.1, value: 1429.71}, {at: 3.116667, value: 1443.39}, {at: 3.133333, value: 1455.44}, {at: 3.15, value: 1465.55}, {at: 3.166667, value: 1473.68}, {at: 3.183333, value: 1479.97}, {at: 3.2, value: 1484.65}, {at: 3.216667, value: 1487.99}, {at: 3.233333, value: 1490.26}, {at: 3.25, value: 1491.72}, {at: 3.266667, value: 1492.56}, {at: 3.283333, value: 1492.98}, {at: 3.3, value: 1493.11}, {at: 3.316667, value: 1493.05}, {at: 3.4, value: 1492.07}, {at: 3.433333, value: 1491.78}, {at: 3.466667, value: 1491.61}, {at: 3.533333, value: 1491.48}, {at: 3.733333, value: 1491.5}, {at: 3.75, value: 1488.31}, {at: 3.766667, value: 1480.8}, {at: 3.783333, value: 1471.33}, {at: 3.8, value: 1461.47}, {at: 3.816667, value: 1452.18}, {at: 3.833333, value: 1443.99}, {at: 3.85, value: 1437.12}, {at: 3.866667, value: 1431.6}, {at: 3.883333, value: 1427.33}, {at: 3.9, value: 1424.15}, {at: 3.916667, value: 1421.88}, {at: 3.933333, value: 1420.34}, {at: 3.95, value: 1419.35}, {at: 3.966667, value: 1418.78}, {at: 3.983333, value: 1418.5}, {at: 4, value: 1418.41}, {at: 4.033333, value: 1418.56}, {at: 4.116667, value: 1419.22}, {at: 4.2, value: 1419.49}, {at: 5.066667, value: 1419.5}, {at: 5.083333, value: 1419.5}, {at: 5.283333, value: 1419.5}, {at: 12.483333, value: 1419.5}]}
      y={[{at: 5, value: 676}, {at: 5.4, value: 700, ease: "inOutCubic"}]}
    />
    <Text
      id="fb-dr2t"
      align="center"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      scale={[{at: 1.383333, value: 0}, {at: 1.983333, value: 1, ease: "outBack(1.4)"}]}
      size={26}
      text="Rhythm"
      weight={500}
      x={[{at: 0, value: 1385.5}, {at: 3.033333, value: 1385.5}, {at: 3.05, value: 1390.2}, {at: 3.066667, value: 1401.26}, {at: 3.083333, value: 1415.2}, {at: 3.1, value: 1429.71}, {at: 3.116667, value: 1443.39}, {at: 3.133333, value: 1455.44}, {at: 3.15, value: 1465.55}, {at: 3.166667, value: 1473.68}, {at: 3.183333, value: 1479.97}, {at: 3.2, value: 1484.65}, {at: 3.216667, value: 1487.99}, {at: 3.233333, value: 1490.26}, {at: 3.25, value: 1491.72}, {at: 3.266667, value: 1492.56}, {at: 3.283333, value: 1492.98}, {at: 3.3, value: 1493.11}, {at: 3.316667, value: 1493.05}, {at: 3.4, value: 1492.07}, {at: 3.433333, value: 1491.78}, {at: 3.466667, value: 1491.61}, {at: 3.533333, value: 1491.48}, {at: 3.733333, value: 1491.5}, {at: 3.75, value: 1488.31}, {at: 3.766667, value: 1480.8}, {at: 3.783333, value: 1471.33}, {at: 3.8, value: 1461.47}, {at: 3.816667, value: 1452.18}, {at: 3.833333, value: 1443.99}, {at: 3.85, value: 1437.12}, {at: 3.866667, value: 1431.6}, {at: 3.883333, value: 1427.33}, {at: 3.9, value: 1424.15}, {at: 3.916667, value: 1421.88}, {at: 3.933333, value: 1420.34}, {at: 3.95, value: 1419.35}, {at: 3.966667, value: 1418.78}, {at: 3.983333, value: 1418.5}, {at: 4, value: 1418.41}, {at: 4.033333, value: 1418.56}, {at: 4.116667, value: 1419.22}, {at: 4.2, value: 1419.49}, {at: 5.066667, value: 1419.5}, {at: 5.083333, value: 1419.5}, {at: 5.283333, value: 1419.5}, {at: 12.483333, value: 1419.5}]}
      y={[{at: 5, value: 676}, {at: 5.4, value: 700, ease: "inOutCubic"}]}
    />
    <Rect
      id="fb-dr3"
      fill="{md.sys.color.surface-container-highest}"
      h={56}
      opacity={[{at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      radius={16}
      scale={[{at: 1.433333, value: 0}, {at: 2.033333, value: 1, ease: "outBack(1.4)"}]}
      w={109.5}
      x={[{at: 0, value: 1514.8}, {at: 3.033333, value: 1514.8}, {at: 3.05, value: 1519.5}, {at: 3.066667, value: 1530.56}, {at: 3.083333, value: 1544.5}, {at: 3.1, value: 1559.01}, {at: 3.116667, value: 1572.69}, {at: 3.133333, value: 1584.74}, {at: 3.15, value: 1594.85}, {at: 3.166667, value: 1602.98}, {at: 3.183333, value: 1609.27}, {at: 3.2, value: 1613.95}, {at: 3.216667, value: 1617.29}, {at: 3.233333, value: 1619.56}, {at: 3.25, value: 1621.02}, {at: 3.266667, value: 1621.86}, {at: 3.283333, value: 1622.28}, {at: 3.3, value: 1622.41}, {at: 3.316667, value: 1622.35}, {at: 3.4, value: 1621.37}, {at: 3.433333, value: 1621.08}, {at: 3.466667, value: 1620.91}, {at: 3.533333, value: 1620.78}, {at: 3.733333, value: 1620.8}, {at: 3.75, value: 1617.61}, {at: 3.766667, value: 1610.1}, {at: 3.783333, value: 1600.63}, {at: 3.8, value: 1590.77}, {at: 3.816667, value: 1581.48}, {at: 3.833333, value: 1573.29}, {at: 3.85, value: 1566.42}, {at: 3.866667, value: 1560.9}, {at: 3.883333, value: 1556.63}, {at: 3.9, value: 1553.45}, {at: 3.916667, value: 1551.18}, {at: 3.933333, value: 1549.64}, {at: 3.95, value: 1548.65}, {at: 3.966667, value: 1548.08}, {at: 3.983333, value: 1547.8}, {at: 4, value: 1547.71}, {at: 4.033333, value: 1547.86}, {at: 4.116667, value: 1548.52}, {at: 4.2, value: 1548.79}, {at: 5.066667, value: 1548.8}, {at: 5.083333, value: 1548.8}, {at: 5.283333, value: 1548.8}, {at: 12.483333, value: 1548.8}]}
      y={[{at: 5, value: 676}, {at: 5.4, value: 700, ease: "inOutCubic"}]}
    />
    <Text
      id="fb-dr3t"
      align="center"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      scale={[{at: 1.433333, value: 0}, {at: 2.033333, value: 1, ease: "outBack(1.4)"}]}
      size={26}
      text="Brand"
      weight={500}
      x={[{at: 0, value: 1514.8}, {at: 3.033333, value: 1514.8}, {at: 3.05, value: 1519.5}, {at: 3.066667, value: 1530.56}, {at: 3.083333, value: 1544.5}, {at: 3.1, value: 1559.01}, {at: 3.116667, value: 1572.69}, {at: 3.133333, value: 1584.74}, {at: 3.15, value: 1594.85}, {at: 3.166667, value: 1602.98}, {at: 3.183333, value: 1609.27}, {at: 3.2, value: 1613.95}, {at: 3.216667, value: 1617.29}, {at: 3.233333, value: 1619.56}, {at: 3.25, value: 1621.02}, {at: 3.266667, value: 1621.86}, {at: 3.283333, value: 1622.28}, {at: 3.3, value: 1622.41}, {at: 3.316667, value: 1622.35}, {at: 3.4, value: 1621.37}, {at: 3.433333, value: 1621.08}, {at: 3.466667, value: 1620.91}, {at: 3.533333, value: 1620.78}, {at: 3.733333, value: 1620.8}, {at: 3.75, value: 1617.61}, {at: 3.766667, value: 1610.1}, {at: 3.783333, value: 1600.63}, {at: 3.8, value: 1590.77}, {at: 3.816667, value: 1581.48}, {at: 3.833333, value: 1573.29}, {at: 3.85, value: 1566.42}, {at: 3.866667, value: 1560.9}, {at: 3.883333, value: 1556.63}, {at: 3.9, value: 1553.45}, {at: 3.916667, value: 1551.18}, {at: 3.933333, value: 1549.64}, {at: 3.95, value: 1548.65}, {at: 3.966667, value: 1548.08}, {at: 3.983333, value: 1547.8}, {at: 4, value: 1547.71}, {at: 4.033333, value: 1547.86}, {at: 4.116667, value: 1548.52}, {at: 4.2, value: 1548.79}, {at: 5.066667, value: 1548.8}, {at: 5.083333, value: 1548.8}, {at: 5.283333, value: 1548.8}, {at: 12.483333, value: 1548.8}]}
      y={[{at: 5, value: 676}, {at: 5.4, value: 700, ease: "inOutCubic"}]}
    />
    <Rect
      id="fb-gr0"
      fill="{md.sys.color.surface-container-high}"
      h={56}
      opacity={[{at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      radius={16}
      scale={[{at: 1.4, value: 0}, {at: 2, value: 1, ease: "outBack(1.4)"}]}
      w={[{at: 4, value: 131.5}, {at: 4.437, value: 161.5, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      x={[{at: 4, value: 1121.8}, {at: 4.437, value: 1136.8, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      y={[{at: 5, value: 746}, {at: 5.4, value: 770, ease: "inOutCubic"}]}
    />
    <Rect
      id="fb-gr0on"
      fill="{md.sys.color.secondary-container}"
      h={56}
      opacity={[{at: 4, value: 0}, {at: 4.15, value: 1, spring: "{md.sys.motion.spring.standard.effects.fast}"}, {at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      radius={16}
      scale={[{at: 0, value: 0}, {at: 1.4, value: 0}, {at: 1.416667, value: 0.1178}, {at: 1.433333, value: 0.227}, {at: 1.45, value: 0.3278}, {at: 1.466667, value: 0.4206}, {at: 1.483333, value: 0.5057}, {at: 1.5, value: 0.5833}, {at: 1.516667, value: 0.6539}, {at: 1.533333, value: 0.7177}, {at: 1.55, value: 0.775}, {at: 1.566667, value: 0.8261}, {at: 1.583333, value: 0.8714}, {at: 1.6, value: 0.9111}, {at: 1.616667, value: 0.9456}, {at: 1.633333, value: 0.9751}, {at: 1.65, value: 1}, {at: 1.666667, value: 1.0206}, {at: 1.683333, value: 1.0371}, {at: 1.7, value: 1.05}, {at: 1.716667, value: 1.0595}, {at: 1.733333, value: 1.0658}, {at: 1.75, value: 1.0694}, {at: 1.766667, value: 1.0706}, {at: 1.783333, value: 1.0695}, {at: 1.8, value: 1.0667}, {at: 1.816667, value: 1.0622}, {at: 1.85, value: 1.05}, {at: 1.916667, value: 1.0206}, {at: 1.95, value: 1.0083}, {at: 1.966667, value: 1.0039}, {at: 1.983333, value: 1.001}, {at: 2, value: 1}, {at: 3.95, value: 1}, {at: 3.966667, value: 0.9933}, {at: 4, value: 0.9703}, {at: 4.016667, value: 0.9621}, {at: 4.033333, value: 0.9567}, {at: 4.05, value: 0.9597}, {at: 4.083333, value: 0.9799}, {at: 4.1, value: 0.9879}, {at: 4.116667, value: 0.9933}, {at: 4.133333, value: 0.9965}, {at: 4.15, value: 0.9984}, {at: 4.2, value: 1}, {at: 4.566667, value: 1}, {at: 12.483333, value: 1}]}
      w={[{at: 4, value: 131.5}, {at: 4.437, value: 161.5, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      x={[{at: 4, value: 1121.8}, {at: 4.437, value: 1136.8, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      y={[{at: 5, value: 746}, {at: 5.4, value: 770, ease: "inOutCubic"}]}
    />
    <Text
      id="fb-gr0t"
      align="center"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      scale={[{at: 1.4, value: 0}, {at: 2, value: 1, ease: "outBack(1.4)"}]}
      size={26}
      text="# title"
      weight={500}
      x={1126.2}
      y={[{at: 5, value: 746}, {at: 5.4, value: 770, ease: "inOutCubic"}]}
    />
    <Layer
      id="fb-gr0x"
      opacity={[{at: 4.05, value: 0}, {at: 4.2, value: 1, spring: "{md.sys.motion.spring.standard.effects.fast}"}, {at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      scale={[{at: 1.4, value: 0}, {at: 2, value: 1, ease: "outBack(1.4)"}]}
      x={1195.5}
      y={[{at: 5, value: 746}, {at: 5.4, value: 770, ease: "inOutCubic"}]}
    >
      <Path
        id="path"
        d="M3 3 L15 15 M15 3 L3 15"
        stroke="{md.sys.color.on-secondary-container}"
        strokeWidth={3}
        x={-9}
        y={-9}
      />
      <Draw id="fb-gr0x-draw" in={[ref("path")]} />
      <Output id="fb-gr0x-out" in={ref("fb-gr0x-draw")} />
    </Layer>
    <Rect
      id="fb-gr1"
      fill="{md.sys.color.surface-container-high}"
      h={56}
      opacity={[{at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      radius={16}
      scale={[{at: 1.45, value: 0}, {at: 2.05, value: 1, ease: "outBack(1.4)"}]}
      w={116}
      x={[{at: 4, value: 1257.5}, {at: 4.437, value: 1287.5, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      y={[{at: 5, value: 746}, {at: 5.4, value: 770, ease: "inOutCubic"}]}
    />
    <Text
      id="fb-gr1t"
      align="center"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      scale={[{at: 1.45, value: 0}, {at: 2.05, value: 1, ease: "outBack(1.4)"}]}
      size={26}
      text="# logo"
      weight={500}
      x={[{at: 4, value: 1262}, {at: 4.437, value: 1292, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      y={[{at: 5, value: 746}, {at: 5.4, value: 770, ease: "inOutCubic"}]}
    />
    <Rect
      id="fb-gr2"
      fill="{md.sys.color.surface-container-high}"
      h={56}
      opacity={[{at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      radius={16}
      scale={[{at: 1.5, value: 0}, {at: 2.1, value: 1, ease: "outBack(1.4)"}]}
      w={131.5}
      x={[{at: 4, value: 1393.2}, {at: 4.437, value: 1423.2, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      y={[{at: 5, value: 746}, {at: 5.4, value: 770, ease: "inOutCubic"}]}
    />
    <Text
      id="fb-gr2t"
      align="center"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      scale={[{at: 1.5, value: 0}, {at: 2.1, value: 1, ease: "outBack(1.4)"}]}
      size={26}
      text="# cards"
      weight={500}
      x={[{at: 4, value: 1397.8}, {at: 4.437, value: 1427.8, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      y={[{at: 5, value: 746}, {at: 5.4, value: 770, ease: "inOutCubic"}]}
    />
    <Group id="rule@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        off={true}
        w={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        x={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
        y={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
      />
      <Rect
        id="rule"
        fill="{md.sys.color.primary-container}"
        h={640}
        matte={ref("box")}
        opacity={[{at: 5.3, value: 0}, {at: 5.533, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
        radius={36}
        scale={[{at: 5.3, value: 0.85}, {at: 5.737, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
        w={720}
        x={1400}
        y={540}
      />
    </Group>
    <Group id="rule-k@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        off={true}
        w={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        x={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
        y={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
      />
      <Text
        id="rule-k"
        align="left"
        color="{md.sys.color.on-primary-container}"
        font="flex"
        matte={ref("box")}
        opacity={[{at: 5.45, value: 0}, {at: 5.95, value: 1, ease: "out(2)"}, {at: 11.733333, value: 1}, {at: 11.983333, value: 0}]}
        size={26}
        text="Taste rule · from 3 notes"
        w={640}
        weight={500}
        x={1400}
        y={280}
      />
    </Group>
    <Group id="rule-t@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        off={true}
        w={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        x={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
        y={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
      />
      <Text
        id="rule-t"
        align="left"
        color="{md.sys.color.on-primary-container}"
        font="flex"
        matte={ref("box")}
        opacity={[{at: 11.733333, value: 1}, {at: 11.983333, value: 0}]}
        size={60}
        split="chars"
        stagger={0.04}
        text="Titles stay on one line"
        unitOpacity={[{at: 5.55, value: 0}, {at: 5.95, value: 1, ease: "out(3)"}]}
        unitY={[{at: 5.55, value: 24}, {at: 5.95, value: 0, ease: "out(3)"}]}
        w={640}
        weight={700}
        x={1400}
        y={350}
      />
    </Group>
    <Group id="rule-d@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        off={true}
        w={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        x={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
        y={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
      />
      <Text
        id="rule-d"
        align="left"
        color="{md.sys.color.on-primary-container}"
        font="flex"
        matte={ref("box")}
        opacity={[{at: 5.8, value: 0}, {at: 6.3, value: 1, ease: "out(2)"}, {at: 11.733333, value: 1}, {at: 11.983333, value: 0}]}
        size={28}
        text="Checks every composition in the project"
        w={640}
        weight={400}
        x={1400}
        y={420}
      />
    </Group>
    <Group id="rule-l@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        off={true}
        w={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        x={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
        y={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
      />
      <Rect
        id="rule-l"
        fill="{md.sys.color.on-primary-container}"
        h={3}
        matte={ref("box")}
        opacity={[{at: 11.733333, value: 1}, {at: 11.983333, value: 0}]}
        radius={9999}
        w={[{at: 5.9, value: 0}, {at: 6.262, value: 640, spring: "{md.sys.motion.spring.expressive.spatial.fast}"}]}
        x={1400}
        y={470}
      />
    </Group>
    <Group id="rr0@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        off={true}
        w={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        x={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
        y={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
      />
      <Text
        id="rr0"
        align="left"
        color="{md.sys.color.on-primary-container}"
        font="flex"
        matte={ref("box")}
        opacity={[{at: 6.1, value: 0}, {at: 6.6, value: 1, ease: "out(2)"}, {at: 11.733333, value: 1}, {at: 11.983333, value: 0}]}
        size={30}
        text="teaser"
        w={320}
        weight={500}
        x={1240}
        y={530}
      />
    </Group>
    <Group id="rl0@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        off={true}
        w={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        x={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
        y={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
      />
      <ElPanelTasteRl0ClipShown id="rl0@clip-shown" matte={ref("box")} />
    </Group>
    <Group id="rc0@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        off={true}
        w={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        x={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
        y={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
      />
      <Rect
        id="rc0"
        fill="{md.sys.color.primary}"
        h={52}
        matte={ref("box")}
        opacity={[{at: 11.733333, value: 1}, {at: 11.983333, value: 0}]}
        radius={9999}
        scale={[{at: 7.05, value: 0}, {at: 7.65, value: 1, ease: "outBack(1.4)"}]}
        w={52}
        x={1700}
        y={530}
      />
    </Group>
    <Group id="rk0@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        off={true}
        w={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        x={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
        y={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
      />
      <Layer
        id="rk0"
        matte={ref("box")}
        opacity={[{at: 11.733333, value: 1}, {at: 11.983333, value: 0}]}
        x={1700}
        y={530}
      >
        <Path
          id="path"
          d="M13 27 L23 37 L40 17"
          stroke="{md.sys.color.on-primary}"
          strokeWidth={6}
          trimEnd={[{at: 7.15, value: 0}, {at: 7.4, value: 1, ease: "outQuad"}]}
          x={-26}
          y={-26}
        />
        <Draw id="rk0-draw" in={[ref("path")]} />
        <Output id="rk0-out" in={ref("rk0-draw")} />
      </Layer>
    </Group>
    <Group id="rf0@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        off={true}
        w={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        x={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
        y={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
      />
      <Text
        id="rf0"
        align="center"
        color="{md.sys.color.on-primary-container}"
        font="flex"
        matte={ref("box")}
        opacity={[{at: 7.2, value: 0}, {at: 7.433, value: 0.858, spring: "{md.sys.motion.spring.standard.effects.default}"}, {at: 11.733333, value: 0.858}, {at: 11.983333, value: 0}]}
        size={24}
        text="1 fix"
        weight={500}
        x={1560}
        y={530}
      />
    </Group>
    <Group id="rr1@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        off={true}
        w={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        x={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
        y={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
      />
      <Text
        id="rr1"
        align="left"
        color="{md.sys.color.on-primary-container}"
        font="flex"
        matte={ref("box")}
        opacity={[{at: 6.216667, value: 0}, {at: 6.716667, value: 1, ease: "out(2)"}, {at: 11.733333, value: 1}, {at: 11.983333, value: 0}]}
        size={30}
        text="intro"
        w={320}
        weight={500}
        x={1240}
        y={602}
      />
    </Group>
    <Group id="rl1@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        off={true}
        w={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        x={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
        y={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
      />
      <ElPanelTasteRl1ClipShown id="rl1@clip-shown" matte={ref("box")} />
    </Group>
    <Group id="rc1@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        off={true}
        w={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        x={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
        y={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
      />
      <Rect
        id="rc1"
        fill="{md.sys.color.primary}"
        h={52}
        matte={ref("box")}
        opacity={[{at: 11.733333, value: 1}, {at: 11.983333, value: 0}]}
        radius={9999}
        scale={[{at: 8.3, value: 0}, {at: 8.9, value: 1, ease: "outBack(1.4)"}]}
        w={52}
        x={1700}
        y={602}
      />
    </Group>
    <Group id="rk1@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        off={true}
        w={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        x={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
        y={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
      />
      <Layer
        id="rk1"
        matte={ref("box")}
        opacity={[{at: 11.733333, value: 1}, {at: 11.983333, value: 0}]}
        x={1700}
        y={602}
      >
        <Path
          id="path"
          d="M13 27 L23 37 L40 17"
          stroke="{md.sys.color.on-primary}"
          strokeWidth={6}
          trimEnd={[{at: 8.4, value: 0}, {at: 8.65, value: 1, ease: "outQuad"}]}
          x={-26}
          y={-26}
        />
        <Draw id="rk1-draw" in={[ref("path")]} />
        <Output id="rk1-out" in={ref("rk1-draw")} />
      </Layer>
    </Group>
    <Group id="rf1@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        off={true}
        w={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        x={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
        y={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
      />
      <Text
        id="rf1"
        align="center"
        color="{md.sys.color.on-primary-container}"
        font="flex"
        matte={ref("box")}
        opacity={[{at: 8.45, value: 0}, {at: 8.683, value: 0.858, spring: "{md.sys.motion.spring.standard.effects.default}"}, {at: 11.733333, value: 0.858}, {at: 11.983333, value: 0}]}
        size={24}
        text="1 fix"
        weight={500}
        x={1560}
        y={602}
      />
    </Group>
    <Group id="rr2@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        off={true}
        w={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        x={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
        y={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
      />
      <Text
        id="rr2"
        align="left"
        color="{md.sys.color.on-primary-container}"
        font="flex"
        matte={ref("box")}
        opacity={[{at: 6.333333, value: 0}, {at: 6.833333, value: 1, ease: "out(2)"}, {at: 11.733333, value: 1}, {at: 11.983333, value: 0}]}
        size={30}
        text="endcard"
        w={320}
        weight={500}
        x={1240}
        y={674}
      />
    </Group>
    <Group id="rl2@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        off={true}
        w={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        x={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
        y={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
      />
      <ElPanelTasteRl2ClipShown id="rl2@clip-shown" matte={ref("box")} />
    </Group>
    <Group id="rc2@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        off={true}
        w={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        x={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
        y={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
      />
      <Rect
        id="rc2"
        fill="{md.sys.color.primary}"
        h={52}
        matte={ref("box")}
        opacity={[{at: 11.733333, value: 1}, {at: 11.983333, value: 0}]}
        radius={9999}
        scale={[{at: 9.5, value: 0}, {at: 10.1, value: 1, ease: "outBack(1.4)"}]}
        w={52}
        x={1700}
        y={674}
      />
    </Group>
    <Group id="rk2@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        off={true}
        w={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        x={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
        y={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
      />
      <Layer
        id="rk2"
        matte={ref("box")}
        opacity={[{at: 11.733333, value: 1}, {at: 11.983333, value: 0}]}
        x={1700}
        y={674}
      >
        <Path
          id="path"
          d="M13 27 L23 37 L40 17"
          stroke="{md.sys.color.on-primary}"
          strokeWidth={6}
          trimEnd={[{at: 9.6, value: 0}, {at: 9.85, value: 1, ease: "outQuad"}]}
          x={-26}
          y={-26}
        />
        <Draw id="rk2-draw" in={[ref("path")]} />
        <Output id="rk2-out" in={ref("rk2-draw")} />
      </Layer>
    </Group>
    <Group id="rf2@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        off={true}
        w={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        x={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
        y={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
      />
      <Text
        id="rf2"
        align="center"
        color="{md.sys.color.on-primary-container}"
        font="flex"
        matte={ref("box")}
        opacity={[{at: 9.65, value: 0}, {at: 9.883, value: 0.858, spring: "{md.sys.motion.spring.standard.effects.default}"}, {at: 11.733333, value: 0.858}, {at: 11.983333, value: 0}]}
        size={24}
        text="1 fix"
        weight={500}
        x={1560}
        y={674}
      />
    </Group>
    <Group id="rr3@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        off={true}
        w={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        x={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
        y={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
      />
      <Text
        id="rr3"
        align="left"
        color="{md.sys.color.on-primary-container}"
        font="flex"
        matte={ref("box")}
        opacity={[{at: 6.466667, value: 0}, {at: 6.966667, value: 1, ease: "out(2)"}, {at: 11.733333, value: 1}, {at: 11.983333, value: 0}]}
        size={30}
        text="promo"
        w={320}
        weight={500}
        x={1240}
        y={746}
      />
    </Group>
    <Group id="rl3@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        off={true}
        w={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        x={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
        y={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
      />
      <ElPanelTasteRl3ClipShown id="rl3@clip-shown" matte={ref("box")} />
    </Group>
    <Group id="rc3@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        off={true}
        w={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        x={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
        y={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
      />
      <Rect
        id="rc3"
        fill="{md.sys.color.primary}"
        h={52}
        matte={ref("box")}
        opacity={[{at: 11.733333, value: 1}, {at: 11.983333, value: 0}]}
        radius={9999}
        scale={[{at: 10.7, value: 0}, {at: 11.3, value: 1, ease: "outBack(1.4)"}]}
        w={52}
        x={1700}
        y={746}
      />
    </Group>
    <Group id="rk3@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        off={true}
        w={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        x={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
        y={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
      />
      <Layer
        id="rk3"
        matte={ref("box")}
        opacity={[{at: 11.733333, value: 1}, {at: 11.983333, value: 0}]}
        x={1700}
        y={746}
      >
        <Path
          id="path"
          d="M13 27 L23 37 L40 17"
          stroke="{md.sys.color.on-primary}"
          strokeWidth={6}
          trimEnd={[{at: 10.8, value: 0}, {at: 11.05, value: 1, ease: "outQuad"}]}
          x={-26}
          y={-26}
        />
        <Draw id="rk3-draw" in={[ref("path")]} />
        <Output id="rk3-out" in={ref("rk3-draw")} />
      </Layer>
    </Group>
    <Group id="rf3@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        off={true}
        w={[{at: 0, value: 100000}, {at: 11.983333, value: 100000}, {at: 12, value: 0.01}, {at: 12.483333, value: 0.01}]}
        x={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
        y={[{at: 0, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: -99999}, {at: 12.483333, value: -99999}]}
      />
      <Text
        id="rf3"
        align="center"
        color="{md.sys.color.on-primary-container}"
        font="flex"
        matte={ref("box")}
        opacity={[{at: 10.85, value: 0}, {at: 11.083, value: 0.858, spring: "{md.sys.motion.spring.standard.effects.default}"}, {at: 11.733333, value: 0.858}, {at: 11.983333, value: 0}]}
        size={24}
        text="1 fix"
        weight={500}
        x={1560}
        y={746}
      />
    </Group>
    <Layer
      id="ptr"
      opacity={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.216667, value: 0.0656}, {at: 0.25, value: 0.19}, {at: 0.283333, value: 0.3056}, {at: 0.316667, value: 0.4122}, {at: 0.35, value: 0.51}, {at: 0.383333, value: 0.5989}, {at: 0.416667, value: 0.6789}, {at: 0.45, value: 0.75}, {at: 0.483333, value: 0.8122}, {at: 0.5, value: 0.84}, {at: 0.533333, value: 0.8889}, {at: 0.566667, value: 0.9289}, {at: 0.6, value: 0.96}, {at: 0.633333, value: 0.9822}, {at: 0.666667, value: 0.9956}, {at: 0.7, value: 1}, {at: 12.483333, value: 1}]}
      scale={[{at: 0, value: 1}, {at: 1.5, value: 1}, {at: 1.516667, value: 0.9758}, {at: 1.533333, value: 0.9327}, {at: 1.55, value: 0.8932}, {at: 1.566667, value: 0.8637}, {at: 1.583333, value: 0.8651}, {at: 1.6, value: 0.8951}, {at: 1.616667, value: 0.9292}, {at: 1.633333, value: 0.9568}, {at: 1.65, value: 0.9758}, {at: 1.666667, value: 0.9876}, {at: 1.683333, value: 0.9942}, {at: 1.7, value: 0.9977}, {at: 1.733333, value: 1}, {at: 1.8, value: 1.0001}, {at: 1.816667, value: 0.9759}, {at: 1.833333, value: 0.9327}, {at: 1.85, value: 0.8932}, {at: 1.866667, value: 0.8637}, {at: 1.883333, value: 0.8651}, {at: 1.9, value: 0.8951}, {at: 1.916667, value: 0.9292}, {at: 1.933333, value: 0.9568}, {at: 1.95, value: 0.9758}, {at: 1.966667, value: 0.9876}, {at: 1.983333, value: 0.9942}, {at: 2, value: 0.9977}, {at: 2.033333, value: 1}, {at: 2.416667, value: 1}, {at: 3, value: 1}, {at: 3.016667, value: 0.9758}, {at: 3.033333, value: 0.9327}, {at: 3.05, value: 0.8932}, {at: 3.066667, value: 0.8637}, {at: 3.083333, value: 0.8651}, {at: 3.1, value: 0.8951}, {at: 3.116667, value: 0.9292}, {at: 3.133333, value: 0.9568}, {at: 3.15, value: 0.9758}, {at: 3.166667, value: 0.9876}, {at: 3.183333, value: 0.9942}, {at: 3.2, value: 0.9977}, {at: 3.233333, value: 1}, {at: 3.616667, value: 1}, {at: 3.95, value: 1}, {at: 3.966667, value: 0.9758}, {at: 3.983333, value: 0.9327}, {at: 4, value: 0.8932}, {at: 4.016667, value: 0.8637}, {at: 4.033333, value: 0.8651}, {at: 4.05, value: 0.8951}, {at: 4.066667, value: 0.9292}, {at: 4.083333, value: 0.9568}, {at: 4.1, value: 0.9758}, {at: 4.116667, value: 0.9876}, {at: 4.133333, value: 0.9942}, {at: 4.15, value: 0.9977}, {at: 4.183333, value: 1}, {at: 4.216667, value: 1.0003}, {at: 4.4, value: 1}, {at: 4.416667, value: 0.9758}, {at: 4.433333, value: 0.9327}, {at: 4.45, value: 0.8932}, {at: 4.466667, value: 0.8637}, {at: 4.483333, value: 0.8651}, {at: 4.5, value: 0.8951}, {at: 4.516667, value: 0.9292}, {at: 4.533333, value: 0.9568}, {at: 4.55, value: 0.9758}, {at: 4.566667, value: 0.9876}, {at: 4.583333, value: 0.9942}, {at: 4.6, value: 0.9977}, {at: 4.633333, value: 1}, {at: 5.016667, value: 1}, {at: 12.483333, value: 1}]}
      x={[{at: 0, value: 926.6}, {at: 0.933333, value: 926.6}, {at: 0.966667, value: 926.64}, {at: 0.983333, value: 926.89}, {at: 1, value: 927.53}, {at: 1.016667, value: 928.76}, {at: 1.033333, value: 930.77}, {at: 1.05, value: 933.75}, {at: 1.066667, value: 937.89}, {at: 1.083333, value: 943.39}, {at: 1.1, value: 950.42}, {at: 1.116667, value: 959.19}, {at: 1.133333, value: 969.89}, {at: 1.15, value: 982.7}, {at: 1.166667, value: 997.81}, {at: 1.183333, value: 1015.43}, {at: 1.2, value: 1035.73}, {at: 1.216667, value: 1058.91}, {at: 1.233333, value: 1084.25}, {at: 1.25, value: 1107.19}, {at: 1.266667, value: 1127.27}, {at: 1.283333, value: 1144.68}, {at: 1.3, value: 1159.61}, {at: 1.316667, value: 1172.24}, {at: 1.333333, value: 1182.78}, {at: 1.35, value: 1191.4}, {at: 1.366667, value: 1198.31}, {at: 1.383333, value: 1203.68}, {at: 1.4, value: 1207.73}, {at: 1.416667, value: 1210.62}, {at: 1.433333, value: 1212.56}, {at: 1.45, value: 1213.74}, {at: 1.466667, value: 1214.35}, {at: 1.483333, value: 1214.57}, {at: 1.5, value: 1214.6}, {at: 1.55, value: 1214.6}, {at: 1.566667, value: 1214.59}, {at: 1.583333, value: 1214.34}, {at: 1.6, value: 1213.27}, {at: 1.616667, value: 1210.81}, {at: 1.633333, value: 1206.38}, {at: 1.65, value: 1199.41}, {at: 1.666667, value: 1189.32}, {at: 1.683333, value: 1175.68}, {at: 1.7, value: 1163.43}, {at: 1.716667, value: 1154.66}, {at: 1.733333, value: 1148.77}, {at: 1.75, value: 1145.2}, {at: 1.766667, value: 1143.37}, {at: 1.783333, value: 1142.7}, {at: 1.8, value: 1142.6}, {at: 2.6, value: 1142.6}, {at: 2.616667, value: 1142.63}, {at: 2.633333, value: 1142.83}, {at: 2.65, value: 1143.39}, {at: 2.666667, value: 1144.48}, {at: 2.683333, value: 1146.27}, {at: 2.7, value: 1148.94}, {at: 2.716667, value: 1152.67}, {at: 2.733333, value: 1157.64}, {at: 2.75, value: 1164.01}, {at: 2.766667, value: 1171.97}, {at: 2.783333, value: 1181.69}, {at: 2.816667, value: 1205.01}, {at: 2.833333, value: 1214.73}, {at: 2.85, value: 1222.69}, {at: 2.866667, value: 1229.06}, {at: 2.883333, value: 1234.03}, {at: 2.9, value: 1237.76}, {at: 2.916667, value: 1240.43}, {at: 2.933333, value: 1242.22}, {at: 2.95, value: 1243.31}, {at: 2.966667, value: 1243.87}, {at: 2.983333, value: 1244.07}, {at: 3, value: 1244.1}, {at: 3.083333, value: 1244.1}, {at: 3.1, value: 1244.08}, {at: 3.116667, value: 1243.89}, {at: 3.133333, value: 1243.32}, {at: 3.15, value: 1242.15}, {at: 3.166667, value: 1240.17}, {at: 3.183333, value: 1237.16}, {at: 3.2, value: 1232.92}, {at: 3.216667, value: 1227.22}, {at: 3.233333, value: 1219.87}, {at: 3.25, value: 1210.63}, {at: 3.266667, value: 1199.66}, {at: 3.283333, value: 1190.02}, {at: 3.3, value: 1182.31}, {at: 3.316667, value: 1176.3}, {at: 3.333333, value: 1171.78}, {at: 3.35, value: 1168.54}, {at: 3.366667, value: 1166.38}, {at: 3.383333, value: 1165.06}, {at: 3.4, value: 1164.38}, {at: 3.416667, value: 1164.14}, {at: 3.433333, value: 1164.1}, {at: 3.55, value: 1164.1}, {at: 3.583333, value: 1164.06}, {at: 3.616667, value: 1163.81}, {at: 3.633333, value: 1163.53}, {at: 3.65, value: 1163.11}, {at: 3.666667, value: 1162.53}, {at: 3.683333, value: 1161.76}, {at: 3.7, value: 1160.77}, {at: 3.716667, value: 1159.53}, {at: 3.733333, value: 1158.01}, {at: 3.766667, value: 1154.39}, {at: 3.783333, value: 1152.87}, {at: 3.8, value: 1151.63}, {at: 3.816667, value: 1150.64}, {at: 3.833333, value: 1149.87}, {at: 3.85, value: 1149.29}, {at: 3.866667, value: 1148.87}, {at: 3.883333, value: 1148.59}, {at: 3.9, value: 1148.42}, {at: 3.95, value: 1148.3}, {at: 4.033333, value: 1148.3}, {at: 4.05, value: 1148.35}, {at: 4.066667, value: 1149.2}, {at: 4.083333, value: 1152.15}, {at: 4.1, value: 1158.53}, {at: 4.116667, value: 1169.64}, {at: 4.133333, value: 1186.8}, {at: 4.15, value: 1211.32}, {at: 4.166667, value: 1244.53}, {at: 4.183333, value: 1287.73}, {at: 4.2, value: 1342.25}, {at: 4.216667, value: 1409.39}, {at: 4.233333, value: 1481.38}, {at: 4.25, value: 1540.79}, {at: 4.266667, value: 1588.36}, {at: 4.283333, value: 1625.41}, {at: 4.3, value: 1653.25}, {at: 4.316667, value: 1673.2}, {at: 4.333333, value: 1686.57}, {at: 4.35, value: 1694.68}, {at: 4.366667, value: 1698.85}, {at: 4.383333, value: 1700.38}, {at: 4.4, value: 1700.6}, {at: 12.483333, value: 1700.6}]}
      y={[{at: 0, value: 1059.5}, {at: 0.933333, value: 1059.5}, {at: 0.966667, value: 1059.43}, {at: 0.983333, value: 1058.97}, {at: 1, value: 1057.79}, {at: 1.016667, value: 1055.52}, {at: 1.033333, value: 1051.82}, {at: 1.05, value: 1046.34}, {at: 1.066667, value: 1038.72}, {at: 1.083333, value: 1028.61}, {at: 1.1, value: 1015.66}, {at: 1.116667, value: 999.52}, {at: 1.133333, value: 979.84}, {at: 1.15, value: 956.26}, {at: 1.166667, value: 928.44}, {at: 1.183333, value: 896.03}, {at: 1.2, value: 858.67}, {at: 1.216667, value: 816}, {at: 1.233333, value: 769.39}, {at: 1.25, value: 727.16}, {at: 1.266667, value: 690.2}, {at: 1.283333, value: 658.17}, {at: 1.3, value: 630.7}, {at: 1.316667, value: 607.45}, {at: 1.333333, value: 588.07}, {at: 1.35, value: 572.19}, {at: 1.366667, value: 559.49}, {at: 1.383333, value: 549.59}, {at: 1.4, value: 542.15}, {at: 1.416667, value: 536.82}, {at: 1.433333, value: 533.25}, {at: 1.45, value: 531.08}, {at: 1.466667, value: 529.97}, {at: 1.483333, value: 529.56}, {at: 1.5, value: 529.5}, {at: 1.55, value: 529.5}, {at: 1.566667, value: 529.51}, {at: 1.583333, value: 529.84}, {at: 1.6, value: 531.2}, {at: 1.616667, value: 534.34}, {at: 1.633333, value: 540}, {at: 1.65, value: 548.91}, {at: 1.666667, value: 561.81}, {at: 1.683333, value: 579.23}, {at: 1.7, value: 594.88}, {at: 1.716667, value: 606.09}, {at: 1.733333, value: 613.61}, {at: 1.75, value: 618.17}, {at: 1.766667, value: 620.51}, {at: 1.783333, value: 621.38}, {at: 1.8, value: 621.5}, {at: 2.6, value: 621.5}, {at: 2.616667, value: 621.53}, {at: 2.633333, value: 621.72}, {at: 2.65, value: 622.23}, {at: 2.666667, value: 623.24}, {at: 2.683333, value: 624.9}, {at: 2.7, value: 627.38}, {at: 2.716667, value: 630.83}, {at: 2.733333, value: 635.43}, {at: 2.75, value: 641.33}, {at: 2.766667, value: 648.7}, {at: 2.783333, value: 657.7}, {at: 2.816667, value: 679.3}, {at: 2.833333, value: 688.3}, {at: 2.85, value: 695.67}, {at: 2.866667, value: 701.57}, {at: 2.883333, value: 706.17}, {at: 2.9, value: 709.63}, {at: 2.916667, value: 712.1}, {at: 2.933333, value: 713.76}, {at: 2.95, value: 714.77}, {at: 2.966667, value: 715.28}, {at: 2.983333, value: 715.47}, {at: 3, value: 715.5}, {at: 3.55, value: 715.5}, {at: 3.566667, value: 715.52}, {at: 3.583333, value: 715.66}, {at: 3.6, value: 716.05}, {at: 3.616667, value: 716.8}, {at: 3.633333, value: 718.03}, {at: 3.65, value: 719.88}, {at: 3.666667, value: 722.45}, {at: 3.683333, value: 725.87}, {at: 3.7, value: 730.27}, {at: 3.716667, value: 735.75}, {at: 3.733333, value: 742.46}, {at: 3.766667, value: 758.54}, {at: 3.783333, value: 765.25}, {at: 3.8, value: 770.73}, {at: 3.816667, value: 775.13}, {at: 3.833333, value: 778.55}, {at: 3.85, value: 781.13}, {at: 3.866667, value: 782.97}, {at: 3.883333, value: 784.2}, {at: 3.9, value: 784.95}, {at: 3.916667, value: 785.34}, {at: 3.933333, value: 785.48}, {at: 3.95, value: 785.5}, {at: 4.033333, value: 785.5}, {at: 4.05, value: 785.48}, {at: 4.066667, value: 785.08}, {at: 4.083333, value: 783.71}, {at: 4.1, value: 780.76}, {at: 4.116667, value: 775.61}, {at: 4.133333, value: 767.66}, {at: 4.15, value: 756.29}, {at: 4.166667, value: 740.9}, {at: 4.183333, value: 720.87}, {at: 4.2, value: 695.6}, {at: 4.216667, value: 664.48}, {at: 4.233333, value: 631.11}, {at: 4.25, value: 603.57}, {at: 4.266667, value: 581.52}, {at: 4.283333, value: 564.35}, {at: 4.3, value: 551.45}, {at: 4.316667, value: 542.2}, {at: 4.333333, value: 536}, {at: 4.35, value: 532.24}, {at: 4.366667, value: 530.31}, {at: 4.383333, value: 529.6}, {at: 4.4, value: 529.5}, {at: 12.483333, value: 529.5}]}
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
      <Draw id="ptr-draw" in={[ref("path")]} />
      <Output id="ptr-out" in={ref("ptr-draw")} />
    </Layer>
    <Rect
      id="ptr-tag"
      fill="{md.sys.color.primary}"
      h={46}
      opacity={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.216667, value: 0.0982}, {at: 0.25, value: 0.2709}, {at: 0.283333, value: 0.4157}, {at: 0.316667, value: 0.5364}, {at: 0.35, value: 0.6367}, {at: 0.383333, value: 0.7194}, {at: 0.416667, value: 0.7872}, {at: 0.45, value: 0.8423}, {at: 0.483333, value: 0.8866}, {at: 0.5, value: 0.9053}, {at: 0.533333, value: 0.9366}, {at: 0.566667, value: 0.9606}, {at: 0.6, value: 0.9784}, {at: 0.633333, value: 0.9905}, {at: 0.666667, value: 0.9977}, {at: 0.7, value: 1}, {at: 12.483333, value: 1}]}
      radius={14}
      w={82}
      x={[{at: 0, value: 993.6}, {at: 0.933333, value: 993.6}, {at: 0.966667, value: 993.64}, {at: 0.983333, value: 993.89}, {at: 1, value: 994.53}, {at: 1.016667, value: 995.76}, {at: 1.033333, value: 997.77}, {at: 1.05, value: 1000.75}, {at: 1.066667, value: 1004.89}, {at: 1.083333, value: 1010.39}, {at: 1.1, value: 1017.42}, {at: 1.116667, value: 1026.19}, {at: 1.133333, value: 1036.89}, {at: 1.15, value: 1049.7}, {at: 1.166667, value: 1064.81}, {at: 1.183333, value: 1082.43}, {at: 1.2, value: 1102.73}, {at: 1.216667, value: 1125.91}, {at: 1.233333, value: 1151.25}, {at: 1.25, value: 1174.19}, {at: 1.266667, value: 1194.27}, {at: 1.283333, value: 1211.68}, {at: 1.3, value: 1226.61}, {at: 1.316667, value: 1239.24}, {at: 1.333333, value: 1249.78}, {at: 1.35, value: 1258.4}, {at: 1.366667, value: 1265.31}, {at: 1.383333, value: 1270.68}, {at: 1.4, value: 1274.73}, {at: 1.416667, value: 1277.62}, {at: 1.433333, value: 1279.56}, {at: 1.45, value: 1280.74}, {at: 1.466667, value: 1281.35}, {at: 1.483333, value: 1281.57}, {at: 1.5, value: 1281.6}, {at: 1.55, value: 1281.6}, {at: 1.566667, value: 1281.59}, {at: 1.583333, value: 1281.34}, {at: 1.6, value: 1280.27}, {at: 1.616667, value: 1277.81}, {at: 1.633333, value: 1273.38}, {at: 1.65, value: 1266.41}, {at: 1.666667, value: 1256.32}, {at: 1.683333, value: 1242.68}, {at: 1.7, value: 1230.43}, {at: 1.716667, value: 1221.66}, {at: 1.733333, value: 1215.77}, {at: 1.75, value: 1212.2}, {at: 1.766667, value: 1210.37}, {at: 1.783333, value: 1209.7}, {at: 1.8, value: 1209.6}, {at: 2.6, value: 1209.6}, {at: 2.616667, value: 1209.63}, {at: 2.633333, value: 1209.83}, {at: 2.65, value: 1210.39}, {at: 2.666667, value: 1211.48}, {at: 2.683333, value: 1213.27}, {at: 2.7, value: 1215.94}, {at: 2.716667, value: 1219.67}, {at: 2.733333, value: 1224.64}, {at: 2.75, value: 1231.01}, {at: 2.766667, value: 1238.97}, {at: 2.783333, value: 1248.69}, {at: 2.816667, value: 1272.01}, {at: 2.833333, value: 1281.73}, {at: 2.85, value: 1289.69}, {at: 2.866667, value: 1296.06}, {at: 2.883333, value: 1301.03}, {at: 2.9, value: 1304.76}, {at: 2.916667, value: 1307.43}, {at: 2.933333, value: 1309.22}, {at: 2.95, value: 1310.31}, {at: 2.966667, value: 1310.87}, {at: 2.983333, value: 1311.07}, {at: 3, value: 1311.1}, {at: 3.083333, value: 1311.1}, {at: 3.1, value: 1311.08}, {at: 3.116667, value: 1310.89}, {at: 3.133333, value: 1310.32}, {at: 3.15, value: 1309.15}, {at: 3.166667, value: 1307.17}, {at: 3.183333, value: 1304.16}, {at: 3.2, value: 1299.92}, {at: 3.216667, value: 1294.22}, {at: 3.233333, value: 1286.87}, {at: 3.25, value: 1277.63}, {at: 3.266667, value: 1266.66}, {at: 3.283333, value: 1257.02}, {at: 3.3, value: 1249.31}, {at: 3.316667, value: 1243.3}, {at: 3.333333, value: 1238.78}, {at: 3.35, value: 1235.54}, {at: 3.366667, value: 1233.38}, {at: 3.383333, value: 1232.06}, {at: 3.4, value: 1231.38}, {at: 3.416667, value: 1231.14}, {at: 3.433333, value: 1231.1}, {at: 3.55, value: 1231.1}, {at: 3.583333, value: 1231.06}, {at: 3.616667, value: 1230.81}, {at: 3.633333, value: 1230.53}, {at: 3.65, value: 1230.11}, {at: 3.666667, value: 1229.53}, {at: 3.683333, value: 1228.76}, {at: 3.7, value: 1227.77}, {at: 3.716667, value: 1226.53}, {at: 3.733333, value: 1225.01}, {at: 3.766667, value: 1221.39}, {at: 3.783333, value: 1219.87}, {at: 3.8, value: 1218.63}, {at: 3.816667, value: 1217.64}, {at: 3.833333, value: 1216.87}, {at: 3.85, value: 1216.29}, {at: 3.866667, value: 1215.87}, {at: 3.883333, value: 1215.59}, {at: 3.9, value: 1215.42}, {at: 3.95, value: 1215.3}, {at: 4.033333, value: 1215.3}, {at: 4.05, value: 1215.35}, {at: 4.066667, value: 1216.2}, {at: 4.083333, value: 1219.15}, {at: 4.1, value: 1225.53}, {at: 4.116667, value: 1236.64}, {at: 4.133333, value: 1253.8}, {at: 4.15, value: 1278.32}, {at: 4.166667, value: 1311.53}, {at: 4.183333, value: 1354.73}, {at: 4.2, value: 1409.25}, {at: 4.216667, value: 1476.39}, {at: 4.233333, value: 1548.38}, {at: 4.25, value: 1607.79}, {at: 4.266667, value: 1655.36}, {at: 4.283333, value: 1692.41}, {at: 4.3, value: 1720.25}, {at: 4.316667, value: 1740.2}, {at: 4.333333, value: 1753.57}, {at: 4.35, value: 1761.68}, {at: 4.366667, value: 1765.85}, {at: 4.383333, value: 1767.38}, {at: 4.4, value: 1767.6}, {at: 12.483333, value: 1767.6}]}
      y={[{at: 0, value: 1117.5}, {at: 0.933333, value: 1117.5}, {at: 0.966667, value: 1117.43}, {at: 0.983333, value: 1116.97}, {at: 1, value: 1115.79}, {at: 1.016667, value: 1113.52}, {at: 1.033333, value: 1109.82}, {at: 1.05, value: 1104.34}, {at: 1.066667, value: 1096.72}, {at: 1.083333, value: 1086.61}, {at: 1.1, value: 1073.66}, {at: 1.116667, value: 1057.52}, {at: 1.133333, value: 1037.84}, {at: 1.15, value: 1014.26}, {at: 1.166667, value: 986.44}, {at: 1.183333, value: 954.03}, {at: 1.2, value: 916.67}, {at: 1.216667, value: 874}, {at: 1.233333, value: 827.39}, {at: 1.25, value: 785.16}, {at: 1.266667, value: 748.2}, {at: 1.283333, value: 716.17}, {at: 1.3, value: 688.7}, {at: 1.316667, value: 665.45}, {at: 1.333333, value: 646.07}, {at: 1.35, value: 630.19}, {at: 1.366667, value: 617.49}, {at: 1.383333, value: 607.59}, {at: 1.4, value: 600.15}, {at: 1.416667, value: 594.82}, {at: 1.433333, value: 591.25}, {at: 1.45, value: 589.08}, {at: 1.466667, value: 587.97}, {at: 1.483333, value: 587.56}, {at: 1.5, value: 587.5}, {at: 1.55, value: 587.5}, {at: 1.566667, value: 587.51}, {at: 1.583333, value: 587.84}, {at: 1.6, value: 589.2}, {at: 1.616667, value: 592.34}, {at: 1.633333, value: 598}, {at: 1.65, value: 606.91}, {at: 1.666667, value: 619.81}, {at: 1.683333, value: 637.23}, {at: 1.7, value: 652.88}, {at: 1.716667, value: 664.09}, {at: 1.733333, value: 671.61}, {at: 1.75, value: 676.17}, {at: 1.766667, value: 678.51}, {at: 1.783333, value: 679.38}, {at: 1.8, value: 679.5}, {at: 2.6, value: 679.5}, {at: 2.616667, value: 679.53}, {at: 2.633333, value: 679.72}, {at: 2.65, value: 680.23}, {at: 2.666667, value: 681.24}, {at: 2.683333, value: 682.9}, {at: 2.7, value: 685.38}, {at: 2.716667, value: 688.83}, {at: 2.733333, value: 693.43}, {at: 2.75, value: 699.33}, {at: 2.766667, value: 706.7}, {at: 2.783333, value: 715.7}, {at: 2.816667, value: 737.3}, {at: 2.833333, value: 746.3}, {at: 2.85, value: 753.67}, {at: 2.866667, value: 759.57}, {at: 2.883333, value: 764.17}, {at: 2.9, value: 767.63}, {at: 2.916667, value: 770.1}, {at: 2.933333, value: 771.76}, {at: 2.95, value: 772.77}, {at: 2.966667, value: 773.28}, {at: 2.983333, value: 773.47}, {at: 3, value: 773.5}, {at: 3.55, value: 773.5}, {at: 3.566667, value: 773.52}, {at: 3.583333, value: 773.66}, {at: 3.6, value: 774.05}, {at: 3.616667, value: 774.8}, {at: 3.633333, value: 776.03}, {at: 3.65, value: 777.88}, {at: 3.666667, value: 780.45}, {at: 3.683333, value: 783.87}, {at: 3.7, value: 788.27}, {at: 3.716667, value: 793.75}, {at: 3.733333, value: 800.46}, {at: 3.766667, value: 816.54}, {at: 3.783333, value: 823.25}, {at: 3.8, value: 828.73}, {at: 3.816667, value: 833.13}, {at: 3.833333, value: 836.55}, {at: 3.85, value: 839.13}, {at: 3.866667, value: 840.97}, {at: 3.883333, value: 842.2}, {at: 3.9, value: 842.95}, {at: 3.916667, value: 843.34}, {at: 3.933333, value: 843.48}, {at: 3.95, value: 843.5}, {at: 4.033333, value: 843.5}, {at: 4.05, value: 843.48}, {at: 4.066667, value: 843.08}, {at: 4.083333, value: 841.71}, {at: 4.1, value: 838.76}, {at: 4.116667, value: 833.61}, {at: 4.133333, value: 825.66}, {at: 4.15, value: 814.29}, {at: 4.166667, value: 798.9}, {at: 4.183333, value: 778.87}, {at: 4.2, value: 753.6}, {at: 4.216667, value: 722.48}, {at: 4.233333, value: 689.11}, {at: 4.25, value: 661.57}, {at: 4.266667, value: 639.52}, {at: 4.283333, value: 622.35}, {at: 4.3, value: 609.45}, {at: 4.316667, value: 600.2}, {at: 4.333333, value: 594}, {at: 4.35, value: 590.24}, {at: 4.366667, value: 588.31}, {at: 4.383333, value: 587.6}, {at: 4.4, value: 587.5}, {at: 12.483333, value: 587.5}]}
    />
    <Text
      id="ptr-tagt"
      align="center"
      color="{md.sys.color.on-primary}"
      font="flex"
      opacity={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.216667, value: 0.0656}, {at: 0.25, value: 0.19}, {at: 0.283333, value: 0.3056}, {at: 0.316667, value: 0.4122}, {at: 0.35, value: 0.51}, {at: 0.383333, value: 0.5989}, {at: 0.416667, value: 0.6789}, {at: 0.45, value: 0.75}, {at: 0.483333, value: 0.8122}, {at: 0.5, value: 0.84}, {at: 0.533333, value: 0.8889}, {at: 0.566667, value: 0.9289}, {at: 0.6, value: 0.96}, {at: 0.633333, value: 0.9822}, {at: 0.666667, value: 0.9956}, {at: 0.7, value: 1}, {at: 12.483333, value: 1}]}
      size={28}
      text="You"
      weight={600}
      x={[{at: 0, value: 993.6}, {at: 0.933333, value: 993.6}, {at: 0.966667, value: 993.64}, {at: 0.983333, value: 993.89}, {at: 1, value: 994.53}, {at: 1.016667, value: 995.76}, {at: 1.033333, value: 997.77}, {at: 1.05, value: 1000.75}, {at: 1.066667, value: 1004.89}, {at: 1.083333, value: 1010.39}, {at: 1.1, value: 1017.42}, {at: 1.116667, value: 1026.19}, {at: 1.133333, value: 1036.89}, {at: 1.15, value: 1049.7}, {at: 1.166667, value: 1064.81}, {at: 1.183333, value: 1082.43}, {at: 1.2, value: 1102.73}, {at: 1.216667, value: 1125.91}, {at: 1.233333, value: 1151.25}, {at: 1.25, value: 1174.19}, {at: 1.266667, value: 1194.27}, {at: 1.283333, value: 1211.68}, {at: 1.3, value: 1226.61}, {at: 1.316667, value: 1239.24}, {at: 1.333333, value: 1249.78}, {at: 1.35, value: 1258.4}, {at: 1.366667, value: 1265.31}, {at: 1.383333, value: 1270.68}, {at: 1.4, value: 1274.73}, {at: 1.416667, value: 1277.62}, {at: 1.433333, value: 1279.56}, {at: 1.45, value: 1280.74}, {at: 1.466667, value: 1281.35}, {at: 1.483333, value: 1281.57}, {at: 1.5, value: 1281.6}, {at: 1.55, value: 1281.6}, {at: 1.566667, value: 1281.59}, {at: 1.583333, value: 1281.34}, {at: 1.6, value: 1280.27}, {at: 1.616667, value: 1277.81}, {at: 1.633333, value: 1273.38}, {at: 1.65, value: 1266.41}, {at: 1.666667, value: 1256.32}, {at: 1.683333, value: 1242.68}, {at: 1.7, value: 1230.43}, {at: 1.716667, value: 1221.66}, {at: 1.733333, value: 1215.77}, {at: 1.75, value: 1212.2}, {at: 1.766667, value: 1210.37}, {at: 1.783333, value: 1209.7}, {at: 1.8, value: 1209.6}, {at: 2.6, value: 1209.6}, {at: 2.616667, value: 1209.63}, {at: 2.633333, value: 1209.83}, {at: 2.65, value: 1210.39}, {at: 2.666667, value: 1211.48}, {at: 2.683333, value: 1213.27}, {at: 2.7, value: 1215.94}, {at: 2.716667, value: 1219.67}, {at: 2.733333, value: 1224.64}, {at: 2.75, value: 1231.01}, {at: 2.766667, value: 1238.97}, {at: 2.783333, value: 1248.69}, {at: 2.816667, value: 1272.01}, {at: 2.833333, value: 1281.73}, {at: 2.85, value: 1289.69}, {at: 2.866667, value: 1296.06}, {at: 2.883333, value: 1301.03}, {at: 2.9, value: 1304.76}, {at: 2.916667, value: 1307.43}, {at: 2.933333, value: 1309.22}, {at: 2.95, value: 1310.31}, {at: 2.966667, value: 1310.87}, {at: 2.983333, value: 1311.07}, {at: 3, value: 1311.1}, {at: 3.083333, value: 1311.1}, {at: 3.1, value: 1311.08}, {at: 3.116667, value: 1310.89}, {at: 3.133333, value: 1310.32}, {at: 3.15, value: 1309.15}, {at: 3.166667, value: 1307.17}, {at: 3.183333, value: 1304.16}, {at: 3.2, value: 1299.92}, {at: 3.216667, value: 1294.22}, {at: 3.233333, value: 1286.87}, {at: 3.25, value: 1277.63}, {at: 3.266667, value: 1266.66}, {at: 3.283333, value: 1257.02}, {at: 3.3, value: 1249.31}, {at: 3.316667, value: 1243.3}, {at: 3.333333, value: 1238.78}, {at: 3.35, value: 1235.54}, {at: 3.366667, value: 1233.38}, {at: 3.383333, value: 1232.06}, {at: 3.4, value: 1231.38}, {at: 3.416667, value: 1231.14}, {at: 3.433333, value: 1231.1}, {at: 3.55, value: 1231.1}, {at: 3.583333, value: 1231.06}, {at: 3.616667, value: 1230.81}, {at: 3.633333, value: 1230.53}, {at: 3.65, value: 1230.11}, {at: 3.666667, value: 1229.53}, {at: 3.683333, value: 1228.76}, {at: 3.7, value: 1227.77}, {at: 3.716667, value: 1226.53}, {at: 3.733333, value: 1225.01}, {at: 3.766667, value: 1221.39}, {at: 3.783333, value: 1219.87}, {at: 3.8, value: 1218.63}, {at: 3.816667, value: 1217.64}, {at: 3.833333, value: 1216.87}, {at: 3.85, value: 1216.29}, {at: 3.866667, value: 1215.87}, {at: 3.883333, value: 1215.59}, {at: 3.9, value: 1215.42}, {at: 3.95, value: 1215.3}, {at: 4.033333, value: 1215.3}, {at: 4.05, value: 1215.35}, {at: 4.066667, value: 1216.2}, {at: 4.083333, value: 1219.15}, {at: 4.1, value: 1225.53}, {at: 4.116667, value: 1236.64}, {at: 4.133333, value: 1253.8}, {at: 4.15, value: 1278.32}, {at: 4.166667, value: 1311.53}, {at: 4.183333, value: 1354.73}, {at: 4.2, value: 1409.25}, {at: 4.216667, value: 1476.39}, {at: 4.233333, value: 1548.38}, {at: 4.25, value: 1607.79}, {at: 4.266667, value: 1655.36}, {at: 4.283333, value: 1692.41}, {at: 4.3, value: 1720.25}, {at: 4.316667, value: 1740.2}, {at: 4.333333, value: 1753.57}, {at: 4.35, value: 1761.68}, {at: 4.366667, value: 1765.85}, {at: 4.383333, value: 1767.38}, {at: 4.4, value: 1767.6}, {at: 12.483333, value: 1767.6}]}
      y={[{at: 0, value: 1117.5}, {at: 0.933333, value: 1117.5}, {at: 0.966667, value: 1117.43}, {at: 0.983333, value: 1116.97}, {at: 1, value: 1115.79}, {at: 1.016667, value: 1113.52}, {at: 1.033333, value: 1109.82}, {at: 1.05, value: 1104.34}, {at: 1.066667, value: 1096.72}, {at: 1.083333, value: 1086.61}, {at: 1.1, value: 1073.66}, {at: 1.116667, value: 1057.52}, {at: 1.133333, value: 1037.84}, {at: 1.15, value: 1014.26}, {at: 1.166667, value: 986.44}, {at: 1.183333, value: 954.03}, {at: 1.2, value: 916.67}, {at: 1.216667, value: 874}, {at: 1.233333, value: 827.39}, {at: 1.25, value: 785.16}, {at: 1.266667, value: 748.2}, {at: 1.283333, value: 716.17}, {at: 1.3, value: 688.7}, {at: 1.316667, value: 665.45}, {at: 1.333333, value: 646.07}, {at: 1.35, value: 630.19}, {at: 1.366667, value: 617.49}, {at: 1.383333, value: 607.59}, {at: 1.4, value: 600.15}, {at: 1.416667, value: 594.82}, {at: 1.433333, value: 591.25}, {at: 1.45, value: 589.08}, {at: 1.466667, value: 587.97}, {at: 1.483333, value: 587.56}, {at: 1.5, value: 587.5}, {at: 1.55, value: 587.5}, {at: 1.566667, value: 587.51}, {at: 1.583333, value: 587.84}, {at: 1.6, value: 589.2}, {at: 1.616667, value: 592.34}, {at: 1.633333, value: 598}, {at: 1.65, value: 606.91}, {at: 1.666667, value: 619.81}, {at: 1.683333, value: 637.23}, {at: 1.7, value: 652.88}, {at: 1.716667, value: 664.09}, {at: 1.733333, value: 671.61}, {at: 1.75, value: 676.17}, {at: 1.766667, value: 678.51}, {at: 1.783333, value: 679.38}, {at: 1.8, value: 679.5}, {at: 2.6, value: 679.5}, {at: 2.616667, value: 679.53}, {at: 2.633333, value: 679.72}, {at: 2.65, value: 680.23}, {at: 2.666667, value: 681.24}, {at: 2.683333, value: 682.9}, {at: 2.7, value: 685.38}, {at: 2.716667, value: 688.83}, {at: 2.733333, value: 693.43}, {at: 2.75, value: 699.33}, {at: 2.766667, value: 706.7}, {at: 2.783333, value: 715.7}, {at: 2.816667, value: 737.3}, {at: 2.833333, value: 746.3}, {at: 2.85, value: 753.67}, {at: 2.866667, value: 759.57}, {at: 2.883333, value: 764.17}, {at: 2.9, value: 767.63}, {at: 2.916667, value: 770.1}, {at: 2.933333, value: 771.76}, {at: 2.95, value: 772.77}, {at: 2.966667, value: 773.28}, {at: 2.983333, value: 773.47}, {at: 3, value: 773.5}, {at: 3.55, value: 773.5}, {at: 3.566667, value: 773.52}, {at: 3.583333, value: 773.66}, {at: 3.6, value: 774.05}, {at: 3.616667, value: 774.8}, {at: 3.633333, value: 776.03}, {at: 3.65, value: 777.88}, {at: 3.666667, value: 780.45}, {at: 3.683333, value: 783.87}, {at: 3.7, value: 788.27}, {at: 3.716667, value: 793.75}, {at: 3.733333, value: 800.46}, {at: 3.766667, value: 816.54}, {at: 3.783333, value: 823.25}, {at: 3.8, value: 828.73}, {at: 3.816667, value: 833.13}, {at: 3.833333, value: 836.55}, {at: 3.85, value: 839.13}, {at: 3.866667, value: 840.97}, {at: 3.883333, value: 842.2}, {at: 3.9, value: 842.95}, {at: 3.916667, value: 843.34}, {at: 3.933333, value: 843.48}, {at: 3.95, value: 843.5}, {at: 4.033333, value: 843.5}, {at: 4.05, value: 843.48}, {at: 4.066667, value: 843.08}, {at: 4.083333, value: 841.71}, {at: 4.1, value: 838.76}, {at: 4.116667, value: 833.61}, {at: 4.133333, value: 825.66}, {at: 4.15, value: 814.29}, {at: 4.166667, value: 798.9}, {at: 4.183333, value: 778.87}, {at: 4.2, value: 753.6}, {at: 4.216667, value: 722.48}, {at: 4.233333, value: 689.11}, {at: 4.25, value: 661.57}, {at: 4.266667, value: 639.52}, {at: 4.283333, value: 622.35}, {at: 4.3, value: 609.45}, {at: 4.316667, value: 600.2}, {at: 4.333333, value: 594}, {at: 4.35, value: 590.24}, {at: 4.366667, value: 588.31}, {at: 4.383333, value: 587.6}, {at: 4.4, value: 587.5}, {at: 12.483333, value: 587.5}]}
    />
  </Composition>
);
