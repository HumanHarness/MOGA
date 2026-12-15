import Kiko from '../components/kiko.tsx';

export default (
  <Composition id="acceptance" width={1080} height={640} fps={30} duration={4} background="#eceef5">
    <Null id="drift" x={-55} y={0} />
    <Row id="line" x={540} y={320} gap={36}>
      <Rect id="label" w={[{at:0,value:140},{at:2,value:280}]} h={64} fill="#5669c8" radius={32} />
      <Rect id="seat" w={420} h={420} radius={210} fill="#ffffff" />
      <Rect id="end" w={120} h={64} radius={32} fill="#c7d2fc" />
    </Row>
    <Kiko id="kiko" blink={true} yaw={0} glasses={1} antenna={0.8}
      x={540} y={296} round={0.2} glassesColor="#5669c8" slotOf={ref("seat")} />
  </Composition>
);
