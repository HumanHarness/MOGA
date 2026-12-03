// Reviewing a change element by element: an agent turn that touched several layers is shown unit by unit, a person
// keeps one and takes another back (alone, with what else the turn did left as it is), and a reason becomes a note.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { stageDocAt } from '../ops/review.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const ctx = createContext(tmpProject());
const agent = { ...createContext(ctx.project.dir), surface: 'mcp' as const };
const run = (name: string, input: Record<string, unknown>, c = ctx): Promise<any> => registry.run(name, input, c);
after(() => {
  ctx.renderer.close();
  agent.renderer.close();
});
const layer = (scene: string, id: string) =>
  ctx.project
    .get('compositions', 'teaser')
    .elements!.find((s) => s.id === scene)!
    .elements!.find((l) => l.id === id)!;
const doc = () => ctx.project.get('compositions', 'teaser');

test('a turn that changed two layers is two units; one is taken back alone, the other stays', async () => {
  const first = doc().elements![0]!;
  const a = first.elements![0]!.id;
  // where the turn starts
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { fontSize: 150 } });
  const from = (await run('history', { limit: 1 }))[0].id;
  // the agent's turn: two layers, two commits
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { fontSize: 260 } }, agent);
  await run('set_props', { composition: 'teaser', layer: a, props: { opacity: 0.5 } }, agent);
  const to = (await run('history', { limit: 1 }))[0].id;

  const c = await run('changes', { from, to });
  const ids = c.units.map((u: { id: string }) => u.id).sort();
  assert.deepEqual(ids, [`c:teaser/${first.id}/${a}`, 'c:teaser/endcard/logo'].sort());
  const logo = c.units.find((u: { id: string }) => u.id === 'c:teaser/endcard/logo');
  assert.equal(logo.kind, 'layer');
  assert.equal(logo.now, 'after');
  assert.deepEqual(logo.fields, [{ path: '/elements/endcard/elements/logo/props/fontSize', before: 150, after: 260 }]);
  // placed on the timeline, with a moment to look at it
  assert.ok(logo.at >= logo.start && logo.at < logo.end);

  // keep the first layer, take the logo back with a reason
  await run('review_change', { from, to, units: [`c:teaser/${first.id}/${a}`], decision: 'accept' });
  const r = await run('review_change', { from, to, units: ['c:teaser/endcard/logo'], decision: 'rollback', feedback: '太大了，压住了标语' });
  assert.equal(layer('endcard', 'logo').props?.fontSize, 150);
  assert.equal(layer(first.id, a).props?.opacity, 0.5, 'what else the turn did stays');
  const note = ((await run('list_notes', { composition: 'teaser' })) as { id: string; layer?: string; verdict?: string }[]).find(
    (n) => n.id === r.notes['c:teaser/endcard/logo'],
  );
  assert.ok(note, 'the reason is a note');
  assert.equal(note!.layer, 'logo');
  assert.equal(note!.verdict, 'bad');

  const again = await run('changes', { from, to });
  const by = (id: string) => again.units.find((u: { id: string }) => u.id === id);
  assert.equal(by('c:teaser/endcard/logo').now, 'before');
  assert.equal(by('c:teaser/endcard/logo').decision, 'rolled_back');
  assert.equal(by('c:teaser/endcard/logo').note, note!.id);
  assert.equal(by(`c:teaser/${first.id}/${a}`).decision, 'accepted');

  // the rollback is a change of its own: undo puts the agent's value back
  const h = (await run('history', { limit: 1 }))[0];
  assert.equal(h.op, 'review_change');
  assert.match(h.message, /撤回 endcard › logo：太大了/);
  await run('undo', {});
  assert.equal(layer('endcard', 'logo').props?.fontSize, 260);
});

