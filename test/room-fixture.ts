import assert from 'node:assert/strict';
import { gate } from './live-ask-devices.ts';
import type { Env } from '../hub/base.ts';
import { Room, type FromRoom, type ToRoom } from '../hub/room.ts';
import { memoryStore } from '../hub/room-share.ts';
import type { Attachment } from '../hub/room-access.ts';

export const owner = 'user_A',
  editor = 'user_B',
  org = 'org_studio';
export const hash = 'sha256-' + 'a'.repeat(64);

export function socket(id: string) {
  let a: Attachment = { id, who: null, device: null };
  const messages: FromRoom[] = [];
  return {
    messages,
    closed: 0,
    send(s: string) {
      messages.push(JSON.parse(s) as FromRoom);
    },
    close(code = 0) {
      this.closed = code;
    },
    serializeAttachment(x: unknown) {
      a = structuredClone(x) as Attachment;
    },
    deserializeAttachment() {
      return structuredClone(a);
    },
  };
}

export async function fixture() {
  let member = true,
    outage = false;
  let interrupt: string | undefined;
  let pause: (() => Promise<void>) | undefined;
  const linked = new Set<string>();
  const storage = memoryStore();
  await storage.put({ meta: { id: 'project', owner: org, name: 'Film', life: 'live', latest: null, updated: '' } });
  const invalidate = (during: string) => {
    if (interrupt === during) {
      member = false;
      interrupt = undefined;
    }
  };
  const env = {
    DB: {},
    LEDGERS: { idFromName: (s: string) => s, get: () => ({ fetch: async () => Response.json({ sizes: { [hash]: 3 } }) }) },
    SPACES: {
      idFromName: (s: string) => s,
      get: (id: string) => ({
        fetch: async (req: Request) => {
          const a = (await req.json()) as { op: string; user?: string; items?: { hash: string }[]; hashes?: string[] };
          const active = (id: string) => id === owner || member;
          switch (a.op) {
            case 'org':
              await pause?.();
              invalidate('limit');
              return Response.json({ org: { state: 'active', owner, plan: 'team', seats: 2 } });
            case 'member':
              if (outage && a.user === editor) throw Error('unavailable');
              return Response.json({ ok: active(a.user!) });
            case 'orgs':
            case 'session':
              return Response.json({ ok: true, orgs: active(id) ? { [org]: 'member' } : {} });
            case 'link':
              for (const item of a.items!) linked.add(item.hash);
              invalidate('media');
              break;
            case 'unlink':
              for (const h of a.hashes!) linked.delete(h);
              break;
            case 'settle':
              break;
            default:
              throw Error(a.op);
          }
          return Response.json({ ok: true });
        },
      }),
    },
  } as unknown as Env;
  const list = storage.list.bind(storage);
  storage.list = async <T>(opts: { prefix: string }) => {
    const entries = await list<T>(opts);
    if (opts.prefix === 'l:') invalidate('history');
    return entries;
  };
  const put = storage.put.bind(storage);
  storage.put = async (entries) => {
    await put(entries);
    if ('a:request' in entries) {
      invalidate('ask');
      if (interrupt === 'ask-outage') {
        outage = true;
        interrupt = undefined;
      }
    }
    if (Object.keys(entries).some((k) => k.startsWith('l:'))) invalidate('saved');
  };
  const sockets: ReturnType<typeof socket>[] = [];
  const pings = new Map<ReturnType<typeof socket>, Date>();
  const wake = () =>
    new Room({ storage, getWebSockets: () => sockets, getWebSocketAutoResponseTimestamp: (s: ReturnType<typeof socket>) => pings.get(s) } as never, env);
  let room = wake();
  const say = (s: ReturnType<typeof socket>, m: ToRoom) => room.webSocketMessage(s, JSON.stringify(m));
  const join = async (user = editor, device?: string) => {
    const s = socket('tab' + sockets.length);
    sockets.push(s);
    await say(s, { t: 'hello', token: 'mh_' + user + '.' + 'a'.repeat(64), keys: true, ...(device ? { device: { id: device, name: 'Studio' } } : {}) });
    return s;
  };
  const a = await join(owner);
  assert.equal(a.messages.at(-1)?.t, 'state');
  return {
    a,
    sockets,
    pings,
    close: (s: ReturnType<typeof socket>) => room.webSocketClose(s),
    attach() {
      const s = socket('tab' + crypto.randomUUID());
      sockets.push(s);
      return s;
    },
    drop(s: ReturnType<typeof socket>) {
      sockets.splice(sockets.indexOf(s), 1);
    },
    say,
    join,
    storage,
    linked,
    wake() {
      room = wake();
    },
    pausePlan() {
      const entered = gate();
      const resume = gate();
      pause = () => {
        pause = undefined;
        entered.resolve();
        return resume.promise;
      };
      return { entered: entered.promise, resume: resume.resolve };
    },
    interrupt(at: string) {
      interrupt = at;
    },
    outage(value: boolean) {
      outage = value;
    },
    member(value: boolean) {
      member = value;
    },
    notice() {
      return room.fetch(new Request('https://room/member-left', { method: 'POST', body: JSON.stringify({ user: editor, org }) }));
    },
  };
}
