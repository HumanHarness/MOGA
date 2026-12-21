// A pre-upgrade room allowed two processes to share copy and seq. Neither socket needs to survive deployment.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { editor, fixture } from './room-fixture.ts';

const copy = 'copy-xxxxxxxx';
const key = 's:' + copy;
const hello = { t: 'hello', token: 'mh_' + editor + '.' + 'a'.repeat(64), copy, seq: 1, rev: 0 } as const;
const write = (seq: number) => ({ t: 'change' as const, seq, changes: [{ file: 'moga.json', path: [], value: { name: 'edit' + seq } }] });

async function legacy() {
  const x = await fixture();
  const a = x.attach();
  await x.say(a, { ...hello, seq: 0 });
  await x.say(a, write(1));
  assert.equal(a.messages.at(-1)?.t, 'applied');
  // Exact persisted fields from the old Worker. No process attribution.
  await x.storage.put({ [key]: { who: editor, seq: 1, done: 1, at: Date.now() } });
  return { x, a };
}

for (const mode of ['history', 'snapshot', 'expired', 'expired with log']) {
  test('a lost legacy answer cannot settle the other sender through ' + mode, async () => {
    const { x, a } = await legacy();
    x.drop(a);
    if (mode.startsWith('expired')) x.storage.all.delete(key);
    if (mode === 'expired') x.storage.all.delete('l:000000000001');
    const request = mode === 'snapshot' ? { ...hello, rev: undefined } : hello;
    for (const keepUncertain of [undefined, true, undefined, true] as const) {
      x.wake();
      const s = x.attach();
      await x.say(s, { ...request, keepUncertain });
      if (keepUncertain) {
        assert.partialDeepStrictEqual(s.messages.at(-1), { t: 'state', last: 0, forgot: true, files: { 'moga.json': { name: 'edit1' } } });
      } else {
        assert.equal(s.messages.length, 1);
        assert.partialDeepStrictEqual(s.messages[0], { t: 'error', code: 'upgrade' });
        assert.equal(s.deserializeAttachment().who, null);
      }
      x.drop(s);
    }
    assert.equal(x.storage.all.get('rev'), 1);
  });
}

test('a lone inherited socket cannot resync into a legacy receipt before hello', async () => {
  const { x, a } = await legacy();
  a.serializeAttachment({ ...a.deserializeAttachment(), fullProc: undefined });
  a.messages.length = 0;
  x.wake();
  await x.say(a, { t: 'resync' });
  assert.partialDeepStrictEqual(a.messages, [{ t: 'error', code: 'upgrade' }]);
  assert.equal(a.deserializeAttachment().who, null);
});

test('an up-to-date legacy writer resumes without a positive receipt and can send the next edit', async () => {
  const { x, a } = await legacy();
  x.drop(a);
  x.wake();
  const s = x.attach();
  await x.say(s, { ...hello, rev: 1 });
  assert.partialDeepStrictEqual(s.messages.at(-1), { t: 'catchup', last: 0, applied: [] });
  await x.say(s, write(2));
  assert.partialDeepStrictEqual(s.messages.at(-1), { t: 'applied', rev: 2, seq: 2 });
});
