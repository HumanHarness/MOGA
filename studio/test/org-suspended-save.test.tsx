// A new project made in a suspended organization stays on this computer, and the Studio says why its save was refused:
// the organization is paused, never that the cloud space is full, and never nothing at all. Against a Hub whose WorkOS
// and Waffo are stand-ins on this computer: served as org-earlier.test.tsx says, its organization stopped as it starts.
// Pictures land in out/org-suspended/.
import { expect, open, test } from 'nsh/test';

for (const colorScheme of ['light', 'dark'] as const)
  test(`a project made in a suspended organization says why it is not saved there (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1280,
      height: 800,
      colorScheme,
      network: 'live',
      storage: {
        'moga.server': 'http://127.0.0.1:8790',
        'moga.ask-analytics': 'off',
        'moga.onboarded': '1',
        'moga.seen-version': '9.9.9',
        'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
      },
    });
    await app.waitFor('id:launch-new', { timeout: 60000 });
    await app.press('id:launch-new');
    await app.waitFor('id:home-new-places >> text:Acme', { timeout: 15000 });
    // a name of its own on every run: a project folder keeps its name
    await app.type('id:launch-field', `Film ${colorScheme} ${Date.now() % 100000}`);
    await app.press('id:home-new-places >> text:Acme');
    await app.press('id:launch-go');
    await app.waitUntil(() => app.texts().some((t: string) => t.includes('组织已暂停')), { timeout: 20000 });
    expect(app.texts().some((t: string) => t.includes('空间已满'))).toBe(false);
    await app.wait(300);
    await app.screenshot(`../out/org-suspended/refused-${colorScheme}.png`);
  }, 120000);
