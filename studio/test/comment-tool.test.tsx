// The preview's press is for a comment or for drawing, one at a time (features/start-words.ts, camera-tool.tsx
// selectTool): 批注 puts the shape tool away, so a drag circles an area instead of drawing into the film; the shape tool
// closes the words, and they are there again with the next 批注.
import { expect, test } from 'nsh/test';
import { open } from './studio';
import { quiet } from './place';

test('批注 puts the shape tool away, and the shape tool the words', async () => {
  const app = await open('../App.tsx', { width: 1440, height: 900, locale: 'zh-CN', storage: { 'moga.settings': JSON.stringify({ ui: 'zh-CN' }) } });
  await app.staged({ timeout: 20000 });
  await quiet(app);
  await app.film('teaser');
  const selected = (tool: string) => app.accessibility(`id:camera-tool-${tool}`)?.selected;
  await app.waitFor('id:camera-tool-shape', { timeout: 10000 });
  await app.press('id:camera-tool-shape');
  await app.waitUntil(() => selected('shape') === true);
  await app.press('id:comment-frame');
  await app.waitFor('id:toolbar-draft', { timeout: 5000 });
  expect(selected('shape')).toBe(false);
  expect(selected('select')).toBe(true);
  await app.type('id:toolbar-draft', '这块太空');
  await app.press('id:camera-tool-shape');
  await app.waitUntil(() => !app.shows('id:toolbar-draft'));
  expect(selected('shape')).toBe(true);
  await app.press('id:comment-frame');
  await app.waitFor('id:toolbar-draft', { timeout: 5000 });
  expect(app.value('id:toolbar-draft')).toBe('这块太空');
});
