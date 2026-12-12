// Converted by engine/convert.ts from examples/sample, composition "el-ch4". Do not edit; edit the source and convert again.
import Circle from "../../../library/m3e/circle.tsx";
import Sunny from "../../../library/m3e/sunny.tsx";

export default (
  <Composition id="el-ch4" width={1920} height={1080} fps={60} duration={4} background="transparent" seed="classic-blue" variant="tonal-spot">
    <Group id="badge@clip" mask="alpha">
      <Rect id="box" x={-99999} y={-99999} w={0.01} h={0.01} fill="#fff" />
      <Group id="badge" x={640} y={[{ at: 3.35, value: 540 }, { at: 3.75, value: 564, ease: "inOutCubic" }]} opacity={[{ at: 0.416667, value: 0 }, { at: 0.436667, value: 1 }, { at: 3.35, value: 1 }, { at: 3.75, value: 0, ease: "inOutSine" }]}>
        <Morph id="shape" progress={[{ at: 0, value: 0 }, { at: 0.416667, value: 0 }, { at: 0.433333, value: 0.0443 }, { at: 0.45, value: 0.1487 }, { at: 0.466667, value: 0.2802 }, { at: 0.483333, value: 0.4171 }, { at: 0.5, value: 0.5461 }, { at: 0.516667, value: 0.6598 }, { at: 0.533333, value: 0.7552 }, { at: 0.55, value: 0.8319 }, { at: 0.566667, value: 0.8912 }, { at: 0.583333, value: 0.9354 }, { at: 0.6, value: 0.9669 }, { at: 0.616667, value: 0.9883 }, { at: 0.633333, value: 1.002 }, { at: 0.65, value: 1.01 }, { at: 0.666667, value: 1.014 }, { at: 0.7, value: 1.0146 }, { at: 0.816667, value: 1.0027 }, { at: 0.933333, value: 0.9998 }, { at: 3.983333, value: 1 }]} rotate={[{ at: 0, value: -90 }, { at: 0.416667, value: -90 }, { at: 0.433333, value: -87.8 }, { at: 0.45, value: -82.24 }, { at: 0.466667, value: -74.64 }, { at: 0.483333, value: -65.99 }, { at: 0.5, value: -57.02 }, { at: 0.516667, value: -48.24 }, { at: 0.533333, value: -39.99 }, { at: 0.55, value: -32.5 }, { at: 0.566667, value: -25.86 }, { at: 0.583333, value: -20.12 }, { at: 0.6, value: -15.25 }, { at: 0.616667, value: -11.21 }, { at: 0.633333, value: -7.9219 }, { at: 0.65, value: -5.3026 }, { at: 0.666667, value: -3.2619 }, { at: 0.683333, value: -1.7121 }, { at: 0.7, value: -0.5703 }, { at: 0.716667, value: 0.2391 }, { at: 0.733333, value: 0.7831 }, { at: 0.75, value: 1.1202 }, { at: 0.766667, value: 1.2998 }, { at: 0.8, value: 1.3436 }, { at: 0.833333, value: 1.1584 }, { at: 0.916667, value: 0.5161 }, { at: 0.966667, value: 0.246 }, { at: 1.033333, value: 0.0554 }, { at: 1.116667, value: -0.0161 }, { at: 3.983333, value: 0 }]} scale={2.6} fill="#b0bff4">
          <Circle id="from" />
          <Sunny id="to" />
        </Morph>
      </Group>
    </Group>
    <Group id="num@clip" mask="alpha">
      <Rect id="box" x={[{ at: 0, value: 0 }, { at: 3.366667, value: 0 }, { at: 3.383333, value: -99999 }, { at: 3.983333, value: -99999 }]} y={[{ at: 0, value: 0 }, { at: 3.366667, value: 0 }, { at: 3.383333, value: -99999 }, { at: 3.983333, value: -99999 }]} w={[{ at: 0, value: 100000 }, { at: 3.366667, value: 100000 }, { at: 3.383333, value: 0.01 }, { at: 3.983333, value: 0.01 }]} h={[{ at: 0, value: 100000 }, { at: 3.366667, value: 100000 }, { at: 3.383333, value: 0.01 }, { at: 3.983333, value: 0.01 }]} fill="#fff" />
      <Text id="num" text="04" x={640} y={540} scale={[{ at: 1.166667, value: 0 }, { at: 1.766667, value: 1, ease: "outBack(1.4)" }]} opacity={[{ at: 3.083333, value: 1 }, { at: 3.333333, value: 0 }, { at: 3.35, value: 0 }, { at: 3.75, value: 0, ease: "inOutSine" }]} size={104} weight={800} color="{md.sys.color.on-primary-container}" align="center" font="flex" />
    </Group>
    <Text id="title" text="真实的样子" x={1290} y={[{ at: 3.4, value: 490 }, { at: 3.8, value: 514, ease: "inOutCubic" }]} opacity={[{ at: 3.4, value: 1 }, { at: 3.8, value: 0, ease: "inOutSine" }]} size={110} weight={700} color="{md.sys.color.on-surface}" align="left" w={900} font="flex" split="chars" stagger={0.025} unitOpacity={[{ at: 0.5, value: 0 }, { at: 0.9, value: 1, ease: "out(3)" }]} unitY={[{ at: 0.5, value: 24 }, { at: 0.9, value: 0, ease: "out(3)" }]} />
    <Text id="sub" text="最新版 MOGA 实录" x={1290} y={612} opacity={[{ at: 3.45, value: 1 }, { at: 3.85, value: 0, ease: "inOutSine" }]} size={44} weight={500} color="{md.sys.color.on-surface-variant}" align="left" w={900} font="flex" split="chars" stagger={0.04} unitOpacity={[{ at: 1.1, value: 0 }, { at: 2.025, value: 1, spring: { stiffness: 100, damping: 1 } }]} unitY={[{ at: 1.1, value: 14 }, { at: 2.025, value: 0, spring: { stiffness: 100, damping: 1 } }]} unitBlur={[{ at: 1.1, value: 10 }, { at: 2.025, value: 0, spring: { stiffness: 100, damping: 1 } }]} />
  </Composition>
);
