import { expect, open, test } from 'nsh/test';

for (const [action, key, result] of [
  ['corner', 'f2', 'C120 80 220 140 220 140 C220 140'],
  ['delete', 'f3', 'M60 200 C120 80 380 250 460 150'],
  ['box', 'f4', 'M100 150 C160 30 200 30 260 90 C320 150 380 250 460 150'],
  ['insert', 'f5', 'inserted'],
] as const)
  test('edit path ' + action, async () => {
    const app = await open('./pen-entry.tsx', { width: 640, height: 416, locale: 'zh-CN' });
    await app.waitFor('id:camera-tool-pen');
    await app.keyboard.press('f8');
    await app.press('id:camera-tool-pen');
    await app.waitFor('id:pen-edit');
    await app.keyboard.press(key);
    if (action === 'delete') await app.keyboard.press('backspace');
    await app.wait(200);
    const writes = app.requests().filter((r) => r.url.endsWith('/set_tsx_attr'));
    expect(writes.length).toBe(1);
    const d = JSON.parse(writes[0]!.body!).value;
    if (action === 'insert') expect(d.split('C').length).toBe(4);
    else expect(d.includes(result)).toBe(true);
  });

test('the compact preview offers the pen without a camera', async () => {
  const app = await open('./pen-entry.tsx', { width: 400, height: 600, locale: 'zh-CN' });
  await app.waitFor('id:camera-tool-pen');
  await app.keyboard.press('f1');
  await app.press('id:preview-tools');
  await app.waitFor('id:camera-tool-pen');
  await app.press('id:camera-tool-pen');
  await app.keyboard.press('escape');
  await app.keyboard.press('f6');
  await app.waitFor('id:pen-draft');
});

for (const action of ['anchor', 'handle', 'cancel'])
  test('edit an existing path: ' + action, async () => {
    const app = await open('./pen-entry.tsx', { width: 640, height: 416, colorScheme: 'light', locale: 'zh-CN' });
    await app.waitFor('id:camera-tool-pen');
    await app.keyboard.press('f8');
    await app.keyboard.press('g');
    await app.waitFor('id:pen-edit');
    const writes = () => app.requests().filter((r) => r.url.endsWith('/set_tsx_attr'));
    if (action === 'handle') await app.keyboard.press('f11');
    else {
      await app.keyboard.press('f9');
      await app.wait(100);
      expect(writes().length).toBe(0);
      if (action === 'anchor') await app.screenshot('../out/pen/anchor.png');
      if (action === 'cancel') await app.keyboard.press('escape');
      await app.keyboard.press('f10');
    }
    await app.wait(200);
    expect(writes().length).toBe(action === 'cancel' ? 0 : 1);
    if (action === 'cancel') return;
    const call = JSON.parse(writes()[0]!.body!);
    expect(call.element).toBe('curve');
    expect(call.attr).toBe('d');
    expect(call.value).toBe(
      action === 'anchor' ? '"M60 200 C120 80 200 30 260 90 C320 150 380 250 460 150"' : '"M60 200 C120 80 160 200 220 140 C280 80 380 250 460 150"',
    );
  });

for (const finish of ['enter', 'escape', 'f7', 'v'])
  for (const colorScheme of ['light', 'dark'] as const)
    test('finish pen with ' + finish + ' in ' + colorScheme, async () => {
      const app = await open('./pen-entry.tsx', { width: 640, height: 416, colorScheme, locale: 'zh-CN' });
      await app.waitFor('id:camera-tool-pen');
      await app.keyboard.press('g');
      await app.keyboard.press('f6');
      await app.waitFor('id:pen-draft');
      if (finish === 'enter') await app.screenshot('../out/pen/draft-' + colorScheme + '.png');
      await app.keyboard.press('backspace');
      expect(app.shows('id:pen-draft')).toBe(true);
      const writes = () => app.requests().filter((r) => r.url.endsWith('/write_tsx_nodes'));
      expect(writes().length).toBe(0);
      await app.keyboard.press(finish);
      await app.wait(100);
      expect(app.shows('id:pen-draft')).toBe(false);
      expect(writes().length).toBe(1);
      const call = JSON.parse(writes()[0]!.body!);
      expect(call.edit.node.tag).toBe('Path');
      expect(call.edit.node.attrs.d.includes('Z')).toBe(finish === 'f7');
    });
