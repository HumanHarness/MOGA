// Converted by engine/convert.ts from examples/sample, composition "x-rise". Do not edit; edit the source and convert again.
import SoftBurst from "../../../../library/m3e/soft-burst.tsx";
import Sunny from "../../../../library/m3e/sunny.tsx";

export default () => (
  <Group id="root">
    <Morph
      id="shape"
      fill="#dde1f9"
      progress={[{at: 0, value: 0}, {at: 0.633333, value: 0.0011}, {at: 0.683333, value: 0.007}, {at: 0.733333, value: 0.0179}, {at: 0.783333, value: 0.0337}, {at: 0.85, value: 0.062}, {at: 0.916667, value: 0.0983}, {at: 0.983333, value: 0.1417}, {at: 1.05, value: 0.1916}, {at: 1.116667, value: 0.2471}, {at: 1.25, value: 0.3706}, {at: 1.55, value: 0.6679}, {at: 1.633333, value: 0.7442}, {at: 1.716667, value: 0.8136}, {at: 1.8, value: 0.8743}, {at: 1.866667, value: 0.9153}, {at: 1.95, value: 0.9559}, {at: 2.016667, value: 0.9793}, {at: 2.083333, value: 0.9941}, {at: 2.15, value: 0.9999}, {at: 3.383333, value: 1}]}
      rotate={[{at: 0, value: 0}, {at: 0.2, value: 0}, {at: 0.25, value: 0.0815}, {at: 0.316667, value: 0.4435}, {at: 0.35, value: 0.7325}, {at: 0.4, value: 1.3002}, {at: 0.433333, value: 1.7674}, {at: 0.483333, value: 2.5999}, {at: 0.533333, value: 3.5883}, {at: 0.583333, value: 4.73}, {at: 0.666667, value: 6.9646}, {at: 0.716667, value: 8.4985}, {at: 0.766667, value: 10.17}, {at: 0.816667, value: 11.98}, {at: 0.866667, value: 13.92}, {at: 0.916667, value: 15.98}, {at: 0.966667, value: 18.17}, {at: 1.016667, value: 20.46}, {at: 1.083333, value: 23.69}, {at: 1.133333, value: 26.23}, {at: 1.2, value: 29.75}, {at: 1.316667, value: 36.25}, {at: 1.433333, value: 43.1}, {at: 1.566667, value: 51.22}, {at: 1.9, value: 71.87}, {at: 2, value: 77.89}, {at: 2.1, value: 83.7}, {at: 2.166667, value: 87.43}, {at: 2.216667, value: 90.14}, {at: 2.316667, value: 95.31}, {at: 2.366667, value: 97.75}, {at: 2.416667, value: 100.08}, {at: 2.5, value: 103.72}, {at: 2.566667, value: 106.39}, {at: 2.616667, value: 108.24}, {at: 2.666667, value: 109.96}, {at: 2.716667, value: 111.54}, {at: 2.783333, value: 113.43}, {at: 2.833333, value: 114.67}, {at: 2.883333, value: 115.76}, {at: 2.933333, value: 116.7}, {at: 2.983333, value: 117.48}, {at: 3.033333, value: 118.1}, {at: 3.083333, value: 118.56}, {at: 3.116667, value: 118.77}, {at: 3.183333, value: 118.99}, {at: 3.383333, value: 119}]}
      scale={2.37}
    >
      <SoftBurst id="from" />
      <Sunny id="to" />
    </Morph>
  </Group>
);
