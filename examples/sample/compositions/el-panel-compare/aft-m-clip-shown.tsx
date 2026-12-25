import Circle from "@moga/m3e/circle.tsx";
import SoftBurst from "@moga/m3e/soft-burst.tsx";

export default () => (
  <Group id="aft-m">
    <Morph
      id="shape"
      fill="#4e5e8c"
      opacity={[{at: 0.45, value: 0}, {at: 0.95, value: 1, ease: "out(2)"}]}
      progress={[{at: 0, value: 0}, {at: 0.55, value: 0}, {at: 0.566667, value: 0.0443}, {at: 0.583333, value: 0.1487}, {at: 0.6, value: 0.2802}, {at: 0.616667, value: 0.4171}, {at: 0.633333, value: 0.5461}, {at: 0.65, value: 0.6598}, {at: 0.666667, value: 0.7552}, {at: 0.683333, value: 0.8319}, {at: 0.7, value: 0.8912}, {at: 0.716667, value: 0.9354}, {at: 0.733333, value: 0.9669}, {at: 0.75, value: 0.9883}, {at: 0.766667, value: 1.002}, {at: 0.783333, value: 1.01}, {at: 0.816667, value: 1.0152}, {at: 0.933333, value: 1.0039}, {at: 1.016667, value: 1.0002}, {at: 1.616667, value: 1}, {at: 1.633333, value: 1}, {at: 1.816667, value: 1}, {at: 5.983333, value: 1}]}
      rotate={[{at: 0, value: -60}, {at: 0.55, value: -60}, {at: 0.566667, value: -58.53}, {at: 0.583333, value: -54.83}, {at: 0.6, value: -49.76}, {at: 0.616667, value: -43.99}, {at: 0.633333, value: -38.01}, {at: 0.65, value: -32.16}, {at: 0.666667, value: -26.66}, {at: 0.683333, value: -21.67}, {at: 0.7, value: -17.24}, {at: 0.716667, value: -13.41}, {at: 0.733333, value: -10.17}, {at: 0.75, value: -7.4727}, {at: 0.766667, value: -5.2813}, {at: 0.783333, value: -3.5351}, {at: 0.8, value: -2.1746}, {at: 0.816667, value: -1.1414}, {at: 0.833333, value: -0.3802}, {at: 0.85, value: 0.1594}, {at: 0.866667, value: 0.5221}, {at: 0.883333, value: 0.7468}, {at: 0.916667, value: 0.9087}, {at: 0.95, value: 0.8456}, {at: 1.1, value: 0.164}, {at: 1.216667, value: -0.0009}, {at: 2.65, value: 0}, {at: 5.983333, value: 0}]}
      scale={[{at: 0.45, value: 1.02}, {at: 1.05, value: 1.7, ease: 'outBack(1.4)'}]}
      x={[{at: 3.3, value: 1200}, {at: 4, value: 760, ease: "inOutCubic"}]}
      y={420}
    >
      <Circle id="from" />
      <SoftBurst id="to" />
    </Morph>
  </Group>
);
