// Run against examples/backgrounds, where Dot field is filed under backgrounds.
import { expect, open, test } from 'nsh/test';

for (const view of ['grid', 'list'] as const)
  test(`a component in the library ${view} and the @ picker goes into the composer`, async () => {
    const app = await open('../App.tsx', {
      locale: 'en',
      width: 1440,
      height: 900,
      network: 'live',
      storage: {
        'moga.settings': JSON.stringify({ ui: 'en' }),
        'moga.seen-version': '9.9.9',
        'moga.server': process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790',
        'moga.launcher': 'off',
        'moga.onboarded': '1',
        'moga.setup': 'done',
        'moga.ask-analytics': 'off',
        'moga.library-view': view,
      },
    });
    await app.waitFor('id:element-row-dots', { timeout: 20000 });
    await app.press('id:rail-library');
    await app.waitFor('id:browse-search');
    await app.type('id:browse-search', 'dot-field');
    await app.waitFor('id:cite-component-dot-field', { timeout: 10000 });
    await app.press('id:cite-component-dot-field');
    if (!app.shows('id:composer')) await app.press('id:rail-chat');
    const chips = 'id:composer >> id:draft-chip';
    await app.waitFor(chips, { timeout: 5000 });
    expect(app.shows('id:composer >> text:Dot field')).toBe(true);

    // The picker can reach a second component in the same folder by its tag.
    await app.type('id:composer', ' @mesh-gradient');
    await app.waitFor('id:option-component:mesh-gradient', { timeout: 5000 });
    await app.press('id:option-component:mesh-gradient');
    await app.waitUntil(() => app.count(chips) === 2, { timeout: 5000 });
  }, 60000);
