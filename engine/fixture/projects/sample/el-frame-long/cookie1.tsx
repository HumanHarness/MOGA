import Cookie9 from "../../../../library/m3e/cookie-9.tsx";
import Cookie12 from "../../../../library/m3e/cookie-12.tsx";

export default () => (
  <Group id="root">
    <Morph
      id="shape"
      fill="#dde1f9"
      progress={[{at: 0, value: 0}, {at: 2.8, value: 0}, {at: 2.816667, value: 0.0245}, {at: 2.833333, value: 0.0862}, {at: 2.85, value: 0.1706}, {at: 2.9, value: 0.464}, {at: 2.916667, value: 0.5556}, {at: 2.933333, value: 0.6389}, {at: 2.95, value: 0.7127}, {at: 2.966667, value: 0.7765}, {at: 2.983333, value: 0.8306}, {at: 3, value: 0.8755}, {at: 3.016667, value: 0.912}, {at: 3.033333, value: 0.9411}, {at: 3.05, value: 0.9638}, {at: 3.066667, value: 0.981}, {at: 3.083333, value: 0.9937}, {at: 3.1, value: 1.0027}, {at: 3.133333, value: 1.0124}, {at: 3.183333, value: 1.0149}, {at: 3.35, value: 1.0027}, {at: 3.5, value: 0.9998}, {at: 6.983333, value: 1}]}
      rotate={[{at: 0, value: 0}, {at: 6.983333, value: 59.86}]}
      scale={1.3}
    >
      <Cookie12 id="from" />
      <Cookie9 id="to" />
    </Morph>
  </Group>
);
