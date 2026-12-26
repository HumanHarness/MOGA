export default (
  <Composition id="timed" duration={10} fps={30} height={1080} width={1920}>
    <Rect id="endcard" duration={3} fill="{md.sys.color.secondary}" h={400} start={0} w={800} />
    <Rect id="team" duration={4} fill="{md.sys.color.primary}" h={400} start={0} w={800} />
    <Rect id="intro" duration={3} fill="{md.sys.color.tertiary}" h={400} scale={1} w={800} x={960} y={540} />
  </Composition>
);
