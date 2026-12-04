// A model its service refuses for now: the reply says it plainly (rate limited until a time, or its quota used up) and
// the composer's model picker marks the model. nsh test --target web test/model-limit-shots.test.tsx, against a seeded
// demo (node scripts/studio-seed.ts) served on 8790 whose MOGA home has a custom service (set_provider --provider custom
// --url <mock>/v1) that answers 429: deepseek-v4.1-flash with Retry-After 1200, glm-5.3 with insufficient_quota.
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a rate-limited model and a used-up quota, in the reply and the picker (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    if (!app.shows('id:engine-pick')) await app.press('id:rail-chat');
    await app.waitFor('id:engine-pick');
    await app.drag('label:调整面板宽度', { x: 120 });
    await app.wait(300);
    const pick = async (model: string) => {
      // the first list waits on Claude Code's and Codex's logins: the menu is opened again until the service is in it
      for (let n = 0; ; n++) {
        await app.press('id:engine-pick');
        const listed = await app
          .waitUntil(() => app.texts().some((t) => t.startsWith('自定义')), { timeout: 15000 })
          .then(
            () => true,
            () => false,
          );
        if (listed) break;
        if (n >= 4) throw new Error('the custom service never came into the model menu');
        await app.keyboard.press('escape');
        await app.wait(500);
      }
      await app.type('text:搜索模型或服务', model);
      await app.wait(300);
      await app.keyboard.press('enter');
      await app.wait(300);
    };
    await pick('deepseek-v4.1-flash');
    await app.type('id:composer', '做一个 5 秒的片头');
    await app.keyboard.press('enter');
    await app.waitFor('id:reply-limit', { timeout: 30000 });
    await app.wait(500);
    expect(app.texts().some((t) => /触发了限流/.test(t))).toBe(true);
    await app.screenshot(out(`limit-rate-chat-${colorScheme}`));
    // the picker marks it until it can be tried again
    await app.press('id:engine-pick');
    await app.waitFor('id:engine-pick-families');
    await app.waitUntil(() => app.texts().some((t) => t.endsWith('恢复')), { timeout: 15000 });
    await app.wait(300);
    await app.screenshot(out(`limit-rate-picker-${colorScheme}`));
    await app.keyboard.press('escape');
    await app.wait(2500);
    await pick('glm-5.3');
    await app.type('id:composer', '换个模型再试试');
    await app.keyboard.press('enter');
    await app.waitUntil(() => app.texts().some((t) => /额度已用完/.test(t)), { timeout: 30000 });
    await app.wait(500);
    await app.screenshot(out(`limit-quota-chat-${colorScheme}`));
    await app.press('id:engine-pick');
    await app.waitFor('id:engine-pick-families');
    await app.wait(800);
    await app.screenshot(out(`limit-quota-picker-${colorScheme}`));
  }, 180000);
