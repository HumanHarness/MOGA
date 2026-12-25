// Converted by engine/convert.ts from examples/sample, composition "x-rise". Do not edit; edit the source and convert again.
import SoftBurst from "../../../../library/m3e/soft-burst.tsx";
import Sunny from "../../../../library/m3e/sunny.tsx";

export default () => (
  <Group id="root">
    <Morph
      id="shape"
      fill="#e9cdfd"
      progress={[{at: 0, value: 0}, {at: 0.633333, value: 0.0011}, {at: 0.683333, value: 0.007}, {at: 0.733333, value: 0.0179}, {at: 0.783333, value: 0.0337}, {at: 0.85, value: 0.062}, {at: 0.916667, value: 0.0983}, {at: 0.983333, value: 0.1417}, {at: 1.05, value: 0.1916}, {at: 1.116667, value: 0.2471}, {at: 1.25, value: 0.3706}, {at: 1.55, value: 0.6679}, {at: 1.633333, value: 0.7442}, {at: 1.716667, value: 0.8136}, {at: 1.8, value: 0.8743}, {at: 1.866667, value: 0.9153}, {at: 1.95, value: 0.9559}, {at: 2.016667, value: 0.9793}, {at: 2.083333, value: 0.9941}, {at: 2.15, value: 0.9999}, {at: 3.383333, value: 1}]}
      rotate={[{at: 0, value: 0}, {at: 0.25, value: -0.0315}, {at: 0.316667, value: -0.1714}, {at: 0.4, value: -0.5026}, {at: 0.483333, value: -1.005}, {at: 0.583333, value: -1.8284}, {at: 0.666667, value: -2.6922}, {at: 0.766667, value: -3.9321}, {at: 0.866667, value: -5.381}, {at: 0.966667, value: -7.0229}, {at: 1.083333, value: -9.1583}, {at: 1.2, value: -11.5}, {at: 1.316667, value: -14.01}, {at: 1.433333, value: -16.66}, {at: 1.9, value: -27.78}, {at: 2.1, value: -32.35}, {at: 2.216667, value: -34.85}, {at: 2.316667, value: -36.84}, {at: 2.416667, value: -38.69}, {at: 2.5, value: -40.09}, {at: 2.616667, value: -41.84}, {at: 2.716667, value: -43.12}, {at: 2.833333, value: -44.33}, {at: 2.933333, value: -45.11}, {at: 3.033333, value: -45.65}, {at: 3.116667, value: -45.91}, {at: 3.183333, value: -46}, {at: 3.383333, value: -46}]}
      scale={2.37}
    >
      <SoftBurst id="from" />
      <Sunny id="to" />
    </Morph>
  </Group>
);
