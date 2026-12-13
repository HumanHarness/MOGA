// The page contract's fixture (docs/decisions/html-pages.md), four pages in a 640 × 360 grid, 0–2 s at 30 fps:
// parameters as CSS variables and through moga.onFrame, keyed (top left); a promise from onFrame (top right);
// window.seek (bottom left); a video (bottom right). engine/tests/outside_cef.rs reads its frames.
export default (
  <Composition id="pages" width={640} height={360} fps={30} duration={2} background="#000000">
    <Html
      id="params"
      x={160}
      y={90}
      w={320}
      h={180}
      src="params.html"
      param:color={[
        { at: 0, value: '#ff0000' },
        { at: 2, value: '#0000ff' },
      ]}
      param:size={(t) => 40 + t * 60}
      param:label="Hi"
    />
    <Html id="promise" x={480} y={90} w={320} h={180} src="promise.html" />
    <Html id="seek" x={160} y={270} w={320} h={180} src="seek.html" />
    <Html id="video" x={480} y={270} w={320} h={180} src="video.html" />
  </Composition>
);
