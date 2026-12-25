// Converted by engine/convert.ts from examples/sample, composition "el-panel-chat". Do not edit; edit the source and convert again.
import ElPanelChatThL from "./el-panel-chat/th-l.tsx";
import ElPanelChatTl0 from "./el-panel-chat/tl0.tsx";
import ElPanelChatTl1 from "./el-panel-chat/tl1.tsx";
import ElPanelChatTl2 from "./el-panel-chat/tl2.tsx";
import ElPanelChatLgM from "./el-panel-chat/lg-m.tsx";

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
      text="对话"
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
      opacity={[{at: 0, value: 0}, {at: 0.45, value: 0}, {at: 0.466667, value: 0.0656}, {at: 0.5, value: 0.19}, {at: 0.533333, value: 0.3056}, {at: 0.566667, value: 0.4122}, {at: 0.583333, value: 0.4622}, {at: 0.616667, value: 0.5556}, {at: 0.633333, value: 0.4159}, {at: 0.65, value: 0.2844}, {at: 0.666667, value: 0.1697}, {at: 0.683333, value: 0.0795}, {at: 0.7, value: 0.0208}, {at: 0.716667, value: 0}, {at: 2.3, value: 0}, {at: 2.316667, value: 0.1443}, {at: 2.333333, value: 0.3849}, {at: 2.35, value: 0.594}, {at: 2.366667, value: 0.7452}, {at: 2.383333, value: 0.8454}, {at: 2.4, value: 0.9084}, {at: 2.416667, value: 0.9467}, {at: 2.433333, value: 0.9694}, {at: 2.45, value: 0.9826}, {at: 2.466667, value: 0.9902}, {at: 2.5, value: 0.997}, {at: 2.65, value: 1}, {at: 7.983333, value: 1}]}
      size={28}
      text="说说想怎么改"
      w={540}
      weight={400}
      x={420}
      y={930}
    />
    <Text
      id="in-t"
      align="left"
      caret={[{at: 0, value: 1}, {at: 0.483333, value: 1}, {at: 0.5, value: 0}, {at: 0.65, value: 0}, {at: 0.666667, value: 1}, {at: 1.866667, value: 1}, {at: 1.883333, value: 0}, {at: 1.983333, value: 0}, {at: 2, value: 1}, {at: 2.483333, value: 1}, {at: 2.5, value: 0}, {at: 2.983333, value: 0}, {at: 3, value: 1}, {at: 3.483333, value: 1}, {at: 3.5, value: 0}, {at: 3.983333, value: 0}, {at: 4, value: 1}, {at: 4.483333, value: 1}, {at: 4.5, value: 0}, {at: 4.983333, value: 0}, {at: 5, value: 1}, {at: 5.483333, value: 1}, {at: 5.5, value: 0}, {at: 5.983333, value: 0}, {at: 6, value: 1}, {at: 6.483333, value: 1}, {at: 6.5, value: 0}, {at: 6.983333, value: 0}, {at: 7, value: 1}, {at: 7.483333, value: 1}, {at: 7.5, value: 0}, {at: 7.983333, value: 0}]}
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 0.6, value: 0}, {at: 0.63, value: 1}, {at: 2.15, value: 1}, {at: 2.27, value: 0, ease: "outQuad"}]}
      size={28}
      text="开场加个标志，标题逐字弹出来"
      typed={[{at: 0, value: 0}, {at: 0.65, value: 0}, {at: 0.7, value: 1}, {at: 0.75, value: 1}, {at: 0.766667, value: 1.1818}, {at: 0.8, value: 1.8485}, {at: 0.816667, value: 2}, {at: 0.833333, value: 2.0303}, {at: 0.866667, value: 2.697}, {at: 0.883333, value: 3}, {at: 0.9, value: 3}, {at: 0.916667, value: 3.2121}, {at: 0.95, value: 3.8788}, {at: 0.966667, value: 4}, {at: 1.016667, value: 4}, {at: 1.033333, value: 4.0606}, {at: 1.066667, value: 4.7273}, {at: 1.083333, value: 5}, {at: 1.1, value: 5}, {at: 1.116667, value: 5.2424}, {at: 1.15, value: 5.9091}, {at: 1.183333, value: 6.0909}, {at: 1.216667, value: 6.7576}, {at: 1.233333, value: 7}, {at: 1.3, value: 7}, {at: 1.316667, value: 7.2727}, {at: 1.35, value: 7.9394}, {at: 1.366667, value: 8}, {at: 1.383333, value: 8.1212}, {at: 1.416667, value: 8.7879}, {at: 1.433333, value: 9}, {at: 1.45, value: 9}, {at: 1.466667, value: 9.303}, {at: 1.5, value: 9.9697}, {at: 1.516667, value: 10}, {at: 1.566667, value: 10}, {at: 1.583333, value: 10.15}, {at: 1.616667, value: 10.82}, {at: 1.633333, value: 11}, {at: 1.65, value: 11}, {at: 1.7, value: 12}, {at: 1.716667, value: 12}, {at: 1.733333, value: 12.18}, {at: 1.766667, value: 12.85}, {at: 1.783333, value: 13}, {at: 1.833333, value: 13}, {at: 1.85, value: 13.03}, {at: 1.883333, value: 13.7}, {at: 1.9, value: 14}, {at: 7.983333, value: 14}]}
      w={560}
      weight={500}
      x={430}
      y={930}
    />
    <Group id="send@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 0.01}, {at: 1.216667, value: 0}, {at: 1.233333, value: 100000}, {at: 7.983333, value: 100000}]}
        off={true}
        w={[{at: 0, value: 0.01}, {at: 1.216667, value: 0}, {at: 1.233333, value: 100000}, {at: 7.983333, value: 100000}]}
        x={[{at: 0, value: -99999}, {at: 1.216667, value: -99999}, {at: 1.233333, value: 0}, {at: 7.983333, value: 0}]}
        y={[{at: 0, value: -99999}, {at: 1.216667, value: -99999}, {at: 1.233333, value: 0}, {at: 7.983333, value: 0}]}
      />
      <Rect
        id="send"
        fill="{md.sys.color.primary}"
        h={72}
        matte={ref("box")}
        radius={9999}
        scale={[{at: 0, value: 0}, {at: 0.5, value: 0}, {at: 0.516667, value: 0.1178}, {at: 0.533333, value: 0.227}, {at: 0.55, value: 0.3278}, {at: 0.566667, value: 0.4206}, {at: 0.583333, value: 0.5057}, {at: 0.6, value: 0.5833}, {at: 0.616667, value: 0.6539}, {at: 0.633333, value: 0.7177}, {at: 0.65, value: 0.775}, {at: 0.666667, value: 0.8261}, {at: 0.683333, value: 0.8714}, {at: 0.7, value: 0.9111}, {at: 0.716667, value: 0.9456}, {at: 0.733333, value: 0.9751}, {at: 0.75, value: 1}, {at: 0.766667, value: 1.0206}, {at: 0.783333, value: 1.0371}, {at: 0.8, value: 1.05}, {at: 0.816667, value: 1.0595}, {at: 0.833333, value: 1.0658}, {at: 0.85, value: 1.0694}, {at: 0.866667, value: 1.0706}, {at: 0.883333, value: 1.0695}, {at: 0.9, value: 1.0667}, {at: 0.916667, value: 1.0622}, {at: 0.95, value: 1.05}, {at: 1, value: 1.0278}, {at: 1.033333, value: 1.014}, {at: 1.05, value: 1.0083}, {at: 1.066667, value: 1.0039}, {at: 1.083333, value: 1.001}, {at: 1.1, value: 1}, {at: 2.1, value: 1}, {at: 2.116667, value: 0.9933}, {at: 2.15, value: 0.9703}, {at: 2.166667, value: 0.9621}, {at: 2.183333, value: 0.9567}, {at: 2.2, value: 0.9597}, {at: 2.233333, value: 0.9799}, {at: 2.25, value: 0.9879}, {at: 2.266667, value: 0.9933}, {at: 2.283333, value: 0.9965}, {at: 2.3, value: 0.9984}, {at: 2.35, value: 1}, {at: 7.983333, value: 1}]}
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
      <Draw id="draw" in={[ref("path")]} />
      <Output id="out" in={ref("draw")} />
    </Layer>
    <Rect
      id="hb"
      fill="{md.sys.color.primary-container}"
      h={80}
      opacity={[{at: 2.2, value: 0}, {at: 2.7, value: 1, ease: "out(2)"}]}
      radius={28}
      w={472}
      x={644}
      y={[{at: 2.2, value: 290}, {at: 2.9, value: 230, ease: "out(3)"}]}
    />
    <Text
      id="hb-t"
      align="left"
      color="{md.sys.color.on-primary-container}"
      font="flex"
      opacity={[{at: 2.2, value: 0}, {at: 2.7, value: 1, ease: "out(2)"}]}
      size={30}
      text="开场加个标志，标题逐字弹出来"
      w={420}
      weight={500}
      x={644}
      y={[{at: 2.2, value: 290}, {at: 2.9, value: 230, ease: "out(3)"}]}
    />
    <ElPanelChatThL
      id="th-l"
      opacity={[{at: 2.55, value: 0}, {at: 3.05, value: 1, ease: "out(2)"}, {at: 3.15, value: 1}, {at: 3.55, value: 0, ease: "inOutSine"}]}
      x={140}
      y={320}
    />
    <Layer id="th-c" opacity={[{at: 3.2, value: 0}, {at: 3.7, value: 1, ease: "out(2)"}]} x={140} y={320}>
      <Path
        id="path"
        d="M5 10 L14 19 L23 10"
        stroke="{md.sys.color.on-surface-variant}"
        strokeWidth={4}
        x={-14}
        y={-14}
      />
      <Draw id="draw" in={[ref("path")]} />
      <Output id="out" in={ref("draw")} />
    </Layer>
    <Text
      id="th-t"
      align="left"
      color="{md.sys.color.on-surface-variant}"
      font="flex"
      opacity={[{at: 2.55, value: 0}, {at: 3.05, value: 1, ease: "out(2)"}, {at: 3.15, value: 1}, {at: 3.55, value: 0, ease: "inOutSine"}]}
      size={26}
      text="思考中"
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
      text="想了 1 秒"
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
    <ElPanelChatTl0
      id="tl0"
      opacity={[{at: 3.3, value: 0}, {at: 3.8, value: 1, ease: "out(2)"}, {at: 4.2, value: 0, ease: "inOutSine"}]}
      x={150}
      y={392}
    />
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
      <Draw id="draw" in={[ref("path")]} />
      <Output id="out" in={ref("draw")} />
    </Layer>
    <Text
      id="tv0"
      align="left"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 3.25, value: 0}, {at: 3.75, value: 1, ease: "out(2)"}]}
      size={26}
      text="添加图层"
      w={116}
      weight={600}
      x={244}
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
      x={436}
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
    <ElPanelChatTl1
      id="tl1"
      opacity={[{at: 3.9, value: 0}, {at: 4.4, value: 1, ease: "out(2)"}, {at: 4.8, value: 0, ease: "inOutSine"}]}
      x={150}
      y={458}
    />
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
      <Draw id="draw" in={[ref("path")]} />
      <Output id="out" in={ref("draw")} />
    </Layer>
    <Text
      id="tv1"
      align="left"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 3.85, value: 0}, {at: 4.35, value: 1, ease: "out(2)"}]}
      size={26}
      text="添加文字"
      w={116}
      weight={600}
      x={244}
      y={[{at: 3.85, value: 518}, {at: 4.55, value: 458, ease: "out(3)"}]}
    />
    <Text
      id="to1"
      align="left"
      color="{md.sys.color.on-surface-variant}"
      font="mono"
      opacity={[{at: 3.85, value: 0}, {at: 4.35, value: 1, ease: "out(2)"}]}
      size={26}
      text="标题"
      w={240}
      weight={400}
      x={436}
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
    <ElPanelChatTl2
      id="tl2"
      opacity={[{at: 4.5, value: 0}, {at: 5, value: 1, ease: "out(2)"}, {at: 5.4, value: 0, ease: "inOutSine"}]}
      x={150}
      y={524}
    />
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
      <Draw id="draw" in={[ref("path")]} />
      <Output id="out" in={ref("draw")} />
    </Layer>
    <Text
      id="tv2"
      align="left"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 4.45, value: 0}, {at: 4.95, value: 1, ease: "out(2)"}]}
      size={26}
      text="加动效"
      w={90}
      weight={600}
      x={231}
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
      x={410}
      y={[{at: 4.45, value: 584}, {at: 5.15, value: 524, ease: "out(3)"}]}
    />
    <Text
      id="a0"
      align="left"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 5.25, value: 0}, {at: 5.75, value: 1, ease: "out(2)"}]}
      size={30}
      text="开场做好了，改了三处："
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
      text="标志从 85% 长出来，停在 soft burst"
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
      text="标题逐字升起，比标志晚半拍"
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
      text="元素列表里多了 2 个，点一下就能反馈"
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
    <ElPanelChatLgM
      id="lg-m"
      opacity={[{at: 3.95, value: 0}, {at: 4.45, value: 1, ease: "out(2)"}]}
      scale={[{at: 3.95, value: 0.6}, {at: 4.55, value: 1, ease: "outBack(1.4)"}]}
      x={1210}
      y={320}
    />
    <Text
      id="st-t"
      align="left"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 4.45, value: 0}, {at: 4.95, value: 1, ease: "out(2)"}, {at: 5.566667, value: 1}, {at: 5.646667, value: 0, ease: "outQuad"}]}
      size={56}
      text="你的审美"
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
      text="你的审美"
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
      text="AI 记得住"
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
      text="AI 记得住"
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
      <Draw id="draw" in={[ref("path")]} />
      <Output id="out" in={ref("draw")} />
    </Layer>
    <Text
      id="tab-t"
      align="left"
      color="{md.sys.color.on-secondary-container}"
      font="flex"
      opacity={[{at: 0.55, value: 0}, {at: 1.05, value: 1, ease: "out(2)"}]}
      size={26}
      text="开场"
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
      text="元素"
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
      text="还没有元素"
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
      <Draw id="draw" in={[ref("path")]} />
      <Output id="out" in={ref("draw")} />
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
      <Draw id="draw" in={[ref("path")]} />
      <Output id="out" in={ref("draw")} />
    </Layer>
    <Text
      id="r1t"
      align="left"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 4.4, value: 0}, {at: 4.9, value: 1, ease: "out(2)"}]}
      size={26}
      text="标题"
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
      <Draw id="draw" in={[ref("path")]} />
      <Output id="out" in={ref("draw")} />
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
      opacity={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.216667, value: 0.0656}, {at: 0.25, value: 0.19}, {at: 0.283333, value: 0.3056}, {at: 0.316667, value: 0.4122}, {at: 0.35, value: 0.51}, {at: 0.383333, value: 0.5989}, {at: 0.416667, value: 0.6789}, {at: 0.45, value: 0.75}, {at: 0.483333, value: 0.8122}, {at: 0.5, value: 0.84}, {at: 0.533333, value: 0.8889}, {at: 0.566667, value: 0.9289}, {at: 0.583333, value: 0.9456}, {at: 0.616667, value: 0.9722}, {at: 0.65, value: 0.99}, {at: 0.683333, value: 0.9989}, {at: 7.983333, value: 1}]}
      scale={[{at: 0, value: 1}, {at: 0.55, value: 1}, {at: 0.566667, value: 0.9758}, {at: 0.583333, value: 0.9327}, {at: 0.6, value: 0.8932}, {at: 0.616667, value: 0.8637}, {at: 0.633333, value: 0.8651}, {at: 0.65, value: 0.8951}, {at: 0.666667, value: 0.9292}, {at: 0.683333, value: 0.9568}, {at: 0.7, value: 0.9758}, {at: 0.716667, value: 0.9876}, {at: 0.733333, value: 0.9942}, {at: 0.75, value: 0.9977}, {at: 0.783333, value: 1}, {at: 2.1, value: 1}, {at: 2.116667, value: 0.9758}, {at: 2.133333, value: 0.9327}, {at: 2.15, value: 0.8932}, {at: 2.166667, value: 0.8637}, {at: 2.183333, value: 0.8651}, {at: 2.2, value: 0.8951}, {at: 2.216667, value: 0.9292}, {at: 2.233333, value: 0.9568}, {at: 2.25, value: 0.9758}, {at: 2.266667, value: 0.9876}, {at: 2.283333, value: 0.9942}, {at: 2.3, value: 0.9977}, {at: 2.333333, value: 1}, {at: 7.983333, value: 1}]}
      x={[{at: 0, value: 786.6}, {at: 0.116667, value: 786.6}, {at: 0.133333, value: 786.4}, {at: 0.15, value: 785.58}, {at: 0.166667, value: 783.69}, {at: 0.183333, value: 780.3}, {at: 0.2, value: 774.96}, {at: 0.216667, value: 767.22}, {at: 0.233333, value: 756.65}, {at: 0.25, value: 742.79}, {at: 0.266667, value: 725.21}, {at: 0.283333, value: 703.46}, {at: 0.3, value: 677.09}, {at: 0.316667, value: 645.67}, {at: 0.333333, value: 608.99}, {at: 0.35, value: 574.32}, {at: 0.366667, value: 544.98}, {at: 0.383333, value: 520.51}, {at: 0.4, value: 500.48}, {at: 0.416667, value: 484.44}, {at: 0.433333, value: 471.95}, {at: 0.45, value: 462.57}, {at: 0.466667, value: 455.84}, {at: 0.483333, value: 451.33}, {at: 0.5, value: 448.6}, {at: 0.516667, value: 447.19}, {at: 0.533333, value: 446.67}, {at: 0.55, value: 446.6}, {at: 1.616667, value: 446.6}, {at: 1.633333, value: 446.73}, {at: 1.65, value: 447.37}, {at: 1.666667, value: 448.96}, {at: 1.683333, value: 451.94}, {at: 1.7, value: 456.73}, {at: 1.716667, value: 463.77}, {at: 1.733333, value: 473.49}, {at: 1.75, value: 486.31}, {at: 1.766667, value: 502.68}, {at: 1.783333, value: 523.02}, {at: 1.8, value: 547.77}, {at: 1.816667, value: 577.35}, {at: 1.833333, value: 612.2}, {at: 1.85, value: 652.75}, {at: 1.866667, value: 697.15}, {at: 1.883333, value: 736.51}, {at: 1.9, value: 770.26}, {at: 1.916667, value: 798.83}, {at: 1.933333, value: 822.64}, {at: 1.95, value: 842.14}, {at: 1.966667, value: 857.76}, {at: 1.983333, value: 869.92}, {at: 2, value: 879.06}, {at: 2.016667, value: 885.61}, {at: 2.033333, value: 889.99}, {at: 2.05, value: 892.66}, {at: 2.066667, value: 894.02}, {at: 2.083333, value: 894.53}, {at: 2.1, value: 894.6}, {at: 7.983333, value: 894.6}]}
      y={[{at: 0, value: 1109.5}, {at: 0.116667, value: 1109.5}, {at: 0.133333, value: 1109.42}, {at: 0.15, value: 1109.11}, {at: 0.166667, value: 1108.39}, {at: 0.183333, value: 1107.09}, {at: 0.2, value: 1105.05}, {at: 0.216667, value: 1102.09}, {at: 0.233333, value: 1098.05}, {at: 0.25, value: 1092.75}, {at: 0.266667, value: 1086.03}, {at: 0.283333, value: 1077.71}, {at: 0.3, value: 1067.63}, {at: 0.316667, value: 1055.62}, {at: 0.333333, value: 1041.59}, {at: 0.35, value: 1028.34}, {at: 0.366667, value: 1017.12}, {at: 0.383333, value: 1007.76}, {at: 0.4, value: 1000.1}, {at: 0.416667, value: 993.97}, {at: 0.433333, value: 989.19}, {at: 0.45, value: 985.6}, {at: 0.466667, value: 983.03}, {at: 0.483333, value: 981.31}, {at: 0.5, value: 980.26}, {at: 0.516667, value: 979.73}, {at: 0.533333, value: 979.53}, {at: 0.55, value: 979.5}, {at: 1.633333, value: 979.5}, {at: 1.666667, value: 979.45}, {at: 1.7, value: 979.27}, {at: 1.733333, value: 978.9}, {at: 1.75, value: 978.61}, {at: 1.783333, value: 977.79}, {at: 1.8, value: 977.24}, {at: 1.816667, value: 976.58}, {at: 1.833333, value: 975.8}, {at: 1.883333, value: 973.03}, {at: 1.9, value: 972.28}, {at: 1.916667, value: 971.64}, {at: 1.933333, value: 971.11}, {at: 1.966667, value: 970.32}, {at: 2, value: 969.85}, {at: 2.033333, value: 969.6}, {at: 2.066667, value: 969.51}, {at: 7.983333, value: 969.5}]}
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
      opacity={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.216667, value: 0.0656}, {at: 0.25, value: 0.19}, {at: 0.283333, value: 0.3056}, {at: 0.316667, value: 0.4122}, {at: 0.35, value: 0.51}, {at: 0.383333, value: 0.5989}, {at: 0.416667, value: 0.6789}, {at: 0.45, value: 0.75}, {at: 0.483333, value: 0.8122}, {at: 0.5, value: 0.84}, {at: 0.533333, value: 0.8889}, {at: 0.566667, value: 0.9289}, {at: 0.583333, value: 0.9456}, {at: 0.616667, value: 0.9722}, {at: 0.65, value: 0.99}, {at: 0.683333, value: 0.9989}, {at: 7.983333, value: 1}]}
      radius={14}
      w={60}
      x={[{at: 0, value: 842.6}, {at: 0.116667, value: 842.6}, {at: 0.133333, value: 842.4}, {at: 0.15, value: 841.58}, {at: 0.166667, value: 839.69}, {at: 0.183333, value: 836.3}, {at: 0.2, value: 830.96}, {at: 0.216667, value: 823.22}, {at: 0.233333, value: 812.65}, {at: 0.25, value: 798.79}, {at: 0.266667, value: 781.21}, {at: 0.283333, value: 759.46}, {at: 0.3, value: 733.09}, {at: 0.316667, value: 701.67}, {at: 0.333333, value: 664.99}, {at: 0.35, value: 630.32}, {at: 0.366667, value: 600.98}, {at: 0.383333, value: 576.51}, {at: 0.4, value: 556.48}, {at: 0.416667, value: 540.44}, {at: 0.433333, value: 527.95}, {at: 0.45, value: 518.57}, {at: 0.466667, value: 511.84}, {at: 0.483333, value: 507.33}, {at: 0.5, value: 504.6}, {at: 0.516667, value: 503.19}, {at: 0.533333, value: 502.67}, {at: 0.55, value: 502.6}, {at: 1.616667, value: 502.6}, {at: 1.633333, value: 502.73}, {at: 1.65, value: 503.37}, {at: 1.666667, value: 504.96}, {at: 1.683333, value: 507.94}, {at: 1.7, value: 512.73}, {at: 1.716667, value: 519.77}, {at: 1.733333, value: 529.49}, {at: 1.75, value: 542.31}, {at: 1.766667, value: 558.68}, {at: 1.783333, value: 579.02}, {at: 1.8, value: 603.77}, {at: 1.816667, value: 633.35}, {at: 1.833333, value: 668.2}, {at: 1.85, value: 708.75}, {at: 1.866667, value: 753.15}, {at: 1.883333, value: 792.51}, {at: 1.9, value: 826.26}, {at: 1.916667, value: 854.83}, {at: 1.933333, value: 878.64}, {at: 1.95, value: 898.14}, {at: 1.966667, value: 913.76}, {at: 1.983333, value: 925.92}, {at: 2, value: 935.06}, {at: 2.016667, value: 941.61}, {at: 2.033333, value: 945.99}, {at: 2.05, value: 948.66}, {at: 2.066667, value: 950.02}, {at: 2.083333, value: 950.53}, {at: 2.1, value: 950.6}, {at: 7.983333, value: 950.6}]}
      y={[{at: 0, value: 1167.5}, {at: 0.116667, value: 1167.5}, {at: 0.133333, value: 1167.42}, {at: 0.15, value: 1167.11}, {at: 0.166667, value: 1166.39}, {at: 0.183333, value: 1165.09}, {at: 0.2, value: 1163.05}, {at: 0.216667, value: 1160.09}, {at: 0.233333, value: 1156.05}, {at: 0.25, value: 1150.75}, {at: 0.266667, value: 1144.03}, {at: 0.283333, value: 1135.71}, {at: 0.3, value: 1125.63}, {at: 0.316667, value: 1113.62}, {at: 0.333333, value: 1099.59}, {at: 0.35, value: 1086.34}, {at: 0.366667, value: 1075.12}, {at: 0.383333, value: 1065.76}, {at: 0.4, value: 1058.1}, {at: 0.416667, value: 1051.97}, {at: 0.433333, value: 1047.19}, {at: 0.45, value: 1043.6}, {at: 0.466667, value: 1041.03}, {at: 0.483333, value: 1039.31}, {at: 0.5, value: 1038.26}, {at: 0.516667, value: 1037.73}, {at: 0.533333, value: 1037.53}, {at: 0.55, value: 1037.5}, {at: 1.633333, value: 1037.5}, {at: 1.666667, value: 1037.45}, {at: 1.7, value: 1037.27}, {at: 1.733333, value: 1036.9}, {at: 1.75, value: 1036.61}, {at: 1.783333, value: 1035.79}, {at: 1.8, value: 1035.24}, {at: 1.816667, value: 1034.58}, {at: 1.833333, value: 1033.8}, {at: 1.883333, value: 1031.03}, {at: 1.9, value: 1030.28}, {at: 1.916667, value: 1029.64}, {at: 1.933333, value: 1029.11}, {at: 1.966667, value: 1028.32}, {at: 2, value: 1027.85}, {at: 2.033333, value: 1027.6}, {at: 2.066667, value: 1027.51}, {at: 7.983333, value: 1027.5}]}
    />
    <Text
      id="ptr-tagt"
      align="center"
      color="{md.sys.color.on-primary}"
      font="flex"
      opacity={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.216667, value: 0.0656}, {at: 0.25, value: 0.19}, {at: 0.283333, value: 0.3056}, {at: 0.316667, value: 0.4122}, {at: 0.35, value: 0.51}, {at: 0.383333, value: 0.5989}, {at: 0.416667, value: 0.6789}, {at: 0.45, value: 0.75}, {at: 0.483333, value: 0.8122}, {at: 0.5, value: 0.84}, {at: 0.533333, value: 0.8889}, {at: 0.566667, value: 0.9289}, {at: 0.583333, value: 0.9456}, {at: 0.616667, value: 0.9722}, {at: 0.65, value: 0.99}, {at: 0.683333, value: 0.9989}, {at: 7.983333, value: 1}]}
      size={28}
      text="你"
      weight={600}
      x={[{at: 0, value: 842.6}, {at: 0.116667, value: 842.6}, {at: 0.133333, value: 842.4}, {at: 0.15, value: 841.58}, {at: 0.166667, value: 839.69}, {at: 0.183333, value: 836.3}, {at: 0.2, value: 830.96}, {at: 0.216667, value: 823.22}, {at: 0.233333, value: 812.65}, {at: 0.25, value: 798.79}, {at: 0.266667, value: 781.21}, {at: 0.283333, value: 759.46}, {at: 0.3, value: 733.09}, {at: 0.316667, value: 701.67}, {at: 0.333333, value: 664.99}, {at: 0.35, value: 630.32}, {at: 0.366667, value: 600.98}, {at: 0.383333, value: 576.51}, {at: 0.4, value: 556.48}, {at: 0.416667, value: 540.44}, {at: 0.433333, value: 527.95}, {at: 0.45, value: 518.57}, {at: 0.466667, value: 511.84}, {at: 0.483333, value: 507.33}, {at: 0.5, value: 504.6}, {at: 0.516667, value: 503.19}, {at: 0.533333, value: 502.67}, {at: 0.55, value: 502.6}, {at: 1.616667, value: 502.6}, {at: 1.633333, value: 502.73}, {at: 1.65, value: 503.37}, {at: 1.666667, value: 504.96}, {at: 1.683333, value: 507.94}, {at: 1.7, value: 512.73}, {at: 1.716667, value: 519.77}, {at: 1.733333, value: 529.49}, {at: 1.75, value: 542.31}, {at: 1.766667, value: 558.68}, {at: 1.783333, value: 579.02}, {at: 1.8, value: 603.77}, {at: 1.816667, value: 633.35}, {at: 1.833333, value: 668.2}, {at: 1.85, value: 708.75}, {at: 1.866667, value: 753.15}, {at: 1.883333, value: 792.51}, {at: 1.9, value: 826.26}, {at: 1.916667, value: 854.83}, {at: 1.933333, value: 878.64}, {at: 1.95, value: 898.14}, {at: 1.966667, value: 913.76}, {at: 1.983333, value: 925.92}, {at: 2, value: 935.06}, {at: 2.016667, value: 941.61}, {at: 2.033333, value: 945.99}, {at: 2.05, value: 948.66}, {at: 2.066667, value: 950.02}, {at: 2.083333, value: 950.53}, {at: 2.1, value: 950.6}, {at: 7.983333, value: 950.6}]}
      y={[{at: 0, value: 1167.5}, {at: 0.116667, value: 1167.5}, {at: 0.133333, value: 1167.42}, {at: 0.15, value: 1167.11}, {at: 0.166667, value: 1166.39}, {at: 0.183333, value: 1165.09}, {at: 0.2, value: 1163.05}, {at: 0.216667, value: 1160.09}, {at: 0.233333, value: 1156.05}, {at: 0.25, value: 1150.75}, {at: 0.266667, value: 1144.03}, {at: 0.283333, value: 1135.71}, {at: 0.3, value: 1125.63}, {at: 0.316667, value: 1113.62}, {at: 0.333333, value: 1099.59}, {at: 0.35, value: 1086.34}, {at: 0.366667, value: 1075.12}, {at: 0.383333, value: 1065.76}, {at: 0.4, value: 1058.1}, {at: 0.416667, value: 1051.97}, {at: 0.433333, value: 1047.19}, {at: 0.45, value: 1043.6}, {at: 0.466667, value: 1041.03}, {at: 0.483333, value: 1039.31}, {at: 0.5, value: 1038.26}, {at: 0.516667, value: 1037.73}, {at: 0.533333, value: 1037.53}, {at: 0.55, value: 1037.5}, {at: 1.633333, value: 1037.5}, {at: 1.666667, value: 1037.45}, {at: 1.7, value: 1037.27}, {at: 1.733333, value: 1036.9}, {at: 1.75, value: 1036.61}, {at: 1.783333, value: 1035.79}, {at: 1.8, value: 1035.24}, {at: 1.816667, value: 1034.58}, {at: 1.833333, value: 1033.8}, {at: 1.883333, value: 1031.03}, {at: 1.9, value: 1030.28}, {at: 1.916667, value: 1029.64}, {at: 1.933333, value: 1029.11}, {at: 1.966667, value: 1028.32}, {at: 2, value: 1027.85}, {at: 2.033333, value: 1027.6}, {at: 2.066667, value: 1027.51}, {at: 7.983333, value: 1027.5}]}
    />
  </Composition>
);
