// memory, set_memory, orchestration, set_orchestration, analytics, set_analytics, set_feedback_text, track, activity and
// record_activity over HTTP and the Studio's Hono client, the calls Settings, the analytics question and the start
// screen's card make: each is kept in the MOGA home (a fresh one here) whichever project the URL names, answers what it
// keeps, and keeps its refusals' words. Under the test runner analytics is never available, so nothing is sent.
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { requestOperation } from '../studio/operation-client.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { EVENTS } from '../ops/analytics.ts';
import { TRACKED } from '../core/settings-rpc.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));

test('the Studio names every usage event ops/analytics.ts records, in its order', () => {
  assert.deepEqual(TRACKED, Object.keys(EVENTS));
});

test('Settings, the analytics question and the start screen read and keep the MOGA home through HTTP and Hono', async (t) => {
  const { createHandler, withProjects, listen } = await import('../server/http.ts');
  const ctx = createContext(tmpProject());
  const other = createContext(tmpProject());
  const e = (await registry.run('open_project', { dir: other.project.dir }, ctx)) as { id: string };
  const srv = await listen(
    withProjects(createHandler(ctx.project, { registry, ctx }), (id) => {
      assert.equal(id, e.id);
      return createHandler(other.project, { registry, ctx: other });
    }),
  );
  t.after(() => srv.close());
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  const scoped = `${base}/p/${e.id}`;
  const plain = (at: string, op: string, body?: object) => fetch(`${at}/api/ops/${op}`, { method: 'POST', body: JSON.stringify(body) });

  // the memory cap is the device's: set through one project, read through another
  const capped = await (await requestOperation(scoped, 'set_memory', { gib: 4 })).json();
  assert.ok(capped.ok);
  assert.equal(capped.result.cap, 4);
  assert.ok(capped.result.machine > 0 && capped.result.render_workers >= 1);
  const read = await (await requestOperation(base, 'memory', {})).json();
  assert.deepEqual(read.ok ? read.result.cap : null, 4);
  await requestOperation(base, 'set_memory', { gib: 0 });
  const huge = await (await plain(base, 'set_memory', { gib: 512 })).json();
  assert.deepEqual([huge.ok, huge.error], [false, 'invalid input for set_memory: gib must be <= 256']);

  // orchestrators turned on keep the model their assignments answer with until same: true goes back
  const on = await (
    await requestOperation(scoped, 'set_orchestration', { on: true, engine: 'api', provider: 'deepseek', model: 'deepseek-chat', thinking: 'low' })
  ).json();
  assert.deepEqual(on.ok ? on.result : null, { on: true, assignments: { engine: 'api', model: 'deepseek-chat', provider: 'deepseek', thinking: 'low' } });
  const same = await (await requestOperation(base, 'set_orchestration', { same: true })).json();
  assert.deepEqual(same.ok ? same.result : null, { on: true, assignments: { thinking: 'low' } });
  const kept = await (await requestOperation(scoped, 'orchestration', {})).json();
  assert.deepEqual(kept.ok ? kept.result : null, same.ok ? same.result : undefined);
  const engine = await (await plain(base, 'set_orchestration', { engine: 'gpt' })).json();
  assert.deepEqual([engine.ok, engine.error], [false, 'invalid input for set_orchestration: engine must be one of "deepseek", "api", "claude", "codex"']);

  // analytics: never available under the test runner; an answer is kept, and feedback sharing needs analytics on
  const status = await (await requestOperation(scoped, 'analytics', {})).json();
  assert.ok(status.ok);
  assert.deepEqual([status.result.available, status.result.events], [false, [...TRACKED]]);
  const yes = await (await requestOperation(scoped, 'set_analytics', { enabled: true })).json();
  assert.deepEqual(yes.ok ? yes.result.enabled : null, true);
  const shared = await (await requestOperation(base, 'set_feedback_text', { enabled: true, session: true })).json();
  assert.deepEqual(shared.ok ? [shared.result.feedbackText, shared.result.share] : null, [true, { session: true, screenshot: false }]);
  const no = await (await requestOperation(base, 'set_analytics', { enabled: false })).json();
  assert.deepEqual(no.ok ? [no.result.enabled, no.result.feedbackText] : null, [false, false]);
  const unanswered = await (await plain(base, 'set_analytics', {})).json();
  assert.deepEqual([unanswered.ok, unanswered.error], [false, "invalid input for set_analytics: input must have required property 'enabled'"]);
  const taken = await (await requestOperation(scoped, 'track', { event: 'settings_opened', props: { section: 'diagnostics' } })).json();
  assert.deepEqual(taken.ok ? taken.result : null, { taken: false });
  const event = await (await plain(scoped, 'track', { event: 'clicked' })).json();
  assert.match(event.error, /^invalid input for track: event must be one of "app_opened", "settings_opened", /);

  // time spent editing a project is kept, and the start screen's card counts it today
  const recorded = await (await requestOperation(scoped, 'record_activity', { seconds: 120, project: 'Sea' })).json();
  assert.deepEqual(recorded.ok ? recorded.result : null, { recorded: true });
  const card = await (await requestOperation(base, 'activity', { weeks: 1 })).json();
  assert.ok(card.ok);
  assert.equal(card.result.days.at(-1)?.edit, 120);
  assert.equal(card.result.topProject, 'Sea');
  const long = await (await plain(scoped, 'record_activity', { seconds: 20000 })).json();
  assert.deepEqual([long.ok, long.error], [false, 'invalid input for record_activity: seconds must be <= 14400']);
  const weeks = await (await plain(base, 'activity', { weeks: 60 })).json();
  assert.deepEqual([weeks.ok, weeks.error], [false, 'invalid input for activity: weeks must be <= 53']);
});
