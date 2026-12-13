// A frame a person drew around boxes in a layer's graph (graph-view.tsx; graph-view.md): kept in graph.json only, written
// with place_nodes frame edits, each once as it is let go.
import { signal, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { Frame } from '../../core/node-places.ts';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { scoped } from '../scope';
import { IconButton } from '../ui/button';
import { dragCursor } from '../ui/cursors';
import { TextField } from '../ui/field';
import { Icon } from '../ui/icon';
import { movedTo } from './graph-gesture';
import { drag, gestureNow, type ViewCtl } from './graph-surface';
import { unplaced } from './held-graph';
import { placeTsx } from './tsx-open';

/** A frame's title band, held to move it, and its corner, held to size it. */
export const FRAME_HEAD = 40;
const CORNER = 18;

/** Frames held: drawn where the hand has them, by layer/id, until the write that puts them there has answered. */
export const frameDrafts = scoped<Record<string, Frame & { dx: number; dy: number }>>({});

/** A frame a person drew: its title band held moves it with the boxes in it, its corner held sizes it, its title is
 * renamed where it is written, and × deletes it (the boxes stay). Each written once, as it is let go. */
export function FrameView(props: { frame: Frame & { dx: number; dy: number }; layer: TsxEl; ctl: ViewCtl }) {
  const f = () => props.frame;
  const key = () => `${props.layer.id}/${f().id}`;
  const title = signal(f().title);
  const forget = () =>
    frameDrafts.update((x) => {
      const { [key()]: _, ...rest } = x;
      return rest;
    });
  /** Written, then drawn from the places that write answers (the draft until then, so the frame never jumps back). */
  const write = (edit: Parameters<typeof placeTsx>[1]) => void placeTsx(props.layer.id, { at: unplaced(props.layer), ...edit }).finally(forget);
  let f0: Frame = f();
  const move = drag(props.ctl, 'framing', {
    start: () => (f0 = { ...f(), x: f().x - f().dx, y: f().y - f().dy }),
    near: () => ({ x: f0.x + 60, y: f0.y + FRAME_HEAD / 2 }),
    move: (d) => {
      const to = movedTo(f0, d.x, d.y);
      frameDrafts.update((x) => ({ ...x, [key()]: { ...f0, x: to.x, y: to.y, dx: to.x - f0.x, dy: to.y - f0.y } }));
    },
    end: (moved) => {
      const d = frameDrafts()[key()];
      if (moved && d && (d.dx || d.dy)) write({ frame: { move: f0.id, dx: d.dx, dy: d.dy } });
      else forget();
    },
    cancel: forget,
  });
  const size = drag(props.ctl, 'framing', {
    start: () => (f0 = { ...f() }),
    near: () => ({ x: f0.x + f0.w, y: f0.y + f0.h }),
    move: (d) =>
      frameDrafts.update((x) => ({ ...x, [key()]: { ...f0, w: Math.max(80, Math.round(f0.w + d.x)), h: Math.max(60, Math.round(f0.h + d.y)), dx: 0, dy: 0 } })),
    end: (moved) => {
      const d = frameDrafts()[key()];
      if (moved && d && (d.w !== f0.w || d.h !== f0.h)) write({ frame: { resize: f0.id, w: d.w, h: d.h } });
      else forget();
    },
    cancel: forget,
  });
  const rename = () => {
    const t = title().trim();
    if (t && t !== f().title) write({ frame: { rename: f().id, title: t } });
  };
  return (
    <View
      class="absolute rounded-(--radius-xl) bg-secondary-container/40"
      style={{ left: f().x, top: f().y, width: f().w, height: f().h, pointerEvents: 'box-none' }}
      testID={`graph-frame-${f().id}`}
    >
      <View class="flex-row items-center gap-(--space-1) pr-(--space-1)" style={{ height: FRAME_HEAD }}>
        <View
          {...move.props}
          class="h-full justify-center px-(--space-2)"
          style={{ cursor: dragCursor(gestureNow() === 'framing') }}
          accessibilityLabel={tr('graph.frame_move', { title: f().title })}
          testID={`graph-frame-move-${f().id}`}
        >
          <Icon name="grip-vertical" size={14} tone="muted-foreground" />
        </View>
        <View class="min-w-0 flex-1">
          <TextField
            bare
            value={title()}
            onChange={(v) => title.set(v)}
            onSubmit={rename}
            onBlur={rename}
            label={tr('graph.frame_name')}
            testID={`graph-frame-title-${f().id}`}
          />
        </View>
        <IconButton
          size="sm"
          icon="x"
          label={tr('graph.frame_remove', { title: f().title })}
          onPress={() => write({ frame: { remove: f().id } })}
          testID={`graph-frame-remove-${f().id}`}
        />
      </View>
      <View
        {...size.props}
        class="absolute rounded-(--radius-sm)"
        style={{ right: 0, bottom: 0, width: CORNER, height: CORNER, cursor: 'nwse-resize' }}
        accessibilityLabel={tr('graph.frame_size', { title: f().title })}
        testID={`graph-frame-size-${f().id}`}
      >
        <View class="absolute rounded-(--radius-full) bg-muted-foreground" style={{ right: 5, bottom: 5, width: 6, height: 6 }} />
      </View>
    </View>
  );
}
