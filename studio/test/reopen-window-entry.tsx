// A test-only entry (reopen-window.test.tsx): the app, plus F6, which takes the project named in the first window's
// storage out of its own window as moving its folder does (that window asks, so it stays, on the start screen), and F7,
// which opens it again.
import { keymap, untracked } from 'nsh';
import { closeWindowsOn } from '../features/close-project';
import { scopes } from '../scope';
import { openProject, projectOf } from '../windows';
import '../App';

const own = () => untracked(scopes).find((s) => s.win !== 'main')!;
let id = '';
keymap.bind(
  {
    f6: () => {
      id = projectOf(own());
      own().run(() => closeWindowsOn(id));
    },
    f7: () => void openProject(id),
  },
  { when: 'always' },
);
