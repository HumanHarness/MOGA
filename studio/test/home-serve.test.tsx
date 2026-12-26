// The app finds the serve of its MOGA home by the file that one writes there, wherever `MOGA_HOME` puts the home (#2982):
// nothing answers at the address it kept from before. scripts/studio-ui.ts gives the app the home of this file's serve.
import { test } from 'nsh/test';
import { open } from './studio';

test('the app is on the serve of its MOGA home, whatever address it kept', async () => {
  const app = await open('../App.tsx', { width: 1280, height: 860, storage: { 'moga.server': 'http://127.0.0.1:9' } });
  await app.waitFor('id:clock', { timeout: 30000 });
});
