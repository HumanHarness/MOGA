// The tab column's element list marks an element hidden (H) or shown alone (F) with an icon at its row's end; a press
// there shows that element again, and undo puts it back. Other rows stay as they were, every row one line. Light and
// dark, on the test entry's small composition with elements of its own (F6; the seeded ones hold only nested ones).
// Against a running `moga serve` on its default port: nsh test --target web test/visibility-rows.test.tsx
import { expect, open, test } from 'nsh/test';
import { quiet } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
type App = Awaited<ReturnType<typeof open>>;
const ROWS = ['demo-title', 'demo-card', 'demo-shot'];
const look = (app: App, id: string) => app.shows(`id:element-look-${id}`);
/** Where each row is and how big: nothing moves or grows when an icon comes or goes. */
const rows = (app: App) => ROWS.map((id) => app.layout(`id:element-row-${id}`)!).map((r) => `${r.y},${r.height}`);
/** Picks an element from its row and presses a key on it (h hides, f shows it alone), then lets the pick go. */
async function onRow(app: App, id: string, key: 'h' | 'f') {
  await app.press(`id:element-row-${id}`);
  await app.waitFor('id:selection-toolbar', { timeout: 3000 });
  await app.keyboard.press(key);
  await app.keyboard.press('escape');
  await app.wait(300);
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`an element's row says it is hidden or alone, and shows it again (${colorScheme})`, async () => {
    const app = await open('./elements-entry.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.tabs': JSON.stringify({ width: 240 }) },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    await app.keyboard.press('f6');
    // the project is shared with the other tests: the demo composition goes again whatever happens
    try {
      await app.waitFor('id:tab-composition-list-demo', { timeout: 15000 });
      await app.waitFor('id:element-row-demo-card', { timeout: 10000 });
      await quiet(app);
      for (const id of ROWS) expect(look(app, id)).toBe(false);
      const before = rows(app);

      // hidden: its row has the icon, the others nothing; pressed, it shows again
      await onRow(app, 'demo-title', 'h');
      await app.waitFor('id:element-look-demo-title', { timeout: 3000 });
      expect(app.accessibility('id:element-look-demo-title')?.label).toContain('已隐藏');
      expect(look(app, 'demo-card')).toBe(false);
      expect(look(app, 'demo-shot')).toBe(false);
      expect(rows(app)).toEqual(before);
      await app.screenshot(out(`visibility-row-hidden-${colorScheme}`));
      await app.press('id:element-look-demo-title');
      await app.waitUntil(() => !look(app, 'demo-title'), { timeout: 3000 });
      expect(app.shows('id:visibility')).toBe(false);

      // undo puts it back
      await quiet(app);
      await app.keyboard.press('mod+z');
      await app.waitFor('id:element-look-demo-title', { timeout: 3000 });
      await app.press('id:element-look-demo-title');
      await app.waitUntil(() => !look(app, 'demo-title'), { timeout: 3000 });

      // alone: the same, its own icon
      await onRow(app, 'demo-card', 'f');
      await app.waitFor('id:element-look-demo-card', { timeout: 3000 });
      expect(app.accessibility('id:element-look-demo-card')?.label).toContain('只看这个');
      expect(look(app, 'demo-title')).toBe(false);
      expect(look(app, 'demo-shot')).toBe(false);
      expect(rows(app)).toEqual(before);
      await quiet(app);
      await app.screenshot(out(`visibility-row-alone-${colorScheme}`));
      await app.press('id:element-look-demo-card');
      await app.waitUntil(() => !look(app, 'demo-card'), { timeout: 3000 });
      expect(app.shows('id:visibility')).toBe(false);

      // one hidden and another alone: each row its own; showing one leaves the other
      await onRow(app, 'demo-title', 'h');
      await onRow(app, 'demo-card', 'f');
      await app.waitFor('id:element-look-demo-card', { timeout: 3000 });
      expect(look(app, 'demo-title')).toBe(true);
      await app.press('id:element-look-demo-title');
      await app.waitUntil(() => !look(app, 'demo-title'), { timeout: 3000 });
      expect(look(app, 'demo-card')).toBe(true);
      await app.press('id:visibility');
      await app.waitUntil(() => !look(app, 'demo-card'), { timeout: 3000 });
      expect(rows(app)).toEqual(before);
    } finally {
      await app.keyboard.press('f7');
      await app.wait(1500);
    }
  }, 120000);
