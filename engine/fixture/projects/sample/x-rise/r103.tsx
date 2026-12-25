// Converted by engine/convert.ts from examples/sample, composition "x-rise". Do not edit; edit the source and convert again.
import SoftBurst from "../../../../library/m3e/soft-burst.tsx";
import Sunny from "../../../../library/m3e/sunny.tsx";

export default () => (
  <Group id="root">
    <Morph
      id="shape"
      fill="#e9cdfd"
      progress={[{at: 0, value: 0}, {at: 0.633333, value: 0.0011}, {at: 0.683333, value: 0.007}, {at: 0.733333, value: 0.0179}, {at: 0.783333, value: 0.0337}, {at: 0.85, value: 0.062}, {at: 0.916667, value: 0.0983}, {at: 0.983333, value: 0.1417}, {at: 1.05, value: 0.1916}, {at: 1.116667, value: 0.2471}, {at: 1.25, value: 0.3706}, {at: 1.55, value: 0.6679}, {at: 1.633333, value: 0.7442}, {at: 1.716667, value: 0.8136}, {at: 1.8, value: 0.8743}, {at: 1.866667, value: 0.9153}, {at: 1.95, value: 0.9559}, {at: 2.016667, value: 0.9793}, {at: 2.083333, value: 0.9941}, {at: 2.15, value: 0.9999}, {at: 3.383333, value: 1}]}
      rotate={[{at: 0, value: 0}, {at: 0.25, value: 0.0589}, {at: 0.316667, value: 0.3205}, {at: 0.4, value: 0.9397}, {at: 0.483333, value: 1.8789}, {at: 0.533333, value: 2.5932}, {at: 0.583333, value: 3.4183}, {at: 0.666667, value: 5.0333}, {at: 0.716667, value: 6.1418}, {at: 0.766667, value: 7.3514}, {at: 0.866667, value: 10.06}, {at: 0.966667, value: 13.13}, {at: 1.016667, value: 14.79}, {at: 1.083333, value: 17.12}, {at: 1.2, value: 21.5}, {at: 1.316667, value: 26.2}, {at: 1.433333, value: 31.15}, {at: 1.566667, value: 37.02}, {at: 1.9, value: 51.94}, {at: 2, value: 56.29}, {at: 2.1, value: 60.49}, {at: 2.216667, value: 65.15}, {at: 2.316667, value: 68.88}, {at: 2.416667, value: 72.33}, {at: 2.5, value: 74.96}, {at: 2.566667, value: 76.88}, {at: 2.616667, value: 78.22}, {at: 2.716667, value: 80.61}, {at: 2.783333, value: 81.97}, {at: 2.833333, value: 82.87}, {at: 2.883333, value: 83.66}, {at: 2.933333, value: 84.33}, {at: 2.983333, value: 84.9}, {at: 3.033333, value: 85.35}, {at: 3.116667, value: 85.84}, {at: 3.183333, value: 85.99}, {at: 3.383333, value: 86}]}
      scale={2.45}
    >
      <SoftBurst id="from" />
      <Sunny id="to" />
    </Morph>
  </Group>
);
