// The design lint must catch each kind of violation it promises to. Fast: no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { checkDesign, checkImports, checkProtocols, checkSize, checkStudioStyle, REPO, tightenSize } from '../scripts/design-lint.ts';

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

test('scoped packages: effect only in the DPs and the kernel modules that may use it', () => {
  const files = [
    { rel: 'core/core.ts', text: "import { Effect } from 'effect';" },
    { rel: 'ops/registry.ts', text: "import { Effect } from 'effect';" },
    { rel: 'ops/render.ts', text: "import { Effect } from 'effect';" },
    // in the kernel (DP1), named by path
    { rel: 'ops/download.ts', text: "import { Effect } from 'effect';" },
  ];
  assert.deepEqual(
    checkImports(design, files).map((f) => f.file),
    ['core/core.ts', 'ops/registry.ts'],
  );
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

test('a studio element takes its icon from elementLook, never one written in place', () => {
  const mention = `out.push({ key, label: p.layer, icon: 'component', ref: { kind: 'layer', id: p.layer, label: p.layer } });`;
  const map = `export const REF_ICON: Record<Ref['kind'], IconName> = { media: 'image', layer: 'component', example: 'quote' };`;
  const ternary = `<Icon name={scope()!.element ? 'component' : 'clapperboard'} size={14} />`;
  for (const bad of [mention, map, ternary]) assert.deepEqual(rules(checkStudioStyle('studio/features/x.tsx', bad)), ['style/element-icon']);
  const good = [
    `out.push({ key, label: p.layer, icon: elementLook(p.layer, tl.composition).icon, ref: { kind: 'layer', id: p.layer } });`,
    `export const REF_ICON: Record<Exclude<Ref['kind'], 'layer'>, IconName> = { media: 'image', example: 'quote' };`,
    `<Icon name={scope()!.element ? elementLook(scope()!.element!).icon : compositionIcon(c)} size={14} />`,
    // a quote of a moment is not an element: its own icon
    `out.push({ key, icon: 'scan', run: () => quoteSelection(null) });`,
  ];
  for (const ok of good) assert.deepEqual(checkStudioStyle('studio/features/x.tsx', ok), []);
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

test('nested corners are concentric: inner radius = outer radius - padding', async () => {
  const { checkConcentric, checkCorners } = await import('../scripts/concentric.ts');
  // the palette: --radius-xl 28 = --radius-lg 16 + --space-4 12
  const good = `function A() { return (<View class="rounded-(--radius-xl) p-(--space-4)"><TextField large label="x" /><View class="rounded-(--radius-lg)" /></View>); }`;
  assert.deepEqual(checkConcentric(good), []);
  // a field (--radius 12) and a row (--radius-lg 16) in a --radius-xl card with --space-2 (4) padding: neither is 24
  const bad = `function Row() { return (<Press onPress={() => go()} class="rounded-(--radius-lg) px-(--space-3)" />); }
function B() { return (<View class="rounded-(--radius-xl) p-(--space-2)"><TextField label="x" /><View class="gap-(--space-1)">{list.map((p) => <Row />)}</View></View>); }`;
  const found = checkConcentric(bad);
  assert.equal(found.length, 2);
  assert.match(found[0]!.message, /TextField has --radius \(12 px\) inside --radius-xl \(28 px\) with --space-2 \(4 px\)/);
  assert.match(found[1]!.message, /Row has --radius-lg/);
  // pills, a box with no padding all round, and a roomy dialog (20 px) are left alone
  assert.deepEqual(checkConcentric(`<View class="rounded-(--radius-xl) p-(--space-2)"><View class="rounded-(--radius-full)" /></View>`), []);
  assert.deepEqual(checkConcentric(`<View class="rounded-(--radius-xl) px-(--space-2)"><View class="rounded-(--radius-lg)" /></View>`), []);
  assert.deepEqual(checkConcentric(`<View class="rounded-(--radius-xl) p-(--space-6)"><TextField label="x" /></View>`), []);
  // a file from before the rule keeps its count, and no more
  const files = [{ rel: 'studio/features/x.tsx', text: bad }];
  assert.deepEqual(checkCorners(files, { 'studio/features/x.tsx': 2 }), []);
  assert.equal(checkCorners(files, { 'studio/features/x.tsx': 1 }).length, 2);
});

test('a protocol whose ends sit in two DPs, skip its contract or have no model is rejected', () => {
  const sync = { name: 'live sync', contract: 'core/sync-patch.ts', ends: ['ops/live-copy.ts', 'hub/room.ts'], model: 'formal/system/System.tla' };
  const both = [
    { rel: 'ops/live-copy.ts', text: "import { diffFiles } from '../core/sync-patch.ts';" },
    { rel: 'hub/room.ts', text: "import { applyAll } from '../core/sync-patch.ts';" },
  ];
  const d = { ...structuredClone(design), protocols: [sync] };
  assert.deepEqual(
    checkProtocols(d, both, () => true),
    [],
  );
  // the copy moved back into the document model: each end relies on the other, so the matrix cannot order them
  const apart = structuredClone(d);
  apart.frs[0].modules.push('ops/live-copy.ts');
  for (const f of apart.frs.slice(1)) f.modules = (f.modules ?? []).filter((m: string) => m !== 'ops/live-copy.ts');
  assert.deepEqual(rules(checkProtocols(apart, both, () => true)), ['axiom/protocol']);
  // an end with messages of its own, and no model
  const own = [both[0], { rel: 'hub/room.ts', text: "type ToRoom = { t: 'change' };" }];
  assert.deepEqual(rules(checkProtocols(d, own, () => false)), ['axiom/protocol', 'axiom/protocol']);
});

test('the repo protocols hold', () => {
  const files = (design.protocols ?? []).flatMap((p: { ends: string[] }) =>
    p.ends.map((rel) => ({ rel, text: fs.readFileSync(path.join(REPO, rel), 'utf8') })),
  );
  assert.deepEqual(checkProtocols(design, files), []);
});

test('a studio tooltip is given an element, as words alone are not shown', () => {
  const attribute = (value: string) => `<Press onPress={go} tooltip=${value} testID="x">`;
  for (const bad of [`"Search"`, `{tr('rail.search')}`, '{`${a} · ${b({ c })}`}', `{open() ? tr('a') : tr('b')}`, '{p()}'])
    assert.deepEqual(rules(checkStudioStyle('studio/features/x.tsx', attribute(bad))), ['style/tooltip'], bad);
  for (const ok of [`{<Hint>{tr('a')}</Hint>}`, `{open() ? undefined : (<Tooltip delay={600}><Text>{a}</Text></Tooltip>)}`, '{tip}', '{tip()}'])
    assert.deepEqual(checkStudioStyle('studio/features/x.tsx', attribute(ok)), [], ok);
});
