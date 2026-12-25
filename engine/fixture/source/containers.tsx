import ContainersMultiply from './containers/multiply.tsx';
import ContainersScreen from './containers/screen.tsx';
import ContainersReveal from './containers/reveal.tsx';

export default (
  // Containers: a group's own time range, blend modes, and a mask (its first child).
  <Composition id="containers" background="#f8f6fc" duration={4} fps={30} height={720} width={1280}>
    <Rect id="band" fill="#4d5d8f" h={240} w={1280} x={640} y={360} />
    <ContainersMultiply id="multiply" x={260} y={360} />
    <ContainersScreen id="screen" x={640} y={360} />
    <ContainersReveal id="reveal" x={1020} y={360} />
    <Layer id="late" duration={2} speed={2} start={1} x={640} y={620}>
      <Text id="clock" color="#1f2a4f" size={36} text="shown from 1 s to 3 s" />
      <Rect id="bar" fill="#1f2a4f" h={10} w={(t) => t * 100} y={40} />
      <Draw id="draw" in={[ref('clock'), ref('bar')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
  </Composition>
);
