// Open a fix awaiting a verdict in the composition this window shows.
import { keymap } from 'nsh';
import { rpc } from '../api';
import { noteFocused } from '../features/feedback';
import { here } from '../scope';
import { refresh, shownComposition } from '../store';
import '../App';

keymap.bind(
  {
    f6: async () => {
      const w = here();
      const at = { composition: shownComposition() };
      const note = await rpc('add_note', { ...at, t: 4.8, text: '标题再往上移一点' }, w);
      await rpc('resolve_note', { ...at, id: note.id, resolution: '标题已上移' }, w);
      await w.run(refresh);
      w.run(() => noteFocused.set(note.id));
    },
  },
  { when: 'always' },
);
