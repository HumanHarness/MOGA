// The callout components (examples/callouts, the @moga/callouts bundle): each folder builds alone with the same
// note.ts, every schema is valid with its keyable props marked, marks are found in order and keep the text whole,
// strokes are the same every render, steps and items parse as written, the flow runs once in order, arrows leave the
// note toward the target, and the library folder packs into one bundle of the five components and their guide.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { checkSchema } from '../ops/components.ts';
import { folderContents } from '../ops/bundles.ts';
import { createContext } from '../ops/context.ts';
import { REPO } from '../ops/project.ts';
import { PACKS, differingCopies } from '../scripts/official-package.ts';

// the components' modules define their element class as they load: give them a stand-in outside the browser
(globalThis as { HTMLElement?: unknown }).HTMLElement ??= class {};
const { runsOf, marksOf, strokeOf } = await import('../examples/callouts/components/marker-text/component.ts');
const { stepsOf, progressAt } = await import('../examples/callouts/components/step-flow/component.ts');
const { itemsOf, seatOf } = await import('../examples/callouts/components/hub-spokes/component.ts');
const { edgeToward, arcOf } = await import('../examples/callouts/components/arrow-note/component.ts');

const DIR = path.join(REPO, 'examples/callouts');
const TAGS = ['arrow-note', 'chapter-card', 'hub-spokes', 'marker-text', 'step-flow'];

test('five components, one shared note.ts, valid schemas with keyable props marked', () => {
  assert.deepEqual(fs.readdirSync(path.join(DIR, 'components')).sort(), TAGS);
  assert.deepEqual(differingCopies(PACKS.callouts!), []);
  for (const tag of TAGS) {
    const schema = checkSchema(tag, JSON.parse(fs.readFileSync(path.join(DIR, 'components', tag, 'schema.json'), 'utf8')));
    const keyable = Object.entries(schema.properties).filter(([, p]) => p['x-m3e-animatable']);
    assert.ok(keyable.length, `${tag} exposes something to key`);
    for (const [name, p] of keyable) assert.ok(p.type === 'number' && typeof p.default === 'number', `${tag}.${name}`);
    for (const [name, p] of Object.entries(schema.properties)) assert.ok(p.description, `${tag}.${name} says what it is`);
  }
});

test('marks are found left to right and the runs join back into exactly the text', () => {
  const text = 'Edit once, ship everywhere, once more';
  const runs = runsOf(text, marksOf('once, everywhere, once'));
  assert.equal(runs.map((r: { text: string }) => r.text).join(''), text);
  assert.deepEqual(
    runs.filter((r: { mark: number }) => r.mark >= 0).map((r: { text: string; mark: number }) => [r.text, r.mark]),
    [
      ['once', 0],
      ['everywhere', 1],
      ['once', 2],
    ],
  );
  // a mark that is not there is skipped, the rest still found
  assert.equal(runsOf('Ship it', marksOf('nope, it')).filter((r: { mark: number }) => r.mark >= 0).length, 1);
});

test('a hand-drawn stroke is the same every render, and differs per mark', () => {
  for (const style of ['highlight', 'underline', 'circle', 'strike'] as const) {
    assert.equal(strokeOf(style, 10, 20, 300, 90, 1), strokeOf(style, 10, 20, 300, 90, 1));
    assert.notEqual(strokeOf(style, 10, 20, 300, 90, 1), strokeOf(style, 10, 20, 300, 90, 2));
  }
});

test('steps and items parse as written', () => {
  assert.deepEqual(stepsOf('Write: a sentence, Render, Share: one link'), [
    { label: 'Write', detail: 'a sentence' },
    { label: 'Render', detail: '' },
    { label: 'Share', detail: 'one link' },
  ]);
  assert.deepEqual(itemsOf('Figma, Slack,\nNotion'), ['Figma', 'Slack', 'Notion']);
});

test('the flow runs once, in order, from -1 to the last step', () => {
  const ease = (s: number, dur: number) => Math.min(1, Math.max(0, s / dur));
  let last = -Infinity;
  for (let s = -1; s < 6; s += 0.05) {
    const p = progressAt(4, s, 0.8, ease);
    assert.ok(p >= last - 1e-9 && p >= -1 && p <= 3);
    last = p;
  }
  assert.equal(progressAt(4, -1, 0.8, ease), -1);
  assert.equal(progressAt(4, 10, 0.8, ease), 3);
});

test('items sit round the hub clockwise from the top; an arrow leaves the note toward its target', () => {
  const [x0, y0] = seatOf(0, 5, 100, 100);
  assert.ok(Math.abs(x0) < 1e-9 && y0 < 0, 'an odd count starts straight above');
  const [x1] = seatOf(1, 5, 100, 100);
  assert.ok(x1 > 0, 'then goes clockwise');
  const [ax, ay] = edgeToward(0, 0, 100, 40, 500, 0, 10);
  assert.deepEqual([ax, ay], [110, 0]);
  const { d } = arcOf(0, 0, 100, 0, 0);
  assert.match(d, /^M0\.0,0\.0 Q50\.0,0\.0 100\.0,0\.0$/);
});

test('the library folder packs as one bundle: five components and their guide', () => {
  const { items, skipped } = folderContents(createContext(DIR).project, 'callouts');
  assert.deepEqual(items.map((i) => `${i.kind}:${i.name}`).sort(), [...TAGS.map((t) => `component:${t}`), 'skill:callouts']);
  assert.deepEqual(skipped, []);
});
