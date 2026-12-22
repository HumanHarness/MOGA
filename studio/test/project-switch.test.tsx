import { expect, open, test } from 'nsh/test';
test('changing project releases cache and TSX listeners before late answers for the same path', async () => {
  const app = await open('./project-switch-entry.tsx', { width: 900, height: 620 });
  await app.waitUntil(() => !!app.storage()['switch']);
  expect(app.storage()['switch']).toBe(JSON.stringify({ cache: ['sample', 'clear'], released: true, revealed: 0, text: 'new' }));
});
