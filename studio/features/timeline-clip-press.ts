// Share ownership between group, clip and trim responders in one window.
import { cleanup, keymap, type GestureResponderEvent, untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { bind, perScope } from '../scope';
import { tell } from '../store';
import { held } from './held-stage';
import type { Half } from './timeline-halves';
import { timelinePresses } from './timeline-press';
import { rows } from './timeline-rows';

const presses = perScope(timelinePresses);

export function clipPress(handlers: {
  grant(e: GestureResponderEvent, half?: Half): void;
  move(e: GestureResponderEvent): void;
  release(): void;
  terminate(): void;
}) {
  let pressedOn: unknown;
  // Escape while held gives the press up as a hand taken away does: nothing written, the later release ignored (#2451)
  let unbind: (() => void) | null = null;
  const off = () => {
    unbind?.();
    unbind = null;
  };
  const press = presses()({
    grant: (...a: Parameters<typeof handlers.grant>) => {
      pressedOn = untracked(rows);
      off();
      unbind = keymap.bind('escape', () => press.terminate(), { when: 'always', overFocused: true });
      handlers.grant(...a);
    },
    move: handlers.move,
    release: () => (off(), handlers.release()),
    terminate: () => (off(), handlers.terminate()),
  });
  cleanup(
    bind(() => {
      // A clip is kept while its row has it (timeline-lane.tsx), so this runs when it is gone from there (moved to
      // another track, taken out elsewhere) or the panel closes: the drag under way ends, as one worked out on a clip
      // that is no longer so, and is said, not dropped in silence. A panel closed under the hand has the rows it was
      // pressed on, and says nothing.
      const dragged = held().holding();
      if (press.dispose() && dragged && untracked(rows) !== pressedOn) tell(tr('error.timeline_changed'));
    }),
  );
  return press;
}
