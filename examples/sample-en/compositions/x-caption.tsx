import Circle from "@moga/m3e/circle.tsx";
import Cookie4 from "@moga/m3e/cookie-4.tsx";

export const meta = {"title":"Caption"};

export default (
  <Composition
    id="x-caption"
    background="transparent"
    duration={3.6}
    fps={60}
    height={1080}
    seed="classic-blue"
    variant="tonal-spot"
    width={1920}
  >
    <Rect
      id="chip"
      fill="{md.sys.color.tertiary-container}"
      h={96}
      opacity={[{at: 0.2, value: 0}, {at: 0.433, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}, {at: 3, value: 1}, {at: 3.4, value: 0, ease: "inOutSine"}]}
      radius={9999}
      scale={[{at: 0.2, value: 0.85}, {at: 0.637, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      w={730}
      x={960}
      y={[{at: 3, value: 950}, {at: 3.4, value: 974, ease: "inOutCubic"}]}
    />
    <Group id="dot">
      <Morph
        id="shape"
        fill="#574269"
        opacity={[{at: 3, value: 1}, {at: 3.4, value: 0, ease: "inOutSine"}]}
        progress={[{at: 0, value: 0}, {at: 0.35, value: 0}, {at: 0.366667, value: 0.0443}, {at: 0.383333, value: 0.1487}, {at: 0.4, value: 0.2802}, {at: 0.416667, value: 0.4171}, {at: 0.433333, value: 0.5461}, {at: 0.45, value: 0.6598}, {at: 0.466667, value: 0.7552}, {at: 0.483333, value: 0.8319}, {at: 0.5, value: 0.8912}, {at: 0.516667, value: 0.9354}, {at: 0.533333, value: 0.9669}, {at: 0.55, value: 0.9883}, {at: 0.566667, value: 1.002}, {at: 0.583333, value: 1.01}, {at: 0.616667, value: 1.0152}, {at: 0.733333, value: 1.0039}, {at: 0.816667, value: 1.0002}, {at: 1.416667, value: 1}, {at: 1.433333, value: 1}, {at: 1.616667, value: 1}, {at: 3.583333, value: 1}]}
        rotate={[{at: 0, value: -90}, {at: 0.35, value: -90}, {at: 0.366667, value: -87.8}, {at: 0.383333, value: -82.24}, {at: 0.4, value: -74.64}, {at: 0.416667, value: -65.99}, {at: 0.433333, value: -57.02}, {at: 0.45, value: -48.24}, {at: 0.466667, value: -39.99}, {at: 0.483333, value: -32.5}, {at: 0.5, value: -25.86}, {at: 0.516667, value: -20.12}, {at: 0.533333, value: -15.25}, {at: 0.55, value: -11.21}, {at: 0.566667, value: -7.9219}, {at: 0.583333, value: -5.3026}, {at: 0.6, value: -3.2619}, {at: 0.616667, value: -1.7121}, {at: 0.633333, value: -0.5703}, {at: 0.65, value: 0.2391}, {at: 0.666667, value: 0.7831}, {at: 0.683333, value: 1.1202}, {at: 0.7, value: 1.2998}, {at: 0.733333, value: 1.3436}, {at: 0.883333, value: 0.3226}, {at: 0.933333, value: 0.1299}, {at: 1, value: 0}, {at: 3, value: 180}, {at: 3.583333, value: 180}]}
        scale={[{at: 0.3, value: 0}, {at: 0.9, value: 0.44, ease: 'outBack(1.4)'}]}
        x={665}
        y={950}
      >
        <Circle id="from" />
        <Cookie4 id="to" />
      </Morph>
    </Group>
    <Text
      id="say"
      align="center"
      color="{md.sys.color.on-tertiary-container}"
      font="flex"
      opacity={[{at: 3, value: 1}, {at: 3.4, value: 0, ease: "inOutSine"}]}
      size={40}
      split="chars"
      stagger={0.04}
      text="Every element, in one list"
      unitOpacity={[{at: 0.45, value: 0}, {at: 0.85, value: 1, ease: "out(3)"}]}
      unitY={[{at: 0.45, value: 24}, {at: 0.85, value: 0, ease: "out(3)"}]}
      weight={600}
      x={996}
      y={950}
    />
  </Composition>
);
