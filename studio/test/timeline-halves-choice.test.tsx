// Headless NSH with a live --tracks seed. Reopen with only the device's saved values.
import { expect, open, test } from 'nsh/test';
import { openTimeline } from './open-timeline';

const choice = 'moga.timeline.halves';
const presets = 'moga.keys.presets';
const upper = 'id:timeline-clip-over-v1/shot-b';

async function start(storage: Record<string, string>) {
  const app = await open('../App.tsx', { platform: 'macos', width: 1600, height: 1000, locale: 'zh-CN', network: 'live', storage });
  await openTimeline(app, 'cut');
  return app;
}

for (const [tracks, next, enabled] of [
  ['jianying', 'premiere', true],
  ['premiere', 'jianying', false],
] as const)
  test(`explicit halves survive switching from ${tracks} to ${next} and reopening`, async () => {
    const app = await start({ 'moga.ask-analytics': 'off', 'moga.settings': '{"ui":"zh-CN"}', 'moga.launcher': 'off', [presets]: JSON.stringify({ tracks }) });
    expect(app.shows(upper)).toBe(enabled);
    expect(choice in app.storage()).toBe(false);
    await app.press('id:rail-settings');
    await app.press('id:settings-nav-keys');
    await app.waitFor('id:timeline-halves');
    await app.scroll('id:settings', app.layout('id:timeline-halves')!.y - 300);
    await app.wait(350);
    for (const value of [!enabled, enabled]) {
      await app.press('id:timeline-halves');
      await app.waitUntil(() => app.storage()[choice] === (value ? 'on' : 'off'));
    }
    await app.press('id:keys-preset-tracks-' + next);
    await app.waitUntil(() => app.storage()[presets] === JSON.stringify(next === 'jianying' ? {} : { tracks: next }));
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-clip-v1/shot-b');
    expect(app.shows(upper)).toBe(enabled);
    const again = await start(app.storage());
    expect(again.shows(upper)).toBe(enabled);
    expect(again.storage()[choice]).toBe(enabled ? 'on' : 'off');
  }, 90000);
