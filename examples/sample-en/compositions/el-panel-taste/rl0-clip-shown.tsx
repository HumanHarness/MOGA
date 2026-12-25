import SoftBurst from "@moga/m3e/soft-burst.tsx";
import Cookie9 from "@moga/m3e/cookie-9.tsx";
import Pentagon from "@moga/m3e/pentagon.tsx";
import Pill from "@moga/m3e/pill.tsx";

export default () => (
  <Group id="rl0">
    <Morph
      id="shape"
      fill="#4e5e8c"
      opacity={[{at: 6.1, value: 0}, {at: 6.6, value: 1, ease: "out(2)"}, {at: 7, value: 1}, {at: 7.4, value: 0, ease: "inOutSine"}, {at: 11.733333, value: 0}, {at: 11.983333, value: 0}]}
      progress={[{at: 0, value: 0}, {at: 6.1, value: 0}, {at: 6.116667, value: 0.0252}, {at: 6.133333, value: 0.0912}, {at: 6.15, value: 0.1847}, {at: 6.166667, value: 0.2944}, {at: 6.2, value: 0.5274}, {at: 6.216667, value: 0.6378}, {at: 6.233333, value: 0.7384}, {at: 6.25, value: 0.8269}, {at: 6.266667, value: 0.9019}, {at: 6.283333, value: 0.9632}, {at: 6.3, value: 1.0111}, {at: 6.316667, value: 1.0467}, {at: 6.333333, value: 1.0713}, {at: 6.35, value: 1.0863}, {at: 6.366667, value: 1.0936}, {at: 6.383333, value: 1.0945}, {at: 6.416667, value: 1.0834}, {at: 6.516667, value: 1.0218}, {at: 6.566667, value: 1.0018}, {at: 6.633333, value: 0.9915}, {at: 6.75, value: 0.9954}, {at: 6.766667, value: 1.0217}, {at: 6.783333, value: 1.0885}, {at: 6.8, value: 1.1829}, {at: 6.816667, value: 1.2933}, {at: 6.85, value: 1.5273}, {at: 6.866667, value: 1.6381}, {at: 6.883333, value: 1.739}, {at: 6.9, value: 1.8276}, {at: 6.916667, value: 1.9027}, {at: 6.933333, value: 1.964}, {at: 6.95, value: 2.0119}, {at: 6.966667, value: 2.0475}, {at: 6.983333, value: 2.072}, {at: 7, value: 2.0869}, {at: 12.483333, value: 2.0869}]}
      rotate={[{at: 0, value: 0}, {at: 6.1, value: 0}, {at: 6.116667, value: 3.5518}, {at: 6.133333, value: 10.77}, {at: 6.15, value: 20.47}, {at: 6.166667, value: 31.62}, {at: 6.2, value: 55.16}, {at: 6.216667, value: 66.37}, {at: 6.233333, value: 76.72}, {at: 6.25, value: 85.96}, {at: 6.266667, value: 93.99}, {at: 6.283333, value: 100.79}, {at: 6.3, value: 106.38}, {at: 6.316667, value: 110.87}, {at: 6.333333, value: 114.36}, {at: 6.35, value: 117}, {at: 6.366667, value: 118.93}, {at: 6.383333, value: 120.3}, {at: 6.4, value: 121.23}, {at: 6.416667, value: 121.86}, {at: 6.433333, value: 122.29}, {at: 6.483333, value: 123.19}, {at: 6.516667, value: 124.01}, {at: 6.533333, value: 124.58}, {at: 6.55, value: 125.26}, {at: 6.566667, value: 126.06}, {at: 6.583333, value: 126.97}, {at: 6.6, value: 127.98}, {at: 6.633333, value: 130.26}, {at: 6.683333, value: 134.12}, {at: 6.75, value: 139.59}, {at: 6.766667, value: 143.23}, {at: 6.783333, value: 150.53}, {at: 6.8, value: 160.3}, {at: 6.816667, value: 171.53}, {at: 6.85, value: 195.15}, {at: 6.866667, value: 206.4}, {at: 6.883333, value: 216.77}, {at: 6.9, value: 226.03}, {at: 6.916667, value: 234.07}, {at: 6.933333, value: 240.86}, {at: 6.95, value: 246.46}, {at: 6.966667, value: 250.94}, {at: 6.983333, value: 254.42}, {at: 7, value: 257.06}, {at: 12.483333, value: 257.06}]}
      scale={0.4108}
      x={1700}
      y={530}
    >
      <SoftBurst id="s0" />
      <Cookie9 id="s1" />
      <Pentagon id="s2" />
      <Pill id="s3" />
    </Morph>
  </Group>
);
