// Projects: the list a person works from, kept in the MOGA home, so several can be open at once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { recent } from '../core/log.ts';
import { requestOperation } from '../studio/operation-client.ts';
import { registry } from '../ops/registry.ts';
import { head } from '../ops/history.ts';
import { createContext } from '../ops/context.ts';
import { seedMentionSources } from './mention-sources.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);

test('open and make projects; the last opened comes first; a moved folder is marked missing', async () => {
  const a = await run('open_project', { dir: ctx.project.dir });
  const b = await run('new_project', { name: '第二个片子' });
  assert.ok(fs.existsSync(path.join(b.dir, 'moga.json')));
  assert.equal(b.composition, 'main');
  let all = await run('list_projects', {});
  assert.deepEqual(
    all.map((p: any) => p.id),
    [b.id, a.id],
  );
  // the id is the folder's: opening it again keeps the id and moves it to the front
  assert.equal((await run('open_project', { dir: ctx.project.dir })).id, a.id);
  assert.equal((await run('list_projects', {}))[0].id, a.id);
  fs.rmSync(b.dir, { recursive: true });
  all = await run('list_projects', {});
  assert.equal(all.find((p: any) => p.id === b.id).missing, true);
  await assert.rejects(run('open_project', { dir: os.tmpdir() }), /not a MOGA project/);
});

