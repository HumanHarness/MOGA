// Helpers for tests that need panels side by side in the free layout.
import type { open } from 'nsh/test';

type App = Awaited<ReturnType<typeof open>>;
const mid = (app: App, sel: string) => {
  const r = app.layout(sel)!;
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
};
/** Closes a panel the one way there is: its handle's right-click menu (its rail switch never hides it). */
export async function closePanel(app: App, id: string) {
  await app.rightClick(`id:handle-${id}`);
  // the web draws its own menu; the desktop's is the system's
  await app.wait(200);
  if (app.shows(`id:close-${id}`)) await app.press(`id:close-${id}`);
  else await app.chooseMenuItem('关闭');
  await app.wait(300);
}
/** Drags `sel` so the pointer ends at `to` (a point in the window). */
export async function dragTo(app: App, sel: string, to: { x: number; y: number }) {
  const from = mid(app, sel);
  await app.drag(sel, { x: to.x - from.x, y: to.y - from.y });
  await app.wait(300);
}
/** The library in a column of its own between the conversation and the preview, both showing. */
export async function libraryBesideChat(app: App) {
  if (!app.shows('id:panel-chat')) await app.press('id:rail-chat');
  await app.waitFor('id:panel-chat');
  await app.press('id:rail-library');
  await app.waitFor('id:panel-library');
  if (app.shows('id:panel-chat')) return;
  const stage = app.layout('id:stage-frame')!;
  await dragTo(app, 'id:handle-library', { x: stage.x + 30, y: stage.y + stage.height / 2 });
  await app.waitFor('id:panel-chat');
}
/** Presses a chip in the library's filter menu (`kind-asset`, `media-video`, `scope-all`): opens the menu, presses
 * it, and shuts the menu again so what follows sees the list. */
export async function pickFilter(app: App, chip: string) {
  if (!app.shows(`id:${chip}`)) {
    await app.press('id:library-filter');
    await app.waitFor(`id:${chip}`, { timeout: 5000 });
  }
  await app.press(`id:${chip}`);
  await app.keyboard.press('escape');
  await app.wait(300);
}
/** Waits until compare mode is up in the preview: its two frames stand as soon as the composition's tab is in front, its
 * bar and the play bar come once the composition's file is read. */
export async function comparing(app: App) {
  await app.waitFor('id:stage-before', { timeout: 10000 });
  await app.waitFor('id:compare-bar', { timeout: 10000 });
}
/** Opens a version from History in the preview header (its whole project's tab), so the tab in front compares it before
 * and after; the popover is shut again so what follows sees the preview. */
export async function openVersion(app: App, title: string) {
  await openHistoryMenu(app);
  await app.waitFor('id:history-popup', { timeout: 10000 });
  // the popover opens on the element or composition in front
  if (app.shows('id:history-scope-project')) await app.press('id:history-scope-project');
  await app.waitFor(`id:history-popup >> text:${title}`, { timeout: 10000 });
  await app.press(`id:history-popup >> text:${title}`);
  await comparing(app);
  await app.keyboard.press('Escape');
  await app.waitUntil(() => !app.shows('id:history-popup'), { timeout: 5000 });
}
/** Presses a compare setting (outline, labels, frame range, timing): a chip in the compare bar over the play bar
 * (the preview's, or History's own frames on a phone). */
export async function compareSetting(app: App, id: string) {
  await app.waitFor('id:compare-bar', { timeout: 5000 });
  await app.waitFor(`id:${id}`, { timeout: 5000 });
  await app.press(`id:${id}`);
}
/** When the freshly seeded demo's teaser (node scripts/studio-seed.ts) draws an element over the middle of the frame. */
export const SEEDED = { headline: 1.2, cta: 6.6 };
/**
 * Picks an element on the preview as a person does with the timeline gone: the playhead to `t`, then a click on the
 * middle of the frame, which picks what is drawn there on top. Each one adds to what is picked (a click on one
 * already picked takes it out).
 */
export async function pickOnFrame(app: App, t: number) {
  await quiet(app);
  await app.clear('id:clock');
  await app.type('id:clock', String(t));
  await app.submit('id:clock');
  await app.wait(400);
  await app.drag('id:inspector', { x: 0, y: 0 });
  await app.wait(400);
}
/** Composition `name` in the only tab: the demo's first composition opens by itself, and goes. */
export async function onlyTab(app: App & { film(name: string): Promise<void> }, name: string) {
  await app.film(name);
  for (const id of ['cut', 'teaser'])
    if (id !== name && app.shows(`id:close-tsx-compositions/${id}.tsx`)) await app.press(`id:close-tsx-compositions/${id}.tsx`);
}
/** Waits out a snack bar shown at launch (a fresh demo's reply, kept, says so for 3 s): it sits over the play bar's
 * clock. */
export async function quiet(app: App) {
  await app.waitUntil(() => !app.shows('id:notice-text'), { timeout: 10000 });
}

export async function openHistoryMenu(app: App) {
  // in the header, or in its menu where the header is narrow; neither while the composition's file is read
  await app.waitUntil(() => app.shows('id:history-open') || app.shows('id:header-more-preview'), { timeout: 30000 });
  if (!app.shows('id:history-open')) await app.press('id:header-more-preview');
  await app.waitFor('id:history-open');
  await app.press('id:history-open');
}
