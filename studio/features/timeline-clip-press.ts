// Share ownership between group, clip and trim responders in one window.
import { cleanup, type GestureResponderEvent } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { bind, perScope } from '../scope';
import { tell } from '../store';
import { held } from './held-stage';
import type { Half } from './timeline-halves';
import { timelinePresses } from './timeline-press';

const presses = perScope(timelinePresses);

export function clipPress(handlers: {
  grant(e: GestureResponderEvent, half?: Half): void;
  move(e: GestureResponderEvent): void;
  release(): void;
  terminate(): void;
}) {
  const press = presses()(handlers);
  cleanup(
    bind(() => {
      // Its lane is drawn anew once its row changed, by this window's own last move too: the drag under way ends there,
      // as one worked out on a clip that is no longer so, and is said, not dropped in silence.
      const dragged = held().holding();
      if (press.dispose() && dragged) tell(tr('error.timeline_changed'));
    }),
  );
  return press;
}
