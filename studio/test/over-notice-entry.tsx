// A test-only entry: the app, plus F6 and F7, which show the notices live sync gives when an offline edit overwrote a
// newer value (F6, on the copy that came back) or had its own overwritten (F7, on the other device). For pictures.
import { keymap } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { tell } from '../store';
import '../App';

keymap.bind(
  {
    f6: () => tell(tr('cloud.live_overwrote', { n: 3, by: 'Desk' }), { label: tr('cloud.live_over_theirs_back'), run: () => {} }),
    f7: () => tell(tr('cloud.live_overwritten', { n: 3, by: 'Laptop' }), { label: tr('cloud.live_over_mine_back'), run: () => {} }),
  },
  { when: 'always' },
);
