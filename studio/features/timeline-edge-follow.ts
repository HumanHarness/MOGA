// Playhead-follows-edge-trim on the timeline panel: off by default in both layer and track compositions, toggled by
// clicking the timeline panel header button or tapping its shortcut, and temporarily inverted while holding the
// shortcut (including mid-drag). Pure rules live in edge-follow-state.ts.
import { signal, untracked, type KeyEvent } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { keysAt, keysHere, scopesNow, scopesOfAction } from '../key-store';
import { here, type Win } from '../scope';
import { playhead, tell } from '../store';
import { createEdgeFollowController, type EdgeSide } from './edge-follow-state.ts';
import { edgeFollow, setParamsView } from './params';

/** Whether the edge-follow shortcut key is currently held down to temporarily invert `edgeFollow`. */
export const edgeFollowHeld = signal(false);

/** Effective state now: inverted while the shortcut key is held. Reactive for the timeline panel header button. */
export const edgeFollowNow = () => (edgeFollowHeld() ? !edgeFollow() : edgeFollow());

let dragScope: Win | null = null;

const activeKeystroke = () => {
  const has = scopesOfAction('edge-follow');
  const s = scopesNow().find((x) => has.includes(x)) ?? has[0];
  return s ? keysAt(s, 'edge-follow') : '';
};

const controller = createEdgeFollowController({
  getSaved: () => untracked(edgeFollow),
  setSaved: (on) => setParamsView({ edgeFollow: on }),
  onHeldChange: (h) => edgeFollowHeld.set(h),
  onTapToggle: (on) => tell(on ? tr('timeline.edge_follow_said_on') : tr('timeline.edge_follow_said_off')),
  readPlayhead: () => (dragScope ? dragScope.run(() => untracked(playhead)) : untracked(playhead)),
  setPlayhead: (t) => {
    if (dragScope) dragScope.run(() => playhead.set(t));
    else playhead.set(t);
  },
});

/** Clicking the header button toggles the saved preference directly. */
export const toggleEdgeFollow = () => controller.toggle();

/** Shortcut pressed down (bound by shortcuts.ts / track-actions.ts). */
export const edgeFollowKeyDown = () => controller.keyDown(activeKeystroke());

/** Key released on a window or web document. */
export const edgeFollowKeyUp = (e: Pick<KeyEvent, 'key' | 'code'> & { cancelled?: boolean }) => controller.keyUp(e);

/** Window focus lost or deactivated: release any temporary hold without toggling the saved preference. */
export const cancelEdgeFollowHold = () => controller.cancelHold();

/** Called when a clip or layer edge grip starts dragging. */
export function startEdgeFollowDrag(info: { edge: EdgeSide; to: number; fps: number; restoreAt: number }) {
  dragScope = here();
  controller.startDrag(info);
}

/** Called as a clip or layer edge moves while held (held-timing.ts). */
export function moveEdgeFollowDrag(edge: EdgeSide, to: number, fps: number) {
  controller.moveDrag(edge, to, fps);
}

/** Called when an edge drag finishes or cancels: restores playhead only when edge follow moved it. */
export function endEdgeFollowDrag() {
  controller.endDrag();
  dragScope = null;
}

/** Tooltip text for the header toggle button: current action plus the tap/hold shortcut hint. */
export function edgeFollowHint(): string {
  const label = edgeFollowNow() ? tr('timeline.edge_follow_off') : tr('timeline.edge_follow_on');
  const keys = keysHere('edge-follow');
  if (!keys) return `${label}\n${tr('timeline.key_unset', { where: `${tr('rail.settings')} › ${tr('settings.section.keys')}` })}`;
  return `${label}\n${tr('timeline.edge_follow_key', { keys })}`;
}

// On the web target, focus may sit on document.body where view-level onKeyUp does not bubble; listen on window too.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('keyup', (e) => {
    controller.keyUp({ key: e.key, code: e.code });
  });
  window.addEventListener('blur', () => {
    controller.cancelHold();
  });
}