test('a layer the agent added goes away on rollback; one it removed comes back where it was', async () => {
  const from = (await run('history', { limit: 1 }))[0].id;
  const k = doc().elements!.findIndex((s) => s.id === 'endcard');
  const scene = doc().elements![k]!;
  const order = scene.elements!.map((l) => l.id);
  const gone = order[0]!;
  await run(
    'patch_composition',
    {
      name: 'teaser',
      patch: [
        { op: 'add', path: '/elements/' + k + '/elements/-', value: { id: 'sticker', type: 'text', props: { text: '新', x: 100, y: 100 } } },
        { op: 'remove', path: '/elements/' + k + '/elements/0' },
      ],
    },
    agent,
  );
  const c = await run('changes', { from });
  const added = c.units.find((u: { id: string }) => u.id === 'c:teaser/endcard/sticker');
  const removed = c.units.find((u: { id: string }) => u.id === `c:teaser/endcard/${gone}`);
  assert.equal(added.status, 'added');
  assert.equal(removed.status, 'removed');
  assert.equal(added.change, 'added');
  assert.ok(!added.before && added.after, 'nothing before it');
  assert.equal(removed.change, 'removed');
  await run('review_change', { from, units: [added.id, removed.id], decision: 'rollback' });
  assert.deepEqual(
    doc()
      .elements!.find((s) => s.id === 'endcard')!
      .elements!.map((l) => l.id),
    order,
  );
});

test('the stage can paint a version as it was', async () => {
  const from = (await run('history', { limit: 1 }))[0].id;
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { fontSize: 300 } }, agent);
  const then = stageDocAt(ctx.project, from, { composition: 'teaser' });
  const now = stageDocAt(ctx.project, 'now', { composition: 'teaser' });
  const size = (d: typeof then) => d.elements!.find((s) => s.id === 'endcard')!.elements!.find((l) => l.id === 'logo')!.props?.fontSize;
  assert.notEqual(size(then), 300);
  assert.equal(size(now), 300);
  assert.ok(then.assets && Object.keys(then.assets).length, 'with the assets of that version');
});

test('one element before, the rest after: a change compared element by element', async () => {
  const first = doc().elements![0]!;
  const a = first.elements![0]!.id;
  const from = (await run('history', { limit: 1 }))[0].id;
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { fontSize: 210 } }, agent);
  await run('set_props', { composition: 'teaser', layer: a, props: { opacity: 0.3 } }, agent);
  const to = (await run('history', { limit: 1 }))[0].id;
  const was = stageDocAt(ctx.project, from, { composition: 'teaser' });
  const only = stageDocAt(ctx.project, from, { composition: 'teaser', only: { unit: 'c:teaser/endcard/logo', on: to } });
  const get = (d: typeof only, scene: string, id: string) => d.elements!.find((s) => s.id === scene)!.elements!.find((l) => l.id === id)!.props;
  assert.equal(get(only, 'endcard', 'logo')?.fontSize, get(was, 'endcard', 'logo')?.fontSize, 'the element looked at as it was');
  assert.equal(get(only, first.id, a)?.opacity, 0.3, 'everything else as it is after');
});

test('each change says what kind it is: restyled, or retimed with where it comes in before and after', async () => {
  const from = (await run('history', { limit: 1 }))[0].id;
  const scenes = doc().elements!;
  const k = scenes.findIndex((s) => s.elements?.some((l) => l.motion?.length));
  const j = scenes[k]!.elements!.findIndex((l) => l.motion?.length);
  const l = scenes[k]!.elements![j]!;
  const at = (l.motion![0] as { at?: number }).at ?? 0;
  await run('patch_composition', { name: 'teaser', patch: [{ op: 'add', path: `/elements/${k}/elements/${j}/motion/0/at`, value: at + 0.5 }] }, agent);
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { fontSize: 222 } }, agent);
  const c = await run('changes', { from });
  const moved = c.units.find((u: { id: string }) => u.id === `c:teaser/${scenes[k]!.id}/${l.id}`);
  assert.equal(moved.change, 'retimed');
  assert.ok(moved.before && moved.after, 'placed in both versions');
  const logo = c.units.find((u: { id: string }) => u.id === 'c:teaser/endcard/logo');
  assert.equal(logo.change, 'restyled');
});

