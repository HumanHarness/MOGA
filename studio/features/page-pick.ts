// Picking what a page (`<Html>`) draws (docs/decisions/html-pages.md#picking-what-a-page-draws). A circled region that
// lies on a page asks the page what it draws there; a double click on a picked page picks the part under the pointer, as
// a region around it. What the page says is kept with the region, named in what is said about it and outlined.
import { untracked } from 'nsh';
import type { Region } from '../api';
import { here } from '../scope';
import { previewFormat } from './preview-format';
import { circledText } from './describe';
import { partsAt, stageOwner } from './preview-stage';
import { selection, type Selection } from '../store';
import { pagesAt } from './tab-views';

/** What is asked: the region on those pages at that moment. */
const keyOf = (s: Selection | null) => (s?.region && s.codeLayers?.length ? JSON.stringify([s.region, s.codeLayers, pagesAt(s)]) : '');

/** Asks the pages the circled region lies on what they draw in it, and keeps it with the region. */
export async function readParts() {
  const s = untracked(selection);
  const key = keyOf(s);
  if (!s?.region || !key) return;
  const [w, region, t] = [here(), s.region, pagesAt(s)];
  const said = await Promise.all(s.codeLayers!.map((layer) => partsAt(layer, region, t)));
  w.run(() => {
    const now = untracked(selection);
    // circled again, or another moment, meanwhile: that one asks for itself
    if (now && keyOf(now) === key) selection.set({ ...now, pageParts: { t, in: said.filter((p) => p !== null).filter((p) => p.inPage.parts.length) } });
  });
}

/** Picks the part of the page `layer` under a point of the frame (composition pixels) at `t`; false when it is not a
 * page, or draws nothing there. */
export async function pickPart(scene: string, layer: string, x: number, y: number, t: number): Promise<boolean> {
  const w = here();
  const [current, picked] = [stageOwner(), untracked(selection)];
  const said = await partsAt(layer, { x, y, w: 0, h: 0 }, t);
  const [part, at] = [said?.inPage.parts[0], said?.at[0]];
  if (!said || !part || !at) return false;
  return w.run(() => {
    // picked something else meanwhile: that stands
    if (!current() || untracked(selection) !== picked) return true;
    const region = onFrame(at);
    const codeLayers = [layer];
    selection.set({
      scope: 'frame',
      t,
      region,
      layers: [],
      codeLayers,
      scene,
      label: circledText(region, [], codeLayers),
      pageParts: { t, in: [{ inPage: { ...said.inPage, region: part.box, parts: [part] }, at: [at] }] },
    });
    return true;
  });
}

/** The part of a box that is on the frame, whole pixels at least one wide (a line has no height of its own). */
function onFrame(b: Region): Region {
  const f = untracked(previewFormat);
  const [x, y] = [Math.max(0, b.x), Math.max(0, b.y)];
  const [right, bottom] = [Math.min(f?.width ?? 1920, b.x + b.w), Math.min(f?.height ?? 1080, b.y + b.h)];
  return { x, y, w: Math.max(1, right - x), h: Math.max(1, bottom - y) };
}
