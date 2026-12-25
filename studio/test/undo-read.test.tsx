// What an undo asks the project for: the composition in front is read beside the project's info, not after it, and once
// (store.ts loadProject, #2775), and before the values of the element picked (features/undo-step.ts, #2819). A project
// whose definitions were given files of their own meanwhile has it read again.
import { expect, open, test } from 'nsh/test';

async function undone(before: string[] = []) {
  const app = await open('./undo-read-entry.tsx', { platform: 'macos', width: 600, height: 400 });
  const asked = (name: string) =>
    app
      .texts()
      .find((t) => t.startsWith('asked '))!
      .split(' ')
      .filter((x) => x === name).length;
  await app.press('id:film');
  await app.waitUntil(() => asked('read_tsx') > 0, { timeout: 5000 });
  for (const b of before) await app.press(`id:${b}`);
  await app.press('id:undo');
  await app.waitUntil(() => asked('info') > 0, { timeout: 5000 });
  return { app, asked };
}

test('the composition is read while the info is still on its way, and not again for it', async () => {
  const { app, asked } = await undone();
  await app.waitUntil(() => asked('read_tsx') === 1, { timeout: 5000 });
  await app.press('id:answer');
  await app.waitUntil(() => asked('list_media') > 0, { timeout: 5000 });
  await app.wait(300);
  expect(asked('read_tsx')).toBe(1);
});

test('definitions given files of their own since are read', async () => {
  const { app, asked } = await undone(['separate']);
  await app.press('id:answer');
  await app.waitUntil(() => asked('info') === 2, { timeout: 5000 });
  await app.press('id:answer');
  await app.waitUntil(() => asked('read_tsx') === 2, { timeout: 5000 });
});

test('the composition is asked for before the values of the picked element', async () => {
  const { app, asked } = await undone(['pick']);
  await app.waitUntil(() => asked('element_params') > 0 && asked('read_tsx') > 0, { timeout: 5000 });
  const order = app
    .texts()
    .find((t) => t.startsWith('asked '))!
    .split(' ');
  expect(order.indexOf('read_tsx') < order.indexOf('element_params')).toBe(true);
});
