// The motion components (examples/motion, the @moga/motion bundle): each folder builds alone with the same motion.ts,
// every schema is valid with its keyable props marked, holds follow the element's end, and the library folder packs
// into one bundle of the six components and their guide. No browser; scene CI renders them (examples/motion/golden).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkSchema } from '../ops/components.ts';
import { folderContents } from '../ops/bundles.ts';
import { createContext } from '../ops/context.ts';
import { REPO } from '../ops/project.ts';
import { leaveAt, readTime, staggerOf, unitsOf, type Ctx } from '../examples/motion/components/title-card/motion.ts';

const DIR = path.join(REPO, 'examples/motion');
const TAGS = ['end-card', 'list-reveal', 'lower-third', 'quote-card', 'subtitle-track', 'title-card'];

test('six components, one shared motion.ts, valid schemas with keyable props marked', () => {
  assert.deepEqual(fs.readdirSync(path.join(DIR, 'components')).sort(), TAGS);
  const shared = fs.readFileSync(path.join(DIR, 'components/title-card/motion.ts'), 'utf8');
  for (const tag of TAGS) {
    assert.equal(fs.readFileSync(path.join(DIR, 'components', tag, 'motion.ts'), 'utf8'), shared, `${tag}/motion.ts`);
    const schema = checkSchema(tag, JSON.parse(fs.readFileSync(path.join(DIR, 'components', tag, 'schema.json'), 'utf8')));
    const keyable = Object.entries(schema.properties).filter(([, p]) => p['x-m3e-animatable']);
    assert.ok(keyable.length, `${tag} exposes something to key`);
    for (const [name, p] of keyable) assert.ok(p.type === 'number' && typeof p.default === 'number', `${tag}.${name}`);
    for (const [name, p] of Object.entries(schema.properties)) assert.ok(p.description, `${tag}.${name} says what it is`);
  }
});

test('a part leaves so it is gone at the element end, but never before it has been read', () => {
  const ctx = (duration: number) => ({ duration }) as Ctx;
  assert.equal(leaveAt(ctx(6), 1.5, 0, 3, 0.5), 5.5);
  // an element too short for its words still holds 1.5 s after landing
  assert.equal(leaveAt(ctx(2), 1.5, 0, 3, 0.5), 3);
  // a hold given wins; no end, its reading time
  assert.equal(leaveAt(ctx(10), 1.5, 2, 3, 0.5), 3.5);
  assert.equal(leaveAt(ctx(Infinity), 1.5, 0, 3, 0.5), 4.5);
});

test('reading time and units follow the language', () => {
  assert.equal(readTime('Ship it'), 1.5);
  assert.ok(Math.abs(readTime('We cut release prep from a day to ten minutes.') - (0.6 + 10 / 3)) < 1e-9);
  assert.deepEqual(unitsOf('周五发布 now'), ['周', '五', '发', '布', ' ', 'now']);
  // a long line is squeezed so it arrives within 0.6 s
  assert.ok(staggerOf(30, false) * 29 <= 0.6 + 1e-9);
});

test('the library folder packs as one bundle: six components and their guide', () => {
  const { items, skipped } = folderContents(createContext(DIR).project, 'motion');
  assert.deepEqual(items.map((i) => `${i.kind}:${i.name}`).sort(), [...TAGS.map((t) => `component:${t}`), 'skill:motion-cards']);
  assert.deepEqual(skipped, []);
});

test('"attr:<prop>": null removes the attr however it was set, so the default shows', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-attr-null-'));
  fs.cpSync(DIR, dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
  const ctx = createContext(dir);
  const { registry } = await import('../ops/registry.ts');
  await registry.run('edit_elements', { composition: 'showcase', confidence: 'high', elements: [{ element: 'title', props: { 'attr:kicker': null } }] }, ctx);
  const doc = JSON.parse(fs.readFileSync(path.join(dir, 'compositions/showcase.json'), 'utf8'));
  const title = doc.elements[0].elements[0];
  assert.equal(title.props.attrs.kicker, undefined);
  assert.equal(title.props.attrs.title, 'Make it move');
  fs.rmSync(dir, { recursive: true, force: true });
});
