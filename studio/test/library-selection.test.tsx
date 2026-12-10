// Run on the web target against a copy of examples/tobs.
import { expect, open, test } from 'nsh/test';

for (const view of ['grid', 'list'] as const)
  test(`a mouse drag from empty space selects only the intersected library items in the ${view}`, async () => {
    const app = await open('../App.tsx', {
      width: 1280,
      height: 900,
      locale: 'en',
      network: 'live',
      storage: {
        'moga.settings': JSON.stringify({ ui: 'en' }),
        'moga.server': process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790',
        'moga.seen-version': '9.9.9',
        'moga.launcher': 'off',
        'moga.onboarded': '1',
        'moga.setup': 'done',
        'moga.ask-analytics': 'off',
        'moga.library-view': view,
      },
    });
    await app.waitFor('id:rail-library', { timeout: 30000 });
    await app.press('id:rail-library');
    await app.waitFor('id:browse-search');
    await app.type('id:browse-search', 'teaser');

    const item = (key: string) => `id:${view === 'grid' ? 'card' : 'item'}-${key}`;
    const first = item('composition-teaser');
    const second = item('composition-teaser-slash');
    const skill = item('skill-promo');
    const included = view === 'grid' ? first : second;
    const excluded = view === 'grid' ? second : first;
    const selected = (id: string) => !!app.accessibility(id)?.selected;
    await app.waitFor(skill);
    await app.waitUntil(() => (app.layout('id:library-empty-space')?.height ?? 0) > 100);
    await app.press(excluded);
    await app.waitUntil(() => selected(excluded));
    await app.drag(excluded, { x: 0, y: 80 });
    expect(selected(excluded)).toBe(true);
    expect(app.shows('id:picked-bar')).toBe(false);

    const empty = app.layout('id:library-empty-space')!;
    const target = app.layout(included)!;
    const by = { x: target.x + 6 - (empty.x + empty.width / 2), y: target.y + 6 - (empty.y + empty.height / 2) };
    await app.drag('id:library-empty-space', by);
    await app.waitFor('id:picked-bar');
    expect(selected(included)).toBe(true);
    expect(selected(skill)).toBe(true);
    expect(selected(excluded)).toBe(false);
    expect(app.shows('id:library-marquee')).toBe(false);
    await app.press('id:picked-clear');
    expect(selected(included)).toBe(false);
    expect(selected(skill)).toBe(false);
  }, 60000);
