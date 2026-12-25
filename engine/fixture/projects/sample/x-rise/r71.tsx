// Converted by engine/convert.ts from examples/sample, composition "x-rise". Do not edit; edit the source and convert again.
import SoftBurst from "../../../../library/m3e/soft-burst.tsx";
import Sunny from "../../../../library/m3e/sunny.tsx";

export default () => (
  <Group id="root">
    <Morph
      id="shape"
      fill="#e9cdfd"
      progress={[{at: 0, value: 0}, {at: 0.633333, value: 0.0011}, {at: 0.683333, value: 0.007}, {at: 0.733333, value: 0.0179}, {at: 0.783333, value: 0.0337}, {at: 0.85, value: 0.062}, {at: 0.916667, value: 0.0983}, {at: 0.983333, value: 0.1417}, {at: 1.05, value: 0.1916}, {at: 1.116667, value: 0.2471}, {at: 1.25, value: 0.3706}, {at: 1.55, value: 0.6679}, {at: 1.633333, value: 0.7442}, {at: 1.716667, value: 0.8136}, {at: 1.8, value: 0.8743}, {at: 1.866667, value: 0.9153}, {at: 1.95, value: 0.9559}, {at: 2.016667, value: 0.9793}, {at: 2.083333, value: 0.9941}, {at: 2.15, value: 0.9999}, {at: 3.383333, value: 1}]}
      rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.25, value: -0.0774}, {at: 0.316667, value: -0.4211}, {at: 0.35, value: -0.6956}, {at: 0.4, value: -1.2347}, {at: 0.433333, value: -1.6783}, {at: 0.483333, value: -2.4688}, {at: 0.533333, value: -3.4074}, {at: 0.583333, value: -4.4915}, {at: 0.666667, value: -6.6135}, {at: 0.716667, value: -8.07}, {at: 0.766667, value: -9.6594}, {at: 0.816667, value: -11.38}, {at: 0.866667, value: -13.22}, {at: 0.916667, value: -15.18}, {at: 0.966667, value: -17.25}, {at: 1.016667, value: -19.43}, {at: 1.083333, value: -22.5}, {at: 1.133333, value: -24.91}, {at: 1.2, value: -28.25}, {at: 1.316667, value: -34.42}, {at: 1.433333, value: -40.93}, {at: 1.566667, value: -48.64}, {at: 1.9, value: -68.25}, {at: 2, value: -73.96}, {at: 2.1, value: -79.48}, {at: 2.216667, value: -85.6}, {at: 2.316667, value: -90.5}, {at: 2.416667, value: -95.03}, {at: 2.5, value: -98.49}, {at: 2.566667, value: -101.02}, {at: 2.616667, value: -102.78}, {at: 2.666667, value: -104.41}, {at: 2.716667, value: -105.92}, {at: 2.783333, value: -107.71}, {at: 2.833333, value: -108.89}, {at: 2.883333, value: -109.92}, {at: 2.933333, value: -110.81}, {at: 2.983333, value: -111.55}, {at: 3.033333, value: -112.14}, {at: 3.083333, value: -112.58}, {at: 3.116667, value: -112.79}, {at: 3.183333, value: -112.99}, {at: 3.383333, value: -113}]}
      scale={2.38}
    >
      <SoftBurst id="from" />
      <Sunny id="to" />
    </Morph>
  </Group>
);
