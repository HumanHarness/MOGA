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

export const meta = {"title":"面板：反馈变规则"};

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
      text="组件 headline"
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
      text="›  场景 team  ›  整段 teaser"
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
      w={206}
      x={1159}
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
      text="只看这个"
      weight={500}
      x={1178}
      y={[{at: 5, value: 400}, {at: 5.4, value: 424, ease: "inOutCubic"}]}
    />
    <Rect
      id="fb-b1"
      fill="{md.sys.color.surface-container-high}"
      h={64}
      opacity={[{at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      radius={9999}
      scale={[{at: 0.983333, value: 0}, {at: 1.583333, value: 1, ease: "outBack(1.4)"}]}
      w={232}
      x={1628}
      y={[{at: 5, value: 400}, {at: 5.4, value: 424, ease: "inOutCubic"}]}
    />
    <Layer
      id="fb-b1i"
      opacity={[{at: 0.983333, value: 0}, {at: 1.483333, value: 1, ease: "out(2)"}, {at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      x={1554}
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
      text="引用到对话"
      weight={500}
      x={1647}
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
      text="说说哪里好、哪里不好"
      w={300}
      weight={400}
      x={1230}
      y={[{at: 5, value: 582}, {at: 5.4, value: 606, ease: "inOutCubic"}]}
    />
    <Text
      id="fb-fn"
      align="left"
      caret={[{at: 0, value: 1}, {at: 0.483333, value: 1}, {at: 0.5, value: 0}, {at: 0.983333, value: 0}, {at: 1, value: 1}, {at: 1.483333, value: 1}, {at: 1.5, value: 0}, {at: 1.9, value: 0}, {at: 1.916667, value: 1}, {at: 2.566667, value: 1}, {at: 2.583333, value: 0}, {at: 2.983333, value: 0}, {at: 3, value: 1}, {at: 3.483333, value: 1}, {at: 3.5, value: 0}, {at: 3.983333, value: 0}, {at: 4, value: 1}, {at: 4.483333, value: 1}, {at: 4.5, value: 0}, {at: 4.983333, value: 0}, {at: 5, value: 1}, {at: 5.483333, value: 1}, {at: 5.5, value: 0}, {at: 5.983333, value: 0}, {at: 6, value: 1}, {at: 6.483333, value: 1}, {at: 6.5, value: 0}, {at: 6.983333, value: 0}, {at: 7, value: 1}, {at: 7.483333, value: 1}, {at: 7.5, value: 0}, {at: 7.983333, value: 0}, {at: 8, value: 1}, {at: 8.483333, value: 1}, {at: 8.5, value: 0}, {at: 8.983333, value: 0}, {at: 9, value: 1}, {at: 9.483333, value: 1}, {at: 9.5, value: 0}, {at: 9.983333, value: 0}, {at: 10, value: 1}, {at: 10.483333, value: 1}, {at: 10.5, value: 0}, {at: 10.983333, value: 0}, {at: 11, value: 1}, {at: 11.483333, value: 1}, {at: 11.5, value: 0}, {at: 11.983333, value: 0}, {at: 12, value: 1}, {at: 12.483333, value: 1}]}
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 1.8, value: 0}, {at: 1.83, value: 1}, {at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      size={28}
      text="标题挤成了两行"
      typed={[{at: 0, value: 0}, {at: 1.9, value: 0}, {at: 1.95, value: 1}, {at: 2.016667, value: 1}, {at: 2.033333, value: 1.1111}, {at: 2.066667, value: 1.7778}, {at: 2.083333, value: 2}, {at: 2.116667, value: 2}, {at: 2.133333, value: 2.2222}, {at: 2.166667, value: 2.8889}, {at: 2.183333, value: 3}, {at: 2.216667, value: 3}, {at: 2.266667, value: 4}, {at: 2.35, value: 4}, {at: 2.366667, value: 4.1111}, {at: 2.4, value: 4.7778}, {at: 2.416667, value: 5}, {at: 2.45, value: 5}, {at: 2.466667, value: 5.2222}, {at: 2.5, value: 5.8889}, {at: 2.516667, value: 6}, {at: 2.55, value: 6}, {at: 2.6, value: 7}, {at: 12.483333, value: 7}]}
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
      text="记下"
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
      w={[{at: 0, value: 110}, {at: 3.033333, value: 110}, {at: 3.05, value: 114.7}, {at: 3.066667, value: 125.76}, {at: 3.083333, value: 139.7}, {at: 3.1, value: 154.21}, {at: 3.116667, value: 167.89}, {at: 3.133333, value: 179.94}, {at: 3.15, value: 190.05}, {at: 3.166667, value: 198.18}, {at: 3.183333, value: 204.47}, {at: 3.2, value: 209.15}, {at: 3.216667, value: 212.49}, {at: 3.233333, value: 214.76}, {at: 3.25, value: 216.22}, {at: 3.266667, value: 217.06}, {at: 3.283333, value: 217.48}, {at: 3.3, value: 217.61}, {at: 3.316667, value: 217.55}, {at: 3.4, value: 216.57}, {at: 3.433333, value: 216.28}, {at: 3.466667, value: 216.11}, {at: 3.533333, value: 215.98}, {at: 3.733333, value: 216}, {at: 3.75, value: 212.81}, {at: 3.766667, value: 205.3}, {at: 3.783333, value: 195.83}, {at: 3.8, value: 185.97}, {at: 3.816667, value: 176.68}, {at: 3.833333, value: 168.49}, {at: 3.85, value: 161.62}, {at: 3.866667, value: 156.1}, {at: 3.883333, value: 151.83}, {at: 3.9, value: 148.65}, {at: 3.916667, value: 146.38}, {at: 3.933333, value: 144.84}, {at: 3.95, value: 143.85}, {at: 3.966667, value: 143.28}, {at: 3.983333, value: 143}, {at: 4, value: 142.91}, {at: 4.033333, value: 143.06}, {at: 4.116667, value: 143.72}, {at: 4.2, value: 143.99}, {at: 5.066667, value: 144}, {at: 5.083333, value: 144}, {at: 5.283333, value: 144}, {at: 12.483333, value: 144}]}
      x={[{at: 3.033333, value: 1179}, {at: 3.470333, value: 1232, spring: "{md.sys.motion.spring.expressive.spatial.default}"}, {at: 3.733333, value: 1232}, {at: 4.170333, value: 1196, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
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
      text="可读性"
      weight={500}
      x={1179}
      y={[{at: 5, value: 676}, {at: 5.4, value: 700, ease: "inOutCubic"}]}
    />
    <Rect
      id="fb-dr1d"
      fill="{md.sys.color.primary}"
      h={56}
      opacity={[{at: 3.033333, value: 0}, {at: 3.183333, value: 1, spring: "{md.sys.motion.spring.standard.effects.fast}"}, {at: 3.733333, value: 1}, {at: 3.883333, value: 0, spring: "{md.sys.motion.spring.standard.effects.fast}"}, {at: 5, value: 0}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      radius={16}
      scale={[{at: 1.333333, value: 0}, {at: 1.933333, value: 1, ease: "outBack(1.4)"}]}
      w={[{at: 0, value: 110}, {at: 3.033333, value: 110}, {at: 3.05, value: 114.7}, {at: 3.066667, value: 125.76}, {at: 3.083333, value: 139.7}, {at: 3.1, value: 154.21}, {at: 3.116667, value: 167.89}, {at: 3.133333, value: 179.94}, {at: 3.15, value: 190.05}, {at: 3.166667, value: 198.18}, {at: 3.183333, value: 204.47}, {at: 3.2, value: 209.15}, {at: 3.216667, value: 212.49}, {at: 3.233333, value: 214.76}, {at: 3.25, value: 216.22}, {at: 3.266667, value: 217.06}, {at: 3.283333, value: 217.48}, {at: 3.3, value: 217.61}, {at: 3.316667, value: 217.55}, {at: 3.4, value: 216.57}, {at: 3.433333, value: 216.28}, {at: 3.466667, value: 216.11}, {at: 3.533333, value: 215.98}, {at: 3.733333, value: 216}, {at: 3.75, value: 212.81}, {at: 3.766667, value: 205.3}, {at: 3.783333, value: 195.83}, {at: 3.8, value: 185.97}, {at: 3.816667, value: 176.68}, {at: 3.833333, value: 168.49}, {at: 3.85, value: 161.62}, {at: 3.866667, value: 156.1}, {at: 3.883333, value: 151.83}, {at: 3.9, value: 148.65}, {at: 3.916667, value: 146.38}, {at: 3.933333, value: 144.84}, {at: 3.95, value: 143.85}, {at: 3.966667, value: 143.28}, {at: 3.983333, value: 143}, {at: 4, value: 142.91}, {at: 4.033333, value: 143.06}, {at: 4.116667, value: 143.72}, {at: 4.2, value: 143.99}, {at: 5.066667, value: 144}, {at: 5.083333, value: 144}, {at: 5.283333, value: 144}, {at: 12.483333, value: 144}]}
      x={[{at: 3.033333, value: 1179}, {at: 3.470333, value: 1232, spring: "{md.sys.motion.spring.expressive.spatial.default}"}, {at: 3.733333, value: 1232}, {at: 4.170333, value: 1196, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      y={[{at: 5, value: 676}, {at: 5.4, value: 700, ease: "inOutCubic"}]}
    />
    <Rect
      id="fb-dr1s"
      fill="{md.sys.color.primary-container}"
      h={56}
      opacity={[{at: 3.733333, value: 0}, {at: 3.883333, value: 1, spring: "{md.sys.motion.spring.standard.effects.fast}"}, {at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      radius={16}
      scale={[{at: 0, value: 0}, {at: 1.333333, value: 0}, {at: 1.35, value: 0.1178}, {at: 1.366667, value: 0.227}, {at: 1.383333, value: 0.3278}, {at: 1.4, value: 0.4206}, {at: 1.416667, value: 0.5057}, {at: 1.433333, value: 0.5833}, {at: 1.45, value: 0.6539}, {at: 1.466667, value: 0.7177}, {at: 1.483333, value: 0.775}, {at: 1.5, value: 0.8261}, {at: 1.516667, value: 0.8714}, {at: 1.533333, value: 0.9111}, {at: 1.55, value: 0.9456}, {at: 1.566667, value: 0.9751}, {at: 1.583333, value: 1}, {at: 1.6, value: 1.0206}, {at: 1.616667, value: 1.0371}, {at: 1.633333, value: 1.05}, {at: 1.65, value: 1.0595}, {at: 1.666667, value: 1.0658}, {at: 1.683333, value: 1.0694}, {at: 1.7, value: 1.0706}, {at: 1.716667, value: 1.0695}, {at: 1.733333, value: 1.0667}, {at: 1.75, value: 1.0622}, {at: 1.783333, value: 1.05}, {at: 1.85, value: 1.0206}, {at: 1.883333, value: 1.0083}, {at: 1.9, value: 1.0039}, {at: 1.916667, value: 1.001}, {at: 1.933333, value: 1}, {at: 3.733333, value: 1}, {at: 3.75, value: 0.9933}, {at: 3.783333, value: 0.9703}, {at: 3.8, value: 0.9621}, {at: 3.816667, value: 0.9567}, {at: 3.833333, value: 0.9597}, {at: 3.866667, value: 0.9799}, {at: 3.883333, value: 0.9879}, {at: 3.9, value: 0.9933}, {at: 3.916667, value: 0.9965}, {at: 3.933333, value: 0.9984}, {at: 3.983333, value: 1}, {at: 4.35, value: 1}, {at: 12.483333, value: 1}]}
      w={[{at: 0, value: 110}, {at: 3.033333, value: 110}, {at: 3.05, value: 114.7}, {at: 3.066667, value: 125.76}, {at: 3.083333, value: 139.7}, {at: 3.1, value: 154.21}, {at: 3.116667, value: 167.89}, {at: 3.133333, value: 179.94}, {at: 3.15, value: 190.05}, {at: 3.166667, value: 198.18}, {at: 3.183333, value: 204.47}, {at: 3.2, value: 209.15}, {at: 3.216667, value: 212.49}, {at: 3.233333, value: 214.76}, {at: 3.25, value: 216.22}, {at: 3.266667, value: 217.06}, {at: 3.283333, value: 217.48}, {at: 3.3, value: 217.61}, {at: 3.316667, value: 217.55}, {at: 3.4, value: 216.57}, {at: 3.433333, value: 216.28}, {at: 3.466667, value: 216.11}, {at: 3.533333, value: 215.98}, {at: 3.733333, value: 216}, {at: 3.75, value: 212.81}, {at: 3.766667, value: 205.3}, {at: 3.783333, value: 195.83}, {at: 3.8, value: 185.97}, {at: 3.816667, value: 176.68}, {at: 3.833333, value: 168.49}, {at: 3.85, value: 161.62}, {at: 3.866667, value: 156.1}, {at: 3.883333, value: 151.83}, {at: 3.9, value: 148.65}, {at: 3.916667, value: 146.38}, {at: 3.933333, value: 144.84}, {at: 3.95, value: 143.85}, {at: 3.966667, value: 143.28}, {at: 3.983333, value: 143}, {at: 4, value: 142.91}, {at: 4.033333, value: 143.06}, {at: 4.116667, value: 143.72}, {at: 4.2, value: 143.99}, {at: 5.066667, value: 144}, {at: 5.083333, value: 144}, {at: 5.283333, value: 144}, {at: 12.483333, value: 144}]}
      x={[{at: 3.033333, value: 1179}, {at: 3.470333, value: 1232, spring: "{md.sys.motion.spring.expressive.spatial.default}"}, {at: 3.733333, value: 1232}, {at: 4.170333, value: 1196, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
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
      text="可读性"
      weight={500}
      x={1179}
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
      text="可读性"
      weight={500}
      x={1179}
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
      x={1235}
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
      x={1247}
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
      x={1259}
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
      x={1271}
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
      x={1283}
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
      x={1304}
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
      x={1304}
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
      x={1304}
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
      x={1240}
      y={[{at: 5, value: 676}, {at: 5.4, value: 700, ease: "inOutCubic"}]}
    />
    <Rect
      id="fb-dr2"
      fill="{md.sys.color.surface-container-highest}"
      h={56}
      opacity={[{at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      radius={16}
      scale={[{at: 1.383333, value: 0}, {at: 1.983333, value: 1, ease: "outBack(1.4)"}]}
      w={84}
      x={[{at: 0, value: 1288}, {at: 3.033333, value: 1288}, {at: 3.05, value: 1292.7}, {at: 3.066667, value: 1303.76}, {at: 3.083333, value: 1317.7}, {at: 3.1, value: 1332.21}, {at: 3.116667, value: 1345.89}, {at: 3.133333, value: 1357.94}, {at: 3.15, value: 1368.05}, {at: 3.166667, value: 1376.18}, {at: 3.183333, value: 1382.47}, {at: 3.2, value: 1387.15}, {at: 3.216667, value: 1390.49}, {at: 3.233333, value: 1392.76}, {at: 3.25, value: 1394.22}, {at: 3.266667, value: 1395.06}, {at: 3.283333, value: 1395.48}, {at: 3.3, value: 1395.61}, {at: 3.316667, value: 1395.55}, {at: 3.4, value: 1394.57}, {at: 3.433333, value: 1394.28}, {at: 3.466667, value: 1394.11}, {at: 3.533333, value: 1393.98}, {at: 3.733333, value: 1394}, {at: 3.75, value: 1390.81}, {at: 3.766667, value: 1383.3}, {at: 3.783333, value: 1373.83}, {at: 3.8, value: 1363.97}, {at: 3.816667, value: 1354.68}, {at: 3.833333, value: 1346.49}, {at: 3.85, value: 1339.62}, {at: 3.866667, value: 1334.1}, {at: 3.883333, value: 1329.83}, {at: 3.9, value: 1326.65}, {at: 3.916667, value: 1324.38}, {at: 3.933333, value: 1322.84}, {at: 3.95, value: 1321.85}, {at: 3.966667, value: 1321.28}, {at: 3.983333, value: 1321}, {at: 4, value: 1320.91}, {at: 4.033333, value: 1321.06}, {at: 4.116667, value: 1321.72}, {at: 4.2, value: 1321.99}, {at: 5.066667, value: 1322}, {at: 5.083333, value: 1322}, {at: 5.283333, value: 1322}, {at: 12.483333, value: 1322}]}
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
      text="节奏"
      weight={500}
      x={[{at: 0, value: 1288}, {at: 3.033333, value: 1288}, {at: 3.05, value: 1292.7}, {at: 3.066667, value: 1303.76}, {at: 3.083333, value: 1317.7}, {at: 3.1, value: 1332.21}, {at: 3.116667, value: 1345.89}, {at: 3.133333, value: 1357.94}, {at: 3.15, value: 1368.05}, {at: 3.166667, value: 1376.18}, {at: 3.183333, value: 1382.47}, {at: 3.2, value: 1387.15}, {at: 3.216667, value: 1390.49}, {at: 3.233333, value: 1392.76}, {at: 3.25, value: 1394.22}, {at: 3.266667, value: 1395.06}, {at: 3.283333, value: 1395.48}, {at: 3.3, value: 1395.61}, {at: 3.316667, value: 1395.55}, {at: 3.4, value: 1394.57}, {at: 3.433333, value: 1394.28}, {at: 3.466667, value: 1394.11}, {at: 3.533333, value: 1393.98}, {at: 3.733333, value: 1394}, {at: 3.75, value: 1390.81}, {at: 3.766667, value: 1383.3}, {at: 3.783333, value: 1373.83}, {at: 3.8, value: 1363.97}, {at: 3.816667, value: 1354.68}, {at: 3.833333, value: 1346.49}, {at: 3.85, value: 1339.62}, {at: 3.866667, value: 1334.1}, {at: 3.883333, value: 1329.83}, {at: 3.9, value: 1326.65}, {at: 3.916667, value: 1324.38}, {at: 3.933333, value: 1322.84}, {at: 3.95, value: 1321.85}, {at: 3.966667, value: 1321.28}, {at: 3.983333, value: 1321}, {at: 4, value: 1320.91}, {at: 4.033333, value: 1321.06}, {at: 4.116667, value: 1321.72}, {at: 4.2, value: 1321.99}, {at: 5.066667, value: 1322}, {at: 5.083333, value: 1322}, {at: 5.283333, value: 1322}, {at: 12.483333, value: 1322}]}
      y={[{at: 5, value: 676}, {at: 5.4, value: 700, ease: "inOutCubic"}]}
    />
    <Rect
      id="fb-dr3"
      fill="{md.sys.color.surface-container-highest}"
      h={56}
      opacity={[{at: 5, value: 1}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      radius={16}
      scale={[{at: 1.433333, value: 0}, {at: 2.033333, value: 1, ease: "outBack(1.4)"}]}
      w={110}
      x={[{at: 0, value: 1397}, {at: 3.033333, value: 1397}, {at: 3.05, value: 1401.7}, {at: 3.066667, value: 1412.76}, {at: 3.083333, value: 1426.7}, {at: 3.1, value: 1441.21}, {at: 3.116667, value: 1454.89}, {at: 3.133333, value: 1466.94}, {at: 3.15, value: 1477.05}, {at: 3.166667, value: 1485.18}, {at: 3.183333, value: 1491.47}, {at: 3.2, value: 1496.15}, {at: 3.216667, value: 1499.49}, {at: 3.233333, value: 1501.76}, {at: 3.25, value: 1503.22}, {at: 3.266667, value: 1504.06}, {at: 3.283333, value: 1504.48}, {at: 3.3, value: 1504.61}, {at: 3.316667, value: 1504.55}, {at: 3.4, value: 1503.57}, {at: 3.433333, value: 1503.28}, {at: 3.466667, value: 1503.11}, {at: 3.533333, value: 1502.98}, {at: 3.733333, value: 1503}, {at: 3.75, value: 1499.81}, {at: 3.766667, value: 1492.3}, {at: 3.783333, value: 1482.83}, {at: 3.8, value: 1472.97}, {at: 3.816667, value: 1463.68}, {at: 3.833333, value: 1455.49}, {at: 3.85, value: 1448.62}, {at: 3.866667, value: 1443.1}, {at: 3.883333, value: 1438.83}, {at: 3.9, value: 1435.65}, {at: 3.916667, value: 1433.38}, {at: 3.933333, value: 1431.84}, {at: 3.95, value: 1430.85}, {at: 3.966667, value: 1430.28}, {at: 3.983333, value: 1430}, {at: 4, value: 1429.91}, {at: 4.033333, value: 1430.06}, {at: 4.116667, value: 1430.72}, {at: 4.2, value: 1430.99}, {at: 5.066667, value: 1431}, {at: 5.083333, value: 1431}, {at: 5.283333, value: 1431}, {at: 12.483333, value: 1431}]}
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
      text="品牌感"
      weight={500}
      x={[{at: 0, value: 1397}, {at: 3.033333, value: 1397}, {at: 3.05, value: 1401.7}, {at: 3.066667, value: 1412.76}, {at: 3.083333, value: 1426.7}, {at: 3.1, value: 1441.21}, {at: 3.116667, value: 1454.89}, {at: 3.133333, value: 1466.94}, {at: 3.15, value: 1477.05}, {at: 3.166667, value: 1485.18}, {at: 3.183333, value: 1491.47}, {at: 3.2, value: 1496.15}, {at: 3.216667, value: 1499.49}, {at: 3.233333, value: 1501.76}, {at: 3.25, value: 1503.22}, {at: 3.266667, value: 1504.06}, {at: 3.283333, value: 1504.48}, {at: 3.3, value: 1504.61}, {at: 3.316667, value: 1504.55}, {at: 3.4, value: 1503.57}, {at: 3.433333, value: 1503.28}, {at: 3.466667, value: 1503.11}, {at: 3.533333, value: 1502.98}, {at: 3.733333, value: 1503}, {at: 3.75, value: 1499.81}, {at: 3.766667, value: 1492.3}, {at: 3.783333, value: 1482.83}, {at: 3.8, value: 1472.97}, {at: 3.816667, value: 1463.68}, {at: 3.833333, value: 1455.49}, {at: 3.85, value: 1448.62}, {at: 3.866667, value: 1443.1}, {at: 3.883333, value: 1438.83}, {at: 3.9, value: 1435.65}, {at: 3.916667, value: 1433.38}, {at: 3.933333, value: 1431.84}, {at: 3.95, value: 1430.85}, {at: 3.966667, value: 1430.28}, {at: 3.983333, value: 1430}, {at: 4, value: 1429.91}, {at: 4.033333, value: 1430.06}, {at: 4.116667, value: 1430.72}, {at: 4.2, value: 1430.99}, {at: 5.066667, value: 1431}, {at: 5.083333, value: 1431}, {at: 5.283333, value: 1431}, {at: 12.483333, value: 1431}]}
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
        text="品味规则 · 来自 3 条反馈"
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
        text="标题只占一行"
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
        text="对整个工程生效，每个合成都按它检查"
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
        text="改了 1 处"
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
        text="改了 1 处"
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
        text="改了 1 处"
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
        text="改了 1 处"
        weight={500}
        x={1560}
        y={746}
      />
    </Group>
    <Layer
      id="ptr"
      opacity={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.216667, value: 0.0656}, {at: 0.25, value: 0.19}, {at: 0.283333, value: 0.3056}, {at: 0.316667, value: 0.4122}, {at: 0.35, value: 0.51}, {at: 0.383333, value: 0.5989}, {at: 0.416667, value: 0.6789}, {at: 0.45, value: 0.75}, {at: 0.483333, value: 0.8122}, {at: 0.5, value: 0.84}, {at: 0.533333, value: 0.8889}, {at: 0.566667, value: 0.9289}, {at: 0.6, value: 0.96}, {at: 0.633333, value: 0.9822}, {at: 0.666667, value: 0.9956}, {at: 0.7, value: 1}, {at: 12.483333, value: 1}]}
      scale={[{at: 0, value: 1}, {at: 1.5, value: 1}, {at: 1.516667, value: 0.9758}, {at: 1.533333, value: 0.9327}, {at: 1.55, value: 0.8932}, {at: 1.566667, value: 0.8637}, {at: 1.583333, value: 0.8651}, {at: 1.6, value: 0.8951}, {at: 1.616667, value: 0.9292}, {at: 1.633333, value: 0.9568}, {at: 1.65, value: 0.9758}, {at: 1.666667, value: 0.9876}, {at: 1.683333, value: 0.9942}, {at: 1.7, value: 0.9977}, {at: 1.733333, value: 1}, {at: 1.8, value: 1.0001}, {at: 1.816667, value: 0.9759}, {at: 1.833333, value: 0.9327}, {at: 1.85, value: 0.8932}, {at: 1.866667, value: 0.8637}, {at: 1.883333, value: 0.8651}, {at: 1.9, value: 0.8951}, {at: 1.916667, value: 0.9292}, {at: 1.933333, value: 0.9568}, {at: 1.95, value: 0.9758}, {at: 1.966667, value: 0.9876}, {at: 1.983333, value: 0.9942}, {at: 2, value: 0.9977}, {at: 2.033333, value: 1}, {at: 2.416667, value: 1}, {at: 3, value: 1}, {at: 3.016667, value: 0.9758}, {at: 3.033333, value: 0.9327}, {at: 3.05, value: 0.8932}, {at: 3.066667, value: 0.8637}, {at: 3.083333, value: 0.8651}, {at: 3.1, value: 0.8951}, {at: 3.116667, value: 0.9292}, {at: 3.133333, value: 0.9568}, {at: 3.15, value: 0.9758}, {at: 3.166667, value: 0.9876}, {at: 3.183333, value: 0.9942}, {at: 3.2, value: 0.9977}, {at: 3.233333, value: 1}, {at: 3.616667, value: 1}, {at: 3.95, value: 1}, {at: 3.966667, value: 0.9758}, {at: 3.983333, value: 0.9327}, {at: 4, value: 0.8932}, {at: 4.016667, value: 0.8637}, {at: 4.033333, value: 0.8651}, {at: 4.05, value: 0.8951}, {at: 4.066667, value: 0.9292}, {at: 4.083333, value: 0.9568}, {at: 4.1, value: 0.9758}, {at: 4.116667, value: 0.9876}, {at: 4.133333, value: 0.9942}, {at: 4.15, value: 0.9977}, {at: 4.183333, value: 1}, {at: 4.216667, value: 1.0003}, {at: 4.4, value: 1}, {at: 4.416667, value: 0.9758}, {at: 4.433333, value: 0.9327}, {at: 4.45, value: 0.8932}, {at: 4.466667, value: 0.8637}, {at: 4.483333, value: 0.8651}, {at: 4.5, value: 0.8951}, {at: 4.516667, value: 0.9292}, {at: 4.533333, value: 0.9568}, {at: 4.55, value: 0.9758}, {at: 4.566667, value: 0.9876}, {at: 4.583333, value: 0.9942}, {at: 4.6, value: 0.9977}, {at: 4.633333, value: 1}, {at: 5.016667, value: 1}, {at: 12.483333, value: 1}]}
      x={[{at: 0, value: 926.6}, {at: 0.933333, value: 926.6}, {at: 0.966667, value: 926.64}, {at: 0.983333, value: 926.89}, {at: 1, value: 927.53}, {at: 1.016667, value: 928.76}, {at: 1.033333, value: 930.77}, {at: 1.05, value: 933.75}, {at: 1.066667, value: 937.89}, {at: 1.083333, value: 943.39}, {at: 1.1, value: 950.42}, {at: 1.116667, value: 959.19}, {at: 1.133333, value: 969.89}, {at: 1.15, value: 982.7}, {at: 1.166667, value: 997.81}, {at: 1.183333, value: 1015.43}, {at: 1.2, value: 1035.73}, {at: 1.216667, value: 1058.91}, {at: 1.233333, value: 1084.25}, {at: 1.25, value: 1107.19}, {at: 1.266667, value: 1127.27}, {at: 1.283333, value: 1144.68}, {at: 1.3, value: 1159.61}, {at: 1.316667, value: 1172.24}, {at: 1.333333, value: 1182.78}, {at: 1.35, value: 1191.4}, {at: 1.366667, value: 1198.31}, {at: 1.383333, value: 1203.68}, {at: 1.4, value: 1207.73}, {at: 1.416667, value: 1210.62}, {at: 1.433333, value: 1212.56}, {at: 1.45, value: 1213.74}, {at: 1.466667, value: 1214.35}, {at: 1.483333, value: 1214.57}, {at: 1.5, value: 1214.6}, {at: 1.55, value: 1214.6}, {at: 1.566667, value: 1214.59}, {at: 1.583333, value: 1214.34}, {at: 1.6, value: 1213.27}, {at: 1.616667, value: 1210.81}, {at: 1.633333, value: 1206.38}, {at: 1.65, value: 1199.41}, {at: 1.666667, value: 1189.32}, {at: 1.683333, value: 1175.68}, {at: 1.7, value: 1163.43}, {at: 1.716667, value: 1154.66}, {at: 1.733333, value: 1148.77}, {at: 1.75, value: 1145.2}, {at: 1.766667, value: 1143.37}, {at: 1.783333, value: 1142.7}, {at: 1.8, value: 1142.6}, {at: 2.6, value: 1142.6}, {at: 2.616667, value: 1142.62}, {at: 2.633333, value: 1142.75}, {at: 2.65, value: 1143.09}, {at: 2.666667, value: 1143.77}, {at: 2.683333, value: 1144.88}, {at: 2.7, value: 1146.54}, {at: 2.716667, value: 1148.85}, {at: 2.733333, value: 1151.93}, {at: 2.75, value: 1155.89}, {at: 2.766667, value: 1160.83}, {at: 2.783333, value: 1166.86}, {at: 2.816667, value: 1181.34}, {at: 2.833333, value: 1187.37}, {at: 2.85, value: 1192.31}, {at: 2.866667, value: 1196.27}, {at: 2.883333, value: 1199.35}, {at: 2.9, value: 1201.66}, {at: 2.916667, value: 1203.32}, {at: 2.933333, value: 1204.43}, {at: 2.95, value: 1205.11}, {at: 2.966667, value: 1205.45}, {at: 2.983333, value: 1205.58}, {at: 3, value: 1205.6}, {at: 3.083333, value: 1205.6}, {at: 3.1, value: 1205.58}, {at: 3.116667, value: 1205.39}, {at: 3.133333, value: 1204.82}, {at: 3.15, value: 1203.65}, {at: 3.166667, value: 1201.67}, {at: 3.183333, value: 1198.66}, {at: 3.2, value: 1194.42}, {at: 3.216667, value: 1188.72}, {at: 3.233333, value: 1181.37}, {at: 3.25, value: 1172.13}, {at: 3.266667, value: 1161.16}, {at: 3.283333, value: 1151.52}, {at: 3.3, value: 1143.81}, {at: 3.316667, value: 1137.8}, {at: 3.333333, value: 1133.28}, {at: 3.35, value: 1130.04}, {at: 3.366667, value: 1127.88}, {at: 3.383333, value: 1126.56}, {at: 3.4, value: 1125.88}, {at: 3.416667, value: 1125.64}, {at: 3.433333, value: 1125.6}, {at: 3.55, value: 1125.6}, {at: 3.583333, value: 1125.65}, {at: 3.6, value: 1125.78}, {at: 3.616667, value: 1126.02}, {at: 3.633333, value: 1126.42}, {at: 3.65, value: 1127.02}, {at: 3.666667, value: 1127.85}, {at: 3.683333, value: 1128.96}, {at: 3.7, value: 1130.39}, {at: 3.716667, value: 1132.17}, {at: 3.733333, value: 1134.34}, {at: 3.766667, value: 1139.56}, {at: 3.783333, value: 1141.73}, {at: 3.8, value: 1143.51}, {at: 3.816667, value: 1144.94}, {at: 3.833333, value: 1146.05}, {at: 3.85, value: 1146.88}, {at: 3.866667, value: 1147.48}, {at: 3.883333, value: 1147.88}, {at: 3.9, value: 1148.12}, {at: 3.916667, value: 1148.25}, {at: 3.95, value: 1148.3}, {at: 4.033333, value: 1148.3}, {at: 4.05, value: 1148.35}, {at: 4.066667, value: 1149.2}, {at: 4.083333, value: 1152.15}, {at: 4.1, value: 1158.53}, {at: 4.116667, value: 1169.64}, {at: 4.133333, value: 1186.8}, {at: 4.15, value: 1211.32}, {at: 4.166667, value: 1244.53}, {at: 4.183333, value: 1287.73}, {at: 4.2, value: 1342.25}, {at: 4.216667, value: 1409.39}, {at: 4.233333, value: 1481.38}, {at: 4.25, value: 1540.79}, {at: 4.266667, value: 1588.36}, {at: 4.283333, value: 1625.41}, {at: 4.3, value: 1653.25}, {at: 4.316667, value: 1673.2}, {at: 4.333333, value: 1686.57}, {at: 4.35, value: 1694.68}, {at: 4.366667, value: 1698.85}, {at: 4.383333, value: 1700.38}, {at: 4.4, value: 1700.6}, {at: 12.483333, value: 1700.6}]}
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
      w={60}
      x={[{at: 0, value: 982.6}, {at: 0.933333, value: 982.6}, {at: 0.966667, value: 982.64}, {at: 0.983333, value: 982.89}, {at: 1, value: 983.53}, {at: 1.016667, value: 984.76}, {at: 1.033333, value: 986.77}, {at: 1.05, value: 989.75}, {at: 1.066667, value: 993.89}, {at: 1.083333, value: 999.39}, {at: 1.1, value: 1006.42}, {at: 1.116667, value: 1015.19}, {at: 1.133333, value: 1025.89}, {at: 1.15, value: 1038.7}, {at: 1.166667, value: 1053.81}, {at: 1.183333, value: 1071.43}, {at: 1.2, value: 1091.73}, {at: 1.216667, value: 1114.91}, {at: 1.233333, value: 1140.25}, {at: 1.25, value: 1163.19}, {at: 1.266667, value: 1183.27}, {at: 1.283333, value: 1200.68}, {at: 1.3, value: 1215.61}, {at: 1.316667, value: 1228.24}, {at: 1.333333, value: 1238.78}, {at: 1.35, value: 1247.4}, {at: 1.366667, value: 1254.31}, {at: 1.383333, value: 1259.68}, {at: 1.4, value: 1263.73}, {at: 1.416667, value: 1266.62}, {at: 1.433333, value: 1268.56}, {at: 1.45, value: 1269.74}, {at: 1.466667, value: 1270.35}, {at: 1.483333, value: 1270.57}, {at: 1.5, value: 1270.6}, {at: 1.55, value: 1270.6}, {at: 1.566667, value: 1270.59}, {at: 1.583333, value: 1270.34}, {at: 1.6, value: 1269.27}, {at: 1.616667, value: 1266.81}, {at: 1.633333, value: 1262.38}, {at: 1.65, value: 1255.41}, {at: 1.666667, value: 1245.32}, {at: 1.683333, value: 1231.68}, {at: 1.7, value: 1219.43}, {at: 1.716667, value: 1210.66}, {at: 1.733333, value: 1204.77}, {at: 1.75, value: 1201.2}, {at: 1.766667, value: 1199.37}, {at: 1.783333, value: 1198.7}, {at: 1.8, value: 1198.6}, {at: 2.6, value: 1198.6}, {at: 2.616667, value: 1198.62}, {at: 2.633333, value: 1198.75}, {at: 2.65, value: 1199.09}, {at: 2.666667, value: 1199.77}, {at: 2.683333, value: 1200.88}, {at: 2.7, value: 1202.54}, {at: 2.716667, value: 1204.85}, {at: 2.733333, value: 1207.93}, {at: 2.75, value: 1211.89}, {at: 2.766667, value: 1216.83}, {at: 2.783333, value: 1222.86}, {at: 2.816667, value: 1237.34}, {at: 2.833333, value: 1243.37}, {at: 2.85, value: 1248.31}, {at: 2.866667, value: 1252.27}, {at: 2.883333, value: 1255.35}, {at: 2.9, value: 1257.66}, {at: 2.916667, value: 1259.32}, {at: 2.933333, value: 1260.43}, {at: 2.95, value: 1261.11}, {at: 2.966667, value: 1261.45}, {at: 2.983333, value: 1261.58}, {at: 3, value: 1261.6}, {at: 3.083333, value: 1261.6}, {at: 3.1, value: 1261.58}, {at: 3.116667, value: 1261.39}, {at: 3.133333, value: 1260.82}, {at: 3.15, value: 1259.65}, {at: 3.166667, value: 1257.67}, {at: 3.183333, value: 1254.66}, {at: 3.2, value: 1250.42}, {at: 3.216667, value: 1244.72}, {at: 3.233333, value: 1237.37}, {at: 3.25, value: 1228.13}, {at: 3.266667, value: 1217.16}, {at: 3.283333, value: 1207.52}, {at: 3.3, value: 1199.81}, {at: 3.316667, value: 1193.8}, {at: 3.333333, value: 1189.28}, {at: 3.35, value: 1186.04}, {at: 3.366667, value: 1183.88}, {at: 3.383333, value: 1182.56}, {at: 3.4, value: 1181.88}, {at: 3.416667, value: 1181.64}, {at: 3.433333, value: 1181.6}, {at: 3.55, value: 1181.6}, {at: 3.583333, value: 1181.65}, {at: 3.6, value: 1181.78}, {at: 3.616667, value: 1182.02}, {at: 3.633333, value: 1182.42}, {at: 3.65, value: 1183.02}, {at: 3.666667, value: 1183.85}, {at: 3.683333, value: 1184.96}, {at: 3.7, value: 1186.39}, {at: 3.716667, value: 1188.17}, {at: 3.733333, value: 1190.34}, {at: 3.766667, value: 1195.56}, {at: 3.783333, value: 1197.73}, {at: 3.8, value: 1199.51}, {at: 3.816667, value: 1200.94}, {at: 3.833333, value: 1202.05}, {at: 3.85, value: 1202.88}, {at: 3.866667, value: 1203.48}, {at: 3.883333, value: 1203.88}, {at: 3.9, value: 1204.12}, {at: 3.916667, value: 1204.25}, {at: 3.95, value: 1204.3}, {at: 4.033333, value: 1204.3}, {at: 4.05, value: 1204.35}, {at: 4.066667, value: 1205.2}, {at: 4.083333, value: 1208.15}, {at: 4.1, value: 1214.53}, {at: 4.116667, value: 1225.64}, {at: 4.133333, value: 1242.8}, {at: 4.15, value: 1267.32}, {at: 4.166667, value: 1300.53}, {at: 4.183333, value: 1343.73}, {at: 4.2, value: 1398.25}, {at: 4.216667, value: 1465.39}, {at: 4.233333, value: 1537.38}, {at: 4.25, value: 1596.79}, {at: 4.266667, value: 1644.36}, {at: 4.283333, value: 1681.41}, {at: 4.3, value: 1709.25}, {at: 4.316667, value: 1729.2}, {at: 4.333333, value: 1742.57}, {at: 4.35, value: 1750.68}, {at: 4.366667, value: 1754.85}, {at: 4.383333, value: 1756.38}, {at: 4.4, value: 1756.6}, {at: 12.483333, value: 1756.6}]}
      y={[{at: 0, value: 1117.5}, {at: 0.933333, value: 1117.5}, {at: 0.966667, value: 1117.43}, {at: 0.983333, value: 1116.97}, {at: 1, value: 1115.79}, {at: 1.016667, value: 1113.52}, {at: 1.033333, value: 1109.82}, {at: 1.05, value: 1104.34}, {at: 1.066667, value: 1096.72}, {at: 1.083333, value: 1086.61}, {at: 1.1, value: 1073.66}, {at: 1.116667, value: 1057.52}, {at: 1.133333, value: 1037.84}, {at: 1.15, value: 1014.26}, {at: 1.166667, value: 986.44}, {at: 1.183333, value: 954.03}, {at: 1.2, value: 916.67}, {at: 1.216667, value: 874}, {at: 1.233333, value: 827.39}, {at: 1.25, value: 785.16}, {at: 1.266667, value: 748.2}, {at: 1.283333, value: 716.17}, {at: 1.3, value: 688.7}, {at: 1.316667, value: 665.45}, {at: 1.333333, value: 646.07}, {at: 1.35, value: 630.19}, {at: 1.366667, value: 617.49}, {at: 1.383333, value: 607.59}, {at: 1.4, value: 600.15}, {at: 1.416667, value: 594.82}, {at: 1.433333, value: 591.25}, {at: 1.45, value: 589.08}, {at: 1.466667, value: 587.97}, {at: 1.483333, value: 587.56}, {at: 1.5, value: 587.5}, {at: 1.55, value: 587.5}, {at: 1.566667, value: 587.51}, {at: 1.583333, value: 587.84}, {at: 1.6, value: 589.2}, {at: 1.616667, value: 592.34}, {at: 1.633333, value: 598}, {at: 1.65, value: 606.91}, {at: 1.666667, value: 619.81}, {at: 1.683333, value: 637.23}, {at: 1.7, value: 652.88}, {at: 1.716667, value: 664.09}, {at: 1.733333, value: 671.61}, {at: 1.75, value: 676.17}, {at: 1.766667, value: 678.51}, {at: 1.783333, value: 679.38}, {at: 1.8, value: 679.5}, {at: 2.6, value: 679.5}, {at: 2.616667, value: 679.53}, {at: 2.633333, value: 679.72}, {at: 2.65, value: 680.23}, {at: 2.666667, value: 681.24}, {at: 2.683333, value: 682.9}, {at: 2.7, value: 685.38}, {at: 2.716667, value: 688.83}, {at: 2.733333, value: 693.43}, {at: 2.75, value: 699.33}, {at: 2.766667, value: 706.7}, {at: 2.783333, value: 715.7}, {at: 2.816667, value: 737.3}, {at: 2.833333, value: 746.3}, {at: 2.85, value: 753.67}, {at: 2.866667, value: 759.57}, {at: 2.883333, value: 764.17}, {at: 2.9, value: 767.63}, {at: 2.916667, value: 770.1}, {at: 2.933333, value: 771.76}, {at: 2.95, value: 772.77}, {at: 2.966667, value: 773.28}, {at: 2.983333, value: 773.47}, {at: 3, value: 773.5}, {at: 3.55, value: 773.5}, {at: 3.566667, value: 773.52}, {at: 3.583333, value: 773.66}, {at: 3.6, value: 774.05}, {at: 3.616667, value: 774.8}, {at: 3.633333, value: 776.03}, {at: 3.65, value: 777.88}, {at: 3.666667, value: 780.45}, {at: 3.683333, value: 783.87}, {at: 3.7, value: 788.27}, {at: 3.716667, value: 793.75}, {at: 3.733333, value: 800.46}, {at: 3.766667, value: 816.54}, {at: 3.783333, value: 823.25}, {at: 3.8, value: 828.73}, {at: 3.816667, value: 833.13}, {at: 3.833333, value: 836.55}, {at: 3.85, value: 839.13}, {at: 3.866667, value: 840.97}, {at: 3.883333, value: 842.2}, {at: 3.9, value: 842.95}, {at: 3.916667, value: 843.34}, {at: 3.933333, value: 843.48}, {at: 3.95, value: 843.5}, {at: 4.033333, value: 843.5}, {at: 4.05, value: 843.48}, {at: 4.066667, value: 843.08}, {at: 4.083333, value: 841.71}, {at: 4.1, value: 838.76}, {at: 4.116667, value: 833.61}, {at: 4.133333, value: 825.66}, {at: 4.15, value: 814.29}, {at: 4.166667, value: 798.9}, {at: 4.183333, value: 778.87}, {at: 4.2, value: 753.6}, {at: 4.216667, value: 722.48}, {at: 4.233333, value: 689.11}, {at: 4.25, value: 661.57}, {at: 4.266667, value: 639.52}, {at: 4.283333, value: 622.35}, {at: 4.3, value: 609.45}, {at: 4.316667, value: 600.2}, {at: 4.333333, value: 594}, {at: 4.35, value: 590.24}, {at: 4.366667, value: 588.31}, {at: 4.383333, value: 587.6}, {at: 4.4, value: 587.5}, {at: 12.483333, value: 587.5}]}
    />
    <Text
      id="ptr-tagt"
      align="center"
      color="{md.sys.color.on-primary}"
      font="flex"
      opacity={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.216667, value: 0.0656}, {at: 0.25, value: 0.19}, {at: 0.283333, value: 0.3056}, {at: 0.316667, value: 0.4122}, {at: 0.35, value: 0.51}, {at: 0.383333, value: 0.5989}, {at: 0.416667, value: 0.6789}, {at: 0.45, value: 0.75}, {at: 0.483333, value: 0.8122}, {at: 0.5, value: 0.84}, {at: 0.533333, value: 0.8889}, {at: 0.566667, value: 0.9289}, {at: 0.6, value: 0.96}, {at: 0.633333, value: 0.9822}, {at: 0.666667, value: 0.9956}, {at: 0.7, value: 1}, {at: 12.483333, value: 1}]}
      size={28}
      text="你"
      weight={600}
      x={[{at: 0, value: 982.6}, {at: 0.933333, value: 982.6}, {at: 0.966667, value: 982.64}, {at: 0.983333, value: 982.89}, {at: 1, value: 983.53}, {at: 1.016667, value: 984.76}, {at: 1.033333, value: 986.77}, {at: 1.05, value: 989.75}, {at: 1.066667, value: 993.89}, {at: 1.083333, value: 999.39}, {at: 1.1, value: 1006.42}, {at: 1.116667, value: 1015.19}, {at: 1.133333, value: 1025.89}, {at: 1.15, value: 1038.7}, {at: 1.166667, value: 1053.81}, {at: 1.183333, value: 1071.43}, {at: 1.2, value: 1091.73}, {at: 1.216667, value: 1114.91}, {at: 1.233333, value: 1140.25}, {at: 1.25, value: 1163.19}, {at: 1.266667, value: 1183.27}, {at: 1.283333, value: 1200.68}, {at: 1.3, value: 1215.61}, {at: 1.316667, value: 1228.24}, {at: 1.333333, value: 1238.78}, {at: 1.35, value: 1247.4}, {at: 1.366667, value: 1254.31}, {at: 1.383333, value: 1259.68}, {at: 1.4, value: 1263.73}, {at: 1.416667, value: 1266.62}, {at: 1.433333, value: 1268.56}, {at: 1.45, value: 1269.74}, {at: 1.466667, value: 1270.35}, {at: 1.483333, value: 1270.57}, {at: 1.5, value: 1270.6}, {at: 1.55, value: 1270.6}, {at: 1.566667, value: 1270.59}, {at: 1.583333, value: 1270.34}, {at: 1.6, value: 1269.27}, {at: 1.616667, value: 1266.81}, {at: 1.633333, value: 1262.38}, {at: 1.65, value: 1255.41}, {at: 1.666667, value: 1245.32}, {at: 1.683333, value: 1231.68}, {at: 1.7, value: 1219.43}, {at: 1.716667, value: 1210.66}, {at: 1.733333, value: 1204.77}, {at: 1.75, value: 1201.2}, {at: 1.766667, value: 1199.37}, {at: 1.783333, value: 1198.7}, {at: 1.8, value: 1198.6}, {at: 2.6, value: 1198.6}, {at: 2.616667, value: 1198.62}, {at: 2.633333, value: 1198.75}, {at: 2.65, value: 1199.09}, {at: 2.666667, value: 1199.77}, {at: 2.683333, value: 1200.88}, {at: 2.7, value: 1202.54}, {at: 2.716667, value: 1204.85}, {at: 2.733333, value: 1207.93}, {at: 2.75, value: 1211.89}, {at: 2.766667, value: 1216.83}, {at: 2.783333, value: 1222.86}, {at: 2.816667, value: 1237.34}, {at: 2.833333, value: 1243.37}, {at: 2.85, value: 1248.31}, {at: 2.866667, value: 1252.27}, {at: 2.883333, value: 1255.35}, {at: 2.9, value: 1257.66}, {at: 2.916667, value: 1259.32}, {at: 2.933333, value: 1260.43}, {at: 2.95, value: 1261.11}, {at: 2.966667, value: 1261.45}, {at: 2.983333, value: 1261.58}, {at: 3, value: 1261.6}, {at: 3.083333, value: 1261.6}, {at: 3.1, value: 1261.58}, {at: 3.116667, value: 1261.39}, {at: 3.133333, value: 1260.82}, {at: 3.15, value: 1259.65}, {at: 3.166667, value: 1257.67}, {at: 3.183333, value: 1254.66}, {at: 3.2, value: 1250.42}, {at: 3.216667, value: 1244.72}, {at: 3.233333, value: 1237.37}, {at: 3.25, value: 1228.13}, {at: 3.266667, value: 1217.16}, {at: 3.283333, value: 1207.52}, {at: 3.3, value: 1199.81}, {at: 3.316667, value: 1193.8}, {at: 3.333333, value: 1189.28}, {at: 3.35, value: 1186.04}, {at: 3.366667, value: 1183.88}, {at: 3.383333, value: 1182.56}, {at: 3.4, value: 1181.88}, {at: 3.416667, value: 1181.64}, {at: 3.433333, value: 1181.6}, {at: 3.55, value: 1181.6}, {at: 3.583333, value: 1181.65}, {at: 3.6, value: 1181.78}, {at: 3.616667, value: 1182.02}, {at: 3.633333, value: 1182.42}, {at: 3.65, value: 1183.02}, {at: 3.666667, value: 1183.85}, {at: 3.683333, value: 1184.96}, {at: 3.7, value: 1186.39}, {at: 3.716667, value: 1188.17}, {at: 3.733333, value: 1190.34}, {at: 3.766667, value: 1195.56}, {at: 3.783333, value: 1197.73}, {at: 3.8, value: 1199.51}, {at: 3.816667, value: 1200.94}, {at: 3.833333, value: 1202.05}, {at: 3.85, value: 1202.88}, {at: 3.866667, value: 1203.48}, {at: 3.883333, value: 1203.88}, {at: 3.9, value: 1204.12}, {at: 3.916667, value: 1204.25}, {at: 3.95, value: 1204.3}, {at: 4.033333, value: 1204.3}, {at: 4.05, value: 1204.35}, {at: 4.066667, value: 1205.2}, {at: 4.083333, value: 1208.15}, {at: 4.1, value: 1214.53}, {at: 4.116667, value: 1225.64}, {at: 4.133333, value: 1242.8}, {at: 4.15, value: 1267.32}, {at: 4.166667, value: 1300.53}, {at: 4.183333, value: 1343.73}, {at: 4.2, value: 1398.25}, {at: 4.216667, value: 1465.39}, {at: 4.233333, value: 1537.38}, {at: 4.25, value: 1596.79}, {at: 4.266667, value: 1644.36}, {at: 4.283333, value: 1681.41}, {at: 4.3, value: 1709.25}, {at: 4.316667, value: 1729.2}, {at: 4.333333, value: 1742.57}, {at: 4.35, value: 1750.68}, {at: 4.366667, value: 1754.85}, {at: 4.383333, value: 1756.38}, {at: 4.4, value: 1756.6}, {at: 12.483333, value: 1756.6}]}
      y={[{at: 0, value: 1117.5}, {at: 0.933333, value: 1117.5}, {at: 0.966667, value: 1117.43}, {at: 0.983333, value: 1116.97}, {at: 1, value: 1115.79}, {at: 1.016667, value: 1113.52}, {at: 1.033333, value: 1109.82}, {at: 1.05, value: 1104.34}, {at: 1.066667, value: 1096.72}, {at: 1.083333, value: 1086.61}, {at: 1.1, value: 1073.66}, {at: 1.116667, value: 1057.52}, {at: 1.133333, value: 1037.84}, {at: 1.15, value: 1014.26}, {at: 1.166667, value: 986.44}, {at: 1.183333, value: 954.03}, {at: 1.2, value: 916.67}, {at: 1.216667, value: 874}, {at: 1.233333, value: 827.39}, {at: 1.25, value: 785.16}, {at: 1.266667, value: 748.2}, {at: 1.283333, value: 716.17}, {at: 1.3, value: 688.7}, {at: 1.316667, value: 665.45}, {at: 1.333333, value: 646.07}, {at: 1.35, value: 630.19}, {at: 1.366667, value: 617.49}, {at: 1.383333, value: 607.59}, {at: 1.4, value: 600.15}, {at: 1.416667, value: 594.82}, {at: 1.433333, value: 591.25}, {at: 1.45, value: 589.08}, {at: 1.466667, value: 587.97}, {at: 1.483333, value: 587.56}, {at: 1.5, value: 587.5}, {at: 1.55, value: 587.5}, {at: 1.566667, value: 587.51}, {at: 1.583333, value: 587.84}, {at: 1.6, value: 589.2}, {at: 1.616667, value: 592.34}, {at: 1.633333, value: 598}, {at: 1.65, value: 606.91}, {at: 1.666667, value: 619.81}, {at: 1.683333, value: 637.23}, {at: 1.7, value: 652.88}, {at: 1.716667, value: 664.09}, {at: 1.733333, value: 671.61}, {at: 1.75, value: 676.17}, {at: 1.766667, value: 678.51}, {at: 1.783333, value: 679.38}, {at: 1.8, value: 679.5}, {at: 2.6, value: 679.5}, {at: 2.616667, value: 679.53}, {at: 2.633333, value: 679.72}, {at: 2.65, value: 680.23}, {at: 2.666667, value: 681.24}, {at: 2.683333, value: 682.9}, {at: 2.7, value: 685.38}, {at: 2.716667, value: 688.83}, {at: 2.733333, value: 693.43}, {at: 2.75, value: 699.33}, {at: 2.766667, value: 706.7}, {at: 2.783333, value: 715.7}, {at: 2.816667, value: 737.3}, {at: 2.833333, value: 746.3}, {at: 2.85, value: 753.67}, {at: 2.866667, value: 759.57}, {at: 2.883333, value: 764.17}, {at: 2.9, value: 767.63}, {at: 2.916667, value: 770.1}, {at: 2.933333, value: 771.76}, {at: 2.95, value: 772.77}, {at: 2.966667, value: 773.28}, {at: 2.983333, value: 773.47}, {at: 3, value: 773.5}, {at: 3.55, value: 773.5}, {at: 3.566667, value: 773.52}, {at: 3.583333, value: 773.66}, {at: 3.6, value: 774.05}, {at: 3.616667, value: 774.8}, {at: 3.633333, value: 776.03}, {at: 3.65, value: 777.88}, {at: 3.666667, value: 780.45}, {at: 3.683333, value: 783.87}, {at: 3.7, value: 788.27}, {at: 3.716667, value: 793.75}, {at: 3.733333, value: 800.46}, {at: 3.766667, value: 816.54}, {at: 3.783333, value: 823.25}, {at: 3.8, value: 828.73}, {at: 3.816667, value: 833.13}, {at: 3.833333, value: 836.55}, {at: 3.85, value: 839.13}, {at: 3.866667, value: 840.97}, {at: 3.883333, value: 842.2}, {at: 3.9, value: 842.95}, {at: 3.916667, value: 843.34}, {at: 3.933333, value: 843.48}, {at: 3.95, value: 843.5}, {at: 4.033333, value: 843.5}, {at: 4.05, value: 843.48}, {at: 4.066667, value: 843.08}, {at: 4.083333, value: 841.71}, {at: 4.1, value: 838.76}, {at: 4.116667, value: 833.61}, {at: 4.133333, value: 825.66}, {at: 4.15, value: 814.29}, {at: 4.166667, value: 798.9}, {at: 4.183333, value: 778.87}, {at: 4.2, value: 753.6}, {at: 4.216667, value: 722.48}, {at: 4.233333, value: 689.11}, {at: 4.25, value: 661.57}, {at: 4.266667, value: 639.52}, {at: 4.283333, value: 622.35}, {at: 4.3, value: 609.45}, {at: 4.316667, value: 600.2}, {at: 4.333333, value: 594}, {at: 4.35, value: 590.24}, {at: 4.366667, value: 588.31}, {at: 4.383333, value: 587.6}, {at: 4.4, value: 587.5}, {at: 12.483333, value: 587.5}]}
    />
  </Composition>
);
