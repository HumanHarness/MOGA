export default (
  // Pictures and clips: an image fitted into its box, a video whose frame follows time.
  <Composition id="media" background="#f8f6fc" duration={4} fps={30} height={720} width={1280}>
    <Image id="picture" fit="cover" h={480} radius={40} src="media/picture.png" w={480} x={340} y={360} />
    <Video
      id="clip"
      h={315}
      radius={24}
      rotate={(t) => 3 * sin(t * 2)}
      src="media/clip.mp4"
      start={0}
      stroke="#1f2a4f"
      strokeWidth={6}
      time={(t) => 1 + max(0, t - 0.5)}
      w={560}
      x={940}
      y={360}
    />
  </Composition>
);
