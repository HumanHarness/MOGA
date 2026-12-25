// Converted by engine/convert.ts from examples/sample, composition "x-rise". Do not edit; edit the source and convert again.
import SoftBurst from "../../../../library/m3e/soft-burst.tsx";
import Sunny from "../../../../library/m3e/sunny.tsx";

export default () => (
  <Group id="root">
    <Morph
      id="shape"
      fill="#e9cdfd"
      progress={[{at: 0, value: 0}, {at: 0.633333, value: 0.0011}, {at: 0.683333, value: 0.007}, {at: 0.733333, value: 0.0179}, {at: 0.783333, value: 0.0337}, {at: 0.85, value: 0.062}, {at: 0.916667, value: 0.0983}, {at: 0.983333, value: 0.1417}, {at: 1.05, value: 0.1916}, {at: 1.116667, value: 0.2471}, {at: 1.25, value: 0.3706}, {at: 1.55, value: 0.6679}, {at: 1.633333, value: 0.7442}, {at: 1.716667, value: 0.8136}, {at: 1.8, value: 0.8743}, {at: 1.866667, value: 0.9153}, {at: 1.95, value: 0.9559}, {at: 2.016667, value: 0.9793}, {at: 2.083333, value: 0.9941}, {at: 2.15, value: 0.9999}, {at: 3.383333, value: 1}]}
      rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.25, value: 0.0685}, {at: 0.316667, value: 0.3727}, {at: 0.4, value: 1.0926}, {at: 0.483333, value: 2.1848}, {at: 0.533333, value: 3.0154}, {at: 0.583333, value: 3.9748}, {at: 0.666667, value: 5.8526}, {at: 0.716667, value: 7.1416}, {at: 0.766667, value: 8.5481}, {at: 0.816667, value: 10.07}, {at: 0.866667, value: 11.7}, {at: 0.916667, value: 13.43}, {at: 0.966667, value: 15.27}, {at: 1.016667, value: 17.2}, {at: 1.083333, value: 19.91}, {at: 1.133333, value: 22.04}, {at: 1.2, value: 25}, {at: 1.316667, value: 30.46}, {at: 1.433333, value: 36.22}, {at: 1.566667, value: 43.04}, {at: 1.9, value: 60.4}, {at: 2, value: 65.45}, {at: 2.1, value: 70.34}, {at: 2.216667, value: 75.75}, {at: 2.316667, value: 80.09}, {at: 2.416667, value: 84.1}, {at: 2.5, value: 87.16}, {at: 2.566667, value: 89.4}, {at: 2.616667, value: 90.96}, {at: 2.666667, value: 92.4}, {at: 2.716667, value: 93.73}, {at: 2.783333, value: 95.32}, {at: 2.833333, value: 96.36}, {at: 2.883333, value: 97.28}, {at: 2.933333, value: 98.06}, {at: 2.983333, value: 98.72}, {at: 3.033333, value: 99.24}, {at: 3.116667, value: 99.81}, {at: 3.183333, value: 99.99}, {at: 3.383333, value: 100}]}
      scale={2.48}
    >
      <SoftBurst id="from" />
      <Sunny id="to" />
    </Morph>
  </Group>
);
