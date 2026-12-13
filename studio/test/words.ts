// The words (批注's composer, selection-toolbar.tsx) on what is picked: a pick shows the pick toolbar next to the hand
// (pick-toolbar.tsx), and its 批注 opens them (docs/decisions/feedback.md#pick-toolbar).
import type { open } from 'nsh/test';

type App = Awaited<ReturnType<typeof open>>;

/** Opens the words on what is picked, as 批注 in the pick toolbar does, and leaves the keys to the shortcuts (a press on
 * the toolbar's own surface takes the focus off the words); already open (or about what the preview shows, which
 * opens them at once), it does nothing. */
export async function openWords(app: App, timeout = 10000) {
  await app.waitUntil(() => app.shows('id:pick-toolbar') || app.shows('id:selection-toolbar'), { timeout });
  if (app.shows('id:selection-toolbar')) return;
  await app.press('id:pick-comment');
  await app.waitFor('id:selection-toolbar', { timeout });
  await app.drag('id:toolbar-top', { x: 0, y: 0 });
}
