// Share ownership between group, clip and trim responders in one window.
import { cleanup, type GestureResponderEvent } from 'nsh';
import { bind, perScope } from '../scope';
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
  cleanup(bind(press.dispose));
  return press;
}
