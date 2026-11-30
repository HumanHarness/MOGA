// The design lint must catch each kind of violation it promises to. Fast: no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { checkDesign, checkImports, checkStudioStyle, checkStyle, REPO } from '../scripts/design-lint.ts';

const design = JSON.parse(fs.readFileSync(path.join(REPO, 'design/axioms.json'), 'utf8'));
const rules = (xs: { rule: string }[]) => xs.map((x) => x.rule).sort();

test('the repo design is valid', () => {
  assert.deepEqual(checkDesign(design), []);
});

test('an FR that names a technology is rejected', () => {
  const d = structuredClone(design);
  d.frs[1].fr = 'Paint frames in Chromium.';
  assert.deepEqual(rules(checkDesign(d)), ['axiom/fr-names-technology']);
});

test('a DP that depends on a higher level makes the matrix coupled', () => {
  const d = structuredClone(design);
  d.frs[0].dependsOn = ['DP6'];
  assert.deepEqual(rules(checkDesign(d)), ['axiom/coupled']);
});

test('an operation without a known FR is rejected', () => {
  assert.deepEqual(rules(checkDesign(design, [{ name: 'x' }, { name: 'y', fr: 'FR99' }])), ['axiom/op-without-fr', 'axiom/op-without-fr']);
});

test('imports must point down the matrix and be declared', () => {
  const files = [
    { rel: 'core/core.ts', text: "const r = require('../ops/registry.ts');" },
    { rel: 'ops/render.ts', text: "import { createHandler } from '../server/http.ts';" },
    { rel: 'ops/render.ts', text: "import { check } from './verify.ts';" },
    { rel: 'ops/newthing.ts', text: '' },
  ];
  assert.deepEqual(rules(checkImports(design, files)), ['axiom/orphan', 'axiom/upward-import', 'axiom/upward-import', 'axiom/upward-import']);
  assert.deepEqual(checkImports(design, [{ rel: 'ops/verify.ts', text: "import { MG } from './project.ts';" }]), []);
});

test('import cycles are found', () => {
  const files = [
    { rel: 'ops/registry.ts', text: "import './context.ts';" },
    { rel: 'ops/context.ts', text: "import './registry.ts';" },
  ];
  assert.deepEqual(rules(checkImports(design, files)), ['axiom/cycle']);
});

test('Studio styles go through StyleX and tokens only', () => {
  const bad = `
import './extra.css';
const styles = stylex.create({ a: { padding: 12, borderRadius: '8px', color: '#ff0000', gap: spacingVars['--spacing-2'], margin: 0 } });
export const X = () => <div className="x" style={{ top: 0 }}><span>hi</span><iframe /></div>;
const n = useState<number>(0);
`;
  assert.deepEqual(rules(checkStyle('app/src/X.tsx', bad)), [
    'style/escape-hatch',
    'style/escape-hatch',
    'style/local-css',
    'style/raw-color',
    'style/raw-element',
    'style/raw-element',
    'style/raw-length',
    'style/raw-length',
    'style/raw-length',
  ]);
  const good = `const styles = stylex.create({ a: { padding: spacingVars['--spacing-4'], borderRadius: radiusVars['--radius-container'] } });
export const X = () => <VStack xstyle={styles.a}><Text>hi</Text></VStack>;`;
  assert.deepEqual(checkStyle('app/src/X.tsx', good), []);
});

test('scoped packages: effect only in the render pipeline', () => {
  const files = [
    { rel: 'core/core.ts', text: "import { Effect } from 'effect';" },
    { rel: 'ops/registry.ts', text: "import { Effect } from 'effect';" },
    { rel: 'ops/render.ts', text: "import { Effect } from 'effect';" },
  ];
  assert.deepEqual(rules(checkImports(design, files)), ['axiom/package-scope', 'axiom/package-scope']);
});

test('the desktop Studio separates with tonal blocks, never lines', () => {
  const bad = `<View class="border-b border-border px-3" /><Press class="selected:border-2 focus:ring-2" /><View class="divide-y" />`;
  assert.deepEqual(
    checkStudioStyle('studio/X.tsx', bad).map((f) => f.message),
    ['border-b draws a line', 'border-border draws a line', 'selected:border-2 draws a line', 'focus:ring-2 draws a line', 'divide-y draws a line'],
  );
  const good = `<View class="mb-px bg-surface-container-lowest selected:bg-primary bg-outline" /><Button variant="outlined" />`;
  assert.deepEqual(checkStudioStyle('studio/X.tsx', good), []);
});
