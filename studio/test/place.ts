// Helpers for tests that need panels side by side in the free layout.
import type { open } from 'nsh/test';

type App = Awaited<ReturnType<typeof open>>;
const mid = (app: App, sel: string) => {
  const r = app.layout(sel)!;
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
};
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