test('an element taken from one nested composition to another is one move, compared across them and put back whole', async () => {
  const from = (await run('history', { limit: 1 }))[0].id;
  const scenes = doc().elements!;
  const k = scenes.findIndex((s) => s.id === 'endcard');
  const j = k > 0 ? k - 1 : k + 1;
  const there = scenes[j]!.id;
  const order = scenes[k]!.elements!.map((l) => l.id);
  const moving = scenes[k]!.elements!.find((l) => l.id === 'logo')!;
  const at = order.indexOf('logo');
  await run(
    'patch_composition',
    {
      name: 'teaser',
      patch: [
        { op: 'remove', path: `/elements/${k}/elements/${at}` },
        { op: 'add', path: `/elements/${j}/elements/-`, value: moving },
      ],
    },
    agent,
  );
  const c = await run('changes', { from });
  const logo = c.units.filter((u: { layer?: string }) => u.layer === 'logo');
  assert.equal(logo.length, 1, 'one move, not a removal and an addition');
  assert.equal(logo[0].id, `c:teaser/${there}/logo`);
  assert.deepEqual(logo[0].was, { scene: 'endcard' });
  assert.equal(logo[0].status, 'changed');
  assert.equal(logo[0].change, 'retimed', 'the same layer at another time');
  assert.ok(logo[0].before && logo[0].after && logo[0].before.start !== logo[0].after.start);
  await run('review_change', { from, units: [logo[0].id], decision: 'rollback' });
  assert.deepEqual(
    doc()
      .elements!.find((s) => s.id === 'endcard')!
      .elements!.map((l) => l.id),
    order,
  );
  assert.ok(!doc().elements![j]!.elements!.some((l) => l.id === 'logo'));
});

test("an agent outside MOGA's conversations: its run of commits is one batch to review, until anyone else changes something", async () => {
  const outside = { ...createContext(ctx.project.dir), surface: 'mcp' as const, client: 'claude-code', session: 'sA' };
  const other = { ...createContext(ctx.project.dir), surface: 'mcp' as const, client: 'cursor', session: 'sB' };
  // everything before is decided, so only what follows waits
  for (const b of await run('pending_changes', {})) await run('review_change', { from: b.from, to: b.to, decision: 'accept' });
  assert.deepEqual(await run('pending_changes', {}), []);
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { fontSize: 190 } }, outside);
  await run('set_props', { composition: 'teaser', layer: 'url', props: { fontSize: 28 } }, outside);
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { y: 470 } }); // the person
  await run('set_props', { composition: 'teaser', layer: 'url', props: { fontSize: 32 } }, other);
  const b = await run('pending_changes', {});
  assert.equal(b.length, 2);
  assert.equal(b[0].client, 'cursor', 'newest first');
  // two layers; url was changed again since by the other agent, so only the logo still waits on this batch
  assert.equal(b[1].units, 2);
  assert.deepEqual(
    b[1].pending.map((u: { id: string }) => u.id),
    ['c:teaser/endcard/logo'],
  );
  assert.equal(b[1].client, 'claude-code');
  assert.equal(b[1].surface, 'mcp');
  const later = await run('changes', { from: b[1].from, to: b[1].to });
  assert.equal(later.units.find((u: { id: string }) => u.id === 'c:teaser/endcard/url').now, 'moved');
  await run('review_change', { from: b[0].from, to: b[0].to, decision: 'accept' });
  assert.deepEqual(
    (await run('pending_changes', {})).map((x: { client?: string }) => x.client),
    ['claude-code'],
  );
  // kept from the history, one step at a time: it counts in the batch too
  const [left] = await run('pending_changes', {});
  await run('review_change', { commit: left.commits[0], decision: 'accept' });
  assert.deepEqual(await run('pending_changes', {}), []);
  outside.renderer.close();
  other.renderer.close();
});

