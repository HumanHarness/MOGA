import type { FromRoom } from '../core/sync-patch.ts';
import { sameSender, type Attachment, type RoomAccess, type Socket } from './room-access.ts';
import { alive } from './plans.ts';
import { fits } from './room-seat.ts';
import { COPY_BUSY } from '../ops/sync-kinds.ts';

// What a Durable Object is given, as far as the room uses it (Cloudflare's own types are not a dependency here).
export type DOState = {
  /** the room's Durable Object id: a public link names the room by it */
  id?: { toString(): string };
  acceptWebSocket(ws: Socket): void;
  getWebSockets(): Socket[];
  /** Cloudflare's answer to a ping without waking the room, and when it last gave it (Workers runtime only). */
  setWebSocketAutoResponse?(pair: unknown): void;
  getWebSocketAutoResponseTimestamp?(ws: Socket): Date | null;
  storage: {
    get<T>(key: string): Promise<T | undefined>;
    list<T>(o: { prefix: string; start?: string }): Promise<Map<string, T>>;
    put(entries: Record<string, unknown>): Promise<void>;
    delete(keys: string[]): Promise<number>;
    deleteAll(): Promise<void>;
    setAlarm(t: number): Promise<void>;
  };
};

export async function recoverSenders(restored: Socket[], separate: (copy: string, who: string) => Promise<void>) {
  const groups = new Map<string, { ws: Socket; a: Attachment }[]>();
  for (const ws of restored) {
    const a = ws.deserializeAttachment() as Attachment | null;
    if (!a?.who || !a.copy || a.departed || a.view) continue;
    const key = JSON.stringify([a.who.id, a.copy]);
    const group = groups.get(key) ?? [];
    group.push({ ws, a });
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    const first = group[0]!.a;
    if (group.every(({ a }) => a === first || sameSender(first, a))) continue;
    await separate(first.copy!, first.who!.id);
    for (const { ws, a } of group) {
      ws.serializeAttachment({ ...a, who: null, departed: true });
      try {
        ws.send(JSON.stringify(COPY_BUSY));
      } catch {
        // Already closing.
      }
      try {
        ws.close(4409, 'copy busy');
      } catch {
        // Still revoke every other socket in the group.
      }
    }
  }
}

/** The copies editing now, each with its socket; one heard from too long ago (a crashed tab) is closed here. */
export function editing(state: DOState): (Attachment & { ws: Socket })[] {
  const out: (Attachment & { ws: Socket })[] = [];
  for (const ws of state.getWebSockets()) {
    const x = ws.deserializeAttachment() as Attachment;
    if (!x.who) continue;
    const pinged = state.getWebSocketAutoResponseTimestamp?.(ws)?.getTime() ?? 0;
    if (alive(Math.max(x.seen ?? x.joined ?? Date.now(), pinged))) out.push({ ...x, ws });
    else {
      ws.serializeAttachment({ ...x, who: null, departed: true });
      ws.close(4408, 'silent too long');
    }
  }
  return out;
}

/** Makes a copy a reader, its device past the plan's limit after a downgrade, or taken over by its own sign-in from
 * another network (moved): it keeps hearing the project and takes notes, and changes nothing else (readOnly). */
export function demote(ws: Socket, a: Attachment, limit: number, moved = false) {
  a.read = true;
  a.moved = moved;
  ws.serializeAttachment(a);
  ws.send(JSON.stringify({ t: 'read', limit, ...(moved ? { moved: true as const } : {}) } satisfies FromRoom));
}

/** A device's place freed (a copy closed): the reader that joined first edits again, when the plan has room for it. */
export async function promote(state: DOState, access: RoomAccess, readLimit: () => Promise<number | null>) {
  const readers = editing(state)
    .filter((x) => x.read)
    .sort((x, y) => (x.joined ?? 0) - (y.joined ?? 0));
  if (!readers.length) return;
  const limit = await readLimit();
  for (const r of readers) {
    if (!(await access.admitted(r.ws, r.ws.deserializeAttachment() as Attachment))) continue;
    if (
      !fits(
        editing(state).filter((o) => o.ws !== r.ws),
        r,
        limit,
      )
    )
      continue;
    const { ws, ...a } = r;
    ws.serializeAttachment({ ...a, read: false, moved: false, checked: Date.now() });
    ws.send(JSON.stringify({ t: 'read', limit: null } satisfies FromRoom));
  }
}
