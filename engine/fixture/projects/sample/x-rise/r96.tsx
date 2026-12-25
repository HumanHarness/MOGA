// Converted by engine/convert.ts from examples/sample, composition "x-rise". Do not edit; edit the source and convert again.
import SoftBurst from "../../../../library/m3e/soft-burst.tsx";
import Sunny from "../../../../library/m3e/sunny.tsx";

export default () => (
  <Group id="root">
    <Morph
      id="shape"
      fill="#e9cdfd"
      progress={[{at: 0, value: 0}, {at: 0.633333, value: 0.0011}, {at: 0.683333, value: 0.007}, {at: 0.733333, value: 0.0179}, {at: 0.783333, value: 0.0337}, {at: 0.85, value: 0.062}, {at: 0.916667, value: 0.0983}, {at: 0.983333, value: 0.1417}, {at: 1.05, value: 0.1916}, {at: 1.116667, value: 0.2471}, {at: 1.25, value: 0.3706}, {at: 1.55, value: 0.6679}, {at: 1.633333, value: 0.7442}, {at: 1.716667, value: 0.8136}, {at: 1.8, value: 0.8743}, {at: 1.866667, value: 0.9153}, {at: 1.95, value: 0.9559}, {at: 2.016667, value: 0.9793}, {at: 2.083333, value: 0.9941}, {at: 2.15, value: 0.9999}, {at: 3.383333, value: 1}]}
      rotate={[{at: 0, value: 0}, {at: 0.25, value: -0.0514}, {at: 0.316667, value: -0.2795}, {at: 0.4, value: -0.8195}, {at: 0.483333, value: -1.6386}, {at: 0.583333, value: -2.9811}, {at: 0.666667, value: -4.3895}, {at: 0.766667, value: -6.4111}, {at: 0.866667, value: -8.7733}, {at: 0.966667, value: -11.45}, {at: 1.083333, value: -14.93}, {at: 1.2, value: -18.75}, {at: 1.316667, value: -22.85}, {at: 1.433333, value: -27.16}, {at: 1.566667, value: -32.28}, {at: 1.9, value: -45.3}, {at: 2, value: -49.09}, {at: 2.1, value: -52.75}, {at: 2.216667, value: -56.81}, {at: 2.316667, value: -60.07}, {at: 2.416667, value: -63.07}, {at: 2.5, value: -65.37}, {at: 2.566667, value: -67.05}, {at: 2.616667, value: -68.22}, {at: 2.716667, value: -70.3}, {at: 2.783333, value: -71.49}, {at: 2.833333, value: -72.27}, {at: 2.933333, value: -73.55}, {at: 2.983333, value: -74.04}, {at: 3.033333, value: -74.43}, {at: 3.116667, value: -74.86}, {at: 3.183333, value: -74.99}, {at: 3.383333, value: -75}]}
      scale={3.3}
    >
      <SoftBurst id="from" />
      <Sunny id="to" />
    </Morph>
  </Group>
);
