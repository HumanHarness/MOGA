// Design lint: colour and layout measured from the document, vague feedback led to a rule, and rules as library items.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { jsonProject } from './helpers.ts';
import { contrastRatio, deltaE, hueFamily, oklch } from '../core/design-features.ts';

const ctx = createContext(jsonProject());
// a code rule is a file the agent writes with its own tools
const writeRule = async (id: string, code: string) => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  fs.mkdirSync(path.join(ctx.project.dir, 'lint'), { recursive: true });
  const file = path.join(ctx.project.dir, 'lint', id + '.ts');
  fs.writeFileSync(file, code);
  // Subsequent edits must load even when the filesystem reports the same modification time.
  fs.utimesSync(file, 1700000000, 1700000000);
};
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);

test('colour is measured in OKLCH, with families a person would name', () => {
  const white = oklch('#ffffff');
  assert.ok(Math.abs(white.l - 1) < 1e-3 && white.c < 1e-3);
  assert.equal(hueFamily(oklch('#808080')), 'neutral');
  // a dark, weak orange is brown, the colour people call 土; a clear orange stays orange
  assert.equal(hueFamily(oklch('#7a6541')), 'brown');
  assert.equal(hueFamily(oklch('#ff8a00')), 'orange');
  assert.equal(hueFamily(oklch('#3366ff')), 'blue');
  assert.ok(Math.abs(contrastRatio('#000000', '#ffffff') - 21) < 1e-6);
  assert.equal(deltaE('#4e5e8c', '#4e5e8c'), 0);
  assert.ok(deltaE('#4e5e8c', '#7a6541') > 10);
});

test('every layer carries its colour and place, every scene its palette, fill and type scale', async () => {
  const team = await run('features', { composition: 'teaser', element: 'team' });
  const card = team.find((x: any) => x.element === 'card1').features;
  assert.equal(card['color.token'], 'md.sys.color.primary');
  assert.equal(card['color.family'], 'blue');
  assert.equal(card['color.brandDistance'], 0);
  assert.equal(card['layout.alignOff'], 0);
  assert.ok(card['layout.edge'] > 200 && card['layout.gap'] > 0);
  assert.ok(card['composition.fill'] > 0.2 && card['composition.fill'] < 0.5);
  // a label on its card is read against the card, not the page
  const label = team.find((x: any) => x.element === 'label1').features;
  assert.ok(label['color.contrast'] > 4.5);
  assert.equal(label['color.brandDistance'], undefined); // a neutral text is never "off-brand"
  const intro = await run('features', { composition: 'teaser', element: 'headline' });
  assert.ok(intro[0].features['composition.typeRatio'] > 2);
});

test('vague words point at the features to ask about: 土 at chroma, 挤 at spacing', async () => {
  const r = await run('list_features', { words: '颜色有点土', composition: 'teaser', element: 'team' });
  const named = r.pointedAt.map((x: any) => x.feature);
  assert.ok(named.includes('color.chroma') && named.includes('color.lightness') && named.includes('color.family'));
  const chroma = r.pointedAt.find((x: any) => x.feature === 'color.chroma');
  assert.match(chroma.zh, /彩度/);
  assert.ok(chroma.vary && chroma.now.some((x: any) => x.element === 'card1'));
  const crowded = (await run('list_features', { words: 'too crowded, 太挤了' })).pointedAt.map((x: any) => x.feature);
  assert.ok(crowded.includes('layout.gap') && crowded.includes('composition.fill'));
  assert.ok(r.features.length >= 15);
});

test('rules, skills and code files read as text for a document tab', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const tasteFile = path.join(ctx.project.dir, 'TASTE.md');
  const keep = fs.readFileSync(tasteFile, 'utf8');
  try {
    await run('accept_rule', {
      rule: { id: 'calm-cards', feature: 'color.chroma', max: 0.05, where: { type: 'rect' }, severity: 'warn', because: '卡片别太艳' },
    });
    const page = await run('read_item', { kind: 'rule', name: 'calm-cards' });
    assert.equal(page.format, 'markdown');
    assert.match(page.text, /^# calm-cards\n\n卡片别太艳/);
    assert.match(page.text, /- \*\*量什么\*\*：`color\.chroma`/);
    // where it fires now: the coloured cards of the teaser
    assert.match(page.text, /\| teaser \| card1 \| color\.chroma is [\d.]+, above 0\.05 \|/);
    const skill = await run('read_item', { kind: 'skill', name: 'rule' });
    assert.equal(skill.format, 'markdown');
    assert.match(skill.text, /lint\/rules\.json/);
    await writeRule('nothing', "export default { description: '什么都不查', check() { return []; } };\n");
    const code = await run('read_item', { kind: 'rule', name: 'nothing' });
    assert.deepEqual([code.format, code.language, code.path], ['code', 'typescript', 'lint/nothing.ts']);
    await run('delete_lint_rule', { id: 'nothing' });
    await assert.rejects(run('read_item', { kind: 'rule', name: 'nothing' }), /no rule/);
  } finally {
    fs.writeFileSync(tasteFile, keep);
  }
});

test("files an agent changes with its own tools are its turn's change: kept in history, undone like an operation", async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const history = await import('../ops/history.ts');
  const { nameChanges } = await import('../ops/history-names.ts');
  const by = { chat: 'c1', message: 'm1' };
  history.checkpoint(ctx.project);
  // the agent writes a code rule with its own Write tool, then runs a MOGA operation in the same turn
  const file = path.join(ctx.project.dir, 'lint', 'hand.ts');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "export default { description: '手写的', check() { return []; } };\n");
  const author = { kind: 'agent' as const, surface: 'mcp' as const, by };
  await nameChanges(ctx.project, author, ['lint/hand.ts']);
  await history.around(ctx.project, { author: { kind: 'agent', surface: 'mcp', by }, op: 'set_props', message: 'set_props teaser' }, () => {});
  // the operation changed nothing itself, so the newest commit is the turn's own file change
  const files = history.head(ctx.project)!;
  assert.equal(files.op, 'files');
  assert.deepEqual(files.author.by, by);
  assert.deepEqual(
    files.changes.map((c) => c.path),
    ['lint/hand.ts'],
  );
  // and one after its last operation is the turn's too
  fs.writeFileSync(file, "export default { description: '改过的', check() { return []; } };\n");
  await nameChanges(ctx.project, author, ['lint/hand.ts']);
  const end = history.head(ctx.project)!;
  assert.equal(end.op, 'files');
  await run('undo', {});
  assert.match(fs.readFileSync(file, 'utf8'), /手写的/);
  fs.rmSync(file);
});