test('one server serves every project at /p/<id>/, each with its own operations and stage', async (t) => {
  const { createHandler, withProjects, listen } = await import('../server/http.ts');
  const other = createContext(tmpProject());
  fs.writeFileSync(path.join(other.project.dir, 'moga.json'), JSON.stringify({ name: '另一个工程' }));
  const e = await run('open_project', { dir: other.project.dir });
  const srv = await listen(
    withProjects(createHandler(ctx.project, { registry, ctx }), (id) => {
      assert.equal(id, e.id);
      return createHandler(other.project, { registry, ctx: createContext(other.project.dir) });
    }),
  );
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try {
    const main = await fetch(`${base}/api/ops/info`, { method: 'POST' }).then((r) => r.json());
    const p = await fetch(`${base}/p/${e.id}/api/ops/info`, { method: 'POST' }).then((r) => r.json());
    assert.notEqual(main.result.name, '另一个工程');
    assert.equal(p.result.name, '另一个工程');
    const stage = await fetch(`${base}/p/${e.id}/api/stage?composition=teaser`).then((r) => r.json());
    assert.ok(stage.doc.elements.length);
    const input = { composition: 'teaser', element: 'headline' };
    const scoped = `${base}/p/${e.id}`;
    const reply = await (await requestOperation(scoped, 'element_params', input)).json();
    assert.ok(reply.ok, JSON.stringify(reply));
    assert.equal(reply.result.element, input.element);
    assert.deepEqual(reply, await fetch(`${scoped}/api/ops/element_params`, { method: 'POST', body: JSON.stringify(input) }).then((r) => r.json()));
    const original = reply.result.params.find((p) => p.name === 'x')!.value;
    const value = Number(original) + 24;
    const changed = await (await requestOperation(scoped, 'set_param', { ...input, name: 'x', value })).json();
    assert.ok(changed.ok, JSON.stringify(changed));
    for (const [at, expected] of [
      [scoped, value],
      [base, original],
    ] as const) {
      const read = await (await requestOperation(at, 'element_params', input)).json();
      assert.ok(read.ok);
      assert.equal(read.result.params.find((p) => p.name === 'x')?.value, expected);
    }
    await t.test('undo and redo record one step each in the window that made the change', async () => {
      const edit = head(other.project)!;
      const root = head(ctx.project)?.id;
      const undo = await (await requestOperation(scoped, 'undo', {})).json();
      const undone = head(other.project)!;
      assert.deepEqual(undo, { ok: true, result: { id: undone.id, message: `撤回：${edit.message}`, undoes: edit.id } });
      assert.equal(undone.parent, edit.id);
      const redo = await (await requestOperation(scoped, 'redo', {})).json();
      const redone = head(other.project)!;
      assert.deepEqual(redo, { ok: true, result: { id: redone.id, message: `重做：${edit.message}`, redoes: edit.id } });
      assert.equal(redone.parent, undone.id);
      assert.deepEqual(redone.tree, edit.tree);
      assert.equal(head(ctx.project)?.id, root);

      // A plain POST can still omit its body.
      const empty = await fetch(`${scoped}/api/ops/redo`, { method: 'POST' });
      assert.equal(empty.status, 400);
      const failure = await empty.json();
      assert.ok(!failure.ok && failure.ref && failure.error.includes('nothing to redo'));
      assert.ok(recent().some((e) => e.ev === 'op.redo' && e.surface === 'http' && e.ref === failure.ref));
      for (const op of ['undo', 'redo']) assert.ok(recent().some((e) => e.ev === `op.${op}` && e.surface === 'http' && e.ok && e.call));
      assert.equal(head(other.project)?.id, redone.id);
    });
    await t.test('token writes keep the public replies and history in the addressed project', async () => {
      const ref = 'brand.sky';
      const token = '{brand.sky}';
      const root = head(ctx.project)?.id;
      const before = head(other.project)!.id;
      const made = await fetch(`${scoped}/api/ops/put_token`, { method: 'POST', body: JSON.stringify({ ref, type: 'color', value: '#0088aa' }) });
      assert.deepEqual(await made.json(), { ok: true, result: { token, uses: 0 } });
      const edit = head(other.project)!;
      assert.equal(edit.parent, before);
      assert.equal(edit.op, 'put_token');
      const named = await (await requestOperation(scoped, 'put_token', { ref: token, name: 'Sky', message: 'Name the sky color' })).json();
      assert.deepEqual(named, { ok: true, result: { token, uses: 0 } });
      const rename = head(other.project)!;
      assert.equal(rename.parent, edit.id);
      assert.equal(rename.message, 'Name the sky color');
      const wrong = await (await requestOperation(base, 'delete_token', { ref })).json();
      assert.ok(!wrong.ok && wrong.ref);
      const deleted = await (await requestOperation(scoped, 'delete_token', { ref, replace: '{md.sys.color.primary}' })).json();
      assert.deepEqual(deleted, { ok: true, result: { deleted: ref, replaced: 0, with: '{md.sys.color.primary}' } });
      assert.equal(head(other.project)!.parent, rename.id);
      assert.equal(head(ctx.project)?.id, root);
    });
    const scopedInfo = await (await requestOperation(scoped, 'info', {})).json();
    assert.ok(scopedInfo.ok && scopedInfo.result.name === p.result.name);
    const failure = await (await requestOperation(base, 'element_params', { ...input, element: 'no-such-element' })).json();
    assert.ok(!failure.ok && failure.ref && failure.error.includes('no-such-element'));
    await assert.rejects(requestOperation(base, 'element_params', input, AbortSignal.abort()), { name: 'AbortError' });

    const added = await (await requestOperation(scoped, 'add_note', { on: 'asset:title', text: 'check the title', message: 'Review title' })).json();
    assert.ok(added.ok);
    const filter = { on: 'asset:title' };
    const listed = await (await requestOperation(scoped, 'list_notes', filter)).json();
    assert.ok(listed.ok);
    const item = listed.result.find((note) => note.id === added.result.id);
    assert.ok(item && item.on === filter.on && item.unread === 0 && item.awaiting === 'agent');
    assert.equal(item.where, undefined);
    const root = await (await requestOperation(base, 'list_notes', filter)).json();
    assert.ok(root.ok && !root.result.some((note) => note.id === added.result.id));

    const legacy = await fetch(`${scoped}/api/ops/add_note`, {
      method: 'POST',
      body: JSON.stringify({ composition: 'teaser', layer: 'headline', t: 0, text: 'check the first frame' }),
    }).then((r) => r.json());
    assert.ok(legacy.ok);
    const all = await (await requestOperation(scoped, 'list_notes', {})).json();
    assert.ok(all.ok && all.result.find((note) => note.id === legacy.result.id)?.where?.elements[0]?.id === 'headline');

    await t.test('a named version belongs to its window and history keeps its public dispatch order', async () => {
      const previous = head(other.project)!;
      const rootHead = head(ctx.project)?.id;
      const name = 'First cut';
      const made = await (await requestOperation(scoped, 'snapshot', { name })).json();
      assert.ok(made.ok);
      const { tree, ...row } = made.result;
      assert.equal(row.snapshot, name);
      assert.equal(row.parent, previous.id);
      assert.equal(tree['compositions/teaser.json'], previous.tree['compositions/teaser.json']);
      assert.equal(head(ctx.project)?.id, rootHead);
      const list = await (await requestOperation(scoped, 'history', { limit: 2 })).json();
      assert.ok(list.ok);
      assert.deepEqual(list.result[0], row);
      assert.equal(list.result[1]?.id, previous.id);
      const root = await (await requestOperation(base, 'history', { snapshots: true })).json();
      assert.ok(root.ok && !root.result.some((c) => c.id === row.id));

      const post = (name: string, args: object) => fetch(`${scoped}/api/ops/${name}`, { method: 'POST', body: JSON.stringify(args) }).then((r) => r.json());
      const element = await (await requestOperation(scoped, 'history', { ...input, limit: 1 })).json();
      assert.ok(element.ok && element.result.length === 1);
      assert.deepEqual(await post('history', { composition: input.composition, layer: input.element, limit: 1 }), element);
      const file = { commit: row.id, path: 'moga.json' };
      const shown = await post('history', { ...file, from: previous.id });
      assert.ok(shown.ok && shown.result.name === '另一个工程');
      const changes = await post('history', { from: previous.id, to: row.id });
      assert.ok(changes.ok && Array.isArray(changes.result.units));
      assert.deepEqual(await post('history', { commit: row.id }), changes);
      const pending = { limit: 1, all: true };
      const batches = await (await requestOperation(scoped, 'pending_changes', pending)).json();
      assert.ok(batches.ok);
      assert.deepEqual(await post('history', { ...file, ...pending, pending: true }), batches);

      const bad = await (await requestOperation(scoped, 'snapshot', { name: '' })).json();
      assert.ok(!bad.ok && bad.ref);
      assert.equal(head(other.project)?.id, row.id);
      assert.ok(recent().some((e) => e.ev === 'op.snapshot' && e.surface === 'http' && e.ref === bad.ref));
      assert.ok(recent().some((e) => e.ev === 'op.history' && e.surface === 'http' && e.ok && e.call));
    });

    await t.test('restoring and reverting in a window respect the target and record only changes', async () => {
      const start = head(other.project)!;
      const rootHead = head(ctx.project)?.id;
      const paths = ['compositions/teaser.json'];
      const setX = async (x: number) => {
        assert.ok((await (await requestOperation(scoped, 'set_param', { ...input, name: 'x', value: x })).json()).ok);
        return head(other.project)!.id;
      };
      const first = await setX(value + 1);
      const later = await setX(value + 2);
      const conflict = await (await requestOperation(scoped, 'revert', { commit: first })).json();
      assert.ok(!conflict.ok && conflict.ref);
      assert.match(conflict.error, /nothing was changed:[\s\S]*headline\/props\/x/);
      assert.ok(recent().some((e) => e.ev === 'op.revert' && e.surface === 'http' && e.ref === conflict.ref));
      assert.equal(head(other.project)?.id, later);
      const readX = await (await requestOperation(scoped, 'element_params', input)).json();
      assert.ok(readX.ok && readX.result.params.find((p) => p.name === 'x')?.value === value + 2);

      const reversed = await (await requestOperation(scoped, 'revert', { commit: later })).json();
      assert.ok(reversed.ok && reversed.result.id);
      assert.deepEqual(reversed.result, { id: head(other.project)?.id, message: head(other.project)?.message, reverts: later, files: paths });
      const again = await (await requestOperation(scoped, 'revert', { commit: later })).json();
      assert.deepEqual(again, { ok: true, result: { id: null, message: 'nothing to take back: it is already undone', reverts: later, files: [] } });
      assert.equal(head(other.project)?.id, reversed.result.id);

      const made = await fetch(`${scoped}/api/ops/new_composition`, { method: 'POST', body: JSON.stringify({ name: 'interlude' }) }).then((r) => r.json());
      assert.ok(made.ok);
      const files = await (await requestOperation(scoped, 'restore', { commit: first, before: true, paths })).json();
      assert.deepEqual(files, { ok: true, result: { to: start.id, files: paths } });
      assert.equal(head(other.project)?.tree[paths[0]], start.tree[paths[0]]);
      assert.ok(other.project.list('compositions').includes('interlude'));
      const element = await (await requestOperation(scoped, 'restore', { commit: first, ...input })).json();
      assert.deepEqual(element, { ok: true, result: { to: first, ...input, files: paths } });
      const legacy = await fetch(`${scoped}/api/ops/restore`, {
        method: 'POST',
        body: JSON.stringify({ commit: first, composition: input.composition, layer: input.element, paths: ['compositions/interlude.json'] }),
      }).then((r) => r.json());
      assert.deepEqual(legacy, { ok: true, result: { to: first, ...input, files: [] } });
      const whole = await (await requestOperation(scoped, 'restore', { commit: start.id, message: 'Back to the first cut' })).json();
      assert.ok(whole.ok);
      assert.deepEqual(whole.result.files.sort(), ['compositions/interlude.json', ...paths]);
      assert.deepEqual(head(other.project)?.tree, start.tree);
      assert.equal(head(other.project)?.message, 'Back to the first cut');
      assert.equal(head(ctx.project)?.id, rootHead);
    });

    await t.test("note replies and verdicts use the window's project and its latest change", async () => {
      const target = { ...filter, id: added.result.id };
      const wrongProject = await (await requestOperation(base, 'reply_note', { ...target, text: 'wrong window' })).json();
      assert.ok(!wrongProject.ok && wrongProject.ref && wrongProject.error.includes(target.id));

      const change = head(other.project);
      assert.ok(change);
      const posted = await (await requestOperation(scoped, 'reply_note', { ...target, text: 'Move it up', message: 'Review placement' })).json();
      assert.ok(posted.ok);
      assert.equal(posted.result.thread?.at(-1)?.text, 'Move it up');
      assert.equal(posted.result.thread?.at(-1)?.author, 'person');

      for (const [args, expected] of [
        [{ ...target, text: '' }, /invalid input for reply_note/],
        [{ ...target, text: 'reply', feedback: ['missing'] }, /no feedback "missing"/],
        [{ id: target.id, text: 'reply' }, /give the composition/],
        [{ ...target, composition: 'teaser', text: 'reply' }, /not both/],
      ] as const) {
        const response = await fetch(`${scoped}/api/ops/reply_note`, { method: 'POST', body: JSON.stringify(args) });
        assert.equal(response.status, 400);
        const failure = await response.json();
        assert.ok(!failure.ok && failure.ref);
        assert.match(failure.error, expected);
      }
      assert.equal(head(other.project)?.id, change.id);

      const fixed = await (await requestOperation(scoped, 'resolve_note', target)).json();
      assert.ok(fixed.ok && fixed.result.status === 'resolved' && fixed.result.review === 'waiting');
      assert.equal(fixed.result.thread?.at(-1)?.commit, change.id);
      const reopened = await (await requestOperation(scoped, 'review_note', { ...target, verdict: 'not_fixed', text: 'Higher' })).json();
      assert.ok(reopened.ok && reopened.result.status === 'open' && reopened.result.review === 'rejected');
      assert.equal(reopened.result.thread?.at(-1)?.text, 'Higher');
      const handled = await (await requestOperation(scoped, 'set_note_status', { ...target, status: 'resolved' })).json();
      assert.ok(handled.ok && handled.result.thread?.at(-1)?.status === 'resolved');

      const accepted = await fetch(`${scoped}/api/ops/review_note`, {
        method: 'POST',
        body: JSON.stringify({ composition: 'teaser', id: legacy.result.id, verdict: 'accepted' }),
      }).then((r) => r.json());
      assert.ok(accepted.ok && accepted.result.review === 'accepted');
    });

    await t.test('feedback handoff filters held notes in the window project without adding to history', async () => {
      const at = { composition: 'teaser' };
      const film = await (await requestOperation(scoped, 'add_note', { ...at, t: 0, text: 'For agents', held: true })).json();
      const item = await (await requestOperation(scoped, 'add_note', { ...filter, text: 'For chat', held: true })).json();
      assert.ok(film.ok && item.ok);
      const before = head(other.project)?.id;
      assert.ok(before);
      const none = { ok: true, result: { handed: 0, ids: [] } };
      assert.deepEqual(await (await requestOperation(base, 'hand_feedback', { ids: [film.result.id] })).json(), none);
      assert.deepEqual(await (await requestOperation(scoped, 'hand_feedback', { ...at, ...filter })).json(), none);
      const chat = await (await requestOperation(scoped, 'hand_feedback', { ...filter, ids: [item.result.id], to: 'chat' })).json();
      assert.deepEqual(chat, { ok: true, result: { handed: 1, ids: [item.result.id] } });
      const all = await fetch(`${scoped}/api/ops/hand_feedback`, { method: 'POST', body: JSON.stringify({ ids: [] }) }).then((r) => r.json());
      assert.deepEqual(all, { ok: true, result: { handed: 1, ids: [film.result.id] } });
      assert.deepEqual(await (await requestOperation(scoped, 'hand_feedback', {})).json(), none);
      const state = await (await requestOperation(scoped, 'feedback_state', filter)).json();
      assert.deepEqual(state, { ok: true, result: { waiting: [], read: [] } });
      for (const args of [{}, { ...at, ...filter }]) {
        const response = await fetch(`${scoped}/api/ops/feedback_state`, { method: 'POST', body: JSON.stringify(args) });
        assert.equal(response.status, 400);
        const failure = await response.json();
        assert.ok(!failure.ok && failure.ref);
        assert.match(failure.error, /give .*composition/);
      }
      assert.equal(head(other.project)?.id, before);
    });

    await t.test('a window reviews its agent version, keeps its linked feedback and rolls back a conflicting field', async () => {
      const target = { composition: 'teaser', element: 'headline' };
      const note = await (await requestOperation(scoped, 'add_note', { ...target, t: 0, text: 'Move the title' })).json();
      assert.ok(note.ok);
      const props = (x: number) => ({ ...target, props: { x } });
      await registry.run('set_props', props(301), other);
      const from = head(other.project)!.id;
      await registry.run('set_props', { ...props(355), feedback: [note.result.id], basis: ['taste'] }, { ...other, surface: 'mcp', client: 'codex' });
      const commit = head(other.project)!.id;
      const changes = await (await requestOperation(scoped, 'changes', { from, to: commit, plays: true })).json();
      assert.ok(changes.ok);
      const unit = changes.result.units[0]!;
      assert.ok(unit.plays?.length);
      assert.equal(unit.layer, target.element);
      assert.equal(unit.feedback?.[0]?.id, note.result.id);
      assert.equal(changes.result.basis?.[0]?.kind, 'taste');
      const legacy = await fetch(`${scoped}/api/ops/changes`, { method: 'POST', body: JSON.stringify({ commit, plays: true }) });
      assert.deepEqual(await legacy.json(), changes);
      const pending = await (await requestOperation(scoped, 'pending_changes', {})).json();
      assert.ok(pending.ok && pending.result.some((b) => b.to === commit && b.pending[0]?.id === unit.id));
      const wrong = await (await requestOperation(base, 'review_change', { commit, decision: 'accept' })).json();
      assert.ok(!wrong.ok && wrong.ref);
      const accepted = await (await requestOperation(scoped, 'review_change', { commit, decision: 'accept', clip: false })).json();
      assert.deepEqual(accepted, { ok: true, result: { decision: 'accepted', units: [unit.id], answered: [note.result.id] } });
      assert.equal(head(other.project)?.id, commit);
      const all = await (await requestOperation(scoped, 'pending_changes', { all: true, limit: 1 })).json();
      assert.ok(all.ok && all.result[0]?.to === commit && all.result[0].pending.length === 0);

      await registry.run('set_props', props(390), other);
      const later = head(other.project)!.id;
      const back = { commit, decision: 'rollback' } as const;
      const conflict = await (await requestOperation(scoped, 'review_change', back)).json();
      assert.ok(conflict.ok && conflict.result.decision === 'rolled_back');
      assert.deepEqual(conflict.result.units, []);
      assert.deepEqual(conflict.result.conflicts, [{ unit: unit.id, path: unit.fields[0]!.path, before: 301, after: 355, now: 390 }]);
      assert.equal(head(other.project)?.id, later);
      const config = path.join(other.project.dir, 'moga.json');
      const saved = fs.readFileSync(config, 'utf8');
      try {
        fs.writeFileSync(config, JSON.stringify({ ...JSON.parse(saved), view: { publisher: 'MOGA' } }));
        const denied = await (await requestOperation(scoped, 'review_change', { ...back, force: true })).json();
        assert.ok(!denied.ok && denied.ref && denied.error.includes('nothing in it can be changed'));
      } finally {
        fs.writeFileSync(config, saved);
      }
      const reason = 'Restore the title position';
      const forced = await (await requestOperation(scoped, 'review_change', { ...back, force: true, feedback: reason })).json();
      assert.ok(forced.ok && forced.result.decision === 'rolled_back');
      assert.deepEqual(forced.result.conflicts, []);
      assert.deepEqual(forced.result.units, [unit.id]);
      assert.equal(forced.result.notes[unit.id], note.result.id);
      assert.deepEqual(forced.result.reopened, [note.result.id]);
      const latest = head(other.project)!;
      assert.equal(latest.op, 'review_change');
      assert.equal(latest.parent, later);
      const result = await (await requestOperation(scoped, 'changes', { commit })).json();
      assert.ok(result.ok && result.result.units[0]?.now === 'before' && result.result.units[0]?.decision === 'rolled_back');
      const notes = await (await requestOperation(scoped, 'list_notes', { composition: target.composition })).json();
      assert.ok(notes.ok && notes.result.find((n) => n.id === note.result.id)?.thread?.at(-1)?.text === reason);
    });

    await t.test('judging and removing an example respect the window, write permissions and feedback history', async () => {
      const input = { scope: 'element', element: 'headline', composition: 'teaser', verdict: 'good', note: 'Clear @title', still: false } as const;
      const before = head(other.project)?.id;
      const marked = await (await requestOperation(scoped, 'mark_example', { ...input, message: 'Keep title' })).json();
      assert.ok(marked.ok);
      const mark = marked.result;
      assert.equal(mark.scope, 'layer');
      assert.equal(mark.layer, 'headline');
      assert.equal(mark.verdict, 'good');
      assert.ok(recent().some((e) => e.ev === 'op.mark_example' && e.surface === 'http' && e.ok && e.call));
      assert.deepEqual(mark.mentions, ['title']);
      assert.ok(!('snapshot' in mark) && !('address' in mark));
      // Judgements live with feedback. Only a change to a tracked project file advances its history.
      assert.equal(head(other.project)?.id, before);

      const legacy = await fetch(`${scoped}/api/ops/mark_example`, {
        method: 'POST',
        body: JSON.stringify({ ...input, scope: 'scene', element: undefined, scene: 'team' }),
      }).then((r) => r.json());
      assert.ok(legacy.ok && legacy.result.scope === 'layer' && legacy.result.layer === 'team');
      const latest = head(other.project)!.id;
      for (const [args, expected] of [
        [{ ...input, note: undefined }, /a note/],
        [{ ...input, note: '' }, /invalid input for mark_example/],
        [{ ...input, region: { x: 0, y: 0, w: 1, h: 1 } }, /region belongs to a frame/],
        [{ ...input, feedback: ['missing'] }, /no feedback "missing"/],
      ] as const) {
        const response = await fetch(`${scoped}/api/ops/mark_example`, { method: 'POST', body: JSON.stringify(args) });
        assert.equal(response.status, 400);
        const failure = await response.json();
        assert.ok(!failure.ok && failure.ref);
        assert.match(failure.error, expected);
      }
      const id = { id: mark.id };
      const wrongWindow = await (await requestOperation(base, 'remove_example', id)).json();
      assert.ok(!wrongWindow.ok && wrongWindow.ref);
      assert.ok(recent().some((e) => e.ev === 'op.remove_example' && e.ref === wrongWindow.ref && e.surface === 'http'));
      const configPath = path.join(other.project.dir, 'moga.json');
      const config = fs.readFileSync(configPath, 'utf8');
      try {
        fs.writeFileSync(configPath, JSON.stringify({ ...JSON.parse(config), view: { publisher: 'MOGA' } }));
        for (const denied of [
          await (await requestOperation(scoped, 'mark_example', input)).json(),
          await (await requestOperation(scoped, 'remove_example', id)).json(),
          await (await requestOperation(scoped, 'restore', { commit: latest })).json(),
          await (await requestOperation(scoped, 'revert', { commit: latest })).json(),
          await (await requestOperation(scoped, 'put_token', { ref: 'brand.sky', type: 'color', value: '#0088aa' })).json(),
          await (await requestOperation(scoped, 'delete_token', { ref: 'brand.sky' })).json(),
          await (await requestOperation(scoped, 'import_tokens', { project: e.id })).json(),
          await (await requestOperation(scoped, 'link_codebase', { path: ctx.project.dir })).json(),
          await (await requestOperation(scoped, 'add_site', { url: 'http://fixture.invalid' })).json(),
          await (await requestOperation(scoped, 'undo', {})).json(),
          await (await requestOperation(scoped, 'redo', {})).json(),
        ]) {
          assert.ok(!denied.ok && denied.ref);
          assert.match(denied.error, /nothing in it can be changed/);
        }
      } finally {
        fs.writeFileSync(configPath, config);
      }
      assert.equal(head(other.project)?.id, latest);
      const removed = await (await requestOperation(scoped, 'remove_example', { ...id, message: 'Withdraw title judgement' })).json();
      assert.deepEqual(removed, { ok: true, result: { removed: mark.id } });
      assert.equal(head(other.project)?.id, latest);
      const remaining = await (await requestOperation(scoped, 'list_examples', {})).json();
      assert.ok(remaining.ok && !remaining.result.some((e) => e.id === mark.id));
    });

    await t.test('importing tokens previews conflicts and writes history only in the destination window', async () => {
      const { id: project } = await run('open_project', { dir: ctx.project.dir });
      const ref = '{size.label}';
      for (const [url, value] of [
        [base, 24],
        [scoped, 16],
      ] as const) {
        assert.ok((await (await requestOperation(url, 'put_token', { ref, type: 'dimension', value })).json()).ok);
      }
      const sourceHead = head(ctx.project)!.id;
      const before = head(other.project)!.id;
      for (const input of [{}, { project: 'wrong' }, { project, refs: [false] }, { project, conflicts: 'merge' }]) {
        const response = await fetch(`${scoped}/api/ops/import_tokens`, { method: 'POST', body: JSON.stringify(input) });
        assert.equal(response.status, 400);
        const error = await response.json();
        assert.ok(!error.ok && error.ref && error.error.includes('invalid input for import_tokens'));
      }
      const same = await (await requestOperation(base, 'import_tokens', { project })).json();
      assert.ok(!same.ok && same.ref && same.error.includes('that is this project'));
      const input = { project, refs: [ref] };
      const conflicts = [{ ref, mine: 16, theirs: 24 }];
      const preview = await (await requestOperation(scoped, 'import_tokens', input)).json();
      assert.deepEqual(preview, { ok: true, result: { imported: [], shared: [], conflicts } });
      assert.equal(head(other.project)!.id, before);

      const copy = { ...input, conflicts: 'copy' } as const;
      const as = '{size.label-2}';
      assert.deepEqual(await (await requestOperation(scoped, 'import_tokens', copy)).json(), {
        ok: true,
        result: { imported: [{ ref, as }], shared: [], conflicts },
      });
      const copied = head(other.project)!;
      assert.equal(copied.parent, before);
      assert.deepEqual(await (await requestOperation(scoped, 'import_tokens', copy)).json(), { ok: true, result: { imported: [], shared: [as], conflicts } });
      assert.equal(head(other.project)!.id, copied.id);
      const replace = await (await requestOperation(scoped, 'import_tokens', { ...input, conflicts: 'replace', message: 'Use the imported size' })).json();
      assert.deepEqual(replace, { ok: true, result: { imported: [{ ref }], shared: [], conflicts } });
      const replaced = head(other.project)!;
      assert.deepEqual([replaced.parent, replaced.op, replaced.message], [copied.id, 'import_tokens', 'Use the imported size']);
      assert.equal(head(ctx.project)!.id, sourceHead);
    });

    // a composition the project lacks is an answer (404), which the compare tells apart from a failure to load
    assert.equal((await fetch(`${base}/p/${e.id}/api/stage?composition=nope`)).status, 404);
    assert.equal((await fetch(`${base}/p/${e.id}/runtime/stage.html`)).status, 200);
    // a render named in Chinese, with a space, downloads by its name (not the app's index.html)
    fs.mkdirSync(ctx.outDir, { recursive: true });
    fs.writeFileSync(path.join(ctx.outDir, '样例 工程.moga'), 'zip');
    assert.equal(await fetch(`${base}/files/${encodeURIComponent('样例 工程.moga')}`).then((r) => r.text()), 'zip');
    await t.test('settings address the request project and Home renames the explicit id without a history entry', async () => {
      const heads = () => [head(ctx.project)?.id, head(other.project)?.id];
      const before = heads();
      const file = path.join(other.project.dir, 'moga.json');
      const saved = fs.readFileSync(file, 'utf8');
      const root = await (await requestOperation(base, 'project_settings', {})).json();
      const read = await (await requestOperation(scoped, 'project_settings', {})).json();
      assert.deepEqual(read, { ok: true, result: { name: '另一个工程', about: '', lang: other.project.sourceLang, dir: other.project.dir } });
      const plain = (op: string, body?: object) => fetch(scoped + '/api/ops/' + op, { method: 'POST', body: JSON.stringify(body) });
      assert.deepEqual(await (await plain('project_settings')).json(), read);
      assert.equal(fs.readFileSync(file, 'utf8'), saved);
      for (const [op, body] of [
        ['project_settings', { name: '   ' }],
        ['project_settings', { name: 'a'.repeat(81) }],
        ['project_settings', { about: 'a'.repeat(2001) }],
        ['rename_project', { name: 'missing id' }],
        ['rename_project', { id: 'bad', name: 'Film' }],
        ['rename_project', { id: e.id, name: '' }],
      ] as const) {
        const r = await plain(op, body);
        assert.equal(r.status, 400);
        assert.ok((await r.json()).ref);
      }
      assert.equal(fs.readFileSync(file, 'utf8'), saved);
      const changed = await (await requestOperation(scoped, 'project_settings', { about: '  About  ' })).json();
      assert.deepEqual(changed, { ok: true, result: { ...read.result, about: 'About' } });
      // The public rename accepts whitespace, then trims it. Settings rejects an empty trimmed name.
      const rename = await (await requestOperation(base, 'rename_project', { id: e.id, name: '   ' })).json();
      assert.ok(rename.ok);
      assert.deepEqual([rename.result.id, rename.result.name, rename.result.dir], [e.id, '', other.project.dir]);
      assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { ...JSON.parse(saved), name: '', about: 'About' });
      assert.deepEqual(await (await requestOperation(base, 'project_settings', {})).json(), root);
      assert.deepEqual(heads(), before);
    });
    await t.test('mention lists keep their public schema and read the addressed project', async () => {
      const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mention-code-'));
      const site = await seedMentionSources(other.project.dir, folder);
      const code = { name: 'fixture-code', path: folder, files: 1, components: 1, styles: 0, tokens: [] };
      assert.deepEqual(await (await requestOperation(scoped, 'link_codebase', { path: folder })).json(), { ok: true, result: code });
      for (const [op, error] of [
        ['link_codebase', 'give the folder'],
        ['add_site', 'invalid input for add_site'],
      ]) {
        const res = await fetch(scoped + '/api/ops/' + op, { method: 'POST' });
        const reply = await res.json();
        assert.ok(res.status === 400 && !reply.ok && reply.ref && reply.error.includes(error));
      }
      for (const at of [base, scoped]) {
        const discovery = await fetch(at + '/api/ops').then((r) => r.json());
        for (const name of ['list_codebases', 'list_sites'] as const) {
          const op = discovery.find((o: { name: string }) => o.name === name);
          assert.deepEqual(op.input, { type: 'object', properties: {} });
          assert.equal(op.mutates, false);
          const result = at === base ? [] : [name === 'list_codebases' ? code : site];
          const typed = await (await requestOperation(at, name, {})).json();
          assert.deepEqual(typed, { ok: true, result });
          for (const body of [undefined, '{"unused":true}']) {
            const plain = await fetch(at + '/api/ops/' + name, { method: 'POST', body });
            assert.equal(plain.status, 200);
            assert.deepEqual(await plain.json(), typed);
          }
        }
      }
    });
  } finally {
    srv.close();
  }
});

