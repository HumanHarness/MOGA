// Pictures and clips: an image fitted into its box, a video whose frame follows time.
export default (
  <Composition id="media" width={1280} height={720} fps={30} duration={4} background="#f8f6fc">
    <Image id="picture" src="media/picture.png" x={340} y={360} w={480} h={480} fit="cover" radius={40} />
    <Video
      id="clip"
      src="media/clip.mp4"
      x={940}
      y={360}
      w={560}
      h={315}
      radius={24}
      start={0.5}
      offset={1}
      stroke="#1f2a4f"
      strokeWidth={6}
      rotate={(t) => 3 * sin(t * 2)}
    />
  </Composition>
);
