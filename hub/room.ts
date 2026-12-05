// Live sync's room (docs/decisions/sync.md#room): one per project with live sync on, a Durable Object on the Hub.
// Every copy of the project (a browser tab, the desktop app, a local agent) holds a WebSocket to it and sends what it
// changed (core/sync-patch.ts); the room applies each change in the order it arrives, raises the revision, and sends
// what it applied to every copy, the sender included (its answer). Two changes to one property: the later wins.
//
//   copy → room   { t: 'hello', token, rev? }        join, signed in as the project's owner
//                 { t: 'change', seq, changes }       what this copy changed, numbered by it
//                 { t: 'resync' }                     send me the whole project again (a revision went missing)
//   room → copy   { t: 'state', you, rev, files }      the whole project (on hello and resync)
//                 { t: 'applied', rev, by, seq, changes }   one change applied (by: the copy it came from)
//                 { t: 'error', error }
//
// RoomCore is the room without Cloudflare (tests drive it); Room is the Durable Object around it.
import { applyAll, type Change, type Files, type FromRoom, type Origin, type ToRoom } from '../core/sync-patch.ts';

export type { FromRoom, ToRoom };
import { whoIs, type Env, type Who } from './base.ts';

/** Where a room keeps the project between wake-ups: its revision, owner and files. */
export interface RoomStore {
  load(): Promise<{ rev: number; owner: string | null; files: Files }>;
  /** Keeps the new revision and the files that changed (undefined: removed). */
  save(rev: number, owner: string | null, files: Record<string, unknown>): Promise<void>;
}

/** A message at most this long (a whole project can be sent at once when a copy starts the room). */
export const MAX_MESSAGE = 8 * 1024 * 1024;
/** A path the room keeps: relative, inside the project, no `..`. */
const PATH = /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[^\0]{1,300}$/;

export class RoomCore {
  private loaded: Promise<void> | null = null;
  private rev = 0;
  private owner: string | null = null;
  private files: Files = {};
  private store: RoomStore;
  constructor(store: RoomStore) {
    this.store = store;
  }

  private load() {
    return (this.loaded ??= this.store.load().then((s) => {
      this.rev = s.rev;
      this.owner = s.owner;
      this.files = s.files;
    }));
  }

  /** A copy said something; answers what to send and to whom ('all', or a copy's id). `who` is who the copy signed in
   * as when it said hello (the Durable Object keeps it with the socket, so it outlives the room's sleep). */
  async receive(copy: string, who: Who | null, m: ToRoom): Promise<{ to: string; msg: FromRoom }[]> {
    await this.load();
    const back = (msg: FromRoom) => [{ to: copy, msg }];
    if (m.t === 'hello') {
      if (!who) return back({ t: 'error', error: 'sign in to MOGA Hub to sync this project' });
      if (this.owner && this.owner !== who.id && !who.admin) return back({ t: 'error', error: 'this project is not yours' });
      if (!this.owner) {
        this.owner = who.id;
        await this.store.save(this.rev, this.owner, {});
      }
      return back(this.state(copy));
    }
    if (!who || (who.id !== this.owner && !who.admin)) return back({ t: 'error', error: 'say hello first' });
    if (m.t === 'resync') return back(this.state(copy));
    if (m.t === 'change') {
      if (!Array.isArray(m.changes) || !m.changes.every(valid)) return back({ t: 'error', error: 'a change is not one this room takes' });
      const applied = applyAll(this.files, m.changes);
      this.rev++;
      const touched = new Set(applied.map((c) => c.file));
      await this.store.save(this.rev, this.owner, Object.fromEntries([...touched].map((f) => [f, this.files[f]])));
      // where it came from is passed on as the copy said it, for the other copies' histories; the room keeps none of it
      const from = origin(m.from);
      return [{ to: 'all', msg: { t: 'applied', rev: this.rev, by: copy, seq: m.seq, changes: applied, ...(from ? { from } : {}) } }];
    }
    return back({ t: 'error', error: 'unknown message' });
  }

  private state(copy: string): FromRoom {
    return { t: 'state', you: copy, rev: this.rev, files: this.files };
  }
}

