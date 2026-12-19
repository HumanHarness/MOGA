// A room's refusal a person reads carries a stable code beside its English (#2051): the project no longer theirs, or a
// version of MOGA too old for its files. A copy from before reads the English as it did; this one says the code in its
// status, which the Studio words with the next step (studio/locales/error.yml) and sync_state gives an agent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LiveSync } from '../ops/live-sync.ts';
import { ACCESS_ENDED, UPGRADE } from '../ops/sync-kinds.ts';
import { isErrorCode } from '../core/error-code.ts';
import { memoryRoom, project, settle } from './live-room.ts';

test('the room says who it turns away, and an old version, with a code and the English older copies read', async () => {
  const room = memoryRoom('u1');
  const owner = { id: 'u1', admin: false };
  await room.core.receive('a', owner, { t: 'hello', projectFiles: true, projectSources: true });
  await room.core.receive('a', owner, {
    t: 'change',
    seq: 1,
    projectFiles: true,
    projectSources: true,
    changes: [{ file: 'fonts/fonts.css', path: [], value: '@font-face {}' }],
  });
  const [other] = await room.core.receive('b', { id: 'u2', admin: false }, { t: 'hello' });
  assert.deepEqual(other!.msg, { t: 'error', error: 'this project is not yours', code: 'access' });
  const [old] = await room.core.receive('c', owner, { t: 'hello' });
  assert.deepEqual(old!.msg, UPGRADE);
  assert.equal(UPGRADE.code, 'upgrade');
  assert.match(UPGRADE.error, /^Update MOGA to sync this project/, 'the words a copy from before shows');
});

test("a copy turned away says the refusal's code in its status, its English kept", async () => {
  const room = memoryRoom('u1');
  const mine = new LiveSync(project({ 'moga.json': { name: 'P' } }), 'room-refuse', { token: () => 'good', connect: () => room.connect('good'), gather: 0 });
  mine.start();
  await settle();
  const theirs = new LiveSync(project({ 'moga.json': { name: 'empty' } }), 'room-refuse', {
    token: () => 'outsider:u9',
    connect: () => room.connect('outsider:u9'),
    gather: 0,
  });
  theirs.start();
  await settle();
  const s = theirs.status();
  assert.equal(s.state, 'error');
  assert.equal(s.error, ACCESS_ENDED.error);
  assert.equal(s.code, 'sync/access_ended');
  assert.ok(isErrorCode(s.code));
  assert.equal(mine.status().code, undefined, 'the owner is not refused');
  mine.stop();
  theirs.stop();
});