test('an indexed folder lists the projects in it; exporting puts a copy there for another computer', async () => {
  const shared = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-shared-'));
  assert.deepEqual(await run('indexed_folders', {}), []);
  await assert.rejects(run('export_project', {}), /add a folder to index/);
  assert.deepEqual(await run('index_folder', { dir: shared }), [shared]);
  // a project someone put there (on another computer) is listed without opening it
  const other = path.join(shared, '团队', '秋季片子');
  fs.mkdirSync(other, { recursive: true });
  fs.writeFileSync(path.join(other, 'moga.json'), JSON.stringify({ name: '秋季片子' }));
  let all = await run('list_projects', {});
  const found = all.find((p: any) => p.dir === other);
  assert.equal(found?.found, shared);
  assert.equal(found?.name, '秋季片子');
  // this project, exported: a copy in the indexed folder, without out/
  fs.mkdirSync(path.join(ctx.project.dir, 'out'), { recursive: true });
  fs.writeFileSync(path.join(ctx.project.dir, 'out', 'big.mp4'), 'x');
  const e = await run('export_project', {});
  assert.equal(path.dirname(e.dir), shared);
  assert.ok(fs.existsSync(path.join(e.dir, 'moga.json')));
  assert.ok(!fs.existsSync(path.join(e.dir, 'out')));
  all = await run('list_projects', {});
  assert.ok(all.some((p: any) => p.id === e.id && p.found === shared));
  await assert.rejects(run('export_project', {}), /exists already/);
  assert.deepEqual(await run('index_folder', { dir: shared, remove: true }), []);
  assert.ok(!(await run('list_projects', {})).some((p: any) => p.dir === other));
});

