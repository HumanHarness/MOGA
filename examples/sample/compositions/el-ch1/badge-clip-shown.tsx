import Circle from "@moga/m3e/circle.tsx";
import Sunny from "@moga/m3e/sunny.tsx";

export default () => (
  <Group id="badge">
    <Morph
      id="shape"
      fill="#b0bff4"
      opacity={[{at: 0.416667, value: 0}, {at: 0.436667, value: 1}, {at: 3.35, value: 1}, {at: 3.75, value: 0, ease: "inOutSine"}]}
      progress={[{at: 0, value: 0}, {at: 0.416667, value: 0}, {at: 0.433333, value: 0.0443}, {at: 0.45, value: 0.1487}, {at: 0.466667, value: 0.2802}, {at: 0.483333, value: 0.4171}, {at: 0.5, value: 0.5461}, {at: 0.516667, value: 0.6598}, {at: 0.533333, value: 0.7552}, {at: 0.55, value: 0.8319}, {at: 0.566667, value: 0.8912}, {at: 0.583333, value: 0.9354}, {at: 0.6, value: 0.9669}, {at: 0.616667, value: 0.9883}, {at: 0.633333, value: 1.002}, {at: 0.65, value: 1.01}, {at: 0.683333, value: 1.0152}, {at: 0.8, value: 1.0039}, {at: 0.883333, value: 1.0002}, {at: 1.483333, value: 1}, {at: 1.5, value: 1}, {at: 1.683333, value: 1}, {at: 3.983333, value: 1}]}
      rotate={[{at: 0, value: -90}, {at: 0.416667, value: -90}, {at: 0.433333, value: -87.8}, {at: 0.45, value: -82.24}, {at: 0.466667, value: -74.64}, {at: 0.483333, value: -65.99}, {at: 0.5, value: -57.02}, {at: 0.516667, value: -48.24}, {at: 0.533333, value: -39.99}, {at: 0.55, value: -32.5}, {at: 0.566667, value: -25.86}, {at: 0.583333, value: -20.12}, {at: 0.6, value: -15.25}, {at: 0.616667, value: -11.21}, {at: 0.633333, value: -7.9219}, {at: 0.65, value: -5.3026}, {at: 0.666667, value: -3.2619}, {at: 0.683333, value: -1.7121}, {at: 0.7, value: -0.5703}, {at: 0.716667, value: 0.2391}, {at: 0.733333, value: 0.7831}, {at: 0.75, value: 1.1202}, {at: 0.766667, value: 1.2998}, {at: 0.783333, value: 1.363}, {at: 0.816667, value: 1.2684}, {at: 0.916667, value: 0.5161}, {at: 0.966667, value: 0.246}, {at: 1.016667, value: 0.0881}, {at: 1.083333, value: -0.0014}, {at: 2.533333, value: 0}, {at: 3.983333, value: 0}]}
      scale={2.6}
      x={640}
      y={[{at: 3.35, value: 540}, {at: 3.75, value: 564, ease: 'inOutCubic'}]}
    >
      <Circle id="from" />
      <Sunny id="to" />
    </Morph>
  </Group>
);
