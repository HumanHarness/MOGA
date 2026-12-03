// A model service's whole list in Settings, in the same two-pane picker as the composer's (makers on the left, their
// models and the service each comes through on the right), picked by typing and the keys; and the composer's buttons:
// the model is picked, in that picker, from every model there is (Claude Code's and Codex's by their logins, each keyed service's), says its short
// name and folds to its mark when the chat panel is narrow; the approval choice is always its icon alone.
// nsh test --target web test/models.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts) served on
// 8790 whose MOGA home has OpenRouter set up with a key (any text: its catalogue answers without one, and the api engine
// only needs one to be ready): node cli/moga.ts set_provider --provider openrouter --key <key>.
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;
for (const colorScheme of ['light', 'dark'] as const)
  test(`a service's whole model list, by typing and the keys (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.press('id:rail-settings');
    await app.press('id:settings-nav-agent');
    await app.waitFor('id:settings-provider');
    await app.screenshot(out(`models-settings-${colorScheme}`));
    await app.press('id:settings-provider');
    await app.waitFor('id:settings-families');
    // the service's own list, all of it, read as soon as the page opens; the footer says how many
    await app.waitUntil(() => app.texts().some((t) => /OpenRouter 的 \d{3,} 个模型/.test(t)), { timeout: 15000 });
    await app.wait(300);
    await app.screenshot(out(`models-open-${colorScheme}`));
    // a maker on the left: its models, through every service that has them
    await app.press('id:settings-family-claude');
    await app.wait(300);
    await app.screenshot(out(`models-maker-${colorScheme}`));
    await app.press('id:settings-family-all');
    // typing narrows it; the arrows move the highlight and Return takes it
    await app.type('text:搜索模型或服务', 'deepseek');
    await app.wait(500);
    await app.screenshot(out(`models-typed-${colorScheme}`));
    expect(app.texts().some((t) => t.startsWith('openai/'))).toBe(false);
    await app.keyboard.press('down');
    await app.keyboard.press('down');
    await app.wait(200);
    await app.screenshot(out(`models-keys-${colorScheme}`));
    await app.keyboard.press('enter');
    await app.wait(300);
    await app.screenshot(out(`models-picked-${colorScheme}`));
    expect(app.shows('id:settings-families')).toBe(false);
  }, 60000);

for (const colorScheme of ['light', 'dark'] as const)
  test(`the composer's approval icon, and the model folding to its mark when narrow (${colorScheme})`, async () => {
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
    // the panel's divider, dragged: wide enough for every word first
    await app.drag('label:调整面板宽度', { x: 120 });
    await app.wait(500);
    // a model, never a product: Claude Code's and Codex's models by their logins (a subscription or an API key), then
    // each service with a key and every model it offers
    await app.press('id:engine-pick');
    await app.waitUntil(() => app.texts().some((t) => t.startsWith('Claude Code · ')), { timeout: 40000 });
    await app.wait(300);
    await app.screenshot(out(`composer-menu-${colorScheme}`));
    expect(app.texts().some((t) => /^Claude Code · (API|订阅)/.test(t))).toBe(true);
    // the same picker as Settings': the makers on the left, a maker's models through every service that has them
    expect(app.shows('id:engine-pick-families')).toBe(true);
    await app.press('id:engine-pick-family-claude');
    await app.wait(300);
    await app.screenshot(out(`composer-menu-maker-${colorScheme}`));
    expect(app.texts().some((t) => t.startsWith('OpenRouter'))).toBe(true);
    await app.press('id:engine-pick-family-all');
    // typing narrows all of them, by name or a pasted id
    await app.type('text:搜索模型或服务', 'deepseek/deepseek-v4.1-flash');
    await app.wait(400);
    await app.screenshot(out(`composer-menu-typed-${colorScheme}`));
    await app.press('text:DeepSeek V4.1 Flash');
    await app.wait(500);
    await app.screenshot(out(`composer-wide-${colorScheme}`));
    expect(app.texts().some((t) => /^v4\.1 flash$/i.test(t))).toBe(true);
    // the approval choice: its icon alone, never its words
    expect(app.shows('text:中高置信自动接受')).toBe(false);
    expect(app.shows('id:approval-pick')).toBe(true);
    // its menu names the four thresholds; 全部自动接受 shows a double check instead of the signal bars
    await app.press('id:approval-pick');
    await app.wait(300);
    await app.screenshot(out(`composer-approval-menu-${colorScheme}`));
    await app.press('text:全部自动接受');
    await app.wait(300);
    await app.screenshot(out(`composer-auto-${colorScheme}`));
    await app.press('id:approval-pick');
    await app.press('text:高置信自动接受');
    await app.wait(300);
    // narrower: the model keeps its short name, then folds to its mark
    await app.drag('label:调整面板宽度', { x: -160 });
    await app.wait(500);
    await app.screenshot(out(`composer-narrow-${colorScheme}`));
    expect(app.texts().some((t) => /^v4\.1 flash$/i.test(t))).toBe(true);
    await app.drag('label:调整面板宽度', { x: -100 });
    await app.wait(500);
    await app.screenshot(out(`composer-narrowest-${colorScheme}`));
    expect(app.texts().some((t) => /^v4\.1 flash$/i.test(t))).toBe(false);
  }, 60000);
