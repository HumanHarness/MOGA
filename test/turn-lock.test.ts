// A conversation turn records the project's history under the same lock a change takes. A turn starts with a
// checkpoint and ends with one; both record whatever changed since the last commit as made outside MOGA, and a write
// the agent's own tools made is put to the turn's name. Run unlocked beside an assignment's MCP server, which had written its change but not yet its commit,
// they took that change as made outside MOGA or as the turn's own, and the change's own commit found nothing left to
// record: the assignment showed no changes (orchestrate.test.ts, read_assignment, now and then). Here the other process
// is played by the lock directory held by hand, with its file written and its commit to come, so nothing is timing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { jsonProject } from './helpers.ts';
import { createContext } from '../ops/context.ts';
import * as history from '../ops/history.ts';
import { nameChanges } from '../ops/history-names.ts';

const agent = (chat: string) => ({ kind: 'agent' as const, surface: 'mcp' as const, by: { chat, message: `m-${chat}` } });

/** A project with history started, and the other process half way through a change: lock held, file written, no commit. */
function halfWay() {
  const dir = jsonProject();
  const p = createContext(dir).project;
  history.checkpoint(p);
  fs.mkdirSync(path.join(dir, 'history', 'lock'));
  const file = path.join(dir, 'compositions', 'teaser.json');
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  doc.meta.label = 'moved by the url assignment';
  fs.writeFileSync(file, JSON.stringify(doc, null, 2) + '\n');
  /** The other process finishes: records its change under its author and lets go of the lock. */
  const finish = () => {
    const c = history.record(p, { author: agent('url'), op: 'edit_elements', message: 'url down' });
    fs.rmSync(path.join(dir, 'history', 'lock'), { recursive: true, force: true });
    return c;
  };
  return { p, finish };
}

test("a turn that names a file while another process is half way through a change leaves that change to it, and records none of it as this turn's", async () => {
  const { p, finish } = halfWay();
  const naming = nameChanges(p, agent('cta'), ['compositions/teaser.json']);
  const theirs = finish();
  const mine = await naming;
  assert.ok(theirs, "the other process's change is recorded under its own author");
  assert.equal(theirs.author.by?.chat, 'url');
  assert.deepEqual([mine.commits, mine.refused.length], [[], 1], 'the turn that names it is told it is another’s');
  assert.equal(history.commits(p).filter((c) => c.author.by?.chat === 'cta').length, 0);
});

test('a turn that starts while another process is half way through a change starts after it, not with it as made outside MOGA', async () => {
  const { p, finish } = halfWay();
  const starting = history.checkpointLocked(p);
  const theirs = finish();
  const at = await starting;
  assert.ok(theirs);
  assert.equal(at, theirs.id, 'the turn starts at the commit of the change that was under way');
  assert.equal(history.commits(p).filter((c) => c.op === 'outside').length, 0, 'nothing is recorded as made outside MOGA');
});
