// Measure the library cells mounted by the virtualized List. A cell leaves the map when its item is recycled.
import { cleanup, context, platform, signal, View, type GestureResponderEvent, type JSX, type ViewRef } from 'nsh';
import { here } from '../scope';
import { togglesOne, type Held } from '../ui/held';
import { unzoom } from '../ui/zoom';
import { picked, pickRectangle } from './assets-library';
import { DRAG_SLOP } from './double-press';

type Point = { x: number; y: number };
const point = (e: GestureResponderEvent) => unzoom({ x: e.pageX, y: e.pageY });
const rectangle = (a: Point, b: Point) => ({ left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) });
const measure = (ref?: ViewRef) => ref?.measure().catch(() => null);
const Cells = context<{ refs: Map<ViewRef, string>; preview: () => ReadonlySet<string> | null } | null>(null);

export function libraryItemSelected(key: string) {
  const cells = Cells();
  const selection = picked.of(here());
  return () => cells?.preview()?.has(key) ?? selection().includes(key);
}

export function LibraryCell(props: { item?: string; width?: number; children: JSX.Element }) {
  const refs = Cells()?.refs;
  const key = props.item;
  let ref: ViewRef;
  cleanup(() => {
    refs?.delete(ref);
  });
  return (
    <View
      style={{ width: props.width }}
      ref={(v) => {
        refs?.delete(ref);
        ref = v;
        if (key) refs?.set(v, key);
      }}
      onTouchStart={(e) => {
        if (e.pointerType === 'mouse') e.stopPropagation();
      }}
    >
      {props.children}
    </View>
  );
}

export function LibrarySelection(props: { children: JSX.Element; viewport: () => ViewRef | undefined; scroll: { cancel?: () => void } }) {
  const refs = new Map<ViewRef, string>();
  const scope = here();
  const selection = picked.of(scope);
  const box = signal<ReturnType<typeof rectangle> | null>(null);
  const preview = signal<ReadonlySet<string> | null>(null);
  let area: ViewRef;

  const bounds = async () => {
    const [origin, viewport, items] = await Promise.all([
      measure(area),
      measure(props.viewport()),
      Promise.all(Array.from(refs, async ([ref, key]) => ({ key, ref, m: await measure(ref) }))),
    ]);
    return origin && viewport ? { origin: origin.pagePosition, viewport, items } : null;
  };
  type Drag = {
    from: Point;
    end: Point;
    before: string[];
    modifiers: Held;
    fromContextMenu: boolean;
    moved: boolean;
    released: boolean;
    bounds: Awaited<ReturnType<typeof bounds>>;
  };
  let drag: Drag | null = null;
  // Some web hosts omit the keys from touch events. Mouse moves carry them, including during a drag.
  let mouseKeys: Held;
  const cancel = () => {
    drag = null;
    box.set(null);
    preview.set(null);
  };
  const scroll = props.scroll;
  scroll.cancel = cancel;
  cleanup(() => {
    if (scroll.cancel === cancel) delete scroll.cancel;
    cancel();
  });

  const draw = (d: Drag) => {
    if (!d.moved || !d.bounds) return;
    const { origin, viewport, items } = d.bounds;
    const r = rectangle(d.from, d.end);
    const left = Math.max(r.left, viewport.pagePosition.x);
    const top = Math.max(r.top, viewport.pagePosition.y);
    const right = Math.min(r.left + r.width, viewport.pagePosition.x + viewport.bounds.size.width);
    const bottom = Math.min(r.top + r.height, viewport.pagePosition.y + viewport.bounds.size.height);
    const keys = d.modifiers ?? mouseKeys;
    const toggle = togglesOne(keys) && !keys?.shift;
    const extend = toggle || !!keys?.shift;
    const hits = new Set(extend ? d.before : []);
    for (const { key, ref, m } of items) {
      if (!m || refs.get(ref) !== key || !m.bounds.size.width || !m.bounds.size.height) continue;
      const { x, y } = m.pagePosition;
      if (left <= right && top <= bottom && x < right && x + m.bounds.size.width > left && y < bottom && y + m.bounds.size.height > top) {
        if (toggle && hits.has(key)) hits.delete(key);
        else hits.add(key);
      }
    }
    if (d.released) {
      if (selection() === d.before) scope.run(() => pickRectangle(hits, extend));
      cancel();
    } else {
      box.set({ ...r, left: r.left - origin.x, top: r.top - origin.y });
      preview.set(hits);
    }
  };
  const measureDrag = async (d: Drag, released: boolean) => {
    const b = await bounds();
    if (d !== drag || d.released !== released) return;
    if (!b) return cancel();
    d.bounds = b;
    draw(d);
  };
  const start = (from: Point, modifiers: Held, fromContextMenu = false) => {
    const d: Drag = {
      from,
      end: from,
      before: selection(),
      modifiers,
      fromContextMenu,
      moved: false,
      released: false,
      bounds: null,
    };
    drag = d;
    void measureDrag(d, false);
  };
  const move = (end: Point, release = false) => {
    if (!drag) return;
    drag.end = end;
    drag.moved ||= Math.hypot(drag.end.x - drag.from.x, drag.end.y - drag.from.y) >= DRAG_SLOP;
    drag.released = release;
    if (release) {
      if (!drag.moved) return cancel();
      // Read current bounds again in case a cover loaded or a cell was recycled during the drag.
      void measureDrag(drag, true);
    } else {
      draw(drag);
    }
  };
  return (
    <Cells.Provider value={{ refs, preview }}>
      <View
        class="grow -mx-(--space-2) px-(--space-2)"
        ref={(v) => (area = v)}
        onMouseMove={(e) => {
          mouseKeys = e.modifiers;
          if (drag?.fromContextMenu && !drag.released) {
            if (e.pressedButton === 'left') move(unzoom(e.pagePosition));
            else cancel();
          }
          if (drag && !drag.modifiers && e.pressedButton === 'left') drag.modifiers = mouseKeys;
        }}
        onTouchStartCapture={cancel}
        onTouchStart={(e) => {
          if (e.pointerType === 'mouse' && e.touches.length === 1) start(point(e), e.modifiers);
        }}
        onContextMenu={
          platform.os === 'macos'
            ? (e) => {
                if (e.pointerType === 'mouse' && e.modifiers.control) start(unzoom(e.pagePosition), e.modifiers, true);
              }
            : undefined
        }
        onMouseUp={(e) => {
          if (drag?.fromContextMenu) move(unzoom(e.pagePosition), true);
        }}
        onMouseLeave={() => {
          if (drag?.fromContextMenu && !drag.released) cancel();
        }}
        onTouchCancel={cancel}
        onStartShouldSetResponder={() => !!drag}
        onResponderMove={(e) => move(point(e))}
        onResponderRelease={(e) => move(point(e), true)}
        onResponderTerminate={cancel}
      >
        {props.children}
        <View class="grow" testID="library-empty-space" />
        <If when={box()}>
          <View class="absolute bg-primary/20" style={{ ...box(), pointerEvents: 'none' }} testID="library-marquee">
            <View class="absolute inset-x-0 top-0 h-0.5 bg-primary" />
            <View class="absolute inset-x-0 bottom-0 h-0.5 bg-primary" />
            <View class="absolute inset-y-0 left-0 w-0.5 bg-primary" />
            <View class="absolute inset-y-0 right-0 w-0.5 bg-primary" />
          </View>
        </If>
      </View>
    </Cells.Provider>
  );
}
