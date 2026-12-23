// Which element on the frame a row or a chip names, seen before it is pressed: while the mouse rests on it, or a finger
// holds it down (a touch screen has no hover), the preview outlines that element in the hovered look (pick-box.tsx's
// light box), never picking it. A finger let go on it is the row's own press (it picks); one dragged off it cancels the
// press, and the outline goes with the finger. Used by the tab column's element rows and tabs and the selection
// toolbar's chips.
import { cleanup, untracked } from 'nsh';
import { bind, here } from '../scope';
import { composition, playing, timeline, type Tab } from '../store';
import { drawn } from './preview-stage';
import { beginHover, clearHover, rests, showHover, type HoveredElement } from './element-hover';

export type Peeked = HoveredElement;

/**
 * The handlers that outline what `find` names: `hover` for the view the mouse rests on, `press` for its button (its
 * press going down and up). `find` gives the element and where it is drawn on the frame shown, or a promise of it;
 * null when it is not on this frame (nothing is outlined). It is asked again when the frame changes; while playing the
 * frame changes all the time, so nothing is outlined until it stops.
 */
export function peek(find: () => Peeked | Promise<Peeked>) {
  let mouse = false;
  let held = false;
  let request: number | undefined;
  let gone: (() => void) | undefined;
  const w = here();
  const show = bind(() => {
    gone = rests(show);
    if (untracked(playing)) return;
    const seq = beginHover();
    if (seq === undefined) return;
    request = seq;
    void Promise.resolve(find()).then((p) => w.run(() => showHover(seq, p)));
  });
  const leave = bind(() => {
    gone?.();
    gone = undefined;
    if (request === undefined) return;
    clearHover(request);
    request = undefined;
  });
  cleanup(leave);
  const hide = () => {
    if (!mouse && !held) leave();
  };
  return {
    hover: {
      onMouseEnter: () => {
        mouse = true;
        show();
      },
      onMouseLeave: () => {
        mouse = false;
        hide();
      },
    },
    press: {
      onPressDown: () => {
        held = true;
        show();
      },
      onPressUp: () => {
        held = false;
        hide();
      },
    },
  };
}

/** Where one of these elements (the first drawn) is on the frame shown, asked of the stage: a nested composition used
 * here, by the element that shows it. */
export async function drawnOf(elements: string[]): Promise<Peeked> {
  if (!elements.length) return null;
  const all = await drawn();
  if (!all) return null;
  for (const id of elements) {
    const d = all.find((x) => x.element === id);
    if (d) return { layer: id, box: d.box };
  }
  return null;
}

/** The elements of the composition in front that show what a tab shows: a composition nested in it (each element that
 * nests it), or one of its inline nested compositions (a layer's tab, layer:<composition>#<scene>#<element>). None for a
 * tab of anything else, or of the composition in front itself. */
export function tabElements(t: Tab): string[] {
  const front = untracked(composition);
  if (t.kind === 'composition' && t.name !== front)
    return (untracked(timeline)?.tracks ?? []).filter((k) => k.composition === t.name).flatMap((k) => k.parts.map((p) => p.layer));
  if (t.kind === 'doc' && t.name.startsWith('layer:')) {
    const [of, , element] = t.name.slice('layer:'.length).split('#');
    if (of === front && element) return [element];
  }
  return [];
}
