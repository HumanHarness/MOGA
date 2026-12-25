export default () => (
  <Group id="root">
    <Rect id="dots-ground" duration={3} fill="#faf8fe" h={1080} w={1920} x={960} y={540} />
    <Group id="dots-world">
      <Text
        id="dots-title"
        align="center"
        color="{md.sys.color.on-surface}"
        duration={3}
        size={48}
        text="CSS animation, adapter"
        weight={700}
        x={960}
        y={110}
      />
      <Html id="dots-dots" duration={3} h={800} src="pages/code-dots-dots/index.html" w={1600} x={960} y={560} />
    </Group>
  </Group>
);
