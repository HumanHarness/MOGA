// The design lint must catch each kind of violation it promises to. Fast: no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { checkDesign, checkImports, checkSize, checkStudioStyle, checkStyle, REPO, tightenSize } from '../scripts/design-lint.ts';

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

test('a file over the line limit fails, and a giant one may only shrink', () => {
  const lines = (n: number) => 'x\n'.repeat(n);
  const limits = { max: 10, over: { 'ops/big.ts': 30, 'ops/gone.ts': 20 } };
  const files = [
    { rel: 'ops/small.ts', text: lines(10) },
    { rel: 'ops/new.ts', text: lines(11) },
    { rel: 'ops/big.ts', text: lines(31) },
    { rel: 'runtime/m3e.css', text: lines(99) },
  ];
  assert.deepEqual(rules(checkSize(limits, files)), ['size/max-lines', 'size/max-lines', 'size/stale-limit']);
  assert.deepEqual(checkSize({ max: 10, over: { 'ops/big.ts': 30 } }, [{ rel: 'ops/big.ts', text: lines(25) }]), []);
  assert.deepEqual(rules(checkSize({ max: 10, over: { 'ops/big.ts': 30 } }, [{ rel: 'ops/big.ts', text: lines(8) }])), ['size/stale-limit']);
  // the ratchet only ever lowers: a shrunk file is recorded smaller, one back within the limit is dropped, none is added
  const tight = tightenSize({ max: 10, over: { 'ops/big.ts': 30, 'ops/fixed.ts': 20 } }, [
    { rel: 'ops/big.ts', text: lines(25) },
    { rel: 'ops/fixed.ts', text: lines(9) },
    { rel: 'ops/new.ts', text: lines(50) },
  ]);
  assert.deepEqual(tight.over, { 'ops/big.ts': 25 });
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
  const bad = `<View class="border-b border-border px-(--space-4)" /><Press class="selected:border-2 focus:ring-2" /><View class="divide-y" />`;
  assert.deepEqual(
    checkStudioStyle('studio/X.tsx', bad).map((f) => f.message),
    ['border-b draws a line', 'border-border draws a line', 'selected:border-2 draws a line', 'focus:ring-2 draws a line', 'divide-y draws a line'],
  );
  const good = `<View class="mb-(--space-1) bg-surface-container-lowest selected:bg-primary bg-outline" /><Button variant="outlined" />`;
  assert.deepEqual(checkStudioStyle('studio/X.tsx', good), []);
});

test('a studio dialog takes a share of the window, never a fixed height', () => {
  const bad = `<Dialog open={a()} onOpenChange={({ open }) => !open && a.set(null)} style={{ width: 560, maxHeight: 640 }} class="m-auto">`;
  assert.deepEqual(rules(checkStudioStyle('studio/X.tsx', bad)), ['style/dialog-fit']);
  const good = `<Dialog open={a()} onOpenChange={({ open }) => !open && a.set(null)} style={dialogBox(560)} class="m-auto">`;
  assert.deepEqual(checkStudioStyle('studio/X.tsx', good), []);
  const spread = `<Dialog open={a()} style={{ ...dialogBox(560), marginTop: TOP, maxHeight: windowSize().height - 2 * TOP }}>`;
  assert.deepEqual(checkStudioStyle('studio/X.tsx', spread), []);
});

test('a studio value is dragged through the line-handle slider or a number field, never a round-thumbed one', () => {
  const bad = `import { Button, Slider } from 'nsh/base';`;
  assert.deepEqual(rules(checkStudioStyle('studio/features/x.tsx', bad)), ['style/slider']);
  assert.deepEqual(checkStudioStyle('studio/ui/scrub.tsx', bad), []);
  assert.deepEqual(checkStudioStyle('studio/features/x.tsx', `import { NumberField, Slider } from '../ui/scrub';`), []);
});

test('studio classes take spacing, type sizes and corners only from tokens', () => {
  const bad = `<View class="p-2 hover:gap-1.5 -ml-3 text-xs leading-5 rounded-lg rounded-t w-[37px]" />`;
  assert.deepEqual(rules(checkStudioStyle('studio/X.tsx', bad)), [
    'style/arbitrary',
    'style/radius',
    'style/radius',
    'style/space',
    'style/space',
    'style/space',
    'style/type',
    'style/type',
  ]);
  const good = `<View class="p-(--space-3) hover:gap-(--space-2) inset-0 h-10 w-40 text-(length:--type-body-small) leading-(--type-body-small-line) rounded-(--radius-lg) rounded-t-(--radius-sm)" />`;
  assert.deepEqual(checkStudioStyle('studio/X.tsx', good), []);
});
