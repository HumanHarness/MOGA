import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { d1, ledgers, r2, rooms, spaces } from '../hub/local.ts';
import { seedPerson, seedSession } from '../hub/people.ts';
import { applyFor } from '../hub/room-apply.ts';
import { orgAsk } from '../hub/space.ts';
import worker, { type Env } from '../hub/worker.ts';
import { schedules } from './collaboration-seeds.ts';

const org = 'org_studio';
const owner = 'user_ana';
const member = 'user_bo';
const tsx = 'compositions/main.tsx';
const source = 'export default <Composition id="main" width={640} height={480} duration={2} fps={30} />;';
const current = { projectFiles: true, projectSources: true };

// Local Worker with its real room queue. Admit a save, then let another operation
// take the next room turn before that save can commit its manifest.
async function fixture() {
  const bucket = r2();
  const env: Env = { DB: d1(), BLOBS: bucket, HUB_ADMIN_TOKEN: 'local' };
  env.SPACES = spaces(env);
  env.LEDGERS = ledgers(env);
  const local = rooms(undefined, env);
  let before: (() => Promise<void>) | undefined;
  env.ROOMS = {
    ...local,
    get: (id) => ({
      fetch: async (req) => {
        if (before && new URL(req.url).pathname === '/meta' && (await req.clone().json()).op === 'save') {
          const run = before;
          before = undefined;
          await run();
        }
        return local.get(id).fetch(req);
      },
    }),
  };
  const token = (id: string) => 'mh_' + id + '.' + '0'.repeat(64);
  const request = async (user: string, path: string, body?: object, method = body ? 'POST' : 'GET') => {
    const pending: Promise<unknown>[] = [];
    const res = await worker.fetch(
      new Request('https://local/v1/' + path, {
        method,
        headers: user ? { authorization: 'Bearer ' + token(user) } : {},
        body: body ? JSON.stringify(body) : undefined,
      }),
      env,
      { waitUntil: (p) => void pending.push(p) },
    );
    await Promise.all(pending);
    return { status: res.status, body: await res.json() };
  };
  await orgAsk(env, org, { op: 'org', set: { name: 'Studio A', owner, seats: 2, quota: null, created: '', plan: 'team' } });
  for (const user of [owner, member]) {
    await seedPerson(env, user, user, null);
    await seedSession(env, user, token(user));
    await orgAsk(env, org, { op: 'member', user, role: user === owner ? 'admin' : 'member', add: true });
    await orgAsk(env, user, { op: 'orgs', set: { [org]: user === owner ? 'owner' : 'member' } });
  }
  const made = await request(owner, 'projects', { name: 'Film', space: org });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const id: string = made.body.id;
  const path = 'projects/' + id;
  const room = local.all.get(id)!;
  const uploadFile = async (text: string) => {
    const bytes = new TextEncoder().encode(text);
    const hash = 'sha256-' + createHash('sha256').update(bytes).digest('hex');
    const pending: Promise<unknown>[] = [];
    const upload = await worker.fetch(
      new Request('https://local/v1/chunks/' + hash, { method: 'PUT', body: bytes, headers: { authorization: 'Bearer ' + token(owner) } }),
      env,
      { waitUntil: (p) => void pending.push(p) },
    );
    assert.ok(upload.ok, await upload.text());
    await Promise.all(pending);
    return { size: bytes.length, sha256: hash, chunks: [hash] };
  };
  const config = await uploadFile('{"name":"Film"}');
  const json = await uploadFile('{"version":2,"meta":{"duration":2},"elements":[]}');
  const composition = await uploadFile(source);
  const save = (user: string, options: object = {}, upgraded = false) =>
    request(user, path + '/snapshots', {
      manifest: { format: 1, name: 'Film', files: { 'moga.json': config, ...(upgraded ? { [tsx]: composition } : { 'compositions/main.json': json }) } },
      ...options,
    });
  const first = await save(owner);
  assert.equal(first.status, 201, JSON.stringify(first.body));
  const base: string = first.body.snapshot;
  const move = async (space: string) => {
    const result = await request(owner, path + '/move', { space });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.equal(result.body.space, space);
  };
  const snapshots = () =>
    bucket
      .keys()
      .filter((k) => k.startsWith('snapshots/'))
      .sort();
  const intercept = async (run: () => Promise<void>, send: () => ReturnType<typeof save>) => {
    before = run;
    const result = await send();
    assert.equal(before, undefined);
    return result;
  };
  return { request, room, path, save, base, move, snapshots, intercept };
}

