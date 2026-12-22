import { expect, open, test } from 'nsh/test';

test('a pen stroke in a selected layer avoids path IDs in other layers', async () => {
  const app = await open('./pen-entry.tsx', { width: 740, height: 580, locale: 'zh-CN' });
  await app.waitFor('id:camera-tool-pen');
  await app.keyboard.press('g');
  await app.keyboard.press('Shift+F6');
  await app.keyboard.press('f6');
  await app.waitFor('id:pen-draft');
  await app.keyboard.press('f7');
  await app.wait(200);
  const writes = app.requests().filter((r) => r.url.endsWith('/write_tsx_nodes'));
  expect(writes.length).toBe(1);
  const { layer, edit } = JSON.parse(writes[0]!.body!).tsxEdit;
  expect(layer).toBe('target');
  expect(edit.node.id).toBe('path-2');
});

test('pen style presets stay local until a path closes', async () => {
  const app = await open('./pen-entry.tsx', { width: 740, height: 580, colorScheme: 'light', locale: 'zh-CN' });
  await app.waitFor('id:camera-tool-pen');
  await app.keyboard.press('g');
  await app.waitFor('id:pen-style');
  await app.wait(250);
  await app.press('id:pen-style');
  await app.wait(300);
  await app.screenshot('../out/pen/style-open.png');
  await app.waitFor('id:pen-stroke-width');
  await app.drag('id:pen-stroke-width', { x: 30 });
  await app.press('id:pen-fill-toggle');
  await app.waitUntil(() => !app.shows('id:pen-fill-color'));
  await app.screenshot('../out/pen/style.png');
  await app.keyboard.press('escape');
  await app.waitUntil(() => !app.shows('id:pen-style-panel'));
  await app.keyboard.press('f6');
  await app.waitFor('id:pen-draft');
  expect(app.requests().filter((r) => r.url.includes('/set_tsx_attr')).length).toBe(0);
  await app.keyboard.press('f7');
  await app.wait(150);
  const writes = app.requests().filter((r) => r.url.endsWith('/write_tsx_nodes'));
  expect(writes.length).toBe(1);
  const attrs = JSON.parse(writes[0]!.body!).tsxEdit.edit.node.attrs;
  expect(attrs.strokeWidth !== '{4}').toBe(true);
  expect(attrs.fill === undefined && attrs.d.includes('Z')).toBe(true);
});

for (const attr of ['fill', 'strokeWidth', 'stroke'])
  test('pen style edits only ' + attr + ' on an existing path', async () => {
    const app = await open('./pen-entry.tsx', { width: 740, height: 660, colorScheme: 'dark', locale: 'zh-CN' });
    await app.waitFor('id:camera-tool-pen');
    await app.keyboard.press('f12');
    await app.waitFor('id:pen-style');
    await app.press('id:pen-style');
    await app.waitFor('id:pen-stroke-width');
    const writes = () => app.requests().filter((r) => r.url.endsWith('/set_tsx_attr'));
    if (attr === 'strokeWidth') await app.drag('id:pen-stroke-width', { x: 30 });
    else if (attr === 'stroke') await app.press('id:pen-stroke-toggle');
    else {
      await app.press('id:pen-fill-color');
      await app.waitFor('id:pen-fill-color-area');
      await app.screenshot('../out/pen/style-picker.png');
      expect(writes().length).toBe(0);
      await app.drag('id:pen-fill-color-area', { x: 32, y: 15 });
    }
    await app.wait(200);
    expect(writes().length).toBe(1);
    const write = JSON.parse(writes()[0]!.body!).tsxEdit;
    expect(write.attr).toBe(attr);
    expect(write.element).toBe(attr === 'stroke' ? 'pen/painted' : 'painted');
    if (attr === 'stroke') expect(write.value).toBe(null);
  });

test('pen style adds stroke and width in one edit on a selected path', async () => {
  const app = await open('./pen-entry.tsx', { width: 740, height: 580, locale: 'zh-CN' });
  await app.waitFor('id:camera-tool-pen');
  await app.keyboard.press('f8');
  await app.waitFor('id:pen-style');
  await app.press('id:pen-style');
  await app.press('id:pen-stroke-toggle');
  await app.wait(150);
  const writes = app.requests().filter((r) => r.url.endsWith('/set_tsx_attrs'));
  expect(writes.length).toBe(1);
  const sets = JSON.parse(writes[0]!.body!).tsxEdit.sets;
  expect(sets[0].element).toBe('pen/curve');
  expect(sets[0].attr).toBe('stroke');
  expect(sets[1].value).toBe('{4}');
});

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
    const d = JSON.parse(writes[0]!.body!).tsxEdit.value;
    if (action === 'insert') expect(d.split('C').length).toBe(4);
    else expect(d.includes(result)).toBe(true);
  });

