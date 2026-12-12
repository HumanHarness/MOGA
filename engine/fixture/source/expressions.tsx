// Expressions, tier 1 (docs/decisions/tsx-expressions.md): one component, two instances; what it draws follows the
// strings each is given.
import Headline from './parts/headline.tsx';

export default (
  <Composition id="expressions" width={1280} height={720} fps={30} duration={3} background="{md.sys.color.surface}">
    <Headline id="en" x={360} y={360} title="A rather long title here" />
    <Headline id="zh" x={920} y={360} title="让它动起来" kicker="第一章" />
  </Composition>
);
