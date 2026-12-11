// Home sign-in button, account-aware welcome, and actionable avatar across wide, narrow, and phone layouts:
// signed-out users see a directly visible 登录 button beside Settings before any project/activity exists; signing in
// through the existing WorkOS dialog immediately refreshes Home with the avatar and display-name welcome (never email);
// pressing the avatar opens Settings → 账号 directly; signing out restores the signed-out entry immediately.
// Against a running `moga serve` whose MOGA_HUB_URL is `pnpm hub:local --sign-in-as "Lin Chen"`.
//   nsh test --target web test/home-account.test.tsx
import { expect, open, test } from 'nsh/test';

const SERVER = 'http://127.0.0.1:8790';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const READY = {
  'moga.server': SERVER,
  'moga.ask-analytics': 'off',
  'moga.settings': ZH,
  'moga.onboarded': '1',
  'moga.setup': 'done',
  'moga.seen-version': '9.9.9',
};

test('home: signed-out sign-in entry, WorkOS sign-in refresh, avatar to Account, email-safe fallback, and sign-out', async () => {
  const app = await open('../App.tsx', { locale: 'zh-CN', width: 1440, height: 900, colorScheme: 'light', network: 'live', storage: READY });
  await app.waitFor('id:launch-sign-in', { timeout: 25000 });
  expect(app.shows('id:launch-settings')).toBe(true);
  expect(app.shows('id:launch-account')).toBe(false);
  expect(app.shows('id:launch-welcome')).toBe(false);
  // local project opening stays available while signed out
  expect(app.shows('id:launch-new')).toBe(true);
  expect(app.shows('id:launch-open')).toBe(true);

  // directly visible sign-in button opens the existing WorkOS sign-in dialog
  await app.press('id:launch-sign-in');
  await app.waitFor('id:sign-in-dialog', { timeout: 5000 });
  await app.press('id:sign-in-go');
  await app.waitFor('id:sign-in-code', { timeout: 5000 });
  await app.waitUntil(() => !app.shows('id:sign-in-dialog'), { timeout: 15000 });

  // Home immediately refreshes: avatar replaces sign-in button, personalized welcome shows without leaking email
  await app.waitFor('id:launch-account', { timeout: 10000 });
  await app.waitFor('id:launch-welcome', { timeout: 10000 });
  expect(app.shows('id:launch-sign-in')).toBe(false);
  expect(app.texts().some((t) => t.includes('欢迎回来，'))).toBe(true);
  expect(app.texts().some((t) => t.includes('@'))).toBe(false);

  // avatar opens Settings → 账号 directly
  await app.press('id:launch-account');
  await app.waitFor('id:account-page', { timeout: 10000 });
  await app.waitFor('id:account-page-sign-out', { timeout: 5000 });

  // if a profile name is an email address, Home falls back to the safe generic greeting and never shows email
  await app.clear('id:profile-name');
  await app.type('id:profile-name', 'lin@example.com');
  await app.press('id:profile-save');
  await app.waitFor('text:资料已保存', { timeout: 10000 });
  await app.press('id:settings-close');
  await app.waitUntil(() => !app.shows('id:home-settings'), { timeout: 5000 });
  await app.waitFor('id:launch-welcome', { timeout: 5000 });
  expect(app.texts()).toContain('欢迎回来');
  expect(app.texts().some((t) => t.includes('lin@example.com'))).toBe(false);

  // restore display name, then sign out and verify immediate signed-out refresh
  await app.press('id:launch-account');
  await app.waitFor('id:account-page', { timeout: 5000 });
  await app.clear('id:profile-name');
  await app.type('id:profile-name', 'Lin Chen');
  await app.press('id:profile-save');
  await app.waitFor('text:资料已保存', { timeout: 10000 });
  await app.press('id:account-page-sign-out');
  await app.waitFor('id:account-page-sign-in', { timeout: 5000 });
  await app.press('id:settings-close');
  await app.waitUntil(() => !app.shows('id:home-settings'), { timeout: 5000 });
  await app.waitFor('id:launch-sign-in', { timeout: 5000 });
  expect(app.shows('id:launch-account')).toBe(false);
  expect(app.shows('id:launch-welcome')).toBe(false);
}, 120000);

test('home: narrow and phone layout keep sign-in and avatar reachable without overlapping the logo', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 393,
    height: 852,
    colorScheme: 'dark',
    network: 'live',
    storage: { ...READY, 'moga.phone': 'on' },
  });
  await app.waitFor('id:launch-sign-in', { timeout: 25000 });
  const logo = app.layout('id:launch-logo')!;
  const actions = app.layout('id:launch-actions')!;
  expect(actions.x).toBeGreaterThanOrEqual(logo.x + logo.width);

  // sign in on phone layout
  await app.press('id:launch-sign-in');
  await app.waitFor('id:sign-in-dialog', { timeout: 5000 });
  await app.press('id:sign-in-go');
  await app.waitUntil(() => !app.shows('id:sign-in-dialog'), { timeout: 15000 });
  await app.waitFor('id:launch-account', { timeout: 10000 });
  await app.waitFor('id:launch-welcome', { timeout: 10000 });

  // avatar on phone opens Account detail directly (not the Settings list), and Back returns straight to Home
  await app.press('id:launch-account');
  await app.waitFor('id:phone-settings-page', { timeout: 10000 });
  await app.waitFor('id:account-page', { timeout: 5000 });
  await app.press('id:account-page-sign-out');
  await app.waitFor('id:account-page-sign-in', { timeout: 5000 });
  await app.press('id:phone-settings-back');
  await app.waitUntil(() => !app.shows('id:home-settings'), { timeout: 5000 });
  await app.waitFor('id:launch-sign-in', { timeout: 5000 });
}, 120000);