test('a new project holds its main composition, empty, titled in its language, made as a change in its history', async () => {
  const zh = await run('new_project', { name: '主合成项目', lang: 'zh-CN' });
  const doc = JSON.parse(fs.readFileSync(path.join(zh.dir, 'compositions', 'main.json'), 'utf8'));
  assert.deepEqual(doc.meta, { title: '主合成', width: 1920, height: 1080, fps: 30, duration: 10, theme: 'light', background: 'transparent' });
  assert.deepEqual(doc.elements, []);
  assert.deepEqual(fs.readdirSync(path.join(zh.dir, 'compositions')), ['main.json']);
  const there = createContext(zh.dir);
  const log = (await registry.run('history', {}, there)) as { op: string; message: string }[];
  assert.equal(log[0].op, 'new_composition');
  assert.equal(log[0].message, '新项目的主合成');
  const en = await run('new_project', { name: 'Main project' });
  assert.equal(JSON.parse(fs.readFileSync(path.join(en.dir, 'compositions', 'main.json'), 'utf8')).meta.title, 'Main');
});

test('a project packed as one .moga file opens as a new project, the same either way between desktop and web', async () => {
  fs.mkdirSync(path.join(ctx.project.dir, 'out'), { recursive: true });
  fs.writeFileSync(path.join(ctx.project.dir, 'out', 'big.mp4'), 'x');
  const packed = await run('pack_project', {});
  assert.ok(packed.file.endsWith('.moga') && fs.existsSync(packed.file) && packed.bytes > 0);
  const to = path.join(ctx.project.dir, '客户 Finals');
  const chosen = await run('pack_project', { to });
  assert.equal(chosen.file, path.join(to, path.basename(packed.file)));
  assert.deepEqual(fs.readFileSync(chosen.file), fs.readFileSync(packed.file));
  await run('pack_project', { to });
  assert.deepEqual(fs.readFileSync(chosen.file), fs.readFileSync(packed.file));
  const data = fs.readFileSync(packed.file).toString('base64');
  const a = await run('open_pack', { data });
  const b = await run('open_pack', { path: packed.file });
  assert.notEqual(a.dir, b.dir);
  assert.ok(b.dir.endsWith('-2'));
  for (const f of fs.readdirSync(path.join(ctx.project.dir, 'compositions')))
    assert.deepEqual(fs.readFileSync(path.join(a.dir, 'compositions', f)), fs.readFileSync(path.join(ctx.project.dir, 'compositions', f)));
  assert.ok(!fs.existsSync(path.join(a.dir, 'out')));
  assert.ok((await run('list_projects', {})).some((p: any) => p.id === a.id));
  await assert.rejects(run('open_pack', { data: Buffer.from('not a zip').toString('base64') }));
});

