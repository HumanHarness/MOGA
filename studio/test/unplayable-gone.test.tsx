// The notice of a layer the preview leaves out goes with what it is about (features/stage-page.ts `letGoUnplayable`).
import { open, test } from 'nsh/test';

test('the notice of a layer left out goes once the layer is drawn or something else is shown', async () => {
  const app = await open('./unplayable-gone-entry.tsx', { width: 960, height: 540, locale: 'en' });
  const press = (key: string) => app.keyboard.press(key);
  await app.waitFor('text:none');
  await press('f5');
  await app.waitFor('text:up');
  // the same thing loaded again, and another page drawn, leave it
  await press('f10');
  await press('f6');
  await app.wait(100);
  await app.waitFor('id:notice-text');
  await press('f7');
  await app.waitFor('id:notice-text', { state: 'gone' });
  await press('f5');
  await app.waitFor('id:notice-text');
  await press('f8');
  await app.waitFor('id:notice-text', { state: 'gone' });
  // a notice about something else is not its to take
  await press('f5');
  await press('f9');
  await press('f8');
  await app.wait(100);
  await app.waitFor('text:Copied');
});
