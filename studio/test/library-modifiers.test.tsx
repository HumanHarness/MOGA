// NSH's headless desktop host supports holding modifiers through a series of clicks and drags.
import { expect, open, test } from 'nsh/test';

for (const view of ['grid', 'list'] as const)
  test(`extend a selection with Shift and toggle with Ctrl in the library ${view}`, async () => {
    const app = await open('../App.tsx', {
      platform: 'macos',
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
    const press = (id: string) => app.press(view === 'grid' ? id.replace('id:card-', 'id:card-open-') : id);
    const drag = async () => {
      const blank = app.layout('id:library-empty-space')!;
      const target = app.layout(included)!;
      await app.drag('id:library-empty-space', { x: target.x + 6 - (blank.x + blank.width / 2), y: target.y + 6 - (blank.y + blank.height / 2) });
    };
    const withKey = async (key: string, gesture: () => Promise<void>) => {
      await app.keyboard.down(key);
      try {
        await gesture();
      } finally {
        await app.keyboard.up(key);
      }
    };
    const check = (...ids: string[]) => expect([first, second, skill].filter(selected)).toEqual([first, second, skill].filter((id) => ids.includes(id)));

    await press(excluded);
    await drag();
    check(included, skill);
    await withKey('shift', () => press(excluded));
    check(first, second);
    await withKey('ctrl', () => press(included));
    check(excluded);
    await withKey('shift', drag);
    check(first, second, skill);
    await withKey('ctrl', drag);
    check(excluded);
    await withKey('ctrl', () => press(skill));
    check(excluded, skill);
    await withKey('mod', drag);
    check(excluded, included);
    await withKey('mod', drag);
    check(excluded, skill);
  }, 90000);
