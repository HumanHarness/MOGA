// Words typed while conversations are being opened or made, with the server's answers coming in any order: the
// conversation asked for last is the one shown, and no word is lost or said twice (store.ts opening, typed-drafts.ts).
import { expect, open, test } from 'nsh/test';

const SEEDS = Array.from({ length: 12 }, (_, i) => i + 1);
/** A small seeded generator (mulberry32). */
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

for (const seed of SEEDS)
  test(`conversations opened, made and typed in, answered in any order (seed ${seed})`, async () => {
    const next = random(seed);
    const app = await open('./chat-opening-entry.tsx', { platform: 'macos', width: 900, height: 700, locale: 'zh-CN' });
    const said = (prefix: string) =>
      app
        .texts()
        .find((t) => t.startsWith(prefix))!
        .slice(prefix.length);
    const steps: string[] = ['load'];
    // the conversation asked for last ('a' is the project's last one), and what was typed since
    let asked = 'a';
    let since: string[] = [];
    const typed: { word: string; into?: string }[] = [];
    let made = 0;
    const settle = async () => {
      for (let i = 0; i < 80 && said('held ') !== '0'; i++) await app.press('id:answer-first');
      expect(said('held ')).toBe('0');
    };
    await app.press('id:load');
    for (let i = 0; i < 24; i++) {
      const step = ['type', 'type', 'answer-first', 'answer-last', 'answer-last', 'new', 'open-a', 'open-b'][Math.floor(next() * 8)]!;
      steps.push(step);
      if (step === 'type') {
        const word = `w${i}.`;
        await app.type('id:composer', word);
        typed.push({ word, into: steps.some((s) => s.startsWith('open')) && !asked.startsWith('new') ? asked : undefined });
        since.push(word);
      } else {
        await app.press(`id:${step}`);
        if (step === 'new') asked = `new-${++made}`;
        else if (step.startsWith('open')) asked = step.slice(5);
        if (!step.startsWith('answer')) since = [];
      }
    }
    await settle();
    const about = JSON.stringify({ seed, steps });
    if (said('shown ') !== asked) throw new Error(`shows ${said('shown ')}, not ${asked}: ${about}`);
    const words = () => app.value('id:composer') ?? '';
    for (const w of since) if (!words().includes(w)) throw new Error(`${w} is not in ${asked} ("${words()}"): ${about}`);
    // every conversation's words, by opening each
    const all: Record<string, string> = { [asked]: words() };
    for (const id of ['a', 'b']) {
      await app.press(`id:open-${id}`);
      await settle();
      all[id] = words();
    }
    for (const t of typed) {
      const holds = Object.keys(all).filter((id) => all[id]!.split(t.word).length > 1);
      const twice = holds.some((id) => all[id]!.split(t.word).length > 2);
      if (twice || holds.length > 1 || (t.into && holds[0] !== t.into)) throw new Error(`${t.word} is in ${holds}, not ${t.into}: ${about}`);
    }
  }, 60000);

test('a new conversation is about the composition on show, a TSX one too', async () => {
  const app = await open('./chat-opening-entry.tsx', { platform: 'macos', width: 900, height: 700, locale: 'zh-CN' });
  await app.press('id:film');
  await app.press('id:new');
  await app.press('id:answer-last');
  await app.waitFor('text:about teaser', { timeout: 3000 });
});

test('the @ list stays while the conversation typed into comes', async () => {
  const app = await open('./chat-opening-entry.tsx', { platform: 'macos', width: 900, height: 700, locale: 'zh-CN' });
  await app.press('id:load');
  await app.type('id:composer', 'see @ct');
  // the list's own rows, asked last, are there before the conversation is
  for (let i = 0; i < 4 && !app.shows('id:suggestions'); i++) await app.press('id:answer-last');
  await app.waitFor('id:suggestions', { timeout: 3000 });
  for (let i = 0; i < 8 && !app.shows('text:shown a'); i++) await app.press('id:answer-first');
  await app.waitFor('text:shown a', { timeout: 3000 });
  await app.wait(500);
  expect(app.shows('id:suggestions')).toBe(true);
});

for (const seed of SEEDS)
  test(`the list opened while a conversation is on its way stays open, and closes for one picked with it open (seed ${seed})`, async () => {
    const next = random(seed);
    const app = await open('./chat-opening-entry.tsx', { platform: 'macos', width: 900, height: 700, locale: 'zh-CN' });
    const held = () => app.texts().find((t) => t.startsWith('held '))!;
    const steps: string[] = ['load'];
    let listed = false;
    await app.press('id:load');
    for (let i = 0; i < 16; i++) {
      const step = ['list', 'list', 'answer-first', 'answer-last', 'new', 'open-a', 'open-b'][Math.floor(next() * 7)]!;
      if (step === 'list' && app.shows('id:session-list')) continue;
      steps.push(step);
      await app.press(step === 'list' ? 'id:sessions' : `id:${step}`);
      if (!step.startsWith('answer')) listed = step === 'list';
    }
    for (let i = 0; i < 80 && held() !== 'held 0'; i++) await app.press('id:answer-first');
    expect(held()).toBe('held 0');
    if (app.shows('id:session-list') !== listed) throw new Error(`the list is ${listed ? 'closed' : 'open'}: ${JSON.stringify({ seed, steps })}`);
  }, 60000);

test('the list opened while the project opens its last conversation stays open', async () => {
  const app = await open('./chat-opening-entry.tsx', { platform: 'macos', width: 900, height: 700, locale: 'zh-CN' });
  await app.press('id:load');
  await app.press('id:sessions');
  for (let i = 0; i < 20 && !app.texts().includes('held 0'); i++) await app.press('id:answer-first');
  expect(app.texts()).toContain('shown a');
  expect(app.shows('id:session-list')).toBe(true);
});

test('what goes into the composer in the same turn as a conversation comes is kept', async () => {
  const app = await open('./chat-opening-entry.tsx', { platform: 'macos', width: 900, height: 700, locale: 'zh-CN' });
  const settle = async () => {
    for (let i = 0; i < 20 && !app.texts().includes('held 0'); i++) await app.press('id:answer-first');
  };
  // before the project's last conversation is known: it comes along
  await app.press('id:at-open-a');
  await settle();
  expect(app.value('id:composer')).toBe('@');
  // from one conversation to another: it stays with the first
  await app.press('id:open-b');
  await settle();
  await app.press('id:at-open-a');
  await settle();
  expect(app.value('id:composer')).toBe('@');
  await app.press('id:open-b');
  await settle();
  expect(app.value('id:composer')).toBe('@');
});

test('the list says there is no conversation only once they are read', async () => {
  const app = await open('./chat-opening-entry.tsx', { platform: 'macos', width: 900, height: 700, locale: 'zh-CN' });
  await app.press('id:load');
  await app.press('id:sessions');
  await app.waitFor('id:sessions-loading');
  expect(app.shows('text:还没有对话')).toBe(false);
  for (let i = 0; i < 6 && app.shows('id:sessions-loading'); i++) await app.press('id:answer-first');
  await app.waitFor('id:session-a', { timeout: 3000 });
});
