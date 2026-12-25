import SoftBurst from "@moga/m3e/soft-burst.tsx";
import Cookie9 from "@moga/m3e/cookie-9.tsx";
import Pentagon from "@moga/m3e/pentagon.tsx";
import Pill from "@moga/m3e/pill.tsx";
import Circle from "@moga/m3e/circle.tsx";

export const meta = {"title":"Panel: which one?"};

export default (
  <Composition
    id="el-panel-vague-hold"
    background="transparent"
    duration={7.316667}
    fps={60}
    height={1080}
    seed="classic-blue"
    variant="tonal-spot"
    width={1920}
  >
    <Rect
      id="chat"
      fill="{md.sys.color.surface-container-low}"
      h={920}
      opacity={[{at: 0.1, value: 0}, {at: 0.333, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
      radius={32}
      scale={[{at: 0.1, value: 0.85}, {at: 0.537, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      w={840}
      x={500}
      y={540}
    />
    <Text
      id="chat-h"
      align="left"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 0.25, value: 0}, {at: 0.75, value: 1, ease: "out(2)"}]}
      size={34}
      text="Chat"
      w={300}
      weight={700}
      x={270}
      y={140}
    />
    <Rect
      id="in"
      fill="{md.sys.color.surface-container-high}"
      h={88}
      radius={9999}
      scale={[{at: 0.3, value: 0}, {at: 0.9, value: 1, ease: "outBack(1.4)"}]}
      w={700}
      x={470}
      y={930}
    />
    <Rect
      id="send"
      fill="{md.sys.color.primary}"
      h={72}
      radius={9999}
      scale={[{at: 0, value: 0}, {at: 0.4, value: 0}, {at: 0.416667, value: 0.1178}, {at: 0.433333, value: 0.227}, {at: 0.45, value: 0.3278}, {at: 0.466667, value: 0.4206}, {at: 0.483333, value: 0.5057}, {at: 0.5, value: 0.5833}, {at: 0.516667, value: 0.6539}, {at: 0.533333, value: 0.7177}, {at: 0.55, value: 0.775}, {at: 0.566667, value: 0.8261}, {at: 0.583333, value: 0.8714}, {at: 0.6, value: 0.9111}, {at: 0.616667, value: 0.9456}, {at: 0.633333, value: 0.9751}, {at: 0.65, value: 1}, {at: 0.666667, value: 1.0206}, {at: 0.683333, value: 1.0371}, {at: 0.7, value: 1.05}, {at: 0.716667, value: 1.0595}, {at: 0.733333, value: 1.0658}, {at: 0.75, value: 1.0694}, {at: 0.766667, value: 1.0706}, {at: 0.783333, value: 1.0695}, {at: 0.8, value: 1.0667}, {at: 0.816667, value: 1.0622}, {at: 0.85, value: 1.05}, {at: 0.9, value: 1.0278}, {at: 0.933333, value: 1.014}, {at: 0.95, value: 1.0083}, {at: 0.966667, value: 1.0039}, {at: 0.983333, value: 1.001}, {at: 1, value: 1}, {at: 1.55, value: 1}, {at: 1.566667, value: 0.9933}, {at: 1.6, value: 0.9703}, {at: 1.616667, value: 0.9621}, {at: 1.633333, value: 0.9567}, {at: 1.65, value: 0.9597}, {at: 1.683333, value: 0.9799}, {at: 1.7, value: 0.9879}, {at: 1.716667, value: 0.9933}, {at: 1.733333, value: 0.9965}, {at: 1.75, value: 0.9984}, {at: 1.8, value: 1}, {at: 2.166667, value: 1}, {at: 3.3, value: 1}, {at: 3.316667, value: 0.9933}, {at: 3.35, value: 0.9703}, {at: 3.366667, value: 0.9621}, {at: 3.383333, value: 0.9567}, {at: 3.4, value: 0.9597}, {at: 3.433333, value: 0.9799}, {at: 3.45, value: 0.9879}, {at: 3.466667, value: 0.9933}, {at: 3.483333, value: 0.9965}, {at: 3.5, value: 0.9984}, {at: 3.55, value: 1}, {at: 3.916667, value: 1}, {at: 5, value: 1}, {at: 5.016667, value: 0.9933}, {at: 5.05, value: 0.9703}, {at: 5.066667, value: 0.9621}, {at: 5.083333, value: 0.9567}, {at: 5.1, value: 0.9597}, {at: 5.133333, value: 0.9799}, {at: 5.15, value: 0.9879}, {at: 5.166667, value: 0.9933}, {at: 5.183333, value: 0.9965}, {at: 5.2, value: 0.9984}, {at: 5.25, value: 1}, {at: 5.616667, value: 1}, {at: 7.3, value: 1}]}
      w={72}
      x={868}
      y={930}
    />
    <Layer id="send-i" opacity={[{at: 0.45, value: 0}, {at: 0.95, value: 1, ease: "out(2)"}]} x={868} y={930}>
      <Path
        id="path"
        d="M15 25 V5 M6 13 L15 5 L24 13"
        stroke="{md.sys.color.on-primary}"
        strokeWidth={4}
        x={-15}
        y={-15}
      />
      <Draw id="send-i-draw" in={[ref("path")]} />
      <Output id="send-i-out" in={ref("send-i-draw")} />
    </Layer>
    <Text
      id="in-t0"
      align="left"
      caret={[{at: 0, value: 1}, {at: 0.483333, value: 1}, {at: 0.5, value: 0}, {at: 0.516667, value: 1}, {at: 1.483333, value: 1}, {at: 1.5, value: 0}, {at: 1.983333, value: 0}, {at: 2, value: 1}, {at: 2.483333, value: 1}, {at: 2.5, value: 0}, {at: 2.983333, value: 0}, {at: 3, value: 1}, {at: 3.483333, value: 1}, {at: 3.5, value: 0}, {at: 3.983333, value: 0}, {at: 4, value: 1}, {at: 4.483333, value: 1}, {at: 4.5, value: 0}, {at: 4.983333, value: 0}, {at: 5, value: 1}, {at: 5.483333, value: 1}, {at: 5.5, value: 0}, {at: 5.983333, value: 0}, {at: 6, value: 1}, {at: 6.483333, value: 1}, {at: 6.5, value: 0}, {at: 6.983333, value: 0}, {at: 7, value: 1}, {at: 7.3, value: 1}]}
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 0.5, value: 0}, {at: 0.53, value: 1}, {at: 1.6, value: 1}, {at: 1.7, value: 0, ease: "outQuad"}]}
      size={28}
      text="The blue one on the left, up a bit"
      typed={[{at: 0, value: 0}, {at: 0.5, value: 0}, {at: 0.533333, value: 0.6667}, {at: 0.55, value: 1.1376}, {at: 0.566667, value: 3.0794}, {at: 0.6, value: 3.746}, {at: 0.616667, value: 4}, {at: 0.633333, value: 5.0212}, {at: 0.65, value: 6.1587}, {at: 0.683333, value: 6.8254}, {at: 0.7, value: 7}, {at: 0.716667, value: 8.1005}, {at: 0.733333, value: 9.2381}, {at: 0.766667, value: 9.9048}, {at: 0.783333, value: 10.04}, {at: 0.816667, value: 12.32}, {at: 0.85, value: 12.98}, {at: 0.866667, value: 13.12}, {at: 0.883333, value: 15.06}, {at: 0.916667, value: 15.73}, {at: 0.933333, value: 16}, {at: 0.95, value: 17.01}, {at: 0.966667, value: 18.14}, {at: 1, value: 18.81}, {at: 1.016667, value: 19}, {at: 1.033333, value: 20.08}, {at: 1.05, value: 21.22}, {at: 1.083333, value: 21.89}, {at: 1.1, value: 22.03}, {at: 1.133333, value: 24.3}, {at: 1.166667, value: 24.97}, {at: 1.183333, value: 25.11}, {at: 1.2, value: 27.05}, {at: 1.233333, value: 27.71}, {at: 1.25, value: 28}, {at: 1.266667, value: 28.19}, {at: 1.283333, value: 30.13}, {at: 1.316667, value: 30.79}, {at: 1.333333, value: 31}, {at: 1.35, value: 32.07}, {at: 1.366667, value: 33.21}, {at: 1.4, value: 33.87}, {at: 1.416667, value: 34}, {at: 7.3, value: 34}]}
      w={560}
      weight={500}
      x={430}
      y={930}
    />
    <Group id="send-r0@clip">
      <Rect id="box" fill="#fff" h={72} off={true} radius={36} w={72} x={868} y={930} />
      <Rect
        id="send-r0"
        fill="{md.sys.color.on-primary}"
        h={172.8}
        matte={ref("box")}
        opacity={[{at: 1.55, value: 0}, {at: 1.7, value: 0.24, spring: "{md.sys.motion.spring.standard.effects.fast}"}, {at: 1.75, value: 0.24}, {at: 2.079, value: 0, spring: "{md.sys.motion.spring.standard.effects.slow}"}]}
        radius={86.4}
        scale={[{at: 1.55, value: 0.08}, {at: 2.037, value: 1, spring: "{md.sys.motion.spring.standard.spatial.slow}"}]}
        w={172.8}
        x={862}
        y={936}
      />
    </Group>
    <Rect
      id="hb0"
      fill="{md.sys.color.primary-container}"
      h={76}
      opacity={[{at: 1.65, value: 0}, {at: 2.15, value: 1, ease: "out(2)"}]}
      radius={28}
      w={491}
      x={634.5}
      y={[{at: 1.65, value: 300}, {at: 2.35, value: 240, ease: "out(3)"}]}
    />
    <Text
      id="hb-t0"
      align="left"
      color="{md.sys.color.on-primary-container}"
      font="flex"
      opacity={[{at: 1.65, value: 0}, {at: 2.15, value: 1, ease: "out(2)"}]}
      size={30}
      text="The blue one on the left, up a bit"
      w={439}
      weight={500}
      x={634.5}
      y={[{at: 1.65, value: 300}, {at: 2.35, value: 240, ease: "out(3)"}]}
    />
    <Text
      id="ai0"
      align="left"
      color="{md.sys.color.on-surface-variant}"
      font="flex"
      opacity={[{at: 2.1, value: 0}, {at: 2.6, value: 1, ease: "out(2)"}]}
      size={28}
      text="Done, moved it up."
      w={600}
      weight={400}
      x={420}
      y={320}
    />
    <Text
      id="in-t1"
      align="left"
      caret={[{at: 0, value: 1}, {at: 0.483333, value: 1}, {at: 0.5, value: 0}, {at: 0.983333, value: 0}, {at: 1, value: 1}, {at: 1.483333, value: 1}, {at: 1.5, value: 0}, {at: 1.983333, value: 0}, {at: 2, value: 1}, {at: 2.483333, value: 1}, {at: 2.5, value: 0}, {at: 2.55, value: 0}, {at: 2.566667, value: 1}, {at: 3.483333, value: 1}, {at: 3.5, value: 0}, {at: 3.983333, value: 0}, {at: 4, value: 1}, {at: 4.483333, value: 1}, {at: 4.5, value: 0}, {at: 4.983333, value: 0}, {at: 5, value: 1}, {at: 5.483333, value: 1}, {at: 5.5, value: 0}, {at: 5.983333, value: 0}, {at: 6, value: 1}, {at: 6.483333, value: 1}, {at: 6.5, value: 0}, {at: 6.983333, value: 0}, {at: 7, value: 1}, {at: 7.3, value: 1}]}
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 2.55, value: 0}, {at: 2.58, value: 1}, {at: 3.35, value: 1}, {at: 3.45, value: 0, ease: "outQuad"}]}
      size={28}
      text="Not the circle, the whole tile"
      typed={[{at: 0, value: 0}, {at: 2.55, value: 0}, {at: 2.583333, value: 0.6667}, {at: 2.6, value: 3.1333}, {at: 2.633333, value: 3.8}, {at: 2.65, value: 5}, {at: 2.666667, value: 6.2667}, {at: 2.7, value: 6.9333}, {at: 2.716667, value: 9.0667}, {at: 2.75, value: 9.7333}, {at: 2.766667, value: 10}, {at: 2.783333, value: 12.2}, {at: 2.816667, value: 12.87}, {at: 2.833333, value: 15}, {at: 2.883333, value: 16}, {at: 2.9, value: 18.13}, {at: 2.933333, value: 18.8}, {at: 2.95, value: 20}, {at: 2.966667, value: 21.27}, {at: 3, value: 21.93}, {at: 3.016667, value: 24.07}, {at: 3.05, value: 24.73}, {at: 3.066667, value: 25}, {at: 3.083333, value: 27.2}, {at: 3.116667, value: 27.87}, {at: 3.133333, value: 29.07}, {at: 3.166667, value: 29.73}, {at: 3.183333, value: 30}, {at: 7.3, value: 30}]}
      w={560}
      weight={500}
      x={430}
      y={930}
    />
    <Group id="send-r1@clip">
      <Rect id="box" fill="#fff" h={72} off={true} radius={36} w={72} x={868} y={930} />
      <Rect
        id="send-r1"
        fill="{md.sys.color.on-primary}"
        h={172.8}
        matte={ref("box")}
        opacity={[{at: 3.3, value: 0}, {at: 3.45, value: 0.24, spring: "{md.sys.motion.spring.standard.effects.fast}"}, {at: 3.5, value: 0.24}, {at: 3.829, value: 0, spring: "{md.sys.motion.spring.standard.effects.slow}"}]}
        radius={86.4}
        scale={[{at: 3.3, value: 0.08}, {at: 3.787, value: 1, spring: "{md.sys.motion.spring.standard.spatial.slow}"}]}
        w={172.8}
        x={862}
        y={936}
      />
    </Group>
    <Rect
      id="hb1"
      fill="{md.sys.color.primary-container}"
      h={76}
      opacity={[{at: 3.4, value: 0}, {at: 3.9, value: 1, ease: "out(2)"}]}
      radius={28}
      w={435}
      x={662.5}
      y={[{at: 3.4, value: 490}, {at: 4.1, value: 430, ease: "out(3)"}]}
    />
    <Text
      id="hb-t1"
      align="left"
      color="{md.sys.color.on-primary-container}"
      font="flex"
      opacity={[{at: 3.4, value: 0}, {at: 3.9, value: 1, ease: "out(2)"}]}
      size={30}
      text="Not the circle, the whole tile"
      w={383}
      weight={500}
      x={662.5}
      y={[{at: 3.4, value: 490}, {at: 4.1, value: 430, ease: "out(3)"}]}
    />
    <Text
      id="ai1"
      align="left"
      color="{md.sys.color.on-surface-variant}"
      font="flex"
      opacity={[{at: 3.85, value: 0}, {at: 4.35, value: 1, ease: "out(2)"}]}
      size={28}
      text="Done, the tile moved up."
      w={600}
      weight={400}
      x={420}
      y={510}
    />
    <Text
      id="in-t2"
      align="left"
      caret={[{at: 0, value: 1}, {at: 0.483333, value: 1}, {at: 0.5, value: 0}, {at: 0.983333, value: 0}, {at: 1, value: 1}, {at: 1.483333, value: 1}, {at: 1.5, value: 0}, {at: 1.983333, value: 0}, {at: 2, value: 1}, {at: 2.483333, value: 1}, {at: 2.5, value: 0}, {at: 2.983333, value: 0}, {at: 3, value: 1}, {at: 3.483333, value: 1}, {at: 3.5, value: 0}, {at: 3.983333, value: 0}, {at: 4, value: 1}, {at: 4.85, value: 1}, {at: 4.866667, value: 0}, {at: 4.983333, value: 0}, {at: 5, value: 1}, {at: 5.483333, value: 1}, {at: 5.5, value: 0}, {at: 5.983333, value: 0}, {at: 6, value: 1}, {at: 6.483333, value: 1}, {at: 6.5, value: 0}, {at: 6.983333, value: 0}, {at: 7, value: 1}, {at: 7.3, value: 1}]}
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 4.25, value: 0}, {at: 4.28, value: 1}, {at: 5.05, value: 1}, {at: 5.15, value: 0, ease: "outQuad"}]}
      size={28}
      text="Too far, back halfway"
      typed={[{at: 0, value: 0}, {at: 4.25, value: 0}, {at: 4.283333, value: 0.6667}, {at: 4.3, value: 1.0952}, {at: 4.333333, value: 3.2857}, {at: 4.366667, value: 3.9524}, {at: 4.383333, value: 4.0476}, {at: 4.416667, value: 6.2381}, {at: 4.45, value: 6.9048}, {at: 4.466667, value: 7}, {at: 4.5, value: 9.1905}, {at: 4.533333, value: 9.8571}, {at: 4.55, value: 10}, {at: 4.566667, value: 11.05}, {at: 4.583333, value: 12.14}, {at: 4.616667, value: 12.81}, {at: 4.633333, value: 13}, {at: 4.65, value: 14}, {at: 4.666667, value: 15.1}, {at: 4.7, value: 15.76}, {at: 4.716667, value: 16}, {at: 4.733333, value: 16.19}, {at: 4.75, value: 18.05}, {at: 4.783333, value: 18.71}, {at: 4.8, value: 19}, {at: 4.816667, value: 19.14}, {at: 4.833333, value: 20.24}, {at: 4.866667, value: 20.9}, {at: 4.883333, value: 21}, {at: 7.3, value: 21}]}
      w={560}
      weight={500}
      x={430}
      y={930}
    />
    <Group id="send-r2@clip">
      <Rect id="box" fill="#fff" h={72} off={true} radius={36} w={72} x={868} y={930} />
      <Rect
        id="send-r2"
        fill="{md.sys.color.on-primary}"
        h={172.8}
        matte={ref("box")}
        opacity={[{at: 5, value: 0}, {at: 5.15, value: 0.24, spring: "{md.sys.motion.spring.standard.effects.fast}"}, {at: 5.2, value: 0.24}, {at: 5.529, value: 0, spring: "{md.sys.motion.spring.standard.effects.slow}"}]}
        radius={86.4}
        scale={[{at: 5, value: 0.08}, {at: 5.487, value: 1, spring: "{md.sys.motion.spring.standard.spatial.slow}"}]}
        w={172.8}
        x={862}
        y={936}
      />
    </Group>
    <Group id="hb2@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 100000}, {at: 7.033333, value: 100000}, {at: 7.05, value: 0.01}, {at: 7.3, value: 0.01}]}
        off={true}
        w={[{at: 0, value: 100000}, {at: 7.033333, value: 100000}, {at: 7.05, value: 0.01}, {at: 7.3, value: 0.01}]}
        x={[{at: 0, value: 0}, {at: 7.033333, value: 0}, {at: 7.05, value: -99999}, {at: 7.3, value: -99999}]}
        y={[{at: 0, value: 0}, {at: 7.033333, value: 0}, {at: 7.05, value: -99999}, {at: 7.3, value: -99999}]}
      />
      <Rect
        id="hb2"
        fill="{md.sys.color.primary-container}"
        h={76}
        matte={ref("box")}
        opacity={[{at: 5.1, value: 0}, {at: 5.6, value: 1, ease: "out(2)"}]}
        radius={28}
        w={347}
        x={706.5}
        y={[{at: 5.1, value: 680}, {at: 5.8, value: 620, ease: "out(3)"}]}
      />
    </Group>
    <Group id="hb-t2@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 100000}, {at: 7.033333, value: 100000}, {at: 7.05, value: 0.01}, {at: 7.3, value: 0.01}]}
        off={true}
        w={[{at: 0, value: 100000}, {at: 7.033333, value: 100000}, {at: 7.05, value: 0.01}, {at: 7.3, value: 0.01}]}
        x={[{at: 0, value: 0}, {at: 7.033333, value: 0}, {at: 7.05, value: -99999}, {at: 7.3, value: -99999}]}
        y={[{at: 0, value: 0}, {at: 7.033333, value: 0}, {at: 7.05, value: -99999}, {at: 7.3, value: -99999}]}
      />
      <Text
        id="hb-t2"
        align="left"
        color="{md.sys.color.on-primary-container}"
        font="flex"
        matte={ref("box")}
        opacity={[{at: 5.1, value: 0}, {at: 5.6, value: 1, ease: "out(2)"}, {at: 6.783333, value: 1}, {at: 7.033333, value: 0}]}
        size={30}
        text="Too far, back halfway"
        w={295}
        weight={500}
        x={706.5}
        y={[{at: 5.1, value: 680}, {at: 5.8, value: 620, ease: "out(3)"}]}
      />
    </Group>
    <Group id="ai-l">
      <Morph
        id="shape"
        fill="#4e5e8c"
        opacity={[{at: 5.5, value: 0}, {at: 6, value: 1, ease: "out(2)"}, {at: 6.9, value: 1}, {at: 7.3, value: 0, ease: "inOutSine"}]}
        progress={[{at: 0, value: 0}, {at: 5.5, value: 0}, {at: 5.516667, value: 0.0252}, {at: 5.533333, value: 0.0912}, {at: 5.55, value: 0.1847}, {at: 5.566667, value: 0.2944}, {at: 5.6, value: 0.5274}, {at: 5.616667, value: 0.6378}, {at: 5.633333, value: 0.7384}, {at: 5.65, value: 0.8269}, {at: 5.666667, value: 0.9019}, {at: 5.683333, value: 0.9632}, {at: 5.7, value: 1.0111}, {at: 5.716667, value: 1.0467}, {at: 5.733333, value: 1.0713}, {at: 5.75, value: 1.0863}, {at: 5.766667, value: 1.0936}, {at: 5.783333, value: 1.0945}, {at: 5.816667, value: 1.0834}, {at: 5.916667, value: 1.0218}, {at: 5.966667, value: 1.0018}, {at: 6.033333, value: 0.9915}, {at: 6.15, value: 0.9954}, {at: 6.166667, value: 1.0217}, {at: 6.183333, value: 1.0885}, {at: 6.2, value: 1.1829}, {at: 6.216667, value: 1.2933}, {at: 6.25, value: 1.5273}, {at: 6.266667, value: 1.6381}, {at: 6.283333, value: 1.739}, {at: 6.3, value: 1.8276}, {at: 6.316667, value: 1.9027}, {at: 6.333333, value: 1.964}, {at: 6.35, value: 2.0119}, {at: 6.366667, value: 2.0475}, {at: 6.383333, value: 2.072}, {at: 6.4, value: 2.0869}, {at: 6.416667, value: 2.0941}, {at: 6.433333, value: 2.0949}, {at: 6.466667, value: 2.0836}, {at: 6.566667, value: 2.0217}, {at: 6.616667, value: 2.0017}, {at: 6.683333, value: 1.9915}, {at: 6.8, value: 1.9954}, {at: 6.816667, value: 2.0217}, {at: 6.833333, value: 2.0886}, {at: 6.85, value: 2.1829}, {at: 6.866667, value: 2.2933}, {at: 6.9, value: 2.5273}, {at: 7.3, value: 2.5273}]}
        rotate={[{at: 0, value: 0}, {at: 5.5, value: 0}, {at: 5.516667, value: 3.5518}, {at: 5.533333, value: 10.77}, {at: 5.55, value: 20.47}, {at: 5.566667, value: 31.62}, {at: 5.6, value: 55.16}, {at: 5.616667, value: 66.37}, {at: 5.633333, value: 76.72}, {at: 5.65, value: 85.96}, {at: 5.666667, value: 93.99}, {at: 5.683333, value: 100.79}, {at: 5.7, value: 106.38}, {at: 5.716667, value: 110.87}, {at: 5.733333, value: 114.36}, {at: 5.75, value: 117}, {at: 5.766667, value: 118.93}, {at: 5.783333, value: 120.3}, {at: 5.8, value: 121.23}, {at: 5.816667, value: 121.86}, {at: 5.833333, value: 122.29}, {at: 5.883333, value: 123.19}, {at: 5.916667, value: 124.01}, {at: 5.933333, value: 124.58}, {at: 5.95, value: 125.26}, {at: 5.966667, value: 126.06}, {at: 5.983333, value: 126.97}, {at: 6, value: 127.98}, {at: 6.033333, value: 130.26}, {at: 6.083333, value: 134.12}, {at: 6.15, value: 139.59}, {at: 6.166667, value: 143.23}, {at: 6.183333, value: 150.53}, {at: 6.2, value: 160.3}, {at: 6.216667, value: 171.53}, {at: 6.25, value: 195.15}, {at: 6.266667, value: 206.4}, {at: 6.283333, value: 216.77}, {at: 6.3, value: 226.03}, {at: 6.316667, value: 234.07}, {at: 6.333333, value: 240.86}, {at: 6.35, value: 246.46}, {at: 6.366667, value: 250.94}, {at: 6.383333, value: 254.42}, {at: 6.4, value: 257.06}, {at: 6.416667, value: 258.98}, {at: 6.433333, value: 260.33}, {at: 6.45, value: 261.26}, {at: 6.466667, value: 261.88}, {at: 6.483333, value: 262.3}, {at: 6.533333, value: 263.19}, {at: 6.566667, value: 264.01}, {at: 6.583333, value: 264.57}, {at: 6.6, value: 265.25}, {at: 6.616667, value: 266.05}, {at: 6.633333, value: 266.96}, {at: 6.65, value: 267.98}, {at: 6.683333, value: 270.26}, {at: 6.733333, value: 274.11}, {at: 6.8, value: 279.59}, {at: 6.816667, value: 283.23}, {at: 6.833333, value: 290.53}, {at: 6.85, value: 300.3}, {at: 6.866667, value: 311.53}, {at: 6.9, value: 335.15}, {at: 7.3, value: 335.15}]}
        scale={0.2844}
        x={140}
        y={700}
      >
        <SoftBurst id="s0" />
        <Cookie9 id="s1" />
        <Pentagon id="s2" />
        <Pill id="s3" />
      </Morph>
    </Group>
    <Text
      id="ai-w"
      align="left"
      color="{md.sys.color.on-surface-variant}"
      font="flex"
      opacity={[{at: 5.5, value: 0}, {at: 6, value: 1, ease: "out(2)"}]}
      size={26}
      text="Thinking"
      w={300}
      weight={500}
      x={330}
      y={700}
    />
    <Rect
      id="stage"
      fill="{md.sys.color.surface-container-high}"
      h={480}
      opacity={[{at: 0.2, value: 0}, {at: 0.433, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
      radius={32}
      scale={[{at: 0.2, value: 0.85}, {at: 0.637, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      w={860}
      x={1440}
      y={330}
    />
    <Rect
      id="frame"
      fill="{md.sys.color.surface-container-lowest}"
      h={420}
      opacity={[{at: 0.3, value: 0}, {at: 0.533, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
      radius={20}
      scale={[{at: 0.3, value: 0.85}, {at: 0.737, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      w={800}
      x={1440}
      y={330}
    />
    <Group id="lg@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 0.01}, {at: 1.216667, value: 0.01}, {at: 1.233333, value: 100000}, {at: 7.3, value: 100000}]}
        off={true}
        w={[{at: 0, value: 0.01}, {at: 1.216667, value: 0.01}, {at: 1.233333, value: 100000}, {at: 7.3, value: 100000}]}
        x={[{at: 0, value: -99999}, {at: 1.216667, value: -99999}, {at: 1.233333, value: 0}, {at: 7.3, value: 0}]}
        y={[{at: 0, value: -99999}, {at: 1.216667, value: -99999}, {at: 1.233333, value: 0}, {at: 7.3, value: 0}]}
      />
      <Rect
        id="lg"
        fill="{md.sys.color.primary-container}"
        h={150}
        matte={ref("box")}
        opacity={[{at: 0.45, value: 0}, {at: 0.683, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
        radius={38}
        scale={[{at: 0.45, value: 0.85}, {at: 0.887, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
        w={150}
        x={1220}
        y={[{at: 3.9, value: 350}, {at: 4.337, value: 240, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      />
    </Group>
    <Group id="lg-m">
      <Morph
        id="shape"
        fill="#2b3b66"
        opacity={[{at: 1.3, value: 0}, {at: 1.8, value: 1, ease: "out(2)"}]}
        rotate={-60}
        scale={[{at: 1.3, value: 0.588}, {at: 1.9, value: 0.98, ease: 'outBack(1.4)'}]}
        x={1220}
        y={[{at: 0, value: 350}, {at: 2.15, value: 350}, {at: 2.166667, value: 345.79}, {at: 2.183333, value: 335.88}, {at: 2.2, value: 323.38}, {at: 2.216667, value: 310.37}, {at: 2.233333, value: 298.12}, {at: 2.25, value: 287.32}, {at: 2.266667, value: 278.25}, {at: 2.283333, value: 270.97}, {at: 2.3, value: 265.33}, {at: 2.316667, value: 261.14}, {at: 2.333333, value: 258.14}, {at: 2.35, value: 256.11}, {at: 2.366667, value: 254.81}, {at: 2.383333, value: 254.05}, {at: 2.4, value: 253.67}, {at: 2.416667, value: 253.56}, {at: 2.45, value: 253.75}, {at: 2.533333, value: 254.63}, {at: 2.566667, value: 254.83}, {at: 2.616667, value: 254.98}, {at: 3.483333, value: 255}, {at: 3.5, value: 255}, {at: 3.7, value: 255}, {at: 3.9, value: 255}, {at: 3.916667, value: 254.34}, {at: 3.933333, value: 252.77}, {at: 3.966667, value: 248.74}, {at: 3.983333, value: 246.81}, {at: 4, value: 245.1}, {at: 4.016667, value: 243.67}, {at: 4.033333, value: 242.52}, {at: 4.05, value: 241.63}, {at: 4.066667, value: 240.97}, {at: 4.083333, value: 240.5}, {at: 4.1, value: 240.17}, {at: 4.116667, value: 239.97}, {at: 4.133333, value: 239.85}, {at: 4.166667, value: 239.77}, {at: 4.366667, value: 240}, {at: 5.233333, value: 240}, {at: 5.266667, value: 240}, {at: 5.366667, value: 240}, {at: 7.3, value: 240}]}
      >
        <Circle id="from" />
        <SoftBurst id="to" />
      </Morph>
    </Group>
    <Text
      id="st-t"
      align="left"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 0.55, value: 0}, {at: 1.05, value: 1, ease: "out(2)"}]}
      size={56}
      text="Your taste"
      w={380}
      weight={700}
      x={1520}
      y={320}
    />
    <Text
      id="st-s"
      align="left"
      color="{md.sys.color.on-surface-variant}"
      font="flex"
      opacity={[{at: 0.65, value: 0}, {at: 1.15, value: 1, ease: "out(2)"}]}
      size={32}
      text="AI remembers"
      w={380}
      weight={500}
      x={1520}
      y={386}
    />
    <Rect
      id="tl"
      fill="{md.sys.color.surface-container-low}"
      h={100}
      opacity={[{at: 0.3, value: 0}, {at: 0.533, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
      radius={24}
      scale={[{at: 0.3, value: 0.85}, {at: 0.737, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      w={860}
      x={1440}
      y={650}
    />
    <Text
      id="tl-n"
      align="left"
      color="{md.sys.color.on-surface-variant}"
      font="flex"
      opacity={[{at: 0.4, value: 0}, {at: 0.9, value: 1, ease: "out(2)"}]}
      size={24}
      text="logo"
      w={120}
      weight={600}
      x={1096}
      y={650}
    />
    <Rect
      id="tl-l"
      fill="{md.sys.color.surface-container-highest}"
      h={44}
      radius={12}
      w={[{at: 0.45, value: 0}, {at: 0.812, value: 640, spring: "{md.sys.motion.spring.expressive.spatial.fast}"}]}
      x={1510}
      y={650}
    />
    <Rect
      id="tl-c"
      fill="{md.sys.color.primary-container}"
      h={30}
      radius={10}
      w={[{at: 0.55, value: 0}, {at: 0.912, value: 560, spring: "{md.sys.motion.spring.expressive.spatial.fast}"}]}
      x={1510}
      y={650}
    />
    <Rect
      id="tl-h"
      fill="{md.sys.color.primary}"
      h={76}
      opacity={[{at: 0.5, value: 0}, {at: 1, value: 1, ease: "out(2)"}]}
      radius={3}
      w={6}
      x={[{at: 0.5, value: 1190}, {at: 6.9, value: 1830}]}
      y={650}
    />
    <Rect
      id="tl-k0"
      fill="{md.sys.color.primary}"
      h={22}
      radius={4}
      rotate={45}
      scale={[{at: 2.15, value: 0}, {at: 2.75, value: 1, ease: "outBack(1.4)"}]}
      w={22}
      x={1355}
      y={650}
    />
    <Rect
      id="tl-k1"
      fill="{md.sys.color.primary}"
      h={22}
      radius={4}
      rotate={45}
      scale={[{at: 3.9, value: 0}, {at: 4.5, value: 1, ease: "outBack(1.4)"}]}
      w={22}
      x={1530}
      y={650}
    />
    <Layer
      id="fl0"
      opacity={[{at: 2.4, value: 0}, {at: 2.48, value: 1}, {at: 3.2, value: 1}, {at: 3.45, value: 0, ease: "outQuad"}]}
      x={1220}
      y={255}
    >
      <Path
        id="path"
        d="M65.0 4 A61.0 61.0 0 1 1 64.99 4 Z"
        stroke="{md.sys.color.error}"
        strokeWidth={6}
        x={-65}
        y={-65}
      />
      <Draw id="fl0-draw" in={[ref("path")]} />
      <Output id="fl0-out" in={ref("fl0-draw")} />
    </Layer>
    <Layer
      id="fl1"
      opacity={[{at: 4.15, value: 0}, {at: 4.23, value: 1}, {at: 4.95, value: 1}, {at: 5.2, value: 0, ease: "outQuad"}]}
      x={1220}
      y={240}
    >
      <Path
        id="path"
        d="M105.0 4 A101.0 101.0 0 1 1 104.99 4 Z"
        stroke="{md.sys.color.error}"
        strokeWidth={6}
        x={-105}
        y={-105}
      />
      <Draw id="fl1-draw" in={[ref("path")]} />
      <Output id="fl1-out" in={ref("fl1-draw")} />
    </Layer>
    <Text
      id="cap"
      align="center"
      color="{md.sys.color.on-surface}"
      font="flex"
      size={44}
      split="chars"
      stagger={0.02}
      text="Saying which one and how much"
      unitBlur={[{at: 5.2, value: 10}, {at: 6.125, value: 0, spring: {stiffness: 100, damping: 1}}]}
      unitOpacity={[{at: 5.2, value: 0}, {at: 6.125, value: 1, spring: {stiffness: 100, damping: 1}}]}
      unitY={[{at: 5.2, value: 14}, {at: 6.125, value: 0, spring: {stiffness: 100, damping: 1}}]}
      w={860}
      weight={700}
      x={1440}
      y={770}
    />
    <Text
      id="cap2"
      align="center"
      color="{md.sys.color.primary}"
      font="flex"
      size={44}
      split="chars"
      stagger={0.023}
      text="is harder than the change."
      unitBlur={[{at: 5.55, value: 10}, {at: 6.475, value: 0, spring: {stiffness: 100, damping: 1}}]}
      unitOpacity={[{at: 5.55, value: 0}, {at: 6.475, value: 1, spring: {stiffness: 100, damping: 1}}]}
      unitY={[{at: 5.55, value: 14}, {at: 6.475, value: 0, spring: {stiffness: 100, damping: 1}}]}
      w={860}
      weight={800}
      x={1440}
      y={840}
    />
  </Composition>
);
