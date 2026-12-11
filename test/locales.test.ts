// The Studio's words (studio/locales/*.yml): every key comes in every language the Studio offers, with the same
// %{name} arguments, so a language never shows another's text or a raw `<locale>.<key>`.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { pickLanguage, UI_LANGUAGES } from '../studio/languages.ts';

const DIR = new URL('../studio/locales/', import.meta.url);
const LANGUAGES = ['en', 'zh', 'zh-Hant', 'ja', 'ko', 'es', 'de', 'fr', 'pt'];
// texts a language leaves empty on purpose: Japanese puts the verb after the @mention, so the lead-in is nothing
const EMPTY = new Set(['ja:guide.mention.lead', 'ko:guide.mention.lead']);
const args = (s: string) => [...s.matchAll(/%\{(\w+)\}/g)].map((m) => m[1]).sort();

const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.yml'));

test('every key is in every language, with the same arguments', () => {
  const problems: string[] = [];
  for (const f of files) {
    const words = parse(fs.readFileSync(new URL(f, DIR), 'utf8')) as Record<string, Record<string, string> | number>;
    assert.equal(words._version, 2, `${f} must declare NSH’s multilingual format`);
    for (const [key, texts] of Object.entries(words)) {
      if (key.startsWith('_') || typeof texts !== 'object') continue;
      const want = args(texts.en ?? '');
      for (const l of LANGUAGES) {
        const t = texts[l];
        if (typeof t !== 'string' || (t === '' && !EMPTY.has(`${l}:${key}`))) problems.push(`${path.basename(f)} ${key}: no ${l}`);
        else if (args(t).join() !== want.join()) problems.push(`${path.basename(f)} ${key}: ${l} has %{${args(t)}}, en has %{${want}}`);
      }
    }
  }
  assert.deepEqual(problems, []);
});

test('Settings offers each language the words come in', () => {
  const offered = UI_LANGUAGES.map((l) => pickLanguage([l.value], LANGUAGES));
  assert.deepEqual([...offered].sort(), [...LANGUAGES].sort());
});

test("a person's languages pick the first there are words for", () => {
  const pick = (...tags: string[]) => pickLanguage(tags, LANGUAGES);
  assert.equal(pick('fr-CA', 'en-US'), 'fr');
  assert.equal(pick('it-IT', 'de-DE'), 'de');
  assert.equal(pick('zh-CN'), 'zh');
  assert.equal(pick('zh-Hans-SG'), 'zh');
  // Traditional Chinese, as browsers (zh-TW, zh-HK) and systems (zh-Hant-TW) name it
  for (const t of ['zh-TW', 'zh-HK', 'zh-MO', 'zh-Hant', 'zh-Hant-TW']) assert.equal(pick(t), 'zh-Hant', t);
  assert.equal(pick('pt-BR'), 'pt');
  assert.equal(pick('pt-PT'), 'pt');
  assert.equal(pick('it-IT'), 'en');
});

// Short labels grow most in translation (W3C "Text size in translation": up to 200-300% under 10 characters), and a
// label that wraps in a narrow slot looks broken. Each slot below has a width; every language's label must fit it on
// one line. Width is estimated in ems: CJK and Hangul 1, capitals 0.68, other letters and digits 0.58, spaces 0.28.
const em = (s: string) =>
  [...s].reduce(
    (w, c) => w + (/[\u1100-\u11ff\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(c) ? 1 : /\s/.test(c) ? 0.28 : /[A-ZÀ-Þ]/.test(c) ? 0.68 : 0.58),
    0,
  );
const SLOTS: { what: string; keys: RegExp; ems: number }[] = [
  // the Control Rail: label-small under a 56px pill (プロジェクト and Bibliothek fit; フィードバック and Médiathèque do not)
  { what: 'rail label', keys: /^(panel\.\w+|rail\.(home|search|settings|close))$/, ems: 6.3 },
  // Settings' section list
  { what: 'settings section', keys: /^settings\.section\.\w+$/, ems: 12 },
];

test('labels in narrow slots fit on one line in every language', () => {
  const problems: string[] = [];
  for (const f of files) {
    const words = parse(fs.readFileSync(new URL(f, DIR), 'utf8')) as Record<string, Record<string, string> | number>;
    for (const [key, texts] of Object.entries(words)) {
      const slot = SLOTS.find((s) => s.keys.test(key));
      if (!slot || typeof texts !== 'object') continue;
      for (const l of LANGUAGES) {
        const t = texts[l] ?? '';
        if (em(t) > slot.ems) problems.push(`${key} ${l} "${t}": ${em(t).toFixed(1)} em, the ${slot.what} holds ${slot.ems}`);
      }
    }
  }
  assert.deepEqual(problems, []);
});
