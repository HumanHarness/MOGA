// Against examples/tobs in a running MOGA server. NSH's headless host sends a real modifier click.
import { expect, open, test } from 'nsh/test';

for (const view of ['list', 'grid'] as const)
  test(`library bulk actions float over the ${view}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'en-US',
      platform: 'macos',
      width: 1440,
      height: 900,
      network: 'live',
      storage: {
        'moga.ask-analytics': 'off',
        'moga.settings': JSON.stringify({ ui: 'en' }),
        'moga.launcher': 'off',
        'moga.library-view': view,
      },
    });
    await app.waitFor('id:rail-library', { timeout: 20000 });
    await app.press('id:rail-library');
    const item = view === 'list' ? 'id:item-' : 'id:card-open-';
    const first = item + 'composition-teaser';
    const second = item + 'asset-botCard';
    await app.waitFor(first, { timeout: 10000 });
    await app.press(first);
    if (view === 'list') expect(app.shows('id:move-composition-teaser')).toBe(true);
    expect(app.shows('id:picked-bar')).toBe(false);

    const itemY = app.layout(first)!.y;
    const searchY = app.layout('id:browse-search')!.y;
    const addSecond = async () => {
      await app.keyboard.down('mod');
      await app.press(second);
      await app.keyboard.up('mod');
      await app.waitFor('id:picked-bar', { timeout: 3000 });
    };
    await addSecond();
    expect(app.layout(first)!.y).toBe(itemY);
    expect(app.layout('id:browse-search')!.y).toBe(searchY);
    if (view === 'list') expect(app.shows('id:move-composition-teaser')).toBe(false);
    await app.press('id:picked-clear');
    expect(app.shows('id:picked-bar')).toBe(false);
    expect(app.layout(first)!.y).toBe(itemY);
    expect(app.layout('id:browse-search')!.y).toBe(searchY);

    await app.press(first);
    await addSecond();
    const bar = app.layout('id:picked-bar')!;
    const pane = app.layout('id:browser')!;
    expect(pane.y + pane.height - (bar.y + bar.height)).toBe(bar.x - pane.x);
    await app.drag('label:Resize panel width', { x: 78 });
    expect(app.layout('id:picked-bar')!.width > bar.width).toBe(true);
    await app.scroll('id:browser', 600);
    expect(app.layout('id:picked-bar')!.y).toBe(bar.y);
    await app.press('id:picked-cite');
    await app.press('id:rail-chat');
    await app.waitUntil(() => app.count('id:composer >> id:draft-chip') === 2, { timeout: 5000 });
    expect(app.shows('id:composer >> text:botCard')).toBe(true);
    expect(app.shows('id:composer >> text:Tobs teaser') || app.shows('id:composer >> text:teaser')).toBe(true);

    await app.press('id:rail-library');
    await app.press(first);
    expect(app.shows('id:picked-bar')).toBe(false);
  }, 90000);
