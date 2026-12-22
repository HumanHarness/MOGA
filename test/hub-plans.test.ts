// Plans (hub/plans.ts, docs/decisions/hub.md#plans): what a person or an organization may keep and on how many devices
// its projects are edited at once; a trial, storage bought for a while, and a room turning away one device too many.
import assert from 'node:assert/strict';
import test from 'node:test';
import { deviceRoom, orgQuota, personPlan } from '../hub/plans.ts';
import { planAsk, SpaceCore } from '../hub/space.ts';
import { DatabaseSync } from 'node:sqlite';
import { d1, spaces } from '../hub/local.ts';
import { seedSession } from '../hub/people.ts';
import type { Env } from '../hub/worker.ts';

const GB = 1024 ** 3;
const at = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

/** A room's record of a live project (hub/room-meta.ts): a room with none lets nobody in. */
const LIVE = { id: 'pjplans0000000000000001', owner: 'u1', name: 'p', latest: null, updated: '', life: 'live' };

test('a new account tries Plus for 14 days, then is on Free', () => {
  const db = new DatabaseSync(':memory:');
  const core = new SpaceCore({ all: (q, ...a) => db.prepare(q).all(...(a as never[])) as Record<string, unknown>[], tx: (fn) => fn() });
  core.answer({ op: 'login', hash: 'h' });
  const r = core.answer({ op: 'plan' }).plan!;
  assert.deepEqual([personPlan(r).plan, personPlan(r).quota, personPlan(r).devices], ['plus', 10 * GB, 3]);
  assert.ok(r.trial! > at(13) && r.trial! < at(15));
  // a second sign-in does not start it again
  core.answer({ op: 'login', hash: 'h2' });
  assert.equal(core.answer({ op: 'plan' }).plan!.trial, r.trial);
  assert.deepEqual(personPlan(r, at(15)), { plan: 'free', state: 'free', trial: null, until: null, quota: 1 * GB, devices: 1, projects: 3 });
});

test('a paid plan holds until it ends; storage bought for a while stacks on it, then goes', () => {
  const r = { plan: 'pro', until: at(30), trial: null, grants: [{ bytes: 100 * GB, until: at(10) }] };
  assert.deepEqual([personPlan(r).plan, personPlan(r).quota, personPlan(r).devices], ['pro', 200 * GB, 5]);
  assert.equal(personPlan(r, at(11)).quota, 100 * GB, 'the add-on ended');
  assert.equal(personPlan(r, at(31)).plan, 'free', 'the plan ended');
  assert.equal(personPlan({ plan: 'studio', until: null, trial: null, grants: [] }).devices, 10);
});

test('an organization keeps its seats’ storage, pooled; none is free', () => {
  const o = { name: 'A', owner: 'u', created: '', quota: null };
  assert.equal(orgQuota({ ...o, seats: 0, plan: null }), 0);
  assert.equal(orgQuota({ ...o, seats: 4, plan: 'team' }), 400 * GB);
  assert.equal(orgQuota({ ...o, seats: 20, plan: 'enterprise', grants: [{ bytes: 1024 * GB, until: at(90) }] }), (4000 + 1024) * GB);
  assert.equal(orgQuota({ ...o, seats: 4, plan: 'team', quota: 7 }), 7, "MOGA's own setting wins");
});

test('a room lets in devices up to the plan’s, counting a device once however many copies it has', () => {
  assert.equal(deviceRoom([], 'a', 1), true);
  assert.equal(deviceRoom(['a'], 'b', 1), false, 'Free: one device');
  assert.equal(deviceRoom(['a', 'a'], 'a', 1), true, 'the same device again');
  assert.equal(deviceRoom(['a', 'b'], 'c', 3), true);
  assert.equal(deviceRoom(['a', 'b', 'c'], 'd', 3), false);
  assert.equal(deviceRoom(['a', 'b', 'c'], 'd', null), true, "MOGA's own: no limit");
});

