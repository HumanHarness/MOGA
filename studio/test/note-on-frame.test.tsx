// A comment shows on the frame at its own moment (notes-on-stage.tsx, docs/decisions/feedback.md#feedback-bar): an icon
// by what it is about with the edge of its circled region; pointed at, it lights that region, pressed it opens, and it is
// gone from every other moment and once it is settled. The words about a whole frame open off it, also once the film
// has fewer pixels in a frame laid out the same (toolbar-place.ts).
import { expect, test } from 'nsh/test';
import { open } from './studio';
import { quiet } from './place';

type App = Awaited<ReturnType<typeof open>>;
/** Said at 5 s about a region (note-on-frame-entry.tsx). */
const SAID = '这块太空';
const PIN = `id:said-on-stage >> label:${SAID}`;

async function start(entry: string) {
  const app = await open(entry, { width: 1440, height: 900, locale: 'zh-CN', storage: { 'moga.settings': JSON.stringify({ ui: 'zh-CN' }) } });
  await app.staged({ timeout: 20000 });
  await quiet(app);
  await app.film('teaser');
  await app.settled();
  return app;
}
async function go(app: App, t: string) {
  await app.clear('id:clock');
  await app.type('id:clock', t);
  await app.submit('id:clock');
}

test('a comment shows on the frame at its moment, and opens there', async () => {
  const app = await start('./note-on-frame-entry.tsx');
  await app.keyboard.press('f6');
  await app.waitFor('id:hand-feedback');
  await go(app, '4');
  expect(app.shows(PIN)).toBe(false);
  await go(app, '5');
  await app.waitFor(PIN, { timeout: 5000 });
  await app.hover(PIN);
  await app.waitFor('id:lit-region', { timeout: 3000 });
  // the icon is by the region, not on it
  const region = app.layout('id:lit-region')!;
  const pin = app.layout(PIN)!;
  expect(pin.x).toBeGreaterThan(region.x + region.width - 1);
  // the playhead moved on by a key, the pointer still where the icon was: nothing stays lit
  await app.keyboard.press('right');
  await app.waitUntil(() => !app.shows(PIN) && !app.shows('id:lit-region'), { timeout: 3000 });
  await app.keyboard.press('left');
  await app.waitFor(PIN, { timeout: 3000 });
  await app.press(PIN);
  await app.waitFor('id:said-card', { timeout: 5000 });
  expect(app.shows(`id:said-card >> text:${SAID}`)).toBe(true);
  await app.press('id:said-card >> id:resolve-note');
  await app.waitUntil(() => !app.shows(PIN), { timeout: 5000 });
});

test('the words about a whole frame open off it, also once the film has fewer pixels', async () => {
  const app = await start('../App.tsx');
  const wordsOffFrame = async () => {
    await app.keyboard.press('c');
    await app.waitFor('id:toolbar-draft', { timeout: 5000 });
    const words = app.layout('id:selection-toolbar')!;
    const frame = app.layout('id:said-on-stage')!;
    expect(words.y >= frame.y + frame.height || words.x >= frame.x + frame.width || words.x + words.width <= frame.x).toBe(true);
    await app.keyboard.press('escape');
    await app.waitUntil(() => !app.shows('id:toolbar-draft'));
  };
  await wordsOffFrame();
  await app.choose('id:tab-handle-tsx-compositions/teaser.tsx', '画幅、帧率和背景');
  await app.waitFor('id:format-dialog');
  await app.press('id:size-1280x720');
  await app.press('id:format-save');
  await app.waitFor('id:format-dialog', { timeout: 5000, state: 'gone' });
  await app.settled();
  await wordsOffFrame();
}, 60000);
