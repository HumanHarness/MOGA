// Converted by engine/convert.ts from examples/sample, composition "x-rise". Do not edit; edit the source and convert again.
import SoftBurst from "../../../../library/m3e/soft-burst.tsx";
import Sunny from "../../../../library/m3e/sunny.tsx";

export default () => (
  <Group id="root">
    <Morph
      id="shape"
      fill="#b0bff4"
      progress={[{at: 0, value: 0}, {at: 0.633333, value: 0.0011}, {at: 0.683333, value: 0.007}, {at: 0.733333, value: 0.0179}, {at: 0.783333, value: 0.0337}, {at: 0.85, value: 0.062}, {at: 0.916667, value: 0.0983}, {at: 0.983333, value: 0.1417}, {at: 1.05, value: 0.1916}, {at: 1.116667, value: 0.2471}, {at: 1.25, value: 0.3706}, {at: 1.55, value: 0.6679}, {at: 1.633333, value: 0.7442}, {at: 1.716667, value: 0.8136}, {at: 1.8, value: 0.8743}, {at: 1.866667, value: 0.9153}, {at: 1.95, value: 0.9559}, {at: 2.016667, value: 0.9793}, {at: 2.083333, value: 0.9941}, {at: 2.15, value: 0.9999}, {at: 3.383333, value: 1}]}
      rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.25, value: 0.0761}, {at: 0.316667, value: 0.4137}, {at: 0.35, value: 0.6833}, {at: 0.4, value: 1.2128}, {at: 0.483333, value: 2.4251}, {at: 0.533333, value: 3.3471}, {at: 0.583333, value: 4.412}, {at: 0.666667, value: 6.4964}, {at: 0.716667, value: 7.9272}, {at: 0.766667, value: 9.4884}, {at: 0.816667, value: 11.18}, {at: 0.866667, value: 12.98}, {at: 0.916667, value: 14.91}, {at: 0.966667, value: 16.95}, {at: 1.016667, value: 19.09}, {at: 1.083333, value: 22.1}, {at: 1.133333, value: 24.46}, {at: 1.2, value: 27.75}, {at: 1.316667, value: 33.81}, {at: 1.433333, value: 40.2}, {at: 1.566667, value: 47.78}, {at: 1.9, value: 67.04}, {at: 2, value: 72.65}, {at: 2.1, value: 78.07}, {at: 2.216667, value: 84.08}, {at: 2.316667, value: 88.9}, {at: 2.416667, value: 93.35}, {at: 2.5, value: 96.74}, {at: 2.566667, value: 99.23}, {at: 2.616667, value: 100.96}, {at: 2.666667, value: 102.57}, {at: 2.716667, value: 104.04}, {at: 2.783333, value: 105.8}, {at: 2.833333, value: 106.96}, {at: 2.883333, value: 107.98}, {at: 2.933333, value: 108.85}, {at: 2.983333, value: 109.58}, {at: 3.033333, value: 110.16}, {at: 3.083333, value: 110.59}, {at: 3.116667, value: 110.79}, {at: 3.183333, value: 110.99}, {at: 3.383333, value: 111}]}
      scale={3.39}
    >
      <SoftBurst id="from" />
      <Sunny id="to" />
    </Morph>
  </Group>
);
