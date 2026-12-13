// Feedback written on picked keyframes (docs/decisions/feedback.md §9, F5): a keyframe picked on the timeline shows the
// pick toolbar; C opens the words over the hand; the note sent points at that keyframe (a keys target) and its time is
// the keyframe's (list_notes shows the keys target). nsh test --target web test/key-note.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
for (const colorScheme of ['light', 'dark'] as const)
  test(`feedback on a picked keyframe points at it (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-clip-intro', { timeout: 10000 });
    // a keyframe on intro's scale, about 1 s in
    const ruler = app.layout('id:timeline-ruler')!;
    await app.drag('id:timeline-ruler', { x: -ruler.width * 0.4 });
    await app.press('id:timeline-open-intro');
    await app.waitFor('id:timeline-key-head-intro-scale', { timeout: 10000 });
    await app.press('id:timeline-key-toggle-intro-scale');
    await app.waitFor('id:timeline-key-intro-scale-0', { timeout: 10000 });
    await app.wait(800);
    try {
      // picked: the pick toolbar by the hand
      await app.drag('id:timeline-key-intro-scale-0', { x: 0, y: 0 });
      await app.waitFor('id:pick-toolbar', { timeout: 5000 });
      // C: the words, over the hand
      await app.keyboard.press('c');
      await app.waitFor('id:toolbar-draft', { timeout: 5000 });
      const key = app.layout('id:timeline-key-intro-scale-0')!;
      const words = app.layout('id:selection-toolbar')!;
      expect(words.y + words.height).toBeLessThan(key.y + key.height);
      const text = `这一下缩放太急 ${colorScheme}`;
      await app.type('id:toolbar-draft', text);
      await app.wait(300);
      await app.screenshot(out(`key-note-${colorScheme}`));
      await app.press('id:toolbar-send');
      // kept for the batch (its keys target: list_notes; add_note keys in test/feedback-carry.test.ts)
      await app.waitUntil(() => !app.shows('id:toolbar-draft') || app.value('id:toolbar-draft') === '', { timeout: 5000 });
      // 引用: the keyframe goes into the chat's composer as a quote naming its value (its keys target, as the prompt's <keys>)
      await app.keyboard.press('escape');
      await app.drag('id:timeline-key-intro-scale-0', { x: 0, y: 0 });
      await app.waitFor('id:pick-toolbar', { timeout: 5000 });
      await app.press('id:pick-quote');
      await app.waitUntil(() => app.texts().some((x) => x.startsWith('intro · scale')), { timeout: 5000 });
      await app.wait(300);
      await app.screenshot(out(`key-quote-${colorScheme}`));
    } finally {
      await app.keyboard.press('escape');
      await app.keyboard.press('escape');
      // the keyframe taken back out
      await app.keyboard.press('mod+z');
      await app.wait(1000);
    }
  });