test('reveal shows a file that is there and refuses one that is not', async () => {
  fs.mkdirSync(ctx.outDir, { recursive: true });
  fs.writeFileSync(path.join(ctx.outDir, '样例 测试.mp4'), 'x');
  // the file manager may be missing here: spawning it never fails the operation
  assert.equal((await run('reveal', { path: 'out/样例 测试.mp4' })).path, path.join(ctx.outDir, '样例 测试.mp4'));
  await assert.rejects(run('reveal', { path: 'out/nope.mp4' }), /no such file/);
});

test("the start screen's menu: rename, duplicate, take off the list, delete to the Trash or for good, never the open one", async () => {
  const { startWorking, stopWorking } = await import('../agent/working.ts');
  const { onClosed } = await import('../ops/projects.ts');
  const heard: string[] = [];
  onClosed.add((id) => heard.push(id));
  const a = await run('new_project', { name: '要改名的片子' });
  // renamed in its moga.json; the folder and the id stay
  const r = await run('rename_project', { id: a.id, name: '新名字' });
  assert.equal(r.id, a.id);
  assert.equal(JSON.parse(fs.readFileSync(path.join(a.dir, 'moga.json'), 'utf8')).name, '新名字');
  assert.equal((await run('list_projects', {})).find((p: any) => p.id === a.id).name, '新名字');
  // a copy beside it, without out/, a project of its own; a second copy of the same name gets its own folder
  fs.mkdirSync(path.join(a.dir, 'out'), { recursive: true });
  fs.writeFileSync(path.join(a.dir, 'out', 'big.mp4'), 'x');
  const c = await run('duplicate_project', { id: a.id, name: '新名字 副本' });
  assert.notEqual(c.id, a.id);
  assert.equal(path.dirname(c.dir), path.dirname(a.dir));
  assert.equal(c.name, '新名字 副本');
  assert.ok(fs.existsSync(path.join(c.dir, 'compositions', 'main.json')));
  assert.ok(!fs.existsSync(path.join(c.dir, 'out')));
  const c2 = await run('duplicate_project', { id: a.id, name: '新名字 副本' });
  assert.equal(c2.dir, `${c.dir}-2`);
  // off the list, its folder kept
  assert.deepEqual(await run('forget_project', { id: c2.id }), { id: c2.id });
  assert.ok(!(await run('list_projects', {})).some((p: any) => p.id === c2.id));
  assert.ok(fs.existsSync(path.join(c2.dir, 'moga.json')));
  // the project this call runs in, and one the AI is answering in, are not deleted
  const self = await run('open_project', { dir: ctx.project.dir });
  await assert.rejects(run('delete_project', { id: self.id, trash: false }), /this project is open/);
  const k = startWorking(c.dir);
  await assert.rejects(run('delete_project', { id: c.id, trash: false }), /the AI is answering/);
  stopWorking(k);
  assert.ok(fs.existsSync(path.join(c.dir, 'moga.json')));
  // for good: the folder, its history and renders go, and so does its line in the list
  fs.mkdirSync(path.join(c.dir, 'out'), { recursive: true });
  const gone = await run('delete_project', { id: c.id, trash: false });
  assert.equal(gone.trashed, false);
  assert.ok(!fs.existsSync(c.dir));
  assert.ok(!(await run('list_projects', {})).some((p: any) => p.id === c.id));
  assert.deepEqual(heard, [c.id]);
  // to the Trash (here the freedesktop.org one, under the data home): the folder is there, with where it came from. On
  // every OS the test runs as Linux, so a Mac's or Windows's own Trash never gets the test's folders
  const prev = process.env.XDG_DATA_HOME;
  process.env.XDG_DATA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-data-'));
  const prevPath = process.env.PATH;
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
  Object.defineProperty(process, 'platform', { ...platform, value: 'linux' });
  // no gio: the Trash is written by hand, as on a Linux without GLib's tools
  process.env.PATH = '';
  try {
    const t = await run('delete_project', { id: a.id });
    assert.equal(t.trashed, true);
    assert.ok(!fs.existsSync(a.dir));
    const trash = path.join(process.env.XDG_DATA_HOME, 'Trash');
    const [name] = fs.readdirSync(path.join(trash, 'files'));
    assert.ok(fs.existsSync(path.join(trash, 'files', name!, 'moga.json')));
    assert.match(
      fs.readFileSync(path.join(trash, 'info', `${name}.trashinfo`), 'utf8'),
      new RegExp(`Path=${encodeURI(a.dir).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`),
    );
    assert.ok(!(await run('list_projects', {})).some((p: any) => p.id === a.id));
  } finally {
    Object.defineProperty(process, 'platform', platform);
    process.env.PATH = prevPath;
    if (prev === undefined) delete process.env.XDG_DATA_HOME;
    else process.env.XDG_DATA_HOME = prev;
  }
  // a project whose folder is gone already only leaves the list
  const m = await run('new_project', { name: '已经没了' });
  fs.rmSync(m.dir, { recursive: true });
  assert.equal((await run('delete_project', { id: m.id })).trashed, false);
  assert.ok(!(await run('list_projects', {})).some((p: any) => p.id === m.id));
  await assert.rejects(run('delete_project', { id: 'p0000000000' }), /no project with id/);
});

