// What a change was based on: an agent finds rules, feedback and earlier changes in brief (search), opens the few that
// matter (lookup), and names the ones it followed on the change (basis), which the change shows element by element.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const ctx = createContext(tmpProject());
const agent = { ...createContext(ctx.project.dir), surface: 'mcp' as const };
const run = (name: string, input: Record<string, unknown>, c = ctx): Promise<any> => registry.run(name, input, c);
after(() => {
  ctx.renderer.close();
  agent.renderer.close();
});
const head = async () => (await run('history', { limit: 1 }))[0].id as string;

test('search finds rules, feedback and changes in brief, each a ref that lookup opens in full', async () => {
  const note = await run('add_note', { composition: 'teaser', t: 0.5, scene: 'endcard', layer: 'logo', text: '标志和标语挤在一起了，'.repeat(12) });
  await run(
    'set_props',
    { composition: 'teaser', scene: 'endcard', layer: 'logo', props: { fontSize: 180 }, feedback: [note.id], message: '标志缩小，让开标语' },
    agent,
  );

  const rules = await run('search', { q: 'collision', kind: 'rule' });
  assert.equal(rules[0].ref, 'rule:layout/collision');
  assert.ok(rules[0].detail.length <= 140, 'one line, not the whole doc');

  const fb = await run('search', { q: '标语', kind: 'example' });
  const hit = fb.find((h: { id: string }) => h.id === note.id);
  assert.equal(hit.ref, `feedback:${note.id}`);
  assert.ok(hit.title.length <= 80 && hit.title.endsWith('…'), 'a long note comes back cut');

  // the history: by what a change said, and by the feedback it answered
  const changes = await run('search', { q: note.id, kind: 'commit' });
  assert.equal(changes[0].title, '标志缩小，让开标语');
  assert.match(changes[0].ref, /^commit:/);

  // no words: everything of a kind, newest change first
  const all = await run('search', { q: '', kind: 'commit', limit: 1 });
  assert.equal(all[0].ref, `commit:${await head()}`);

  // a bare palette query does not fill up with rules and history
  assert.ok((await run('search', { q: '' })).every((h: { kind: string }) => h.kind !== 'rule' && h.kind !== 'commit'));

  const opened = await run('lookup', { ref: [rules[0].ref, hit.ref, changes[0].ref] });
  assert.match(opened[0].detail.doc, /overlap/i);
  assert.match(opened[1].detail.note, /标志和标语/);
  assert.equal(opened[2].detail.message, '标志缩小，让开标语');
  assert.deepEqual(opened[2].detail.feedback, [`feedback:${note.id}`]);
  assert.deepEqual(
    opened[2].detail.fields.map((f: { path: string; after: unknown }) => [f.path, f.after]),
    [['/scenes/endcard/layers/logo/props/fontSize', 180]],
  );
  await assert.rejects(run('lookup', { ref: 'rule:nope/nothing' }), /no rule/);
  await assert.rejects(run('lookup', { ref: 'nope:x' }), /not a ref/);
});

test('#tag keeps hits with that tag', async () => {
  const mark = await run('add_note', { composition: 'teaser', t: 1, scene: 'endcard', text: '节奏拖沓' });
  const lib = (await import('../ops/library.ts')).Library;
  const l = new lib(ctx.project);
  l.save({ ...l.example(mark.id), tags: ['节奏'] });
  const hits = await run('search', { q: '#节奏', kind: 'example' });
  assert.deepEqual(
    hits.map((h: { id: string }) => h.id),
    [mark.id],
  );
  assert.deepEqual(await run('search', { q: '拖沓', tag: '颜色', kind: 'example' }), []);
});

test('a change names what it was based on; changes shows each ref in brief with the elements it shaped', async () => {
  const earlier = await head();
  const from = earlier;
  await run(
    'set_props',
    {
      composition: 'teaser',
      scene: 'endcard',
      layer: 'logo',
      props: { fontSize: 170 },
      message: '按碰撞规则让开标语',
      basis: ['rule:layout/collision', 'taste', `commit:${earlier.slice(0, 8)}`],
    },
    agent,
  );
  const to = await head();
  const c = await run('changes', { from, to });
  assert.deepEqual(
    c.basis.map((r: { ref: string; kind: string; units: string[] }) => [r.ref, r.kind, r.units]),
    [
      ['rule:layout/collision', 'rule', ['c:teaser/endcard/logo']],
      ['taste', 'taste', ['c:teaser/endcard/logo']],
      // a commit named by the start of its id is kept by its whole id
      [`commit:${earlier}`, 'commit', ['c:teaser/endcard/logo']],
    ],
  );
  assert.ok(c.basis[0].summary, 'a line to show beside it');
  // the commit keeps them, and the history can be searched by them
  assert.deepEqual((await run('lookup', { ref: `commit:${to}` })).detail.basis, ['rule:layout/collision', 'taste', `commit:${earlier}`]);
  assert.equal((await run('search', { q: 'layout/collision', kind: 'commit' }))[0].id, to);

  // a made-up ref links the change to nothing: refused, and nothing changes
  await assert.rejects(
    run('set_props', { composition: 'teaser', scene: 'endcard', layer: 'logo', props: { fontSize: 1 }, basis: ['rule:made/up'] }, agent),
    /nothing at ref "rule:made\/up"/,
  );
  assert.equal(await head(), to);
});

test('the feedback a change answers is not repeated in its basis', async () => {
  const note = await run('add_note', { composition: 'teaser', t: 0.5, scene: 'endcard', layer: 'logo', text: '标志再大一点' });
  await run(
    'set_props',
    { composition: 'teaser', scene: 'endcard', layer: 'logo', props: { fontSize: 200 }, feedback: [note.id], basis: [`feedback:${note.id}`, 'taste'] },
    agent,
  );
  assert.deepEqual((await run('lookup', { ref: `commit:${await head()}` })).detail.basis, ['taste']);
});

test("a project's own code rule is a ref too", async () => {
  fs.mkdirSync(path.join(ctx.project.dir, 'lint'), { recursive: true });
  fs.writeFileSync(
    path.join(ctx.project.dir, 'lint', 'brand-share.ts'),
    "export default { description: '品牌主色在每个画面里至少占一成', check: () => [] };\n",
  );
  const hit = (await run('search', { q: '品牌主色', kind: 'rule' }))[0];
  assert.equal(hit.ref, 'rule:project/brand-share');
  assert.match((await run('lookup', { ref: hit.ref })).detail.source, /至少占一成/);
});
