// What a change was based on: an agent finds rules, feedback and earlier changes in brief (search), opens the few that
// matter (lookup), and names the ones it followed on the change (basis), which the change shows element by element.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { filmProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const ctx = createContext(filmProject());
const agent = { ...createContext(ctx.project.dir), surface: 'mcp' as const };
const run = (name: string, input: Record<string, unknown>, c = ctx): Promise<any> => registry.run(name, input, c);
after(() => {
  ctx.renderer.close();
  agent.renderer.close();
});
const head = async () => (await run('history', { limit: 1 }))[0].id as string;

test('search finds rules, feedback and changes in brief, each a ref that lookup opens in full', async () => {
  const note = await run('add_note', { composition: 'teaser', t: 0.5, layer: 'logo', text: '标志和标语挤在一起了，'.repeat(12) });
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { size: 180 }, feedback: [note.id], message: '标志缩小，让开标语' }, agent);

  const rules = await run('search', { q: 'relink_media', kind: 'rule' });
  assert.equal(rules[0].ref, 'rule:media/missing');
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
  assert.match(opened[0].detail.doc, /gone from where it was/);
  assert.match(opened[1].detail.note, /标志和标语/);
  assert.equal(opened[2].detail.message, '标志缩小，让开标语');
  assert.deepEqual(opened[2].detail.feedback, [`feedback:${note.id}`]);
  assert.deepEqual(
    opened[2].detail.fields.map((f: { path: string; after: unknown }) => [f.path, f.after]),
    [['/root/teaser/children/endcard/children/logo/attrs/size', '{180}']],
  );
  await assert.rejects(run('lookup', { ref: 'rule:nope/nothing' }), /no rule/);
  await assert.rejects(run('lookup', { ref: 'nope:x' }), /not a ref/);
});

test('a change names what it was based on; changes shows each ref in brief with the elements it shaped', async () => {
  const earlier = await head();
  const from = earlier;
  await run(
    'set_props',
    {
      composition: 'teaser',
      layer: 'logo',
      props: { size: 170 },
      message: '按碰撞规则让开标语',
      basis: ['rule:media/missing', 'taste', `commit:${earlier.slice(0, 8)}`],
    },
    agent,
  );
  const to = await head();
  const c = await run('changes', { from, to });
  assert.deepEqual(
    c.basis.map((r: { ref: string; kind: string; units: string[] }) => [r.ref, r.kind, r.units]),
    [
      ['rule:media/missing', 'rule', ['c:teaser/endcard/logo']],
      ['taste', 'taste', ['c:teaser/endcard/logo']],
      // a commit named by the start of its id is kept by its whole id
      [`commit:${earlier}`, 'commit', ['c:teaser/endcard/logo']],
    ],
  );
  assert.ok(c.basis[0].summary, 'a line to show beside it');
  // the commit keeps them, and the history can be searched by them
  assert.deepEqual((await run('lookup', { ref: `commit:${to}` })).detail.basis, ['rule:media/missing', 'taste', `commit:${earlier}`]);
  assert.equal((await run('search', { q: 'media/missing', kind: 'commit' }))[0].id, to);

  // a made-up ref links the change to nothing: refused, and nothing changes
  await assert.rejects(
    run('set_props', { composition: 'teaser', layer: 'logo', props: { size: 1 }, basis: ['rule:made/up'] }, agent),
    /nothing at ref "rule:made\/up"/,
  );
  assert.equal(await head(), to);
});

test('the feedback a change answers is not repeated in its basis', async () => {
  const note = await run('add_note', { composition: 'teaser', t: 0.5, layer: 'logo', text: '标志再大一点' });
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { size: 200 }, feedback: [note.id], basis: [`feedback:${note.id}`, 'taste'] }, agent);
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

test('lookup opens a TSX composition found by search without sending the keyframes', async (t) => {
  const dir = filmProject();
  const local = createContext(dir);
  t.after(async () => {
    await local.renderer.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const file = 'compositions/part.tsx';
  fs.writeFileSync(
    path.join(dir, file),
    `export const meta = {"title":"Orbit"};
export default (
  <Composition id="part" width={640} height={360} fps={30} duration={2}>
    <Rect id="plate" x={[{at:0,value:10},{at:1,value:320}]} w={80} h={40} />
  </Composition>
);`,
  );
  const [hit] = await run('search', { kind: 'composition', q: 'Orbit' }, local);
  assert.equal(hit.ref, 'composition:part');
  const [part, teaser] = await run('lookup', { ref: [hit.ref, 'composition:teaser'] }, local);
  assert.equal(part.title, 'Orbit');
  assert.match(part.summary, /640×360.*30 fps.*2 s/);
  assert.equal(part.detail.path, file);
  assert.doesNotMatch(JSON.stringify(part), /get_composition|value:320|plate/);
  assert.equal(teaser.detail.path, 'compositions/teaser.tsx');
  await assert.rejects(run('lookup', { ref: 'composition:absent' }, local), /no composition "absent"/);
});