test('close: true deletes a project open elsewhere: its turn stops, its live updates end, its handler goes', async () => {
  const { startWorking, stopWorking, workingIn } = await import('../agent/working.ts');
  const { createHandler, listen, servedProjects, withProjects } = await import('../server/http.ts');
  const p = await run('new_project', { name: '开着的片子' });
  // served as `moga serve` serves every project beside its own, at /p/<id>/
  const served = servedProjects((dir) => {
    const c = { ...createContext(dir), surface: 'cli' as const };
    return { handler: createHandler(c.project, { registry, ctx: c }), ctx: c };
  });
  const srv = await listen(withProjects(createHandler(ctx.project, { registry, ctx }), served.of));
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try {
    // a window on it: its live updates watch its folder
    const events = await fetch(`${base}/p/${p.id}/api/events`);
    const reader = events.body!.getReader();
    assert.match(new TextDecoder().decode((await reader.read()).value), /retry/);
    assert.deepEqual(served.ids(), [p.id]);
    // and the AI answering in it, stopped the way the stop button stops it
    let stopped = 0;
    const turn = startWorking(p.dir, () => {
      stopped++;
      setTimeout(() => stopWorking(turn), 30);
    });
    const del = (input: object) =>
      fetch(`${base}/api/ops/delete_project`, { method: 'POST', body: JSON.stringify(input) }).then((r) => r.json() as Promise<any>);
    // without close it is refused, as before
    assert.match((await del({ id: p.id, trash: false })).error, /the AI is answering/);
    assert.equal(stopped, 0);
    const r = await del({ id: p.id, trash: false, close: true });
    assert.equal(r.ok, true, r.error);
    assert.equal(stopped, 1);
    assert.equal(workingIn(p.dir), false);
    // its handler is dropped and its live updates ended (the folder watch closed)
    assert.deepEqual(served.ids(), []);
    assert.equal((await reader.read()).done, true);
    assert.ok(!fs.existsSync(p.dir));
    assert.ok(!(await run('list_projects', {})).some((x: any) => x.id === p.id));
    // asked for again, it is not served
    assert.equal((await fetch(`${base}/p/${p.id}/api/ops/info`, { method: 'POST', body: '{}' })).status, 404);
  } finally {
    srv.close();
  }
});

