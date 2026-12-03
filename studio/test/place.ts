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
/** Presses a compare setting (look, frame range, timing, labels): they sit behind the history header's gear, which
 * closes again after. */
export async function compareSetting(app: App, id: string) {
  await app.press('id:compare-settings');
  await app.waitFor(`id:${id}`, { timeout: 5000 });
  await app.press(`id:${id}`);
  await app.press('id:compare-settings');
  await app.waitUntil(() => !app.shows('id:compare-settings-menu'), { timeout: 3000 });
}