// Deliver each independent request once. The same seed replays its position
// relative to reads through the existing link and other queued requests.
async function deliver(random: () => number, ...requests: (() => Promise<void>)[]) {
  while (requests.length) await requests.splice(Math.floor(random() * requests.length), 1)[0]!();
}

schedules('a move checks a delayed save against the new owner, and a link follows the current policy', async (seed, random) => {
  const f = await fixture();
  const policy = async (public_share: string) => assert.equal((await f.request(owner, 'orgs/' + org + '/policy', { public_share }, 'PUT')).status, 200);
  await policy('members');
  const shared = await f.request(owner, f.path + '/share', {});
  assert.equal(shared.status, 201);
  const open = () => f.request('', 'shares/' + shared.body.token);
  assert.equal((await open()).status, 200);
  const before = f.snapshots();
  const options = { base: f.base, ...current, force: seed % 2 === 0 };
  const delayed = await f.intercept(
    () => f.move(owner),
    () => f.save(member, options),
  );
  assert.equal(delayed.status, 403, JSON.stringify(delayed.body));
  assert.deepEqual(f.snapshots(), before);
  assert.equal((await f.room.meta.get())!.latest, f.base);
  const queued = () =>
    applyFor(f.room.core, {
      who: { id: member, admin: false, orgs: { [org]: 'member' } },
      changes: [{ file: 'moga.json', path: [], value: { name: 'offline' } }],
    });
  const probe = async (saveStatus: number, linkStatus: number) =>
    deliver(
      random,
      async () => assert.equal((await f.save(member, options)).status, saveStatus),
      async () => assert.equal((await open()).status, linkStatus),
      async () => assert.ok('error' in (await queued()).said),
    );
  await probe(403, 200);
  await policy('off');
  const allowed = await f.intercept(
    () => f.move(org),
    () => f.save(owner, options),
  );
  assert.equal(allowed.status, 201);
  assert.equal((await open()).status, 410);
  await policy('members');
  assert.equal((await open()).status, 200);
  assert.ok('rev' in (await queued()).said);
  const gone = await f.intercept(
    async () => {
      assert.equal((await f.request(owner, f.path, undefined, 'DELETE')).status, 200);
    },
    () => f.save(member, { ...current, force: true }),
  );
  assert.equal(gone.status, 410);
  await probe(404, 404);
  assert.equal((await f.room.meta.get())!.life, 'gone');
  assert.deepEqual(f.snapshots(), []);
});

schedules(
  'legacy saves in flight and retries cannot supersede either form of upgrade',
  async (seed, random) => {
    const f = await fixture();
    // Race the save against either source of the format check, independently.
    const live = seed % 2 === 1;
    const force = seed % 4 < 2;
    const options = { base: f.base, force };
    let latest = f.base;
    let snapshots = f.snapshots();
    const convert = async () => {
      if (live) {
        const { said } = await applyFor(f.room.core, {
          who: { id: owner, admin: false, orgs: { [org]: 'owner' } },
          changes: [{ file: tsx, path: [], value: source }],
        });
        assert.ok('rev' in said);
      } else {
        const saved = await f.save(owner, { ...current, base: f.base }, true);
        assert.equal(saved.status, 201);
        latest = saved.body.snapshot;
        snapshots = [...snapshots, 'snapshots/' + latest + '.json'].sort();
      }
    };
    const delayed = await f.intercept(convert, () => f.save(member, options));
    assert.equal(delayed.status, 409);
    if (live || force) assert.match(delayed.body.error, /Update MOGA/);
    else assert.equal(delayed.body.conflict, true);
    const retrySave = (again: boolean) => async () => {
      const retry = await f.save(member, { base: latest, force: again });
      assert.equal(retry.status, 409);
      assert.match(retry.body.error, /Update MOGA/);
      assert.equal((await f.room.meta.get())!.latest, latest);
      assert.deepEqual(f.snapshots(), snapshots);
    };
    await deliver(random, retrySave(true), retrySave(false), async () => {
      assert.equal((await f.save(member, options)).status, 409);
    });
    assert.deepEqual(f.snapshots(), snapshots);
    const saved = await f.save(owner, { base: latest, ...current }, true);
    assert.equal(saved.status, 201);
    assert.equal((await f.room.meta.get())!.latest, saved.body.snapshot);
  },
  4,
);
