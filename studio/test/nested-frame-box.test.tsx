// An element inside groups, picked on the timeline, is outlined on the frame with its transform box (#1646): the
// timeline names it by its path of ids (`intro/intro-look/…/headline`), the stage by its own id, and the box it answers
// comes back under the path that was picked; wherever it is named, it is by its own name (#1690). Against a running
// `moga serve` on its default port with the demo seeded (node scripts/studio-seed.ts), whose teaser it opens. Pictures
// land in out/studio-nsh/nested-frame-box-*.png.
//   nsh test --target macos test/nested-frame-box.test.tsx   (or --target web)
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

test('a nested element picked on the timeline is outlined on the frame', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1600,
    height: 1000,
    colorScheme: 'light',
    network: 'live',
    storage: {
      'moga.ask-analytics': 'off',
      'moga.settings': ZH,
      'moga.launcher': 'off',
    },
  });
  await app.waitFor('id:stage-ready', { timeout: 30000 });
  await app.press('id:rail-timeline');
  // the headline is drawn from 0.3 s; at 1.6 s it is on screen
  await app.waitFor('id:timeline-ruler', { timeout: 10000 });
  const ruler = app.layout('id:timeline-ruler')!;
  await app.drag('id:timeline-ruler', { x: -ruler.width * 0.35 });
  await app.type('id:timeline-search', 'headline');
  const id = 'intro/intro-look/intro-frame/intro-world/headline';
  await app.waitFor(`id:timeline-clip-${id}`, { timeout: 10000 });
  await app.drag(`id:timeline-clip-${id}`, { x: 0, y: 0 });
  await app.waitFor('id:pick-toolbar', { timeout: 5000 });
  await app.waitFor(`id:picked-box-${id}`, { timeout: 10000 });
  await app.waitFor('id:transform-box', { timeout: 5000 });
  await app.wait(600);
  // the box, the pick's chip and the rest name it by itself, never by the groups it sits in (#1690): the path is the
  // key it is picked by, not a name
  expect(app.texts().some((t) => t.includes(id))).toBe(false);
  await app.screenshot(out('nested-frame-box'));
}, 120000);
