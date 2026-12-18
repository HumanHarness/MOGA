import Kiko from '../components/kiko.tsx';

export default (
  <Composition id="depth" background="#172047" width={1080} height={540} fps={30} duration={4}>
    <Rect id="halo" threeD x={520} y={260} z={-200} w={550} h={550} radius={275} fill="#4e5ba9" />
    <Rect id="sun" threeD x={520} y={265} z={-150} w={470} h={470} radius={235} fill="#a2b3ff" />
    <Kiko id="kiko" threeD x={510} y={263} scale={1.06} glasses={1} glassesColor="#4253ad" blink={true} antenna={0.9}
      yaw={[{at:0,value:-14},{at:1,value:16},{at:2,value:10},{at:4,value:-14}]} />
    <Null id="rig" x={540} y={270} rotateY={[{at:0,value:-10},{at:1,value:9}]} />
    <Camera id="orbit" parent="rig" x={0} y={0} z={1200} lens={1200} duration={1} />
    <Camera id="detail" x={525} y={252} z={1060} lens={1170} start={2} duration={2} />
    <Text id="caption" threeD={false} x={144} y={467} text="KIKO    /    03" size={25} color="#f4f6ff" />
    <Rect id="card" threeD x={828} y={256} z={85} w={204} h={284} radius={32} fill="#ffab70" rotate={8}
      rotateX={-12} rotateY={[{at:0,value:-28},{at:2,value:58},{at:4,value:-28}]} originZ={-76} scaleZ={1.25} />
  </Composition>
);
