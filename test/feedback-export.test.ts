// A beta tester's feedback export (export_feedback): one zip with the project, each composition's feedback as a
// trail, the conversations' model calls and the log, and a manifest whose feedback ids match usage analytics.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { recordUsage } from '../ops/usage.ts';
import { jsonProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const ctx = createContext(jsonProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const read = (files: Record<string, Uint8Array>, f: string) => JSON.parse(new TextDecoder().decode(files[f]));

test('the export holds the project, the feedback as trails, the model calls and the log', async () => {
  const bad = await run('add_note', { composition: 'teaser', t: 1, text: '标题进场太快了', verdict: 'bad' });
  const note = await run('add_note', { composition: 'teaser', t: 2, to: 3, text: 'keep this rhythm' });
  recordUsage({
    provider: 'opencode-go',
    model: 'deepseek-v4.1-flash',
    input: 10,
    output: 5,
    cacheRead: 0,
    cacheWrite: 0,
    engine: 'api',
    purpose: 'chat',
    billing: 'subscription',
    project: ctx.project.name,
  });
  recordUsage({
    provider: 'anthropic',
    model: 'claude-x',
    input: 1,
    output: 1,
    cacheRead: 0,
    cacheWrite: 0,
    engine: 'claude-code',
    purpose: 'chat',
    billing: 'key',
    project: 'someone-else',
  });

  const r = await run('export_feedback', {
    version: '9.9.9',
    entries: [{ t: new Date().toISOString(), lvl: 'info', ev: 'studio.op.look', src: 'studio' }],
    inline: true,
  });
  assert.ok(fs.existsSync(r.path) && r.bytes > 0 && r.url.startsWith('/files/feedback/'));
  assert.equal(r.feedback, 2);
  const files = unzipSync(fs.readFileSync(r.path));
  assert.deepEqual(Object.keys(unzipSync(Buffer.from(r.content, 'base64'))).sort(), Object.keys(files).sort());

  const m = read(files, 'manifest.json');
  assert.equal(m.kind, 'moga-feedback');
  assert.equal(m.version, '9.9.9');
  assert.deepEqual(m.feedback, { total: 2, good: 0, bad: 1, none: 1, framed: 0 });
  assert.deepEqual(m.feedbackIds.sort(), [bad.id, note.id].sort());
  // only this project's conversations
  assert.deepEqual(m.models, ['api opencode-go/deepseek-v4.1-flash']);
  assert.equal(read(files, 'usage.json').length, 1);

  const trail = JSON.stringify(read(files, 'feedback/teaser.json'));
  assert.ok(trail.includes('标题进场太快了') && trail.includes('keep this rhythm'));
  assert.ok(read(files, 'log.json').entries.some((e: { ev: string }) => e.ev === 'studio.op.look'));
  assert.ok(files['README.md']);

  // the project opens again from it, its feedback with it
  const project = unzipSync(files['project.moga']!);
  assert.ok(project['moga.json'] && project['compositions/teaser.json']);
  assert.ok(Object.keys(project).some((f) => f.startsWith('library/') && f.includes(bad.id)));
});
