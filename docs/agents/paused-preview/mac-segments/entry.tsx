import { keymap } from 'nsh';
import { playing, playhead, closeTab, openTab, tabs } from '../store';
import { here } from '../scope';
import '../App';
const mark = (s: string) => console.log('MARK ' + performance.now() + ' ' + Date.now() + ' ' + s);
// f6: play from 0, then pause / resume at 2, 3 … 10 s. f7: close the tab, 1.5 s later open it again.
keymap.bind(
  {
    f6: () => {
      const win = here();
      const step = (s: string, on: boolean) => {
        mark(s);
        playing.set(on);
      };
      step('play', true);
      let at = 2000;
      for (let k = 2; k <= 10; k++) {
        const p = at,
          kk = k;
        setTimeout(
          () =>
            win.run(() => {
              step('pause' + kk, false);
              playhead.set(kk);
            }),
          p,
        );
        setTimeout(() => win.run(() => step('resume' + kk, true)), p + 1200);
        at = p + 1200 + 1000;
      }
      setTimeout(() => win.run(() => step('stop', false)), at);
    },
    f7: () => {
      const win = here();
      const t = tabs()[0]!;
      mark('close');
      closeTab(0);
      setTimeout(
        () =>
          win.run(() => {
            mark('reopen');
            openTab(t as any);
          }),
        1500,
      );
    },
  },
  { when: 'always' },
);
