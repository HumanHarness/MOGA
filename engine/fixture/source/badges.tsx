// Components placed by static import: each instance gives the parameters the component declares.
import Badge from './parts/badge.tsx';

export default (
  <Composition id="badges" width={1280} height={720} fps={30} duration={4} background="#f8f6fc">
    <Badge id="a" x={260} y={320} size={70} color="#6b4f8a" label="steady" />
    <Badge
      id="b"
      x={640}
      y={320}
      size={[
        { at: 0, value: 40 },
        { at: 1.2, value: 100, spring: { bounce: 0.4, duration: 0.9 } },
      ]}
      spin={60}
      color="#c94f6d"
      label="keyed"
    />
    <Badge id="c" x={1020} y={320} size={(t) => 70 + 15 * sin(t * 3)} spin={-30} color="#3f8f6b" label="computed" />
  </Composition>
);
