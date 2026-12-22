// A room's refusal a person reads carries a stable code beside its English (#2051): the project no longer theirs, or a
// version of MOGA too old for its files. A copy from before reads the English as it did; this one says the code in its
// status, which the Studio words with the next step (studio/locales/error.yml) and sync_state gives an agent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { LiveSync, type Socket } from '../ops/live-sync.ts';
import { ACCESS_ENDED, UPGRADE } from '../ops/sync-kinds.ts';
import { isErrorCode } from '../core/error-code.ts';
import { deliver, memoryRoom, project, settle, virtualClock, wait } from './live-room.ts';

virtualClock();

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

test('a change the room refuses on its way stays named as waiting here, never dropped from the status', async () => {
  const room = memoryRoom('u1');
  let refuse = false;
  let outer!: Socket;
  const dir = project({ 'moga.json': { name: 'P' }, 'TASTE.md': 'calm\n' });
  const mine = new LiveSync(dir, 'room-refuse-flight', {
    token: () => 'good',
    connect: () => {
      const inner = room.connect('good');
      outer = {
        // the room ends this person's access as the change arrives: it answers the refusal, never the change
        send: (t) => (refuse && JSON.parse(t).t === 'change' ? deliver(outer, ACCESS_ENDED) : inner.send(t)),
        close: () => inner.close(),
        onopen: null,
        onmessage: null,
        onclose: null,
        onerror: null,
      };
      inner.onopen = () => outer.onopen?.();
      inner.onclose = () => outer.onclose?.();
      inner.onmessage = (e) => outer.onmessage?.(e);
      return outer;
    },
    gather: 0,
  });
  mine.start();
  await settle();
  assert.equal(mine.status().state, 'live');
  refuse = true;
  fs.writeFileSync(path.join(dir, 'TASTE.md'), 'bold\n');
  mine.noteWrite(path.join(dir, 'TASTE.md'));
  await settle();
  const s = mine.status();
  assert.equal(s.state, 'error');
  assert.equal(s.code, 'sync/access_ended');
  assert.deepEqual(s.unconfirmed, ['TASTE.md'], 'the refused change is still on this device, unsure whether it landed');
  assert.equal(s.pending, undefined);
  mine.stop();
});

test('a refusal while a catchup applies leaves out the change the room said it applied', async (t) => {
  const room = memoryRoom('u1');
  const dir = project({ 'moga.json': { name: 'P' }, 'TASTE.md': 'calm\n' });
  let change: { seq: number; changes: unknown[] } | undefined;
  let hello: { rev?: number } | undefined;
  let back!: Socket;
  let cut = false;
  const mine = new LiveSync(dir, 'room-refuse-catching', {
    token: () => 'good',
    connect: () => {
      if (!change) {
        // the first socket drops with the change on its way: unsure whether the room applied it
        const inner = room.connect('good');
        const outer: Socket = {
          send: (text) => {
            const m = JSON.parse(text);
            if (m.t !== 'change' || !cut) return inner.send(text);
            change = m;
            setTimeout(() => outer.onclose?.(), 0);
          },
          close: () => inner.close(),
          onopen: null,
          onmessage: null,
          onclose: null,
          onerror: null,
        };
        inner.onopen = () => outer.onopen?.();
        inner.onmessage = (e) => outer.onmessage?.(e);
        return outer;
      }
      // back: the room says it applied that change, but what it sends skips a revision (so the copy asks for the
      // project again, still catching up, the change's answer not yet heard), then turns this person away
      back = {
        send: (text) => {
          const m = JSON.parse(text);
          if (m.t !== 'hello') return;
          hello = m;
          const rev = m.rev as number;
          const applied = { t: 'applied', rev: rev + 2, by: 'me', seq: change!.seq, changes: change!.changes };
          deliver(back, { t: 'catchup', you: 'me', rev: rev + 2, applied: [applied], last: change!.seq } as never);
          setTimeout(() => deliver(back, ACCESS_ENDED), 20);
        },
        close: () => {},
        onopen: null,
        onmessage: null,
        onclose: null,
        onerror: null,
      };
      setTimeout(() => back.onopen?.(), 0);
      return back;
    },
    gather: 0,
  });
  mine.start();
  t.after(() => mine.stop());
  await settle();
  assert.equal(mine.status().state, 'live');
  cut = true;
  fs.writeFileSync(path.join(dir, 'TASTE.md'), 'bold\n');
  mine.noteWrite(path.join(dir, 'TASTE.md'));
  await settle();
  assert.ok(change, 'the change went');
  assert.equal(mine.status().state, 'offline');
  assert.deepEqual(mine.status().unconfirmed, ['TASTE.md']);
  await wait(1500); // the next hello (live-answer.ts helloWait)
  await settle();
  assert.equal(typeof hello?.rev, 'number', 'it said hello with the revision it has');
  const s = mine.status();
  assert.equal(s.state, 'error');
  assert.equal(s.code, 'sync/access_ended');
  assert.equal(s.unconfirmed, undefined);
  assert.equal(s.pending, undefined, 'the room has that change: nothing of it waits here');
});
