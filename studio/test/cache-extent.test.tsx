import { expect, open, test } from 'nsh/test';
import { THEMES } from './pictures';

for (const colorScheme of THEMES)
  test(`cache lanes keep their scale on a longer ruler (${colorScheme})`, async () => {
    const app = await open('./cache-extent-entry.tsx', { width: 900, height: 120, colorScheme });
    await app.waitFor('id:timeline-cache-memory', { timeout: 5000 });
    for (const [tier, left, width] of [
      ['memory', 400, 200],
      ['disk', 500, 10],
    ] as const) {
      const id = 'id:timeline-cache-' + tier;
      expect(app.count(id)).toBe(1);
      const rect = app.layout(id)!;
      expect(Math.abs(rect.x - left)).toBeLessThan(1);
      expect(Math.abs(rect.width - width)).toBeLessThan(1);
    }
  });
