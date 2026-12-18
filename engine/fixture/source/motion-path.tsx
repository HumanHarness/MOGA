export default (
  <Composition id="r" width={640} height={360} fps={30} duration={3} background="#000">
    <Path id="route" d="M20 180 Q120 0 600 180" stroke="#888" strokeWidth={4} />
    <Rect
      id="box"
      w={32}
      h={32}
      fill="#fff"
      motionPath={ref('route')}
      motionProgress={[
        { at: 0, value: 0 },
        { at: 2, value: 1, ease: 'linear' },
      ]}
    />
  </Composition>
);