test('a copy silent past 90 s gives its place back; after a downgrade the devices that joined last go', async () => {
  const { alive, pastLimit, SILENT_MS } = await import('../hub/plans.ts');
  const now = Date.now();
  assert.equal(alive(now - 30_000, now), true);
  assert.equal(alive(now - SILENT_MS - 1, now), false);
  const editing = [
    { device: 'mac', joined: 1 },
    { device: 'phone', joined: 3 },
    { device: 'mac', joined: 4 },
    { device: 'pc', joined: 2 },
  ];
  assert.deepEqual([...pastLimit(editing, 3)], []);
  assert.deepEqual([...pastLimit(editing, 1)].sort(), ['pc', 'phone'], 'Plus to Free: the first device to join stays');
  assert.deepEqual([...pastLimit(editing, null)], []);
});

test('the room closes a crashed copy when another device asks to join, and makes a device past a lowered limit a reader', async () => {
  const { Room } = await import('../hub/room.ts');
  const { isDevicesFull, readOnly } = await import('../core/sync-patch.ts');
  type Sock = {
    att: Record<string, unknown>;
    sent: string[];
    closed?: number;
    send(t: string): void;
    close(c?: number): void;
    serializeAttachment(v: unknown): void;
    deserializeAttachment(): unknown;
  };
  const sock = (att: Record<string, unknown>): Sock => ({
    att,
    sent: [],
    send(t) {
      this.sent.push(t);
    },
    close(c) {
      this.closed = c;
    },
    serializeAttachment(v) {
      this.att = structuredClone(v) as Record<string, unknown>;
    },
    deserializeAttachment() {
      return structuredClone(this.att);
    },
  });
  const who = { id: 'u1', admin: false };
  const now = Date.now();
  const crashed = sock({ id: 'a', who, device: 'mac', joined: now - 600_000, seen: now - 300_000 });
  const pc = sock({ id: 'b', who, device: 'pc', joined: now - 500_000, seen: now - 300_000, checked: now - 120_000 });
  const phone = sock({ id: 'c', who, device: 'phone', joined: now - 100_000, seen: now - 1000, checked: now - 120_000 });
  const sockets = [crashed, pc, phone];
  const storage = { get: async (key: string) => (key === 'meta' ? LIVE : undefined), list: async () => new Map(), put: async () => {}, delete: async () => 0 };
  const env = { DB: d1() } as Env;
  env.SPACES = spaces(env) as never;
  await planAsk(env, who.id, { trial: at(-30) });
  const room = new Room(
    {
      acceptWebSocket() {},
      getWebSockets: () => sockets,
      storage,
      getWebSocketAutoResponseTimestamp: (ws: Sock) => (ws === pc ? new Date(now - 1000) : null),
    } as never,
    env,
  );
  // The trial ended. A recent automatic ping keeps the PC's place even though its last message is old.
  await room.webSocketMessage(phone, JSON.stringify({ t: 'resync' }));
  assert.deepEqual(
    sockets.filter((s) => s.att.who).map((s) => s.att.device),
    ['pc', 'phone'],
  );
  assert.equal(crashed.closed, 4408);
  assert.equal(crashed.att.who, null);
  assert.equal(pc.closed, undefined);
  assert.ok(
    phone.sent.some((t) => JSON.parse(t).t === 'read' && JSON.parse(t).limit === 1),
    'told it only views',
  );
  assert.equal(phone.att.read, true);
  assert.notEqual(phone.att.who, null, 'it still hears the project');
  await room.webSocketMessage(pc, JSON.stringify({ t: 'resync' }));
  assert.ok(!pc.att.read, 'the first to join stays an editor');
  assert.ok(isDevicesFull(readOnly(1)), 'a reader says why the way a refused device did');
});