for (const [shape, action] of [
  ['open', 'anchor'],
  ['closed', 'handle'],
  ['closed', 'insert'],
  ['open', 'delete'],
] as const)
  test('keyed seven-point ' + shape + ' path ' + action, async () => {
    const app = await open('./pen-entry.tsx', { width: 640, height: 416, locale: 'zh-CN' });
    await app.waitFor('id:camera-tool-pen');
    for (let i = 0; i < (shape === 'open' ? 2 : 3); i++) await app.keyboard.press('f8');
    await app.keyboard.press('g');
    await app.waitFor('id:pen-edit');
    const writes = () => app.requests().filter((r) => r.url.endsWith('/set_tsx_attr'));
    if (action === 'anchor') {
      await app.keyboard.press('f9');
      expect(writes().length).toBe(0);
      await app.keyboard.press('f10');
    } else if (action === 'handle') await app.keyboard.press('f11');
    else if (action === 'insert') await app.keyboard.press('f5');
    else {
      await app.keyboard.press('f3');
      await app.keyboard.press('backspace');
    }
    await app.wait(250);
    expect(writes().length).toBe(1);
    const write = JSON.parse(writes()[0]!.body!).tsxEdit;
    expect(write.attr).toBe('d');
    expect(write.element).toBe('curve');
    const frames = write.value.match(/M[^']+/g) as string[];
    expect(frames.length).toBe(action === 'anchor' || action === 'handle' ? 3 : 2);
    for (const d of frames) {
      expect(d.endsWith('Z')).toBe(shape === 'closed');
      expect(d.match(/[MLC]/g)!.length).toBe(action === 'insert' ? 8 : action === 'delete' ? 6 : 7);
    }
    if (action === 'anchor') expect(frames[1]!.includes('260 90')).toBe(true);
    if (action === 'handle') expect(frames[1]!.includes('C280 80')).toBe(true);
    expect(write.value.includes('smooth')).toBe(true);
  });

test('the compact preview offers the pen without a camera', async () => {
  const app = await open('./pen-entry.tsx', { width: 400, height: 600, locale: 'zh-CN' });
  await app.waitFor('id:camera-tool-pen');
  await app.keyboard.press('f1');
  await app.waitFor('id:camera-tool-pen');
  await app.press('id:camera-tool-pen');
  await app.waitFor('id:pen-style');
  await app.press('id:pen-style');
  await app.waitFor('id:pen-fill-color');
  await app.keyboard.press('escape');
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
    const call = JSON.parse(writes()[0]!.body!).tsxEdit;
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
      const call = JSON.parse(writes()[0]!.body!).tsxEdit;
      expect(call.edit.node.tag).toBe('Path');
      expect(call.edit.node.attrs.d.includes('Z')).toBe(finish === 'f7');
      expect(call.edit.node.attrs.strokeWidth).toBe('{4}');
      expect('fill' in call.edit.node.attrs).toBe(finish === 'f7');
    });

for (const attr of ['fill', 'stroke', 'strokeWidth']) {
  for (const auto of [false, true])
    test('pen style key ' + attr + (auto ? ' inserts once on release' : ' starts at the playhead'), async () => {
      const app = await open('./pen-entry.tsx', { width: 740, height: 660, colorScheme: 'light', locale: 'zh-CN' });
      await app.waitFor('id:camera-tool-pen');
      await app.keyboard.press('f12');
      if (auto) await app.keyboard.press('f12');
      await app.waitFor('id:pen-style');
      await app.press('id:pen-style');
      const key = 'id:pen-' + attr + '-key';
      await app.waitFor(key);
      if (!auto) await app.press(key);
      else if (attr === 'strokeWidth') {
        await app.wait(300);
        await app.screenshot('../out/pen/style-keys.png');
        await app.drag('id:pen-stroke-width', { x: 30 });
      } else {
        await app.press('id:pen-' + attr + '-color');
        await app.waitFor('id:pen-' + attr + '-color-area');
        if (attr === 'stroke') await app.press('id:color-format-hsl');
        await app.drag('id:pen-' + attr + '-color-area', { x: 32, y: 15 });
      }
      await app.wait(200);
      const writes = app.requests().filter((r) => r.url.endsWith('/set_tsx_attr'));
      expect(writes.length).toBe(1);
      const write = JSON.parse(writes[0]!.body!).tsxEdit;
      expect(write.attr).toBe(attr);
      if (auto && attr !== 'strokeWidth') expect(write.value.includes('#')).toBe(true);
      expect(write.value.match(/at: [\d.]+/g).join(',')).toBe(auto ? 'at: 0,at: 1,at: 2' : 'at: 0');
    });
}

test('pen style key removes just the stop at the playhead', async () => {
  const app = await open('./pen-entry.tsx', { width: 740, height: 660, colorScheme: 'dark', locale: 'zh-CN' });
  await app.waitFor('id:camera-tool-pen');
  for (let i = 0; i < 3; i++) await app.keyboard.press('f12');
  await app.waitFor('id:pen-style');
  await app.press('id:pen-style');
  await app.waitFor('id:pen-fill-key');
  await app.wait(250);
  await app.screenshot('../out/pen/style-keys-dark.png');
  await app.press('id:pen-fill-key');
  await app.wait(200);
  const writes = app.requests().filter((r) => r.url.endsWith('/set_tsx_attr'));
  expect(writes.length).toBe(1);
  const write = JSON.parse(writes[0]!.body!).tsxEdit;
  expect(write.attr).toBe('fill');
  expect(write.value.match(/at: [\d.]+/g).join(',')).toBe('at: 0');
  expect(write.value.includes('{md.sys.color.primary}')).toBe(true);
});
