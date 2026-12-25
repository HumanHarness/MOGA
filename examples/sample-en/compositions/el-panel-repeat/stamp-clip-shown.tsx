import Circle from "@moga/m3e/circle.tsx";
import SoftBurst from "@moga/m3e/soft-burst.tsx";

export default () => (
  <Group id="stamp">
    <Morph
      id="shape"
      fill="#b0bff4"
      opacity={[{at: 5.616667, value: 0}, {at: 6.116667, value: 1, ease: "out(2)"}]}
      progress={[{at: 0, value: 0}, {at: 5.716667, value: 0}, {at: 5.733333, value: 0.0443}, {at: 5.75, value: 0.1487}, {at: 5.766667, value: 0.2802}, {at: 5.783333, value: 0.4171}, {at: 5.8, value: 0.5461}, {at: 5.816667, value: 0.6598}, {at: 5.833333, value: 0.7552}, {at: 5.85, value: 0.8319}, {at: 5.866667, value: 0.8912}, {at: 5.883333, value: 0.9354}, {at: 5.9, value: 0.9669}, {at: 5.916667, value: 0.9883}, {at: 5.933333, value: 1.002}, {at: 5.95, value: 1.01}, {at: 5.983333, value: 1.0152}, {at: 6.1, value: 1.0039}, {at: 6.183333, value: 1.0002}, {at: 6.783333, value: 1}, {at: 6.8, value: 1}, {at: 6.983333, value: 1}, {at: 8.55, value: 1}]}
      rotate={[{at: 0, value: -120}, {at: 5.716667, value: -120}, {at: 5.733333, value: -117.06}, {at: 5.75, value: -109.65}, {at: 5.766667, value: -99.52}, {at: 5.783333, value: -87.99}, {at: 5.8, value: -76.03}, {at: 5.816667, value: -64.32}, {at: 5.833333, value: -53.33}, {at: 5.85, value: -43.33}, {at: 5.866667, value: -34.48}, {at: 5.883333, value: -26.82}, {at: 5.9, value: -20.33}, {at: 5.916667, value: -14.95}, {at: 5.933333, value: -10.56}, {at: 5.95, value: -7.0702}, {at: 5.966667, value: -4.3492}, {at: 5.983333, value: -2.2828}, {at: 6, value: -0.7604}, {at: 6.016667, value: 0.3188}, {at: 6.033333, value: 1.0442}, {at: 6.05, value: 1.4936}, {at: 6.066667, value: 1.733}, {at: 6.083333, value: 1.8174}, {at: 6.116667, value: 1.6912}, {at: 6.216667, value: 0.6882}, {at: 6.266667, value: 0.328}, {at: 6.316667, value: 0.1175}, {at: 6.383333, value: -0.0018}, {at: 7.85, value: 0}, {at: 8.55, value: 0}]}
      scale={[{at: 5.616667, value: 0.72}, {at: 6.216667, value: 1.2, ease: 'outBack(1.4)'}]}
      x={1520}
      y={350}
    >
      <Circle id="from" />
      <SoftBurst id="to" />
    </Morph>
  </Group>
);
