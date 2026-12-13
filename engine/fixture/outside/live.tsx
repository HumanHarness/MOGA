// The live preview's fixture (moga-play --outside cef): pages.tsx's four pages at 1080p, each 960 × 540, played in
// real time. docs/decisions/gpu-engine.md (Browser content) has what it measured.
export default (
  <Composition id="live" width={1920} height={1080} fps={30} duration={2} background="#000000">
    <Html
      id="params"
      x={480}
      y={270}
      w={960}
      h={540}
      src="params.html"
      param:color={[
        { at: 0, value: '#ff0000' },
        { at: 2, value: '#0000ff' },
      ]}
      param:size={(t) => 40 + t * 60}
      param:label="Hi"
    />
    <Html id="promise" x={1440} y={270} w={960} h={540} src="promise.html" />
    <Html id="seek" x={480} y={810} w={960} h={540} src="seek.html" />
    <Html id="video" x={1440} y={810} w={960} h={540} src="video.html" />
  </Composition>
);