test('close: true from the window on the project itself; never from an agent working in it', async () => {
  const q = await run('new_project', { name: '自己开着的片子' });
  const there = createContext(q.dir);
  // an agent's turn in it (moga mcp --by) and an outside agent's MCP server in it keep their floor
  await assert.rejects(
    registry.run('delete_project', { id: q.id, close: true }, { ...there, by: { chat: 'c1', message: 'm1' } }),
    /an agent works in this project/,
  );
  await assert.rejects(registry.run('forget_project', { id: q.id, close: true }, { ...there, surface: 'mcp' }), /an agent works in this project/);
  // without close the Studio is refused, as before
  await assert.rejects(registry.run('delete_project', { id: q.id, trash: false }, { ...there, surface: 'http' }), /this project is open/);
  // off the list from its own window, then deleted from it
  assert.deepEqual(await registry.run('forget_project', { id: q.id, close: true }, { ...there, surface: 'http' }), { id: q.id });
  await run('open_project', { dir: q.dir });
  const gone = (await registry.run('delete_project', { id: q.id, trash: false, close: true }, { ...there, surface: 'http' })) as { trashed: boolean };
  assert.equal(gone.trashed, false);
  assert.ok(!fs.existsSync(q.dir));
});

test("the Home's folders: each project says which indexed folder it is in, how many compositions it has, and moves between folders", async () => {
  const { startWorking, stopWorking } = await import('../agent/working.ts');
  const { onClosed } = await import('../ops/projects.ts');
  const clients = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-clients-'));
  const mine = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-mine-'));
  await run('index_folder', { dir: clients });
  await run('index_folder', { dir: mine });
  const a = await run('new_project', { name: '发布会', dir: path.join(clients, '发布会') });
  let e = (await run('list_projects', {})).find((p: any) => p.id === a.id);
  assert.equal(e.folder, clients);
  assert.equal(e.compositions, 1);
  assert.equal(e.cover, undefined);
  // what MOGA keeps for it by its id (its cloud project, its live-sync room) follows it
  const cloudDir = path.join(process.env.MOGA_HOME!, 'cloud');
  fs.mkdirSync(cloudDir, { recursive: true });
  fs.writeFileSync(path.join(cloudDir, `${a.id}.json`), JSON.stringify({ hub: 'h', dir: a.dir, project: 'c1', base: null, baseFiles: {}, cache: {} }));
  const syncDir = path.join(process.env.MOGA_HOME!, 'sync');
  fs.mkdirSync(syncDir, { recursive: true });
  fs.writeFileSync(path.join(syncDir, 'rooms.json'), JSON.stringify({ [a.id]: 'room-1' }));
  // moved whole into another folder; it keeps its place in the list and gets the id of its new folder
  const before = (await run('list_projects', {})).map((p: any) => p.id);
  const closed: string[] = [];
  const hear = (id: string) => void closed.push(id);
  onClosed.add(hear);
  const m = await run('move_project', { id: a.id, folder: mine });
  onClosed.delete(hear);
  assert.deepEqual(closed, [a.id]); // what served it let go before its folder moved
  assert.equal(m.was, a.id);
  assert.equal(m.dir, path.join(mine, '发布会'));
  assert.equal(m.folder, mine);
  assert.ok(!fs.existsSync(a.dir));
  assert.ok(fs.existsSync(path.join(m.dir, 'compositions', 'main.json')));
  const after = (await run('list_projects', {})).map((p: any) => p.id);
  assert.equal(after.indexOf(m.id), before.indexOf(a.id));
  assert.ok(!after.includes(a.id));
  assert.equal(JSON.parse(fs.readFileSync(path.join(cloudDir, `${m.id}.json`), 'utf8')).dir, m.dir);
  assert.ok(!fs.existsSync(path.join(cloudDir, `${a.id}.json`)));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(syncDir, 'rooms.json'), 'utf8')), { [m.id]: 'room-1' });
  // a name taken there: -2; into the folder it is in already: nothing moves
  const b = await run('new_project', { name: '发布会', dir: path.join(clients, '发布会') });
  const m2 = await run('move_project', { id: b.id, folder: mine });
  assert.equal(m2.dir, path.join(mine, '发布会-2'));
  assert.equal((await run('move_project', { id: m2.id, folder: mine })).dir, m2.dir);
  // not into itself, not to a folder that is not there, not while the AI answers in it unless closed first
  await assert.rejects(run('move_project', { id: m2.id, folder: path.join(m2.dir, 'media') }), /into its own folder/);
  await assert.rejects(run('move_project', { id: m2.id, folder: path.join(mine, 'nope') }), /no folder at/);
  const k = startWorking(m2.dir);
  await assert.rejects(run('move_project', { id: m2.id, folder: clients }), /the AI is answering/);
  stopWorking(k);
  await run('index_folder', { dir: clients, remove: true });
  await run('index_folder', { dir: mine, remove: true });
});

