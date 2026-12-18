import { expect, open, test } from 'nsh/test';
for (const name of ['fill', 'stroke', 'strokeWidth', 'd']) {
  test('timeline keys ' + name + ' at the playhead in layer time', async () => {
    const app = await open('./timeline-paint-entry.tsx', { width: 740, height: 670, locale: 'zh-CN' });
    const field = 'id:timeline-key-value-Logo/Leaf-' + name;
    const key = 'id:timeline-key-toggle-Logo/Leaf-' + name;
    await app.waitFor(key);
    const color = name === 'fill' || name === 'stroke';
    if (color) {
      await app.press(field);
      await app.waitFor(field + '-area');
      await app.wait(280);
      await app.screenshot('../out/pen/timeline-' + name + '.png');
      await app.drag(field + '-area', { x: 34, y: 14 });
    } else await app.press(key);
    await app.wait(250);
    const writes = app.requests().filter((r) => r.url.endsWith('/set_param'));
    expect(writes.length).toBe(1);
    const input = JSON.parse(writes[0]!.body!);
    expect(input.element).toBe('Logo/Leaf');
    expect(input.name).toBe(name);
    expect(input.t).toBe(1);
    if (color) expect(input.value.startsWith('#')).toBe(true);
    else if (name === 'd') expect(input.value.endsWith('30 30')).toBe(true);
    else expect(input.value).toBe(21);
  });
}
