// Converted by engine/convert.ts from examples/sample, composition "x-rise". Do not edit; edit the source and convert again.
import SoftBurst from "../../../../library/m3e/soft-burst.tsx";
import Sunny from "../../../../library/m3e/sunny.tsx";

export default () => (
  <Group id="root">
    <Morph
      id="shape"
      fill="#b0bff4"
      progress={[{at: 0, value: 0}, {at: 0.633333, value: 0.0011}, {at: 0.683333, value: 0.007}, {at: 0.733333, value: 0.0179}, {at: 0.783333, value: 0.0337}, {at: 0.85, value: 0.062}, {at: 0.916667, value: 0.0983}, {at: 0.983333, value: 0.1417}, {at: 1.05, value: 0.1916}, {at: 1.116667, value: 0.2471}, {at: 1.25, value: 0.3706}, {at: 1.55, value: 0.6679}, {at: 1.633333, value: 0.7442}, {at: 1.716667, value: 0.8136}, {at: 1.8, value: 0.8743}, {at: 1.866667, value: 0.9153}, {at: 1.95, value: 0.9559}, {at: 2.016667, value: 0.9793}, {at: 2.083333, value: 0.9941}, {at: 2.15, value: 0.9999}, {at: 3.383333, value: 1}]}
      rotate={[{at: 0, value: 0}, {at: 0.25, value: 0.048}, {at: 0.316667, value: 0.2609}, {at: 0.4, value: 0.7648}, {at: 0.483333, value: 1.5293}, {at: 0.583333, value: 2.7823}, {at: 0.666667, value: 4.0968}, {at: 0.766667, value: 5.9837}, {at: 0.866667, value: 8.1884}, {at: 0.966667, value: 10.69}, {at: 1.083333, value: 13.94}, {at: 1.2, value: 17.5}, {at: 1.316667, value: 21.32}, {at: 1.433333, value: 25.35}, {at: 1.566667, value: 30.13}, {at: 1.9, value: 42.28}, {at: 2, value: 45.82}, {at: 2.1, value: 49.24}, {at: 2.216667, value: 53.03}, {at: 2.316667, value: 56.06}, {at: 2.416667, value: 58.87}, {at: 2.5, value: 61.01}, {at: 2.566667, value: 62.58}, {at: 2.616667, value: 63.67}, {at: 2.716667, value: 65.61}, {at: 2.783333, value: 66.72}, {at: 2.833333, value: 67.45}, {at: 2.933333, value: 68.64}, {at: 3.033333, value: 69.47}, {at: 3.116667, value: 69.87}, {at: 3.183333, value: 69.99}, {at: 3.383333, value: 70}]}
      scale={2.53}
    >
      <SoftBurst id="from" />
      <Sunny id="to" />
    </Morph>
  </Group>
);
