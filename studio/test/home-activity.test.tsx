// The start screen's warm corner: a greeting from what the person has been doing, the last 7 days' editing, time with
// the AI, tokens and streak, and a square per day; pressing a square says what that day held. Serve with a MOGA home
// seeded by scripts/usage-seed.ts and scripts/activity-seed.ts.
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const READY = { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.onboarded': '1', 'moga.setup': 'done', 'moga.seen-version': '9.9.9' };

for (const colorScheme of ['light', 'dark'] as const)
  for (const [width, height] of [
    [1440, 900],
    [820, 1100],
  ] as const)
    test(`start screen greeting and heatmap ${width} (${colorScheme})`, async () => {
      const app = await open('../App.tsx', { locale: 'zh-CN', width, height, colorScheme, network: 'live', storage: READY });
      await app.waitFor('id:home-card', { timeout: 20000 });
      for (const id of ['edit', 'chat', 'tokens', 'streak', 'heatmap']) expect(app.shows(`id:home-${id}`)).toBe(true);
      await app.wait(3000); // the launch's zoom
      await app.screenshot(out(`home-activity-${width}-${colorScheme}`));
      if (width !== 1440) return;
      // an earlier day: what it held, under the squares
      const day = new Date(Date.now() - 9 * 86400e3);
      const pad = (x: number) => String(x).padStart(2, '0');
      await app.press(`id:home-day-${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`);
      await app.wait(300);
      await app.screenshot(out(`home-activity-day-${colorScheme}`));
    }, 60000);
