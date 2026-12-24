// One of every kind of element a tab can show alone (docs/decisions/studio.md#only-compositions-open): a picture, a video
// with its own sound, a sound, a layer of nodes, a component, a page, a composition placed here, words, a grade, a
// camera and a null. test/placed-edits-monkey.test.ts edits them, studio/test/tsx-kinds.test.tsx opens them.
import Badge from './parts/badge.tsx';
import Intro from './intro.tsx';

export default (
  <Composition id="kinds" background="#f8f6fc" duration={6} fps={30} height={720} width={1280}>
    <Null id="rhythm" x={0} y={0} />
    <Image id="cover" fit="cover" h={240} src="media/picture.png" w={240} x={180} y={160} />
    <Video
      id="closeup"
      duration={4}
      h={180}
      src="media/clip.mp4"
      start={1}
      volume={[{at: 0, value: 0.2}, {at: 2, value: 1}]}
      w={320}
      x={520}
      y={160}
    />
    <Audio id="music" duration={6} src="media/music.mp3" start={0} volume={0.6} />
    <Layer id="meter" x={860} y={160}>
      <Rect id="bar" fill="#2a3a6a" h={180} radius={30} w={60} />
      <Draw id="meter-draw" in={[ref('bar')]} />
      <Output id="meter-out" in={ref('meter-draw')} />
    </Layer>
    <Badge id="nameplate" color="#c94f6d" label="Ada" size={70} x={1100} y={160} />
    <Html id="spinner" h={180} src="pages/spinner.html" w={320} x={220} y={460} />
    <Intro id="intro-02" duration={3} scale={0.35} start={0} x={640} y={460} />
    <Text id="title" color="#1f2a4f" size={110} text="Kinds" x={1000} y={460} />
    <Grade id="warm" duration={3} start={1} temperature={0.4} />
    <Camera id="main" lens={1200} x={640} y={360} z={1200} />
  </Composition>
);
