// A group around boxes in a layer's graph (graph-view.tsx; graph-view.md "Groups in the TSX"): a `<Section title of>` in
// the TSX says what it holds and its title (write_tsx_nodes); where it sits and how big is graph.json's (place_nodes),
// each written once as it is let go. Moving it moves the boxes it holds (`of`) with it.
import { signal, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { Frame, FrameEdit } from '../../core/node-places.ts';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { scoped } from '../scope';
import { IconButton } from '../ui/button';
import { dragCursor } from '../ui/cursors';
import { TextField } from '../ui/field';
import { movedTo, newId } from './graph-gesture';
import { drag, gestureNow, type ViewCtl } from './graph-surface';
import { unplaced } from './held-graph';
import { layerGraph, placesFor, type GraphFrame } from './graph-model';
import { editTsx, placeTsx, tsxState } from './tsx-open';
import { pickedNode } from './tsx-pick';
import { tsxPick } from './tsx-picked';
import { Icon } from '../ui/icon';

/** A group's title chip: its height on screen, whatever the zoom, and the gap under it. */
export const FRAME_HEAD = 26;
const CHIP_GAP = 6;
/** A corner handle's size on screen. */
const CORNER = 12;
type Corner = 'nw' | 'ne' | 'sw' | 'se';
const CORNERS: Corner[] = ['nw', 'ne', 'sw', 'se'];

/** Frames held: drawn where the hand has them, by layer/id, until the write that puts them there has answered. */
export const frameDrafts = scoped<Record<string, GraphFrame & { dx: number; dy: number }>>({});
/** The group picked (layer/id): only it shows its corner handles, its name to edit and its ×. */
export const framePicked = scoped<string | null>(null);

/** A title cut in its middle to fit `room` points on screen (`ring …spark`), so both ends still say which it is. */
export function midEllipsis(t: string, room: number) {
  const w = (c: string) => (c.charCodeAt(0) > 0x2e80 ? 13 : 7);
  const all = [...t];
  if (all.reduce((n, c) => n + w(c), 0) <= room) return t;
  let a = 0;
  let b = all.length;
  let used = 13;
  let left = '';
  let right = '';
  while (a < b) {
    const c = a <= all.length - b ? all[a] : all[b - 1];
    if (used + w(c!) > room) break;
    used += w(c!);
    if (a <= all.length - b) left += all[a++];
    else right = all[--b] + right;
  }
  return `${left}…${right}`;
}

/** A group a person drew, as in FigJam: held by its title chip or anywhere empty inside it, it moves with the boxes in
 * it; pressed, it is picked, and then shows a handle at each corner to size it from, its name to edit and × to delete
 * it (the boxes stay). The chip stays the same size on screen at any zoom, so groups are found from far away. Each
 * change is written once, as it is let go. */
export function FrameView(props: {
  frame: GraphFrame & { dx: number; dy: number };
  layer: TsxEl;
  ctl: ViewCtl;
  /** under the boxes (its area), or over them (its title chip and corners) */
  part: 'under' | 'over';
  at: (id: string) => { x: number; y: number } | undefined;
}) {
  const f = () => props.frame;
  const key = () => `${props.layer.id}/${f().id}`;
  const picked = () => framePicked() === key();
  const z = () => props.ctl.zoom();
  const title = signal(f().title);
  const forget = () =>
    frameDrafts.update((x) => {
      const { [key()]: _, ...rest } = x;
      return rest;
    });
  /** Written, then drawn from the places that write answers (the draft until then, so the frame never jumps back). */
  const write = (edit: Parameters<typeof placeTsx>[1]) =>
    void placeTsx(props.layer.id, { at: { ...unplaced(props.layer), ...edit.at }, ...(edit.frame ? { frame: edit.frame } : {}) }).finally(forget);
  /** Where it sits and how big, written: added to graph.json the first time, resized (with its top left) after. */
  const geom = (g: Frame): FrameEdit => (f().placed ? { resize: g.id, w: g.w, h: g.h, x: g.x, y: g.y } : { add: { ...g, title: f().title } });
  let f0: GraphFrame = f();
  const move = drag(props.ctl, 'framing', {
    start: () => (f0 = { ...f(), x: f().x - f().dx, y: f().y - f().dy }),
    near: () => ({ x: f0.x + 60, y: f0.y + 20 }),
    move: (d) => {
      const to = movedTo(f0, d.x, d.y);
      frameDrafts.update((x) => ({ ...x, [key()]: { ...f0, x: to.x, y: to.y, dx: to.x - f0.x, dy: to.y - f0.y } }));
    },
    end: (moved) => {
      const d = frameDrafts()[key()];
      if (moved && d && (d.dx || d.dy)) {
        // the boxes it holds go with it: each at where it was plus the move, in the same write
        const at: Record<string, { x: number; y: number }> = {};
        for (const id of f0.of) {
          const p = props.at(id);
          if (p) at[id] = { x: p.x + d.dx, y: p.y + d.dy };
        }
        write({ at, frame: geom({ id: f0.id, title: f0.title, x: d.x, y: d.y, w: d.w, h: d.h }) });
      } else forget();
    },
    cancel: forget,
  });
  const size = (c: Corner) =>
    drag(props.ctl, 'framing', {
      start: () => (f0 = { ...f() }),
      near: () => ({ x: f0.x + (c[1] === 'e' ? f0.w : 0), y: f0.y + (c[0] === 's' ? f0.h : 0) }),
      move: (d) => {
        const w = Math.max(80, Math.round(c[1] === 'e' ? f0.w + d.x : f0.w - d.x));
        const h = Math.max(60, Math.round(c[0] === 's' ? f0.h + d.y : f0.h - d.y));
        const x = c[1] === 'e' ? f0.x : f0.x + f0.w - w;
        const y = c[0] === 's' ? f0.y : f0.y + f0.h - h;
        frameDrafts.update((all) => ({ ...all, [key()]: { ...f0, x, y, w, h, dx: 0, dy: 0 } }));
      },
      end: (moved) => {
        const d = frameDrafts()[key()];
        if (moved && d && (d.w !== f0.w || d.h !== f0.h)) write({ frame: geom({ id: f0.id, title: f0.title, x: d.x, y: d.y, w: d.w, h: d.h }) });
        else forget();
      },
      cancel: forget,
    });
  const sizes = Object.fromEntries(CORNERS.map((c) => [c, size(c)])) as Record<Corner, ReturnType<typeof size>>;
  const rename = () => {
    const t = title().trim();
    if (t && t !== f().title) void editTsx({ layer: props.layer.id, edit: { edit: 'value', node: f().id, attr: 'title', value: JSON.stringify(t) } });
  };
  const pickIt = () => {
    if (move.moved()) return;
    framePicked.set(key());
  };
  /** The chip sits above the group, or inside its top when there is no room above it in the view. */
  const chipTop = () => (f().y * z() >= FRAME_HEAD + CHIP_GAP ? -(FRAME_HEAD + CHIP_GAP) / z() : CHIP_GAP / z());
  // the chip and the corners lie over the boxes (a box above the group must not hide its title); the body under them
  if (props.part === 'over')
    return (
      <View class="absolute" style={{ left: f().x, top: f().y, width: f().w, height: f().h, pointerEvents: 'box-none' }}>
        <View
          {...move.props}
          onPress={pickIt}
          class={`absolute flex-row items-center gap-(--space-1) rounded-(--radius-sm) px-(--space-2) ${picked() ? 'bg-surface-container-highest' : 'bg-primary'}`}
          style={{ left: 0, top: chipTop(), height: FRAME_HEAD, maxWidth: f().w * z(), scale: 1 / z(), transformOrigin: 'top left' }}
          testID={`graph-frame-move-${f().id}`}
        >
          <Icon name="frame" size={14} tone={picked() ? 'muted-foreground' : 'primary-foreground'} />
          <If
            when={picked()}
            else={
              <Text
                class="text-(length:--type-label-medium) leading-(--type-label-medium-line) font-semibold text-primary-foreground"
                testID={`graph-frame-name-${f().id}`}
              >
                {midEllipsis(f().title, f().w * z() - 24)}
              </Text>
            }
          >
            <View style={{ width: Math.max(120, Math.min(260, f().w * z() - 48)) }}>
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
              onPress={() => void removeFrame(props.layer.id, f())}
              testID={`graph-frame-remove-${f().id}`}
            />
          </If>
        </View>
        <If when={picked()}>
          <Each of={CORNERS} key={(c: Corner) => c}>
            {(c: () => Corner) => (
              <View
                {...sizes[c()].props}
                class="absolute rounded-(--radius-xs) bg-primary"
                style={{
                  left: c()[1] === 'w' ? -CORNER / 2 / z() : undefined,
                  right: c()[1] === 'e' ? -CORNER / 2 / z() : undefined,
                  top: c()[0] === 'n' ? -CORNER / 2 / z() : undefined,
                  bottom: c()[0] === 's' ? -CORNER / 2 / z() : undefined,
                  width: CORNER / z(),
                  height: CORNER / z(),
                  cursor: c() === 'nw' || c() === 'se' ? 'nwse-resize' : 'nesw-resize',
                }}
                accessibilityLabel={tr('graph.frame_size', { title: f().title })}
                testID={`graph-frame-size-${c()}-${f().id}`}
              >
                <View class="absolute rounded-(--radius-xs) bg-background" style={{ left: 2 / z(), top: 2 / z(), right: 2 / z(), bottom: 2 / z() }} />
              </View>
            )}
          </Each>
        </If>
      </View>
    );
  return (
    <View
      {...move.props}
      onPress={pickIt}
      class={`absolute rounded-(--radius) ${picked() ? 'bg-secondary-container/60' : 'bg-secondary-container/40'}`}
      style={{ left: f().x, top: f().y, width: f().w, height: f().h, cursor: dragCursor(gestureNow() === 'framing') }}
      accessibilityLabel={tr('graph.frame_move', { title: f().title })}
      testID={`graph-frame-${f().id}${picked() ? '-picked' : ''}`}
    />
  );
}

/** A frame deleted: its `<Section>` out of the TSX, then its place out of graph.json (the boxes it held stay). */
export async function removeFrame(layer: string, f: GraphFrame) {
  framePicked.set(null);
  if (!(await editTsx({ layer, edit: { edit: 'delete', nodes: [f.id] } }))) return;
  if (f.placed) await placeTsx(layer, { frame: { remove: f.id } });
}

/** A frame drawn around the box picked (a `<Section>` holding it, written just above it in the TSX), or an empty one at
 * the top left of what is in view; then where it sits, so it is drawn where it was made. */
export async function addFrame(layer: TsxEl, ctl: ViewCtl) {
  const g = layerGraph(layer, placesFor(tsxState().places, layer.id));
  const id = newId(
    'section',
    layer.children.map((c) => c.id),
  );
  const b = g.boxes.find((x) => x.id === pickedNode(tsxPick()));
  const title = tr('graph.frame_title');
  const attrs: Record<string, string> = { title: JSON.stringify(title), of: b ? `{[ref(${JSON.stringify(b.id)})]}` : '{[]}' };
  framePicked.set(`${layer.id}/${id}`);
  if (!(await editTsx({ layer: layer.id, edit: { edit: 'add', node: { id, tag: 'Section', attrs } } }))) return;
  if (b) return;
  const fr: Frame = { id, x: ctl.pan().x / ctl.zoom() + 24, y: ctl.pan().y / ctl.zoom() + 24 + FRAME_HEAD, w: 320, h: 200, title };
  void placeTsx(layer.id, { at: unplaced(layer), frame: { add: fr } });
}
