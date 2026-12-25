// Converted by engine/convert.ts from examples/sample, composition "x-rise". Do not edit; edit the source and convert again.
import SoftBurst from "../../../../library/m3e/soft-burst.tsx";
import Sunny from "../../../../library/m3e/sunny.tsx";

export default () => (
  <Group id="root">
    <Morph
      id="shape"
      fill="#6c567f"
      progress={[{at: 0, value: 0}, {at: 0.633333, value: 0.0011}, {at: 0.683333, value: 0.007}, {at: 0.733333, value: 0.0179}, {at: 0.783333, value: 0.0337}, {at: 0.85, value: 0.062}, {at: 0.916667, value: 0.0983}, {at: 0.983333, value: 0.1417}, {at: 1.05, value: 0.1916}, {at: 1.116667, value: 0.2471}, {at: 1.25, value: 0.3706}, {at: 1.55, value: 0.6679}, {at: 1.633333, value: 0.7442}, {at: 1.716667, value: 0.8136}, {at: 1.8, value: 0.8743}, {at: 1.866667, value: 0.9153}, {at: 1.95, value: 0.9559}, {at: 2.016667, value: 0.9793}, {at: 2.083333, value: 0.9941}, {at: 2.15, value: 0.9999}, {at: 3.383333, value: 1}]}
      rotate={[{at: 0, value: 0}, {at: 0.25, value: -0.0418}, {at: 0.316667, value: -0.2273}, {at: 0.4, value: -0.6665}, {at: 0.483333, value: -1.3327}, {at: 0.583333, value: -2.4246}, {at: 0.666667, value: -3.5701}, {at: 0.766667, value: -5.2144}, {at: 0.866667, value: -7.1356}, {at: 0.966667, value: -9.3129}, {at: 1.083333, value: -12.14}, {at: 1.2, value: -15.25}, {at: 1.316667, value: -18.58}, {at: 1.433333, value: -22.09}, {at: 1.566667, value: -26.26}, {at: 1.9, value: -36.84}, {at: 2, value: -39.93}, {at: 2.1, value: -42.91}, {at: 2.216667, value: -46.21}, {at: 2.316667, value: -48.86}, {at: 2.416667, value: -51.3}, {at: 2.5, value: -53.17}, {at: 2.616667, value: -55.48}, {at: 2.716667, value: -57.18}, {at: 2.783333, value: -58.14}, {at: 2.833333, value: -58.78}, {at: 2.933333, value: -59.82}, {at: 3.033333, value: -60.54}, {at: 3.116667, value: -60.88}, {at: 3.183333, value: -61}, {at: 3.383333, value: -61}]}
      scale={3.5}
    >
      <SoftBurst id="from" />
      <Sunny id="to" />
    </Morph>
  </Group>
);
