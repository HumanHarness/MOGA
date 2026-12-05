// Return in the feedback card's words and the chat's composer (ui/send-keys.ts, ui/keyboard.ts), with the send setting
// Enter. On an iPad with only its on-screen keyboard, which has no Shift+Return, Return starts a line and the send button
// sends; once a key only a keyboard of keys has is heard (Ctrl/⌘+Enter here), Enter sends again. On a desktop, Enter
// sends from the start. Touch needs the headless host as an iPad: nsh test test/return-key.test.tsx (no --target).
import { expect, open, test } from 'nsh/test';

const STORAGE = { 'moga.ask-analytics': 'off' };
// the composer's palette keys look the library up; nothing here needs it
const NETWORK = { 'POST *': { body: { ok: true, result: { folder: '', folders: [], items: [], counts: {} } } } };

test('iPad: Return adds a line in both, the buttons send', async () => {
  const app = await open('./return-key-entry.tsx', { width: 1180, height: 820, platform: 'ios', storage: STORAGE, network: NETWORK });
  await app.waitFor('id:words', { timeout: 10000 });
  expect(app.shows('text:enter sends false')).toBe(true);

  await app.type('id:words', 'first');
  await app.keyboard.press('Enter');
  await app.type('id:words', 'second');
  await app.waitFor('text:words lines 2 sent 0', { timeout: 2000 });
  await app.press('id:words-send');
  await app.waitFor('text:words lines 2 sent 1', { timeout: 2000 });

  await app.type('id:composer', 'first');
  await app.keyboard.press('Enter');
  await app.type('id:composer', 'second');
  await app.waitFor('text:composer lines 2 sent 0', { timeout: 2000 });
  await app.press('id:composer-send');
  await app.waitFor('text:composer lines 2 sent 1', { timeout: 2000 });
}, 60000);

test('iPad with a keyboard of keys: once Ctrl/⌘+Enter is heard, Enter sends', async () => {
  const app = await open('./return-key-entry.tsx', { width: 1180, height: 820, platform: 'ios', storage: STORAGE, network: NETWORK });
  await app.waitFor('id:composer', { timeout: 10000 });
  await app.type('id:composer', 'hello');
  // under the setting Enter, Ctrl/⌘+Enter starts a line, as on a desktop
  await app.keyboard.press('mod+enter');
  await app.waitFor('text:enter sends true', { timeout: 2000 });
  await app.waitFor('text:composer lines 2 sent 0', { timeout: 2000 });
  await app.keyboard.press('Enter');
  await app.waitFor('text:composer lines 2 sent 1', { timeout: 2000 });
  // and the feedback card's words with it
  await app.type('id:words', 'hello');
  await app.keyboard.press('Enter');
  await app.waitFor('text:words lines 1 sent 1', { timeout: 2000 });
}, 60000);

test('desktop: Enter sends, as before', async () => {
  const app = await open('./return-key-entry.tsx', { width: 1180, height: 820, platform: 'macos', storage: STORAGE, network: NETWORK });
  await app.waitFor('id:words', { timeout: 10000 });
  expect(app.shows('text:enter sends true')).toBe(true);
  await app.type('id:words', 'one');
  await app.keyboard.press('Enter');
  await app.waitFor('text:words lines 1 sent 1', { timeout: 2000 });
  await app.type('id:composer', 'one');
  await app.keyboard.press('Enter');
  await app.waitFor('text:composer lines 1 sent 1', { timeout: 2000 });
}, 60000);
