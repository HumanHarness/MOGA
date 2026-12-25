// Converted by engine/convert.ts from examples/sample, composition "el-panel-chat". Do not edit; edit the source and convert again.
import SoftBurst from "../../../../library/m3e/soft-burst.tsx";
import Circle from "../../../../library/m3e/circle.tsx";

export default () => (
  <Group id="root">
    <Morph
      id="shape"
      fill="#2b3b66"
      progress={[{at: 0, value: 0}, {at: 4.05, value: 0}, {at: 4.066667, value: 0.0443}, {at: 4.083333, value: 0.1487}, {at: 4.1, value: 0.2802}, {at: 4.116667, value: 0.4171}, {at: 4.133333, value: 0.5461}, {at: 4.15, value: 0.6598}, {at: 4.166667, value: 0.7552}, {at: 4.183333, value: 0.8319}, {at: 4.2, value: 0.8912}, {at: 4.216667, value: 0.9354}, {at: 4.233333, value: 0.9669}, {at: 4.25, value: 0.9883}, {at: 4.266667, value: 1.002}, {at: 4.283333, value: 1.01}, {at: 4.3, value: 1.014}, {at: 4.333333, value: 1.0146}, {at: 4.45, value: 1.0027}, {at: 4.566667, value: 0.9998}, {at: 7.983333, value: 1}]}
      rotate={[{at: 0, value: -60}, {at: 4.05, value: -60}, {at: 4.066667, value: -58.53}, {at: 4.083333, value: -54.83}, {at: 4.1, value: -49.76}, {at: 4.116667, value: -43.99}, {at: 4.133333, value: -38.01}, {at: 4.15, value: -32.16}, {at: 4.166667, value: -26.66}, {at: 4.183333, value: -21.67}, {at: 4.2, value: -17.24}, {at: 4.216667, value: -13.41}, {at: 4.233333, value: -10.17}, {at: 4.25, value: -7.4727}, {at: 4.266667, value: -5.2813}, {at: 4.283333, value: -3.5351}, {at: 4.3, value: -2.1746}, {at: 4.316667, value: -1.1414}, {at: 4.333333, value: -0.3802}, {at: 4.35, value: 0.1594}, {at: 4.366667, value: 0.5221}, {at: 4.383333, value: 0.7468}, {at: 4.4, value: 0.8665}, {at: 4.433333, value: 0.8958}, {at: 4.6, value: 0.164}, {at: 4.75, value: -0.0107}, {at: 7.983333, value: 0}]}
      scale={0.98}
    >
      <Circle id="from" />
      <SoftBurst id="to" />
    </Morph>
  </Group>
);
