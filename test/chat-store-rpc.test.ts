// lint, list_agent_models, list_engines, list_skills, list_chats, get_chat, new_chat, rename_chat, delete_chat and
// stop_chat over HTTP and the Studio's Hono client, the calls the Studio's chat panel and preview header make: each
// reads or changes the conversations of the project the request URL names, answers what it holds, and keeps its
// refusals' words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requestOperation } from '../studio/operation-client.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { editFilm } from './film.ts';
import { filmProject } from './helpers.ts';

test('the chat panel starts, lists, opens, renames, stops and deletes conversations through HTTP and Hono', async () => {
  const { createHandler, withProjects, listen } = await import('../server/http.ts');
  const ctx = createContext(filmProject());
  const other = createContext(filmProject());
  const e = (await registry.run('open_project', { dir: other.project.dir }, ctx)) as { id: string };
  const srv = await listen(
    withProjects(createHandler(ctx.project, { registry, ctx }), (id) => {
      assert.equal(id, e.id);
      return createHandler(other.project, { registry, ctx: other });
    }),
  );
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  const scoped = `${base}/p/${e.id}`;
  const plain = (at: string, op: string, body?: object) => fetch(`${at}/api/ops/${op}`, { method: 'POST', body: JSON.stringify(body) });
  try {
    // a conversation starts in the project the URL names, about its composition, and only that project lists it
    const made = await (await requestOperation(scoped, 'new_chat', { engine: 'deepseek', composition: 'teaser' })).json();
    assert.ok(made.ok);
    assert.deepEqual([made.result.engine, made.result.composition, made.result.messages], ['deepseek', 'teaser', []]);
    const id = made.result.id;
    const there = await (await requestOperation(scoped, 'list_chats', {})).json();
    assert.ok(there.ok);
    assert.deepEqual(
      there.result.map((c) => [c.id, c.status, c.count]),
      [[id, 'empty', 0]],
    );
    const here = await (await requestOperation(base, 'list_chats', {})).json();
    assert.deepEqual(here.ok ? here.result : null, []);
    const orchestrator = await (await requestOperation(scoped, 'new_chat', { engine: 'claude', mode: 'orchestrate' })).json();
    assert.deepEqual(orchestrator.ok ? null : orchestrator.error, 'an orchestrator plans with DeepSeek or a model service: engine deepseek or api');
    const engine = await (await plain(scoped, 'new_chat', { engine: 'gpt' })).json();
    assert.deepEqual([engine.ok, engine.error], [false, 'invalid input for new_chat: engine must be one of "api", "claude", "codex", "deepseek"']);

    // it opens, takes a new title and stops there; another project has no such conversation
    const opened = await (await requestOperation(scoped, 'get_chat', { id })).json();
    assert.deepEqual(opened.ok ? [opened.result.id, opened.result.title] : null, [id, made.result.title]);
    const missing = await (await requestOperation(base, 'get_chat', { id })).json();
    assert.deepEqual(missing.ok ? null : missing.error, `chat ${id} not found`);
    const renamed = await (await requestOperation(scoped, 'rename_chat', { id, title: 'Intro pass' })).json();
    assert.deepEqual(renamed.ok ? [renamed.result.id, renamed.result.title] : null, [id, 'Intro pass']);
    assert.equal(other.chats.get(id).title, 'Intro pass');
    const untitled = await (await plain(scoped, 'rename_chat', { id, title: '' })).json();
    assert.deepEqual([untitled.ok, untitled.error], [false, 'invalid input for rename_chat: title must NOT have fewer than 1 characters']);
    const stopped = await (await requestOperation(scoped, 'stop_chat', { id })).json();
    assert.deepEqual(stopped.ok ? stopped.result : null, { stopped: false });
    const noId = await (await plain(scoped, 'stop_chat', {})).json();
    assert.deepEqual([noId.ok, noId.error], [false, "invalid input for stop_chat: input must have required property 'id'"]);

    // deleting it takes it from the list
    const removed = await (await requestOperation(scoped, 'delete_chat', { id })).json();
    assert.deepEqual(removed.ok ? removed.result : null, { removed: id });
    const after = await (await requestOperation(scoped, 'list_chats', {})).json();
    assert.deepEqual(after.ok ? after.result : null, []);

    // what a conversation can answer with: the engines, the skills a message names, and a service's models
    const engines = await (await requestOperation(scoped, 'list_engines', {})).json();
    assert.ok(engines.ok);
    assert.deepEqual(engines.result.map((x) => x.id).sort(), ['api', 'claude', 'codex', 'deepseek']);
    const skills = await (await requestOperation(scoped, 'list_skills', {})).json();
    assert.ok(skills.ok && skills.result.length > 0);
    assert.ok(skills.result.every((s) => typeof s.name === 'string' && !('body' in s)));
    const models = await (await requestOperation(scoped, 'list_agent_models', { engine: 'api', q: 'nothing-like-this' })).json();
    // a service with a key here lists itself, and none of its models match the words
    assert.ok(models.ok);
    assert.ok(models.result.groups.every((g) => g.engine === 'api' && g.models.length === 0));
    const badEngine = await (await plain(scoped, 'list_agent_models', { engine: 'deepseek' })).json();
    assert.deepEqual([badEngine.ok, badEngine.error], [false, 'invalid input for list_agent_models: engine must be one of "api", "claude", "codex"']);

    // lint reads the composition of the project the URL names, and names the element each issue is on
    editFilm(other.project.dir, (s) => s.replace('  </Composition>', '    <Text id="extra" size={32} text="Extra" />\n  </Composition>'));
    const checked = await (await requestOperation(scoped, 'lint', { composition: 'teaser', render: false })).json();
    assert.ok(checked.ok);
    const extra = checked.result.issues.filter((x) => x.element === 'extra');
    assert.deepEqual(
      extra.map((x) => [x.rule, x.severity, 'layer' in x, typeof x.fix]),
      [['token/raw-size', 'review', false, 'string']],
    );
    const clean = await (await requestOperation(base, 'lint', { composition: 'teaser', render: false })).json();
    assert.deepEqual(clean.ok ? clean.result.issues.filter((x) => x.element === 'extra') : null, []);
    const nothing = await (await requestOperation(scoped, 'lint', { composition: 'nope', render: false })).json();
    assert.deepEqual(nothing.ok ? null : nothing.error, 'composition "nope" not found. The compositions: teaser');
    const render = await (await plain(scoped, 'lint', { composition: 'teaser', render: 'no' })).json();
    assert.deepEqual([render.ok, render.error], [false, 'invalid input for lint: render must be boolean (render came as the text "no": send a boolean)']);
  } finally {
    srv.close();
  }
});
