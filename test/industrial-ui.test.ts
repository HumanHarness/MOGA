// The industrial UI components (examples/industrial-ui, the @moga/industrial-ui bundle): each folder builds alone with the
// same kit.ts and font.ts, every schema is valid with every prop described, the look's helpers behave (rows, cut corners,
// curves, the decode settling to its text), and the library folder packs into one bundle of the seventeen components and
// their guide. No browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { checkSchema } from '../ops/components.ts';
import { folderContents } from '../ops/bundles.ts';
import { createContext } from '../ops/context.ts';
import { REPO } from '../ops/project.ts';
import { PACKS, differingCopies } from '../scripts/official-package.ts';

(globalThis as { HTMLElement?: unknown }).HTMLElement ??= class {};
const kit = await import('../examples/industrial-ui/components/hud-chrome/kit.ts');

const DIR = path.join(REPO, 'examples/industrial-ui');
const TAGS = [
  'big-word',
  'boot-readout',
  'chip-grid',
  'curve-plot',
  'cut-button',
  'hud-chrome',
  'ledger-table',
  'outline-word',
  'record-list',
  'screen-card',
  'section-head',
  'shutter-wipe',
  'spec-table',
  'swatch-row',
  'terminal-card',
  'ticker-band',
  'wide-title',
];

test('seventeen components, one shared kit.ts and font.ts, valid schemas, every prop described', () => {
  assert.deepEqual(fs.readdirSync(path.join(DIR, 'components')).sort(), TAGS);
  assert.deepEqual(differingCopies(PACKS['industrial-ui']!), []);
  assert.deepEqual(differingCopies({ ...PACKS['industrial-ui']!, shared: 'font.ts' }), []);
  for (const tag of TAGS) {
    const schema = checkSchema(tag, JSON.parse(fs.readFileSync(path.join(DIR, 'components', tag, 'schema.json'), 'utf8')));
    for (const [name, p] of Object.entries(schema.properties)) {
      assert.ok(p.description, `${tag}.${name} says what it is`);
      if (p['x-m3e-animatable']) assert.ok(p.type === 'number' && typeof p.default === 'number', `${tag}.${name}`);
    }
    // the bundled face travels with its licence
    assert.ok(fs.existsSync(path.join(DIR, 'components', tag, 'SAIRA-OFL.txt')), `${tag} has the font licence`);
  }
});

test('the look: rows split on lines or semicolons, curves start and end where they should, the decode settles', () => {
  assert.deepEqual(kit.rows('A|甲|1\nB|乙|2'), [
    ['A', '甲', '1'],
    ['B', '乙', '2'],
  ]);
  assert.deepEqual(kit.rows('A|1; B|2'), [
    ['A', '1'],
    ['B', '2'],
  ]);
  for (const c of [kit.SNAP, kit.MECH]) {
    assert.equal(Math.round(c(0) * 1000), 0);
    assert.equal(Math.round(c(1) * 1000), 1000);
  }
  // snap arrives fast, mech starts slow
  assert.ok(kit.SNAP(0.3) > 0.6);
  assert.ok(kit.MECH(0.2) < 0.15);
  assert.equal(kit.decode('ALPHA 01', 1, 12, 3), 'ALPHA 01');
  assert.equal(kit.decode('ALPHA 01', 0.4, 12, 3), kit.decode('ALPHA 01', 0.4, 12, 3));
  assert.equal(kit.decode('ALPHA 01', 0.4, 12, 3).length, 'ALPHA 01'.length);
  // a cut corner is a clip polygon that keeps the other three corners square
  assert.match(kit.cut(100, 50, { tr: 10 }), /^polygon\(/);
});

test("one type scale: the film's tokens name every step, a token retunes it, small steps keep to the floor", () => {
  const tree = JSON.parse(fs.readFileSync(path.join(DIR, 'tokens.json'), 'utf8')) as { iu: { type: Record<string, { $value: string }> } };
  assert.deepEqual(Object.fromEntries(Object.entries(tree.iu.type).map(([k, v]) => [k, parseFloat(v.$value)])), { ...kit.TYPE });
  const ctx = { width: 1920, height: 1080, duration: 5, fps: 60, frame: 0, theme: 'light' as const };
  assert.equal(kit.typeSize(ctx, 'body'), 32);
  assert.equal(kit.typeSize({ ...ctx, token: (n: string) => (n === 'iu.type.body' ? '40px' : undefined) }, 'body'), 40);
  assert.equal(kit.font(ctx, 'label', 0.3), '20.00px');
  assert.equal(kit.font(ctx, 'title', 0.5), '38.00px');
});

test("one weight scale: the film's tokens name every weight, a token retunes it, CSS follows the token", () => {
  const tree = JSON.parse(fs.readFileSync(path.join(DIR, 'tokens.json'), 'utf8')) as { iu: { weight: Record<string, { $value: number }> } };
  assert.deepEqual(Object.fromEntries(Object.entries(tree.iu.weight).map(([k, v]) => [k, v.$value])), { ...kit.WEIGHT });
  const ctx = { width: 1920, height: 1080, duration: 5, fps: 60, frame: 0, theme: 'light' as const };
  assert.equal(kit.weight(ctx, 'heavy'), 800);
  assert.equal(kit.weight({ ...ctx, token: (n: string) => (n === 'iu.weight.heavy' ? 900 : undefined) }, 'heavy'), 900);
  assert.equal(kit.weight({ ...ctx, token: () => 'bold' }, 'bold'), 700);
  assert.equal(kit.weightCss('semibold'), 'var(--iu-w-semibold, 600)');
  // no component writes a weight of its own
  for (const tag of TAGS)
    assert.doesNotMatch(fs.readFileSync(path.join(DIR, 'components', tag, 'component.ts'), 'utf8'), /font-weight:\s*\d|fontWeight', '\d/, tag);
});

test('the library folder packs as one bundle: seventeen components, their guide and the type and weight tokens', () => {
  const { items, skipped } = folderContents(createContext(DIR).project, 'industrial-ui');
  const tree = JSON.parse(fs.readFileSync(path.join(DIR, 'tokens.json'), 'utf8')) as { iu: Record<string, Record<string, unknown>> };
  const tokens = Object.entries(tree.iu).flatMap(([g, steps]) => Object.keys(steps).map((s) => `token:iu.${g}.${s}`));
  assert.equal(tokens.length, 15);
  assert.deepEqual(items.map((i) => `${i.kind}:${i.name}`).sort(), [...TAGS.map((t) => `component:${t}`), 'skill:industrial-ui', ...tokens].sort());
  assert.deepEqual(skipped, []);
});
