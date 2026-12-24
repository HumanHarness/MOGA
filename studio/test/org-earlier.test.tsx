// An organization that stopped because a charge failed, in Settings › 方案与账单 of the real Studio, against a Hub whose
// WorkOS and Waffo are stand-ins on this computer. Its owner cancels the old subscription (refused once, then waiting
// for the provider, then over) and pays again; stopped once more, they change the card and it opens by itself. Last, one
// whose first payment came and opened nothing yet sells nothing more.
// node test/hub-pay-serve.ts <home> 8791 prints the Hub (the engine reads no environment, so the ports are fixed); serve
// on 8790 with MOGA_HOME=<home> MOGA_HUB_URL=<hub>, then nsh test --target web test/org-earlier.test.tsx
import { expect, open, test } from 'nsh/test';

const SERVER = 'http://127.0.0.1:8790';
const KEYS = { up: 'f2', down: 'f3', over: 'f4', lost: 'f6', paid: 'f7', recover: 'f8', again: 'f9', held: 'f10', opened: 'f11' };

for (const [ui, colorScheme] of [
  ['zh-CN', 'light'],
  ['zh-CN', 'dark'],
  ['en', 'light'],
  ['en', 'dark'],
] as const)
  test(`a stopped organization is canceled and paid again, or its card changed, ${ui} ${colorScheme}`, async () => {
    const app = await open('./org-earlier-entry.tsx', {
      locale: ui,
      width: 1280,
      height: 900,
      colorScheme,
      network: 'live',
      storage: {
        'moga.server': SERVER,
        'moga.ask-analytics': 'off',
        'moga.settings': JSON.stringify({ ui }),
        'moga.launcher': 'off',
      },
    });
    /** Has the stand-in provider do a step (org-earlier-entry.tsx). */
    const waffo = async (step: keyof typeof KEYS): Promise<{ outcome?: string }> => {
      const before = app.storage()['test.waffo'];
      await app.keyboard.press(KEYS[step]);
      await app.waitUntil(() => app.storage()['test.waffo'] !== before, { timeout: 10000 });
      return JSON.parse(app.storage()['test.waffo']!) as { outcome?: string };
    };
    const shot = async (name: string) => {
      await app.wait(600);
      await app.screenshot(`../out/org-earlier/${name}-${ui}-${colorScheme}.png`);
    };
    const billing = async () => {
      await app.press('id:settings-nav-account');
      await app.press('id:settings-nav-billing');
    };
    await app.waitFor('id:rail-settings', { timeout: 60000 });
    await waffo('up');
    await app.press('id:rail-settings');
    await app.waitFor('id:settings-screen');
    await billing();
    await app.waitFor('id:org-cancel', { timeout: 15000 });
    // it says why, and offers what can be done about it, not paying a second time
    expect(app.shows('id:org-pay')).toBe(false);
    expect(app.shows('id:org-portal')).toBe(true);
    await shot('1-may-charge');

    await waffo('down');
    await app.press('id:org-cancel');
    await app.waitUntil(() => app.texts().some((t: string) => t.includes('Failed to cancel subscription')), { timeout: 10000 });
    await shot('2-refused');
    await waffo('up');
    await app.press('id:org-cancel');
    await app.waitUntil(() => !app.shows('id:org-portal'), { timeout: 10000 });
    expect(app.shows('id:org-pay')).toBe(false);
    await shot('3-canceling');

    // in one language the news comes, in the other it is lost and asking again finds out
    await waffo(ui === 'en' ? 'lost' : 'over');
    await app.press('id:org-cancel');
    await app.waitFor('id:org-pay', { timeout: 10000 });
    expect(app.shows('id:org-cancel')).toBe(false);
    await shot('4-over');

    await app.press('id:org-pay');
    await app.waitFor('id:team-step-pay', { timeout: 10000 });
    await app.press('id:team-pay');
    await app.wait(1500);
    expect((await waffo('paid')).outcome).toBe('applied');
    await app.waitFor('id:team-step-invite', { timeout: 30000 });
    await app.press('id:team-close');
    await billing();
    await app.waitFor('id:org-change-seats', { timeout: 10000 });
    await shot('5-open-again');

    await waffo('again');
    await billing();
    await app.waitUntil(() => app.shows('id:org-portal') && !app.shows('id:org-change-seats'), { timeout: 10000 });
    await app.press('id:org-portal');
    expect((await waffo('recover')).outcome).toBe('applied');
    await billing();
    await app.waitFor('id:org-change-seats', { timeout: 10000 });
    await shot('6-new-card');

    // a first payment that came and opened nothing yet: it says so, and sells nothing
    await waffo('held');
    await billing();
    await app.waitFor('id:org-state-pending', { timeout: 10000 });
    for (const id of ['org-pay', 'org-change-seats', 'team-pay']) expect(app.shows(`id:${id}`)).toBe(false);
    await shot('7-first-payment-held');
    await waffo('opened');
    // for the next language and scheme
    await waffo('again');
  }, 240000);
