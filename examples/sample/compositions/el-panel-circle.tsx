import SoftBurst from "@moga/m3e/soft-burst.tsx";
import Cookie9 from "@moga/m3e/cookie-9.tsx";
import Pentagon from "@moga/m3e/pentagon.tsx";
import Pill from "@moga/m3e/pill.tsx";
import Sunny from "@moga/m3e/sunny.tsx";
import Cookie4 from "@moga/m3e/cookie-4.tsx";
import ElPanelCircleSMark from "./el-panel-circle/s-mark.tsx";
import ElPanelCircleFbUp from "./el-panel-circle/fb-up.tsx";
import ElPanelCircleFbDown from "./el-panel-circle/fb-down.tsx";

export const meta = {"title":"面板：圈出来改"};

export default (
  <Composition
    id="el-panel-circle"
    background="transparent"
    duration={9}
    fps={60}
    height={1080}
    seed="classic-blue"
    variant="tonal-spot"
    width={1920}
  >
    <Rect
      id="s-stage"
      fill="{md.sys.color.surface-container-high}"
      h={620}
      opacity={[{at: 0.1, value: 0}, {at: 0.333, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
      radius={32}
      scale={[{at: 0.1, value: 0.85}, {at: 0.537, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      w={860}
      x={560}
      y={540}
    />
    <Rect
      id="s-frame"
      fill="{md.sys.color.surface-container-lowest}"
      h={470.82}
      opacity={[{at: 0.2, value: 0}, {at: 0.433, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
      radius={20}
      scale={[{at: 0.2, value: 0.85}, {at: 0.637, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      w={789.8}
      x={560}
      y={504.9}
    />
    <Group id="s-logo@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 0.01}, {at: 1.383333, value: 0.01}, {at: 1.4, value: 0}, {at: 1.416667, value: 100000}, {at: 8.983333, value: 100000}]}
        off={true}
        w={[{at: 0, value: 0.01}, {at: 1.383333, value: 0.01}, {at: 1.4, value: 0}, {at: 1.416667, value: 100000}, {at: 8.983333, value: 100000}]}
        x={[{at: 0, value: -99999}, {at: 1.4, value: -99999}, {at: 1.416667, value: 0}, {at: 8.983333, value: 0}]}
        y={[{at: 0, value: -99999}, {at: 1.4, value: -99999}, {at: 1.416667, value: 0}, {at: 8.983333, value: 0}]}
      />
      <Rect
        id="s-logo"
        fill="{md.sys.color.primary-container}"
        h={131.63}
        matte={ref("box")}
        radius={33.35}
        scale={[{at: 0.4, value: 0}, {at: 1, value: 1, ease: "outBack(1.4)"}, {at: 7.1, value: 1}, {at: 7.537, value: 1.45, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
        w={131.63}
        x={340.61}
        y={504.9}
      />
    </Group>
    <ElPanelCircleSMark
      id="s-mark"
      opacity={[{at: 1.483333, value: 0}, {at: 1.983333, value: 1, ease: "out(2)"}]}
      scale={[{at: 1.483333, value: 0.6}, {at: 2.083333, value: 1, ease: "outBack(1.4)"}, {at: 7.1, value: 1}, {at: 7.537, value: 1.45, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      x={340.61}
      y={504.9}
    />
    <Text
      id="s-t"
      align="left"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 0.5, value: 0}, {at: 1, value: 1, ease: "out(2)"}]}
      size={47.39}
      text="你的审美"
      w={368.57}
      weight={700}
      x={[{at: 7.1, value: 647.76}, {at: 7.537, value: 707.76, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      y={478.57}
    />
    <Text
      id="s-ts"
      align="left"
      color="{md.sys.color.on-surface-variant}"
      font="flex"
      opacity={[{at: 0.55, value: 0}, {at: 1.05, value: 1, ease: "out(2)"}]}
      size={26.33}
      text="AI 记得住"
      w={368.57}
      weight={500}
      x={[{at: 7.1, value: 647.76}, {at: 7.537, value: 707.76, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      y={531.22}
    />
    <Rect
      id="s-play"
      fill="{md.sys.color.primary}"
      h={56.16}
      radius={9999}
      scale={[{at: 0.65, value: 0}, {at: 1.25, value: 1, ease: "outBack(1.4)"}]}
      w={56.16}
      x={191.43}
      y={797.35}
    />
    <Rect
      id="s-rail"
      fill="{md.sys.color.outline-variant}"
      h={10.53}
      radius={9999}
      w={[{at: 0.7, value: 0}, {at: 1.062, value: 631.84, spring: "{md.sys.motion.spring.expressive.spatial.fast}"}]}
      x={595.1}
      y={797.35}
    />
    <Group id="s-head@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 100000}, {at: 7.916667, value: 100000}, {at: 7.933333, value: 0.01}, {at: 8.983333, value: 0.01}]}
        off={true}
        w={[{at: 0, value: 100000}, {at: 7.916667, value: 100000}, {at: 7.933333, value: 0.01}, {at: 8.983333, value: 0.01}]}
        x={[{at: 0, value: 0}, {at: 7.916667, value: 0}, {at: 7.933333, value: -99999}, {at: 8.983333, value: -99999}]}
        y={[{at: 0, value: 0}, {at: 7.916667, value: 0}, {at: 7.933333, value: -99999}, {at: 8.983333, value: -99999}]}
      />
      <Rect
        id="s-head"
        fill="{md.sys.color.primary}"
        h={44}
        matte={ref("box")}
        radius={4}
        scale={[{at: 0.75, value: 0}, {at: 1.35, value: 1, ease: "outBack(1.4)"}]}
        w={8}
        x={[{at: 0.8, value: 289.18}, {at: 8.8, value: 901.02}]}
        y={797.35}
      />
    </Group>
    <Rect
      id="s-key"
      fill="{md.sys.color.primary}"
      h={22}
      radius={4}
      rotate={45}
      scale={[{at: 7.1, value: 0}, {at: 7.7, value: 1, ease: "outBack(1.4)"}]}
      w={22}
      x={771}
      y={797.35}
    />
    <Rect
      id="cv-bg"
      fill="{md.sys.color.inverse-surface}"
      h={150}
      opacity={[{at: 8.6, value: 1}, {at: 9, value: 0, ease: "inOutSine"}]}
      radius={18}
      scale={[{at: 7, value: 0}, {at: 7.6, value: 1, ease: "outBack(1.4)"}]}
      w={260}
      x={771}
      y={677.35}
    />
    <Text
      id="cv-t"
      align="left"
      color="{md.sys.color.inverse-on-surface}"
      font="flex"
      opacity={[{at: 7.05, value: 0}, {at: 7.55, value: 1, ease: "out(2)"}, {at: 8.6, value: 1}, {at: 9, value: 0, ease: "inOutSine"}]}
      size={24}
      text="弹簧 · expressive"
      w={200}
      weight={500}
      x={761}
      y={625.35}
    />
    <Layer id="cv" opacity={[{at: 8.6, value: 1}, {at: 9, value: 0, ease: "inOutSine"}]} x={771} y={692.35}>
      <Path
        id="path"
        d="M4 86 C40 86 52 2 96 6 C130 9 128 26 150 22 C170 18 180 14 216 16"
        stroke="{md.sys.color.inverse-primary}"
        strokeWidth={5}
        trimEnd={[{at: 7.1, value: 0}, {at: 7.65, value: 1, ease: "outCubic"}]}
        x={-110}
        y={-45}
      />
      <Draw id="cv-draw" in={[ref("path")]} />
      <Output id="cv-out" in={ref("cv-draw")} />
    </Layer>
    <Rect
      id="hov"
      fill="{md.sys.color.primary}"
      h={168}
      opacity={[{at: 0.9, value: 0}, {at: 1.05, value: 0.2576, spring: "{md.sys.motion.spring.standard.effects.fast}"}, {at: 2, value: 0.2576}, {at: 2.15, value: 0, spring: "{md.sys.motion.spring.standard.effects.fast}"}]}
      radius={40}
      w={168}
      x={341}
      y={505}
    />
    <Rect
      id="hov-tag"
      fill="{md.sys.color.primary}"
      h={40}
      opacity={[{at: 0.95, value: 0}, {at: 1.1, value: 1, spring: "{md.sys.motion.spring.standard.effects.fast}"}]}
      radius={10}
      w={92}
      x={300}
      y={408}
    />
    <Text
      id="hov-tagt"
      align="center"
      color="{md.sys.color.on-primary}"
      font="flex"
      opacity={[{at: 0.95, value: 0}, {at: 1.1, value: 1, spring: "{md.sys.motion.spring.standard.effects.fast}"}]}
      size={24}
      text="logo"
      weight={600}
      x={300}
      y={408}
    />
    <Layer id="ring" opacity={[{at: 6.9, value: 1}, {at: 7.3, value: 0, ease: "inOutSine"}]} x={341} y={505}>
      <Path
        id="path"
        d="M130 18 C198 14 246 68 242 132 C238 198 184 244 126 240 C62 236 16 186 20 126 C24 72 74 26 146 24"
        stroke="{md.sys.color.tertiary}"
        strokeWidth={8}
        trimEnd={[{at: 1.3, value: 0}, {at: 2, value: 1, ease: "inOutSine"}]}
        x={-130}
        y={-130}
      />
      <Draw id="ring-draw" in={[ref("path")]} />
      <Output id="ring-out" in={ref("ring-draw")} />
    </Layer>
    <Rect
      id="fb-card"
      fill="{md.sys.color.surface-container-low}"
      h={780}
      opacity={[{at: 2.1, value: 0}, {at: 2.333, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
      radius={32}
      scale={[{at: 2.1, value: 0.85}, {at: 2.537, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      w={760}
      x={1400}
      y={540}
    />
    <Rect
      id="fb-c0"
      fill="{md.sys.color.secondary-container}"
      h={48}
      radius={14}
      scale={[{at: 2.216667, value: 0}, {at: 2.816667, value: 1, ease: "outBack(1.4)"}]}
      w={163}
      x={1137.5}
      y={206}
    />
    <Text
      id="fb-c0t"
      align="center"
      color="{md.sys.color.on-secondary-container}"
      font="flex"
      opacity={[{at: 2.216667, value: 0}, {at: 2.716667, value: 1, ease: "out(2)"}]}
      size={26}
      text="组件 logo"
      weight={600}
      x={1137.5}
      y={206}
    />
    <Text
      id="fb-c1"
      align="left"
      color="{md.sys.color.on-surface-variant}"
      font="flex"
      opacity={[{at: 2.283333, value: 0}, {at: 2.783333, value: 1, ease: "out(2)"}]}
      size={26}
      text="›  场景 intro  ›  整段 teaser"
      w={465}
      weight={500}
      x={1467.5}
      y={206}
    />
    <Layer id="fb-x" opacity={[{at: 2.283333, value: 0}, {at: 2.783333, value: 1, ease: "out(2)"}]} x={1732} y={206}>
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
      opacity={[{at: 2.333333, value: 0}, {at: 2.833333, value: 1, ease: "out(2)"}]}
      size={32}
      text="▣  2.20 s · f66"
      w={320}
      weight={600}
      x={1216}
      y={268}
    />
    <Rect
      id="fb-tr"
      fill="{md.sys.color.surface-container-highest}"
      h={24}
      radius={12}
      w={[{at: 2.4, value: 0}, {at: 2.762, value: 688, spring: "{md.sys.motion.spring.expressive.spatial.fast}"}]}
      x={1400}
      y={326}
    />
    <Rect
      id="fb-tr2"
      fill="{md.sys.color.primary}"
      h={24}
      radius={12}
      scale={[{at: 2.466667, value: 0}, {at: 3.066667, value: 1, ease: "outBack(1.4)"}]}
      w={90}
      x={1339.2}
      y={326}
    />
    <Rect
      id="fb-hd"
      fill="{md.sys.color.primary}"
      h={52}
      radius={4}
      scale={[{at: 2.466667, value: 0}, {at: 3.066667, value: 1, ease: "outBack(1.4)"}]}
      w={8}
      x={1285.2}
      y={326}
    />
    <Rect
      id="fb-b0"
      fill="{md.sys.color.surface-container-high}"
      h={64}
      radius={9999}
      scale={[{at: 2.516667, value: 0}, {at: 3.116667, value: 1, ease: "outBack(1.4)"}]}
      w={206}
      x={1159}
      y={400}
    />
    <Layer id="fb-b0i" opacity={[{at: 2.516667, value: 0}, {at: 3.016667, value: 1, ease: "out(2)"}]} x={1098} y={400}>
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
      opacity={[{at: 2.516667, value: 0}, {at: 3.016667, value: 1, ease: "out(2)"}]}
      size={26}
      text="只看这个"
      weight={500}
      x={1178}
      y={400}
    />
    <Rect
      id="fb-b1"
      fill="{md.sys.color.surface-container-high}"
      h={64}
      radius={9999}
      scale={[{at: 2.583333, value: 0}, {at: 3.183333, value: 1, ease: "outBack(1.4)"}]}
      w={232}
      x={1628}
      y={400}
    />
    <Layer id="fb-b1i" opacity={[{at: 2.583333, value: 0}, {at: 3.083333, value: 1, ease: "out(2)"}]} x={1554} y={400}>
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
      opacity={[{at: 2.583333, value: 0}, {at: 3.083333, value: 1, ease: "out(2)"}]}
      size={26}
      text="引用到对话"
      weight={500}
      x={1647}
      y={400}
    />
    <ElPanelCircleFbUp
      id="fb-up"
      scale={[{at: 2.633333, value: 0}, {at: 3.233333, value: 1.7, ease: "outBack(1.4)"}]}
      x={1096}
      y={490}
    />
    <ElPanelCircleFbDown
      id="fb-down"
      scale={[{at: 2.7, value: 0}, {at: 3.3, value: 1.7, ease: "outBack(1.4)"}]}
      x={1188}
      y={490}
    />
    <Rect
      id="fb-fo"
      fill="{md.sys.color.primary}"
      h={78}
      opacity={[{at: 3.2, value: 0}, {at: 3.35, value: 1, spring: "{md.sys.motion.spring.standard.effects.fast}"}]}
      radius={22}
      w={694}
      x={1400}
      y={582}
    />
    <Rect
      id="fb-f"
      fill="{md.sys.color.surface-container-high}"
      h={72}
      radius={20}
      scale={[{at: 2.766667, value: 0}, {at: 3.366667, value: 1, ease: "outBack(1.4)"}]}
      w={688}
      x={1400}
      y={582}
    />
    <Text
      id="fb-fph"
      align="left"
      color="{md.sys.color.on-surface-variant}"
      font="flex"
      opacity={[{at: 2.766667, value: 0}, {at: 3.266667, value: 1, ease: "out(2)"}, {at: 3.35, value: 1}, {at: 3.45, value: 0, ease: "outQuad"}]}
      size={26}
      text="说说哪里好、哪里不好"
      w={300}
      weight={400}
      x={1230}
      y={582}
    />
    <Text
      id="fb-fn"
      align="left"
      caret={[{at: 0, value: 1}, {at: 0.483333, value: 1}, {at: 0.5, value: 0}, {at: 0.983333, value: 0}, {at: 1, value: 1}, {at: 1.483333, value: 1}, {at: 1.5, value: 0}, {at: 1.983333, value: 0}, {at: 2, value: 1}, {at: 2.483333, value: 1}, {at: 2.5, value: 0}, {at: 2.983333, value: 0}, {at: 3, value: 1}, {at: 4.483333, value: 1}, {at: 4.5, value: 0}, {at: 4.983333, value: 0}, {at: 5, value: 1}, {at: 5.483333, value: 1}, {at: 5.5, value: 0}, {at: 5.983333, value: 0}, {at: 6, value: 1}, {at: 6.483333, value: 1}, {at: 6.5, value: 0}, {at: 6.983333, value: 0}, {at: 7, value: 1}, {at: 7.483333, value: 1}, {at: 7.5, value: 0}, {at: 7.983333, value: 0}, {at: 8, value: 1}, {at: 8.483333, value: 1}, {at: 8.5, value: 0}, {at: 8.983333, value: 0}]}
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 3.3, value: 0}, {at: 3.33, value: 1}]}
      size={28}
      text="标志再大一点"
      typed={[{at: 0, value: 0}, {at: 3.4, value: 0}, {at: 3.45, value: 1}, {at: 3.516667, value: 1}, {at: 3.533333, value: 1.1111}, {at: 3.566667, value: 1.7778}, {at: 3.583333, value: 2}, {at: 3.616667, value: 2}, {at: 3.633333, value: 2.2222}, {at: 3.666667, value: 2.8889}, {at: 3.683333, value: 3}, {at: 3.716667, value: 3}, {at: 3.766667, value: 4}, {at: 3.85, value: 4}, {at: 3.866667, value: 4.1111}, {at: 3.9, value: 4.7778}, {at: 3.916667, value: 5}, {at: 3.95, value: 5}, {at: 3.966667, value: 5.2222}, {at: 4, value: 5.8889}, {at: 4.016667, value: 6}, {at: 8.983333, value: 6}]}
      w={640}
      weight={500}
      x={1400}
      y={582}
    />
    <Rect
      id="fb-save"
      fill="{md.sys.color.primary}"
      h={72}
      radius={9999}
      scale={[{at: 0, value: 0}, {at: 2.816667, value: 0}, {at: 2.833333, value: 0.1178}, {at: 2.85, value: 0.227}, {at: 2.866667, value: 0.3278}, {at: 2.883333, value: 0.4206}, {at: 2.9, value: 0.5057}, {at: 2.916667, value: 0.5833}, {at: 2.933333, value: 0.6539}, {at: 2.95, value: 0.7177}, {at: 2.966667, value: 0.775}, {at: 2.983333, value: 0.8261}, {at: 3, value: 0.8714}, {at: 3.016667, value: 0.9111}, {at: 3.033333, value: 0.9456}, {at: 3.05, value: 0.9751}, {at: 3.066667, value: 1}, {at: 3.083333, value: 1.0206}, {at: 3.1, value: 1.0371}, {at: 3.116667, value: 1.05}, {at: 3.133333, value: 1.0595}, {at: 3.15, value: 1.0658}, {at: 3.166667, value: 1.0694}, {at: 3.183333, value: 1.0706}, {at: 3.2, value: 1.0695}, {at: 3.216667, value: 1.0667}, {at: 3.233333, value: 1.0622}, {at: 3.266667, value: 1.05}, {at: 3.316667, value: 1.0278}, {at: 3.35, value: 1.014}, {at: 3.366667, value: 1.0083}, {at: 3.383333, value: 1.0039}, {at: 3.4, value: 1.001}, {at: 3.416667, value: 1}, {at: 6, value: 1}, {at: 6.016667, value: 0.9933}, {at: 6.05, value: 0.9703}, {at: 6.066667, value: 0.9621}, {at: 6.083333, value: 0.9567}, {at: 6.1, value: 0.9597}, {at: 6.133333, value: 0.9799}, {at: 6.15, value: 0.9879}, {at: 6.166667, value: 0.9933}, {at: 6.183333, value: 0.9965}, {at: 6.2, value: 0.9984}, {at: 6.25, value: 1}, {at: 6.616667, value: 1}, {at: 8.983333, value: 1}]}
      w={140}
      x={1674}
      y={490}
    />
    <Group id="fb-save-r@clip">
      <Rect id="box" fill="#fff" h={72} off={true} radius={36} w={140} x={1674} y={490} />
      <Rect
        id="fb-save-r"
        fill="{md.sys.color.on-primary}"
        h={320}
        matte={ref("box")}
        opacity={[{at: 6, value: 0}, {at: 6.15, value: 0.24, spring: "{md.sys.motion.spring.standard.effects.fast}"}, {at: 6.2, value: 0.24}, {at: 6.529, value: 0, spring: "{md.sys.motion.spring.standard.effects.slow}"}]}
        radius={160}
        scale={[{at: 6, value: 0.08}, {at: 6.487, value: 1, spring: "{md.sys.motion.spring.standard.spatial.slow}"}]}
        w={320}
        x={1694}
        y={495}
      />
    </Group>
    <Layer
      id="fb-save-i"
      opacity={[{at: 2.816667, value: 0}, {at: 3.316667, value: 1, ease: "out(2)"}]}
      x={1636}
      y={490}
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
      opacity={[{at: 2.816667, value: 0}, {at: 3.316667, value: 1, ease: "out(2)"}]}
      size={28}
      text="记下"
      weight={600}
      x={1688}
      y={490}
    />
    <Rect
      id="fb-dr0"
      fill="{md.sys.color.surface-container-high}"
      h={56}
      radius={16}
      scale={[{at: 2.883333, value: 0}, {at: 3.483333, value: 1, ease: "outBack(1.4)"}]}
      w={56}
      x={1084}
      y={676}
    />
    <Layer
      id="fb-dr0i"
      scale={[{at: 2.883333, value: 0}, {at: 3.483333, value: 1, ease: "outBack(1.4)"}]}
      x={1084}
      y={676}
    >
      <Path id="path" d="M12 2 V22 M2 12 H22" stroke="{md.sys.color.on-surface}" strokeWidth={3.5} x={-12} y={-12} />
      <Draw id="fb-dr0i-draw" in={[ref("path")]} />
      <Output id="fb-dr0i-out" in={ref("fb-dr0i-draw")} />
    </Layer>
    <Rect
      id="fb-dr1"
      fill="{md.sys.color.surface-container-highest}"
      h={56}
      radius={16}
      scale={[{at: 2.933333, value: 0}, {at: 3.533333, value: 1, ease: "outBack(1.4)"}]}
      w={110}
      x={1179}
      y={676}
    />
    <Text
      id="fb-dr1t"
      align="center"
      color="{md.sys.color.on-surface}"
      font="flex"
      scale={[{at: 2.933333, value: 0}, {at: 3.533333, value: 1, ease: "outBack(1.4)"}]}
      size={26}
      text="可读性"
      weight={500}
      x={1179}
      y={676}
    />
    <Rect
      id="fb-dr2"
      fill="{md.sys.color.surface-container-highest}"
      h={56}
      radius={16}
      scale={[{at: 2.983333, value: 0}, {at: 3.583333, value: 1, ease: "outBack(1.4)"}]}
      w={[{at: 0, value: 84}, {at: 5.183333, value: 84}, {at: 5.2, value: 88.7}, {at: 5.216667, value: 99.76}, {at: 5.233333, value: 113.7}, {at: 5.25, value: 128.21}, {at: 5.266667, value: 141.89}, {at: 5.283333, value: 153.94}, {at: 5.3, value: 164.05}, {at: 5.316667, value: 172.18}, {at: 5.333333, value: 178.47}, {at: 5.35, value: 183.15}, {at: 5.366667, value: 186.49}, {at: 5.383333, value: 188.76}, {at: 5.4, value: 190.22}, {at: 5.416667, value: 191.06}, {at: 5.433333, value: 191.48}, {at: 5.45, value: 191.61}, {at: 5.466667, value: 191.55}, {at: 5.55, value: 190.57}, {at: 5.6, value: 190.18}, {at: 5.65, value: 190.02}, {at: 5.733333, value: 189.98}, {at: 5.75, value: 186.79}, {at: 5.766667, value: 179.28}, {at: 5.783333, value: 169.82}, {at: 5.8, value: 159.96}, {at: 5.816667, value: 150.68}, {at: 5.833333, value: 142.49}, {at: 5.85, value: 135.62}, {at: 5.866667, value: 130.1}, {at: 5.883333, value: 125.83}, {at: 5.9, value: 122.65}, {at: 5.916667, value: 120.38}, {at: 5.933333, value: 118.84}, {at: 5.95, value: 117.85}, {at: 5.966667, value: 117.28}, {at: 5.983333, value: 117}, {at: 6, value: 116.91}, {at: 6.033333, value: 117.06}, {at: 6.116667, value: 117.72}, {at: 6.2, value: 117.99}, {at: 7.066667, value: 118}, {at: 7.083333, value: 118}, {at: 7.283333, value: 118}, {at: 8.983333, value: 118}]}
      x={[{at: 5.183333, value: 1288}, {at: 5.620333, value: 1341, spring: "{md.sys.motion.spring.expressive.spatial.default}"}, {at: 5.733333, value: 1341}, {at: 6.170333, value: 1305, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      y={676}
    />
    <Text
      id="fb-dr2t"
      align="center"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 5.183333, value: 1}, {at: 5.333333, value: 0, spring: "{md.sys.motion.spring.standard.effects.fast}"}]}
      scale={[{at: 2.983333, value: 0}, {at: 3.583333, value: 1, ease: "outBack(1.4)"}]}
      size={26}
      text="节奏"
      weight={500}
      x={1288}
      y={676}
    />
    <Rect
      id="fb-dr2d"
      fill="{md.sys.color.primary}"
      h={56}
      opacity={[{at: 5.183333, value: 0}, {at: 5.333333, value: 1, spring: "{md.sys.motion.spring.standard.effects.fast}"}, {at: 5.733333, value: 1}, {at: 5.883333, value: 0, spring: "{md.sys.motion.spring.standard.effects.fast}"}]}
      radius={16}
      scale={[{at: 2.983333, value: 0}, {at: 3.583333, value: 1, ease: "outBack(1.4)"}]}
      w={[{at: 0, value: 84}, {at: 5.183333, value: 84}, {at: 5.2, value: 88.7}, {at: 5.216667, value: 99.76}, {at: 5.233333, value: 113.7}, {at: 5.25, value: 128.21}, {at: 5.266667, value: 141.89}, {at: 5.283333, value: 153.94}, {at: 5.3, value: 164.05}, {at: 5.316667, value: 172.18}, {at: 5.333333, value: 178.47}, {at: 5.35, value: 183.15}, {at: 5.366667, value: 186.49}, {at: 5.383333, value: 188.76}, {at: 5.4, value: 190.22}, {at: 5.416667, value: 191.06}, {at: 5.433333, value: 191.48}, {at: 5.45, value: 191.61}, {at: 5.466667, value: 191.55}, {at: 5.55, value: 190.57}, {at: 5.6, value: 190.18}, {at: 5.65, value: 190.02}, {at: 5.733333, value: 189.98}, {at: 5.75, value: 186.79}, {at: 5.766667, value: 179.28}, {at: 5.783333, value: 169.82}, {at: 5.8, value: 159.96}, {at: 5.816667, value: 150.68}, {at: 5.833333, value: 142.49}, {at: 5.85, value: 135.62}, {at: 5.866667, value: 130.1}, {at: 5.883333, value: 125.83}, {at: 5.9, value: 122.65}, {at: 5.916667, value: 120.38}, {at: 5.933333, value: 118.84}, {at: 5.95, value: 117.85}, {at: 5.966667, value: 117.28}, {at: 5.983333, value: 117}, {at: 6, value: 116.91}, {at: 6.033333, value: 117.06}, {at: 6.116667, value: 117.72}, {at: 6.2, value: 117.99}, {at: 7.066667, value: 118}, {at: 7.083333, value: 118}, {at: 7.283333, value: 118}, {at: 8.983333, value: 118}]}
      x={[{at: 5.183333, value: 1288}, {at: 5.620333, value: 1341, spring: "{md.sys.motion.spring.expressive.spatial.default}"}, {at: 5.733333, value: 1341}, {at: 6.170333, value: 1305, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      y={676}
    />
    <Rect
      id="fb-dr2s"
      fill="{md.sys.color.primary-container}"
      h={56}
      opacity={[{at: 5.733333, value: 0}, {at: 5.883333, value: 1, spring: "{md.sys.motion.spring.standard.effects.fast}"}]}
      radius={16}
      scale={[{at: 0, value: 0}, {at: 2.983333, value: 0}, {at: 3, value: 0.1178}, {at: 3.016667, value: 0.227}, {at: 3.033333, value: 0.3278}, {at: 3.05, value: 0.4206}, {at: 3.066667, value: 0.5057}, {at: 3.083333, value: 0.5833}, {at: 3.1, value: 0.6539}, {at: 3.116667, value: 0.7177}, {at: 3.133333, value: 0.775}, {at: 3.15, value: 0.8261}, {at: 3.166667, value: 0.8714}, {at: 3.183333, value: 0.9111}, {at: 3.2, value: 0.9456}, {at: 3.216667, value: 0.9751}, {at: 3.233333, value: 1}, {at: 3.25, value: 1.0206}, {at: 3.266667, value: 1.0371}, {at: 3.283333, value: 1.05}, {at: 3.3, value: 1.0595}, {at: 3.316667, value: 1.0658}, {at: 3.333333, value: 1.0694}, {at: 3.35, value: 1.0706}, {at: 3.366667, value: 1.0695}, {at: 3.383333, value: 1.0667}, {at: 3.4, value: 1.0622}, {at: 3.433333, value: 1.05}, {at: 3.483333, value: 1.0278}, {at: 3.516667, value: 1.014}, {at: 3.533333, value: 1.0083}, {at: 3.55, value: 1.0039}, {at: 3.566667, value: 1.001}, {at: 3.583333, value: 1}, {at: 5.733333, value: 1}, {at: 5.75, value: 0.9933}, {at: 5.783333, value: 0.9703}, {at: 5.8, value: 0.9621}, {at: 5.816667, value: 0.9567}, {at: 5.833333, value: 0.9597}, {at: 5.866667, value: 0.9799}, {at: 5.883333, value: 0.9879}, {at: 5.9, value: 0.9933}, {at: 5.916667, value: 0.9965}, {at: 5.933333, value: 0.9984}, {at: 5.983333, value: 1}, {at: 6.35, value: 1}, {at: 8.983333, value: 1}]}
      w={[{at: 0, value: 84}, {at: 5.183333, value: 84}, {at: 5.2, value: 88.7}, {at: 5.216667, value: 99.76}, {at: 5.233333, value: 113.7}, {at: 5.25, value: 128.21}, {at: 5.266667, value: 141.89}, {at: 5.283333, value: 153.94}, {at: 5.3, value: 164.05}, {at: 5.316667, value: 172.18}, {at: 5.333333, value: 178.47}, {at: 5.35, value: 183.15}, {at: 5.366667, value: 186.49}, {at: 5.383333, value: 188.76}, {at: 5.4, value: 190.22}, {at: 5.416667, value: 191.06}, {at: 5.433333, value: 191.48}, {at: 5.45, value: 191.61}, {at: 5.466667, value: 191.55}, {at: 5.55, value: 190.57}, {at: 5.6, value: 190.18}, {at: 5.65, value: 190.02}, {at: 5.733333, value: 189.98}, {at: 5.75, value: 186.79}, {at: 5.766667, value: 179.28}, {at: 5.783333, value: 169.82}, {at: 5.8, value: 159.96}, {at: 5.816667, value: 150.68}, {at: 5.833333, value: 142.49}, {at: 5.85, value: 135.62}, {at: 5.866667, value: 130.1}, {at: 5.883333, value: 125.83}, {at: 5.9, value: 122.65}, {at: 5.916667, value: 120.38}, {at: 5.933333, value: 118.84}, {at: 5.95, value: 117.85}, {at: 5.966667, value: 117.28}, {at: 5.983333, value: 117}, {at: 6, value: 116.91}, {at: 6.033333, value: 117.06}, {at: 6.116667, value: 117.72}, {at: 6.2, value: 117.99}, {at: 7.066667, value: 118}, {at: 7.083333, value: 118}, {at: 7.283333, value: 118}, {at: 8.983333, value: 118}]}
      x={[{at: 5.183333, value: 1288}, {at: 5.620333, value: 1341, spring: "{md.sys.motion.spring.expressive.spatial.default}"}, {at: 5.733333, value: 1341}, {at: 6.170333, value: 1305, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      y={676}
    />
    <Text
      id="fb-dr2td"
      align="center"
      color="{md.sys.color.on-primary}"
      font="flex"
      opacity={[{at: 5.183333, value: 0}, {at: 5.333333, value: 1, spring: "{md.sys.motion.spring.standard.effects.fast}"}, {at: 5.733333, value: 1}, {at: 5.883333, value: 0, spring: "{md.sys.motion.spring.standard.effects.fast}"}]}
      scale={[{at: 2.983333, value: 0}, {at: 3.583333, value: 1, ease: "outBack(1.4)"}]}
      size={26}
      text="节奏"
      weight={500}
      x={1288}
      y={676}
    />
    <Text
      id="fb-dr2ts"
      align="center"
      color="{md.sys.color.on-primary-container}"
      font="flex"
      opacity={[{at: 5.733333, value: 0}, {at: 5.883333, value: 1, spring: "{md.sys.motion.spring.standard.effects.fast}"}]}
      scale={[{at: 2.983333, value: 0}, {at: 3.583333, value: 1, ease: "outBack(1.4)"}]}
      size={26}
      text="节奏"
      weight={500}
      x={1288}
      y={676}
    />
    <Rect
      id="fb-dr2k0"
      fill="{md.sys.color.on-primary}"
      h={22}
      opacity={[{at: 0, value: 0}, {at: 5.216667, value: 0}, {at: 5.233333, value: 0.0823}, {at: 5.25, value: 0.1826}, {at: 5.266667, value: 0.2438}, {at: 5.283333, value: 0.4738}, {at: 5.3, value: 0.7218}, {at: 5.316667, value: 0.8681}, {at: 5.333333, value: 0.9411}, {at: 5.35, value: 0.9747}, {at: 5.366667, value: 0.9894}, {at: 5.383333, value: 0.9957}, {at: 5.433333, value: 0.9997}, {at: 5.566667, value: 1}, {at: 5.733333, value: 1}, {at: 5.75, value: 0.7257}, {at: 5.766667, value: 0.3914}, {at: 5.783333, value: 0.1872}, {at: 5.8, value: 0.0839}, {at: 5.816667, value: 0.0361}, {at: 5.833333, value: 0.0151}, {at: 5.85, value: 0.0062}, {at: 5.866667, value: 0.0025}, {at: 6.116667, value: 0}, {at: 8.983333, value: 0}]}
      radius={3}
      scale={[{at: 2.983333, value: 0}, {at: 3.583333, value: 1, ease: "outBack(1.4)"}]}
      w={6}
      x={1331}
      y={676}
    />
    <Rect
      id="fb-dr2k1"
      fill="{md.sys.color.on-primary}"
      h={22}
      opacity={[{at: 0, value: 0}, {at: 5.216667, value: 0}, {at: 5.233333, value: 0.0823}, {at: 5.25, value: 0.1826}, {at: 5.266667, value: 0.2438}, {at: 5.283333, value: 0.4738}, {at: 5.3, value: 0.7218}, {at: 5.316667, value: 0.8681}, {at: 5.333333, value: 0.9411}, {at: 5.35, value: 0.9747}, {at: 5.366667, value: 0.9894}, {at: 5.383333, value: 0.9957}, {at: 5.433333, value: 0.9997}, {at: 5.566667, value: 1}, {at: 5.733333, value: 1}, {at: 5.75, value: 0.7257}, {at: 5.766667, value: 0.3914}, {at: 5.783333, value: 0.1872}, {at: 5.8, value: 0.0839}, {at: 5.816667, value: 0.0361}, {at: 5.833333, value: 0.0151}, {at: 5.85, value: 0.0062}, {at: 5.866667, value: 0.0025}, {at: 6.116667, value: 0}, {at: 8.983333, value: 0}]}
      radius={3}
      scale={[{at: 2.983333, value: 0}, {at: 3.583333, value: 1, ease: "outBack(1.4)"}]}
      w={6}
      x={1343}
      y={676}
    />
    <Rect
      id="fb-dr2k2"
      fill="{md.sys.color.on-primary}"
      h={22}
      opacity={[{at: 0, value: 0}, {at: 5.216667, value: 0}, {at: 5.233333, value: 0.0823}, {at: 5.25, value: 0.1826}, {at: 5.266667, value: 0.2438}, {at: 5.283333, value: 0.4738}, {at: 5.3, value: 0.7218}, {at: 5.316667, value: 0.8681}, {at: 5.333333, value: 0.9411}, {at: 5.35, value: 0.9747}, {at: 5.366667, value: 0.9894}, {at: 5.383333, value: 0.9957}, {at: 5.433333, value: 0.9997}, {at: 5.566667, value: 1}, {at: 5.733333, value: 1}, {at: 5.75, value: 0.7257}, {at: 5.766667, value: 0.3914}, {at: 5.783333, value: 0.1872}, {at: 5.8, value: 0.0839}, {at: 5.816667, value: 0.0361}, {at: 5.833333, value: 0.0151}, {at: 5.85, value: 0.0062}, {at: 5.866667, value: 0.0025}, {at: 6.116667, value: 0}, {at: 8.983333, value: 0}]}
      radius={3}
      scale={[{at: 2.983333, value: 0}, {at: 3.583333, value: 1, ease: "outBack(1.4)"}]}
      w={6}
      x={1355}
      y={676}
    />
    <Rect
      id="fb-dr2k3"
      fill="{md.sys.color.on-primary}"
      h={22}
      opacity={[{at: 0, value: 0}, {at: 5.216667, value: 0}, {at: 5.233333, value: 0.0823}, {at: 5.25, value: 0.1826}, {at: 5.266667, value: 0.2438}, {at: 5.283333, value: 0.2817}, {at: 5.3, value: 0.2958}, {at: 5.316667, value: 0.2992}, {at: 5.433333, value: 0.3}, {at: 5.45, value: 0.492}, {at: 5.466667, value: 0.726}, {at: 5.483333, value: 0.869}, {at: 5.5, value: 0.9413}, {at: 5.516667, value: 0.9748}, {at: 5.533333, value: 0.9895}, {at: 5.566667, value: 0.9983}, {at: 5.733333, value: 1}, {at: 5.75, value: 0.7257}, {at: 5.766667, value: 0.3914}, {at: 5.783333, value: 0.1872}, {at: 5.8, value: 0.0839}, {at: 5.816667, value: 0.0361}, {at: 5.833333, value: 0.0151}, {at: 5.85, value: 0.0062}, {at: 5.866667, value: 0.0025}, {at: 6.116667, value: 0}, {at: 8.983333, value: 0}]}
      radius={3}
      scale={[{at: 2.983333, value: 0}, {at: 3.583333, value: 1, ease: "outBack(1.4)"}]}
      w={6}
      x={1367}
      y={676}
    />
    <Rect
      id="fb-dr2k4"
      fill="{md.sys.color.on-primary}"
      h={22}
      opacity={[{at: 0, value: 0}, {at: 5.216667, value: 0}, {at: 5.233333, value: 0.0823}, {at: 5.25, value: 0.1826}, {at: 5.266667, value: 0.2438}, {at: 5.283333, value: 0.2817}, {at: 5.3, value: 0.2958}, {at: 5.316667, value: 0.2992}, {at: 5.45, value: 0.3}, {at: 5.733333, value: 0.3}, {at: 5.75, value: 0.2177}, {at: 5.766667, value: 0.1174}, {at: 5.783333, value: 0.0562}, {at: 5.8, value: 0.0252}, {at: 5.816667, value: 0.0108}, {at: 5.833333, value: 0.0045}, {at: 5.866667, value: 0.0007}, {at: 6.1, value: 0}, {at: 8.983333, value: 0}]}
      radius={3}
      scale={[{at: 2.983333, value: 0}, {at: 3.583333, value: 1, ease: "outBack(1.4)"}]}
      w={6}
      x={1379}
      y={676}
    />
    <Text
      id="fb-dr2n0"
      align="center"
      color="{md.sys.color.on-primary}"
      font="flex"
      opacity={[{at: 5.266667, value: 0}, {at: 5.296667, value: 1}, {at: 5.433333, value: 1}, {at: 5.463333, value: 0}]}
      scale={[{at: 2.983333, value: 0}, {at: 3.583333, value: 1, ease: "outBack(1.4)"}]}
      size={28}
      text="3"
      weight={700}
      x={1400}
      y={676}
    />
    <Text
      id="fb-dr2n1"
      align="center"
      color="{md.sys.color.on-primary}"
      font="flex"
      opacity={[{at: 5.433333, value: 0}, {at: 5.463333, value: 1}, {at: 5.733333, value: 1}, {at: 5.763333, value: 0}]}
      scale={[{at: 2.983333, value: 0}, {at: 3.583333, value: 1, ease: "outBack(1.4)"}]}
      size={28}
      text="4"
      weight={700}
      x={1400}
      y={676}
    />
    <Text
      id="fb-dr2nf"
      align="center"
      color="{md.sys.color.on-primary-container}"
      font="flex"
      opacity={[{at: 5.733333, value: 0}, {at: 5.883333, value: 1, spring: "{md.sys.motion.spring.standard.effects.fast}"}]}
      scale={[{at: 2.983333, value: 0}, {at: 3.583333, value: 1, ease: "outBack(1.4)"}]}
      size={28}
      text="4"
      weight={700}
      x={1336}
      y={676}
    />
    <Rect
      id="fb-dr3"
      fill="{md.sys.color.surface-container-highest}"
      h={56}
      radius={16}
      scale={[{at: 3.033333, value: 0}, {at: 3.633333, value: 1, ease: "outBack(1.4)"}]}
      w={[{at: 0, value: 110}, {at: 4.533333, value: 110}, {at: 4.55, value: 114.7}, {at: 4.566667, value: 125.76}, {at: 4.583333, value: 139.7}, {at: 4.6, value: 154.21}, {at: 4.616667, value: 167.89}, {at: 4.633333, value: 179.94}, {at: 4.65, value: 190.05}, {at: 4.666667, value: 198.18}, {at: 4.683333, value: 204.47}, {at: 4.7, value: 209.15}, {at: 4.716667, value: 212.49}, {at: 4.733333, value: 214.76}, {at: 4.75, value: 216.22}, {at: 4.766667, value: 217.06}, {at: 4.783333, value: 217.48}, {at: 4.8, value: 217.61}, {at: 4.816667, value: 217.55}, {at: 4.9, value: 216.57}, {at: 4.95, value: 216.18}, {at: 5, value: 216.02}, {at: 5.083333, value: 215.98}, {at: 5.1, value: 212.79}, {at: 5.116667, value: 205.28}, {at: 5.133333, value: 195.82}, {at: 5.15, value: 185.96}, {at: 5.166667, value: 176.68}, {at: 5.183333, value: 168.49}, {at: 5.2, value: 161.62}, {at: 5.216667, value: 156.1}, {at: 5.233333, value: 151.83}, {at: 5.25, value: 148.65}, {at: 5.266667, value: 146.38}, {at: 5.283333, value: 144.84}, {at: 5.3, value: 143.85}, {at: 5.316667, value: 143.28}, {at: 5.333333, value: 143}, {at: 5.35, value: 142.91}, {at: 5.383333, value: 143.06}, {at: 5.466667, value: 143.72}, {at: 5.55, value: 143.99}, {at: 6.416667, value: 144}, {at: 6.433333, value: 144}, {at: 6.633333, value: 144}, {at: 8.983333, value: 144}]}
      x={[{at: 0, value: 1397}, {at: 4.533333, value: 1397}, {at: 4.55, value: 1399.35}, {at: 4.566667, value: 1404.88}, {at: 4.583333, value: 1411.85}, {at: 4.6, value: 1419.11}, {at: 4.616667, value: 1425.94}, {at: 4.633333, value: 1431.97}, {at: 4.65, value: 1437.03}, {at: 4.666667, value: 1441.09}, {at: 4.683333, value: 1444.24}, {at: 4.7, value: 1446.57}, {at: 4.716667, value: 1448.25}, {at: 4.733333, value: 1449.38}, {at: 4.75, value: 1450.11}, {at: 4.766667, value: 1450.53}, {at: 4.783333, value: 1450.74}, {at: 4.8, value: 1450.8}, {at: 4.816667, value: 1450.78}, {at: 4.9, value: 1450.28}, {at: 4.95, value: 1450.09}, {at: 5.083333, value: 1449.99}, {at: 5.1, value: 1448.39}, {at: 5.116667, value: 1444.64}, {at: 5.133333, value: 1439.91}, {at: 5.15, value: 1434.98}, {at: 5.166667, value: 1430.34}, {at: 5.183333, value: 1426.24}, {at: 5.2, value: 1427.12}, {at: 5.216667, value: 1434.91}, {at: 5.233333, value: 1446.52}, {at: 5.25, value: 1459.57}, {at: 5.266667, value: 1472.43}, {at: 5.283333, value: 1484.08}, {at: 5.3, value: 1494.03}, {at: 5.316667, value: 1502.12}, {at: 5.333333, value: 1508.42}, {at: 5.35, value: 1513.11}, {at: 5.366667, value: 1516.47}, {at: 5.383333, value: 1518.76}, {at: 5.4, value: 1520.22}, {at: 5.416667, value: 1521.07}, {at: 5.433333, value: 1521.48}, {at: 5.45, value: 1521.61}, {at: 5.466667, value: 1521.55}, {at: 5.55, value: 1520.57}, {at: 5.6, value: 1520.18}, {at: 5.65, value: 1520.02}, {at: 5.733333, value: 1519.98}, {at: 5.75, value: 1516.79}, {at: 5.766667, value: 1509.28}, {at: 5.783333, value: 1499.82}, {at: 5.8, value: 1489.96}, {at: 5.816667, value: 1480.68}, {at: 5.833333, value: 1472.49}, {at: 5.85, value: 1465.62}, {at: 5.866667, value: 1460.1}, {at: 5.883333, value: 1455.83}, {at: 5.9, value: 1452.65}, {at: 5.916667, value: 1450.38}, {at: 5.933333, value: 1448.84}, {at: 5.95, value: 1447.85}, {at: 5.966667, value: 1447.28}, {at: 5.983333, value: 1447}, {at: 6, value: 1446.91}, {at: 6.033333, value: 1447.06}, {at: 6.116667, value: 1447.72}, {at: 6.2, value: 1447.99}, {at: 7.066667, value: 1448}, {at: 7.083333, value: 1448}, {at: 7.283333, value: 1448}, {at: 8.983333, value: 1448}]}
      y={676}
    />
    <Text
      id="fb-dr3t"
      align="center"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 4.533333, value: 1}, {at: 4.683333, value: 0, spring: "{md.sys.motion.spring.standard.effects.fast}"}]}
      scale={[{at: 3.033333, value: 0}, {at: 3.633333, value: 1, ease: "outBack(1.4)"}]}
      size={26}
      text="品牌感"
      weight={500}
      x={[{at: 0, value: 1397}, {at: 5.183333, value: 1397}, {at: 5.2, value: 1401.7}, {at: 5.216667, value: 1412.76}, {at: 5.233333, value: 1426.7}, {at: 5.25, value: 1441.21}, {at: 5.266667, value: 1454.89}, {at: 5.283333, value: 1466.94}, {at: 5.3, value: 1477.05}, {at: 5.316667, value: 1485.18}, {at: 5.333333, value: 1491.47}, {at: 5.35, value: 1496.15}, {at: 5.366667, value: 1499.49}, {at: 5.383333, value: 1501.76}, {at: 5.4, value: 1503.22}, {at: 5.416667, value: 1504.06}, {at: 5.433333, value: 1504.48}, {at: 5.45, value: 1504.61}, {at: 5.466667, value: 1504.55}, {at: 5.55, value: 1503.57}, {at: 5.6, value: 1503.18}, {at: 5.65, value: 1503.02}, {at: 5.733333, value: 1502.98}, {at: 5.75, value: 1499.79}, {at: 5.766667, value: 1492.28}, {at: 5.783333, value: 1482.82}, {at: 5.8, value: 1472.96}, {at: 5.816667, value: 1463.68}, {at: 5.833333, value: 1455.49}, {at: 5.85, value: 1448.62}, {at: 5.866667, value: 1443.1}, {at: 5.883333, value: 1438.83}, {at: 5.9, value: 1435.65}, {at: 5.916667, value: 1433.38}, {at: 5.933333, value: 1431.84}, {at: 5.95, value: 1430.85}, {at: 5.966667, value: 1430.28}, {at: 5.983333, value: 1430}, {at: 6, value: 1429.91}, {at: 6.033333, value: 1430.06}, {at: 6.116667, value: 1430.72}, {at: 6.2, value: 1430.99}, {at: 7.066667, value: 1431}, {at: 7.083333, value: 1431}, {at: 7.283333, value: 1431}, {at: 8.983333, value: 1431}]}
      y={676}
    />
    <Rect
      id="fb-dr3d"
      fill="{md.sys.color.primary}"
      h={56}
      opacity={[{at: 4.533333, value: 0}, {at: 4.683333, value: 1, spring: "{md.sys.motion.spring.standard.effects.fast}"}, {at: 5.083333, value: 1}, {at: 5.233333, value: 0, spring: "{md.sys.motion.spring.standard.effects.fast}"}]}
      radius={16}
      scale={[{at: 3.033333, value: 0}, {at: 3.633333, value: 1, ease: "outBack(1.4)"}]}
      w={[{at: 0, value: 110}, {at: 4.533333, value: 110}, {at: 4.55, value: 114.7}, {at: 4.566667, value: 125.76}, {at: 4.583333, value: 139.7}, {at: 4.6, value: 154.21}, {at: 4.616667, value: 167.89}, {at: 4.633333, value: 179.94}, {at: 4.65, value: 190.05}, {at: 4.666667, value: 198.18}, {at: 4.683333, value: 204.47}, {at: 4.7, value: 209.15}, {at: 4.716667, value: 212.49}, {at: 4.733333, value: 214.76}, {at: 4.75, value: 216.22}, {at: 4.766667, value: 217.06}, {at: 4.783333, value: 217.48}, {at: 4.8, value: 217.61}, {at: 4.816667, value: 217.55}, {at: 4.9, value: 216.57}, {at: 4.95, value: 216.18}, {at: 5, value: 216.02}, {at: 5.083333, value: 215.98}, {at: 5.1, value: 212.79}, {at: 5.116667, value: 205.28}, {at: 5.133333, value: 195.82}, {at: 5.15, value: 185.96}, {at: 5.166667, value: 176.68}, {at: 5.183333, value: 168.49}, {at: 5.2, value: 161.62}, {at: 5.216667, value: 156.1}, {at: 5.233333, value: 151.83}, {at: 5.25, value: 148.65}, {at: 5.266667, value: 146.38}, {at: 5.283333, value: 144.84}, {at: 5.3, value: 143.85}, {at: 5.316667, value: 143.28}, {at: 5.333333, value: 143}, {at: 5.35, value: 142.91}, {at: 5.383333, value: 143.06}, {at: 5.466667, value: 143.72}, {at: 5.55, value: 143.99}, {at: 6.416667, value: 144}, {at: 6.433333, value: 144}, {at: 6.633333, value: 144}, {at: 8.983333, value: 144}]}
      x={[{at: 0, value: 1397}, {at: 4.533333, value: 1397}, {at: 4.55, value: 1399.35}, {at: 4.566667, value: 1404.88}, {at: 4.583333, value: 1411.85}, {at: 4.6, value: 1419.11}, {at: 4.616667, value: 1425.94}, {at: 4.633333, value: 1431.97}, {at: 4.65, value: 1437.03}, {at: 4.666667, value: 1441.09}, {at: 4.683333, value: 1444.24}, {at: 4.7, value: 1446.57}, {at: 4.716667, value: 1448.25}, {at: 4.733333, value: 1449.38}, {at: 4.75, value: 1450.11}, {at: 4.766667, value: 1450.53}, {at: 4.783333, value: 1450.74}, {at: 4.8, value: 1450.8}, {at: 4.816667, value: 1450.78}, {at: 4.9, value: 1450.28}, {at: 4.95, value: 1450.09}, {at: 5.083333, value: 1449.99}, {at: 5.1, value: 1448.39}, {at: 5.116667, value: 1444.64}, {at: 5.133333, value: 1439.91}, {at: 5.15, value: 1434.98}, {at: 5.166667, value: 1430.34}, {at: 5.183333, value: 1426.24}, {at: 5.2, value: 1427.12}, {at: 5.216667, value: 1434.91}, {at: 5.233333, value: 1446.52}, {at: 5.25, value: 1459.57}, {at: 5.266667, value: 1472.43}, {at: 5.283333, value: 1484.08}, {at: 5.3, value: 1494.03}, {at: 5.316667, value: 1502.12}, {at: 5.333333, value: 1508.42}, {at: 5.35, value: 1513.11}, {at: 5.366667, value: 1516.47}, {at: 5.383333, value: 1518.76}, {at: 5.4, value: 1520.22}, {at: 5.416667, value: 1521.07}, {at: 5.433333, value: 1521.48}, {at: 5.45, value: 1521.61}, {at: 5.466667, value: 1521.55}, {at: 5.55, value: 1520.57}, {at: 5.6, value: 1520.18}, {at: 5.65, value: 1520.02}, {at: 5.733333, value: 1519.98}, {at: 5.75, value: 1516.79}, {at: 5.766667, value: 1509.28}, {at: 5.783333, value: 1499.82}, {at: 5.8, value: 1489.96}, {at: 5.816667, value: 1480.68}, {at: 5.833333, value: 1472.49}, {at: 5.85, value: 1465.62}, {at: 5.866667, value: 1460.1}, {at: 5.883333, value: 1455.83}, {at: 5.9, value: 1452.65}, {at: 5.916667, value: 1450.38}, {at: 5.933333, value: 1448.84}, {at: 5.95, value: 1447.85}, {at: 5.966667, value: 1447.28}, {at: 5.983333, value: 1447}, {at: 6, value: 1446.91}, {at: 6.033333, value: 1447.06}, {at: 6.116667, value: 1447.72}, {at: 6.2, value: 1447.99}, {at: 7.066667, value: 1448}, {at: 7.083333, value: 1448}, {at: 7.283333, value: 1448}, {at: 8.983333, value: 1448}]}
      y={676}
    />
    <Rect
      id="fb-dr3s"
      fill="{md.sys.color.primary-container}"
      h={56}
      opacity={[{at: 5.083333, value: 0}, {at: 5.233333, value: 1, spring: "{md.sys.motion.spring.standard.effects.fast}"}]}
      radius={16}
      scale={[{at: 0, value: 0}, {at: 3.033333, value: 0}, {at: 3.05, value: 0.1178}, {at: 3.066667, value: 0.227}, {at: 3.083333, value: 0.3278}, {at: 3.1, value: 0.4206}, {at: 3.116667, value: 0.5057}, {at: 3.133333, value: 0.5833}, {at: 3.15, value: 0.6539}, {at: 3.166667, value: 0.7177}, {at: 3.183333, value: 0.775}, {at: 3.2, value: 0.8261}, {at: 3.216667, value: 0.8714}, {at: 3.233333, value: 0.9111}, {at: 3.25, value: 0.9456}, {at: 3.266667, value: 0.9751}, {at: 3.283333, value: 1}, {at: 3.3, value: 1.0206}, {at: 3.316667, value: 1.0371}, {at: 3.333333, value: 1.05}, {at: 3.35, value: 1.0595}, {at: 3.366667, value: 1.0658}, {at: 3.383333, value: 1.0694}, {at: 3.4, value: 1.0706}, {at: 3.416667, value: 1.0695}, {at: 3.433333, value: 1.0667}, {at: 3.45, value: 1.0622}, {at: 3.483333, value: 1.05}, {at: 3.55, value: 1.0206}, {at: 3.583333, value: 1.0083}, {at: 3.6, value: 1.0039}, {at: 3.616667, value: 1.001}, {at: 3.633333, value: 1}, {at: 5.083333, value: 1}, {at: 5.1, value: 0.9933}, {at: 5.133333, value: 0.9703}, {at: 5.15, value: 0.9621}, {at: 5.166667, value: 0.9567}, {at: 5.183333, value: 0.9597}, {at: 5.216667, value: 0.9799}, {at: 5.233333, value: 0.9879}, {at: 5.25, value: 0.9933}, {at: 5.266667, value: 0.9965}, {at: 5.283333, value: 0.9984}, {at: 5.333333, value: 1}, {at: 5.7, value: 1}, {at: 8.983333, value: 1}]}
      w={[{at: 0, value: 110}, {at: 4.533333, value: 110}, {at: 4.55, value: 114.7}, {at: 4.566667, value: 125.76}, {at: 4.583333, value: 139.7}, {at: 4.6, value: 154.21}, {at: 4.616667, value: 167.89}, {at: 4.633333, value: 179.94}, {at: 4.65, value: 190.05}, {at: 4.666667, value: 198.18}, {at: 4.683333, value: 204.47}, {at: 4.7, value: 209.15}, {at: 4.716667, value: 212.49}, {at: 4.733333, value: 214.76}, {at: 4.75, value: 216.22}, {at: 4.766667, value: 217.06}, {at: 4.783333, value: 217.48}, {at: 4.8, value: 217.61}, {at: 4.816667, value: 217.55}, {at: 4.9, value: 216.57}, {at: 4.95, value: 216.18}, {at: 5, value: 216.02}, {at: 5.083333, value: 215.98}, {at: 5.1, value: 212.79}, {at: 5.116667, value: 205.28}, {at: 5.133333, value: 195.82}, {at: 5.15, value: 185.96}, {at: 5.166667, value: 176.68}, {at: 5.183333, value: 168.49}, {at: 5.2, value: 161.62}, {at: 5.216667, value: 156.1}, {at: 5.233333, value: 151.83}, {at: 5.25, value: 148.65}, {at: 5.266667, value: 146.38}, {at: 5.283333, value: 144.84}, {at: 5.3, value: 143.85}, {at: 5.316667, value: 143.28}, {at: 5.333333, value: 143}, {at: 5.35, value: 142.91}, {at: 5.383333, value: 143.06}, {at: 5.466667, value: 143.72}, {at: 5.55, value: 143.99}, {at: 6.416667, value: 144}, {at: 6.433333, value: 144}, {at: 6.633333, value: 144}, {at: 8.983333, value: 144}]}
      x={[{at: 0, value: 1397}, {at: 4.533333, value: 1397}, {at: 4.55, value: 1399.35}, {at: 4.566667, value: 1404.88}, {at: 4.583333, value: 1411.85}, {at: 4.6, value: 1419.11}, {at: 4.616667, value: 1425.94}, {at: 4.633333, value: 1431.97}, {at: 4.65, value: 1437.03}, {at: 4.666667, value: 1441.09}, {at: 4.683333, value: 1444.24}, {at: 4.7, value: 1446.57}, {at: 4.716667, value: 1448.25}, {at: 4.733333, value: 1449.38}, {at: 4.75, value: 1450.11}, {at: 4.766667, value: 1450.53}, {at: 4.783333, value: 1450.74}, {at: 4.8, value: 1450.8}, {at: 4.816667, value: 1450.78}, {at: 4.9, value: 1450.28}, {at: 4.95, value: 1450.09}, {at: 5.083333, value: 1449.99}, {at: 5.1, value: 1448.39}, {at: 5.116667, value: 1444.64}, {at: 5.133333, value: 1439.91}, {at: 5.15, value: 1434.98}, {at: 5.166667, value: 1430.34}, {at: 5.183333, value: 1426.24}, {at: 5.2, value: 1427.12}, {at: 5.216667, value: 1434.91}, {at: 5.233333, value: 1446.52}, {at: 5.25, value: 1459.57}, {at: 5.266667, value: 1472.43}, {at: 5.283333, value: 1484.08}, {at: 5.3, value: 1494.03}, {at: 5.316667, value: 1502.12}, {at: 5.333333, value: 1508.42}, {at: 5.35, value: 1513.11}, {at: 5.366667, value: 1516.47}, {at: 5.383333, value: 1518.76}, {at: 5.4, value: 1520.22}, {at: 5.416667, value: 1521.07}, {at: 5.433333, value: 1521.48}, {at: 5.45, value: 1521.61}, {at: 5.466667, value: 1521.55}, {at: 5.55, value: 1520.57}, {at: 5.6, value: 1520.18}, {at: 5.65, value: 1520.02}, {at: 5.733333, value: 1519.98}, {at: 5.75, value: 1516.79}, {at: 5.766667, value: 1509.28}, {at: 5.783333, value: 1499.82}, {at: 5.8, value: 1489.96}, {at: 5.816667, value: 1480.68}, {at: 5.833333, value: 1472.49}, {at: 5.85, value: 1465.62}, {at: 5.866667, value: 1460.1}, {at: 5.883333, value: 1455.83}, {at: 5.9, value: 1452.65}, {at: 5.916667, value: 1450.38}, {at: 5.933333, value: 1448.84}, {at: 5.95, value: 1447.85}, {at: 5.966667, value: 1447.28}, {at: 5.983333, value: 1447}, {at: 6, value: 1446.91}, {at: 6.033333, value: 1447.06}, {at: 6.116667, value: 1447.72}, {at: 6.2, value: 1447.99}, {at: 7.066667, value: 1448}, {at: 7.083333, value: 1448}, {at: 7.283333, value: 1448}, {at: 8.983333, value: 1448}]}
      y={676}
    />
    <Text
      id="fb-dr3td"
      align="center"
      color="{md.sys.color.on-primary}"
      font="flex"
      opacity={[{at: 4.533333, value: 0}, {at: 4.683333, value: 1, spring: "{md.sys.motion.spring.standard.effects.fast}"}, {at: 5.083333, value: 1}, {at: 5.233333, value: 0, spring: "{md.sys.motion.spring.standard.effects.fast}"}]}
      scale={[{at: 3.033333, value: 0}, {at: 3.633333, value: 1, ease: "outBack(1.4)"}]}
      size={26}
      text="品牌感"
      weight={500}
      x={[{at: 0, value: 1397}, {at: 5.183333, value: 1397}, {at: 5.2, value: 1401.7}, {at: 5.216667, value: 1412.76}, {at: 5.233333, value: 1426.7}, {at: 5.25, value: 1441.21}, {at: 5.266667, value: 1454.89}, {at: 5.283333, value: 1466.94}, {at: 5.3, value: 1477.05}, {at: 5.316667, value: 1485.18}, {at: 5.333333, value: 1491.47}, {at: 5.35, value: 1496.15}, {at: 5.366667, value: 1499.49}, {at: 5.383333, value: 1501.76}, {at: 5.4, value: 1503.22}, {at: 5.416667, value: 1504.06}, {at: 5.433333, value: 1504.48}, {at: 5.45, value: 1504.61}, {at: 5.466667, value: 1504.55}, {at: 5.55, value: 1503.57}, {at: 5.6, value: 1503.18}, {at: 5.65, value: 1503.02}, {at: 5.733333, value: 1502.98}, {at: 5.75, value: 1499.79}, {at: 5.766667, value: 1492.28}, {at: 5.783333, value: 1482.82}, {at: 5.8, value: 1472.96}, {at: 5.816667, value: 1463.68}, {at: 5.833333, value: 1455.49}, {at: 5.85, value: 1448.62}, {at: 5.866667, value: 1443.1}, {at: 5.883333, value: 1438.83}, {at: 5.9, value: 1435.65}, {at: 5.916667, value: 1433.38}, {at: 5.933333, value: 1431.84}, {at: 5.95, value: 1430.85}, {at: 5.966667, value: 1430.28}, {at: 5.983333, value: 1430}, {at: 6, value: 1429.91}, {at: 6.033333, value: 1430.06}, {at: 6.116667, value: 1430.72}, {at: 6.2, value: 1430.99}, {at: 7.066667, value: 1431}, {at: 7.083333, value: 1431}, {at: 7.283333, value: 1431}, {at: 8.983333, value: 1431}]}
      y={676}
    />
    <Text
      id="fb-dr3ts"
      align="center"
      color="{md.sys.color.on-primary-container}"
      font="flex"
      opacity={[{at: 5.083333, value: 0}, {at: 5.233333, value: 1, spring: "{md.sys.motion.spring.standard.effects.fast}"}]}
      scale={[{at: 3.033333, value: 0}, {at: 3.633333, value: 1, ease: "outBack(1.4)"}]}
      size={26}
      text="品牌感"
      weight={500}
      x={[{at: 0, value: 1397}, {at: 5.183333, value: 1397}, {at: 5.2, value: 1401.7}, {at: 5.216667, value: 1412.76}, {at: 5.233333, value: 1426.7}, {at: 5.25, value: 1441.21}, {at: 5.266667, value: 1454.89}, {at: 5.283333, value: 1466.94}, {at: 5.3, value: 1477.05}, {at: 5.316667, value: 1485.18}, {at: 5.333333, value: 1491.47}, {at: 5.35, value: 1496.15}, {at: 5.366667, value: 1499.49}, {at: 5.383333, value: 1501.76}, {at: 5.4, value: 1503.22}, {at: 5.416667, value: 1504.06}, {at: 5.433333, value: 1504.48}, {at: 5.45, value: 1504.61}, {at: 5.466667, value: 1504.55}, {at: 5.55, value: 1503.57}, {at: 5.6, value: 1503.18}, {at: 5.65, value: 1503.02}, {at: 5.733333, value: 1502.98}, {at: 5.75, value: 1499.79}, {at: 5.766667, value: 1492.28}, {at: 5.783333, value: 1482.82}, {at: 5.8, value: 1472.96}, {at: 5.816667, value: 1463.68}, {at: 5.833333, value: 1455.49}, {at: 5.85, value: 1448.62}, {at: 5.866667, value: 1443.1}, {at: 5.883333, value: 1438.83}, {at: 5.9, value: 1435.65}, {at: 5.916667, value: 1433.38}, {at: 5.933333, value: 1431.84}, {at: 5.95, value: 1430.85}, {at: 5.966667, value: 1430.28}, {at: 5.983333, value: 1430}, {at: 6, value: 1429.91}, {at: 6.033333, value: 1430.06}, {at: 6.116667, value: 1430.72}, {at: 6.2, value: 1430.99}, {at: 7.066667, value: 1431}, {at: 7.083333, value: 1431}, {at: 7.283333, value: 1431}, {at: 8.983333, value: 1431}]}
      y={676}
    />
    <Rect
      id="fb-dr3k0"
      fill="{md.sys.color.on-primary}"
      h={22}
      opacity={[{at: 0, value: 0}, {at: 4.566667, value: 0}, {at: 4.583333, value: 0.0823}, {at: 4.6, value: 0.1826}, {at: 4.616667, value: 0.2438}, {at: 4.633333, value: 0.4738}, {at: 4.65, value: 0.7218}, {at: 4.666667, value: 0.8681}, {at: 4.683333, value: 0.9411}, {at: 4.7, value: 0.9747}, {at: 4.716667, value: 0.9894}, {at: 4.733333, value: 0.9957}, {at: 4.783333, value: 0.9997}, {at: 4.916667, value: 1}, {at: 5.083333, value: 1}, {at: 5.1, value: 0.7257}, {at: 5.116667, value: 0.3914}, {at: 5.133333, value: 0.1872}, {at: 5.15, value: 0.0839}, {at: 5.166667, value: 0.0361}, {at: 5.183333, value: 0.0151}, {at: 5.2, value: 0.0062}, {at: 5.216667, value: 0.0025}, {at: 5.466667, value: 0}, {at: 8.983333, value: 0}]}
      radius={3}
      scale={[{at: 3.033333, value: 0}, {at: 3.633333, value: 1, ease: "outBack(1.4)"}]}
      w={6}
      x={[{at: 0, value: 1453}, {at: 5.183333, value: 1453}, {at: 5.2, value: 1457.7}, {at: 5.216667, value: 1468.76}, {at: 5.233333, value: 1482.7}, {at: 5.25, value: 1497.21}, {at: 5.266667, value: 1510.89}, {at: 5.283333, value: 1522.94}, {at: 5.3, value: 1533.05}, {at: 5.316667, value: 1541.18}, {at: 5.333333, value: 1547.47}, {at: 5.35, value: 1552.15}, {at: 5.366667, value: 1555.49}, {at: 5.383333, value: 1557.76}, {at: 5.4, value: 1559.22}, {at: 5.416667, value: 1560.06}, {at: 5.433333, value: 1560.48}, {at: 5.45, value: 1560.61}, {at: 5.466667, value: 1560.55}, {at: 5.55, value: 1559.57}, {at: 5.6, value: 1559.18}, {at: 5.65, value: 1559.02}, {at: 5.733333, value: 1558.98}, {at: 5.75, value: 1555.79}, {at: 5.766667, value: 1548.28}, {at: 5.783333, value: 1538.82}, {at: 5.8, value: 1528.96}, {at: 5.816667, value: 1519.68}, {at: 5.833333, value: 1511.49}, {at: 5.85, value: 1504.62}, {at: 5.866667, value: 1499.1}, {at: 5.883333, value: 1494.83}, {at: 5.9, value: 1491.65}, {at: 5.916667, value: 1489.38}, {at: 5.933333, value: 1487.84}, {at: 5.95, value: 1486.85}, {at: 5.966667, value: 1486.28}, {at: 5.983333, value: 1486}, {at: 6, value: 1485.91}, {at: 6.033333, value: 1486.06}, {at: 6.116667, value: 1486.72}, {at: 6.2, value: 1486.99}, {at: 7.066667, value: 1487}, {at: 7.083333, value: 1487}, {at: 7.283333, value: 1487}, {at: 8.983333, value: 1487}]}
      y={676}
    />
    <Rect
      id="fb-dr3k1"
      fill="{md.sys.color.on-primary}"
      h={22}
      opacity={[{at: 0, value: 0}, {at: 4.566667, value: 0}, {at: 4.583333, value: 0.0823}, {at: 4.6, value: 0.1826}, {at: 4.616667, value: 0.2438}, {at: 4.633333, value: 0.4738}, {at: 4.65, value: 0.7218}, {at: 4.666667, value: 0.8681}, {at: 4.683333, value: 0.9411}, {at: 4.7, value: 0.9747}, {at: 4.716667, value: 0.9894}, {at: 4.733333, value: 0.9957}, {at: 4.783333, value: 0.9997}, {at: 4.916667, value: 1}, {at: 5.083333, value: 1}, {at: 5.1, value: 0.7257}, {at: 5.116667, value: 0.3914}, {at: 5.133333, value: 0.1872}, {at: 5.15, value: 0.0839}, {at: 5.166667, value: 0.0361}, {at: 5.183333, value: 0.0151}, {at: 5.2, value: 0.0062}, {at: 5.216667, value: 0.0025}, {at: 5.466667, value: 0}, {at: 8.983333, value: 0}]}
      radius={3}
      scale={[{at: 3.033333, value: 0}, {at: 3.633333, value: 1, ease: "outBack(1.4)"}]}
      w={6}
      x={[{at: 0, value: 1465}, {at: 5.183333, value: 1465}, {at: 5.2, value: 1469.7}, {at: 5.216667, value: 1480.76}, {at: 5.233333, value: 1494.7}, {at: 5.25, value: 1509.21}, {at: 5.266667, value: 1522.89}, {at: 5.283333, value: 1534.94}, {at: 5.3, value: 1545.05}, {at: 5.316667, value: 1553.18}, {at: 5.333333, value: 1559.47}, {at: 5.35, value: 1564.15}, {at: 5.366667, value: 1567.49}, {at: 5.383333, value: 1569.76}, {at: 5.4, value: 1571.22}, {at: 5.416667, value: 1572.06}, {at: 5.433333, value: 1572.48}, {at: 5.45, value: 1572.61}, {at: 5.466667, value: 1572.55}, {at: 5.55, value: 1571.57}, {at: 5.6, value: 1571.18}, {at: 5.65, value: 1571.02}, {at: 5.733333, value: 1570.98}, {at: 5.75, value: 1567.79}, {at: 5.766667, value: 1560.28}, {at: 5.783333, value: 1550.82}, {at: 5.8, value: 1540.96}, {at: 5.816667, value: 1531.68}, {at: 5.833333, value: 1523.49}, {at: 5.85, value: 1516.62}, {at: 5.866667, value: 1511.1}, {at: 5.883333, value: 1506.83}, {at: 5.9, value: 1503.65}, {at: 5.916667, value: 1501.38}, {at: 5.933333, value: 1499.84}, {at: 5.95, value: 1498.85}, {at: 5.966667, value: 1498.28}, {at: 5.983333, value: 1498}, {at: 6, value: 1497.91}, {at: 6.033333, value: 1498.06}, {at: 6.116667, value: 1498.72}, {at: 6.2, value: 1498.99}, {at: 7.066667, value: 1499}, {at: 7.083333, value: 1499}, {at: 7.283333, value: 1499}, {at: 8.983333, value: 1499}]}
      y={676}
    />
    <Rect
      id="fb-dr3k2"
      fill="{md.sys.color.on-primary}"
      h={22}
      opacity={[{at: 0, value: 0}, {at: 4.566667, value: 0}, {at: 4.583333, value: 0.0823}, {at: 4.6, value: 0.1826}, {at: 4.616667, value: 0.2438}, {at: 4.633333, value: 0.4738}, {at: 4.65, value: 0.7218}, {at: 4.666667, value: 0.8681}, {at: 4.683333, value: 0.9411}, {at: 4.7, value: 0.9747}, {at: 4.716667, value: 0.9894}, {at: 4.733333, value: 0.9957}, {at: 4.783333, value: 0.9997}, {at: 4.8, value: 0.8079}, {at: 4.816667, value: 0.5739}, {at: 4.833333, value: 0.431}, {at: 4.85, value: 0.3587}, {at: 4.866667, value: 0.3252}, {at: 4.883333, value: 0.3105}, {at: 4.916667, value: 0.3017}, {at: 5.083333, value: 0.3}, {at: 5.1, value: 0.2177}, {at: 5.116667, value: 0.1174}, {at: 5.133333, value: 0.0562}, {at: 5.15, value: 0.0252}, {at: 5.166667, value: 0.0108}, {at: 5.183333, value: 0.0045}, {at: 5.216667, value: 0.0007}, {at: 5.45, value: 0}, {at: 8.983333, value: 0}]}
      radius={3}
      scale={[{at: 3.033333, value: 0}, {at: 3.633333, value: 1, ease: "outBack(1.4)"}]}
      w={6}
      x={[{at: 0, value: 1477}, {at: 5.183333, value: 1477}, {at: 5.2, value: 1481.7}, {at: 5.216667, value: 1492.76}, {at: 5.233333, value: 1506.7}, {at: 5.25, value: 1521.21}, {at: 5.266667, value: 1534.89}, {at: 5.283333, value: 1546.94}, {at: 5.3, value: 1557.05}, {at: 5.316667, value: 1565.18}, {at: 5.333333, value: 1571.47}, {at: 5.35, value: 1576.15}, {at: 5.366667, value: 1579.49}, {at: 5.383333, value: 1581.76}, {at: 5.4, value: 1583.22}, {at: 5.416667, value: 1584.06}, {at: 5.433333, value: 1584.48}, {at: 5.45, value: 1584.61}, {at: 5.466667, value: 1584.55}, {at: 5.55, value: 1583.57}, {at: 5.6, value: 1583.18}, {at: 5.65, value: 1583.02}, {at: 5.733333, value: 1582.98}, {at: 5.75, value: 1579.79}, {at: 5.766667, value: 1572.28}, {at: 5.783333, value: 1562.82}, {at: 5.8, value: 1552.96}, {at: 5.816667, value: 1543.68}, {at: 5.833333, value: 1535.49}, {at: 5.85, value: 1528.62}, {at: 5.866667, value: 1523.1}, {at: 5.883333, value: 1518.83}, {at: 5.9, value: 1515.65}, {at: 5.916667, value: 1513.38}, {at: 5.933333, value: 1511.84}, {at: 5.95, value: 1510.85}, {at: 5.966667, value: 1510.28}, {at: 5.983333, value: 1510}, {at: 6, value: 1509.91}, {at: 6.033333, value: 1510.06}, {at: 6.116667, value: 1510.72}, {at: 6.2, value: 1510.99}, {at: 7.066667, value: 1511}, {at: 7.083333, value: 1511}, {at: 7.283333, value: 1511}, {at: 8.983333, value: 1511}]}
      y={676}
    />
    <Rect
      id="fb-dr3k3"
      fill="{md.sys.color.on-primary}"
      h={22}
      opacity={[{at: 0, value: 0}, {at: 4.566667, value: 0}, {at: 4.583333, value: 0.0823}, {at: 4.6, value: 0.1826}, {at: 4.616667, value: 0.2438}, {at: 4.633333, value: 0.2817}, {at: 4.65, value: 0.2958}, {at: 4.666667, value: 0.2992}, {at: 4.8, value: 0.3}, {at: 5.083333, value: 0.3}, {at: 5.1, value: 0.2177}, {at: 5.116667, value: 0.1174}, {at: 5.133333, value: 0.0562}, {at: 5.15, value: 0.0252}, {at: 5.166667, value: 0.0108}, {at: 5.183333, value: 0.0045}, {at: 5.216667, value: 0.0007}, {at: 5.45, value: 0}, {at: 8.983333, value: 0}]}
      radius={3}
      scale={[{at: 3.033333, value: 0}, {at: 3.633333, value: 1, ease: "outBack(1.4)"}]}
      w={6}
      x={[{at: 0, value: 1489}, {at: 5.183333, value: 1489}, {at: 5.2, value: 1493.7}, {at: 5.216667, value: 1504.76}, {at: 5.233333, value: 1518.7}, {at: 5.25, value: 1533.21}, {at: 5.266667, value: 1546.89}, {at: 5.283333, value: 1558.94}, {at: 5.3, value: 1569.05}, {at: 5.316667, value: 1577.18}, {at: 5.333333, value: 1583.47}, {at: 5.35, value: 1588.15}, {at: 5.366667, value: 1591.49}, {at: 5.383333, value: 1593.76}, {at: 5.4, value: 1595.22}, {at: 5.416667, value: 1596.06}, {at: 5.433333, value: 1596.48}, {at: 5.45, value: 1596.61}, {at: 5.466667, value: 1596.55}, {at: 5.55, value: 1595.57}, {at: 5.6, value: 1595.18}, {at: 5.65, value: 1595.02}, {at: 5.733333, value: 1594.98}, {at: 5.75, value: 1591.79}, {at: 5.766667, value: 1584.28}, {at: 5.783333, value: 1574.82}, {at: 5.8, value: 1564.96}, {at: 5.816667, value: 1555.68}, {at: 5.833333, value: 1547.49}, {at: 5.85, value: 1540.62}, {at: 5.866667, value: 1535.1}, {at: 5.883333, value: 1530.83}, {at: 5.9, value: 1527.65}, {at: 5.916667, value: 1525.38}, {at: 5.933333, value: 1523.84}, {at: 5.95, value: 1522.85}, {at: 5.966667, value: 1522.28}, {at: 5.983333, value: 1522}, {at: 6, value: 1521.91}, {at: 6.033333, value: 1522.06}, {at: 6.116667, value: 1522.72}, {at: 6.2, value: 1522.99}, {at: 7.066667, value: 1523}, {at: 7.083333, value: 1523}, {at: 7.283333, value: 1523}, {at: 8.983333, value: 1523}]}
      y={676}
    />
    <Rect
      id="fb-dr3k4"
      fill="{md.sys.color.on-primary}"
      h={22}
      opacity={[{at: 0, value: 0}, {at: 4.566667, value: 0}, {at: 4.583333, value: 0.0823}, {at: 4.6, value: 0.1826}, {at: 4.616667, value: 0.2438}, {at: 4.633333, value: 0.2817}, {at: 4.65, value: 0.2958}, {at: 4.666667, value: 0.2992}, {at: 4.8, value: 0.3}, {at: 5.083333, value: 0.3}, {at: 5.1, value: 0.2177}, {at: 5.116667, value: 0.1174}, {at: 5.133333, value: 0.0562}, {at: 5.15, value: 0.0252}, {at: 5.166667, value: 0.0108}, {at: 5.183333, value: 0.0045}, {at: 5.216667, value: 0.0007}, {at: 5.45, value: 0}, {at: 8.983333, value: 0}]}
      radius={3}
      scale={[{at: 3.033333, value: 0}, {at: 3.633333, value: 1, ease: "outBack(1.4)"}]}
      w={6}
      x={[{at: 0, value: 1501}, {at: 5.183333, value: 1501}, {at: 5.2, value: 1505.7}, {at: 5.216667, value: 1516.76}, {at: 5.233333, value: 1530.7}, {at: 5.25, value: 1545.21}, {at: 5.266667, value: 1558.89}, {at: 5.283333, value: 1570.94}, {at: 5.3, value: 1581.05}, {at: 5.316667, value: 1589.18}, {at: 5.333333, value: 1595.47}, {at: 5.35, value: 1600.15}, {at: 5.366667, value: 1603.49}, {at: 5.383333, value: 1605.76}, {at: 5.4, value: 1607.22}, {at: 5.416667, value: 1608.06}, {at: 5.433333, value: 1608.48}, {at: 5.45, value: 1608.61}, {at: 5.466667, value: 1608.55}, {at: 5.55, value: 1607.57}, {at: 5.6, value: 1607.18}, {at: 5.65, value: 1607.02}, {at: 5.733333, value: 1606.98}, {at: 5.75, value: 1603.79}, {at: 5.766667, value: 1596.28}, {at: 5.783333, value: 1586.82}, {at: 5.8, value: 1576.96}, {at: 5.816667, value: 1567.68}, {at: 5.833333, value: 1559.49}, {at: 5.85, value: 1552.62}, {at: 5.866667, value: 1547.1}, {at: 5.883333, value: 1542.83}, {at: 5.9, value: 1539.65}, {at: 5.916667, value: 1537.38}, {at: 5.933333, value: 1535.84}, {at: 5.95, value: 1534.85}, {at: 5.966667, value: 1534.28}, {at: 5.983333, value: 1534}, {at: 6, value: 1533.91}, {at: 6.033333, value: 1534.06}, {at: 6.116667, value: 1534.72}, {at: 6.2, value: 1534.99}, {at: 7.066667, value: 1535}, {at: 7.083333, value: 1535}, {at: 7.283333, value: 1535}, {at: 8.983333, value: 1535}]}
      y={676}
    />
    <Text
      id="fb-dr3n0"
      align="center"
      color="{md.sys.color.on-primary}"
      font="flex"
      opacity={[{at: 4.616667, value: 0}, {at: 4.646667, value: 1}, {at: 4.783333, value: 1}, {at: 4.813333, value: 0}]}
      scale={[{at: 3.033333, value: 0}, {at: 3.633333, value: 1, ease: "outBack(1.4)"}]}
      size={28}
      text="3"
      weight={700}
      x={[{at: 0, value: 1522}, {at: 5.183333, value: 1522}, {at: 5.2, value: 1526.7}, {at: 5.216667, value: 1537.76}, {at: 5.233333, value: 1551.7}, {at: 5.25, value: 1566.21}, {at: 5.266667, value: 1579.89}, {at: 5.283333, value: 1591.94}, {at: 5.3, value: 1602.05}, {at: 5.316667, value: 1610.18}, {at: 5.333333, value: 1616.47}, {at: 5.35, value: 1621.15}, {at: 5.366667, value: 1624.49}, {at: 5.383333, value: 1626.76}, {at: 5.4, value: 1628.22}, {at: 5.416667, value: 1629.06}, {at: 5.433333, value: 1629.48}, {at: 5.45, value: 1629.61}, {at: 5.466667, value: 1629.55}, {at: 5.55, value: 1628.57}, {at: 5.6, value: 1628.18}, {at: 5.65, value: 1628.02}, {at: 5.733333, value: 1627.98}, {at: 5.75, value: 1624.79}, {at: 5.766667, value: 1617.28}, {at: 5.783333, value: 1607.82}, {at: 5.8, value: 1597.96}, {at: 5.816667, value: 1588.68}, {at: 5.833333, value: 1580.49}, {at: 5.85, value: 1573.62}, {at: 5.866667, value: 1568.1}, {at: 5.883333, value: 1563.83}, {at: 5.9, value: 1560.65}, {at: 5.916667, value: 1558.38}, {at: 5.933333, value: 1556.84}, {at: 5.95, value: 1555.85}, {at: 5.966667, value: 1555.28}, {at: 5.983333, value: 1555}, {at: 6, value: 1554.91}, {at: 6.033333, value: 1555.06}, {at: 6.116667, value: 1555.72}, {at: 6.2, value: 1555.99}, {at: 7.066667, value: 1556}, {at: 7.083333, value: 1556}, {at: 7.283333, value: 1556}, {at: 8.983333, value: 1556}]}
      y={676}
    />
    <Text
      id="fb-dr3n1"
      align="center"
      color="{md.sys.color.on-primary}"
      font="flex"
      opacity={[{at: 4.783333, value: 0}, {at: 4.813333, value: 1}, {at: 5.083333, value: 1}, {at: 5.113333, value: 0}]}
      scale={[{at: 3.033333, value: 0}, {at: 3.633333, value: 1, ease: "outBack(1.4)"}]}
      size={28}
      text="2"
      weight={700}
      x={[{at: 0, value: 1522}, {at: 5.183333, value: 1522}, {at: 5.2, value: 1526.7}, {at: 5.216667, value: 1537.76}, {at: 5.233333, value: 1551.7}, {at: 5.25, value: 1566.21}, {at: 5.266667, value: 1579.89}, {at: 5.283333, value: 1591.94}, {at: 5.3, value: 1602.05}, {at: 5.316667, value: 1610.18}, {at: 5.333333, value: 1616.47}, {at: 5.35, value: 1621.15}, {at: 5.366667, value: 1624.49}, {at: 5.383333, value: 1626.76}, {at: 5.4, value: 1628.22}, {at: 5.416667, value: 1629.06}, {at: 5.433333, value: 1629.48}, {at: 5.45, value: 1629.61}, {at: 5.466667, value: 1629.55}, {at: 5.55, value: 1628.57}, {at: 5.6, value: 1628.18}, {at: 5.65, value: 1628.02}, {at: 5.733333, value: 1627.98}, {at: 5.75, value: 1624.79}, {at: 5.766667, value: 1617.28}, {at: 5.783333, value: 1607.82}, {at: 5.8, value: 1597.96}, {at: 5.816667, value: 1588.68}, {at: 5.833333, value: 1580.49}, {at: 5.85, value: 1573.62}, {at: 5.866667, value: 1568.1}, {at: 5.883333, value: 1563.83}, {at: 5.9, value: 1560.65}, {at: 5.916667, value: 1558.38}, {at: 5.933333, value: 1556.84}, {at: 5.95, value: 1555.85}, {at: 5.966667, value: 1555.28}, {at: 5.983333, value: 1555}, {at: 6, value: 1554.91}, {at: 6.033333, value: 1555.06}, {at: 6.116667, value: 1555.72}, {at: 6.2, value: 1555.99}, {at: 7.066667, value: 1556}, {at: 7.083333, value: 1556}, {at: 7.283333, value: 1556}, {at: 8.983333, value: 1556}]}
      y={676}
    />
    <Text
      id="fb-dr3nf"
      align="center"
      color="{md.sys.color.on-primary-container}"
      font="flex"
      opacity={[{at: 5.083333, value: 0}, {at: 5.233333, value: 1, spring: "{md.sys.motion.spring.standard.effects.fast}"}]}
      scale={[{at: 3.033333, value: 0}, {at: 3.633333, value: 1, ease: "outBack(1.4)"}]}
      size={28}
      text="2"
      weight={700}
      x={[{at: 0, value: 1458}, {at: 5.183333, value: 1458}, {at: 5.2, value: 1462.7}, {at: 5.216667, value: 1473.76}, {at: 5.233333, value: 1487.7}, {at: 5.25, value: 1502.21}, {at: 5.266667, value: 1515.89}, {at: 5.283333, value: 1527.94}, {at: 5.3, value: 1538.05}, {at: 5.316667, value: 1546.18}, {at: 5.333333, value: 1552.47}, {at: 5.35, value: 1557.15}, {at: 5.366667, value: 1560.49}, {at: 5.383333, value: 1562.76}, {at: 5.4, value: 1564.22}, {at: 5.416667, value: 1565.06}, {at: 5.433333, value: 1565.48}, {at: 5.45, value: 1565.61}, {at: 5.466667, value: 1565.55}, {at: 5.55, value: 1564.57}, {at: 5.6, value: 1564.18}, {at: 5.65, value: 1564.02}, {at: 5.733333, value: 1563.98}, {at: 5.75, value: 1560.79}, {at: 5.766667, value: 1553.28}, {at: 5.783333, value: 1543.82}, {at: 5.8, value: 1533.96}, {at: 5.816667, value: 1524.68}, {at: 5.833333, value: 1516.49}, {at: 5.85, value: 1509.62}, {at: 5.866667, value: 1504.1}, {at: 5.883333, value: 1499.83}, {at: 5.9, value: 1496.65}, {at: 5.916667, value: 1494.38}, {at: 5.933333, value: 1492.84}, {at: 5.95, value: 1491.85}, {at: 5.966667, value: 1491.28}, {at: 5.983333, value: 1491}, {at: 6, value: 1490.91}, {at: 6.033333, value: 1491.06}, {at: 6.116667, value: 1491.72}, {at: 6.2, value: 1491.99}, {at: 7.066667, value: 1492}, {at: 7.083333, value: 1492}, {at: 7.283333, value: 1492}, {at: 8.983333, value: 1492}]}
      y={676}
    />
    <Rect
      id="fb-gr0"
      fill="{md.sys.color.surface-container-high}"
      h={56}
      radius={16}
      scale={[{at: 3, value: 0}, {at: 3.6, value: 1, ease: "outBack(1.4)"}]}
      w={131.5}
      x={1121.8}
      y={746}
    />
    <Text
      id="fb-gr0t"
      align="center"
      color="{md.sys.color.on-surface}"
      font="flex"
      scale={[{at: 3, value: 0}, {at: 3.6, value: 1, ease: "outBack(1.4)"}]}
      size={26}
      text="# title"
      weight={500}
      x={1126.2}
      y={746}
    />
    <Rect
      id="fb-gr1"
      fill="{md.sys.color.surface-container-high}"
      h={56}
      radius={16}
      scale={[{at: 3.05, value: 0}, {at: 3.65, value: 1, ease: "outBack(1.4)"}]}
      w={[{at: 5.7, value: 116}, {at: 6.137, value: 146, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      x={[{at: 5.7, value: 1257.5}, {at: 6.137, value: 1272.5, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      y={746}
    />
    <Rect
      id="fb-gr1on"
      fill="{md.sys.color.secondary-container}"
      h={56}
      opacity={[{at: 5.7, value: 0}, {at: 5.85, value: 1, spring: "{md.sys.motion.spring.standard.effects.fast}"}]}
      radius={16}
      scale={[{at: 0, value: 0}, {at: 3.05, value: 0}, {at: 3.066667, value: 0.1178}, {at: 3.083333, value: 0.227}, {at: 3.1, value: 0.3278}, {at: 3.116667, value: 0.4206}, {at: 3.133333, value: 0.5057}, {at: 3.15, value: 0.5833}, {at: 3.166667, value: 0.6539}, {at: 3.183333, value: 0.7177}, {at: 3.2, value: 0.775}, {at: 3.216667, value: 0.8261}, {at: 3.233333, value: 0.8714}, {at: 3.25, value: 0.9111}, {at: 3.266667, value: 0.9456}, {at: 3.283333, value: 0.9751}, {at: 3.3, value: 1}, {at: 3.316667, value: 1.0206}, {at: 3.333333, value: 1.0371}, {at: 3.35, value: 1.05}, {at: 3.366667, value: 1.0595}, {at: 3.383333, value: 1.0658}, {at: 3.4, value: 1.0694}, {at: 3.416667, value: 1.0706}, {at: 3.433333, value: 1.0695}, {at: 3.45, value: 1.0667}, {at: 3.466667, value: 1.0622}, {at: 3.5, value: 1.05}, {at: 3.566667, value: 1.0206}, {at: 3.6, value: 1.0083}, {at: 3.616667, value: 1.0039}, {at: 3.633333, value: 1.001}, {at: 3.65, value: 1}, {at: 5.65, value: 1}, {at: 5.666667, value: 0.9933}, {at: 5.7, value: 0.9703}, {at: 5.716667, value: 0.9621}, {at: 5.733333, value: 0.9567}, {at: 5.75, value: 0.9597}, {at: 5.783333, value: 0.9799}, {at: 5.8, value: 0.9879}, {at: 5.816667, value: 0.9933}, {at: 5.833333, value: 0.9965}, {at: 5.85, value: 0.9984}, {at: 5.9, value: 1}, {at: 6.266667, value: 1}, {at: 8.983333, value: 1}]}
      w={[{at: 5.7, value: 116}, {at: 6.137, value: 146, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      x={[{at: 5.7, value: 1257.5}, {at: 6.137, value: 1272.5, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      y={746}
    />
    <Text
      id="fb-gr1t"
      align="center"
      color="{md.sys.color.on-surface}"
      font="flex"
      scale={[{at: 3.05, value: 0}, {at: 3.65, value: 1, ease: "outBack(1.4)"}]}
      size={26}
      text="# logo"
      weight={500}
      x={1262}
      y={746}
    />
    <Layer
      id="fb-gr1x"
      opacity={[{at: 5.75, value: 0}, {at: 5.9, value: 1, spring: "{md.sys.motion.spring.standard.effects.fast}"}]}
      scale={[{at: 3.05, value: 0}, {at: 3.65, value: 1, ease: "outBack(1.4)"}]}
      x={1323.5}
      y={746}
    >
      <Path
        id="path"
        d="M3 3 L15 15 M15 3 L3 15"
        stroke="{md.sys.color.on-secondary-container}"
        strokeWidth={3}
        x={-9}
        y={-9}
      />
      <Draw id="fb-gr1x-draw" in={[ref("path")]} />
      <Output id="fb-gr1x-out" in={ref("fb-gr1x-draw")} />
    </Layer>
    <Rect
      id="fb-gr2"
      fill="{md.sys.color.surface-container-high}"
      h={56}
      radius={16}
      scale={[{at: 3.1, value: 0}, {at: 3.7, value: 1, ease: "outBack(1.4)"}]}
      w={131.5}
      x={[{at: 5.7, value: 1393.2}, {at: 6.137, value: 1423.2, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      y={746}
    />
    <Text
      id="fb-gr2t"
      align="center"
      color="{md.sys.color.on-surface}"
      font="flex"
      scale={[{at: 3.1, value: 0}, {at: 3.7, value: 1, ease: "outBack(1.4)"}]}
      size={26}
      text="# cards"
      weight={500}
      x={[{at: 5.7, value: 1397.8}, {at: 6.137, value: 1427.8, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      y={746}
    />
    <Text
      id="fb-h0"
      align="left"
      color="{md.sys.color.on-surface-variant}"
      font="flex"
      opacity={[{at: 3.116667, value: 0}, {at: 3.616667, value: 1, ease: "out(2)"}]}
      size={24}
      text="之前说过的 · 1"
      w={300}
      weight={500}
      x={1206}
      y={826}
    />
    <Text
      id="fb-h1"
      align="left"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 3.183333, value: 0}, {at: 3.683333, value: 1, ease: "out(2)"}]}
      size={28}
      text="标题和副标题挤在一起"
      w={580}
      weight={500}
      x={1346}
      y={872}
    />
    <Rect
      id="snack"
      fill="{md.sys.color.inverse-surface}"
      h={88}
      opacity={[{at: 6.3, value: 0}, {at: 6.8, value: 1, ease: "out(2)"}, {at: 8.2, value: 1}, {at: 8.6, value: 0, ease: "inOutSine"}]}
      radius={20}
      w={620}
      x={1400}
      y={[{at: 6.3, value: 1020}, {at: 7, value: 960, ease: "out(3)"}, {at: 8.2, value: 960}, {at: 8.6, value: 984, ease: "inOutCubic"}]}
    />
    <Group id="snack-l">
      <Morph
        id="shape"
        fill="#b0bff4"
        opacity={[{at: 6.4, value: 0}, {at: 6.9, value: 1, ease: "out(2)"}, {at: 8.2, value: 1}, {at: 8.6, value: 0, ease: "inOutSine"}]}
        progress={[{at: 0, value: 0}, {at: 6.3, value: 0}, {at: 6.316667, value: 0.0252}, {at: 6.333333, value: 0.0912}, {at: 6.35, value: 0.1847}, {at: 6.366667, value: 0.2944}, {at: 6.4, value: 0.5274}, {at: 6.416667, value: 0.6378}, {at: 6.433333, value: 0.7384}, {at: 6.45, value: 0.8269}, {at: 6.466667, value: 0.9019}, {at: 6.483333, value: 0.9632}, {at: 6.5, value: 1.0111}, {at: 6.516667, value: 1.0467}, {at: 6.533333, value: 1.0713}, {at: 6.55, value: 1.0863}, {at: 6.566667, value: 1.0936}, {at: 6.583333, value: 1.0945}, {at: 6.616667, value: 1.0834}, {at: 6.716667, value: 1.0218}, {at: 6.766667, value: 1.0018}, {at: 6.833333, value: 0.9915}, {at: 6.95, value: 0.9954}, {at: 6.966667, value: 1.0217}, {at: 6.983333, value: 1.0885}, {at: 7, value: 1.1829}, {at: 7.016667, value: 1.2933}, {at: 7.05, value: 1.5273}, {at: 7.066667, value: 1.6381}, {at: 7.083333, value: 1.739}, {at: 7.1, value: 1.8276}, {at: 7.116667, value: 1.9027}, {at: 7.133333, value: 1.964}, {at: 7.15, value: 2.0119}, {at: 7.166667, value: 2.0475}, {at: 7.183333, value: 2.072}, {at: 7.2, value: 2.0869}, {at: 7.216667, value: 2.0941}, {at: 7.233333, value: 2.0949}, {at: 7.266667, value: 2.0836}, {at: 7.366667, value: 2.0217}, {at: 7.416667, value: 2.0017}, {at: 7.483333, value: 1.9915}, {at: 7.6, value: 1.9954}, {at: 7.616667, value: 2.0217}, {at: 7.633333, value: 2.0886}, {at: 7.65, value: 2.1829}, {at: 7.666667, value: 2.2933}, {at: 7.7, value: 2.5273}, {at: 7.716667, value: 2.6381}, {at: 7.733333, value: 2.739}, {at: 7.75, value: 2.8276}, {at: 7.766667, value: 2.9027}, {at: 7.783333, value: 2.964}, {at: 7.8, value: 3.0119}, {at: 7.816667, value: 3.0475}, {at: 7.833333, value: 3.072}, {at: 7.85, value: 3.0869}, {at: 7.866667, value: 3.0941}, {at: 7.883333, value: 3.0949}, {at: 7.916667, value: 3.0836}, {at: 8.016667, value: 3.0217}, {at: 8.066667, value: 3.0017}, {at: 8.133333, value: 2.9915}, {at: 8.25, value: 2.9954}, {at: 8.266667, value: 3.0217}, {at: 8.283333, value: 3.0886}, {at: 8.3, value: 3.1829}, {at: 8.316667, value: 3.2933}, {at: 8.35, value: 3.5273}, {at: 8.366667, value: 3.6381}, {at: 8.383333, value: 3.739}, {at: 8.4, value: 3.8276}, {at: 8.416667, value: 3.9027}, {at: 8.433333, value: 3.964}, {at: 8.45, value: 4.0119}, {at: 8.466667, value: 4.0475}, {at: 8.483333, value: 4.072}, {at: 8.5, value: 4.0869}, {at: 8.516667, value: 4.0941}, {at: 8.533333, value: 4.0949}, {at: 8.566667, value: 4.0836}, {at: 8.65, value: 4.0309}, {at: 8.7, value: 4.0071}, {at: 8.983333, value: 4.0071}]}
        rotate={[{at: 0, value: 0}, {at: 6.3, value: 0}, {at: 6.316667, value: 3.5518}, {at: 6.333333, value: 10.77}, {at: 6.35, value: 20.47}, {at: 6.366667, value: 31.62}, {at: 6.4, value: 55.16}, {at: 6.416667, value: 66.37}, {at: 6.433333, value: 76.72}, {at: 6.45, value: 85.96}, {at: 6.466667, value: 93.99}, {at: 6.483333, value: 100.79}, {at: 6.5, value: 106.38}, {at: 6.516667, value: 110.87}, {at: 6.533333, value: 114.36}, {at: 6.55, value: 117}, {at: 6.566667, value: 118.93}, {at: 6.583333, value: 120.3}, {at: 6.6, value: 121.23}, {at: 6.616667, value: 121.86}, {at: 6.633333, value: 122.29}, {at: 6.683333, value: 123.19}, {at: 6.716667, value: 124.01}, {at: 6.733333, value: 124.58}, {at: 6.75, value: 125.26}, {at: 6.766667, value: 126.06}, {at: 6.783333, value: 126.97}, {at: 6.8, value: 127.98}, {at: 6.833333, value: 130.26}, {at: 6.883333, value: 134.12}, {at: 6.95, value: 139.59}, {at: 6.966667, value: 143.23}, {at: 6.983333, value: 150.53}, {at: 7, value: 160.3}, {at: 7.016667, value: 171.53}, {at: 7.05, value: 195.15}, {at: 7.066667, value: 206.4}, {at: 7.083333, value: 216.77}, {at: 7.1, value: 226.03}, {at: 7.116667, value: 234.07}, {at: 7.133333, value: 240.86}, {at: 7.15, value: 246.46}, {at: 7.166667, value: 250.94}, {at: 7.183333, value: 254.42}, {at: 7.2, value: 257.06}, {at: 7.216667, value: 258.98}, {at: 7.233333, value: 260.33}, {at: 7.25, value: 261.26}, {at: 7.266667, value: 261.88}, {at: 7.283333, value: 262.3}, {at: 7.333333, value: 263.19}, {at: 7.366667, value: 264.01}, {at: 7.383333, value: 264.57}, {at: 7.4, value: 265.25}, {at: 7.416667, value: 266.05}, {at: 7.433333, value: 266.96}, {at: 7.45, value: 267.98}, {at: 7.483333, value: 270.26}, {at: 7.533333, value: 274.11}, {at: 7.6, value: 279.59}, {at: 7.616667, value: 283.23}, {at: 7.633333, value: 290.53}, {at: 7.65, value: 300.3}, {at: 7.666667, value: 311.53}, {at: 7.7, value: 335.15}, {at: 7.716667, value: 346.4}, {at: 7.733333, value: 356.77}, {at: 7.75, value: 366.03}, {at: 7.766667, value: 374.07}, {at: 7.783333, value: 380.86}, {at: 7.8, value: 386.46}, {at: 7.816667, value: 390.94}, {at: 7.833333, value: 394.42}, {at: 7.85, value: 397.06}, {at: 7.866667, value: 398.98}, {at: 7.883333, value: 400.33}, {at: 7.9, value: 401.26}, {at: 7.916667, value: 401.88}, {at: 7.933333, value: 402.3}, {at: 7.983333, value: 403.19}, {at: 8.016667, value: 404.01}, {at: 8.033333, value: 404.57}, {at: 8.05, value: 405.25}, {at: 8.066667, value: 406.05}, {at: 8.083333, value: 406.96}, {at: 8.1, value: 407.98}, {at: 8.133333, value: 410.26}, {at: 8.183333, value: 414.11}, {at: 8.25, value: 419.59}, {at: 8.266667, value: 423.23}, {at: 8.283333, value: 430.53}, {at: 8.3, value: 440.3}, {at: 8.316667, value: 451.53}, {at: 8.35, value: 475.15}, {at: 8.366667, value: 486.4}, {at: 8.383333, value: 496.77}, {at: 8.4, value: 506.03}, {at: 8.416667, value: 514.07}, {at: 8.433333, value: 520.86}, {at: 8.45, value: 526.46}, {at: 8.466667, value: 530.94}, {at: 8.483333, value: 534.42}, {at: 8.5, value: 537.06}, {at: 8.516667, value: 538.98}, {at: 8.533333, value: 540.33}, {at: 8.55, value: 541.26}, {at: 8.566667, value: 541.88}, {at: 8.583333, value: 542.3}, {at: 8.633333, value: 543.19}, {at: 8.65, value: 543.55}, {at: 8.666667, value: 544.01}, {at: 8.683333, value: 544.57}, {at: 8.7, value: 545.25}, {at: 8.983333, value: 545.25}]}
        scale={0.4424}
        x={1140}
        y={960}
      >
        <SoftBurst id="s0" />
        <Cookie9 id="s1" />
        <Pentagon id="s2" />
        <Pill id="s3" />
        <Sunny id="s4" />
        <Cookie4 id="s5" />
      </Morph>
    </Group>
    <Text
      id="snack-t"
      align="left"
      color="{md.sys.color.inverse-on-surface}"
      font="flex"
      opacity={[{at: 6.45, value: 0}, {at: 6.95, value: 1, ease: "out(2)"}, {at: 8.2, value: 1}, {at: 8.6, value: 0, ease: "inOutSine"}]}
      size={30}
      text="已记下，Agent 正在改"
      w={460}
      weight={500}
      x={1420}
      y={960}
    />
    <Layer
      id="ptr"
      opacity={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.216667, value: 0.0656}, {at: 0.25, value: 0.19}, {at: 0.283333, value: 0.3056}, {at: 0.316667, value: 0.4122}, {at: 0.35, value: 0.51}, {at: 0.383333, value: 0.5989}, {at: 0.416667, value: 0.6789}, {at: 0.45, value: 0.75}, {at: 0.483333, value: 0.8122}, {at: 0.5, value: 0.84}, {at: 0.533333, value: 0.8889}, {at: 0.566667, value: 0.9289}, {at: 0.6, value: 0.96}, {at: 0.633333, value: 0.9822}, {at: 0.666667, value: 0.9956}, {at: 0.7, value: 1}, {at: 8.983333, value: 1}]}
      scale={[{at: 0, value: 1}, {at: 3.2, value: 1}, {at: 3.216667, value: 0.9758}, {at: 3.233333, value: 0.9327}, {at: 3.25, value: 0.8932}, {at: 3.266667, value: 0.8637}, {at: 3.283333, value: 0.8651}, {at: 3.3, value: 0.8951}, {at: 3.316667, value: 0.9292}, {at: 3.333333, value: 0.9568}, {at: 3.35, value: 0.9758}, {at: 3.366667, value: 0.9876}, {at: 3.383333, value: 0.9942}, {at: 3.4, value: 0.9977}, {at: 3.433333, value: 1}, {at: 3.816667, value: 1}, {at: 4.5, value: 1}, {at: 4.516667, value: 0.9758}, {at: 4.533333, value: 0.9327}, {at: 4.55, value: 0.8932}, {at: 4.566667, value: 0.8637}, {at: 4.583333, value: 0.8651}, {at: 4.6, value: 0.8951}, {at: 4.616667, value: 0.9292}, {at: 4.633333, value: 0.9568}, {at: 4.65, value: 0.9758}, {at: 4.666667, value: 0.9876}, {at: 4.683333, value: 0.9942}, {at: 4.7, value: 0.9977}, {at: 4.733333, value: 1}, {at: 5.116667, value: 1}, {at: 5.15, value: 1}, {at: 5.166667, value: 0.9758}, {at: 5.183333, value: 0.9327}, {at: 5.2, value: 0.8932}, {at: 5.216667, value: 0.8637}, {at: 5.233333, value: 0.8651}, {at: 5.25, value: 0.8951}, {at: 5.266667, value: 0.9292}, {at: 5.283333, value: 0.9568}, {at: 5.3, value: 0.9758}, {at: 5.316667, value: 0.9876}, {at: 5.333333, value: 0.9942}, {at: 5.35, value: 0.9977}, {at: 5.383333, value: 1}, {at: 5.416667, value: 1.0003}, {at: 5.65, value: 1}, {at: 5.666667, value: 0.9758}, {at: 5.683333, value: 0.9327}, {at: 5.7, value: 0.8932}, {at: 5.716667, value: 0.8637}, {at: 5.733333, value: 0.8651}, {at: 5.75, value: 0.8951}, {at: 5.766667, value: 0.9292}, {at: 5.783333, value: 0.9568}, {at: 5.8, value: 0.9758}, {at: 5.816667, value: 0.9876}, {at: 5.833333, value: 0.9942}, {at: 5.85, value: 0.9977}, {at: 5.883333, value: 1}, {at: 6, value: 1}, {at: 6.016667, value: 0.9759}, {at: 6.033333, value: 0.9327}, {at: 6.05, value: 0.8932}, {at: 6.066667, value: 0.8637}, {at: 6.083333, value: 0.8651}, {at: 6.1, value: 0.8951}, {at: 6.116667, value: 0.9292}, {at: 6.133333, value: 0.9568}, {at: 6.15, value: 0.9758}, {at: 6.166667, value: 0.9876}, {at: 6.183333, value: 0.9942}, {at: 6.2, value: 0.9977}, {at: 6.233333, value: 1}, {at: 6.616667, value: 1}, {at: 8.983333, value: 1}]}
      x={[{at: 0, value: 926.6}, {at: 0.283333, value: 926.6}, {at: 0.316667, value: 926.54}, {at: 0.333333, value: 926.2}, {at: 0.35, value: 925.28}, {at: 0.366667, value: 923.51}, {at: 0.383333, value: 920.62}, {at: 0.4, value: 916.34}, {at: 0.416667, value: 910.38}, {at: 0.433333, value: 902.46}, {at: 0.45, value: 892.32}, {at: 0.466667, value: 879.68}, {at: 0.483333, value: 864.25}, {at: 0.5, value: 845.77}, {at: 0.516667, value: 823.95}, {at: 0.533333, value: 798.52}, {at: 0.55, value: 769.21}, {at: 0.566667, value: 735.74}, {at: 0.583333, value: 697.82}, {at: 0.6, value: 655.2}, {at: 0.616667, value: 612.88}, {at: 0.633333, value: 575.25}, {at: 0.65, value: 542.04}, {at: 0.666667, value: 512.98}, {at: 0.683333, value: 487.79}, {at: 0.7, value: 466.19}, {at: 0.716667, value: 447.9}, {at: 0.733333, value: 432.66}, {at: 0.75, value: 420.18}, {at: 0.766667, value: 410.18}, {at: 0.783333, value: 402.4}, {at: 0.8, value: 396.55}, {at: 0.816667, value: 392.36}, {at: 0.833333, value: 389.55}, {at: 0.85, value: 387.84}, {at: 0.866667, value: 386.97}, {at: 0.883333, value: 386.65}, {at: 0.9, value: 386.6}, {at: 0.966667, value: 386.6}, {at: 1, value: 386.58}, {at: 1.016667, value: 386.49}, {at: 1.033333, value: 386.25}, {at: 1.05, value: 385.8}, {at: 1.066667, value: 385.09}, {at: 1.083333, value: 384.04}, {at: 1.1, value: 382.59}, {at: 1.116667, value: 380.68}, {at: 1.133333, value: 378.24}, {at: 1.15, value: 375.43}, {at: 1.166667, value: 373.1}, {at: 1.183333, value: 371.28}, {at: 1.2, value: 369.92}, {at: 1.216667, value: 368.94}, {at: 1.233333, value: 368.29}, {at: 1.25, value: 367.89}, {at: 1.266667, value: 367.69}, {at: 1.3, value: 367.6}, {at: 1.6, value: 367.6}, {at: 1.633333, value: 367.64}, {at: 1.666667, value: 367.95}, {at: 1.683333, value: 368.29}, {at: 1.7, value: 368.79}, {at: 1.716667, value: 369.49}, {at: 1.733333, value: 370.41}, {at: 1.75, value: 371.61}, {at: 1.766667, value: 373.1}, {at: 1.783333, value: 374.92}, {at: 1.816667, value: 379.28}, {at: 1.833333, value: 381.1}, {at: 1.85, value: 382.59}, {at: 1.866667, value: 383.79}, {at: 1.883333, value: 384.71}, {at: 1.9, value: 385.41}, {at: 1.916667, value: 385.91}, {at: 1.933333, value: 386.25}, {at: 1.95, value: 386.45}, {at: 1.966667, value: 386.56}, {at: 2, value: 386.6}, {at: 2.566667, value: 386.6}, {at: 2.583333, value: 386.61}, {at: 2.6, value: 386.79}, {at: 2.616667, value: 387.5}, {at: 2.633333, value: 389.06}, {at: 2.65, value: 391.83}, {at: 2.666667, value: 396.14}, {at: 2.683333, value: 402.35}, {at: 2.7, value: 410.79}, {at: 2.716667, value: 421.82}, {at: 2.733333, value: 435.77}, {at: 2.75, value: 452.98}, {at: 2.766667, value: 473.81}, {at: 2.783333, value: 498.6}, {at: 2.8, value: 527.69}, {at: 2.816667, value: 561.42}, {at: 2.833333, value: 600.14}, {at: 2.85, value: 644.2}, {at: 2.866667, value: 693.93}, {at: 2.883333, value: 749.68}, {at: 2.9, value: 808.17}, {at: 2.916667, value: 860.87}, {at: 2.933333, value: 907.72}, {at: 2.95, value: 949.06}, {at: 2.966667, value: 985.25}, {at: 2.983333, value: 1016.62}, {at: 3, value: 1043.51}, {at: 3.016667, value: 1066.28}, {at: 3.033333, value: 1085.26}, {at: 3.05, value: 1100.8}, {at: 3.066667, value: 1113.24}, {at: 3.083333, value: 1122.93}, {at: 3.1, value: 1130.21}, {at: 3.116667, value: 1135.43}, {at: 3.133333, value: 1138.93}, {at: 3.15, value: 1141.05}, {at: 3.166667, value: 1142.14}, {at: 3.183333, value: 1142.54}, {at: 3.2, value: 1142.6}, {at: 4.066667, value: 1142.6}, {at: 4.083333, value: 1142.6}, {at: 4.1, value: 1142.79}, {at: 4.116667, value: 1143.56}, {at: 4.133333, value: 1145.31}, {at: 4.15, value: 1148.47}, {at: 4.166667, value: 1153.44}, {at: 4.183333, value: 1160.63}, {at: 4.2, value: 1170.46}, {at: 4.216667, value: 1183.33}, {at: 4.233333, value: 1199.66}, {at: 4.25, value: 1219.86}, {at: 4.266667, value: 1244.33}, {at: 4.283333, value: 1273.5}, {at: 4.3, value: 1305.18}, {at: 4.316667, value: 1332.39}, {at: 4.333333, value: 1355.07}, {at: 4.35, value: 1373.64}, {at: 4.366667, value: 1388.51}, {at: 4.383333, value: 1400.09}, {at: 4.4, value: 1408.8}, {at: 4.416667, value: 1415.03}, {at: 4.433333, value: 1419.21}, {at: 4.45, value: 1421.75}, {at: 4.466667, value: 1423.05}, {at: 4.483333, value: 1423.53}, {at: 4.5, value: 1423.6}, {at: 4.55, value: 1423.6}, {at: 4.566667, value: 1423.59}, {at: 4.583333, value: 1423.34}, {at: 4.6, value: 1422.48}, {at: 4.616667, value: 1420.63}, {at: 4.633333, value: 1417.41}, {at: 4.65, value: 1412.43}, {at: 4.666667, value: 1405.31}, {at: 4.683333, value: 1397.34}, {at: 4.7, value: 1391.55}, {at: 4.716667, value: 1387.67}, {at: 4.733333, value: 1385.32}, {at: 4.75, value: 1384.11}, {at: 4.766667, value: 1383.66}, {at: 4.783333, value: 1383.6}, {at: 4.85, value: 1383.6}, {at: 4.866667, value: 1383.59}, {at: 4.883333, value: 1383.39}, {at: 4.9, value: 1382.71}, {at: 4.916667, value: 1381.24}, {at: 4.933333, value: 1378.67}, {at: 4.95, value: 1374.71}, {at: 4.966667, value: 1369.05}, {at: 4.983333, value: 1361.38}, {at: 5, value: 1351.4}, {at: 5.016667, value: 1340.52}, {at: 5.033333, value: 1331.96}, {at: 5.05, value: 1325.54}, {at: 5.066667, value: 1320.93}, {at: 5.083333, value: 1317.84}, {at: 5.1, value: 1315.97}, {at: 5.116667, value: 1315.01}, {at: 5.133333, value: 1314.65}, {at: 5.15, value: 1314.6}, {at: 5.2, value: 1314.6}, {at: 5.216667, value: 1314.61}, {at: 5.233333, value: 1314.86}, {at: 5.25, value: 1315.72}, {at: 5.266667, value: 1317.57}, {at: 5.283333, value: 1320.79}, {at: 5.3, value: 1325.77}, {at: 5.316667, value: 1332.89}, {at: 5.333333, value: 1340.86}, {at: 5.35, value: 1346.65}, {at: 5.366667, value: 1350.53}, {at: 5.383333, value: 1352.88}, {at: 5.4, value: 1354.09}, {at: 5.416667, value: 1354.54}, {at: 5.433333, value: 1354.6}, {at: 5.466667, value: 1354.6}, {at: 5.483333, value: 1354.58}, {at: 5.5, value: 1353.91}, {at: 5.516667, value: 1351.13}, {at: 5.533333, value: 1344.75}, {at: 5.55, value: 1333.24}, {at: 5.566667, value: 1315.44}, {at: 5.583333, value: 1300.14}, {at: 5.6, value: 1290.87}, {at: 5.616667, value: 1286.11}, {at: 5.633333, value: 1284.35}, {at: 5.65, value: 1284.1}, {at: 5.716667, value: 1284.1}, {at: 5.733333, value: 1284.28}, {at: 5.75, value: 1286.15}, {at: 5.766667, value: 1291.81}, {at: 5.783333, value: 1303.38}, {at: 5.8, value: 1322.96}, {at: 5.816667, value: 1352.65}, {at: 5.833333, value: 1394.58}, {at: 5.85, value: 1450.84}, {at: 5.866667, value: 1520.71}, {at: 5.883333, value: 1580.08}, {at: 5.9, value: 1624.71}, {at: 5.916667, value: 1656.68}, {at: 5.933333, value: 1678.11}, {at: 5.95, value: 1691.11}, {at: 5.966667, value: 1697.79}, {at: 5.983333, value: 1700.25}, {at: 6, value: 1700.6}, {at: 8.983333, value: 1700.6}]}
      y={[{at: 0, value: 1059.5}, {at: 0.283333, value: 1059.5}, {at: 0.316667, value: 1059.45}, {at: 0.333333, value: 1059.14}, {at: 0.35, value: 1058.32}, {at: 0.366667, value: 1056.76}, {at: 0.383333, value: 1054.19}, {at: 0.4, value: 1050.38}, {at: 0.416667, value: 1045.08}, {at: 0.433333, value: 1038.04}, {at: 0.45, value: 1029.03}, {at: 0.466667, value: 1017.79}, {at: 0.483333, value: 1004.08}, {at: 0.5, value: 987.65}, {at: 0.516667, value: 968.26}, {at: 0.533333, value: 945.65}, {at: 0.55, value: 919.6}, {at: 0.566667, value: 889.84}, {at: 0.583333, value: 856.14}, {at: 0.6, value: 818.26}, {at: 0.616667, value: 780.63}, {at: 0.633333, value: 747.19}, {at: 0.65, value: 717.67}, {at: 0.666667, value: 691.84}, {at: 0.683333, value: 669.44}, {at: 0.7, value: 650.24}, {at: 0.716667, value: 633.99}, {at: 0.733333, value: 620.44}, {at: 0.75, value: 609.34}, {at: 0.766667, value: 600.46}, {at: 0.783333, value: 593.54}, {at: 0.8, value: 588.34}, {at: 0.816667, value: 584.62}, {at: 0.833333, value: 582.12}, {at: 0.85, value: 580.61}, {at: 0.866667, value: 579.83}, {at: 0.883333, value: 579.54}, {at: 0.9, value: 579.5}, {at: 0.966667, value: 579.5}, {at: 0.983333, value: 579.5}, {at: 1, value: 579.36}, {at: 1.016667, value: 578.66}, {at: 1.033333, value: 576.91}, {at: 1.05, value: 573.64}, {at: 1.066667, value: 568.38}, {at: 1.083333, value: 560.64}, {at: 1.1, value: 549.97}, {at: 1.116667, value: 535.88}, {at: 1.133333, value: 517.89}, {at: 1.15, value: 497.18}, {at: 1.166667, value: 480.01}, {at: 1.183333, value: 466.64}, {at: 1.2, value: 456.59}, {at: 1.216667, value: 449.39}, {at: 1.233333, value: 444.56}, {at: 1.25, value: 441.64}, {at: 1.266667, value: 440.13}, {at: 1.283333, value: 439.58}, {at: 1.3, value: 439.5}, {at: 1.6, value: 439.5}, {at: 1.633333, value: 439.48}, {at: 1.666667, value: 439.31}, {at: 1.7, value: 438.88}, {at: 1.716667, value: 438.51}, {at: 1.733333, value: 438.02}, {at: 1.75, value: 437.39}, {at: 1.766667, value: 436.61}, {at: 1.783333, value: 435.65}, {at: 1.816667, value: 433.35}, {at: 1.833333, value: 432.39}, {at: 1.85, value: 431.61}, {at: 1.866667, value: 430.98}, {at: 1.883333, value: 430.49}, {at: 1.9, value: 430.13}, {at: 1.916667, value: 429.86}, {at: 1.95, value: 429.58}, {at: 2, value: 429.5}, {at: 2.566667, value: 429.5}, {at: 2.6, value: 429.55}, {at: 2.616667, value: 429.73}, {at: 2.633333, value: 430.12}, {at: 2.65, value: 430.83}, {at: 2.666667, value: 431.92}, {at: 2.683333, value: 433.5}, {at: 2.7, value: 435.64}, {at: 2.716667, value: 438.44}, {at: 2.733333, value: 441.99}, {at: 2.75, value: 446.36}, {at: 2.766667, value: 451.65}, {at: 2.783333, value: 457.94}, {at: 2.8, value: 465.33}, {at: 2.816667, value: 473.9}, {at: 2.833333, value: 483.73}, {at: 2.85, value: 494.92}, {at: 2.866667, value: 507.55}, {at: 2.883333, value: 521.71}, {at: 2.9, value: 536.57}, {at: 2.916667, value: 549.95}, {at: 2.933333, value: 561.85}, {at: 2.95, value: 572.35}, {at: 2.966667, value: 581.54}, {at: 2.983333, value: 589.5}, {at: 3, value: 596.33}, {at: 3.016667, value: 602.12}, {at: 3.033333, value: 606.94}, {at: 3.05, value: 610.88}, {at: 3.066667, value: 614.04}, {at: 3.083333, value: 616.5}, {at: 3.1, value: 618.35}, {at: 3.116667, value: 619.68}, {at: 3.133333, value: 620.57}, {at: 3.15, value: 621.11}, {at: 3.166667, value: 621.38}, {at: 3.2, value: 621.5}, {at: 4.066667, value: 621.5}, {at: 4.1, value: 621.56}, {at: 4.116667, value: 621.82}, {at: 4.133333, value: 622.41}, {at: 4.15, value: 623.46}, {at: 4.166667, value: 625.13}, {at: 4.183333, value: 627.53}, {at: 4.2, value: 630.82}, {at: 4.216667, value: 635.12}, {at: 4.233333, value: 640.59}, {at: 4.25, value: 647.34}, {at: 4.266667, value: 655.53}, {at: 4.283333, value: 665.29}, {at: 4.3, value: 675.89}, {at: 4.316667, value: 684.99}, {at: 4.333333, value: 692.58}, {at: 4.35, value: 698.79}, {at: 4.366667, value: 703.76}, {at: 4.383333, value: 707.64}, {at: 4.4, value: 710.55}, {at: 4.416667, value: 712.63}, {at: 4.433333, value: 714.03}, {at: 4.45, value: 714.88}, {at: 4.466667, value: 715.32}, {at: 4.483333, value: 715.48}, {at: 4.5, value: 715.5}, {at: 5.466667, value: 715.5}, {at: 5.483333, value: 715.52}, {at: 5.5, value: 716.18}, {at: 5.516667, value: 718.94}, {at: 5.533333, value: 725.28}, {at: 5.55, value: 736.7}, {at: 5.566667, value: 754.39}, {at: 5.583333, value: 769.57}, {at: 5.6, value: 778.78}, {at: 5.616667, value: 783.51}, {at: 5.633333, value: 785.25}, {at: 5.65, value: 785.5}, {at: 5.716667, value: 785.5}, {at: 5.733333, value: 785.39}, {at: 5.75, value: 784.24}, {at: 5.766667, value: 780.76}, {at: 5.783333, value: 773.65}, {at: 5.8, value: 761.62}, {at: 5.816667, value: 743.36}, {at: 5.833333, value: 717.6}, {at: 5.85, value: 683.02}, {at: 5.866667, value: 640.07}, {at: 5.883333, value: 603.57}, {at: 5.9, value: 576.15}, {at: 5.916667, value: 556.49}, {at: 5.933333, value: 543.32}, {at: 5.95, value: 535.33}, {at: 5.966667, value: 531.23}, {at: 5.983333, value: 529.72}, {at: 6, value: 529.5}, {at: 8.983333, value: 529.5}]}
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
      opacity={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.216667, value: 0.0982}, {at: 0.25, value: 0.2709}, {at: 0.283333, value: 0.4157}, {at: 0.316667, value: 0.5364}, {at: 0.35, value: 0.6367}, {at: 0.383333, value: 0.7194}, {at: 0.416667, value: 0.7872}, {at: 0.45, value: 0.8423}, {at: 0.483333, value: 0.8866}, {at: 0.5, value: 0.9053}, {at: 0.533333, value: 0.9366}, {at: 0.566667, value: 0.9606}, {at: 0.6, value: 0.9784}, {at: 0.633333, value: 0.9905}, {at: 0.666667, value: 0.9977}, {at: 0.7, value: 1}, {at: 8.983333, value: 1}]}
      radius={14}
      w={60}
      x={[{at: 0, value: 982.6}, {at: 0.283333, value: 982.6}, {at: 0.316667, value: 982.54}, {at: 0.333333, value: 982.2}, {at: 0.35, value: 981.28}, {at: 0.366667, value: 979.51}, {at: 0.383333, value: 976.62}, {at: 0.4, value: 972.34}, {at: 0.416667, value: 966.38}, {at: 0.433333, value: 958.46}, {at: 0.45, value: 948.32}, {at: 0.466667, value: 935.68}, {at: 0.483333, value: 920.25}, {at: 0.5, value: 901.77}, {at: 0.516667, value: 879.95}, {at: 0.533333, value: 854.52}, {at: 0.55, value: 825.21}, {at: 0.566667, value: 791.74}, {at: 0.583333, value: 753.82}, {at: 0.6, value: 711.2}, {at: 0.616667, value: 668.88}, {at: 0.633333, value: 631.25}, {at: 0.65, value: 598.04}, {at: 0.666667, value: 568.98}, {at: 0.683333, value: 543.79}, {at: 0.7, value: 522.19}, {at: 0.716667, value: 503.9}, {at: 0.733333, value: 488.66}, {at: 0.75, value: 476.18}, {at: 0.766667, value: 466.18}, {at: 0.783333, value: 458.4}, {at: 0.8, value: 452.55}, {at: 0.816667, value: 448.36}, {at: 0.833333, value: 445.55}, {at: 0.85, value: 443.84}, {at: 0.866667, value: 442.97}, {at: 0.883333, value: 442.65}, {at: 0.9, value: 442.6}, {at: 0.966667, value: 442.6}, {at: 1, value: 442.58}, {at: 1.016667, value: 442.49}, {at: 1.033333, value: 442.25}, {at: 1.05, value: 441.8}, {at: 1.066667, value: 441.09}, {at: 1.083333, value: 440.04}, {at: 1.1, value: 438.59}, {at: 1.116667, value: 436.68}, {at: 1.133333, value: 434.24}, {at: 1.15, value: 431.43}, {at: 1.166667, value: 429.1}, {at: 1.183333, value: 427.28}, {at: 1.2, value: 425.92}, {at: 1.216667, value: 424.94}, {at: 1.233333, value: 424.29}, {at: 1.25, value: 423.89}, {at: 1.266667, value: 423.69}, {at: 1.3, value: 423.6}, {at: 1.6, value: 423.6}, {at: 1.633333, value: 423.64}, {at: 1.666667, value: 423.95}, {at: 1.683333, value: 424.29}, {at: 1.7, value: 424.79}, {at: 1.716667, value: 425.49}, {at: 1.733333, value: 426.41}, {at: 1.75, value: 427.61}, {at: 1.766667, value: 429.1}, {at: 1.783333, value: 430.92}, {at: 1.816667, value: 435.28}, {at: 1.833333, value: 437.1}, {at: 1.85, value: 438.59}, {at: 1.866667, value: 439.79}, {at: 1.883333, value: 440.71}, {at: 1.9, value: 441.41}, {at: 1.916667, value: 441.91}, {at: 1.933333, value: 442.25}, {at: 1.95, value: 442.45}, {at: 1.966667, value: 442.56}, {at: 2, value: 442.6}, {at: 2.566667, value: 442.6}, {at: 2.583333, value: 442.61}, {at: 2.6, value: 442.79}, {at: 2.616667, value: 443.5}, {at: 2.633333, value: 445.06}, {at: 2.65, value: 447.83}, {at: 2.666667, value: 452.14}, {at: 2.683333, value: 458.35}, {at: 2.7, value: 466.79}, {at: 2.716667, value: 477.82}, {at: 2.733333, value: 491.77}, {at: 2.75, value: 508.98}, {at: 2.766667, value: 529.81}, {at: 2.783333, value: 554.6}, {at: 2.8, value: 583.69}, {at: 2.816667, value: 617.42}, {at: 2.833333, value: 656.14}, {at: 2.85, value: 700.2}, {at: 2.866667, value: 749.93}, {at: 2.883333, value: 805.68}, {at: 2.9, value: 864.17}, {at: 2.916667, value: 916.87}, {at: 2.933333, value: 963.72}, {at: 2.95, value: 1005.06}, {at: 2.966667, value: 1041.25}, {at: 2.983333, value: 1072.62}, {at: 3, value: 1099.51}, {at: 3.016667, value: 1122.28}, {at: 3.033333, value: 1141.26}, {at: 3.05, value: 1156.8}, {at: 3.066667, value: 1169.24}, {at: 3.083333, value: 1178.93}, {at: 3.1, value: 1186.21}, {at: 3.116667, value: 1191.43}, {at: 3.133333, value: 1194.93}, {at: 3.15, value: 1197.05}, {at: 3.166667, value: 1198.14}, {at: 3.183333, value: 1198.54}, {at: 3.2, value: 1198.6}, {at: 4.066667, value: 1198.6}, {at: 4.083333, value: 1198.6}, {at: 4.1, value: 1198.79}, {at: 4.116667, value: 1199.56}, {at: 4.133333, value: 1201.31}, {at: 4.15, value: 1204.47}, {at: 4.166667, value: 1209.44}, {at: 4.183333, value: 1216.63}, {at: 4.2, value: 1226.46}, {at: 4.216667, value: 1239.33}, {at: 4.233333, value: 1255.66}, {at: 4.25, value: 1275.86}, {at: 4.266667, value: 1300.33}, {at: 4.283333, value: 1329.5}, {at: 4.3, value: 1361.18}, {at: 4.316667, value: 1388.39}, {at: 4.333333, value: 1411.07}, {at: 4.35, value: 1429.64}, {at: 4.366667, value: 1444.51}, {at: 4.383333, value: 1456.09}, {at: 4.4, value: 1464.8}, {at: 4.416667, value: 1471.03}, {at: 4.433333, value: 1475.21}, {at: 4.45, value: 1477.75}, {at: 4.466667, value: 1479.05}, {at: 4.483333, value: 1479.53}, {at: 4.5, value: 1479.6}, {at: 4.55, value: 1479.6}, {at: 4.566667, value: 1479.59}, {at: 4.583333, value: 1479.34}, {at: 4.6, value: 1478.48}, {at: 4.616667, value: 1476.63}, {at: 4.633333, value: 1473.41}, {at: 4.65, value: 1468.43}, {at: 4.666667, value: 1461.31}, {at: 4.683333, value: 1453.34}, {at: 4.7, value: 1447.55}, {at: 4.716667, value: 1443.67}, {at: 4.733333, value: 1441.32}, {at: 4.75, value: 1440.11}, {at: 4.766667, value: 1439.66}, {at: 4.783333, value: 1439.6}, {at: 4.85, value: 1439.6}, {at: 4.866667, value: 1439.59}, {at: 4.883333, value: 1439.39}, {at: 4.9, value: 1438.71}, {at: 4.916667, value: 1437.24}, {at: 4.933333, value: 1434.67}, {at: 4.95, value: 1430.71}, {at: 4.966667, value: 1425.05}, {at: 4.983333, value: 1417.38}, {at: 5, value: 1407.4}, {at: 5.016667, value: 1396.52}, {at: 5.033333, value: 1387.96}, {at: 5.05, value: 1381.54}, {at: 5.066667, value: 1376.93}, {at: 5.083333, value: 1373.84}, {at: 5.1, value: 1371.97}, {at: 5.116667, value: 1371.01}, {at: 5.133333, value: 1370.65}, {at: 5.15, value: 1370.6}, {at: 5.2, value: 1370.6}, {at: 5.216667, value: 1370.61}, {at: 5.233333, value: 1370.86}, {at: 5.25, value: 1371.72}, {at: 5.266667, value: 1373.57}, {at: 5.283333, value: 1376.79}, {at: 5.3, value: 1381.77}, {at: 5.316667, value: 1388.89}, {at: 5.333333, value: 1396.86}, {at: 5.35, value: 1402.65}, {at: 5.366667, value: 1406.53}, {at: 5.383333, value: 1408.88}, {at: 5.4, value: 1410.09}, {at: 5.416667, value: 1410.54}, {at: 5.433333, value: 1410.6}, {at: 5.466667, value: 1410.6}, {at: 5.483333, value: 1410.58}, {at: 5.5, value: 1409.91}, {at: 5.516667, value: 1407.13}, {at: 5.533333, value: 1400.75}, {at: 5.55, value: 1389.24}, {at: 5.566667, value: 1371.44}, {at: 5.583333, value: 1356.14}, {at: 5.6, value: 1346.87}, {at: 5.616667, value: 1342.11}, {at: 5.633333, value: 1340.35}, {at: 5.65, value: 1340.1}, {at: 5.716667, value: 1340.1}, {at: 5.733333, value: 1340.28}, {at: 5.75, value: 1342.15}, {at: 5.766667, value: 1347.81}, {at: 5.783333, value: 1359.38}, {at: 5.8, value: 1378.96}, {at: 5.816667, value: 1408.65}, {at: 5.833333, value: 1450.58}, {at: 5.85, value: 1506.84}, {at: 5.866667, value: 1576.71}, {at: 5.883333, value: 1636.08}, {at: 5.9, value: 1680.71}, {at: 5.916667, value: 1712.68}, {at: 5.933333, value: 1734.11}, {at: 5.95, value: 1747.11}, {at: 5.966667, value: 1753.79}, {at: 5.983333, value: 1756.25}, {at: 6, value: 1756.6}, {at: 8.983333, value: 1756.6}]}
      y={[{at: 0, value: 1117.5}, {at: 0.283333, value: 1117.5}, {at: 0.316667, value: 1117.45}, {at: 0.333333, value: 1117.14}, {at: 0.35, value: 1116.32}, {at: 0.366667, value: 1114.76}, {at: 0.383333, value: 1112.19}, {at: 0.4, value: 1108.38}, {at: 0.416667, value: 1103.08}, {at: 0.433333, value: 1096.04}, {at: 0.45, value: 1087.03}, {at: 0.466667, value: 1075.79}, {at: 0.483333, value: 1062.08}, {at: 0.5, value: 1045.65}, {at: 0.516667, value: 1026.26}, {at: 0.533333, value: 1003.65}, {at: 0.55, value: 977.6}, {at: 0.566667, value: 947.84}, {at: 0.583333, value: 914.14}, {at: 0.6, value: 876.26}, {at: 0.616667, value: 838.63}, {at: 0.633333, value: 805.19}, {at: 0.65, value: 775.67}, {at: 0.666667, value: 749.84}, {at: 0.683333, value: 727.44}, {at: 0.7, value: 708.24}, {at: 0.716667, value: 691.99}, {at: 0.733333, value: 678.44}, {at: 0.75, value: 667.34}, {at: 0.766667, value: 658.46}, {at: 0.783333, value: 651.54}, {at: 0.8, value: 646.34}, {at: 0.816667, value: 642.62}, {at: 0.833333, value: 640.12}, {at: 0.85, value: 638.61}, {at: 0.866667, value: 637.83}, {at: 0.883333, value: 637.54}, {at: 0.9, value: 637.5}, {at: 0.966667, value: 637.5}, {at: 0.983333, value: 637.5}, {at: 1, value: 637.36}, {at: 1.016667, value: 636.66}, {at: 1.033333, value: 634.91}, {at: 1.05, value: 631.64}, {at: 1.066667, value: 626.38}, {at: 1.083333, value: 618.64}, {at: 1.1, value: 607.97}, {at: 1.116667, value: 593.88}, {at: 1.133333, value: 575.89}, {at: 1.15, value: 555.18}, {at: 1.166667, value: 538.01}, {at: 1.183333, value: 524.64}, {at: 1.2, value: 514.59}, {at: 1.216667, value: 507.39}, {at: 1.233333, value: 502.56}, {at: 1.25, value: 499.64}, {at: 1.266667, value: 498.13}, {at: 1.283333, value: 497.58}, {at: 1.3, value: 497.5}, {at: 1.6, value: 497.5}, {at: 1.633333, value: 497.48}, {at: 1.666667, value: 497.31}, {at: 1.7, value: 496.88}, {at: 1.716667, value: 496.51}, {at: 1.733333, value: 496.02}, {at: 1.75, value: 495.39}, {at: 1.766667, value: 494.61}, {at: 1.783333, value: 493.65}, {at: 1.816667, value: 491.35}, {at: 1.833333, value: 490.39}, {at: 1.85, value: 489.61}, {at: 1.866667, value: 488.98}, {at: 1.883333, value: 488.49}, {at: 1.9, value: 488.13}, {at: 1.916667, value: 487.86}, {at: 1.95, value: 487.58}, {at: 2, value: 487.5}, {at: 2.566667, value: 487.5}, {at: 2.6, value: 487.55}, {at: 2.616667, value: 487.73}, {at: 2.633333, value: 488.12}, {at: 2.65, value: 488.83}, {at: 2.666667, value: 489.92}, {at: 2.683333, value: 491.5}, {at: 2.7, value: 493.64}, {at: 2.716667, value: 496.44}, {at: 2.733333, value: 499.99}, {at: 2.75, value: 504.36}, {at: 2.766667, value: 509.65}, {at: 2.783333, value: 515.94}, {at: 2.8, value: 523.33}, {at: 2.816667, value: 531.9}, {at: 2.833333, value: 541.73}, {at: 2.85, value: 552.92}, {at: 2.866667, value: 565.55}, {at: 2.883333, value: 579.71}, {at: 2.9, value: 594.57}, {at: 2.916667, value: 607.95}, {at: 2.933333, value: 619.85}, {at: 2.95, value: 630.35}, {at: 2.966667, value: 639.54}, {at: 2.983333, value: 647.5}, {at: 3, value: 654.33}, {at: 3.016667, value: 660.12}, {at: 3.033333, value: 664.94}, {at: 3.05, value: 668.88}, {at: 3.066667, value: 672.04}, {at: 3.083333, value: 674.5}, {at: 3.1, value: 676.35}, {at: 3.116667, value: 677.68}, {at: 3.133333, value: 678.57}, {at: 3.15, value: 679.11}, {at: 3.166667, value: 679.38}, {at: 3.2, value: 679.5}, {at: 4.066667, value: 679.5}, {at: 4.1, value: 679.56}, {at: 4.116667, value: 679.82}, {at: 4.133333, value: 680.41}, {at: 4.15, value: 681.46}, {at: 4.166667, value: 683.13}, {at: 4.183333, value: 685.53}, {at: 4.2, value: 688.82}, {at: 4.216667, value: 693.12}, {at: 4.233333, value: 698.59}, {at: 4.25, value: 705.34}, {at: 4.266667, value: 713.53}, {at: 4.283333, value: 723.29}, {at: 4.3, value: 733.89}, {at: 4.316667, value: 742.99}, {at: 4.333333, value: 750.58}, {at: 4.35, value: 756.79}, {at: 4.366667, value: 761.76}, {at: 4.383333, value: 765.64}, {at: 4.4, value: 768.55}, {at: 4.416667, value: 770.63}, {at: 4.433333, value: 772.03}, {at: 4.45, value: 772.88}, {at: 4.466667, value: 773.32}, {at: 4.483333, value: 773.48}, {at: 4.5, value: 773.5}, {at: 5.466667, value: 773.5}, {at: 5.483333, value: 773.52}, {at: 5.5, value: 774.18}, {at: 5.516667, value: 776.94}, {at: 5.533333, value: 783.28}, {at: 5.55, value: 794.7}, {at: 5.566667, value: 812.39}, {at: 5.583333, value: 827.57}, {at: 5.6, value: 836.78}, {at: 5.616667, value: 841.51}, {at: 5.633333, value: 843.25}, {at: 5.65, value: 843.5}, {at: 5.716667, value: 843.5}, {at: 5.733333, value: 843.39}, {at: 5.75, value: 842.24}, {at: 5.766667, value: 838.76}, {at: 5.783333, value: 831.65}, {at: 5.8, value: 819.62}, {at: 5.816667, value: 801.36}, {at: 5.833333, value: 775.6}, {at: 5.85, value: 741.02}, {at: 5.866667, value: 698.07}, {at: 5.883333, value: 661.57}, {at: 5.9, value: 634.15}, {at: 5.916667, value: 614.49}, {at: 5.933333, value: 601.32}, {at: 5.95, value: 593.33}, {at: 5.966667, value: 589.23}, {at: 5.983333, value: 587.72}, {at: 6, value: 587.5}, {at: 8.983333, value: 587.5}]}
    />
    <Text
      id="ptr-tagt"
      align="center"
      color="{md.sys.color.on-primary}"
      font="flex"
      opacity={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.216667, value: 0.0656}, {at: 0.25, value: 0.19}, {at: 0.283333, value: 0.3056}, {at: 0.316667, value: 0.4122}, {at: 0.35, value: 0.51}, {at: 0.383333, value: 0.5989}, {at: 0.416667, value: 0.6789}, {at: 0.45, value: 0.75}, {at: 0.483333, value: 0.8122}, {at: 0.5, value: 0.84}, {at: 0.533333, value: 0.8889}, {at: 0.566667, value: 0.9289}, {at: 0.6, value: 0.96}, {at: 0.633333, value: 0.9822}, {at: 0.666667, value: 0.9956}, {at: 0.7, value: 1}, {at: 8.983333, value: 1}]}
      size={28}
      text="你"
      weight={600}
      x={[{at: 0, value: 982.6}, {at: 0.283333, value: 982.6}, {at: 0.316667, value: 982.54}, {at: 0.333333, value: 982.2}, {at: 0.35, value: 981.28}, {at: 0.366667, value: 979.51}, {at: 0.383333, value: 976.62}, {at: 0.4, value: 972.34}, {at: 0.416667, value: 966.38}, {at: 0.433333, value: 958.46}, {at: 0.45, value: 948.32}, {at: 0.466667, value: 935.68}, {at: 0.483333, value: 920.25}, {at: 0.5, value: 901.77}, {at: 0.516667, value: 879.95}, {at: 0.533333, value: 854.52}, {at: 0.55, value: 825.21}, {at: 0.566667, value: 791.74}, {at: 0.583333, value: 753.82}, {at: 0.6, value: 711.2}, {at: 0.616667, value: 668.88}, {at: 0.633333, value: 631.25}, {at: 0.65, value: 598.04}, {at: 0.666667, value: 568.98}, {at: 0.683333, value: 543.79}, {at: 0.7, value: 522.19}, {at: 0.716667, value: 503.9}, {at: 0.733333, value: 488.66}, {at: 0.75, value: 476.18}, {at: 0.766667, value: 466.18}, {at: 0.783333, value: 458.4}, {at: 0.8, value: 452.55}, {at: 0.816667, value: 448.36}, {at: 0.833333, value: 445.55}, {at: 0.85, value: 443.84}, {at: 0.866667, value: 442.97}, {at: 0.883333, value: 442.65}, {at: 0.9, value: 442.6}, {at: 0.966667, value: 442.6}, {at: 1, value: 442.58}, {at: 1.016667, value: 442.49}, {at: 1.033333, value: 442.25}, {at: 1.05, value: 441.8}, {at: 1.066667, value: 441.09}, {at: 1.083333, value: 440.04}, {at: 1.1, value: 438.59}, {at: 1.116667, value: 436.68}, {at: 1.133333, value: 434.24}, {at: 1.15, value: 431.43}, {at: 1.166667, value: 429.1}, {at: 1.183333, value: 427.28}, {at: 1.2, value: 425.92}, {at: 1.216667, value: 424.94}, {at: 1.233333, value: 424.29}, {at: 1.25, value: 423.89}, {at: 1.266667, value: 423.69}, {at: 1.3, value: 423.6}, {at: 1.6, value: 423.6}, {at: 1.633333, value: 423.64}, {at: 1.666667, value: 423.95}, {at: 1.683333, value: 424.29}, {at: 1.7, value: 424.79}, {at: 1.716667, value: 425.49}, {at: 1.733333, value: 426.41}, {at: 1.75, value: 427.61}, {at: 1.766667, value: 429.1}, {at: 1.783333, value: 430.92}, {at: 1.816667, value: 435.28}, {at: 1.833333, value: 437.1}, {at: 1.85, value: 438.59}, {at: 1.866667, value: 439.79}, {at: 1.883333, value: 440.71}, {at: 1.9, value: 441.41}, {at: 1.916667, value: 441.91}, {at: 1.933333, value: 442.25}, {at: 1.95, value: 442.45}, {at: 1.966667, value: 442.56}, {at: 2, value: 442.6}, {at: 2.566667, value: 442.6}, {at: 2.583333, value: 442.61}, {at: 2.6, value: 442.79}, {at: 2.616667, value: 443.5}, {at: 2.633333, value: 445.06}, {at: 2.65, value: 447.83}, {at: 2.666667, value: 452.14}, {at: 2.683333, value: 458.35}, {at: 2.7, value: 466.79}, {at: 2.716667, value: 477.82}, {at: 2.733333, value: 491.77}, {at: 2.75, value: 508.98}, {at: 2.766667, value: 529.81}, {at: 2.783333, value: 554.6}, {at: 2.8, value: 583.69}, {at: 2.816667, value: 617.42}, {at: 2.833333, value: 656.14}, {at: 2.85, value: 700.2}, {at: 2.866667, value: 749.93}, {at: 2.883333, value: 805.68}, {at: 2.9, value: 864.17}, {at: 2.916667, value: 916.87}, {at: 2.933333, value: 963.72}, {at: 2.95, value: 1005.06}, {at: 2.966667, value: 1041.25}, {at: 2.983333, value: 1072.62}, {at: 3, value: 1099.51}, {at: 3.016667, value: 1122.28}, {at: 3.033333, value: 1141.26}, {at: 3.05, value: 1156.8}, {at: 3.066667, value: 1169.24}, {at: 3.083333, value: 1178.93}, {at: 3.1, value: 1186.21}, {at: 3.116667, value: 1191.43}, {at: 3.133333, value: 1194.93}, {at: 3.15, value: 1197.05}, {at: 3.166667, value: 1198.14}, {at: 3.183333, value: 1198.54}, {at: 3.2, value: 1198.6}, {at: 4.066667, value: 1198.6}, {at: 4.083333, value: 1198.6}, {at: 4.1, value: 1198.79}, {at: 4.116667, value: 1199.56}, {at: 4.133333, value: 1201.31}, {at: 4.15, value: 1204.47}, {at: 4.166667, value: 1209.44}, {at: 4.183333, value: 1216.63}, {at: 4.2, value: 1226.46}, {at: 4.216667, value: 1239.33}, {at: 4.233333, value: 1255.66}, {at: 4.25, value: 1275.86}, {at: 4.266667, value: 1300.33}, {at: 4.283333, value: 1329.5}, {at: 4.3, value: 1361.18}, {at: 4.316667, value: 1388.39}, {at: 4.333333, value: 1411.07}, {at: 4.35, value: 1429.64}, {at: 4.366667, value: 1444.51}, {at: 4.383333, value: 1456.09}, {at: 4.4, value: 1464.8}, {at: 4.416667, value: 1471.03}, {at: 4.433333, value: 1475.21}, {at: 4.45, value: 1477.75}, {at: 4.466667, value: 1479.05}, {at: 4.483333, value: 1479.53}, {at: 4.5, value: 1479.6}, {at: 4.55, value: 1479.6}, {at: 4.566667, value: 1479.59}, {at: 4.583333, value: 1479.34}, {at: 4.6, value: 1478.48}, {at: 4.616667, value: 1476.63}, {at: 4.633333, value: 1473.41}, {at: 4.65, value: 1468.43}, {at: 4.666667, value: 1461.31}, {at: 4.683333, value: 1453.34}, {at: 4.7, value: 1447.55}, {at: 4.716667, value: 1443.67}, {at: 4.733333, value: 1441.32}, {at: 4.75, value: 1440.11}, {at: 4.766667, value: 1439.66}, {at: 4.783333, value: 1439.6}, {at: 4.85, value: 1439.6}, {at: 4.866667, value: 1439.59}, {at: 4.883333, value: 1439.39}, {at: 4.9, value: 1438.71}, {at: 4.916667, value: 1437.24}, {at: 4.933333, value: 1434.67}, {at: 4.95, value: 1430.71}, {at: 4.966667, value: 1425.05}, {at: 4.983333, value: 1417.38}, {at: 5, value: 1407.4}, {at: 5.016667, value: 1396.52}, {at: 5.033333, value: 1387.96}, {at: 5.05, value: 1381.54}, {at: 5.066667, value: 1376.93}, {at: 5.083333, value: 1373.84}, {at: 5.1, value: 1371.97}, {at: 5.116667, value: 1371.01}, {at: 5.133333, value: 1370.65}, {at: 5.15, value: 1370.6}, {at: 5.2, value: 1370.6}, {at: 5.216667, value: 1370.61}, {at: 5.233333, value: 1370.86}, {at: 5.25, value: 1371.72}, {at: 5.266667, value: 1373.57}, {at: 5.283333, value: 1376.79}, {at: 5.3, value: 1381.77}, {at: 5.316667, value: 1388.89}, {at: 5.333333, value: 1396.86}, {at: 5.35, value: 1402.65}, {at: 5.366667, value: 1406.53}, {at: 5.383333, value: 1408.88}, {at: 5.4, value: 1410.09}, {at: 5.416667, value: 1410.54}, {at: 5.433333, value: 1410.6}, {at: 5.466667, value: 1410.6}, {at: 5.483333, value: 1410.58}, {at: 5.5, value: 1409.91}, {at: 5.516667, value: 1407.13}, {at: 5.533333, value: 1400.75}, {at: 5.55, value: 1389.24}, {at: 5.566667, value: 1371.44}, {at: 5.583333, value: 1356.14}, {at: 5.6, value: 1346.87}, {at: 5.616667, value: 1342.11}, {at: 5.633333, value: 1340.35}, {at: 5.65, value: 1340.1}, {at: 5.716667, value: 1340.1}, {at: 5.733333, value: 1340.28}, {at: 5.75, value: 1342.15}, {at: 5.766667, value: 1347.81}, {at: 5.783333, value: 1359.38}, {at: 5.8, value: 1378.96}, {at: 5.816667, value: 1408.65}, {at: 5.833333, value: 1450.58}, {at: 5.85, value: 1506.84}, {at: 5.866667, value: 1576.71}, {at: 5.883333, value: 1636.08}, {at: 5.9, value: 1680.71}, {at: 5.916667, value: 1712.68}, {at: 5.933333, value: 1734.11}, {at: 5.95, value: 1747.11}, {at: 5.966667, value: 1753.79}, {at: 5.983333, value: 1756.25}, {at: 6, value: 1756.6}, {at: 8.983333, value: 1756.6}]}
      y={[{at: 0, value: 1117.5}, {at: 0.283333, value: 1117.5}, {at: 0.316667, value: 1117.45}, {at: 0.333333, value: 1117.14}, {at: 0.35, value: 1116.32}, {at: 0.366667, value: 1114.76}, {at: 0.383333, value: 1112.19}, {at: 0.4, value: 1108.38}, {at: 0.416667, value: 1103.08}, {at: 0.433333, value: 1096.04}, {at: 0.45, value: 1087.03}, {at: 0.466667, value: 1075.79}, {at: 0.483333, value: 1062.08}, {at: 0.5, value: 1045.65}, {at: 0.516667, value: 1026.26}, {at: 0.533333, value: 1003.65}, {at: 0.55, value: 977.6}, {at: 0.566667, value: 947.84}, {at: 0.583333, value: 914.14}, {at: 0.6, value: 876.26}, {at: 0.616667, value: 838.63}, {at: 0.633333, value: 805.19}, {at: 0.65, value: 775.67}, {at: 0.666667, value: 749.84}, {at: 0.683333, value: 727.44}, {at: 0.7, value: 708.24}, {at: 0.716667, value: 691.99}, {at: 0.733333, value: 678.44}, {at: 0.75, value: 667.34}, {at: 0.766667, value: 658.46}, {at: 0.783333, value: 651.54}, {at: 0.8, value: 646.34}, {at: 0.816667, value: 642.62}, {at: 0.833333, value: 640.12}, {at: 0.85, value: 638.61}, {at: 0.866667, value: 637.83}, {at: 0.883333, value: 637.54}, {at: 0.9, value: 637.5}, {at: 0.966667, value: 637.5}, {at: 0.983333, value: 637.5}, {at: 1, value: 637.36}, {at: 1.016667, value: 636.66}, {at: 1.033333, value: 634.91}, {at: 1.05, value: 631.64}, {at: 1.066667, value: 626.38}, {at: 1.083333, value: 618.64}, {at: 1.1, value: 607.97}, {at: 1.116667, value: 593.88}, {at: 1.133333, value: 575.89}, {at: 1.15, value: 555.18}, {at: 1.166667, value: 538.01}, {at: 1.183333, value: 524.64}, {at: 1.2, value: 514.59}, {at: 1.216667, value: 507.39}, {at: 1.233333, value: 502.56}, {at: 1.25, value: 499.64}, {at: 1.266667, value: 498.13}, {at: 1.283333, value: 497.58}, {at: 1.3, value: 497.5}, {at: 1.6, value: 497.5}, {at: 1.633333, value: 497.48}, {at: 1.666667, value: 497.31}, {at: 1.7, value: 496.88}, {at: 1.716667, value: 496.51}, {at: 1.733333, value: 496.02}, {at: 1.75, value: 495.39}, {at: 1.766667, value: 494.61}, {at: 1.783333, value: 493.65}, {at: 1.816667, value: 491.35}, {at: 1.833333, value: 490.39}, {at: 1.85, value: 489.61}, {at: 1.866667, value: 488.98}, {at: 1.883333, value: 488.49}, {at: 1.9, value: 488.13}, {at: 1.916667, value: 487.86}, {at: 1.95, value: 487.58}, {at: 2, value: 487.5}, {at: 2.566667, value: 487.5}, {at: 2.6, value: 487.55}, {at: 2.616667, value: 487.73}, {at: 2.633333, value: 488.12}, {at: 2.65, value: 488.83}, {at: 2.666667, value: 489.92}, {at: 2.683333, value: 491.5}, {at: 2.7, value: 493.64}, {at: 2.716667, value: 496.44}, {at: 2.733333, value: 499.99}, {at: 2.75, value: 504.36}, {at: 2.766667, value: 509.65}, {at: 2.783333, value: 515.94}, {at: 2.8, value: 523.33}, {at: 2.816667, value: 531.9}, {at: 2.833333, value: 541.73}, {at: 2.85, value: 552.92}, {at: 2.866667, value: 565.55}, {at: 2.883333, value: 579.71}, {at: 2.9, value: 594.57}, {at: 2.916667, value: 607.95}, {at: 2.933333, value: 619.85}, {at: 2.95, value: 630.35}, {at: 2.966667, value: 639.54}, {at: 2.983333, value: 647.5}, {at: 3, value: 654.33}, {at: 3.016667, value: 660.12}, {at: 3.033333, value: 664.94}, {at: 3.05, value: 668.88}, {at: 3.066667, value: 672.04}, {at: 3.083333, value: 674.5}, {at: 3.1, value: 676.35}, {at: 3.116667, value: 677.68}, {at: 3.133333, value: 678.57}, {at: 3.15, value: 679.11}, {at: 3.166667, value: 679.38}, {at: 3.2, value: 679.5}, {at: 4.066667, value: 679.5}, {at: 4.1, value: 679.56}, {at: 4.116667, value: 679.82}, {at: 4.133333, value: 680.41}, {at: 4.15, value: 681.46}, {at: 4.166667, value: 683.13}, {at: 4.183333, value: 685.53}, {at: 4.2, value: 688.82}, {at: 4.216667, value: 693.12}, {at: 4.233333, value: 698.59}, {at: 4.25, value: 705.34}, {at: 4.266667, value: 713.53}, {at: 4.283333, value: 723.29}, {at: 4.3, value: 733.89}, {at: 4.316667, value: 742.99}, {at: 4.333333, value: 750.58}, {at: 4.35, value: 756.79}, {at: 4.366667, value: 761.76}, {at: 4.383333, value: 765.64}, {at: 4.4, value: 768.55}, {at: 4.416667, value: 770.63}, {at: 4.433333, value: 772.03}, {at: 4.45, value: 772.88}, {at: 4.466667, value: 773.32}, {at: 4.483333, value: 773.48}, {at: 4.5, value: 773.5}, {at: 5.466667, value: 773.5}, {at: 5.483333, value: 773.52}, {at: 5.5, value: 774.18}, {at: 5.516667, value: 776.94}, {at: 5.533333, value: 783.28}, {at: 5.55, value: 794.7}, {at: 5.566667, value: 812.39}, {at: 5.583333, value: 827.57}, {at: 5.6, value: 836.78}, {at: 5.616667, value: 841.51}, {at: 5.633333, value: 843.25}, {at: 5.65, value: 843.5}, {at: 5.716667, value: 843.5}, {at: 5.733333, value: 843.39}, {at: 5.75, value: 842.24}, {at: 5.766667, value: 838.76}, {at: 5.783333, value: 831.65}, {at: 5.8, value: 819.62}, {at: 5.816667, value: 801.36}, {at: 5.833333, value: 775.6}, {at: 5.85, value: 741.02}, {at: 5.866667, value: 698.07}, {at: 5.883333, value: 661.57}, {at: 5.9, value: 634.15}, {at: 5.916667, value: 614.49}, {at: 5.933333, value: 601.32}, {at: 5.95, value: 593.33}, {at: 5.966667, value: 589.23}, {at: 5.983333, value: 587.72}, {at: 6, value: 587.5}, {at: 8.983333, value: 587.5}]}
    />
  </Composition>
);
