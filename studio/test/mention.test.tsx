// The @ list: each piece of feedback on two lines, where it sits (the file and its time, then project › scene ›
// element) and what was said. nsh test --target web test/mention.test.tsx, against the seeded demo.
import { open, test } from 'nsh/test';

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`@ shows where feedback sits (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { width: 1440, height: 900, colorScheme, network: 'live' });
    await app.waitFor('id:composer', { timeout: 15000 });
    await app.wait(1500);
    await app.type('id:composer', '@反');
    await app.waitFor('id:suggestions', { timeout: 5000 });
    await app.wait(800);
    await app.screenshot(out(`mention-${colorScheme}`));
    await app.clear('id:composer');
  }, 60000);
