export default () => (
  <Group id="root">
    <Rect id="particles-ground" duration={4.4} fill="#faf8fe" h={1080} w={1920} x={960} y={540} />
    <Group id="particles-world">
      <Text
        id="particles-title"
        align="center"
        color="{md.sys.color.on-surface}"
        duration={4.4}
        size={48}
        text="rAF + physics, clock"
        weight={700}
        x={960}
        y={110}
      />
      <Html id="burst" duration={4.4} h={800} src="pages/code-burst/index.html" w={1600} x={960} y={560} />
    </Group>
  </Group>
);
