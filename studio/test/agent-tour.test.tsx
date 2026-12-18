// A tour an agent writes on the spot (show_in_studio { tour }): the Studio plays it with the onboarding's pointer, each
// step's panel brought to the front, the window dimmed round the control, a press really pressing it.
// Against `moga serve` on its default port with the demo project (scripts/studio-seed.ts); the tour (agent-tour.json)
// is sent the way an agent sends it, through the operation, by scripts/tour-send.ts once each window is up:
//   node scripts/tour-send.ts studio/test/agent-tour.json &   cd studio && nsh test --target web test/agent-tour.test.tsx
import { expect, open, test } from 'nsh/test';

const out = (name: string) => `../out/agent-tour/${name}.png`;
const ZH = JSON.stringify({ ui: 'zh-CN' });

for (const colorScheme of ['light', 'dark'] as const)
  test(`a tour an agent wrote (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:rail-library', { timeout: 20000 });
    const shot = (name: string) => app.screenshot(out(`${name}-${colorScheme}`));
    await shot('0-before');
    // step 1 presses the rail's switch: the library opens
    await app.waitFor('id:guide-step-step-1', { timeout: 30000 });
    await app.waitFor('id:library-drop', { timeout: 20000 });
    await app.wait(300);
    await shot('1-library');
    // step 2 types into the library's search
    await app.waitUntil(() => (app.value('id:browse-search') ?? '') === '卡片', { timeout: 20000 });
    await shot('2-search');
    await app.waitUntil(() => app.texts().some((t) => t.startsWith('没有的素材')), { timeout: 20000 });
    await app.wait(900);
    await shot('3-import');
    // what the tour typed was only to show the search: it is gone once its step is over
    expect(app.value('id:browse-search') ?? '').toBe('');
    await app.waitUntil(() => app.texts().some((t) => t.startsWith('在预览里放一遍')), { timeout: 20000 });
    await app.wait(900);
    await shot('4-play');
    await app.waitUntil(() => app.texts().some((t) => t.startsWith('改过的每个版本')), { timeout: 20000 });
    await app.wait(900);
    await shot('5-history');
    // the chat's own control: the chat panel comes to the front
    await app.waitUntil(() => app.texts().some((t) => t.startsWith('开一个新对话')), { timeout: 20000 });
    await app.wait(900);
    await shot('6-chat');
    await app.waitFor('id:guide-finish', { timeout: 30000 });
    await shot('7-done');
    await app.press('id:guide-finish');
  }, 180000);
