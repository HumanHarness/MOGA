// The beta lock: the unlock screen, a new member asked who they are, the waitlist form and what it says once sent, and
// Settings › Beta with the member's invite codes. Serve with a fresh MOGA home against a copy of the site's beta API (in
// HumanHarness/moga-site: `wrangler dev`) holding the two unused codes the test redeems:
//   wrangler d1 execute moga-beta --local --command "INSERT INTO codes (code, issuer, note, created_at) VALUES
//     ('MOGA-TEST-0001', 'admin', 'studio test', 0), ('MOGA-TEST-0002', 'admin', 'studio test', 0)"
//   MOGA_HOME=$(mktemp -d) MOGA_BETA_URL=http://127.0.0.1:8787 moga serve
// `moga.beta` turns the lock on in a build that would not ask (the test runs from source).
import { expect, open, test } from 'nsh/test';

const out = (name: string) => `../out/studio-nsh/${name}.png`;
for (const colorScheme of ['light', 'dark'] as const)
  test(`beta: locked until an invite code is redeemed, then invites in Settings (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1280,
      height: 860,
      colorScheme,
      network: 'live',
      storage: {
        'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
        'moga.launcher': 'off',
        'moga.seen-version': '99.0.0',
        'moga.onboarded': '1',
        'moga.beta': 'on',
        'moga.ask-analytics': 'off',
      },
    });
    await app.waitFor('id:beta-lock', { timeout: 30000 });
    await app.wait(600);
    await app.screenshot(out(`beta-lock-${colorScheme}`));
    // the language is there before any code: someone who cannot read this one switches it here
    await app.press('id:beta-lang');
    await app.waitFor('text:English', { timeout: 3000 });
    await app.wait(300);
    await app.screenshot(out(`beta-lang-${colorScheme}`));
    await app.keyboard.press('escape');
    await app.waitUntil(() => !app.shows('text:English'), { timeout: 3000 });

    // a code never used, by an email that never applied: asked who they are first
    // typed as a person might: lower case, no dashes
    await app.type('id:beta-code', colorScheme === 'light' ? 'mogatest0001' : 'mogatest0002');
    await app.type('id:beta-email', `ada-${colorScheme}@example.com`);
    await app.press('id:beta-unlock');
    await app.waitFor('id:beta-profile', { timeout: 15000 });
    await app.type('id:beta-name', 'Ada');
    await app.type('id:beta-about', '独立开发者，做开源工具');
    await app.type('id:beta-use-case', '给开源项目做发布视频和功能演示');
    await app.wait(300);
    await app.screenshot(out(`beta-profile-${colorScheme}`));

    // the waitlist instead: what was typed carries over; who they are from the tags people chose (with how many chose
    // each), a tag of their own typed in, where they publish, and one other way to reach them
    await app.press('id:beta-to-apply');
    await app.waitFor('id:beta-apply-form');
    await app.waitFor('id:beta-tag-youtuber');
    // a chosen tag brings the ones chosen with it, each round in a tint of its own (the local site's sample people)
    await app.press('id:beta-tag-vtuber');
    await app.waitFor('id:beta-tag-耳语', { timeout: 10000 });
    await app.press('id:beta-tag-asmr');
    await app.waitFor('id:beta-tag-雨声', { timeout: 10000 });
    await app.type('id:beta-tag-search-input', '开源作者');
    await app.wait(400);
    await app.screenshot(out(`beta-apply-tags-${colorScheme}`));
    await app.press('label:添加「开源作者」');
    await app.waitFor('id:beta-tag-开源作者');
    await app.press('id:beta-platform-youtube');
    await app.press('id:beta-platform-bilibili');
    await app.press('id:beta-reach-x');
    await app.type('id:beta-apply-contact', '@ada');
    await app.wait(300);
    await app.screenshot(out(`beta-apply-${colorScheme}`));
    await app.press('id:beta-apply-send');
    await app.waitFor('id:beta-sent', { timeout: 30000 });
    await app.wait(400);
    await app.screenshot(out(`beta-sent-${colorScheme}`));

    // back to the code, which unlocks
    await app.press('id:beta-sent-code');
    await app.press('id:beta-unlock');
    await app.wait(2000);
    expect(app.shows('id:beta-lock')).toBe(false);

    await app.press('id:rail-settings');
    await app.waitFor('id:settings-nav-beta');
    await app.press('id:settings-nav-beta');
    await app.waitFor('id:beta-invites-card', { timeout: 15000 });
    await app.wait(1200);
    await app.screenshot(out(`beta-settings-${colorScheme}`));
    await app.press('id:beta-sign-out');
  }, 120000);
