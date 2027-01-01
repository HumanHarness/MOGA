// Picking what a page (`<Html>`) draws (docs/decisions/html-pages.md#picking-what-a-page-draws), as any other element:
// the part of it under the pointer is outlined, a click picks it, and a circled region that lies on a page asks the
// page what it draws there. What the page says is kept with what is picked, named in what is said about it and outlined.
// A page has to be at the frame shown before it can say: once the pointer has been over the frame, the pages are sent
// there each time the playhead rests, before anyone asks (preview-stage.ts `getReady`).
import { untracked } from 'nsh';
import type { Region } from '../api';
import { here, scoped } from '../scope';
import { previewFormat } from './preview-format';
import { circledText } from './describe';
import { partsAt } from './preview-stage';
import { playhead, selection, type Selection } from '../store';
import type { PagePick } from './element-hover';
import { partOf } from './frame-pick';
import { selectElement } from './feedback';
import type { Picked } from './geometry-queries';
import { pagesAt, partsPicked } from './tab-views';

/** What is asked: the region on those pages at that moment. */
const keyOf = (s: Selection | null) => (s?.region && s.codeLayers?.length ? JSON.stringify([s.region, s.codeLayers, pagesAt(s)]) : '');

/** A page that says within this is waited for before a click picks anything; a slower one is picked whole meanwhile. */
const SOON_MS = 120;
/** A wait shorter than this is not mentioned. */
const QUIET_MS = 300;

/** Where a page is being asked what it draws, for the note the preview shows there; null: nowhere. */
export const readingPage = scoped<Region | null>(null);

/** Asks for what a person picks, with the note up at `region` once it takes a while, until they answer. */
async function read(layers: string[], region: Region, t: number) {
  const w = here();
  readingPage.set(null);
  let answered = false;
  setTimeout(() => answered || w.run(() => readingPage.set(region)), QUIET_MS);
  const said = await partsAt(layers, region, t);
  answered = true;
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

const samePart = (a: PagePick, b: PagePick) => {
  const [p, q] = [a.inPage.parts[0]!, b.inPage.parts[0]!];
  return a.layer === b.layer && a.t === b.t && p.is === q.is && p.name === q.name && JSON.stringify(p.box) === JSON.stringify(q.box);
};
/** The parts picked, each on its own. */
const picked = (s: Selection | null): PagePick[] =>
  partsPicked(s)
    ? s!.pageParts!.in.flatMap(({ inPage, at }) =>
        inPage.parts.map((part, i) => ({
          scene: s!.scene ?? '',
          layer: inPage.element,
          t: s!.pageParts!.t,
          inPage: { ...inPage, region: part.box, parts: [part] },
          at: at[i]!,
        })),
      )
    : [];
/** Whether that part is picked now. */
export const partPicked = (s: Selection | null, part: PagePick) => picked(s).some((p) => samePart(p, part));

/** The box around them all. */
function around(boxes: Region[]): Region {
  const [x, y] = [Math.min(...boxes.map((b) => b.x)), Math.min(...boxes.map((b) => b.y))];
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

/** Picks these parts, as the region around them on the pages they are in. */
function pickParts(parts: PagePick[]) {
  if (!parts.length) return selection.set(null);
  const region = onFrame(around(parts.map((p) => p.at)));
  const codeLayers = [...new Set(parts.map((p) => p.layer))];
  const { scene, t } = parts[0]!;
  selection.set({
    scope: 'frame',
    t,
    region,
    layers: [],
    codeLayers,
    scene,
    label: circledText(region, [], codeLayers),
    pageParts: {
      t,
      in: codeLayers.map((layer) => {
        const own = parts.filter((p) => p.layer === layer);
        const all = own.map((p) => p.inPage.parts[0]!);
        return { inPage: { ...own[0]!.inPage, region: around(all.map((p) => p.box)), parts: all }, at: own.map((p) => p.at) };
      }),
    },
  });
}

/** A click on the page `target` at a point of the frame (composition pixels): picks the part of it there, or the page
 * whole where it draws only its background. `adds`: with the parts picked already at this moment, or taken out of them;
 * beside other elements a page is picked whole, as they are. */
export async function clickPart(scene: string, target: Picked['layers'][number], x: number, y: number, adds: boolean, current: () => boolean) {
  const w = here();
  const t = +untracked(playhead).toFixed(3);
  const before = untracked(selection);
  const parts = picked(before);
  const held = adds ? parts.filter((p) => p.t === t) : [];
  // parts picked at another moment give way: a pick is about one
  const beside = adds && !!before && !parts.length;
  const whole = () => selectElement(scene, target.layer, target.box, undefined, beside);
  if (beside) return whole();
  const asked = read([target.layer], { x, y, w: 0, h: 0 }, t).then((said) => partOf(scene, target.layer, t, said));
  const pick = (part: PagePick) => pickParts(held.some((p) => samePart(p, part)) ? held.filter((p) => !samePart(p, part)) : [...held, part]);
  const soon = await Promise.race([asked, new Promise<undefined>((done) => setTimeout(done, SOON_MS))]);
  w.run(() => {
    if (!current() || untracked(selection) !== before) return;
    if (soon) return pick(soon);
    if (soon === null) return held.length ? undefined : whole();
    if (!held.length) whole();
    // still on its way there: the part takes the page's place once it says, unless something else was picked meanwhile
    const meanwhile = untracked(selection);
    void asked.then((part) => w.run(() => part && current() && untracked(selection) === meanwhile && pick(part)));
  });
}

/** The part of a box that is on the frame, whole pixels at least one wide (a line has no height of its own). */
function onFrame(b: Region): Region {
  const f = untracked(previewFormat);
  const [x, y] = [Math.max(0, b.x), Math.max(0, b.y)];
  const [right, bottom] = [Math.min(f?.width ?? 1920, b.x + b.w), Math.min(f?.height ?? 1080, b.y + b.h)];
  return { x, y, w: Math.max(1, right - x), h: Math.max(1, bottom - y) };
}
