// Converted by engine/convert.ts from examples/sample, composition "x-rise". Do not edit; edit the source and convert again.
import SoftBurst from "../../../../library/m3e/soft-burst.tsx";
import Sunny from "../../../../library/m3e/sunny.tsx";

export default () => (
  <Group id="root">
    <Morph
      id="shape"
      fill="#dde1f9"
      progress={[{at: 0, value: 0}, {at: 0.633333, value: 0.0011}, {at: 0.683333, value: 0.007}, {at: 0.733333, value: 0.0179}, {at: 0.783333, value: 0.0337}, {at: 0.85, value: 0.062}, {at: 0.916667, value: 0.0983}, {at: 0.983333, value: 0.1417}, {at: 1.05, value: 0.1916}, {at: 1.116667, value: 0.2471}, {at: 1.25, value: 0.3706}, {at: 1.55, value: 0.6679}, {at: 1.633333, value: 0.7442}, {at: 1.716667, value: 0.8136}, {at: 1.8, value: 0.8743}, {at: 1.866667, value: 0.9153}, {at: 1.95, value: 0.9559}, {at: 2.016667, value: 0.9793}, {at: 2.083333, value: 0.9941}, {at: 2.15, value: 0.9999}, {at: 3.383333, value: 1}]}
      rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.25, value: 0.0726}, {at: 0.316667, value: 0.3951}, {at: 0.4, value: 1.1582}, {at: 0.483333, value: 2.3158}, {at: 0.533333, value: 3.1963}, {at: 0.583333, value: 4.2132}, {at: 0.666667, value: 6.2038}, {at: 0.716667, value: 7.5701}, {at: 0.766667, value: 9.061}, {at: 0.816667, value: 10.67}, {at: 0.866667, value: 12.4}, {at: 0.916667, value: 14.24}, {at: 0.966667, value: 16.18}, {at: 1.016667, value: 18.23}, {at: 1.083333, value: 21.1}, {at: 1.133333, value: 23.36}, {at: 1.2, value: 26.5}, {at: 1.316667, value: 32.29}, {at: 1.433333, value: 38.39}, {at: 1.566667, value: 45.62}, {at: 1.9, value: 64.02}, {at: 2, value: 69.38}, {at: 2.1, value: 74.56}, {at: 2.216667, value: 80.3}, {at: 2.316667, value: 84.9}, {at: 2.416667, value: 89.15}, {at: 2.5, value: 92.39}, {at: 2.566667, value: 94.76}, {at: 2.616667, value: 96.42}, {at: 2.666667, value: 97.95}, {at: 2.716667, value: 99.35}, {at: 2.783333, value: 101.03}, {at: 2.833333, value: 102.14}, {at: 2.883333, value: 103.11}, {at: 2.933333, value: 103.95}, {at: 2.983333, value: 104.64}, {at: 3.033333, value: 105.19}, {at: 3.116667, value: 105.8}, {at: 3.183333, value: 105.99}, {at: 3.383333, value: 106}]}
      scale={3.05}
    >
      <SoftBurst id="from" />
      <Sunny id="to" />
    </Morph>
  </Group>
);
