// Converted by engine/convert.ts from examples/sample, composition "el-panel-review". Do not edit; edit the source and convert again.
import Circle from "../../../../library/m3e/circle.tsx";
import SoftBurst from "../../../../library/m3e/soft-burst.tsx";

export default () => (
  <Group id="root">
    <Morph
      id="shape"
      fill="#2b3b66"
      progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.616667, value: 0.0443}, {at: 0.633333, value: 0.1487}, {at: 0.65, value: 0.2802}, {at: 0.666667, value: 0.4171}, {at: 0.683333, value: 0.5461}, {at: 0.7, value: 0.6598}, {at: 0.716667, value: 0.7552}, {at: 0.733333, value: 0.8319}, {at: 0.75, value: 0.8912}, {at: 0.766667, value: 0.9354}, {at: 0.783333, value: 0.9669}, {at: 0.8, value: 0.9883}, {at: 0.816667, value: 1.002}, {at: 0.833333, value: 1.01}, {at: 0.85, value: 1.014}, {at: 0.883333, value: 1.0146}, {at: 1.016667, value: 1.0017}, {at: 1.116667, value: 0.9998}, {at: 6.983333, value: 1}]}
      rotate={[{at: 0, value: -60}, {at: 0.6, value: -60}, {at: 0.616667, value: -58.53}, {at: 0.633333, value: -54.83}, {at: 0.65, value: -49.76}, {at: 0.666667, value: -43.99}, {at: 0.683333, value: -38.01}, {at: 0.7, value: -32.16}, {at: 0.716667, value: -26.66}, {at: 0.733333, value: -21.67}, {at: 0.75, value: -17.24}, {at: 0.766667, value: -13.41}, {at: 0.783333, value: -10.17}, {at: 0.8, value: -7.4727}, {at: 0.816667, value: -5.2813}, {at: 0.833333, value: -3.5351}, {at: 0.85, value: -2.1746}, {at: 0.866667, value: -1.1414}, {at: 0.883333, value: -0.3802}, {at: 0.9, value: 0.1594}, {at: 0.916667, value: 0.5221}, {at: 0.933333, value: 0.7468}, {at: 0.95, value: 0.8665}, {at: 0.983333, value: 0.8958}, {at: 1.15, value: 0.164}, {at: 1.216667, value: 0.037}, {at: 1.316667, value: -0.0129}, {at: 6.983333, value: 0}]}
      scale={1.3}
    >
      <Circle id="from" />
      <SoftBurst id="to" />
    </Morph>
  </Group>
);
