// Converted by engine/convert.ts from examples/sample, composition "x-rise". Do not edit; edit the source and convert again.
import SoftBurst from "../../../../library/m3e/soft-burst.tsx";
import Sunny from "../../../../library/m3e/sunny.tsx";

export default () => (
  <Group id="root">
    <Morph
      id="shape"
      fill="#dde1f9"
      progress={[{at: 0, value: 0}, {at: 0.633333, value: 0.0011}, {at: 0.683333, value: 0.007}, {at: 0.733333, value: 0.0179}, {at: 0.783333, value: 0.0337}, {at: 0.85, value: 0.062}, {at: 0.916667, value: 0.0983}, {at: 0.983333, value: 0.1417}, {at: 1.05, value: 0.1916}, {at: 1.116667, value: 0.2471}, {at: 1.25, value: 0.3706}, {at: 1.55, value: 0.6679}, {at: 1.633333, value: 0.7442}, {at: 1.716667, value: 0.8136}, {at: 1.8, value: 0.8743}, {at: 1.866667, value: 0.9153}, {at: 1.95, value: 0.9559}, {at: 2.016667, value: 0.9793}, {at: 2.083333, value: 0.9941}, {at: 2.15, value: 0.9999}, {at: 3.383333, value: 1}]}
      rotate={[{at: 0, value: 0}, {at: 0.25, value: 0.0534}, {at: 0.316667, value: 0.2907}, {at: 0.4, value: 0.8522}, {at: 0.483333, value: 1.7041}, {at: 0.533333, value: 2.352}, {at: 0.583333, value: 3.1003}, {at: 0.666667, value: 4.565}, {at: 0.766667, value: 6.6675}, {at: 0.866667, value: 9.1243}, {at: 0.966667, value: 11.91}, {at: 1.083333, value: 15.53}, {at: 1.2, value: 19.5}, {at: 1.316667, value: 23.76}, {at: 1.433333, value: 28.25}, {at: 1.566667, value: 33.57}, {at: 1.9, value: 47.11}, {at: 2, value: 51.05}, {at: 2.1, value: 54.86}, {at: 2.216667, value: 59.09}, {at: 2.316667, value: 62.47}, {at: 2.416667, value: 65.6}, {at: 2.5, value: 67.98}, {at: 2.566667, value: 69.73}, {at: 2.616667, value: 70.95}, {at: 2.716667, value: 73.11}, {at: 2.783333, value: 74.35}, {at: 2.833333, value: 75.16}, {at: 2.883333, value: 75.88}, {at: 2.933333, value: 76.49}, {at: 2.983333, value: 77}, {at: 3.033333, value: 77.41}, {at: 3.116667, value: 77.85}, {at: 3.183333, value: 77.99}, {at: 3.383333, value: 78}]}
      scale={3.36}
    >
      <SoftBurst id="from" />
      <Sunny id="to" />
    </Morph>
  </Group>
);
