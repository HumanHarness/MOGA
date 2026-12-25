// Converted by engine/convert.ts from examples/sample, composition "el-panel-circle". Do not edit; edit the source and convert again.
import SoftBurst from "../../../../library/m3e/soft-burst.tsx";

export default () => (
  <Group id="root">
    <Morph
      id="shape"
      fill="#2b3b66"
      progress={[{at: 0, value: 0}, {at: 0.45, value: 0}, {at: 0.466667, value: 0.0443}, {at: 0.483333, value: 0.1487}, {at: 0.5, value: 0.2802}, {at: 0.516667, value: 0.4171}, {at: 0.533333, value: 0.5461}, {at: 0.55, value: 0.6598}, {at: 0.566667, value: 0.7552}, {at: 0.583333, value: 0.8319}, {at: 0.6, value: 0.8912}, {at: 0.616667, value: 0.9354}, {at: 0.633333, value: 0.9669}, {at: 0.65, value: 0.9883}, {at: 0.666667, value: 1.002}, {at: 0.683333, value: 1.01}, {at: 0.7, value: 1.014}, {at: 0.733333, value: 1.0146}, {at: 0.866667, value: 1.0017}, {at: 0.966667, value: 0.9998}, {at: 8.983333, value: 1}]}
      scale={0.86}
    >
      <SoftBurst id="from" />
      <SoftBurst id="to" />
    </Morph>
  </Group>
);
