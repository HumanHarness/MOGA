// History's own files are read without the lock (a diff, read_assignment), so another process must never be seen half
// way through writing them: an object (a file's body under its hash) is written beside its place and renamed in, and
// the commit log's last line counts only once its newline is there. Both were seen failing as "Unexpected end of JSON
// input" (orchestrate.test.ts in CI, history.diff on an object being written).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { createContext } from '../ops/context.ts';
import * as history from '../ops/history.ts';

test('a commit log line another process is still appending is not read, and nothing fails on it', () => {
  const dir = tmpProject();
  const p = createContext(dir).project;
  history.checkpoint(p);
  const log = path.join(dir, 'history', 'commits.jsonl');
  const whole = fs.readFileSync(log, 'utf8');
  const one = JSON.parse(whole.trim().split('\n').at(-1)!);
  // the next commit's line, half appended
  fs.appendFileSync(log, JSON.stringify({ ...one, id: 'zz-half', message: 'half' }).slice(0, 40));
  assert.deepEqual(
    history.commits(p).map((c) => c.id),
    whole
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l).id),
  );
});

test('an object is written beside its place and renamed in, so a reader never opens one half written', () => {
  const dir = tmpProject();
  const p = createContext(dir).project;
  history.checkpoint(p);
  const objects = path.join(dir, 'history', 'objects');
  const file = path.join(dir, 'compositions', 'teaser.json');
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  doc.meta.label = 'a new body to store';
  fs.writeFileSync(file, JSON.stringify(doc, null, 2) + '\n');
  const direct: string[] = [];
  const write = fs.writeFileSync;
  fs.writeFileSync = ((f: fs.PathOrFileDescriptor, ...rest: unknown[]) => {
    if (typeof f === 'string' && path.dirname(f) === objects) direct.push(path.basename(f));
    return (write as (...a: unknown[]) => void)(f, ...rest);
  }) as typeof fs.writeFileSync;
  let c: history.Commit | null;
  try {
    c = history.record(p, { author: { kind: 'person' }, op: 'test', message: 'store a body' });
  } finally {
    fs.writeFileSync = write;
  }
  assert.ok(c);
  assert.deepEqual(
    direct.filter((n) => !n.endsWith('.tmp')),
    [],
    'no object is written in place',
  );
  const h = c.tree['compositions/teaser.json']!;
  assert.equal(JSON.parse(fs.readFileSync(path.join(objects, h), 'utf8')).meta.label, 'a new body to store');
  assert.deepEqual(
    fs.readdirSync(objects).filter((n) => n.endsWith('.tmp')),
    [],
    'nothing is left beside them',
  );
});
