import { expect, open, test } from 'nsh/test';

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
