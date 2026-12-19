// Issue #2045: when the room counts a lease's holder away (hub/room-asks.ts expire, sync.md#chats). The room keeps no
// alarm, so every message it receives, a hello included, starts the time away of a holder that is not here (after the
// room started again without its socket's close), and ends the lease once that time passed; a socket the room closes as
// silent too long counts its device away as a close does.
//
//   node --import ./test/home.ts --test test/room-ask-away.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RoomCore, type RoomStore } from '../hub/room.ts';
import { LEASE_MS, type Waiting } from '../hub/room-asks.ts';

const who = { id: 'u1', admin: false };
const taken = (): Waiting => ({
  id: 'a1',
  chat: 'c1',
  home: { id: 'mac', name: 'Mac' },
  input: { text: 'make a title' },
  at: new Date().toISOString(),
  state: 'taken',
  epoch: 1,
  // no time away noted: the room started again without the holder's socket's close
  taken: { copy: 'copy-mac', device: 'mac', epoch: 1, at: Date.now() },
});
const store = (asks: Waiting[]): RoomStore => ({
  load: async () => ({ rev: 0, owner: 'u1', files: {}, asks: structuredClone(asks) }),
  save: async () => {},
  since: async () => null,
  ask: async () => {},
});
const held = (core: RoomCore) => (core.asks['asks'] as Map<string, Waiting>).get('a1')!;

test("any message the room receives, a hello included, starts the time away of a lease's holder that is not here, and ends the lease after it", async () => {
  const core = new RoomCore(store([taken()]));
  const here = new Set<string>(['tab']);
  const online = (d: string) => here.has(d);
  const hello = (device: string) => ({ t: 'hello' as const, rev: 0, device: { id: device, name: device } });
  await core.receive('copy-tab', who, hello('tab'), online);
  const away = held(core).taken!.away;
  assert.ok(away !== undefined, "a hello from another device starts the holder's time away");
  await core.receive('copy-tab', who, { t: 'presence', list: [] }, online);
  assert.equal(held(core).taken!.away, away, 'counted from the first message, not again');
  held(core).taken!.away = Date.now() - LEASE_MS - 1;
  const out = await core.receive('copy-tab', who, { t: 'presence', list: [] }, online);
  assert.equal(held(core).state, 'waiting', 'nothing ran under it: it waits again');
  assert.ok(
    out.some((o) => o.to === 'all' && o.msg.t === 'ask'),
    'every copy hears it',
  );

  // the holder's own device saying hello is here: its time away does not start
  const back = new RoomCore(store([taken()]));
  await back.receive('copy-mac', who, hello('mac'), () => false);
  assert.equal(held(back).taken!.away, undefined);
});

test('a socket the room closes as silent too long counts its device away, as a close does', async () => {
  const { Room } = await import('../hub/room.ts');
  type Sock = {
    att: Record<string, unknown>;
    closed?: number;
    send(): void;
    close(c?: number): void;
    serializeAttachment(v: unknown): void;
    deserializeAttachment(): unknown;
  };
  const sock = (att: Record<string, unknown>): Sock => ({
    att,
    send() {},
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
  const now = Date.now();
  const silent = sock({ id: 'm', who, device: 'mac', copy: 'copy-mac', joined: now - 600_000, seen: now - 300_000, read: true });
  const tab = sock({ id: 't', who, device: 'tab', copy: 'copy-tab', joined: now - 1000, seen: now - 1000, read: true });
  const sockets = [silent, tab];
  const storage = { get: async () => undefined, list: async () => new Map(), put: async () => {}, delete: async () => 0 };
  const room = new Room({ acceptWebSocket() {}, getWebSockets: () => sockets, storage } as never, {} as never);
  const core = new RoomCore(store([taken()]));
  const r = room as unknown as { core: RoomCore; editing(): unknown[]; webSocketClose(ws: unknown): Promise<unknown> };
  r.core = core;
  await core.view();
  assert.equal(r.editing().length, 1);
  assert.equal(silent.closed, 4408, 'closed as silent');
  sockets.splice(sockets.indexOf(silent), 1);
  await r.webSocketClose(silent);
  assert.ok(held(core).taken!.away !== undefined, "its device's time away starts at its close");
});