test('a device past the limit joins as a reader: nothing of it goes through, notes included, and it edits once a place frees', async () => {
  const { Room } = await import('../hub/room.ts');
  type Sock = {
    att: Record<string, unknown>;
    sent: string[];
    send(t: string): void;
    close(): void;
    serializeAttachment(v: unknown): void;
    deserializeAttachment(): unknown;
  };
  const sock = (att: Record<string, unknown>): Sock => ({
    att,
    sent: [],
    send(t) {
      this.sent.push(t);
    },
    close() {},
    serializeAttachment(v) {
      this.att = structuredClone(v) as Record<string, unknown>;
    },
    deserializeAttachment() {
      return structuredClone(this.att);
    },
  });
  const sockets: Sock[] = [];
  const kept = new Map<string, unknown>([['meta', LIVE]]);
  const storage = {
    get: async (k: string) => kept.get(k),
    list: async () => new Map(),
    put: async (o: Record<string, unknown>) => {
      for (const [k, v] of Object.entries(o)) kept.set(k, v);
    },
    delete: async () => 0,
  };
  const room = new Room({ acceptWebSocket() {}, getWebSockets: () => sockets, storage } as never, { HUB_ADMIN_TOKEN: 'secret' } as never);
  const r = room as unknown as {
    limit(): Promise<number | null>;
    webSocketMessage(ws: unknown, d: string): Promise<unknown>;
    webSocketClose(ws: unknown): Promise<unknown>;
  };
  r.limit = async () => 1;
  // the Hub's admin token signs both in: the limit is the test's own
  const hello = async (s: Sock, device: string) => {
    await r.webSocketMessage(
      s,
      JSON.stringify({ t: 'hello', token: 'secret', device: { id: device, name: device }, copy: `copy-${device}`, seq: 0, keys: true }),
    );
  };
  const said = (s: Sock) => s.sent.map((t) => JSON.parse(t) as { t: string; limit?: number | null; changes?: { file: string }[]; code?: string });
  const mac = sock({ id: 'm', who: null, device: null });
  const tab = sock({ id: 't', who: null, device: null });
  sockets.push(mac, tab);
  await hello(mac, 'mac');
  await hello(tab, 'tab');
  assert.deepEqual(said(mac)[0], { t: 'read', limit: null }, 'the first device edits');
  assert.deepEqual(said(tab)[0], { t: 'read', limit: 1 }, 'the second only views');
  assert.ok(
    said(tab).some((m) => m.t === 'state'),
    'and still gets the project',
  );

  await r.webSocketMessage(
    tab,
    JSON.stringify({
      t: 'change',
      seq: 1,
      changes: [
        { file: 'compositions/main.json', path: ['meta', 'title'], value: 'Mine' },
        { file: 'library/examples/n1.json', path: [], value: { id: 'n1', note: 'bigger' } },
      ],
    }),
  );
  assert.deepEqual(
    said(mac).flatMap((m) => (m.t === 'applied' ? (m.changes ?? []).map((c) => c.file) : [])),
    [],
    "neither the reader's edit nor its note reaches the editor",
  );
  await r.webSocketMessage(tab, JSON.stringify({ t: 'ask', ask: { id: 'a1', chat: 'c', home: { id: 'mac', name: 'mac' }, input: {}, at: '' } }));
  assert.equal(said(tab).at(-1)?.code, 'read', 'a reader sends no asks');
  // nor stops the editor's turn, nor says a turn or an ask's end (formal/access Allow)
  for (const m of [
    { t: 'stop', chat: 'c' },
    { t: 'turn', chat: 'c', messages: [] },
    { t: 'done', id: 'a0' },
  ])
    await r.webSocketMessage(tab, JSON.stringify(m));
  assert.ok(!said(mac).some((m) => m.t === 'stop' || m.t === 'turn' || m.t === 'done'), "nothing of a reader's reaches the editor");

  // the Mac closes the project: the reader edits now
  sockets.splice(sockets.indexOf(mac), 1);
  await r.webSocketClose(mac);
  assert.deepEqual(said(tab).at(-1), { t: 'read', limit: null });
  assert.ok(!tab.att.read);
});

