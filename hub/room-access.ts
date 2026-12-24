// A connection may stay open longer than a person's membership (DP17). Check both directions,
// including a passive copy that only ever hears the other members.
import type { FromRoom, ProjectSupport } from '../core/sync-patch.ts';
import { ACCESS_ENDED, COPY_BUSY } from '../ops/sync-kinds.ts';
export { ACCESS_ENDED };
import type { SharePart } from '../ops/package-format.ts';
import type { Env, Who } from './base.ts';
import type { MetaCore } from './room-meta.ts';
import { may } from './who.ts';
import { remainsMember } from './workos.ts';

/** A public link's viewer on a socket: its token, the parts its link shows, when it was last checked (ms). */
export type Viewer = { token: string; include: SharePart[]; checked: number };

export type Socket = {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  serializeAttachment(v: unknown): void;
  deserializeAttachment(): unknown;
};

/** Whether a signed-in copy of a device has one of these sockets: whether the device is here (what a lease is checked
 * against, room-asks.ts). */
export const hereIn = (sockets: () => Socket[]) => (device: string) =>
  sockets().some((s) => ((x: Attachment) => !!x.who && x.device === device)(s.deserializeAttachment() as Attachment));

/** A socket's own record: who and which device it is, its copy, whether it reads keyframes per prop, a viewer's link;
 * when it joined and was last heard from (a ping answered by Cloudflare counts too), and when its plan was last read. */
export type Attachment = ProjectSupport & {
  id: string;
  who: Who | null;
  device: string | null;
  /** the device as the plan counts it: its sign-in's session (one per sign-in, so a client cannot say it is another
   * device), its fingerprint and the network it came from (so one sign-in copied to another machine is another device);
   * else the device it said (the admin token's) */
  seat?: string | null;
  /** the network the socket came from (Cloudflare's CF-Connecting-IP: an IPv4 address, an IPv6 /64) and the fingerprint
   * its hello said (ops/device.ts) */
  net?: string;
  fp?: string;
  copy?: string | null;
  /** the process its hello named (a chat ask's lease ends with the process that took it: room-asks.ts) */
  proc?: string;
  /** Older Workers truncated longer ids to 64 characters. */
  fullProc?: true;
  /** its hello named no process at all (sameSender) */ unnamed?: boolean;
  keys?: boolean;
  /** reads birth stamps (BORN); a copy from before gets none */ born?: boolean;
  view?: Viewer;
  joined?: number;
  seen?: number;
  checked?: number;
  /** past the plan's limit: it only views the project and changes nothing, notes included (readOnly) */
  read?: boolean;
  /** a reader because the same sign-in took it over from another network (room-seat.ts takenOver), not the plan */
  moved?: boolean;
  /** Access ended, or the room closed it as silent too long: its close still clears presence, frees the seat and starts
   * the time away of the leases its device holds. */
  departed?: boolean;
};

// A room orders its turns. Share reads across copies of one person only within the same
// turn, never across messages. A missed close notice must not grant a further edit or update.
export class RoomAccess {
  private env: Env;
  private meta: MetaCore;
  private checks = new Map<string, Promise<boolean>>();

  constructor(env: Env, meta: MetaCore) {
    this.env = env;
    this.meta = meta;
  }
  begin() {
    this.checks.clear();
  }
  async allowed(who: Who) {
    if (who.admin || !this.env.SPACES) return true;
    const owner = (await this.meta.get())?.owner;
    if (!owner || !may(who, owner)) return false;
    if (owner === who.id) return true;
    if (!owner.startsWith('org_')) return false;
    return this.member(owner, who.id);
  }
  async member(owner: string, user: string) {
    if (!this.env.SPACES) return true;
    const key = owner + '/' + user;
    let check = this.checks.get(key);
    if (!check) {
      check = remainsMember(this.env, owner, user);
      this.checks.set(key, check);
    }
    return check;
  }
  async removed(sockets: Socket[], org: string, user: string) {
    if ((await this.meta.get())?.owner !== org) return;
    for (const ws of sockets) {
      const a = ws.deserializeAttachment() as Attachment;
      // A delayed notice may follow a fresh invitation. Check today's access first.
      if (a.who?.id === user) await this.admitted(ws, a);
    }
  }
  private withdraw(ws: Socket, a: Attachment, retry: boolean) {
    const message: FromRoom = retry ? { t: 'error', error: 'the room could not verify membership', code: 'retry' } : ACCESS_ENDED;
    ws.serializeAttachment({ ...a, who: null, departed: true });
    try {
      ws.send(JSON.stringify(message));
    } catch {
      // A socket may already be closing.
    }
    try {
      ws.close(retry ? 1011 : 4403, message.error);
    } catch {
      // Continue with the other copies.
    }
  }
  async admitted(ws: Socket, a: Attachment) {
    if (!a.who) return false;
    const admitted = await this.allowed(a.who).catch(() => null);
    if (admitted) return true;
    // Withhold data either way, but let a temporary outage follow the normal reconnect path.
    this.withdraw(ws, a, admitted === null);
    return false;
  }
}

// The same proc can reconnect before its old socket closes. A different
// process could mistake the first one's applied (by, seq) for its own.
// Check before joining, taking a seat or fencing the current process.
// A hello that names no process is from a client whose copy id lives only in its process (0.3.0, a web tab of then), so
// the same id is the same process: its link dropped where the room did not hear it, and it is back (#2642).
export function sameSender(a: Attachment, b: Attachment) {
  if (a.unnamed && b.unnamed) return true;
  return !!a.proc && a.proc === b.proc && (a.proc.length < 64 || (a.proc.length === 64 && a.fullProc && b.fullProc));
}

export function competingSender(ws: Socket, a: Attachment, copy: unknown, sockets: Attachment[]) {
  if (!a.who || typeof copy !== 'string') return false;
  const busy = sockets.some((x) => {
    // Without two process ids even a reconnect must wait for the old
    // socket to leave. Two legacy senders could otherwise share a seq.
    return !sameSender(a, x) && x.id !== a.id && !x.departed && x.who?.id === a.who?.id && x.copy === copy;
  });
  if (!busy) return false;
  ws.serializeAttachment({ ...a, who: null, copy: null });
  ws.send(JSON.stringify(COPY_BUSY satisfies FromRoom));
  return true;
}
