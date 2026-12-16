// A text along a path (#1731): <Text path={ref(…)}> lays its glyphs along a Path in its <Layer>, each turned to it,
// from `pathOffset` (a share of the path's length; a closed path loops). Here a title turns round a ring, a line rides
// a wave, and a <Units> reads each character of a text on an arc to bob it on its own.
export default (
  <Composition id="text-on-path" width={1280} height={720} fps={30} duration={4} background="#101018">
    <Layer id="ring">
      <Ellipse id="ring-path" x={330} y={360} w={420} h={420} />
      <Ellipse id="ring-line" x={330} y={360} w={400} h={400} stroke="#3a3a55" strokeWidth={2} />
      <Text
        id="ring-text"
        path={ref('ring-path')}
        pathOffset={(t) => t / 4}
        text="AROUND AND AROUND · AROUND AND AROUND ·"
        size={34}
        weight={700}
        color="#f5c26b"
        font="Fixture Face"
      />
      <Draw id="ring-draw" in={[ref('ring-line'), ref('ring-text')]} />
      <Output id="ring-out" in={ref('ring-draw')} />
    </Layer>
    <Layer id="wave">
      <Path id="wave-path" d={`M 640 200 C 760 ${100 + 60 * sin(t * 3)} 900 ${300 - 60 * sin(t * 3)} 1220 200`} />
      <Text id="wave-text" path={ref('wave-path')} pathOffset={0.5} text="riding the wave" size={44} color="#7fd1ff" font="Fixture Face" />
      <Draw id="wave-draw" in={[ref('wave-text')]} />
      <Output id="wave-out" in={ref('wave-draw')} />
    </Layer>
    <Layer id="arc">
      <Path id="arc-path" d="M 700 600 Q 930 380 1160 600" />
      <Text id="arc-text" path={ref('arc-path')} pathOffset={0.5} text="one by one" size={56} weight={800} color="#ff4fd8" font="Fixture Face" />
      <Text id="arc-char" y={(t, p) => -18 * abs(sin(t * 4 - p.i * 0.7))} color={(t, p) => hsl(300 + p.u * 60, 0.9, 0.65)} />
      <Units id="arc-units" of={ref('arc-text')} split="chars" in={[ref('arc-char')]} />
      <Draw id="arc-draw" in={[ref('arc-units')]} />
      <Output id="arc-out" in={ref('arc-draw')} />
    </Layer>
  </Composition>
);