test('hellos that name no device are a device each: the second of them only views', async () => {
  const { Room } = await import('../hub/room.ts');
  type Sock = {
    att: Record<string, unknown>;
    sent: string[];
    send(t: string): void;
    close(): void;
    serializeAttachment(v: unknown): void;
    deserializeAttachment(): unknown;
  };
  const sock = (att: Record<string, unknown>): Sock => ({
    att,
    sent: [],
    send(t) {
      this.sent.push(t);
    },
    close() {},
    serializeAttachment(v) {
      this.att = structuredClone(v) as Record<string, unknown>;
    },
    deserializeAttachment() {
      return structuredClone(this.att);
    },
  });
  const sockets: Sock[] = [];
  const kept = new Map<string, unknown>([['meta', LIVE]]);
  const storage = {
    get: async (k: string) => kept.get(k),
    list: async () => new Map(),
    put: async (o: Record<string, unknown>) => {
      for (const [k, v] of Object.entries(o)) kept.set(k, v);
    },
    delete: async () => 0,
  };
  const room = new Room({ acceptWebSocket() {}, getWebSockets: () => sockets, storage } as never, { HUB_ADMIN_TOKEN: 'secret' } as never);
  const r = room as unknown as {
    limit(): Promise<number | null>;
    webSocketMessage(ws: unknown, d: string): Promise<unknown>;
    webSocketClose(ws: unknown): Promise<unknown>;
  };
  r.limit = async () => 1;
  // the Hub's admin token signs both in: the limit is the test's own
  const said = (s: Sock) => s.sent.map((t) => JSON.parse(t) as { t: string; limit?: number | null; changes?: { file: string }[]; code?: string });
  const one = sock({ id: 'a', who: null, device: null });
  const two = sock({ id: 'b', who: null, device: null });
  sockets.push(one, two);
  for (const s of [one, two]) await r.webSocketMessage(s, JSON.stringify({ t: 'hello', token: 'secret', copy: `copy-${s.att.id}`, seq: 0, keys: true }));
  assert.deepEqual(said(one)[0], { t: 'read', limit: null }, 'the first edits');
  assert.deepEqual(said(two)[0], { t: 'read', limit: 1 }, 'the second, naming no device either, only views');
});

test('the plan counts sign-ins, not the device a copy says: another sign-in saying the same device only views', async () => {
  const { Room } = await import('../hub/room.ts');
  const { READ_ONLY_MOVED } = await import('../core/sync-patch.ts');
  type Sock = {
    att: Record<string, unknown>;
    sent: string[];
    send(t: string): void;
    close(): void;
    serializeAttachment(v: unknown): void;
    deserializeAttachment(): unknown;
  };
  const sock = (att: Record<string, unknown>): Sock => ({
    att,
    sent: [],
    send(t) {
      this.sent.push(t);
    },
    close() {},
    serializeAttachment(v) {
      this.att = structuredClone(v) as Record<string, unknown>;
    },
    deserializeAttachment() {
      return structuredClone(this.att);
    },
  });
  const sockets: Sock[] = [];
  const kept = new Map<string, unknown>([['meta', { ...LIVE, owner: 'user_u1' }]]);
  const storage = {
    get: async (k: string) => kept.get(k),
    list: async () => new Map(),
    put: async (o: Record<string, unknown>) => {
      for (const [k, v] of Object.entries(o)) kept.set(k, v);
    },
    delete: async () => 0,
  };
  // two sign-ins of the same person, each a session kept in their space
  const env = { HUB_ADMIN_TOKEN: 'secret' } as Env;
  env.SPACES = spaces(env) as never;
  const MAC = `mh_user_u1.${'1'.repeat(64)}`;
  const OTHER = `mh_user_u1.${'2'.repeat(64)}`;
  await seedSession(env, 'user_u1', MAC);
  await seedSession(env, 'user_u1', OTHER);
  const room = new Room({ acceptWebSocket() {}, getWebSockets: () => sockets, storage } as never, env as never);
  const r = room as unknown as {
    limit(): Promise<number | null>;
    webSocketMessage(ws: unknown, d: string): Promise<unknown>;
    webSocketClose(ws: unknown): Promise<unknown>;
  };
  r.limit = async () => 1;
  // the Hub's admin token signs both in: the limit is the test's own
  const said = (s: Sock) => s.sent.map((t) => JSON.parse(t) as { t: string; limit?: number | null; changes?: { file: string }[]; code?: string });
  // two sign-ins, both saying they are the Mac
  const mac = sock({ id: 'a', who: null, device: null });
  const spoof = sock({ id: 'b', who: null, device: null });
  const tab = sock({ id: 'c', who: null, device: null });
  sockets.push(mac, spoof, tab);
  const say = (s: Sock, token: string, device: string) =>
    r.webSocketMessage(s, JSON.stringify({ t: 'hello', token, device: { id: device, name: device }, copy: `copy-${s.att.id}`, seq: 0, keys: true }));
  await say(mac, MAC, 'mac');
  await say(spoof, OTHER, 'mac');
  assert.deepEqual(said(mac)[0], { t: 'read', limit: null }, 'the Mac edits');
  assert.deepEqual(said(spoof)[0], { t: 'read', limit: 1 }, 'another sign-in saying it is the Mac only views');
  // the Mac's own sign-in on another copy (its second window, a tab of the same browser) is the same device
  await say(tab, MAC, 'tab');
  assert.deepEqual(said(tab)[0], { t: 'read', limit: null }, 'the same sign-in edits as the same device');
  // the Mac's sign-in, with its fingerprint, from another network: copied to another machine (or the Mac moved off
  // its Wi-Fi). It edits there, and the copies on the old network only view: never both at once
  const away = sock({ id: 'd', who: null, device: null, net: '203.0.113.9' });
  sockets.push(away);
  await say(away, MAC, 'mac');
  assert.deepEqual(said(away)[0], { t: 'read', limit: null }, 'the newest edits');
  assert.deepEqual(said(mac).at(-1), { t: 'read', limit: 1, moved: true }, 'the Mac on its old network only views, taken over');
  // and says why: its own sign-in edits elsewhere, not a plan full of devices (an upgrade gives it nothing)
  await r.webSocketMessage(mac, JSON.stringify({ t: 'ask', ask: { id: 'q1' } }));
  const refused = said(mac).at(-1) as { t: string; code?: string; error?: string };
  assert.equal(refused.code, 'read');
  assert.equal(refused.error, READ_ONLY_MOVED, 'a taken-over copy hears it was taken over, never “open on N devices”');
  // another machine with the sign-in copied but its own fingerprint: a device of its own, past the plan
  const other = sock({ id: 'e', who: null, device: null, net: '203.0.113.9' });
  sockets.push(other);
  await r.webSocketMessage(
    other,
    JSON.stringify({ t: 'hello', token: MAC, fp: 'another-machine', device: { id: 'mac', name: 'mac' }, copy: 'copy-e', seq: 0, keys: true }),
  );
  assert.deepEqual(said(other)[0], { t: 'read', limit: 1 }, 'a copied sign-in on another machine only views');
});

