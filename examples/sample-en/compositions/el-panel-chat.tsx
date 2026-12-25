import SoftBurst from "@moga/m3e/soft-burst.tsx";
import Cookie9 from "@moga/m3e/cookie-9.tsx";
import Pentagon from "@moga/m3e/pentagon.tsx";
import Circle from "@moga/m3e/circle.tsx";

export const meta = {"title":"Panel: say it once"};

export default (
  <Composition
    id="el-panel-chat"
    background="transparent"
    duration={8}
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
      id="eng"
      fill="{md.sys.color.secondary-container}"
      h={52}
      radius={9999}
      scale={[{at: 0.3, value: 0}, {at: 0.9, value: 1, ease: "outBack(1.4)"}]}
      w={200}
      x={790}
      y={140}
    />
    <Text
      id="eng-t"
      align="center"
      color="{md.sys.color.on-secondary-container}"
      font="flex"
      opacity={[{at: 0.35, value: 0}, {at: 0.85, value: 1, ease: "out(2)"}]}
      size={24}
      text="DeepSeek"
      weight={600}
      x={790}
      y={140}
    />
    <Rect
      id="in"
      fill="{md.sys.color.surface-container-high}"
      h={88}
      radius={9999}
      scale={[{at: 0.4, value: 0}, {at: 1, value: 1, ease: "outBack(1.4)"}]}
      w={700}
      x={470}
      y={930}
    />
    <Text
      id="in-ph"
      align="left"
      color="{md.sys.color.on-surface-variant}"
      font="flex"
      opacity={[{at: 0, value: 0}, {at: 0.45, value: 0}, {at: 0.466667, value: 0.0971}, {at: 0.5, value: 0.2682}, {at: 0.533333, value: 0.4121}, {at: 0.566667, value: 0.5324}, {at: 0.583333, value: 0.5848}, {at: 0.616667, value: 0.6761}, {at: 0.633333, value: 0.5363}, {at: 0.65, value: 0.3867}, {at: 0.666667, value: 0.2414}, {at: 0.683333, value: 0.1171}, {at: 0.7, value: 0.0313}, {at: 0.716667, value: 0}, {at: 2.3, value: 0}, {at: 2.316667, value: 0.2073}, {at: 2.333333, value: 0.5027}, {at: 2.35, value: 0.7111}, {at: 2.366667, value: 0.8357}, {at: 2.383333, value: 0.9069}, {at: 2.4, value: 0.9472}, {at: 2.416667, value: 0.9701}, {at: 2.433333, value: 0.9831}, {at: 2.45, value: 0.9905}, {at: 2.466667, value: 0.9947}, {at: 2.5, value: 0.9984}, {at: 2.566667, value: 0.9998}, {at: 2.883333, value: 1}, {at: 7.983333, value: 1}]}
      size={28}
      text="Say what to change"
      w={540}
      weight={400}
      x={420}
      y={930}
    />
    <Text
      id="in-t"
      align="left"
      caret={[{at: 0, value: 1}, {at: 0.483333, value: 1}, {at: 0.5, value: 0}, {at: 0.65, value: 0}, {at: 0.666667, value: 1}, {at: 1.916667, value: 1}, {at: 1.933333, value: 0}, {at: 1.983333, value: 0}, {at: 2, value: 1}, {at: 2.483333, value: 1}, {at: 2.5, value: 0}, {at: 2.983333, value: 0}, {at: 3, value: 1}, {at: 3.483333, value: 1}, {at: 3.5, value: 0}, {at: 3.983333, value: 0}, {at: 4, value: 1}, {at: 4.483333, value: 1}, {at: 4.5, value: 0}, {at: 4.983333, value: 0}, {at: 5, value: 1}, {at: 5.483333, value: 1}, {at: 5.5, value: 0}, {at: 5.983333, value: 0}, {at: 6, value: 1}, {at: 6.483333, value: 1}, {at: 6.5, value: 0}, {at: 6.983333, value: 0}, {at: 7, value: 1}, {at: 7.483333, value: 1}, {at: 7.5, value: 0}, {at: 7.983333, value: 0}]}
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 0.6, value: 0}, {at: 0.63, value: 1}, {at: 2.15, value: 1}, {at: 2.27, value: 0, ease: "outQuad"}]}
      size={28}
      text="Add a logo, pop the title in"
      typed={[{at: 0, value: 0}, {at: 0.65, value: 0}, {at: 0.7, value: 1}, {at: 0.716667, value: 1.0698}, {at: 0.733333, value: 1.4031}, {at: 0.75, value: 2.1395}, {at: 0.766667, value: 2.4729}, {at: 0.783333, value: 3.2093}, {at: 0.816667, value: 3.876}, {at: 0.833333, value: 4}, {at: 0.85, value: 4}, {at: 0.866667, value: 4.2791}, {at: 0.883333, value: 5.0155}, {at: 0.9, value: 5.3488}, {at: 0.916667, value: 6.0853}, {at: 0.95, value: 6.7519}, {at: 0.966667, value: 7}, {at: 0.983333, value: 7}, {at: 1, value: 7.155}, {at: 1.016667, value: 7.4884}, {at: 1.033333, value: 8.2248}, {at: 1.05, value: 8.5581}, {at: 1.066667, value: 9.2946}, {at: 1.1, value: 9.9612}, {at: 1.133333, value: 10.03}, {at: 1.15, value: 10.36}, {at: 1.166667, value: 11.1}, {at: 1.183333, value: 11.43}, {at: 1.2, value: 12.17}, {at: 1.233333, value: 12.84}, {at: 1.25, value: 13}, {at: 1.266667, value: 13}, {at: 1.283333, value: 13.24}, {at: 1.3, value: 13.57}, {at: 1.333333, value: 15.05}, {at: 1.366667, value: 15.71}, {at: 1.383333, value: 16}, {at: 1.4, value: 16}, {at: 1.416667, value: 16.12}, {at: 1.433333, value: 16.45}, {at: 1.45, value: 17.19}, {at: 1.466667, value: 17.52}, {at: 1.483333, value: 18.26}, {at: 1.516667, value: 18.92}, {at: 1.533333, value: 19}, {at: 1.55, value: 19}, {at: 1.566667, value: 19.33}, {at: 1.583333, value: 20.06}, {at: 1.6, value: 20.4}, {at: 1.616667, value: 21.13}, {at: 1.65, value: 21.8}, {at: 1.666667, value: 22}, {at: 1.683333, value: 22}, {at: 1.7, value: 22.2}, {at: 1.716667, value: 22.53}, {at: 1.75, value: 24.01}, {at: 1.783333, value: 24.67}, {at: 1.8, value: 25}, {at: 1.816667, value: 25}, {at: 1.833333, value: 25.08}, {at: 1.85, value: 25.41}, {at: 1.866667, value: 26.15}, {at: 1.883333, value: 26.48}, {at: 1.9, value: 27.22}, {at: 1.933333, value: 27.88}, {at: 1.95, value: 28}, {at: 7.983333, value: 28}]}
      w={560}
      weight={500}
      x={430}
      y={930}
    />
    <Group id="send@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 0.01}, {at: 1.2, value: 0.01}, {at: 1.216667, value: 0}, {at: 1.233333, value: 100000}, {at: 7.983333, value: 100000}]}
        off={true}
        w={[{at: 0, value: 0.01}, {at: 1.2, value: 0.01}, {at: 1.216667, value: 0}, {at: 1.233333, value: 100000}, {at: 7.983333, value: 100000}]}
        x={[{at: 0, value: -99999}, {at: 1.216667, value: -99999}, {at: 1.233333, value: 0}, {at: 7.983333, value: 0}]}
        y={[{at: 0, value: -99999}, {at: 1.216667, value: -99999}, {at: 1.233333, value: 0}, {at: 7.983333, value: 0}]}
      />
      <Rect
        id="send"
        fill="{md.sys.color.primary}"
        h={72}
        matte={ref("box")}
        radius={9999}
        scale={[{at: 0, value: 0}, {at: 0.5, value: 0}, {at: 0.516667, value: 0.1178}, {at: 0.533333, value: 0.227}, {at: 0.55, value: 0.3278}, {at: 0.566667, value: 0.4206}, {at: 0.583333, value: 0.5057}, {at: 0.6, value: 0.5833}, {at: 0.616667, value: 0.6539}, {at: 0.633333, value: 0.7177}, {at: 0.65, value: 0.775}, {at: 0.666667, value: 0.8261}, {at: 0.683333, value: 0.8714}, {at: 0.7, value: 0.9111}, {at: 0.716667, value: 0.9456}, {at: 0.733333, value: 0.9751}, {at: 0.75, value: 1}, {at: 0.766667, value: 1.0206}, {at: 0.783333, value: 1.0371}, {at: 0.8, value: 1.05}, {at: 0.816667, value: 1.0595}, {at: 0.833333, value: 1.0658}, {at: 0.85, value: 1.0694}, {at: 0.866667, value: 1.0706}, {at: 0.883333, value: 1.0695}, {at: 0.9, value: 1.0667}, {at: 0.916667, value: 1.0622}, {at: 0.95, value: 1.05}, {at: 1, value: 1.0278}, {at: 1.033333, value: 1.014}, {at: 1.05, value: 1.0083}, {at: 1.066667, value: 1.0039}, {at: 1.083333, value: 1.001}, {at: 1.1, value: 1}, {at: 2.1, value: 1}, {at: 2.116667, value: 0.9933}, {at: 2.15, value: 0.9703}, {at: 2.166667, value: 0.9621}, {at: 2.183333, value: 0.9567}, {at: 2.2, value: 0.9597}, {at: 2.233333, value: 0.9799}, {at: 2.25, value: 0.9879}, {at: 2.266667, value: 0.9933}, {at: 2.283333, value: 0.9965}, {at: 2.3, value: 0.9984}, {at: 2.35, value: 1}, {at: 2.716667, value: 1}, {at: 7.983333, value: 1}]}
        w={72}
        x={868}
        y={930}
      />
    </Group>
    <Group id="send-r@clip">
      <Rect id="box" fill="#fff" h={72} off={true} radius={36} w={72} x={868} y={930} />
      <Rect
        id="send-r"
        fill="{md.sys.color.on-primary}"
        h={172.8}
        matte={ref("box")}
        opacity={[{at: 2.1, value: 0}, {at: 2.25, value: 0.24, spring: "{md.sys.motion.spring.standard.effects.fast}"}, {at: 2.3, value: 0.24}, {at: 2.629, value: 0, spring: "{md.sys.motion.spring.standard.effects.slow}"}]}
        radius={86.4}
        scale={[{at: 2.1, value: 0.08}, {at: 2.587, value: 1, spring: "{md.sys.motion.spring.standard.spatial.slow}"}]}
        w={172.8}
        x={862}
        y={936}
      />
    </Group>
    <Layer id="send-i" opacity={[{at: 1.3, value: 0}, {at: 1.8, value: 1, ease: "out(2)"}]} x={868} y={930}>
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
    <Rect
      id="hb"
      fill="{md.sys.color.primary-container}"
      h={80}
      opacity={[{at: 2.2, value: 0}, {at: 2.7, value: 1, ease: "out(2)"}]}
      radius={28}
      w={408}
      x={676}
      y={[{at: 2.2, value: 290}, {at: 2.9, value: 230, ease: "out(3)"}]}
    />
    <Text
      id="hb-t"
      align="left"
      color="{md.sys.color.on-primary-container}"
      font="flex"
      opacity={[{at: 2.2, value: 0}, {at: 2.7, value: 1, ease: "out(2)"}]}
      size={30}
      text="Add a logo, pop the title in"
      w={356}
      weight={500}
      x={676}
      y={[{at: 2.2, value: 290}, {at: 2.9, value: 230, ease: "out(3)"}]}
    />
    <Group id="th-l">
      <Morph
        id="shape"
        fill="#4e5e8c"
        opacity={[{at: 2.55, value: 0}, {at: 3.05, value: 1, ease: "out(2)"}, {at: 3.15, value: 1}, {at: 3.55, value: 0, ease: "inOutSine"}]}
        progress={[{at: 0, value: 0}, {at: 2.55, value: 0}, {at: 2.566667, value: 0.0252}, {at: 2.583333, value: 0.0912}, {at: 2.6, value: 0.1847}, {at: 2.616667, value: 0.2944}, {at: 2.65, value: 0.5274}, {at: 2.666667, value: 0.6378}, {at: 2.683333, value: 0.7384}, {at: 2.7, value: 0.8269}, {at: 2.716667, value: 0.9019}, {at: 2.733333, value: 0.9632}, {at: 2.75, value: 1.0111}, {at: 2.766667, value: 1.0467}, {at: 2.783333, value: 1.0713}, {at: 2.8, value: 1.0863}, {at: 2.816667, value: 1.0936}, {at: 2.833333, value: 1.0945}, {at: 2.866667, value: 1.0834}, {at: 2.95, value: 1.031}, {at: 3, value: 1.0072}, {at: 3.033333, value: 0.9977}, {at: 3.066667, value: 0.9927}, {at: 3.15, value: 0.9924}, {at: 7.983333, value: 0.9924}]}
        rotate={[{at: 0, value: 0}, {at: 2.55, value: 0}, {at: 2.566667, value: 3.5518}, {at: 2.583333, value: 10.77}, {at: 2.6, value: 20.47}, {at: 2.616667, value: 31.62}, {at: 2.65, value: 55.16}, {at: 2.666667, value: 66.37}, {at: 2.683333, value: 76.72}, {at: 2.7, value: 85.96}, {at: 2.716667, value: 93.99}, {at: 2.733333, value: 100.79}, {at: 2.75, value: 106.38}, {at: 2.766667, value: 110.87}, {at: 2.783333, value: 114.36}, {at: 2.8, value: 117}, {at: 2.816667, value: 118.93}, {at: 2.833333, value: 120.3}, {at: 2.85, value: 121.23}, {at: 2.866667, value: 121.86}, {at: 2.883333, value: 122.29}, {at: 2.95, value: 123.56}, {at: 2.966667, value: 124.01}, {at: 2.983333, value: 124.58}, {at: 3, value: 125.26}, {at: 3.016667, value: 126.06}, {at: 3.033333, value: 126.97}, {at: 3.066667, value: 129.08}, {at: 3.1, value: 131.5}, {at: 3.15, value: 135.47}, {at: 7.983333, value: 135.47}]}
        scale={0.316}
        x={140}
        y={320}
      >
        <SoftBurst id="s0" />
        <Cookie9 id="s1" />
        <Pentagon id="s2" />
      </Morph>
    </Group>
    <Layer id="th-c" opacity={[{at: 3.2, value: 0}, {at: 3.7, value: 1, ease: "out(2)"}]} x={140} y={320}>
      <Path
        id="path"
        d="M5 10 L14 19 L23 10"
        stroke="{md.sys.color.on-surface-variant}"
        strokeWidth={4}
        x={-14}
        y={-14}
      />
      <Draw id="th-c-draw" in={[ref("path")]} />
      <Output id="th-c-out" in={ref("th-c-draw")} />
    </Layer>
    <Text
      id="th-t"
      align="left"
      color="{md.sys.color.on-surface-variant}"
      font="flex"
      opacity={[{at: 2.55, value: 0}, {at: 3.05, value: 1, ease: "out(2)"}, {at: 3.15, value: 1}, {at: 3.55, value: 0, ease: "inOutSine"}]}
      size={26}
      text="Thinking"
      w={300}
      weight={500}
      x={330}
      y={320}
    />
    <Text
      id="th-d"
      align="left"
      color="{md.sys.color.on-surface-variant}"
      font="flex"
      opacity={[{at: 3.2, value: 0}, {at: 3.7, value: 1, ease: "out(2)"}]}
      size={26}
      text="Thought for 1 s"
      w={300}
      weight={500}
      x={330}
      y={320}
    />
    <Rect
      id="tr0"
      fill="{md.sys.color.surface-container}"
      h={54}
      opacity={[{at: 3.25, value: 0}, {at: 3.75, value: 1, ease: "out(2)"}]}
      radius={16}
      w={760}
      x={500}
      y={[{at: 3.25, value: 452}, {at: 3.95, value: 392, ease: "out(3)"}]}
    />
    <Group id="tl0">
      <Morph
        id="shape"
        fill="#4e5e8c"
        opacity={[{at: 3.3, value: 0}, {at: 3.8, value: 1, ease: "out(2)"}, {at: 4.2, value: 0, ease: "inOutSine"}]}
        progress={[{at: 0, value: 0}, {at: 3.3, value: 0}, {at: 3.316667, value: 0.0252}, {at: 3.333333, value: 0.0912}, {at: 3.35, value: 0.1847}, {at: 3.366667, value: 0.2944}, {at: 3.4, value: 0.5274}, {at: 3.416667, value: 0.6378}, {at: 3.433333, value: 0.7384}, {at: 3.45, value: 0.8269}, {at: 3.466667, value: 0.9019}, {at: 3.483333, value: 0.9632}, {at: 3.5, value: 1.0111}, {at: 3.516667, value: 1.0467}, {at: 3.533333, value: 1.0713}, {at: 3.55, value: 1.0863}, {at: 3.566667, value: 1.0936}, {at: 3.583333, value: 1.0945}, {at: 3.616667, value: 1.0834}, {at: 3.7, value: 1.031}, {at: 3.733333, value: 1.0138}, {at: 3.766667, value: 1.0018}, {at: 3.8, value: 0.9947}, {at: 7.983333, value: 0.9947}]}
        rotate={[{at: 0, value: 0}, {at: 3.3, value: 0}, {at: 3.316667, value: 3.5518}, {at: 3.333333, value: 10.77}, {at: 3.35, value: 20.47}, {at: 3.366667, value: 31.62}, {at: 3.4, value: 55.16}, {at: 3.416667, value: 66.37}, {at: 3.433333, value: 76.72}, {at: 3.45, value: 85.96}, {at: 3.466667, value: 93.99}, {at: 3.483333, value: 100.79}, {at: 3.5, value: 106.38}, {at: 3.516667, value: 110.87}, {at: 3.533333, value: 114.36}, {at: 3.55, value: 117}, {at: 3.566667, value: 118.93}, {at: 3.583333, value: 120.3}, {at: 3.6, value: 121.23}, {at: 3.616667, value: 121.86}, {at: 3.633333, value: 122.29}, {at: 3.7, value: 123.56}, {at: 3.716667, value: 124.01}, {at: 3.733333, value: 124.58}, {at: 3.75, value: 125.26}, {at: 3.766667, value: 126.06}, {at: 3.783333, value: 126.97}, {at: 3.8, value: 127.98}, {at: 7.983333, value: 127.98}]}
        scale={0.2528}
        x={150}
        y={392}
      >
        <SoftBurst id="s0" />
        <Cookie9 id="s1" />
        <Pentagon id="s2" />
      </Morph>
    </Group>
    <Rect
      id="tc0"
      fill="{md.sys.color.primary}"
      h={34}
      radius={9999}
      scale={[{at: 3.8, value: 0}, {at: 4.4, value: 1, ease: "outBack(1.4)"}]}
      w={34}
      x={150}
      y={392}
    />
    <Layer id="tk0" x={150} y={392}>
      <Path
        id="path"
        d="M8 18 L15 24 L27 11"
        stroke="{md.sys.color.on-primary}"
        strokeWidth={3}
        trimEnd={[{at: 3.883333, value: 0}, {at: 4.133333, value: 1, ease: "outQuad"}]}
        x={-17}
        y={-17}
      />
      <Draw id="tk0-draw" in={[ref("path")]} />
      <Output id="tk0-out" in={ref("tk0-draw")} />
    </Layer>
    <Text
      id="tv0"
      align="left"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 3.25, value: 0}, {at: 3.75, value: 1, ease: "out(2)"}]}
      size={26}
      text="Add layer"
      w={126}
      weight={600}
      x={249}
      y={[{at: 3.25, value: 452}, {at: 3.95, value: 392, ease: "out(3)"}]}
    />
    <Text
      id="to0"
      align="left"
      color="{md.sys.color.on-surface-variant}"
      font="mono"
      opacity={[{at: 3.25, value: 0}, {at: 3.75, value: 1, ease: "out(2)"}]}
      size={26}
      text="logo"
      w={240}
      weight={400}
      x={446}
      y={[{at: 3.25, value: 452}, {at: 3.95, value: 392, ease: "out(3)"}]}
    />
    <Rect
      id="tr1"
      fill="{md.sys.color.surface-container}"
      h={54}
      opacity={[{at: 3.85, value: 0}, {at: 4.35, value: 1, ease: "out(2)"}]}
      radius={16}
      w={760}
      x={500}
      y={[{at: 3.85, value: 518}, {at: 4.55, value: 458, ease: "out(3)"}]}
    />
    <Group id="tl1">
      <Morph
        id="shape"
        fill="#4e5e8c"
        opacity={[{at: 3.9, value: 0}, {at: 4.4, value: 1, ease: "out(2)"}, {at: 4.8, value: 0, ease: "inOutSine"}]}
        progress={[{at: 0, value: 0}, {at: 3.9, value: 0}, {at: 3.916667, value: 0.0252}, {at: 3.933333, value: 0.0912}, {at: 3.95, value: 0.1847}, {at: 3.966667, value: 0.2944}, {at: 4, value: 0.5274}, {at: 4.016667, value: 0.6378}, {at: 4.033333, value: 0.7384}, {at: 4.05, value: 0.8269}, {at: 4.066667, value: 0.9019}, {at: 4.083333, value: 0.9632}, {at: 4.1, value: 1.0111}, {at: 4.116667, value: 1.0467}, {at: 4.133333, value: 1.0713}, {at: 4.15, value: 1.0863}, {at: 4.166667, value: 1.0936}, {at: 4.183333, value: 1.0945}, {at: 4.216667, value: 1.0834}, {at: 4.3, value: 1.031}, {at: 4.333333, value: 1.0138}, {at: 4.366667, value: 1.0018}, {at: 4.4, value: 0.9947}, {at: 7.983333, value: 0.9947}]}
        rotate={[{at: 0, value: 0}, {at: 3.9, value: 0}, {at: 3.916667, value: 3.5518}, {at: 3.933333, value: 10.77}, {at: 3.95, value: 20.47}, {at: 3.966667, value: 31.62}, {at: 4, value: 55.16}, {at: 4.016667, value: 66.37}, {at: 4.033333, value: 76.72}, {at: 4.05, value: 85.96}, {at: 4.066667, value: 93.99}, {at: 4.083333, value: 100.79}, {at: 4.1, value: 106.38}, {at: 4.116667, value: 110.87}, {at: 4.133333, value: 114.36}, {at: 4.15, value: 117}, {at: 4.166667, value: 118.93}, {at: 4.183333, value: 120.3}, {at: 4.2, value: 121.23}, {at: 4.216667, value: 121.86}, {at: 4.233333, value: 122.29}, {at: 4.3, value: 123.56}, {at: 4.316667, value: 124.01}, {at: 4.333333, value: 124.58}, {at: 4.35, value: 125.26}, {at: 4.366667, value: 126.06}, {at: 4.383333, value: 126.97}, {at: 4.4, value: 127.98}, {at: 7.983333, value: 127.98}]}
        scale={0.2528}
        x={150}
        y={458}
      >
        <SoftBurst id="s0" />
        <Cookie9 id="s1" />
        <Pentagon id="s2" />
      </Morph>
    </Group>
    <Rect
      id="tc1"
      fill="{md.sys.color.primary}"
      h={34}
      radius={9999}
      scale={[{at: 4.4, value: 0}, {at: 5, value: 1, ease: "outBack(1.4)"}]}
      w={34}
      x={150}
      y={458}
    />
    <Layer id="tk1" x={150} y={458}>
      <Path
        id="path"
        d="M8 18 L15 24 L27 11"
        stroke="{md.sys.color.on-primary}"
        strokeWidth={3}
        trimEnd={[{at: 4.483333, value: 0}, {at: 4.733333, value: 1, ease: "outQuad"}]}
        x={-17}
        y={-17}
      />
      <Draw id="tk1-draw" in={[ref("path")]} />
      <Output id="tk1-out" in={ref("tk1-draw")} />
    </Layer>
    <Text
      id="tv1"
      align="left"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 3.85, value: 0}, {at: 4.35, value: 1, ease: "out(2)"}]}
      size={26}
      text="Add text"
      w={112}
      weight={600}
      x={242}
      y={[{at: 3.85, value: 518}, {at: 4.55, value: 458, ease: "out(3)"}]}
    />
    <Text
      id="to1"
      align="left"
      color="{md.sys.color.on-surface-variant}"
      font="mono"
      opacity={[{at: 3.85, value: 0}, {at: 4.35, value: 1, ease: "out(2)"}]}
      size={26}
      text="title"
      w={240}
      weight={400}
      x={432}
      y={[{at: 3.85, value: 518}, {at: 4.55, value: 458, ease: "out(3)"}]}
    />
    <Rect
      id="tr2"
      fill="{md.sys.color.surface-container}"
      h={54}
      opacity={[{at: 4.45, value: 0}, {at: 4.95, value: 1, ease: "out(2)"}]}
      radius={16}
      w={760}
      x={500}
      y={[{at: 4.45, value: 584}, {at: 5.15, value: 524, ease: "out(3)"}]}
    />
    <Group id="tl2">
      <Morph
        id="shape"
        fill="#4e5e8c"
        opacity={[{at: 4.5, value: 0}, {at: 5, value: 1, ease: "out(2)"}, {at: 5.4, value: 0, ease: "inOutSine"}]}
        progress={[{at: 0, value: 0}, {at: 4.5, value: 0}, {at: 4.516667, value: 0.0252}, {at: 4.533333, value: 0.0912}, {at: 4.55, value: 0.1847}, {at: 4.566667, value: 0.2944}, {at: 4.6, value: 0.5274}, {at: 4.616667, value: 0.6378}, {at: 4.633333, value: 0.7384}, {at: 4.65, value: 0.8269}, {at: 4.666667, value: 0.9019}, {at: 4.683333, value: 0.9632}, {at: 4.7, value: 1.0111}, {at: 4.716667, value: 1.0467}, {at: 4.733333, value: 1.0713}, {at: 4.75, value: 1.0863}, {at: 4.766667, value: 1.0936}, {at: 4.783333, value: 1.0945}, {at: 4.816667, value: 1.0834}, {at: 4.9, value: 1.031}, {at: 4.933333, value: 1.0138}, {at: 4.966667, value: 1.0018}, {at: 5, value: 0.9947}, {at: 7.983333, value: 0.9947}]}
        rotate={[{at: 0, value: 0}, {at: 4.5, value: 0}, {at: 4.516667, value: 3.5518}, {at: 4.533333, value: 10.77}, {at: 4.55, value: 20.47}, {at: 4.566667, value: 31.62}, {at: 4.6, value: 55.16}, {at: 4.616667, value: 66.37}, {at: 4.633333, value: 76.72}, {at: 4.65, value: 85.96}, {at: 4.666667, value: 93.99}, {at: 4.683333, value: 100.79}, {at: 4.7, value: 106.38}, {at: 4.716667, value: 110.87}, {at: 4.733333, value: 114.36}, {at: 4.75, value: 117}, {at: 4.766667, value: 118.93}, {at: 4.783333, value: 120.3}, {at: 4.8, value: 121.23}, {at: 4.816667, value: 121.86}, {at: 4.833333, value: 122.29}, {at: 4.9, value: 123.56}, {at: 4.916667, value: 124.01}, {at: 4.933333, value: 124.58}, {at: 4.95, value: 125.26}, {at: 4.966667, value: 126.06}, {at: 4.983333, value: 126.97}, {at: 5, value: 127.98}, {at: 7.983333, value: 127.98}]}
        scale={0.2528}
        x={150}
        y={524}
      >
        <SoftBurst id="s0" />
        <Cookie9 id="s1" />
        <Pentagon id="s2" />
      </Morph>
    </Group>
    <Rect
      id="tc2"
      fill="{md.sys.color.primary}"
      h={34}
      radius={9999}
      scale={[{at: 5, value: 0}, {at: 5.6, value: 1, ease: "outBack(1.4)"}]}
      w={34}
      x={150}
      y={524}
    />
    <Layer id="tk2" x={150} y={524}>
      <Path
        id="path"
        d="M8 18 L15 24 L27 11"
        stroke="{md.sys.color.on-primary}"
        strokeWidth={3}
        trimEnd={[{at: 5.083333, value: 0}, {at: 5.333333, value: 1, ease: "outQuad"}]}
        x={-17}
        y={-17}
      />
      <Draw id="tk2-draw" in={[ref("path")]} />
      <Output id="tk2-out" in={ref("tk2-draw")} />
    </Layer>
    <Text
      id="tv2"
      align="left"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 4.45, value: 0}, {at: 4.95, value: 1, ease: "out(2)"}]}
      size={26}
      text="Add motion"
      w={148}
      weight={600}
      x={260}
      y={[{at: 4.45, value: 584}, {at: 5.15, value: 524, ease: "out(3)"}]}
    />
    <Text
      id="to2"
      align="left"
      color="{md.sys.color.on-surface-variant}"
      font="mono"
      opacity={[{at: 4.45, value: 0}, {at: 4.95, value: 1, ease: "out(2)"}]}
      size={26}
      text="chars-rise"
      w={240}
      weight={400}
      x={468}
      y={[{at: 4.45, value: 584}, {at: 5.15, value: 524, ease: "out(3)"}]}
    />
    <Text
      id="a0"
      align="left"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 5.25, value: 0}, {at: 5.75, value: 1, ease: "out(2)"}]}
      size={30}
      text="The opening is done. Three changes:"
      w={760}
      weight={700}
      x={500}
      y={620}
    />
    <Rect
      id="ab0"
      fill="{md.sys.color.on-surface-variant}"
      h={10}
      radius={9999}
      scale={[{at: 5.4, value: 0}, {at: 6, value: 1, ease: "outBack(1.4)"}]}
      w={10}
      x={132}
      y={676}
    />
    <Text
      id="a1"
      align="left"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 5.4, value: 0}, {at: 5.9, value: 1, ease: "out(2)"}]}
      size={27}
      text="The logo grows from 85%, lands on soft burst"
      w={720}
      weight={400}
      x={516}
      y={676}
    />
    <Rect
      id="ab1"
      fill="{md.sys.color.on-surface-variant}"
      h={10}
      radius={9999}
      scale={[{at: 5.5, value: 0}, {at: 6.1, value: 1, ease: "outBack(1.4)"}]}
      w={10}
      x={132}
      y={726}
    />
    <Text
      id="a2"
      align="left"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 5.5, value: 0}, {at: 6, value: 1, ease: "out(2)"}]}
      size={27}
      text="The title rises letter by letter, half a beat later"
      w={720}
      weight={400}
      x={516}
      y={726}
    />
    <Rect
      id="ab2"
      fill="{md.sys.color.on-surface-variant}"
      h={10}
      radius={9999}
      scale={[{at: 5.6, value: 0}, {at: 6.2, value: 1, ease: "outBack(1.4)"}]}
      w={10}
      x={132}
      y={776}
    />
    <Text
      id="a3"
      align="left"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 5.6, value: 0}, {at: 6.1, value: 1, ease: "out(2)"}]}
      size={27}
      text="2 new elements in the list, tap one for notes"
      w={720}
      weight={400}
      x={516}
      y={776}
    />
    <Rect
      id="stage"
      fill="{md.sys.color.surface-container-high}"
      h={484}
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
      h={424}
      opacity={[{at: 0.3, value: 0}, {at: 0.533, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
      radius={20}
      scale={[{at: 0.3, value: 0.85}, {at: 0.737, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      w={800}
      x={1440}
      y={330}
    />
    <Rect
      id="lg"
      fill="{md.sys.color.primary-container}"
      h={150}
      opacity={[{at: 3.85, value: 0}, {at: 4.083, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
      radius={38}
      scale={[{at: 3.85, value: 0.85}, {at: 4.287, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      w={150}
      x={1210}
      y={320}
    />
    <Group id="lg-m">
      <Morph
        id="shape"
        fill="#2b3b66"
        opacity={[{at: 3.95, value: 0}, {at: 4.45, value: 1, ease: "out(2)"}]}
        progress={[{at: 0, value: 0}, {at: 4.05, value: 0}, {at: 4.066667, value: 0.0443}, {at: 4.083333, value: 0.1487}, {at: 4.1, value: 0.2802}, {at: 4.116667, value: 0.4171}, {at: 4.133333, value: 0.5461}, {at: 4.15, value: 0.6598}, {at: 4.166667, value: 0.7552}, {at: 4.183333, value: 0.8319}, {at: 4.2, value: 0.8912}, {at: 4.216667, value: 0.9354}, {at: 4.233333, value: 0.9669}, {at: 4.25, value: 0.9883}, {at: 4.266667, value: 1.002}, {at: 4.283333, value: 1.01}, {at: 4.316667, value: 1.0152}, {at: 4.433333, value: 1.0039}, {at: 4.516667, value: 1.0002}, {at: 5.116667, value: 1}, {at: 5.133333, value: 1}, {at: 5.316667, value: 1}, {at: 7.983333, value: 1}]}
        rotate={[{at: 0, value: -60}, {at: 4.05, value: -60}, {at: 4.066667, value: -58.53}, {at: 4.083333, value: -54.83}, {at: 4.1, value: -49.76}, {at: 4.116667, value: -43.99}, {at: 4.133333, value: -38.01}, {at: 4.15, value: -32.16}, {at: 4.166667, value: -26.66}, {at: 4.183333, value: -21.67}, {at: 4.2, value: -17.24}, {at: 4.216667, value: -13.41}, {at: 4.233333, value: -10.17}, {at: 4.25, value: -7.4727}, {at: 4.266667, value: -5.2813}, {at: 4.283333, value: -3.5351}, {at: 4.3, value: -2.1746}, {at: 4.316667, value: -1.1414}, {at: 4.333333, value: -0.3802}, {at: 4.35, value: 0.1594}, {at: 4.366667, value: 0.5221}, {at: 4.383333, value: 0.7468}, {at: 4.416667, value: 0.9087}, {at: 4.45, value: 0.8456}, {at: 4.6, value: 0.164}, {at: 4.716667, value: -0.0009}, {at: 6.15, value: 0}, {at: 7.983333, value: 0}]}
        scale={[{at: 3.95, value: 0.588}, {at: 4.55, value: 0.98, ease: 'outBack(1.4)'}]}
        x={1210}
        y={320}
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
      opacity={[{at: 4.45, value: 0}, {at: 4.95, value: 1, ease: "out(2)"}, {at: 5.566667, value: 1}, {at: 5.646667, value: 0, ease: "outQuad"}]}
      size={56}
      text="Your taste"
      w={420}
      weight={700}
      x={1530}
      y={296}
    />
    <Text
      id="st-t2"
      align="left"
      color="{md.sys.color.on-surface}"
      font="flex"
      size={56}
      split="chars"
      stagger={0.06}
      text="Your taste"
      unitOpacity={[{at: 5.583333, value: 0}, {at: 5.983333, value: 1, ease: "out(3)"}]}
      unitY={[{at: 5.583333, value: 24}, {at: 5.983333, value: 0, ease: "out(3)"}]}
      w={420}
      weight={700}
      x={1530}
      y={296}
    />
    <Text
      id="st-s"
      align="left"
      color="{md.sys.color.on-surface-variant}"
      font="flex"
      opacity={[{at: 4.55, value: 0}, {at: 5.05, value: 1, ease: "out(2)"}, {at: 5.816667, value: 1}, {at: 5.896667, value: 0, ease: "outQuad"}]}
      size={32}
      text="AI remembers"
      w={420}
      weight={500}
      x={1530}
      y={364}
    />
    <Text
      id="st-s2"
      align="left"
      color="{md.sys.color.on-surface-variant}"
      font="flex"
      size={32}
      split="chars"
      stagger={0.04}
      text="AI remembers"
      unitBlur={[{at: 5.833333, value: 10}, {at: 6.758333, value: 0, spring: {stiffness: 100, damping: 1}}]}
      unitOpacity={[{at: 5.833333, value: 0}, {at: 6.758333, value: 1, spring: {stiffness: 100, damping: 1}}]}
      unitY={[{at: 5.833333, value: 14}, {at: 6.758333, value: 0, spring: {stiffness: 100, damping: 1}}]}
      w={420}
      weight={500}
      x={1530}
      y={364}
    />
    <Rect
      id="tln"
      fill="{md.sys.color.surface-container-low}"
      h={360}
      opacity={[{at: 0.35, value: 0}, {at: 0.583, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
      radius={32}
      scale={[{at: 0.35, value: 0.85}, {at: 0.787, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      w={860}
      x={1440}
      y={800}
    />
    <Rect
      id="tab"
      fill="{md.sys.color.secondary-container}"
      h={60}
      radius={9999}
      scale={[{at: 0.5, value: 0}, {at: 1.1, value: 1, ease: "outBack(1.4)"}]}
      w={320}
      x={1190}
      y={676}
    />
    <Layer id="tab-i" opacity={[{at: 0.55, value: 0}, {at: 1.05, value: 1, ease: "out(2)"}]} x={1072} y={676}>
      <Path
        id="path"
        d="M3 10 H25 V25 H3 Z M3 10 L6 3 H25 L22 10"
        stroke="{md.sys.color.on-secondary-container}"
        strokeWidth={3}
        x={-14}
        y={-14}
      />
      <Draw id="tab-i-draw" in={[ref("path")]} />
      <Output id="tab-i-out" in={ref("tab-i-draw")} />
    </Layer>
    <Text
      id="tab-t"
      align="left"
      color="{md.sys.color.on-secondary-container}"
      font="flex"
      opacity={[{at: 0.55, value: 0}, {at: 1.05, value: 1, ease: "out(2)"}]}
      size={26}
      text="Opening"
      w={160}
      weight={600}
      x={1190}
      y={676}
    />
    <Text
      id="el-h"
      align="left"
      color="{md.sys.color.on-surface-variant}"
      font="flex"
      opacity={[{at: 0.6, value: 0}, {at: 1.1, value: 1, ease: "out(2)"}]}
      size={24}
      text="Elements"
      w={200}
      weight={600}
      x={1130}
      y={742}
    />
    <Text
      id="el-0"
      align="center"
      color="{md.sys.color.on-surface-variant}"
      font="flex"
      opacity={[{at: 0.666667, value: 0}, {at: 1.166667, value: 1, ease: "out(2)"}, {at: 3.7, value: 1}, {at: 4.1, value: 0, ease: "inOutSine"}]}
      size={24}
      text="No elements yet"
      weight={500}
      x={1440}
      y={830}
    />
    <Rect
      id="r0h"
      fill="{md.sys.color.secondary-container}"
      h={56}
      opacity={[{at: 3.8, value: 0}, {at: 4.3, value: 1, ease: "out(2)"}, {at: 4.366667, value: 1}, {at: 4.666667, value: 0, ease: "inOutSine"}]}
      radius={16}
      w={800}
      x={1440}
      y={[{at: 3.8, value: 860}, {at: 4.5, value: 800, ease: "out(3)"}]}
    />
    <Layer
      id="r0i"
      opacity={[{at: 3.8, value: 0}, {at: 4.3, value: 1, ease: "out(2)"}]}
      x={1072}
      y={[{at: 3.8, value: 860}, {at: 4.5, value: 800, ease: "out(3)"}]}
    >
      <Path
        id="path"
        d="M8 3 H18 A5 5 0 0 1 23 8 V18 A5 5 0 0 1 18 23 H8 A5 5 0 0 1 3 18 V8 A5 5 0 0 1 8 3 Z"
        stroke="{md.sys.color.on-surface-variant}"
        strokeWidth={3}
        x={-13}
        y={-13}
      />
      <Draw id="r0i-draw" in={[ref("path")]} />
      <Output id="r0i-out" in={ref("r0i-draw")} />
    </Layer>
    <Text
      id="r0t"
      align="left"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 3.8, value: 0}, {at: 4.3, value: 1, ease: "out(2)"}]}
      size={26}
      text="logo"
      w={300}
      weight={600}
      x={1260}
      y={[{at: 3.8, value: 860}, {at: 4.5, value: 800, ease: "out(3)"}]}
    />
    <Rect
      id="r0d0"
      fill="{md.sys.color.primary-container}"
      h={18}
      radius={9999}
      scale={[{at: 3.9, value: 0}, {at: 4.5, value: 1, ease: "outBack(1.4)"}]}
      w={18}
      x={1780}
      y={800}
    />
    <Rect
      id="r0d1"
      fill="{md.sys.color.on-primary-container}"
      h={18}
      radius={9999}
      scale={[{at: 3.95, value: 0}, {at: 4.55, value: 1, ease: "outBack(1.4)"}]}
      w={18}
      x={1808}
      y={800}
    />
    <Rect
      id="r1h"
      fill="{md.sys.color.secondary-container}"
      h={56}
      opacity={[{at: 4.4, value: 0}, {at: 4.9, value: 1, ease: "out(2)"}, {at: 5.5, value: 1}, {at: 5.8, value: 0, ease: "inOutSine"}]}
      radius={16}
      w={800}
      x={1440}
      y={[{at: 4.4, value: 924}, {at: 5.1, value: 864, ease: "out(3)"}]}
    />
    <Layer
      id="r1i"
      opacity={[{at: 4.4, value: 0}, {at: 4.9, value: 1, ease: "out(2)"}]}
      x={1072}
      y={[{at: 4.4, value: 924}, {at: 5.1, value: 864, ease: "out(3)"}]}
    >
      <Path
        id="path"
        d="M4 5 H22 M13 5 V23"
        stroke="{md.sys.color.on-surface-variant}"
        strokeWidth={3}
        x={-13}
        y={-13}
      />
      <Draw id="r1i-draw" in={[ref("path")]} />
      <Output id="r1i-out" in={ref("r1i-draw")} />
    </Layer>
    <Text
      id="r1t"
      align="left"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 4.4, value: 0}, {at: 4.9, value: 1, ease: "out(2)"}]}
      size={26}
      text="title"
      w={300}
      weight={600}
      x={1260}
      y={[{at: 4.4, value: 924}, {at: 5.1, value: 864, ease: "out(3)"}]}
    />
    <Rect
      id="r1d0"
      fill="{md.sys.color.on-surface}"
      h={18}
      radius={9999}
      scale={[{at: 4.5, value: 0}, {at: 5.1, value: 1, ease: "outBack(1.4)"}]}
      w={18}
      x={1808}
      y={864}
    />
    <Rect
      id="pb"
      fill="{md.sys.color.primary-container}"
      h={48}
      radius={9999}
      scale={[{at: 0.666667, value: 0}, {at: 1.266667, value: 1, ease: "outBack(1.4)"}]}
      w={48}
      x={1068}
      y={940}
    />
    <Layer id="pb-i" opacity={[{at: 0.716667, value: 0}, {at: 1.216667, value: 1, ease: "out(2)"}]} x={1070} y={940}>
      <Path id="path" d="M9 5 L22 14 L9 23 Z" fill="{md.sys.color.on-primary-container}" x={-14} y={-14} />
      <Draw id="pb-i-draw" in={[ref("path")]} />
      <Output id="pb-i-out" in={ref("pb-i-draw")} />
    </Layer>
    <Rect
      id="pbar"
      fill="{md.sys.color.surface-container-highest}"
      h={10}
      radius={5}
      w={[{at: 0.7, value: 0}, {at: 1.062, value: 700, spring: "{md.sys.motion.spring.expressive.spatial.fast}"}]}
      x={1470}
      y={940}
    />
    <Group id="ph@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 100000}, {at: 7.066667, value: 100000}, {at: 7.083333, value: 0.01}, {at: 7.983333, value: 0.01}]}
        off={true}
        w={[{at: 0, value: 100000}, {at: 7.066667, value: 100000}, {at: 7.083333, value: 0.01}, {at: 7.983333, value: 0.01}]}
        x={[{at: 0, value: 0}, {at: 7.066667, value: 0}, {at: 7.083333, value: -99999}, {at: 7.983333, value: -99999}]}
        y={[{at: 0, value: 0}, {at: 7.066667, value: 0}, {at: 7.083333, value: -99999}, {at: 7.983333, value: -99999}]}
      />
      <Rect
        id="ph"
        fill="{md.sys.color.primary}"
        h={40}
        matte={ref("box")}
        opacity={[{at: 0.766667, value: 0}, {at: 1.266667, value: 1, ease: "out(2)"}]}
        radius={3}
        w={6}
        x={[{at: 5.2, value: 1120}, {at: 7.8, value: 1820}]}
        y={940}
      />
    </Group>
    <Layer
      id="ptr"
      opacity={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.216667, value: 0.0656}, {at: 0.25, value: 0.19}, {at: 0.283333, value: 0.3056}, {at: 0.316667, value: 0.4122}, {at: 0.35, value: 0.51}, {at: 0.383333, value: 0.5989}, {at: 0.416667, value: 0.6789}, {at: 0.45, value: 0.75}, {at: 0.483333, value: 0.8122}, {at: 0.5, value: 0.84}, {at: 0.533333, value: 0.8889}, {at: 0.566667, value: 0.9289}, {at: 0.6, value: 0.96}, {at: 0.633333, value: 0.9822}, {at: 0.666667, value: 0.9956}, {at: 0.7, value: 1}, {at: 7.983333, value: 1}]}
      scale={[{at: 0, value: 1}, {at: 0.55, value: 1}, {at: 0.566667, value: 0.9758}, {at: 0.583333, value: 0.9327}, {at: 0.6, value: 0.8932}, {at: 0.616667, value: 0.8637}, {at: 0.633333, value: 0.8651}, {at: 0.65, value: 0.8951}, {at: 0.666667, value: 0.9292}, {at: 0.683333, value: 0.9568}, {at: 0.7, value: 0.9758}, {at: 0.716667, value: 0.9876}, {at: 0.733333, value: 0.9942}, {at: 0.75, value: 0.9977}, {at: 0.783333, value: 1}, {at: 1.166667, value: 1}, {at: 2.1, value: 1}, {at: 2.116667, value: 0.9758}, {at: 2.133333, value: 0.9327}, {at: 2.15, value: 0.8932}, {at: 2.166667, value: 0.8637}, {at: 2.183333, value: 0.8651}, {at: 2.2, value: 0.8951}, {at: 2.216667, value: 0.9292}, {at: 2.233333, value: 0.9568}, {at: 2.25, value: 0.9758}, {at: 2.266667, value: 0.9876}, {at: 2.283333, value: 0.9942}, {at: 2.3, value: 0.9977}, {at: 2.333333, value: 1}, {at: 2.716667, value: 1}, {at: 7.983333, value: 1}]}
      x={[{at: 0, value: 786.6}, {at: 0.1, value: 786.6}, {at: 0.116667, value: 786.6}, {at: 0.133333, value: 786.4}, {at: 0.15, value: 785.58}, {at: 0.166667, value: 783.69}, {at: 0.183333, value: 780.3}, {at: 0.2, value: 774.96}, {at: 0.216667, value: 767.22}, {at: 0.233333, value: 756.65}, {at: 0.25, value: 742.79}, {at: 0.266667, value: 725.21}, {at: 0.283333, value: 703.46}, {at: 0.3, value: 677.09}, {at: 0.316667, value: 645.67}, {at: 0.333333, value: 608.99}, {at: 0.35, value: 574.32}, {at: 0.366667, value: 544.98}, {at: 0.383333, value: 520.51}, {at: 0.4, value: 500.48}, {at: 0.416667, value: 484.44}, {at: 0.433333, value: 471.95}, {at: 0.45, value: 462.57}, {at: 0.466667, value: 455.84}, {at: 0.483333, value: 451.33}, {at: 0.5, value: 448.6}, {at: 0.516667, value: 447.19}, {at: 0.533333, value: 446.67}, {at: 0.55, value: 446.6}, {at: 1.6, value: 446.6}, {at: 1.616667, value: 446.6}, {at: 1.633333, value: 446.73}, {at: 1.65, value: 447.37}, {at: 1.666667, value: 448.96}, {at: 1.683333, value: 451.94}, {at: 1.7, value: 456.73}, {at: 1.716667, value: 463.77}, {at: 1.733333, value: 473.49}, {at: 1.75, value: 486.31}, {at: 1.766667, value: 502.68}, {at: 1.783333, value: 523.02}, {at: 1.8, value: 547.77}, {at: 1.816667, value: 577.35}, {at: 1.833333, value: 612.2}, {at: 1.85, value: 652.75}, {at: 1.866667, value: 697.15}, {at: 1.883333, value: 736.51}, {at: 1.9, value: 770.26}, {at: 1.916667, value: 798.83}, {at: 1.933333, value: 822.64}, {at: 1.95, value: 842.14}, {at: 1.966667, value: 857.76}, {at: 1.983333, value: 869.92}, {at: 2, value: 879.06}, {at: 2.016667, value: 885.61}, {at: 2.033333, value: 889.99}, {at: 2.05, value: 892.66}, {at: 2.066667, value: 894.02}, {at: 2.083333, value: 894.53}, {at: 2.1, value: 894.6}, {at: 7.983333, value: 894.6}]}
      y={[{at: 0, value: 1109.5}, {at: 0.1, value: 1109.5}, {at: 0.133333, value: 1109.42}, {at: 0.15, value: 1109.11}, {at: 0.166667, value: 1108.39}, {at: 0.183333, value: 1107.09}, {at: 0.2, value: 1105.05}, {at: 0.216667, value: 1102.09}, {at: 0.233333, value: 1098.05}, {at: 0.25, value: 1092.75}, {at: 0.266667, value: 1086.03}, {at: 0.283333, value: 1077.71}, {at: 0.3, value: 1067.63}, {at: 0.316667, value: 1055.62}, {at: 0.333333, value: 1041.59}, {at: 0.35, value: 1028.34}, {at: 0.366667, value: 1017.12}, {at: 0.383333, value: 1007.76}, {at: 0.4, value: 1000.1}, {at: 0.416667, value: 993.97}, {at: 0.433333, value: 989.19}, {at: 0.45, value: 985.6}, {at: 0.466667, value: 983.03}, {at: 0.483333, value: 981.31}, {at: 0.5, value: 980.26}, {at: 0.516667, value: 979.73}, {at: 0.533333, value: 979.53}, {at: 0.55, value: 979.5}, {at: 1.6, value: 979.5}, {at: 1.65, value: 979.48}, {at: 1.683333, value: 979.38}, {at: 1.716667, value: 979.12}, {at: 1.75, value: 978.61}, {at: 1.783333, value: 977.79}, {at: 1.8, value: 977.24}, {at: 1.816667, value: 976.58}, {at: 1.833333, value: 975.8}, {at: 1.883333, value: 973.03}, {at: 1.9, value: 972.28}, {at: 1.916667, value: 971.64}, {at: 1.95, value: 970.67}, {at: 1.983333, value: 970.05}, {at: 2.016667, value: 969.7}, {at: 2.05, value: 969.54}, {at: 2.1, value: 969.5}, {at: 7.983333, value: 969.5}]}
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
      opacity={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.216667, value: 0.0982}, {at: 0.25, value: 0.2709}, {at: 0.283333, value: 0.4157}, {at: 0.316667, value: 0.5364}, {at: 0.35, value: 0.6367}, {at: 0.383333, value: 0.7194}, {at: 0.416667, value: 0.7872}, {at: 0.45, value: 0.8423}, {at: 0.483333, value: 0.8866}, {at: 0.5, value: 0.9053}, {at: 0.533333, value: 0.9366}, {at: 0.566667, value: 0.9606}, {at: 0.6, value: 0.9784}, {at: 0.633333, value: 0.9905}, {at: 0.666667, value: 0.9977}, {at: 0.7, value: 1}, {at: 7.983333, value: 1}]}
      radius={14}
      w={82}
      x={[{at: 0, value: 853.6}, {at: 0.1, value: 853.6}, {at: 0.116667, value: 853.6}, {at: 0.133333, value: 853.4}, {at: 0.15, value: 852.58}, {at: 0.166667, value: 850.69}, {at: 0.183333, value: 847.3}, {at: 0.2, value: 841.96}, {at: 0.216667, value: 834.22}, {at: 0.233333, value: 823.65}, {at: 0.25, value: 809.79}, {at: 0.266667, value: 792.21}, {at: 0.283333, value: 770.46}, {at: 0.3, value: 744.09}, {at: 0.316667, value: 712.67}, {at: 0.333333, value: 675.99}, {at: 0.35, value: 641.32}, {at: 0.366667, value: 611.98}, {at: 0.383333, value: 587.51}, {at: 0.4, value: 567.48}, {at: 0.416667, value: 551.44}, {at: 0.433333, value: 538.95}, {at: 0.45, value: 529.57}, {at: 0.466667, value: 522.84}, {at: 0.483333, value: 518.33}, {at: 0.5, value: 515.6}, {at: 0.516667, value: 514.19}, {at: 0.533333, value: 513.67}, {at: 0.55, value: 513.6}, {at: 1.6, value: 513.6}, {at: 1.616667, value: 513.6}, {at: 1.633333, value: 513.73}, {at: 1.65, value: 514.37}, {at: 1.666667, value: 515.96}, {at: 1.683333, value: 518.94}, {at: 1.7, value: 523.73}, {at: 1.716667, value: 530.77}, {at: 1.733333, value: 540.49}, {at: 1.75, value: 553.31}, {at: 1.766667, value: 569.68}, {at: 1.783333, value: 590.02}, {at: 1.8, value: 614.77}, {at: 1.816667, value: 644.35}, {at: 1.833333, value: 679.2}, {at: 1.85, value: 719.75}, {at: 1.866667, value: 764.15}, {at: 1.883333, value: 803.51}, {at: 1.9, value: 837.26}, {at: 1.916667, value: 865.83}, {at: 1.933333, value: 889.64}, {at: 1.95, value: 909.14}, {at: 1.966667, value: 924.76}, {at: 1.983333, value: 936.92}, {at: 2, value: 946.06}, {at: 2.016667, value: 952.61}, {at: 2.033333, value: 956.99}, {at: 2.05, value: 959.66}, {at: 2.066667, value: 961.02}, {at: 2.083333, value: 961.53}, {at: 2.1, value: 961.6}, {at: 7.983333, value: 961.6}]}
      y={[{at: 0, value: 1167.5}, {at: 0.1, value: 1167.5}, {at: 0.133333, value: 1167.42}, {at: 0.15, value: 1167.11}, {at: 0.166667, value: 1166.39}, {at: 0.183333, value: 1165.09}, {at: 0.2, value: 1163.05}, {at: 0.216667, value: 1160.09}, {at: 0.233333, value: 1156.05}, {at: 0.25, value: 1150.75}, {at: 0.266667, value: 1144.03}, {at: 0.283333, value: 1135.71}, {at: 0.3, value: 1125.63}, {at: 0.316667, value: 1113.62}, {at: 0.333333, value: 1099.59}, {at: 0.35, value: 1086.34}, {at: 0.366667, value: 1075.12}, {at: 0.383333, value: 1065.76}, {at: 0.4, value: 1058.1}, {at: 0.416667, value: 1051.97}, {at: 0.433333, value: 1047.19}, {at: 0.45, value: 1043.6}, {at: 0.466667, value: 1041.03}, {at: 0.483333, value: 1039.31}, {at: 0.5, value: 1038.26}, {at: 0.516667, value: 1037.73}, {at: 0.533333, value: 1037.53}, {at: 0.55, value: 1037.5}, {at: 1.6, value: 1037.5}, {at: 1.65, value: 1037.48}, {at: 1.683333, value: 1037.38}, {at: 1.716667, value: 1037.12}, {at: 1.75, value: 1036.61}, {at: 1.783333, value: 1035.79}, {at: 1.8, value: 1035.24}, {at: 1.816667, value: 1034.58}, {at: 1.833333, value: 1033.8}, {at: 1.883333, value: 1031.03}, {at: 1.9, value: 1030.28}, {at: 1.916667, value: 1029.64}, {at: 1.95, value: 1028.67}, {at: 1.983333, value: 1028.05}, {at: 2.016667, value: 1027.7}, {at: 2.05, value: 1027.54}, {at: 2.1, value: 1027.5}, {at: 7.983333, value: 1027.5}]}
    />
    <Text
      id="ptr-tagt"
      align="center"
      color="{md.sys.color.on-primary}"
      font="flex"
      opacity={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.216667, value: 0.0656}, {at: 0.25, value: 0.19}, {at: 0.283333, value: 0.3056}, {at: 0.316667, value: 0.4122}, {at: 0.35, value: 0.51}, {at: 0.383333, value: 0.5989}, {at: 0.416667, value: 0.6789}, {at: 0.45, value: 0.75}, {at: 0.483333, value: 0.8122}, {at: 0.5, value: 0.84}, {at: 0.533333, value: 0.8889}, {at: 0.566667, value: 0.9289}, {at: 0.6, value: 0.96}, {at: 0.633333, value: 0.9822}, {at: 0.666667, value: 0.9956}, {at: 0.7, value: 1}, {at: 7.983333, value: 1}]}
      size={28}
      text="You"
      weight={600}
      x={[{at: 0, value: 853.6}, {at: 0.1, value: 853.6}, {at: 0.116667, value: 853.6}, {at: 0.133333, value: 853.4}, {at: 0.15, value: 852.58}, {at: 0.166667, value: 850.69}, {at: 0.183333, value: 847.3}, {at: 0.2, value: 841.96}, {at: 0.216667, value: 834.22}, {at: 0.233333, value: 823.65}, {at: 0.25, value: 809.79}, {at: 0.266667, value: 792.21}, {at: 0.283333, value: 770.46}, {at: 0.3, value: 744.09}, {at: 0.316667, value: 712.67}, {at: 0.333333, value: 675.99}, {at: 0.35, value: 641.32}, {at: 0.366667, value: 611.98}, {at: 0.383333, value: 587.51}, {at: 0.4, value: 567.48}, {at: 0.416667, value: 551.44}, {at: 0.433333, value: 538.95}, {at: 0.45, value: 529.57}, {at: 0.466667, value: 522.84}, {at: 0.483333, value: 518.33}, {at: 0.5, value: 515.6}, {at: 0.516667, value: 514.19}, {at: 0.533333, value: 513.67}, {at: 0.55, value: 513.6}, {at: 1.6, value: 513.6}, {at: 1.616667, value: 513.6}, {at: 1.633333, value: 513.73}, {at: 1.65, value: 514.37}, {at: 1.666667, value: 515.96}, {at: 1.683333, value: 518.94}, {at: 1.7, value: 523.73}, {at: 1.716667, value: 530.77}, {at: 1.733333, value: 540.49}, {at: 1.75, value: 553.31}, {at: 1.766667, value: 569.68}, {at: 1.783333, value: 590.02}, {at: 1.8, value: 614.77}, {at: 1.816667, value: 644.35}, {at: 1.833333, value: 679.2}, {at: 1.85, value: 719.75}, {at: 1.866667, value: 764.15}, {at: 1.883333, value: 803.51}, {at: 1.9, value: 837.26}, {at: 1.916667, value: 865.83}, {at: 1.933333, value: 889.64}, {at: 1.95, value: 909.14}, {at: 1.966667, value: 924.76}, {at: 1.983333, value: 936.92}, {at: 2, value: 946.06}, {at: 2.016667, value: 952.61}, {at: 2.033333, value: 956.99}, {at: 2.05, value: 959.66}, {at: 2.066667, value: 961.02}, {at: 2.083333, value: 961.53}, {at: 2.1, value: 961.6}, {at: 7.983333, value: 961.6}]}
      y={[{at: 0, value: 1167.5}, {at: 0.1, value: 1167.5}, {at: 0.133333, value: 1167.42}, {at: 0.15, value: 1167.11}, {at: 0.166667, value: 1166.39}, {at: 0.183333, value: 1165.09}, {at: 0.2, value: 1163.05}, {at: 0.216667, value: 1160.09}, {at: 0.233333, value: 1156.05}, {at: 0.25, value: 1150.75}, {at: 0.266667, value: 1144.03}, {at: 0.283333, value: 1135.71}, {at: 0.3, value: 1125.63}, {at: 0.316667, value: 1113.62}, {at: 0.333333, value: 1099.59}, {at: 0.35, value: 1086.34}, {at: 0.366667, value: 1075.12}, {at: 0.383333, value: 1065.76}, {at: 0.4, value: 1058.1}, {at: 0.416667, value: 1051.97}, {at: 0.433333, value: 1047.19}, {at: 0.45, value: 1043.6}, {at: 0.466667, value: 1041.03}, {at: 0.483333, value: 1039.31}, {at: 0.5, value: 1038.26}, {at: 0.516667, value: 1037.73}, {at: 0.533333, value: 1037.53}, {at: 0.55, value: 1037.5}, {at: 1.6, value: 1037.5}, {at: 1.65, value: 1037.48}, {at: 1.683333, value: 1037.38}, {at: 1.716667, value: 1037.12}, {at: 1.75, value: 1036.61}, {at: 1.783333, value: 1035.79}, {at: 1.8, value: 1035.24}, {at: 1.816667, value: 1034.58}, {at: 1.833333, value: 1033.8}, {at: 1.883333, value: 1031.03}, {at: 1.9, value: 1030.28}, {at: 1.916667, value: 1029.64}, {at: 1.95, value: 1028.67}, {at: 1.983333, value: 1028.05}, {at: 2.016667, value: 1027.7}, {at: 2.05, value: 1027.54}, {at: 2.1, value: 1027.5}, {at: 7.983333, value: 1027.5}]}
    />
  </Composition>
);