test('a change names the feedback it answers; keeping it records the change, and the person marking it resolved makes that the fix', async () => {
  const first = doc().elements![0]!;
  const a = first.elements![0]!.id;
  const note = await run('add_note', { composition: 'teaser', t: 0.5, layer: 'logo', text: '标志太小了' });
  const was = layer('endcard', 'logo').props?.fontSize;
  const from = (await run('history', { limit: 1 }))[0].id;
  // the agent fixes the note, and changes something else that answers nothing
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { fontSize: 220 }, feedback: [note.id], message: '标志放大到 220' }, agent);
  await run('set_props', { composition: 'teaser', layer: a, props: { opacity: 0.8 } }, agent);
  const to = (await run('history', { limit: 1 }))[0].id;

  const c = await run('changes', { from, to });
  const logo = c.units.find((u: { id: string }) => u.id === 'c:teaser/endcard/logo');
  assert.deepEqual(
    logo.feedback.map((f: { id: string; text: string; status: string }) => [f.id, f.text, f.status]),
    [[note.id, '标志太小了', 'open']],
  );
  assert.equal(c.units.find((u: { id: string }) => u.id !== 'c:teaser/endcard/logo').feedback, undefined, 'the other element answers nothing');
  // the pending batch carries the link too, for the review panel
  const batch = (await run('pending_changes', {}))[0];
  assert.equal(batch.pending.find((u: { id: string }) => u.id === 'c:teaser/endcard/logo').feedback[0].id, note.id);

  const r = await run('review_change', { from, to, units: ['c:teaser/endcard/logo'], decision: 'accept', clip: false });
  assert.deepEqual(r.answered, [note.id]);
  // keeping a change is not saying the feedback is done: it stays open, waiting for the person
  const kept = (await run('list_notes', { composition: 'teaser' })).find((x: { id: string }) => x.id === note.id);
  assert.equal(kept.status, 'open');
  assert.equal(kept.review, 'waiting');
  assert.equal(kept.attempts[0].fixed, undefined);
  await run('review_note', { composition: 'teaser', id: note.id, verdict: 'accepted' });
  const n = (await run('list_notes', { composition: 'teaser' })).find((x: { id: string }) => x.id === note.id);
  assert.equal(n.status, 'resolved');
  assert.equal(n.review, 'accepted');
  assert.equal(n.resolution, '标志放大到 220');
  assert.equal(n.attempts[0].fixed, true, 'the kept change is archived as the fix');
  assert.equal(n.thread.at(-1).commit, n.attempts[0].commits.at(-1), 'the thread points at the change that fixed it');
  // the record: which change fixed it, the element before and after
  assert.equal(n.attempts.length, 1);
  assert.equal(n.attempts[0].outcome, 'accepted');
  assert.deepEqual(n.attempts[0].units, [
    { id: 'c:teaser/endcard/logo', fields: [{ path: '/elements/endcard/elements/logo/props/fontSize', before: was, after: 220 }] },
  ]);
  // what the fix set is kept: an agent setting it back is reminded
  assert.deepEqual(n.keep, [{ path: '/elements/endcard/elements/logo/props/fontSize', rejected: was, accepted: 220 }]);
});

test('taking back a change made for feedback opens that feedback again with the reason, and no second note', async () => {
  const note = await run('add_note', { composition: 'teaser', t: 0.5, layer: 'logo', text: '标志颜色太淡' });
  const from = (await run('history', { limit: 1 }))[0].id;
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { opacity: 1 }, feedback: [note.id] }, agent);
  const to = (await run('history', { limit: 1 }))[0].id;
  const before = (await run('list_notes', { composition: 'teaser' })).length;
  const r = await run('review_change', { from, to, units: ['c:teaser/endcard/logo'], decision: 'rollback', feedback: '不是透明度的问题，是颜色' });
  assert.deepEqual(r.reopened, [note.id]);
  assert.equal(r.notes['c:teaser/endcard/logo'], note.id, 'the reason went to the feedback the change was for');
  const notes = await run('list_notes', { composition: 'teaser' });
  assert.equal(notes.length, before, 'no new note');
  const n = notes.find((x: { id: string }) => x.id === note.id);
  assert.equal(n.status, 'open');
  assert.equal(n.review, 'rejected');
  assert.equal(n.thread.at(-1).text, '不是透明度的问题，是颜色');
  assert.equal(n.attempts[0].outcome, 'rolled_back');
  assert.equal(n.attempts[0].why, '不是透明度的问题，是颜色');
});

