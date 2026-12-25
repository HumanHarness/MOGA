// Converted by engine/convert.ts from examples/sample, composition "x-rise". Do not edit; edit the source and convert again.
import SoftBurst from "../../../../library/m3e/soft-burst.tsx";
import Sunny from "../../../../library/m3e/sunny.tsx";

export default () => (
  <Group id="root">
    <Morph
      id="shape"
      fill="#b0bff4"
      progress={[{at: 0, value: 0}, {at: 0.633333, value: 0.0011}, {at: 0.683333, value: 0.007}, {at: 0.733333, value: 0.0179}, {at: 0.783333, value: 0.0337}, {at: 0.85, value: 0.062}, {at: 0.916667, value: 0.0983}, {at: 0.983333, value: 0.1417}, {at: 1.05, value: 0.1916}, {at: 1.116667, value: 0.2471}, {at: 1.25, value: 0.3706}, {at: 1.55, value: 0.6679}, {at: 1.633333, value: 0.7442}, {at: 1.716667, value: 0.8136}, {at: 1.8, value: 0.8743}, {at: 1.866667, value: 0.9153}, {at: 1.95, value: 0.9559}, {at: 2.016667, value: 0.9793}, {at: 2.083333, value: 0.9941}, {at: 2.15, value: 0.9999}, {at: 3.383333, value: 1}]}
      rotate={[{at: 0, value: 0}, {at: 0.25, value: -0.0569}, {at: 0.316667, value: -0.3093}, {at: 0.4, value: -0.9069}, {at: 0.483333, value: -1.8134}, {at: 0.533333, value: -2.5028}, {at: 0.583333, value: -3.299}, {at: 0.666667, value: -4.8577}, {at: 0.766667, value: -7.0949}, {at: 0.866667, value: -9.7092}, {at: 0.966667, value: -12.67}, {at: 1.083333, value: -16.52}, {at: 1.2, value: -20.75}, {at: 1.316667, value: -25.28}, {at: 1.433333, value: -30.06}, {at: 1.566667, value: -35.72}, {at: 1.9, value: -50.13}, {at: 2, value: -54.32}, {at: 2.1, value: -58.38}, {at: 2.216667, value: -62.87}, {at: 2.316667, value: -66.48}, {at: 2.416667, value: -69.8}, {at: 2.5, value: -72.34}, {at: 2.566667, value: -74.2}, {at: 2.616667, value: -75.49}, {at: 2.716667, value: -77.8}, {at: 2.783333, value: -79.11}, {at: 2.833333, value: -79.98}, {at: 2.883333, value: -80.74}, {at: 2.933333, value: -81.39}, {at: 2.983333, value: -81.94}, {at: 3.033333, value: -82.37}, {at: 3.116667, value: -82.84}, {at: 3.183333, value: -82.99}, {at: 3.383333, value: -83}]}
      scale={2.75}
    >
      <SoftBurst id="from" />
      <Sunny id="to" />
    </Morph>
  </Group>
);
