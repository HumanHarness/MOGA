// Dragging a resize handle past where a part can shrink closes it: held against the part's smallest size for a moment
// (the drag goes on, the handle stays), the part is drawn going away and says so; let go then, its panels close (their
// rail switches bring them back where they were). Pulled back off it, it stays. The handle's drag runs in NSH's core,
// which tells the app its state and the sizes but not where the pointer is, so "past" is "held at the smallest".
import { Text, View, type ViewRef } from 'nsh';
import type { ResizeHandleContext } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { hide, layout, panels, type Node } from '../panels';
import { here, scoped } from '../scope';
import { Icon } from './icon';
import { refs } from './panel';

/** How long a part is held at its smallest size before letting go closes it. */
export const COLLAPSE_HOLD = 450;
/** How often a drag's sizes are read. */
const TICK = 60;

type Rect = { x: number; y: number; w: number; h: number };
type Closing = Rect & { ids: string[]; title: string };
/** The part that closes if the handle is let go now, where it is drawn. */
export const closing = scoped<Closing | null>(null);
/** The drag under way: which handle, and the timer reading its sizes. */
const drags = scoped<{ split: string; index: number; stop: () => void } | null>(null);

const find = (n: Node | null, id: string): Node | null =>
  !n ? null : n.id === id ? n : n.t === 'stack' ? null : (n.kids.map((k) => find(k, id)).find(Boolean) ?? null);
const tabsIn = (n: Node): string[] => (n.t === 'stack' ? n.tabs : n.kids.flatMap(tabsIn));
const titleOf = (id: string) => panels().find((p) => p.id === id)?.title ?? id;

async function measure(r: ViewRef | undefined): Promise<Rect | null> {
  const m = await r?.measure().catch(() => null);
  return m ? { x: m.pagePosition.x, y: m.pagePosition.y, w: m.bounds.size.width, h: m.bounds.size.height } : null;
}

/** A handle of split `split` was drawn in state `h.state`: a drag starts or ends there. Ending while a part is going
 * away closes it (after this drawing, since closing draws the layout again). `min` is the parts' smallest size. */
export function handleState(split: string, axis: 'row' | 'col', min: number, h: ResizeHandleContext) {
  const d = drags();
  const mine = !!d && d.split === split && d.index === h.index;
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

/** Reads the two parts beside the handle while it is dragged: the one that has shrunk to its smallest (or started
 * there) and stays there for COLLAPSE_HOLD is the one going away. */
function start(split: string, axis: 'row' | 'col', min: number, index: number) {
  drags()?.stop();
  const w = here();
  const len = (r: Rect) => (axis === 'row' ? r.w : r.h);
  const parts = refs().parts;
  let first: [number, number] | null = null;
  let since = 0;
  let side: 0 | 1 | null = null;
  const tick = async () => {
    const [a, b] = await Promise.all([measure(parts.get(`${split}:${index}`)), measure(parts.get(`${split}:${index + 1}`))]);
    w.run(() => {
      if (drags()?.split !== split || drags()?.index !== index || !a || !b) return;
      const now: [number, number] = [len(a), len(b)];
      first ??= now;
      const atMin = now.map((x) => x <= min + 1);
      // the side pulled against: at its smallest, and smaller than it started (or the only one at its smallest)
      const pulled = ([0, 1] as const).filter((i) => atMin[i] && (now[i]! < first![i]! - 1 || !atMin[1 - i]));
      const s = pulled.length === 1 ? pulled[0]! : null;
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

/** Over the part that closes if the handle is let go now: the window's tone over it, and what letting go does. */
export function ClosingHint() {
  const c = () => closing();
  return (
    <If when={c()}>
      <View
        class="absolute items-center justify-center rounded-(--radius-lg) bg-surface-container-highest/80"
        style={{ pointerEvents: 'none', left: c()!.x, top: c()!.y, width: c()!.w, height: c()!.h }}
        testID="collapse-hint"
      >
        <View class="flex-row items-center gap-(--space-2) rounded-(--radius-full) bg-primary px-(--space-4) py-(--space-2)">
          <Icon name="eye-off" size={18} tone="primary-foreground" />
          <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-primary-foreground" testID="collapse-label">
            {tr('layout.drop_hide', { me: c()!.title })}
          </Text>
        </View>
      </View>
    </If>
  );
}
