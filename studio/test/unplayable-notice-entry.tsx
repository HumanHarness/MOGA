// The preview's notices for what the browser cannot play (features/stage-page.ts `unplayable`): a clip it cannot
// decode (F5) and an `<Html>` page it cannot draw (F6) or draws without a file (F8), in English or, after F7, Chinese, over a stage-sized area, as the Studio's snackbar shows them.
import { keymap, mount, View } from 'nsh';
import { setLocale } from 'nsh/i18n';
import { processorDraws } from '../features/processor-notice';
import { Snackbar } from '../features/snackbar';
import { unplayable } from '../features/stage-page';

setLocale('en');
keymap.bind(
  {
    f5: () => void unplayable({ type: 'unplayable', src: 'media/phone-hevc.mov', message: 'HEVC: no decoder' }),
    f6: () => void unplayable({ type: 'unplayable', src: 'page.html', html: true }),
    f8: () => void unplayable({ type: 'unplayable', src: 'pages/card.html', message: 'x', html: true, missing: ['media/logo.png', 'pages/card.css'] }),
    // no graphics card: the processor draws (features/processor-notice.ts)
    f9: () => processorDraws('llvmpipe'),
    // in Chinese
    f7: () => setLocale('zh-CN'),
  },
  { when: 'always' },
);
mount(() => (
  <View class="flex-1 bg-surface-container">
    <View class="m-(--space-6) flex-1 rounded-(--radius-lg) bg-black" />
    <Snackbar />
  </View>
));
