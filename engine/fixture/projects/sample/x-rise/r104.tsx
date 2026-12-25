// Converted by engine/convert.ts from examples/sample, composition "x-rise". Do not edit; edit the source and convert again.
import SoftBurst from "../../../../library/m3e/soft-burst.tsx";
import Sunny from "../../../../library/m3e/sunny.tsx";

export default () => (
  <Group id="root">
    <Morph
      id="shape"
      fill="#6c567f"
      progress={[{at: 0, value: 0}, {at: 0.633333, value: 0.0011}, {at: 0.683333, value: 0.007}, {at: 0.733333, value: 0.0179}, {at: 0.783333, value: 0.0337}, {at: 0.85, value: 0.062}, {at: 0.916667, value: 0.0983}, {at: 0.983333, value: 0.1417}, {at: 1.05, value: 0.1916}, {at: 1.116667, value: 0.2471}, {at: 1.25, value: 0.3706}, {at: 1.55, value: 0.6679}, {at: 1.633333, value: 0.7442}, {at: 1.716667, value: 0.8136}, {at: 1.8, value: 0.8743}, {at: 1.866667, value: 0.9153}, {at: 1.95, value: 0.9559}, {at: 2.016667, value: 0.9793}, {at: 2.083333, value: 0.9941}, {at: 2.15, value: 0.9999}, {at: 3.383333, value: 1}]}
      rotate={[{at: 0, value: 0}, {at: 0.25, value: -0.0295}, {at: 0.316667, value: -0.1603}, {at: 0.4, value: -0.4698}, {at: 0.483333, value: -0.9394}, {at: 0.583333, value: -1.7091}, {at: 0.666667, value: -2.5166}, {at: 0.766667, value: -3.6757}, {at: 0.866667, value: -5.03}, {at: 0.966667, value: -6.5648}, {at: 1.083333, value: -8.561}, {at: 1.2, value: -10.75}, {at: 1.316667, value: -13.1}, {at: 1.433333, value: -15.57}, {at: 1.9, value: -25.97}, {at: 2.1, value: -30.24}, {at: 2.216667, value: -32.57}, {at: 2.316667, value: -34.44}, {at: 2.416667, value: -36.16}, {at: 2.5, value: -37.48}, {at: 2.616667, value: -39.11}, {at: 2.716667, value: -40.3}, {at: 2.833333, value: -41.43}, {at: 2.933333, value: -42.17}, {at: 3.033333, value: -42.67}, {at: 3.116667, value: -42.92}, {at: 3.183333, value: -43}, {at: 3.383333, value: -43}]}
      scale={2.82}
    >
      <SoftBurst id="from" />
      <Sunny id="to" />
    </Morph>
  </Group>
);
