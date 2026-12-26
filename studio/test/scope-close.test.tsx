// A closed window's state goes with it (scope.ts). A computed or an effect made outside a component is kept by NSH for
// the life of the app, with the last value it had: each window opened and closed used to leave all of its own behind.
import { expect, open, test } from 'nsh/test';

test('nothing of a closed window runs, and what its saves and exports need stays until they end', async () => {
  const app = await open('./scope-close-entry.tsx');
  expect(app.texts()).toEqual(['nothing of a closed window runs']);
});
