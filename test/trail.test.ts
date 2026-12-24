// The revision trail: a note is a thread (what was said, what the agent changed for it, the person's verdict), and a
// fix the person accepted is remembered: an agent that sets a value back is reminded of that decision, not stopped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { jsonProject } from './helpers.ts';

const ctx = createContext(jsonProject());
const agent = { ...ctx, surface: 'mcp' as const, by: { chat: 'c1', message: 'm1' } };
const run = (name: string, input: Record<string, unknown>, c = ctx): Promise<any> => registry.run(name, input, c);
const logo = { composition: 'teaser', layer: 'logo' };
const size = async () => {
  const d = await run('get_composition', { name: 'teaser' });
  return d.elements.find((s: any) => s.id === 'endcard').elements.find((l: any) => l.id === 'logo').props.fontSize;
};

let note: any;
test('a note becomes a thread: the agent says what it changed, with the change it made', async () => {
  note = await run('add_note', { composition: 'teaser', t: 9, layer: 'logo', text: '结尾 logo 太小' });
  await run('set_props', { ...logo, props: { fontSize: 200 } }, agent);
  const n = await run('resolve_note', { composition: 'teaser', id: note.id, resolution: '放大到 200' }, agent);
  assert.equal(n.review, 'waiting');
  const [fix] = n.thread;
  assert.equal(fix.author, 'agent');
  assert.equal(fix.text, '放大到 200');
  // the change it points at is the agent's own set_props
  const [c] = await run('history', { limit: 3 }).then((l: any[]) => l.filter((x) => x.id === fix.commit));
  assert.equal(c.op, 'set_props');
});

test('not fixed yet: the person says why, the note opens again and the thread goes on', async () => {
  const n = await run('review_note', { composition: 'teaser', id: note.id, verdict: 'not_fixed', text: '还是小，再大一点' });
  assert.equal(n.status, 'open');
  assert.equal(n.review, 'rejected');
  assert.equal(n.thread.at(-1).text, '还是小，再大一点');
  await run('set_props', { ...logo, props: { fontSize: 240 } }, agent);
  await run('resolve_note', { composition: 'teaser', id: note.id, resolution: '放大到 240' }, agent);
});

test('accepted: what the fixes changed is kept, from the first value to the last', async () => {
  const n = await run('review_note', { composition: 'teaser', id: note.id, verdict: 'accepted' });
  assert.equal(n.review, 'accepted');
  const k = n.keep.find((x: any) => x.path === '/elements/endcard/elements/logo/props/fontSize');
  assert.deepEqual([k.rejected, k.accepted], [160, 240]);
});

test('setting an accepted value back is not blocked: the agent gets a reminder of the decision', async () => {
  const r = await run('set_props', { ...logo, props: { fontSize: 160 } }, agent);
  assert.equal(await size(), 160);
  assert.match(r.reminder, /结尾 logo 太小/);
  // only what the change itself did: the next change elsewhere is not reminded again
  const r2 = await run('set_props', { composition: 'teaser', layer: 'headline', props: { y: 480 } }, agent);
  assert.equal(r2.reminder, undefined);
  await run('set_props', { ...logo, props: { fontSize: 240 } }, agent);
});

test('the person can set it back too, with no reminder', async () => {
  await run('set_props', { ...logo, props: { fontSize: 160 } });
  assert.equal(await size(), 160);
});

test('the trail tells an agent the story of a composition before it starts', async () => {
  const t = await run('trail', { composition: 'teaser' });
  const n = t.notes.find((x: any) => x.id === note.id);
  // the fix, the person's 还是小, the second fix, and the person accepting it
  assert.equal(n.thread.length, 4);
  assert.equal(n.thread.at(-1).status, 'accepted');
  assert.equal(n.review, 'accepted');
  assert.ok(n.keep.length);
  assert.ok(
    n.thread.every((r: any) => !r.commit || r.change),
    'each change is described',
  );
});

test('handled while its fix waits for a look: the fix is accepted, its verdict asked no more', async () => {
  const n0 = await run('add_note', { composition: 'teaser', t: 1, layer: 'headline', text: '标题再高一点' });
  await run('set_props', { composition: 'teaser', layer: 'headline', props: { y: 460 } }, agent);
  assert.equal((await run('resolve_note', { composition: 'teaser', id: n0.id, resolution: '上移到 460' }, agent)).review, 'waiting');
  const n = await run('set_note_status', { composition: 'teaser', id: n0.id, status: 'resolved' });
  assert.equal(n.status, 'resolved');
  assert.equal(n.review, 'accepted');
  assert.ok(n.keep.some((x: any) => x.path.endsWith('/headline/props/y')));
});

test('a note keeps what its words @-mention, and list_notes and inbox give it', async () => {
  const n = await run('add_note', { composition: 'teaser', t: 6.6, layer: 'cta', text: '阴影太重，参考 @headline', mentions: ['element:teaser/headline'] });
  assert.deepEqual(n.mentions, ['element:teaser/headline']);
  const listed = (await run('list_notes', { composition: 'teaser' })).find((x: any) => x.id === n.id);
  assert.deepEqual(listed.mentions, ['element:teaser/headline']);
  const box = await run('inbox', { composition: 'teaser', all: true, peek: true }, agent);
  assert.deepEqual(box.notes.find((x: any) => x.id === n.id).mentions, ['element:teaser/headline']);
});
