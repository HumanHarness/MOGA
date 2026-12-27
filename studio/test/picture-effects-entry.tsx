// A test-only entry: the app, plus F6, which writes a composition of a video and an image, one over the other, and a
// sound, and opens it. picture-effects.test.tsx puts effects on them.
import { keymap } from 'nsh';
import { op } from '../api';
import { openTab } from '../store';
import '../App';

const SOURCE = `export default (
  <Composition id="picture-shot" width={1280} height={720} fps={30} duration={4} background="{md.sys.color.surface}">
    <Video id="street" src="media/street.mp4" x={400} y={360} w={640} h={420} radius={24} />
    <Image id="coffee" src="media/coffee.webp" x={940} y={360} w={420} h={420} radius={24} />
    <Audio id="music" src="media/music.mp3" />
  </Composition>
);`;

keymap.bind(
  { f6: () => void op('put_composition', { name: 'picture-shot', tsx: SOURCE }).then(() => openTab({ kind: 'tsx', name: 'compositions/picture-shot.tsx' })) },
  { when: 'always' },
);
