export default () => (
  <Group id="root">
    <Rect
      id="face"
      fill={[{at: 0, value: "rgba(221, 225, 249, 1)"}, {at: 1.5, value: "rgba(221, 225, 249, 1)"}, {at: 1.533333, value: "rgba(212, 216, 240, 1)"}, {at: 1.55, value: "rgba(209, 213, 237, 1)"}, {at: 1.566667, value: "rgba(208, 212, 235, 1)"}, {at: 1.583333, value: "rgba(207, 211, 235, 1)"}, {at: 1.6, value: "rgba(207, 211, 234, 1)"}, {at: 1.616667, value: "rgba(179, 183, 205, 1)"}, {at: 1.633333, value: "rgba(145, 149, 170, 1)"}, {at: 1.65, value: "rgba(123, 127, 147, 1)"}, {at: 1.666667, value: "rgba(108, 113, 132, 1)"}, {at: 1.683333, value: "rgba(100, 105, 124, 1)"}, {at: 1.7, value: "rgba(95, 100, 119, 1)"}, {at: 1.716667, value: "rgba(92, 97, 117, 1)"}, {at: 1.733333, value: "rgba(90, 95, 115, 1)"}, {at: 1.75, value: "rgba(90, 94, 114, 1)"}, {at: 1.766667, value: "rgba(89, 94, 114, 1)"}, {at: 12.483333, value: "rgba(89, 94, 114, 1)"}]}
      h={40}
      radius={[{at: 0, value: 12}, {at: 1.5, value: 12}, {at: 1.516667, value: 10.9}, {at: 1.533333, value: 9.5655}, {at: 1.55, value: 8.7488}, {at: 1.566667, value: 8.3355}, {at: 1.583333, value: 8.1442}, {at: 1.633333, value: 8.022}, {at: 1.65, value: 9.4183}, {at: 1.666667, value: 12.24}, {at: 1.683333, value: 14.95}, {at: 1.7, value: 16.99}, {at: 1.716667, value: 18.34}, {at: 1.733333, value: 19.15}, {at: 1.75, value: 19.61}, {at: 1.766667, value: 19.84}, {at: 1.783333, value: 19.96}, {at: 1.816667, value: 20.02}, {at: 2.333333, value: 20}, {at: 12.483333, value: 20}]}
      w={40}
    />
    <Layer id="icon" scale={0.8333}>
      <Path
        id="p0"
        d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z"
        stroke={[{at: 0, value: "rgba(76, 81, 100, 1)"}, {at: 1.6, value: "rgba(76, 81, 100, 1)"}, {at: 1.616667, value: "rgba(123, 127, 143, 1)"}, {at: 1.633333, value: "rgba(181, 183, 194, 1)"}, {at: 1.65, value: "rgba(217, 217, 226, 1)"}, {at: 1.666667, value: "rgba(234, 234, 242, 1)"}, {at: 1.683333, value: "rgba(243, 242, 249, 1)"}, {at: 1.7, value: "rgba(246, 245, 253, 1)"}, {at: 1.716667, value: "rgba(248, 247, 254, 1)"}, {at: 1.733333, value: "rgba(249, 248, 255, 1)"}, {at: 12.483333, value: "rgba(249, 248, 255, 1)"}]}
        strokeWidth={2}
        x={-12}
        y={-12}
      />
      <Path
        id="p1"
        d="M17 14V2"
        stroke={[{at: 0, value: "rgba(76, 81, 100, 1)"}, {at: 1.6, value: "rgba(76, 81, 100, 1)"}, {at: 1.616667, value: "rgba(123, 127, 143, 1)"}, {at: 1.633333, value: "rgba(181, 183, 194, 1)"}, {at: 1.65, value: "rgba(217, 217, 226, 1)"}, {at: 1.666667, value: "rgba(234, 234, 242, 1)"}, {at: 1.683333, value: "rgba(243, 242, 249, 1)"}, {at: 1.7, value: "rgba(246, 245, 253, 1)"}, {at: 1.716667, value: "rgba(248, 247, 254, 1)"}, {at: 1.733333, value: "rgba(249, 248, 255, 1)"}, {at: 12.483333, value: "rgba(249, 248, 255, 1)"}]}
        strokeWidth={2}
        x={-12}
        y={-12}
      />
      <Draw id="icon-draw" in={[ref("p0"), ref("p1")]} />
      <Output id="icon-out" in={ref("icon-draw")} />
    </Layer>
  </Group>
);
