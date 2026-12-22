import Page from './webgl-page.tsx';

export default (
  <Composition id="webgl" width={320} height={200} fps={30} duration={0.1} background="#000000">
    <Page id="page" x={160} y={90} duration={0.1} />
  </Composition>
);
