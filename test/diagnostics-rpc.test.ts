// logs, export_logs, export_feedback and doctor over HTTP and the Studio's Hono client, the calls Settings › Diagnostics
// makes: an error's reference finds its steps, the log and the feedback are packed from the project of the request URL
// with the app's own entries, and an input the schema does not take is refused with its words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { requestOperation } from '../studio/operation-client.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

test('Settings › Diagnostics reads and packs the log, packs feedback and checks the computer through HTTP and Hono', async () => {
  const { createHandler, withProjects, listen } = await import('../server/http.ts');
  const ctx = createContext(tmpProject());
  // the second project is named apart, so the feedback file says which project packed it
  const dir = tmpProject();
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ ...meta, name: 'Elsewhere' }));
  const other = createContext(dir);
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
  const to = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-diagnostics-rpc-'));
  try {
    // a failed call leaves an error with its reference; logs finds it by that reference, through each client
    const failed = await (await plain(base, 'read_item', { kind: 'component', name: 'nope-tag' })).json();
    assert.match(failed.ref, /^E-[0-9A-F]{4}$/);
    const found = await (await requestOperation(base, 'logs', { ref: failed.ref, level: 'error', hours: 1 })).json();
    assert.ok(found.ok);
    assert.ok(found.result.total >= 1);
    assert.ok(found.result.entries.some((x) => x.ref === failed.ref && x.lvl === 'error' && x.msg === 'unknown component "nope-tag"'));
    const again = await (await plain(scoped, 'logs', { ref: failed.ref.toLowerCase(), level: 'error', hours: 1 })).json();
    assert.equal(again.ok, true);
    assert.ok(again.result.entries.some((x: { ref?: string }) => x.ref === failed.ref));
    const bad = await (await plain(base, 'logs', { ref: 'E-ZZZZ' })).json();
    assert.deepEqual([bad.ok, bad.error], [false, 'invalid input for logs: ref must match pattern "^[Ee]-[0-9A-Fa-f]{4}$"']);

    // the log is packed with the app's own entries, its contents inline for a download
    const studio = { t: new Date().toISOString(), lvl: 'error', ev: 'studio.boom', src: 'studio', ref: 'E-ABCD', msg: 'boom' };
    const packed = await (await requestOperation(scoped, 'export_logs', { to, inline: true, entries: [studio], version: '9.9.9' })).json();
    assert.ok(packed.ok);
    assert.equal(path.dirname(packed.result.path), to);
    assert.equal(packed.result.url, undefined);
    assert.equal(packed.result.content, fs.readFileSync(packed.result.path, 'utf8'));
    const bundle = JSON.parse(packed.result.content!);
    assert.equal(bundle.moga, '9.9.9');
    assert.ok(bundle.entries.some((x: { ref?: string }) => x.ref === 'E-ABCD'));
    assert.ok(packed.result.counts.fromApp >= 1 && packed.result.counts.errors >= 1);
    const level = await (await plain(base, 'export_logs', { level: 'loud' })).json();
    assert.deepEqual([level.ok, level.error], [false, 'invalid input for export_logs: level must be one of "debug", "info", "warn", "error"']);

    // feedback is packed from the project the URL names: its default destination is served under /files/
    const fed = await (await requestOperation(scoped, 'export_feedback', { inline: true })).json();
    assert.ok(fed.ok);
    assert.match(path.basename(fed.result.path), /^moga-feedback-Elsewhere-.*\.zip$/);
    assert.equal(fed.result.url, `/files/feedback/${path.basename(fed.result.path)}`);
    assert.deepEqual([fed.result.bytes, fed.result.feedback], [fs.statSync(fed.result.path).size, 0]);
    assert.equal(Buffer.from(fed.result.content!, 'base64').length, fed.result.bytes);
    const mine = await (await plain(base, 'export_feedback', { to })).json();
    assert.match(path.basename(mine.result.path), /^moga-feedback-Tobs-/);
    const hours = await (await requestOperation(base, 'export_feedback', { hours: 0 })).json();
    assert.deepEqual(hours.ok ? null : hours.error, 'invalid input for export_feedback: hours must be >= 1');

    // doctor lists each need with a summary; fix must be a boolean
    const doctor = await (await requestOperation(base, 'doctor', {})).json();
    assert.ok(doctor.ok);
    assert.deepEqual(
      doctor.result.checks.map((c) => c.id),
      ['node', 'chromium', 'engine', 'ffmpeg'],
    );
    assert.equal(
      doctor.result.ok,
      doctor.result.checks.every((c) => c.ok),
    );
    assert.equal(typeof doctor.result.summary, 'string');
    const fix = await (await plain(base, 'doctor', { fix: 'yes' })).json();
    assert.deepEqual([fix.ok, fix.error], [false, 'invalid input for doctor: fix must be boolean (fix came as the text "yes": send a boolean)']);
  } finally {
    srv.close();
    fs.rmSync(to, { recursive: true, force: true });
    await Promise.all([ctx.renderer.close(), other.renderer.close()]);
  }
});
