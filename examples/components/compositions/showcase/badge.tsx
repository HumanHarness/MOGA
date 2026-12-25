import Cookie9 from '@moga/m3e/cookie-9.tsx';
import Sunny from '@moga/m3e/sunny.tsx';

export default () => (
  <Group id="badge">
    <Morph
      id="shape"
      fill="#6c567f"
      progress={[
        { at: 0, value: 0 },
        { at: 1.4, value: 0 },
        { at: 1.433333, value: 0.1487 },
        { at: 1.466667, value: 0.4171 },
        { at: 1.5, value: 0.6598 },
        { at: 1.533333, value: 0.8319 },
        { at: 1.566667, value: 0.9354 },
        { at: 1.6, value: 0.9883 },
        { at: 1.633333, value: 1.01 },
        { at: 1.666667, value: 1.0152 },
        { at: 1.8, value: 1.0027 },
        { at: 1.866667, value: 1.0002 },
        { at: 2.7, value: 1 },
        { at: 3.966667, value: 1 },
      ]}
      rotate={[
        { at: 0, value: 0 },
        { at: 1.4, value: 0 },
        { at: 1.433333, value: 13.38 },
        { at: 1.466667, value: 37.54 },
        { at: 1.5, value: 59.38 },
        { at: 1.533333, value: 74.87 },
        { at: 1.566667, value: 84.18 },
        { at: 1.6, value: 88.95 },
        { at: 1.633333, value: 90.9 },
        { at: 1.666667, value: 91.36 },
        { at: 1.7, value: 91.18 },
        { at: 1.766667, value: 90.48 },
        { at: 1.8, value: 90.24 },
        { at: 1.833333, value: 90.09 },
        { at: 1.9, value: 89.99 },
        { at: 2.966667, value: 90 },
        { at: 3.966667, value: 90 },
      ]}
      scale={[
        { at: 0, value: 0 },
        { at: 0.866667, value: 0 },
        { at: 0.9, value: 0.3533 },
        { at: 0.933333, value: 0.8861 },
        { at: 0.966667, value: 1.2133 },
        { at: 1, value: 1.3123 },
        { at: 1.033333, value: 1.2887 },
        { at: 1.066667, value: 1.2372 },
        { at: 1.1, value: 1.2022 },
        { at: 1.133333, value: 1.1898 },
        { at: 1.166667, value: 1.1909 },
        { at: 1.2, value: 1.1957 },
        { at: 1.233333, value: 1.1994 },
        { at: 1.266667, value: 1.2009 },
        { at: 1.4, value: 1.1999 },
        { at: 1.966667, value: 1.2 },
        { at: 2, value: 1.2 },
        { at: 2.1, value: 1.2 },
        { at: 3.966667, value: 1.2 },
      ]}
      x={942}
      y={438}
    >
      <Cookie9 id="from" />
      <Sunny id="to" />
    </Morph>
  </Group>
);
