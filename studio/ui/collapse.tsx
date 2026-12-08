// Dragging a resize handle near where a part can shrink closes it: within CLOSE_ZONE of the part's smallest size for a
// moment (the drag goes on, the handle stays), the part turns the error container and says it is going away; let go then,
// its panels close (their rail switches bring them back where they were). Pulled back out of the zone, it is drawn as
// before and stays. The handle's drag runs in NSH's core, which tells the app its state and the sizes but not where the
// pointer is, so the zone is read from the part's size.
import { Text, View, type ViewRef } from 'nsh';
import type { ResizeHandleContext } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { draggingPanel, draggingTab, hide, layout, panels, type Node } from '../panels';
import { holdWhile } from '../background';
import { here, scoped } from '../scope';
import { Icon } from './icon';
import { refs } from './panel';

/** How close to its smallest size a part shrunk by a drag is in the close zone: the handle stops at the smallest size, so
 * a zone of only that point (as it was) was hard to hit, above all with a finger. */
export const CLOSE_ZONE = 48;
/** How long a part stays in the zone before letting go closes it, so a drag passing through does not flash it. */
export const COLLAPSE_HOLD = 200;
/** How often a drag's sizes are read. */
const TICK = 60;

type Rect = { x: number; y: number; w: number; h: number };
type Closing = Rect & { ids: string[]; title: string };
/** The part that closes if the handle is let go now, where it is drawn. */
export const closing = scoped<Closing | null>(null);
/** The drag under way: which handle, and the timer reading its sizes. */
const drags = scoped<{ split: string; index: number; stop: () => void } | null>(null);
/** The two parts' sizes when a handle was pressed, before it moved: a fast drag is well into the zone by its first tick. */
let pressed: { split: string; index: number; sizes: Promise<[Rect | null, Rect | null]> } | null = null;
const partsBeside = (split: string, index: number) =>
  Promise.all([measure(refs().parts.get(`${split}:${index}`)), measure(refs().parts.get(`${split}:${index + 1}`))]);

const find = (n: Node | null, id: string): Node | null =>
  !n ? null : n.id === id ? n : n.t === 'stack' ? null : (n.kids.map((k) => find(k, id)).find(Boolean) ?? null);
const tabsIn = (n: Node): string[] => (n.t === 'stack' ? n.tabs : n.kids.flatMap(tabsIn));
const titleOf = (id: string) => panels().find((p) => p.id === id)?.title ?? id;

async function measure(r: ViewRef | undefined): Promise<Rect | null> {
  const m = await r?.measure().catch(() => null);
  return m ? { x: m.pagePosition.x, y: m.pagePosition.y, w: m.bounds.size.width, h: m.bounds.size.height } : null;
}

/** A resize handle is being dragged in this window: any handle, a split's or the tab column's. */
const resizing = scoped(false);
/** Tells the window a resize handle is drawn in `state`. */
export function noteHandle(state: ResizeHandleContext['state']) {
  if (resizing() !== (state === 'dragging')) resizing.set(state === 'dragging');
}
// No cover or baked frame starts while a person drags a panel's edge or a panel: in Safari the stage that draws them
// shares the page's thread, and a drag that stutters is felt at once (web/src/stage.ts runs it apart in Chrome).
holdWhile(() => layoutDragging());
/** A panel, a tab or an edge is being dragged in this window: the preview's stage keeps its size until it is let go
 * (stage-frame.tsx). */
export const layoutDragging = () => resizing() || !!draggingPanel() || !!draggingTab();

/** A handle of split `split` was drawn in state `h.state`: a drag starts or ends there. Ending while a part is going
 * away closes it (after this drawing, since closing draws the layout again). `min` is the parts' smallest size. */
export function handleState(split: string, axis: 'row' | 'col', min: number, h: ResizeHandleContext) {
  noteHandle(h.state);
  const d = drags();
  const mine = !!d && d.split === split && d.index === h.index;
  if (h.state === 'pressed' && !mine) pressed = { split, index: h.index, sizes: partsBeside(split, h.index) };
  if (h.state === 'dragging') {
    if (!mine) start(split, axis, min, h.index);
    return;
  }
  if (!mine) return;
  d.stop();
  const c = closing();
  drags.set(null);
  closing.set(null);
  const w = here();
  if (c) queueMicrotask(() => w.run(() => c.ids.forEach(hide)));
}

/** Which of the two parts beside a handle goes away if it is let go now (0 or 1, or null), from their sizes `now` and
 * when the drag started, and their smallest size: the one in the close zone that is smaller than it started, or pressed
 * against its smallest size from the start. A part that starts in the zone and is widened, or is dragged back out of
 * it, is not going away. */
export function goingAway(now: readonly [number, number], first: readonly [number, number], min: number): 0 | 1 | null {
  const inZone = now.map((x) => x <= min + CLOSE_ZONE);
  const atMin = now.map((x) => x <= min + 1);
  const pulled = ([0, 1] as const).filter((i) => inZone[i] && (now[i]! < first[i]! - 1 || (atMin[i] && !atMin[1 - i])));
  return pulled.length === 1 ? pulled[0]! : null;
}

/** Reads the two parts beside the handle while it is dragged: the one `goingAway` names for COLLAPSE_HOLD is the one
 * going away. */
function start(split: string, axis: 'row' | 'col', min: number, index: number) {
  drags()?.stop();
  const w = here();
  const len = (r: Rect) => (axis === 'row' ? r.w : r.h);
  let first: [number, number] | null = null;
  const before = pressed?.split === split && pressed.index === index ? pressed.sizes : null;
  pressed = null;
  void before?.then(([a, b]) => {
    if (a && b) first = [len(a), len(b)];
  });
  let since = 0;
  let side: 0 | 1 | null = null;
  const tick = async () => {
    const [a, b] = await partsBeside(split, index);
    w.run(() => {
      if (drags()?.split !== split || drags()?.index !== index || !a || !b) return;
      const now: [number, number] = [len(a), len(b)];
      first ??= now;
      const s = goingAway(now, first, min);
      if (s !== side) {
        side = s;
        since = Date.now();
      }
      const n = s === null ? null : (find(layout(), split) as Extract<Node, { t: 'split' }> | null)?.kids[index + s];
      if (!n || Date.now() - since < COLLAPSE_HOLD) return closing.set(null);
      const ids = tabsIn(n);
      closing.set({ ids, title: ids.map(titleOf).join(' · '), ...(s === 0 ? a : b) });
    });
  };
  const timer = setInterval(() => void tick(), TICK);
  drags.set({ split, index, stop: () => clearInterval(timer) });
}

/** Over the part that closes if the handle is let go now: the error container over it, and
 * what letting go does. */
export function ClosingHint() {
  const c = () => closing();
  return (
    <If when={c()}>
      <View
        class="absolute items-center justify-center rounded-(--radius-lg) bg-bad/90"
        style={{ pointerEvents: 'none', left: c()!.x, top: c()!.y, width: c()!.w, height: c()!.h }}
        testID="collapse-hint"
      >
        <View class="max-w-full flex-row items-center gap-(--space-2) rounded-(--radius-full) bg-destructive px-(--space-4) py-(--space-2)">
          <Icon name="eye-off" size={18} tone="destructive-foreground" />
          <Text
            class="min-w-0 shrink truncate text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-destructive-foreground"
            testID="collapse-label"
          >
            {tr('layout.drop_hide', { me: c()!.title })}
          </Text>
        </View>
      </View>
    </If>
  );
}