/** A change's origin as a copy sent it, when it has the shape of one (at most 50 commits). */
function origin(v: unknown): Origin | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Origin;
  if (!o.device || typeof o.device.id !== 'string' || typeof o.device.name !== 'string' || !Array.isArray(o.commits)) return undefined;
  const commits = o.commits
    .filter((c) => c && typeof c.op === 'string' && typeof c.message === 'string' && c.author && (c.author.kind === 'agent' || c.author.kind === 'person'))
    .slice(-50);
  return { device: { id: o.device.id.slice(0, 64), name: o.device.name.slice(0, 80) }, commits };
}

function valid(c: unknown): c is Change {
  if (!c || typeof c !== 'object') return false;
  const x = c as Record<string, unknown>;
  if (typeof x.file !== 'string' || !PATH.test(x.file)) return false;
  if (!Array.isArray(x.path) || !x.path.every((s) => typeof s === 'string')) return false;
  return 'value' in x || x.del === true || (Array.isArray(x.order) && x.order.every((s) => typeof s === 'string'));
}

// What a Durable Object is given, as far as the room uses it (Cloudflare's own types are not a dependency here).
type Socket = {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  serializeAttachment(v: unknown): void;
  deserializeAttachment(): unknown;
};
type DOState = {
  acceptWebSocket(ws: Socket): void;
  getWebSockets(): Socket[];
  storage: {
    get<T>(key: string): Promise<T | undefined>;
    list<T>(o: { prefix: string }): Promise<Map<string, T>>;
    put(entries: Record<string, unknown>): Promise<void>;
    delete(keys: string[]): Promise<number>;
  };
};
declare const WebSocketPair: { new (): [Socket, Socket] };

/** The room as Cloudflare runs it: WebSockets the runtime may hibernate between messages, the project in the Durable
 * Object's own storage (`rev`, `owner`, and `f:<path>` per file). */
export class Room {
  private core: RoomCore;
  private state: DOState;
  private env: Env;

  constructor(state: DOState, env: Env) {
    this.state = state;
    this.env = env;
    const s = state.storage;
    this.core = new RoomCore({
      async load() {
        const files: Files = {};
        for (const [k, v] of await s.list<unknown>({ prefix: 'f:' })) files[k.slice(2)] = v;
        return { rev: (await s.get<number>('rev')) ?? 0, owner: (await s.get<string>('owner')) ?? null, files };
      },
      async save(rev, owner, files) {
        const gone = Object.keys(files).filter((f) => files[f] === undefined);
        await s.put({
          rev,
          ...(owner ? { owner } : {}),
          ...Object.fromEntries(
            Object.entries(files)
              .filter(([, v]) => v !== undefined)
              .map(([f, v]) => [`f:${f}`, v]),
          ),
        });
        if (gone.length) await s.delete(gone.map((f) => `f:${f}`));
      },
    });
  }

  async fetch(req: Request): Promise<Response> {
    if (req.headers.get('upgrade')?.toLowerCase() !== 'websocket') return new Response('expected a WebSocket', { status: 426 });
    const [client, server] = new WebSocketPair();
    this.state.acceptWebSocket(server);
    server.serializeAttachment({ id: crypto.randomUUID(), who: null });
    return new Response(null, { status: 101, webSocket: client } as ResponseInit);
  }

  async webSocketMessage(ws: Socket, data: string | ArrayBuffer) {
    const a = ws.deserializeAttachment() as { id: string; who: Who | null };
    let m: ToRoom;
    try {
      const text = typeof data === 'string' ? data : new TextDecoder().decode(data);
      if (text.length > MAX_MESSAGE) throw new Error('too long');
      m = JSON.parse(text) as ToRoom;
    } catch {
      return ws.send(JSON.stringify({ t: 'error', error: 'not a message this room reads' } satisfies FromRoom));
    }
    if (m.t === 'hello') {
      a.who = m.token ? await whoIs(new Request('https://room/', { headers: { authorization: `Bearer ${m.token}` } }), this.env) : null;
      ws.serializeAttachment(a);
    }
    const out = await this.core.receive(a.id, a.who, m);
    // a copy the room turned away hears nothing more of the project
    if (m.t === 'hello' && out.some((o) => o.msg.t === 'error')) {
      a.who = null;
      ws.serializeAttachment(a);
    }
    for (const { to, msg } of out) {
      const text = JSON.stringify(msg);
      if (to !== 'all') ws.send(text);
      else
        for (const s of this.state.getWebSockets()) {
          // only copies that joined hear the project's changes
          if ((s.deserializeAttachment() as { who: Who | null }).who) s.send(text);
        }
    }
  }

  webSocketClose(ws: Socket) {
    ws.close();
  }
}
