// Converted by engine/convert.ts from examples/sample, composition "x-rise". Do not edit; edit the source and convert again.
import SoftBurst from "../../../../library/m3e/soft-burst.tsx";
import Sunny from "../../../../library/m3e/sunny.tsx";

export default () => (
  <Group id="root">
    <Morph
      id="shape"
      fill="#b0bff4"
      progress={[{at: 0, value: 0}, {at: 0.633333, value: 0.0011}, {at: 0.683333, value: 0.007}, {at: 0.733333, value: 0.0179}, {at: 0.783333, value: 0.0337}, {at: 0.85, value: 0.062}, {at: 0.916667, value: 0.0983}, {at: 0.983333, value: 0.1417}, {at: 1.05, value: 0.1916}, {at: 1.116667, value: 0.2471}, {at: 1.25, value: 0.3706}, {at: 1.55, value: 0.6679}, {at: 1.633333, value: 0.7442}, {at: 1.716667, value: 0.8136}, {at: 1.8, value: 0.8743}, {at: 1.866667, value: 0.9153}, {at: 1.95, value: 0.9559}, {at: 2.016667, value: 0.9793}, {at: 2.083333, value: 0.9941}, {at: 2.15, value: 0.9999}, {at: 3.383333, value: 1}]}
      rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.25, value: -0.0665}, {at: 0.316667, value: -0.3615}, {at: 0.4, value: -1.0598}, {at: 0.483333, value: -2.1192}, {at: 0.533333, value: -2.9249}, {at: 0.583333, value: -3.8555}, {at: 0.666667, value: -5.677}, {at: 0.716667, value: -6.9274}, {at: 0.766667, value: -8.2917}, {at: 0.816667, value: -9.7662}, {at: 0.866667, value: -11.35}, {at: 0.966667, value: -14.81}, {at: 1.016667, value: -16.68}, {at: 1.083333, value: -19.31}, {at: 1.2, value: -24.25}, {at: 1.316667, value: -29.55}, {at: 1.433333, value: -35.13}, {at: 1.566667, value: -41.75}, {at: 1.9, value: -58.58}, {at: 2, value: -63.49}, {at: 2.1, value: -68.23}, {at: 2.216667, value: -73.48}, {at: 2.316667, value: -77.69}, {at: 2.416667, value: -81.58}, {at: 2.5, value: -84.54}, {at: 2.566667, value: -86.72}, {at: 2.616667, value: -88.23}, {at: 2.666667, value: -89.63}, {at: 2.716667, value: -90.92}, {at: 2.783333, value: -92.46}, {at: 2.833333, value: -93.47}, {at: 2.883333, value: -94.36}, {at: 2.933333, value: -95.12}, {at: 2.983333, value: -95.76}, {at: 3.033333, value: -96.26}, {at: 3.116667, value: -96.82}, {at: 3.183333, value: -96.99}, {at: 3.383333, value: -97}]}
      scale={3.19}
    >
      <SoftBurst id="from" />
      <Sunny id="to" />
    </Morph>
  </Group>
);
