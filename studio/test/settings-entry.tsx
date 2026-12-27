// A test-only entry: the app, plus F6, which reads the open project's details again as an edit from anywhere does, so
// what follows them is drawn again while a test holds a press on it (settings, call-chips, compare-edits), and F7, after which the
// project has a newer version.
import { keymap } from 'nsh';
import { info, versions } from '../store';
import '../App';

keymap.bind(
  {
    f6: () => info.set({ ...info()! }),
    f7: () => versions.set([{ ...versions()[0]!, id: `${versions()[0]!.id}-later` }, ...versions()]),
  },
  { when: 'always' },
);
