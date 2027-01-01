// Picking what a page (`<Html>`) draws (docs/decisions/html-pages.md#picking-what-a-page-draws). A circled region that
// lies on a page asks the page what it draws there; a double click on a picked page picks the part under the pointer, as
// a region around it. What the page says is kept with the region, named in what is said about it and outlined.
import { untracked } from 'nsh';
import type { Region } from '../api';
import { here, scoped } from '../scope';
import { previewFormat } from './preview-format';
import { circledText } from './describe';
import { partsAt, stageOwner } from './preview-stage';
import { selection, type Selection } from '../store';
import { pagesAt } from './tab-views';

/** What is asked: the region on those pages at that moment. */
const keyOf = (s: Selection | null) => (s?.region && s.codeLayers?.length ? JSON.stringify([s.region, s.codeLayers, pagesAt(s)]) : '');

/** How long a double click waits for the page before it opens the page's tab, as it does where nothing is drawn. */
const DOUBLE_MS = 6000;

/** Where a page is being asked what it draws, for the note the preview shows there; null: nowhere. */
export const readingPage = scoped<Region | null>(null);

/** Asks, with the note up at `region` until they answer. */
async function read(layers: string[], region: Region, t: number, wait?: number) {
  const w = here();
  readingPage.set(region);
  const said = await partsAt(layers, region, t, wait);
  // a newer ask has its own note up
  w.run(() => untracked(readingPage) === region && readingPage.set(null));
  return said;
}

/** Asks the pages the circled region lies on what they draw in it, and keeps it with the region. */
export async function readParts() {
  const s = untracked(selection);
  const key = keyOf(s);
  if (!s?.region || !key) return;
  const [w, t] = [here(), pagesAt(s)];
  const said = await read(s.codeLayers!, { ...s.region }, t);
  if (!said) return;
  w.run(() => {
    const now = untracked(selection);
    // circled again, or another moment, meanwhile: that one asks for itself
    if (now && keyOf(now) === key) selection.set({ ...now, pageParts: { t, in: said.filter((p) => p !== null).filter((p) => p.inPage.parts.length) } });
  });
}

/** Picks the part of the page `layer` under a point of the frame (composition pixels) at `t`; false when it is not a
 * page, draws nothing there or did not say in time. */
export async function pickPart(scene: string, layer: string, x: number, y: number, t: number): Promise<boolean> {
  const w = here();
  const [current, picked] = [stageOwner(), untracked(selection)];
  const said = (await read([layer], { x, y, w: 0, h: 0 }, t, DOUBLE_MS))?.[0];
  return w.run(() => {
    // picked something else meanwhile: that stands
    if (!current() || untracked(selection) !== picked) return true;
    const [part, at] = [said?.inPage.parts[0], said?.at[0]];
    if (!said || !part || !at) return false;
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
