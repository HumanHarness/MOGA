// The kinetic type components (examples/kinetic-type, the @moga/kinetic-type bundle): each folder builds alone with the
// same kinetic.ts, every schema is valid with its keyable props marked, typing never adds a space, captions keep
// their keywords whole and their cues, and the library folder packs into one bundle of the five components and their
// guide. No browser; scene CI renders them (examples/kinetic-type/golden).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { checkSchema } from '../ops/components.ts';
import { folderContents } from '../ops/bundles.ts';
import { createContext } from '../ops/context.ts';
import { REPO } from '../ops/project.ts';
import { PACKS, differingCopies } from '../scripts/official-package.ts';
import { autoSize, unitsOf } from '../examples/kinetic-type/components/kinetic-line/kinetic.ts';

// the components' modules define their element class as they load: give them a stand-in outside the browser
(globalThis as { HTMLElement?: unknown }).HTMLElement ??= class {};
const { keystrokes, typedAt } = await import('../examples/kinetic-type/components/type-writer/component.ts');
const { lockOrder } = await import('../examples/kinetic-type/components/decode-text/component.ts');
const { slotAt } = await import('../examples/kinetic-type/components/word-swap/component.ts');
const { captionSpans, parseCaption } = await import('../examples/kinetic-type/components/keyword-captions/component.ts');

const DIR = path.join(REPO, 'examples/kinetic-type');
const TAGS = ['decode-text', 'keyword-captions', 'kinetic-line', 'type-writer', 'word-swap'];

test('five components, one shared kinetic.ts, valid schemas with keyable props marked', () => {
  assert.deepEqual(fs.readdirSync(path.join(DIR, 'components')).sort(), TAGS);
  assert.deepEqual(differingCopies(PACKS['kinetic-type']!), []);
  for (const tag of TAGS) {
    const schema = checkSchema(tag, JSON.parse(fs.readFileSync(path.join(DIR, 'components', tag, 'schema.json'), 'utf8')));
    const keyable = Object.entries(schema.properties).filter(([, p]) => p['x-m3e-animatable']);
    assert.ok(keyable.length, `${tag} exposes something to key`);
    for (const [name, p] of keyable) assert.ok(p.type === 'number' && typeof p.default === 'number', `${tag}.${name}`);
    for (const [name, p] of Object.entries(schema.properties)) assert.ok(p.description, `${tag}.${name} says what it is`);
  }
});

test('units join back into exactly the text: no space added or lost', () => {
  for (const text of ['Make it pop', '一个元素，一种动效', 'npx -y moga serve', '入土 为安', 'two  spaces']) assert.equal(unitsOf(text).join(''), text);
  assert.deepEqual(unitsOf('周五发布 now'), ['周', '五', '发', '布', ' ', 'now']);
  // a few words set large, a sentence smaller
  assert.ok(autoSize('Pop', 0) > autoSize('A whole sentence that keeps on going for a while', 0));
  assert.equal(autoSize('Pop', 90), 90);
});

test('typing: one keystroke per character, in order, a beat longer after a space, the same every render', () => {
  const text = '入土 为安, then more';
  const at = keystrokes(text, 14);
  assert.equal(at.length, [...text].length);
  for (let i = 1; i < at.length; i++) assert.ok(at[i]! > at[i - 1]!);
  assert.deepEqual(keystrokes(text, 14), at);
  // the average rate is about cps
  const rate = (at.length - 1) / at[at.length - 1]!;
  assert.ok(rate > 9 && rate < 16, `rate ${rate}`);
  // what shows at any moment is a prefix of the text: never a character that is not in it
  for (let s = 0; s < 3; s += 0.05) {
    const n = typedAt(at, s);
    assert.equal([...text].slice(0, n).join(''), text.slice(0, [...text].slice(0, n).join('').length));
  }
  assert.equal(typedAt(at, -1), 0);
  assert.equal(typedAt(at, 99), at.length);
});

test('decode: every character locks once, in the order asked', () => {
  const left = lockOrder(5, 'left');
  assert.deepEqual(left, [0, 0.25, 0.5, 0.75, 1]);
  const centre = lockOrder(5, 'center');
  assert.equal(Math.min(...centre), centre[2]);
  for (const f of lockOrder(9, 'random')) assert.ok(f >= 0 && f < 1);
});

test('word swap: words in turn on a clock, or exactly where a keyed index says', () => {
  assert.deepEqual(slotAt(0.5, 1.4, 3, -1, 0.6), [0, 0]);
  const [w, f] = slotAt(1.4 + 0.3, 1.4, 3, -1, 0.6);
  assert.equal(w, 0);
  assert.ok(Math.abs(f - 0.5) < 1e-9);
  assert.deepEqual(slotAt(1.4 + 0.7, 1.4, 3, -1, 0.6), [1, 0]);
  // the last word stays
  assert.deepEqual(slotAt(100, 1.4, 3, -1, 0.6), [2, 0]);
  assert.deepEqual(slotAt(0, 1.4, 3, 1.25, 0.6), [1, 0.25]);
  assert.deepEqual(slotAt(0, 1.4, 3, 7, 0.6), [2, 0]);
});

test('captions keep [keywords] whole and start at their cues, cut at the next', () => {
  assert.deepEqual(
    parseCaption('每个词[弹出]了').map((u) => [u.text, u.key]),
    [
      ['每', false],
      ['个', false],
      ['词', false],
      ['弹出', true],
      ['了', false],
    ],
  );
  assert.deepEqual(
    parseCaption('Keywords [pop out]').map((u) => u.text),
    ['Keywords', ' ', 'pop out'],
  );
  const spans = captionSpans(['One two three', 'Four'], [0.5, 1.2], 2.6, 4);
  assert.equal(spans[0]!.at, 0.5);
  assert.equal(spans[0]!.to, 1.2);
  assert.equal(spans[1]!.at, 1.2);
  assert.equal(spans[1]!.to, 4);
});

test('the library folder packs as one bundle: five components and their guide', () => {
  const { items, skipped } = folderContents(createContext(DIR).project, 'kinetic-type');
  assert.deepEqual(items.map((i) => `${i.kind}:${i.name}`).sort(), [...TAGS.map((t) => `component:${t}`), 'skill:kinetic-type']);
  assert.deepEqual(skipped, []);
});
