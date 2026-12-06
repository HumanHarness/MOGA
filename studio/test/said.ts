// Finding what was said on the play bar's row: its own icon, or, where several sit together, its row in the list the
// chip holding them opens.
import type { open } from 'nsh/test';

type App = Awaited<ReturnType<typeof open>>;

/** What to press for `text` said on the play bar: its icon, or its row in a chip's list (that chip opened, the list
 * left open). Marks load a moment after notes, so it looks again for up to `timeout` ms before it gives up. */
export async function said(app: App, text: string, timeout = 5000): Promise<string> {
  const icon = `id:playbar-ticks >> label:${text}`;
  const until = Date.now() + timeout;
  for (;;) {
    if (app.shows(icon)) return icon;
    for (let i = 0; app.shows(`id:playbar-ticks >> id:tick-cluster >> nth=${i}`); i++) {
      // (a first press may only close what floats over the preview, as a note's draft: then one more opens it)
      for (let tries = 0; tries < 2 && !app.shows('id:tick-cluster-list'); tries++) {
        await app.press(`id:playbar-ticks >> id:tick-cluster >> nth=${i}`);
        await app.waitUntil(() => app.shows('id:tick-cluster-list'), { timeout: 3000 }).catch(() => {});
      }
      await app.waitFor('id:tick-cluster-list', { timeout: 1000 });
      // the list's rows take presses once it has finished opening
      await app.wait(400);
      const row = `id:tick-cluster-list >> label:${text}`;
      if (app.shows(row)) return row;
      await app.keyboard.press('Escape');
      await app.waitUntil(() => !app.shows('id:tick-cluster-list'), { timeout: 3000 });
    }
    if (Date.now() > until) throw new Error(`nothing said on the play bar reads "${text}"`);
    await app.wait(300);
  }
}
