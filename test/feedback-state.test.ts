// Feedback tags belong to the discussion, independent of the person's verdict or why the discussion ended.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { Library } from '../ops/library.ts';
import { filmProject } from './helpers.ts';

// a picture of the library, for feedback on something other than a film
const TITLE = 'media:media/title.svg';

function project() {
  const ctx = createContext(filmProject());
  fs.mkdirSync(path.join(ctx.project.dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(ctx.project.dir, 'media/title.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>');
  const run = (name: string, input: Record<string, unknown>, agent = false): Promise<any> =>
    registry.run(name, input, agent ? { ...ctx, surface: 'mcp' } : ctx);
  return { ctx, run };
}
const at = { composition: 'teaser', t: 2.2, text: 'Earlier' };

test('tags are searchable in the original words and never settle, choose or judge', async () => {
  const { ctx, run } = project();
  const taste = path.join(ctx.project.dir, 'TASTE.md');
  const before = fs.existsSync(taste) ? fs.readFileSync(taste, 'utf8') : undefined;
  const n = await run('note', { ...at, tags: [' 👍 ', 'Keep  Space', '👍'] });
  assert.deepEqual(n.tags, ['👍', 'Keep  Space']);
  const ref = { composition: at.composition, id: n.id };
  await run('tag_note', { ...ref, tag: '👎' });
  await run('tag_note', { ...ref, tag: '👎' });
  const found = await run('list_notes', { tag: 'Keep  Space' }, true);
  assert.equal(found.length, 1);
  assert.equal(found[0].id, n.id);
  assert.deepEqual(found[0].tags, ['👍', 'Keep  Space', '👎']);
  assert.equal(found[0].status, 'open');
  await run('add_note', { ...at, held: true, tags: ['Private'] });
  assert.deepEqual(await run('search', { kind: 'note', tag: 'Private' }, true), []);
  assert.equal(found[0].verdict, undefined);
  assert.equal(found[0].thread, undefined);
  assert.equal(found[0].selection, undefined);
  assert.equal(found[0].awaiting, 'agent');
  assert.deepEqual(
    (await run('search', { kind: 'note', tag: '👎' }, true)).map((r: { id: string }) => r.id),
    [n.id],
  );
  assert.deepEqual((await run('tag_note', { ...ref, tag: '👍', remove: true })).tags, ['Keep  Space', '👎']);
  await assert.rejects(run('tag_note', { ...ref, tag: '   ' }), /needs text/);
  assert.equal(fs.existsSync(taste) ? fs.readFileSync(taste, 'utf8') : undefined, before);
});

test('a note is answered and fixed by its id alone, on whatever it is on, and one held stays unknown to an agent', async () => {
  const { run } = project();
  const n = await run('add_note', at);
  const answered = await run('note', { id: n.id, text: 'Which one?' }, true);
  assert.equal(answered.thread.at(-1).text, 'Which one?');
  const fixed = await run('note', { id: n.id, text: 'Moved it', resolve: true }, true);
  assert.equal(fixed.review, 'waiting');

  const on = await run('add_note', { on: TITLE, text: 'Too tall' });
  assert.equal((await run('note', { id: on.id, text: 'Shorter now' }, true)).on, TITLE);

  const held = await run('add_note', { ...at, held: true });
  for (const id of [held.id, 'nothing']) await assert.rejects(run('note', { id, text: 'Hello' }, true), new RegExp(`note ${id} not found`));
  // a new note still says what it is on
  await assert.rejects(run('note', { t: 1, text: 'Hello' }, true), /give the composition/);
});

test('not planned ends the discussion without accepting a pending fix, reopening keeps its history', async () => {
  const { run } = project();
  const n = await run('add_note', { ...at, tags: ['像在呼吸'] });
  const ref = { composition: at.composition, id: n.id };
  const pending = await run('resolve_note', { ...ref, resolution: 'Moved' }, true);
  assert.equal(pending.review, 'waiting');
  assert.equal(pending.closeReason, undefined);
  await assert.rejects(run('set_note_status', { ...ref, status: 'resolved' }, true), /only a person/);
  await assert.rejects(run('review_note', { ...ref, verdict: 'accepted' }, true), /only a person/);
  const close = { ...ref, status: 'resolved', reason: 'not_planned' };
  await run('set_note_status', close);
  const closed = await run('set_note_status', close);
  assert.equal(closed.closeReason, 'not_planned');
  assert.equal(closed.review, undefined);
  assert.equal(closed.keep, undefined);
  assert.equal(closed.thread.length, 2);
  const [read] = await run('list_notes', { reason: 'not_planned' }, true);
  assert.equal(read.awaiting, null);
  assert.equal(read.id, n.id);
  assert.equal((await run('inbox', { all: true, peek: true }, true)).notes[0].thread.at(-1).closeReason, 'not_planned');
  await assert.rejects(run('resolve_note', ref, true), /reopen/);
  await assert.rejects(run('set_note_status', { ...ref, status: 'open', reason: 'resolved' }), /no close reason/);
  const opened = await run('set_note_status', { ...ref, status: 'open' });
  assert.equal(opened.closeReason, undefined);
  assert.equal(opened.thread.at(-1).status, 'open');
  assert.equal(opened.thread.at(-2).closeReason, 'not_planned');
  assert.deepEqual(opened.tags, n.tags);
  await run('resolve_note', ref, true);
  const accepted = await run('review_note', { ...ref, verdict: 'accepted' });
  assert.equal(accepted.closeReason, 'resolved');
  assert.equal(accepted.review, 'accepted');
  assert.deepEqual(accepted.tags, n.tags);
});

test('old closures on library items remain resolved and explicit verdicts survive tag edits', async () => {
  const { ctx, run } = project();
  const on = TITLE;
  const n = await run('add_note', { on, text: 'Title', verdict: 'good', tags: ['👎'] });
  const lib = new Library(ctx.project);
  const old = lib.example(n.id);
  old.status = 'resolved';
  lib.save(old);
  const [listed] = await run('list_notes', { on, reason: 'resolved' });
  assert.equal(listed.closeReason, 'resolved');
  assert.equal(listed.verdict, 'good');
  const tagged = await run('tag_note', { on, id: n.id, tag: '👎', remove: true });
  assert.equal(tagged.tags, undefined);
  assert.equal(tagged.verdict, 'good');
  assert.equal(tagged.status, 'resolved');
  assert.equal(lib.example(n.id).closeReason, undefined);
});

test('project feedback tags span closed discussions and library items, and follow reader visibility', async () => {
  const { ctx, run } = project();
  const n = await run('add_note', { ...at, tags: [' Keep  Space ', '节奏'] });
  const ref = { composition: at.composition, id: n.id };
  await run('set_note_status', { ...ref, status: 'resolved', reason: 'not_planned' });
  await run('add_note', { on: TITLE, text: 'Cover', tags: ['节奏', '👎'] });
  const held = await run('add_note', { ...at, held: true, tags: ['Private'] });
  assert.deepEqual(await project().run('list_feedback_tags', {}), []);
  assert.deepEqual(await run('list_feedback_tags', {}, true), ['Keep  Space', '节奏', '👎']);
  assert.deepEqual(await run('list_feedback_tags', {}), ['Keep  Space', 'Private', '节奏', '👎']);
  await run('hand_feedback', { ids: [held.id], to: 'chat' });
  assert.deepEqual(await registry.run('list_feedback_tags', {}, { ...ctx, surface: 'cli' }), ['Keep  Space', '节奏', '👎']);
  assert.deepEqual(await registry.run('list_feedback_tags', {}, { ...ctx, surface: 'mcp', by: { chat: 'built-in', message: 'read' } }), [
    'Keep  Space',
    'Private',
    '节奏',
    '👎',
  ]);
  await run('tag_note', { ...ref, tag: 'Keep  Space', remove: true });
  assert.deepEqual(await run('list_feedback_tags', {}, true), ['节奏', '👎']);
  const [after] = await run('list_notes', { reason: 'not_planned' });
  assert.equal(after.id, n.id);
  assert.equal(after.thread.length, 1);
  assert.equal(after.verdict, undefined);
  assert.equal(after.selection, undefined);
});

test('a suggestion from an agent stays attributed to the agent and outside the project tags and Taste', async () => {
  const { ctx, run } = project();
  const taste = path.join(ctx.project.dir, 'TASTE.md');
  const readTaste = () => (fs.existsSync(taste) ? fs.readFileSync(taste, 'utf8') : undefined);
  const before = readTaste();
  const n = await run('note', { ...at, text: 'Suggested tag: faster' }, true);
  assert.equal(n.by.kind, 'agent');
  assert.equal(n.author, 'agent');
  for (const input of [at, { on: TITLE, text: 'Cover' }]) {
    for (const fields of [{ author: 'human' }, { author: 'agent', verdict: 'good' }, { tags: ['👍'] }]) {
      await assert.rejects(registry.run('add_note', { ...input, ...fields }, { ...ctx, surface: 'cli' }), /only a person/);
    }
    await assert.rejects(run('add_note', { ...input, author: 'human' }, true), /only a person/);
    await assert.rejects(run('note', { ...input, verdict: 'good' }, true), /only a person/);
    await assert.rejects(run('add_note', { ...input, tags: ['faster'] }, true), /only a person/);
  }
  await assert.rejects(run('tag_note', { composition: at.composition, id: n.id, tag: '👍' }, true), /only a person/);
  assert.deepEqual(await run('list_feedback_tags', {}), []);
  assert.equal((await run('list_notes', {})).length, 1);
  assert.equal(readTaste(), before);
});

test('an explicit CLI verdict is personal, and a chat cannot give one through a CLI context', async () => {
  const { ctx } = project();
  const cli = { ...ctx, surface: 'cli' as const };
  for (const input of [at, { on: TITLE, text: 'Cover' }]) {
    const judged = { ...input, verdict: 'bad' };
    await assert.rejects(registry.run('add_note', judged, { ...cli, by: { chat: 'agent', message: 'reply' } }), /only a person/);
    const n = (await registry.run('add_note', judged, cli)) as { author: string; by: { kind: string }; verdict: string };
    assert.equal(n.author, 'human');
    assert.equal(n.by.kind, 'person');
    assert.equal(n.verdict, 'bad');
  }
});