test('project_settings: the open project name and about, in its moga.json; info and list_projects follow', async () => {
  const own = createContext(tmpProject());
  const go = (input: Record<string, unknown>): Promise<any> => registry.run('project_settings', input, own);
  const before = await go({});
  assert.equal(before.about, '');
  assert.equal(before.dir, own.project.dir);
  const r = await go({ name: '  新片名 ', about: '给投资人看的一分钟预告' });
  assert.equal(r.name, '新片名');
  assert.equal(r.about, '给投资人看的一分钟预告');
  const cfg = JSON.parse(fs.readFileSync(path.join(own.project.dir, 'moga.json'), 'utf8'));
  assert.equal(cfg.name, '新片名');
  assert.equal(cfg.about, '给投资人看的一分钟预告');
  const i = await registry.run('info', {}, own);
  assert.equal((i as any).name, '新片名');
  assert.equal((i as any).about, '给投资人看的一分钟预告');
  // the name alone keeps the about; an empty about clears it; an empty name is refused
  assert.equal((await go({ name: '再改' })).about, '给投资人看的一分钟预告');
  assert.equal((await go({ about: '' })).about, '');
  assert.equal(JSON.parse(fs.readFileSync(path.join(own.project.dir, 'moga.json'), 'utf8')).about, undefined);
  assert.equal(((await registry.run('info', {}, own)) as any).about, undefined);
  await assert.rejects(go({ name: '   ' }), /needs a name/);
  const e = await run('open_project', { dir: own.project.dir });
  assert.equal((await run('list_projects', {})).find((p: any) => p.id === e.id).name, '再改');
});
