// Converted by engine/convert.ts from examples/sample, composition "x-rise". Do not edit; edit the source and convert again.
import SoftBurst from "../../../../library/m3e/soft-burst.tsx";
import Sunny from "../../../../library/m3e/sunny.tsx";

export default () => (
  <Group id="root">
    <Morph
      id="shape"
      fill="#4e5e8c"
      progress={[{at: 0, value: 0}, {at: 0.633333, value: 0.0011}, {at: 0.683333, value: 0.007}, {at: 0.733333, value: 0.0179}, {at: 0.783333, value: 0.0337}, {at: 0.85, value: 0.062}, {at: 0.916667, value: 0.0983}, {at: 0.983333, value: 0.1417}, {at: 1.05, value: 0.1916}, {at: 1.116667, value: 0.2471}, {at: 1.25, value: 0.3706}, {at: 1.55, value: 0.6679}, {at: 1.633333, value: 0.7442}, {at: 1.716667, value: 0.8136}, {at: 1.8, value: 0.8743}, {at: 1.866667, value: 0.9153}, {at: 1.95, value: 0.9559}, {at: 2.016667, value: 0.9793}, {at: 2.083333, value: 0.9941}, {at: 2.15, value: 0.9999}, {at: 3.383333, value: 1}]}
      rotate={[{at: 0, value: 0}, {at: 0.25, value: 0.0541}, {at: 0.316667, value: 0.2944}, {at: 0.4, value: 0.8632}, {at: 0.483333, value: 1.726}, {at: 0.533333, value: 2.3821}, {at: 0.583333, value: 3.1401}, {at: 0.666667, value: 4.6236}, {at: 0.766667, value: 6.753}, {at: 0.866667, value: 9.2412}, {at: 0.966667, value: 12.06}, {at: 1.083333, value: 15.73}, {at: 1.2, value: 19.75}, {at: 1.316667, value: 24.07}, {at: 1.433333, value: 28.61}, {at: 1.566667, value: 34}, {at: 1.9, value: 47.71}, {at: 2, value: 51.71}, {at: 2.1, value: 55.57}, {at: 2.216667, value: 59.84}, {at: 2.316667, value: 63.27}, {at: 2.416667, value: 66.44}, {at: 2.5, value: 68.85}, {at: 2.566667, value: 70.63}, {at: 2.616667, value: 71.86}, {at: 2.716667, value: 74.05}, {at: 2.783333, value: 75.3}, {at: 2.833333, value: 76.12}, {at: 2.883333, value: 76.85}, {at: 2.933333, value: 77.47}, {at: 2.983333, value: 77.99}, {at: 3.033333, value: 78.4}, {at: 3.116667, value: 78.85}, {at: 3.183333, value: 78.99}, {at: 3.383333, value: 79}]}
      scale={3.16}
    >
      <SoftBurst id="from" />
      <Sunny id="to" />
    </Morph>
  </Group>
);