test('an organization that may not edit makes every device a reader that says why; paid again, they edit by themselves', async () => {
  const { Room } = await import('../hub/room.ts');
  const { READ_ONLY_ORG } = await import('../core/sync-patch.ts');
  const sock = (att: Record<string, unknown>) => ({
    att,
    sent: [] as string[],
    send(t: string) {
      this.sent.push(t);
    },
    close() {},
    serializeAttachment(v: unknown) {
      this.att = structuredClone(v) as Record<string, unknown>;
    },
    deserializeAttachment() {
      return structuredClone(this.att);
    },
  });
  const kept = new Map<string, unknown>([['meta', LIVE]]);
  const storage = {
    get: async (k: string) => kept.get(k),
    list: async () => new Map(),
    put: async (o: Record<string, unknown>) => {
      for (const [k, v] of Object.entries(o)) kept.set(k, v);
    },
    delete: async () => 0,
  };
  const mac = sock({ id: 'm', who: null, device: null });
  const room = new Room({ acceptWebSocket() {}, getWebSockets: () => [mac], storage } as never, { HUB_ADMIN_TOKEN: 'secret' } as never);
  const r = room as unknown as { limit(): Promise<number | null>; webSocketMessage(ws: unknown, d: string): Promise<unknown> };
  // suspended (org-life.ts): plans.ts devicesOf answers 0
  r.limit = async () => 0;
  await r.webSocketMessage(mac, JSON.stringify({ t: 'hello', token: 'secret', device: { id: 'mac', name: 'mac' }, copy: 'copy-mac', seq: 0, keys: true }));
  const said = () => mac.sent.map((t) => JSON.parse(t) as { t: string; limit?: number | null; error?: string; code?: string });
  assert.deepEqual(said()[0], { t: 'read', limit: 0 });
  await r.webSocketMessage(mac, JSON.stringify({ t: 'ask', ask: { id: 'a1', chat: 'c', home: { id: 'mac', name: 'mac' }, input: {}, at: '' } }));
  assert.equal(said().at(-1)?.error, READ_ONLY_ORG, 'it says the organization, not a device limit');
  // paid again: the next look at the plan lets it edit, with no device closing first
  r.limit = async () => 5;
  mac.att.checked = 0;
  await r.webSocketMessage(mac, JSON.stringify({ t: 'resync' }));
  assert.ok(said().some((m) => m.t === 'read' && m.limit === null));
  assert.ok(!mac.att.read);
});
