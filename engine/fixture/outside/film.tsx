// The outside renderer's fixture: a page drawn live by an offscreen browser (moga-gpu --outside cef), over a card.
export default (
  <Composition id="outside" width={1280} height={720} fps={30} duration={2} background="#202020">
    <Rect id="card" x={640} y={360} w={1200} h={640} radius={24} fill="#2b2f45" />
    <Html id="page" x={640} y={360} w={1280} h={720} src="page.html" />
  </Composition>
);
