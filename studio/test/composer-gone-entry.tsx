// A test-only entry (composer-gone.test.tsx): the app, plus F6, which changes what is typed and puts another panel in
// front of the conversation at once, so the composer has gone when its editor says what changed.
import { keymap } from 'nsh';
import { open } from '../panels';
import { draftRefs } from '../store';
import '../App';

keymap.bind({
  f6: () => {
    draftRefs.set([{ kind: 'composition', id: 'teaser', name: 'teaser' }]);
    // once the composer has taken it in, still in this turn
    void Promise.resolve().then(() => open('library'));
  },
});
