// A picture and clips, decoded on the web by the engine worker's driver (runtime/engine-media.ts: mediabunny and
// WebCodecs, the frames handed in as NV12) and natively by this platform's backend: CI draws both and compares them.
// The clips are made by CI (ffmpeg testsrc2), not kept in the repository: media/testsrc.webm (VP9, untagged) and
// media/phone.mp4 (H.264, BT.709, stored on its side with a display rotation, as a phone records upright video).
export default (
  <Composition id="webcodecs" width={1280} height={720} fps={30} duration={2} background="#f8f6fc">
    <Image id="picture" src="media/picture.png" x={230} y={360} w={360} h={360} fit="cover" radius={32} />
    <Video id="clip" src="media/testsrc.webm" x={700} y={360} w={480} h={270} radius={24} />
    <Video id="phone" src="media/phone.mp4" x={1120} y={360} w={200} h={356} radius={24} />
  </Composition>
);