test('feedback answered by two elements hears of the change when both are kept', async () => {
  const first = doc().elements![0]!;
  const a = first.elements![0]!.id;
  const note = await run('add_note', { composition: 'teaser', t: 0.2, text: '整体节奏太慢' });
  const from = (await run('history', { limit: 1 }))[0].id;
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { fontSize: 230 }, feedback: [note.id] }, agent);
  await run('set_props', { composition: 'teaser', layer: a, props: { opacity: 0.7 }, feedback: [note.id] }, agent);
  const to = (await run('history', { limit: 1 }))[0].id;
  const one = await run('review_change', { from, to, units: ['c:teaser/endcard/logo'], decision: 'accept', clip: false });
  assert.deepEqual(one.waiting, [note.id]);
  assert.equal((await run('list_notes', { composition: 'teaser' })).find((x: { id: string }) => x.id === note.id).status, 'open');
  const two = await run('review_change', { from, to, units: [`c:teaser/${first.id}/${a}`], decision: 'accept', clip: false });
  assert.deepEqual(two.answered, [note.id]);
  const n = (await run('list_notes', { composition: 'teaser' })).find((x: { id: string }) => x.id === note.id);
  assert.equal(n.attempts[0].units.length, 2);
  assert.equal(n.attempts[0].commits.length, 2);
});

test('a change cannot name feedback that is not there; clips are kept at 720p unless set lower', async () => {
  await assert.rejects(run('set_props', { composition: 'teaser', layer: 'logo', props: { fontSize: 240 }, feedback: ['nope'] }, agent), /no feedback "nope"/);
  assert.equal((await run('clip_height', {})).height, 720);
  assert.equal((await run('clip_height', { height: 480 })).height, 480);
  assert.equal(JSON.parse(fs.readFileSync(path.join(ctx.project.dir, 'moga.json'), 'utf8')).clipHeight, 480);
  await run('clip_height', { height: 720 });
  assert.equal(JSON.parse(fs.readFileSync(path.join(ctx.project.dir, 'moga.json'), 'utf8')).clipHeight, undefined);
});

test('a transition taken out is placed on the cut it changed, not on the whole nested composition', async () => {
  const groups = doc().elements ?? [];
  const i = groups.findIndex((s, k) => k > 0 && s.type === 'composition' && s.transition && s.transition.type !== 'cut');
  assert.ok(i > 0, 'the example has a nested composition that comes in with a transition');
  const s = groups[i]!;
  const from = (await run('history', { limit: 1 }))[0].id;
  await run('patch_composition', { name: 'teaser', patch: [{ op: 'remove', path: `/elements/${i}/transition` }] }, agent);
  const to = (await run('history', { limit: 1 }))[0].id;
  const c = await run('changes', { from, to });
  const u = c.units.find((x: { id: string }) => x.id === `c:teaser/${s.id}`);
  assert.equal(u.kind, 'layer');
  const sceneLength = Number(s.end) - Number(s.start);
  for (const side of [u.before, u.after]) {
    // both sides on the same short stretch around the cut, stopping inside the transition the before side had
    assert.deepEqual(side, u.before);
    assert.ok(side.start < Number(s.start) && side.end > Number(s.start));
    assert.ok(side.end - side.start < sceneLength, 'not the whole nested composition');
    assert.ok(side.at > Number(s.start) && side.at < Number(s.start) + Number(s.transition!.dur ?? 0) + 0.001);
  }
});

test('every change asks agents for its confidence, and one without it still goes through', async () => {
  const set = registry.describe().find((o) => o.name === 'set_props')!;
  assert.ok(set.input.required?.includes('confidence'));
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { opacity: 0.9 } }, agent);
  assert.equal((await run('history', { limit: 1 }))[0].confidence, undefined);
});

test('each element carries how sure the agent was: the least sure of the commits that changed it', async () => {
  const first = doc().elements![0]!;
  const a = first.elements![0]!.id;
  const from = (await run('history', { limit: 1 }))[0].id;
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { fontSize: 210 }, confidence: 'high' }, agent);
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { opacity: 0.8 }, confidence: 'low' }, agent);
  await run('set_props', { composition: 'teaser', layer: a, props: { opacity: 0.4 } }, agent);
  const to = (await run('history', { limit: 1 }))[0].id;
  const units = (await run('changes', { from, to })).units as { id: string; confidence?: string }[];
  assert.equal(units.find((u) => u.id === 'c:teaser/endcard/logo')!.confidence, 'low');
  assert.equal(units.find((u) => u.id === `c:teaser/${first.id}/${a}`)!.confidence, undefined, 'a change that said nothing has none');
  const [last] = await run('history', { limit: 3 });
  assert.equal(last.confidence, undefined);
  assert.ok((await run('history', { limit: 3 })).some((c: { confidence?: string }) => c.confidence === 'high'));
});

