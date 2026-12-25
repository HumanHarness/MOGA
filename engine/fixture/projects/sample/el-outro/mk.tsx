import Circle from "../../../../library/m3e/circle.tsx";
import SoftBurst from "../../../../library/m3e/soft-burst.tsx";

export default () => (
  <Group id="root">
    <Morph
      id="shape"
      fill="#2b3b66"
      progress={[{at: 0, value: 0}, {at: 7.55, value: 0}, {at: 7.566667, value: 0.0443}, {at: 7.583333, value: 0.1487}, {at: 7.6, value: 0.2802}, {at: 7.616667, value: 0.4171}, {at: 7.633333, value: 0.5461}, {at: 7.65, value: 0.6598}, {at: 7.666667, value: 0.7552}, {at: 7.683333, value: 0.8319}, {at: 7.7, value: 0.8912}, {at: 7.716667, value: 0.9354}, {at: 7.733333, value: 0.9669}, {at: 7.75, value: 0.9883}, {at: 7.766667, value: 1.002}, {at: 7.783333, value: 1.01}, {at: 7.8, value: 1.014}, {at: 7.833333, value: 1.0146}, {at: 7.966667, value: 1.0017}, {at: 8.066667, value: 0.9998}, {at: 11.983333, value: 1}]}
      rotate={[{at: 0, value: -60}, {at: 7.55, value: -60}, {at: 7.566667, value: -58.53}, {at: 7.583333, value: -54.83}, {at: 7.6, value: -49.76}, {at: 7.616667, value: -43.99}, {at: 7.633333, value: -38.01}, {at: 7.65, value: -32.16}, {at: 7.666667, value: -26.66}, {at: 7.683333, value: -21.67}, {at: 7.7, value: -17.24}, {at: 7.716667, value: -13.41}, {at: 7.733333, value: -10.17}, {at: 7.75, value: -7.4727}, {at: 7.766667, value: -5.2813}, {at: 7.783333, value: -3.5351}, {at: 7.8, value: -2.1746}, {at: 7.816667, value: -1.1414}, {at: 7.833333, value: -0.3802}, {at: 7.85, value: 0.1594}, {at: 7.866667, value: 0.5221}, {at: 7.883333, value: 0.7468}, {at: 7.9, value: 0.8665}, {at: 7.933333, value: 0.8958}, {at: 8.1, value: 0.164}, {at: 8.166667, value: 0.037}, {at: 8.266667, value: -0.0129}, {at: 11.983333, value: 0}]}
      scale={0.98}
    >
      <Circle id="from" />
      <SoftBurst id="to" />
    </Morph>
  </Group>
);
