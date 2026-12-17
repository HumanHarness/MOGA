// Against a seeded Studio (scripts/studio-seed.ts --plain). No camera is opened.
import { expect, open, test } from 'nsh/test';
import { libraryBesideChat, quiet } from './place';

test('the preview keeps its tools accessible and panel handles still switch and drag', async () => {
  const app = await open('../App.tsx', {
    width: 900,
    height: 820,
    network: 'live',
    storage: {
      'moga.ask-analytics': 'off',
      'moga.launcher': 'off',
      'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
      'moga.layout.v2': JSON.stringify({
        layout: {
          t: 'split',
          id: 'root',
          axis: 'row',
          kids: [
            { t: 'stack', id: 'a', tabs: ['chat'] },
            { t: 'stack', id: 'b', tabs: ['preview'] },
          ],
        },
      }),
    },
  });
  await app.waitFor('id:stage-ready', { timeout: 30000 });
  await quiet(app);
  await app.press('id:preview-tools');
  await app.waitFor('id:preview-tools-panel');
  expect(app.shows('id:pick-tool-lasso')).toBe(true);
  await app.keyboard.press('escape');
  await app.waitUntil(() => !app.shows('id:preview-tools-panel'));
  await app.press('id:rail-library');
  await app.waitFor('id:panel-library');
  await app.press('id:handle-chat');
  await app.waitFor('id:panel-chat');
  await libraryBesideChat(app);
  await app.waitFor('id:panel-library');
  expect(app.shows('id:panel-chat')).toBe(true);
  await app.waitFor('id:header-more-preview');
  await app.press('id:header-more-preview');
  await app.waitFor('id:history-open');
  await app.screenshot('../out/studio-nsh/header-drag.png');
}, 100000);
