import { cleanup, lifecycle, View, type ViewRef } from 'nsh';
import { focusedWindow } from 'nsh/desktop';
import { keysAt } from '../key-store';
import { here, perScope, scoped } from '../scope';
import { paletteOpen, playhead } from '../store';
import { settingsOpen } from './settings-open';
import { edgeFollowController } from './edge-follow-state';
import { edgeFollow, setParamsView } from './params';

const pressed = scoped<'key' | 'button' | null>(null);
export const followingEdge = () => edgeFollow() !== !!pressed();
export const edgePreview = perScope((w) =>
  edgeFollowController({
    saved: () => edgeFollow(),
    save: (on) => setParamsView({ edgeFollow: on }),
    held: (on) => pressed.of(w).set(on),
    read: () => playhead.of(w)(),
    seek: (time) => playhead.of(w).set(time),
  }),
);

export function pressEdgeFollow() {
  if (paletteOpen() || settingsOpen()) return;
  edgePreview().down(keysAt('all', 'edge-follow'), Date.now());
}

// NSH sends keymap commands once on key down, but only a focused view receives the matching release.
// Give the press a focus target even when the window had none. A floating panel shares its project's state.
export function EdgeFollowKey(props: { window: string }) {
  return (
    <If when={lifecycle() === 'active' && (focusedWindow()?.id ?? 'main') === props.window}>
      <ActiveEdgeFollowKey />
    </If>
  );
}

function ActiveEdgeFollowKey() {
  const w = here();
  const preview = edgePreview(w);
  cleanup(() => preview.blur());
  return (
    <If when={pressed() === 'key'}>
      <View
        class="absolute h-px w-px"
        focusable
        ref={(v: ViewRef) => v.focus()}
        onKeyUp={(e) => preview.up(e, Date.now())}
        onBlur={() => {
          if (pressed.of(w)() === 'key') preview.blur();
        }}
      />
    </If>
  );
}