test('feedback written on a step of the history names that step', async () => {
  const step = (await run('history', { limit: 1 }))[0].id;
  const n = await run('add_note', { composition: 'teaser', t: 1, text: '这一步改太多了', about: step });
  assert.equal(n.about, step);
  const listed = ((await run('list_notes', { composition: 'teaser' })) as { id: string; about?: string }[]).find((x) => x.id === n.id);
  assert.equal(listed!.about, step);
  await assert.rejects(run('add_note', { composition: 'teaser', t: 1, text: 'x', about: 'nope' }));
});

test('a person tunes a value of the change before keeping it; the agent hears what it set and what the person set', async () => {
  const first = doc().elements![0]!;
  const a = first.elements![0]!.id;
  const note = await run('add_note', { composition: 'teaser', t: 0.5, layer: 'logo', text: 'logo 再大一点' });
  const from = (await run('history', { limit: 1 }))[0].id;
  await run('set_props', { composition: 'teaser', layer: 'logo', props: { fontSize: 260 }, feedback: [note.id], message: 'logo 放大到 260' }, agent);
  await run('set_props', { composition: 'teaser', layer: a, props: { opacity: 0.35 } }, agent);
  const to = (await run('history', { limit: 1 }))[0].id;
  const fontSize = '/elements/endcard/elements/logo/props/fontSize';
  const opacity = `/elements/${first.id}/elements/${a}/props/opacity`;

  // only a field the change touched can be tuned
  await assert.rejects(
    run('review_change', {
      from,
      to,
      units: ['c:teaser/endcard/logo'],
      decision: 'accept',
      tune: [{ unit: 'c:teaser/endcard/logo', path: '/elements/endcard/elements/logo/props/y', value: 1 }],
    }),
    /not a field the change/,
  );
  const r = await run('review_change', {
    from,
    to,
    decision: 'accept',
    clip: false,
    tune: [
      { unit: 'c:teaser/endcard/logo', path: fontSize, value: 240 },
      { unit: `c:teaser/${first.id}/${a}`, path: opacity, value: 0.6 },
    ],
  });
  assert.deepEqual(
    r.tuned.map((t: any) => [t.path, t.agent, t.person]),
    [
      [fontSize, 260, 240],
      [opacity, 0.35, 0.6],
    ],
  );
  // the file has the person's values, as a commit of the person's own; nothing waits any more
  assert.equal(layer('endcard', 'logo').props?.fontSize, 240);
  assert.equal(layer(first.id, a).props?.opacity, 0.6);
  const [h] = await run('history', { limit: 1 });
  assert.match(h.message, /^微调 /);
  const waiting = (await run('pending_changes', {})).flatMap((b: { pending: { id: string }[] }) => b.pending.map((u) => u.id));
  assert.ok(!waiting.includes('c:teaser/endcard/logo') && !waiting.includes(`c:teaser/${first.id}/${a}`), 'nothing of the change waits');
  // the feedback the logo answered: the agent's step, then what the person tuned and to what
  const notes = await run('list_notes', { composition: 'teaser' });
  const n = notes.find((x: { id: string }) => x.id === note.id);
  assert.match(n.thread.at(-1).text, /fontSize：agent 给 260，我调到 240/);
  assert.deepEqual(n.attempts.at(-1).tuned, [{ unit: 'c:teaser/endcard/logo', path: fontSize, agent: 260, person: 240 }]);
  // the other element answered nothing: a resolved note on it says the same
  const told = notes.find((x: any) => x.tags?.includes('tuned'));
  assert.match(told.text, /opacity：agent 给 0.35，我调到 0.6/);
  assert.equal(told.status, 'resolved');
});
