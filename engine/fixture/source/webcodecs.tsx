// A clip and a picture, decoded on the web by the engine worker's driver (runtime/engine-media.ts: mediabunny and
// WebCodecs, the frames handed in as NV12) and natively by this platform's backend: CI draws both and compares them.
// media/testsrc.webm is made by CI (ffmpeg testsrc2, VP9), not kept in the repository.
export default (
  <Composition id="webcodecs" width={1280} height={720} fps={30} duration={2} background="#f8f6fc">
    <Image id="picture" src="media/picture.png" x={340} y={360} w={480} h={480} fit="cover" radius={40} />
    <Video id="clip" src="media/testsrc.webm" x={940} y={360} w={560} h={315} radius={24} />
  </Composition>
);
