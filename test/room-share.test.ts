// A public link kept in its project's room (hub/room-share.ts, docs/decisions/hub.md#public-shares): its secret proves
// a link, a take-down stops counting, each visitor counts once a day, and the salts and visitors of days before
// yesterday are let go (only an HMAC of an IP is ever kept). The guards themselves are model-checked in formal/share.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DAYS, memoryStore, ShareCore, type ShareRec } from '../hub/room-share.ts';

const at = (iso: string) => () => new Date(iso);

test('a link is proved by its secret alone; a take-down keeps it but counts no visit', async () => {
  const store = memoryStore();
  const room = new ShareCore(store, at('2026-12-08T10:00:00Z'));
  const { share } = (await room.answer({ op: 'set', project: 'pjx', by: 'user_ana', set: {} })) as { share: ShareRec };
  assert.equal(await store.get('name'), 'pjx');
  assert.equal(((await room.answer({ op: 'check', secret: 'a'.repeat(22) })) as { share: unknown }).share, null);
  assert.equal(((await room.answer({ op: 'check', secret: share.secret })) as { project: string }).project, 'pjx');
  assert.deepEqual(await room.answer({ op: 'count', secret: share.secret, ip: '1.2.3.4' }), { counted: true });
  await room.answer({ op: 'down', secret: share.secret, reason: 'reported' });
  assert.deepEqual(await room.answer({ op: 'count', secret: share.secret, ip: '1.2.3.5' }), { counted: false });
  const got = (await room.answer({ op: 'get' })) as { share: ShareRec; views: number };
  assert.deepEqual([got.share.taken_down, got.views], ['reported', 1]);
  assert.ok(![...store.all.keys()].some((k) => k.includes('1.2.3.4')), 'never the IP itself');
});

test('a visitor counts once a day; salts and visitors go after two days, daily counts after DAYS', async () => {
  const store = memoryStore();
  let now = '2026-12-01T10:00:00Z';
  const room = new ShareCore(store, () => new Date(now));
  const { share } = (await room.answer({ op: 'set', project: 'pjy', by: 'user_ana', set: {} })) as { share: ShareRec };
  const count = (ip: string) => room.answer({ op: 'count', secret: share.secret, ip });
  await count('1.1.1.1');
  await count('1.1.1.1');
  await count('2.2.2.2');
  now = '2026-12-02T10:00:00Z';
  await count('1.1.1.1');
  now = '2026-12-04T10:00:00Z';
  await count('1.1.1.1');
  const { views, days } = (await room.answer({ op: 'get' })) as { views: number; days: { day: string; opens: number; visitors: number }[] };
  assert.equal(views, 5);
  assert.deepEqual(days, [
    { day: '2026-12-04', opens: 1, visitors: 1 },
    { day: '2026-12-02', opens: 1, visitors: 1 },
    { day: '2026-12-01', opens: 3, visitors: 2 },
  ]);
  const salts = [...store.all.keys()].filter((k) => k.startsWith('sh:salt:'));
  assert.deepEqual(salts, ['sh:salt:2026-12-04'], 'the 1st and 2nd are before yesterday');
  assert.ok([...store.all.keys()].filter((k) => k.startsWith('sh:v:')).every((k) => k.startsWith('sh:v:2026-12-04')));

  now = new Date(Date.parse('2026-12-01T10:00:00Z') + (DAYS + 1) * 864e5).toISOString();
  await count('3.3.3.3');
  const later = (await room.answer({ op: 'get' })) as { days: { day: string }[] };
  assert.ok(!later.days.some((d) => d.day === '2026-12-01'), 'past DAYS');
});

test('reset mints a new secret; stop forgets the link and its counts; sharing again mints another', async () => {
  const room = new ShareCore(memoryStore());
  const first = ((await room.answer({ op: 'set', project: 'pjz', by: 'a', set: { include: ['chats', 'chats', 'nope' as never] } })) as { share: ShareRec })
    .share;
  assert.deepEqual(first.include, ['chats']);
  const reset = (await room.answer({ op: 'reset', by: 'a' })) as { share: ShareRec; was: string };
  assert.equal(reset.was, first.secret);
  assert.notEqual(reset.share.secret, first.secret);
  await room.answer({ op: 'count', secret: reset.share.secret, ip: '1' });
  assert.equal(((await room.answer({ op: 'stop' })) as { had: ShareRec }).had.secret, reset.share.secret);
  assert.deepEqual(await room.answer({ op: 'get' }), { share: null, views: 0, days: [] });
  const again = ((await room.answer({ op: 'set', project: 'pjz', by: 'a', set: {} })) as { share: ShareRec }).share;
  assert.ok(![first.secret, reset.share.secret].includes(again.secret));
  assert.deepEqual(again.include, []);
});

test("the room answers its link's asks over POST /share, in its turn", async () => {
  const { Room } = await import('../hub/room.ts');
  const storage = { ...memoryStore(), deleteAll: async () => {} };
  const room = new Room({ id: { toString: () => 'a'.repeat(64) }, acceptWebSocket() {}, getWebSockets: () => [], storage } as never, {} as never);
  const ask = async (a: unknown) => (await room.fetch(new Request('https://room/share', { method: 'POST', body: JSON.stringify(a) }))).json() as Promise<any>;
  const { share } = await ask({ op: 'set', project: 'pjroom', by: 'user_ana', set: { allow_copy: false } });
  assert.equal(share.allow_copy, false);
  const opens = await Promise.all([1, 2, 3].map(() => ask({ op: 'count', secret: share.secret, ip: '9.9.9.9' })));
  assert.ok(opens.every((o) => o.counted));
  const got = await ask({ op: 'get' });
  assert.deepEqual([got.views, got.days[0].visitors], [3, 1]);
});
