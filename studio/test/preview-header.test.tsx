import { expect, open, test } from 'nsh/test';

const history = Array.from({ length: 1200 }, (_, i) => ({
  id: 'c' + i,
  parent: 'c' + (i + 1),
  at: '2026-12-17T14:32:00Z',
  message: 'Version ' + i,
  op: 'edit',
  author: { kind: 'person' },
  changes: [],
}));
for (const width of [936, 360])
  test(
    'preview actions at ' + width,
    async () => {
      const app = await open('./preview-header-entry.tsx', {
        width,
        height: 680,
        locale: 'zh-CN',
        network: {
          'POST http://127.0.0.1:8790/p/pen/api/ops/history': (req) => {
            const { before, limit } = JSON.parse(req.body!);
            const start = before ? history.findIndex((c) => c.id === before) + 1 : 0;
            return { body: { ok: true, result: history.slice(start, start + limit) } };
          },
        },
      });
      await app.waitFor('id:export-video', { timeout: 20000 });
      await app.wait(500);
      await app.screenshot('../out/studio-nsh/preview-' + width + '.png');
      for (const id of [
        'camera-tool-select',
        'camera-tool-hand',
        'camera-tool-pen',
        'camera-tool-shape',
        'preview-tools',
        'presence-stack',
        ...(width > 360 ? ['preview-quality', 'preview-ratio'] : []),
        'header-more-preview',
        'export-video',
      ]) {
        const r = app.layout('id:' + id)!;
        expect(!!r).toBe(true);
        expect(Math.abs(r.y + r.height / 2 - 24) < 2).toBe(true);
        expect(r.x + r.width <= width).toBe(true);
      }
      expect(app.layout('id:camera-tool-pen')!.x < app.layout('id:camera-tool-shape')!.x).toBe(true);
      if (width === 936) expect(app.shows('text:640 × 360')).toBe(true);
      expect(app.shows('id:pick-tool-lasso')).toBe(false);
      await app.press('id:preview-tools');
      await app.waitFor('id:pick-tool-lasso');
      await app.press('id:pick-tool-lasso');
      await app.keyboard.press('escape');
      await app.press('id:camera-tool-hand');
      await app.press('id:camera-tool-select');
      await app.press('id:preview-tools');
      expect(app.accessibility('id:pick-tool-lasso')?.selected).toBe(true);
      await app.keyboard.press('escape');
      await app.press('id:camera-tool-pen');
      await app.waitFor('id:pen-style');
      if (width === 936) {
        const style = app.layout('id:pen-style')!;
        await app.press('id:pen-style');
        for (const value of ['9', '10', '100.3', '10000']) {
          await app.press('id:pen-stroke-width');
          await app.waitFor('id:pen-stroke-width-input');
          await app.clear('id:pen-stroke-width-input');
          await app.type('id:pen-stroke-width-input', value);
          await app.keyboard.press('enter');
          await app.waitFor('text:' + value + ' px');
          expect(app.layout('id:pen-style')!.width).toBe(style.width);
          expect(app.layout('id:pen-style')!.x).toBe(style.x);
        }
        await app.keyboard.press('escape');
      }
      await app.press('id:camera-tool-select');
      await app.press('id:header-more-preview');
      await app.waitFor('id:preview-history');
      await app.wait(400);
      await app.screenshot('../out/studio-nsh/preview-history-' + width + '.png');
      expect(app.layout('id:layer-source')!.y < app.layout('id:history-toggle')!.y).toBe(true);
      await app.waitFor('id:history-expand');
      expect(app.shows('id:history-version-c3')).toBe(false);
      await app.press('id:history-expand');
      await app.waitFor('id:history-filter');
      await app.waitFor('id:history-version-c3');
      expect(app.layout('id:history-recent')!.height).toBe(192);
      await app.screenshot('../out/studio-nsh/preview-long-' + width + '.png');
      expect(app.shows('id:history-version-c30')).toBe(false);
      await app.scroll('id:history-recent', 1000);
      await app.waitFor('id:history-version-c30');
      expect(app.layout('id:history-recent')!.height).toBe(192);
      await app.press('id:history-top');
      await app.waitUntil(() => Math.abs(app.layout('id:history-version-c0')!.y - app.layout('id:history-recent')!.y) < 2);
      await app.press('id:history-collapse');
      await app.waitFor('id:history-expand');
      await app.press('id:history-open');
      await app.waitFor('id:history-popup');
      expect(app.layout('id:history-popup')!.width <= width - 16).toBe(true);
    },
    90000,
  );
