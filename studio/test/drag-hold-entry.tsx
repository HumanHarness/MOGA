// A test-only entry: the app, plus F8, which asks for a piece of background work at once (as a bake does, rushWhile)
// that says when it ran. drag-hold.test.tsx drags a panel's edge and checks it waits for the drag to end.
import { keymap } from 'nsh';
import { later, rushWhile } from '../background';
import { tell } from '../store';
import '../App';

let asked = false;
rushWhile(() => asked);
keymap.bind(
  {
    f8: () => {
      asked = true;
      later({ run: async () => tell('background ran') });
    },
  },
  { when: 'always' },
);
