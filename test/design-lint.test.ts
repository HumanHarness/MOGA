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

test('picks between colour variants distill into a chroma rule that lint applies and the library lists', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const tasteFile = path.join(ctx.project.dir, 'TASTE.md');
  const tasteKeep = fs.readFileSync(tasteFile, 'utf8');
  const card = (fill: string) => ({
    meta: { width: 1920, height: 1080, fps: 30 },
    scenes: [{ id: 'one', start: 0, end: 2, layers: [{ id: 'card', type: 'rect', props: { x: 960, y: 540, w: 600, h: 360, fill } }] }],
  });
  // two rounds of "which is less 土": the clearer colour wins each time
  const rounds: [string, string, string][] = [
    ['#8a7a5c', '#3d6ee0', 'r1'],
    ['#6f6a5a', '#2e9e6a', 'r2'],
  ];
  const made: string[] = [];
  try {
    for (const [muddy, clear, id] of rounds) {
      await run('put_composition', { name: `${id}-muddy`, composition: card(muddy) });
      await run('put_composition', { name: `${id}-clear`, composition: card(clear) });
      made.push(`${id}-muddy`, `${id}-clear`);
      // the person picked the clear one: marked good, the other bad
      const mark = (composition: string, verdict: 'good' | 'bad') =>
        run('mark_example', { verdict, scope: 'element', composition, element: 'card', note: '这个不土', still: false, clip: false });
      await mark(`${id}-clear`, 'good');
      await mark(`${id}-muddy`, 'bad');
    }
    const { proposals } = await run('distill', {});
    const p = proposals.find((x: any) => x.rule.feature === 'color.chroma');
    assert.ok(p, 'distill proposes a chroma bound');
    assert.ok(p.rule.min > 0.05 && p.rule.min < 0.15);
    // the person's word 土 points at chroma, so it ranks above any other feature with as many cases
    const rank = (f: string) => proposals.findIndex((x: any) => x.rule.feature === f);
    for (const other of proposals.filter((x: any) => x.support === p.support && x.hinted === 0)) assert.ok(rank('color.chroma') < rank(other.rule.feature));

    await run('accept_rule', { rule: { ...p.rule, id: 'not-muddy' } });
    const lint = await run('lint', { composition: 'r1-muddy', render: false });
    assert.ok(lint.issues.some((x: any) => x.rule === 'taste/not-muddy' && x.element === 'card'));
    assert.ok(!(await run('lint', { composition: 'r1-clear', render: false })).issues.some((x: any) => x.rule === 'taste/not-muddy'));

    // the rule is a library item: listed with its cases, filed in a folder, and @-mentioned as data
    const lib = await run('browse', { kind: ['rule'] });
    const row = lib.items.find((x: any) => x.name === 'not-muddy');
    assert.match(row.detail, /^规则 · 这个工程的 · color\.chroma ≥ /);
    assert.deepEqual([row.good, row.bad], [2, 2]);
    await run('move_to_folder', { folder: '颜色', items: [{ kind: 'rule', name: 'not-muddy' }] });
    assert.equal((await run('browse', { folder: '颜色' })).items[0].name, 'not-muddy');
    const said = ctx.chats.compose(
      { id: 'c', title: '', engine: 'deepseek', createdAt: '', messages: [] } as any,
      {
        id: 'm',
        role: 'user',
        at: '',
        text: '这条规则太严了吗？',
        refs: [{ kind: 'rule', id: 'not-muddy' }],
      } as any,
    );
    assert.match(said, /<mention kind="rule" id="not-muddy" from="TASTE.md" lint="taste\/not-muddy" severity="warn" bound="color\.chroma ≥ [\d.]+ \(shape\)">/);
    assert.match(said, /<because>这个不土/);
    assert.equal((said.match(/<case /g) || []).length, 4);
  } finally {
    fs.writeFileSync(tasteFile, tasteKeep);
    for (const n of made) await run('delete_composition', { name: n, examples: 'delete' });
  }
});

test('a rule written as code runs on every lint, is checked before it is trusted, and edits answer with what lint finds', async () => {
  // at most two hue families in a composition: a relation over layers, more than a bound on one feature says
  const code = `export default {
  description: '一个画面最多两种色相',
  severity: 'warn',
  check({ groups, features }) {
    return groups
      .filter((s) => s.id && features(s.id)['composition.hues'] > 2)
      .map((s) => ({ layer: s.id, message: s.id + ' uses ' + features(s.id)['composition.hues'] + ' hue families', fix: 'Recolour the extra ones to the brand colour.' }));
  },
};
`;
  await assert.rejects(run('check_lint_rule', { id: 'two-hues' }), /write lint\/two-hues.ts first/);
  await writeRule('two-hues', code);
  const put = await run('check_lint_rule', { id: 'two-hues' });
  assert.equal(put.description, '一个画面最多两种色相');
  assert.deepEqual(put.found.teaser, []);
  // a third hue in the team scene: the edit itself answers with the new issue
  const edit = await run('set_props', { composition: 'teaser', layer: 'card3', props: { fill: '#e0a000' } });
  assert.ok(edit.lint.issues.some((x: any) => x.rule === 'project/two-hues' && x.element === 'team'));
  const full = await run('lint', { composition: 'teaser', render: false });
  assert.ok(full.issues.some((x: any) => x.rule === 'project/two-hues'));

  // a rule that does not load, or throws, is named with why; lint reports it as an error until it is fixed
  await writeRule('two-hues', 'export default { check() { return []; } };');
  await assert.rejects(run('check_lint_rule', { id: 'two-hues' }), /does not work yet: .*description/);
  assert.ok(
    (await run('lint', { composition: 'teaser', render: false })).issues.some((x: any) => x.rule === 'project/two-hues' && /does not load/.test(x.message)),
  );
  await writeRule('two-hues', "export default { description: 'x', check() { throw new Error('boom'); } };");
  await assert.rejects(run('check_lint_rule', { id: 'two-hues' }), /does not work yet: .*boom/);
  await writeRule('two-hues', code);
  assert.deepEqual(await run('check_lint_rule', {}), [{ id: 'two-hues', description: '一个画面最多两种色相', severity: 'warn', frames: false }]);

  // listed in the library, and handed to the agent as a file it can read
  const row = (await run('browse', { kind: ['rule'] })).items.find((x: any) => x.name === 'two-hues');
  assert.equal(row.detail, '规则 · 代码 · lint/two-hues.ts · 一个画面最多两种色相');
  const said = ctx.chats.compose(
    { id: 'c', title: '', engine: 'deepseek', createdAt: '', messages: [] } as any,
    {
      id: 'm',
      role: 'user',
      at: '',
      text: '这条规则',
      refs: [{ kind: 'rule', id: 'two-hues' }],
    } as any,
  );
  assert.match(said, /<mention kind="rule" id="two-hues" from="lint\/two-hues.ts" lint="project\/two-hues" path="[^"]+two-hues.ts">一个画面最多两种色相/);

  await run('delete_lint_rule', { id: 'two-hues' });
  assert.ok(!(await run('lint', { composition: 'teaser', render: false })).issues.some((x: any) => x.rule === 'project/two-hues'));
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
