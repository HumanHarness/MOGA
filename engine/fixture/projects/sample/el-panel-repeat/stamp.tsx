// Converted by engine/convert.ts from examples/sample, composition "el-panel-repeat". Do not edit; edit the source and convert again.
import Circle from "../../../../library/m3e/circle.tsx";
import SoftBurst from "../../../../library/m3e/soft-burst.tsx";

export default () => (
  <Group id="root">
    <Morph
      id="shape"
      fill="#b0bff4"
      progress={[{at: 0, value: 0}, {at: 5.716667, value: 0}, {at: 5.733333, value: 0.0443}, {at: 5.75, value: 0.1487}, {at: 5.766667, value: 0.2802}, {at: 5.783333, value: 0.4171}, {at: 5.8, value: 0.5461}, {at: 5.816667, value: 0.6598}, {at: 5.833333, value: 0.7552}, {at: 5.85, value: 0.8319}, {at: 5.866667, value: 0.8912}, {at: 5.883333, value: 0.9354}, {at: 5.9, value: 0.9669}, {at: 5.916667, value: 0.9883}, {at: 5.933333, value: 1.002}, {at: 5.95, value: 1.01}, {at: 5.966667, value: 1.014}, {at: 6, value: 1.0146}, {at: 6.116667, value: 1.0027}, {at: 6.233333, value: 0.9998}, {at: 8.55, value: 1}]}
      rotate={[{at: 0, value: -120}, {at: 5.716667, value: -120}, {at: 5.733333, value: -117.06}, {at: 5.75, value: -109.65}, {at: 5.766667, value: -99.52}, {at: 5.783333, value: -87.99}, {at: 5.8, value: -76.03}, {at: 5.816667, value: -64.32}, {at: 5.833333, value: -53.33}, {at: 5.85, value: -43.33}, {at: 5.866667, value: -34.48}, {at: 5.883333, value: -26.82}, {at: 5.9, value: -20.33}, {at: 5.916667, value: -14.95}, {at: 5.933333, value: -10.56}, {at: 5.95, value: -7.0702}, {at: 5.966667, value: -4.3492}, {at: 5.983333, value: -2.2828}, {at: 6, value: -0.7604}, {at: 6.016667, value: 0.3188}, {at: 6.033333, value: 1.0442}, {at: 6.05, value: 1.4936}, {at: 6.066667, value: 1.733}, {at: 6.083333, value: 1.8174}, {at: 6.1, value: 1.7915}, {at: 6.133333, value: 1.5446}, {at: 6.216667, value: 0.6882}, {at: 6.266667, value: 0.328}, {at: 6.333333, value: 0.0739}, {at: 6.416667, value: -0.0215}, {at: 8.55, value: 0}]}
      scale={1.2}
    >
      <Circle id="from" />
      <SoftBurst id="to" />
    </Morph>
  </Group>
);
