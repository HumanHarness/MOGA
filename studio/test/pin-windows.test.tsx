import { expect, open, test } from 'nsh/test';

test('two windows share edits during pin restore and the column releases its measured views', async () => {
  const list = (...names: string[]) => JSON.stringify(names.map((name) => ({ kind: 'doc', name })));
  const key = 'moga.pins.pin-test';
  const app = await open('./pin-windows-entry.tsx', {
    width: 1200,
    height: 800,
    storage: { [key]: list('saved', 'gone'), 'moga.pins.elsewhere': list('other') },
  });
  for (const window of ['first', 'second']) await app.waitFor('text:' + window + '/saved,one,two');
  await app.keyboard.press('f5');
  await app.keyboard.press('f6');
  for (const window of ['first', 'second']) await app.waitFor('text:' + window + '/saved,two,three');
  await app.waitUntil(() => app.storage()[key] === list('saved', 'two', 'three'));
  await app.keyboard.press('f9');
  await app.waitFor('text:second/other');
  expect(app.shows('text:first/saved,two,three')).toBe(true);
  for (let i = 0; i < 2; i++) {
    await app.waitFor('id:pin-grid');
    await app.keyboard.press('f8');
    await app.waitUntil(() => app.storage()['test.refs'] === '[true,true,3,0]');
    await app.keyboard.press('f7');
    await app.waitFor('id:pin-grid', { state: 'gone' });
    await app.keyboard.press('f8');
    await app.waitUntil(() => app.storage()['test.refs'] === '[false,false,0,0]');
    await app.keyboard.press('f7');
  }
});
