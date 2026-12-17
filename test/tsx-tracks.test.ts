// A track composition read on the Studio's side (docs/decisions/tsx-format.md, track compositions): a clip on a track has
// its own time, as it would straight in the composition, and a track's switches decide what is heard.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tsxSounds } from '../core/tsx-sounds.ts';
import { findElement } from '../core/tsx-attr.ts';
import { windowOf } from '../core/tsx-time.ts';
import { parseTsx } from '../ops/tsx-parse.ts';

const film = (music = '', voice = '') =>
  parseTsx(`export default (
  <Composition id="vlog" timeline="tracks" width={1280} height={720} fps={30} duration={10}>
    <Track id="main">
      <Video id="a1" src="media/take1.mp4" start={0} duration={4} offset={0} />
      <Video id="a2" src="media/take1.mp4" start={4} duration={6} offset={5} />
    </Track>
    <Track id="music"${music}>
      <Audio id="bgm" src="media/music.mp3" start={1} duration={9} volume={0.3} />
    </Track>
    <Track id="voice"${voice}>
      <Audio id="vo" src="media/vo.wav" start={2} duration={3} />
    </Track>
  </Composition>
);`);

test('a clip on a track keeps its own time, and the track spans its clips', () => {
  const tree = film();
  const at = (id: string) => {
    const f = findElement(tree, id);
    if ('why' in f) throw new Error(f.why);
    const w = windowOf(tree, f.path);
    if ('why' in w) throw new Error(w.why);
    return [w.start, w.end];
  };
  assert.deepEqual(at('a2'), [4, 10]);
  assert.deepEqual(at('vo'), [2, 5]);
  assert.deepEqual(at('voice'), [2, 5]);
});

test("a track's switches decide which of its clips are heard", () => {
  const heard = (music = '', voice = '') => tsxSounds(film(music, voice)).map((s) => s.id);
  assert.deepEqual(heard(), ['a1', 'a2', 'bgm', 'vo']);
  assert.deepEqual(heard(' muted={true}'), ['a1', 'a2', 'vo']);
  assert.deepEqual(heard('', ' off={true}'), ['a1', 'a2', 'bgm']);
  assert.deepEqual(heard('', ' solo={true}'), ['vo']);
  assert.deepEqual(heard(' locked={true} sync={false}'), ['a1', 'a2', 'bgm', 'vo']);
});
