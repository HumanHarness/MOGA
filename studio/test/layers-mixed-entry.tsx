// A test-only entry: the app, plus F6, which opens compositions/subs (scripts/studio-seed.ts --subtitles) in a TSX tab;
// F7, which picks its three lines together (as ⇧ or ⌘ on their rows does: the web target holds no key); F8, which gives its second line another look (a larger size, another colour); and F9, which puts that look back, so
// the project shared with other runs ends as it began. layers-mixed.test.tsx picks the three lines together.
import { keymap } from 'nsh';
import { openTab } from '../store';
import { editTsx } from '../features/tsx-open';
import { layersPick } from '../features/tsx-pick';
import { pickTsx } from '../features/tsx-picked';
import '../App';

const look = (size: string, color: string) =>
  void editTsx({
    sets: [
      { element: 'line2', attr: 'size', value: size },
      { element: 'line2', attr: 'color', value: color },
    ],
  });

keymap.bind(
  {
    f6: () => openTab({ kind: 'tsx', name: 'compositions/subs.tsx' }),
    f7: () => pickTsx(layersPick(['line1', 'line2', 'line3'])),
    f8: () => look('{80}', '"{md.sys.color.primary}"'),
    f9: () => look('{64}', '"{md.sys.color.on-surface}"'),
  },
  { when: 'always' },
);
