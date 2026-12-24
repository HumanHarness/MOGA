// The Hub's own edits to a room (Room POST /apply, room.ts): what an operation the signed-in MCP server ran for a person
// changed (mcp-projects.ts), applied as one more copy's change. The copy is one of its own for one change: it joins as
// any copy does (the project live and theirs to edit), changes, and is gone, so it takes no device's place.
import { FORMAT, type Made } from '../core/format-version.ts';
import type { Who } from './base.ts';
import type { Applied, Change, FromRoom, Origin, ToRoom } from '../core/sync-patch.ts';

const READS = { projectFiles: true, projectSources: true, reads: FORMAT };

type Out = { to: string; msg: FromRoom };

/** Changes the Hub made for a signed-in person: who, what, and where they came from (Origin). */
export type Applying = { who: Who; changes: Change[]; from?: Origin; made?: Made };
/** What the room did with them: the revision it is at, how many found what they change gone; or why not. */
export type Applies = { rev: number; dropped: number } | { error: string };

/** Applies them in `core`; what to send every copy, and what the room did. online: whether a device has a copy in the room
 * (the room's own sockets), so the leases its holders keep are judged as on any message (RoomCore receive). */
export async function applyFor<O extends Out>(
  core: { receive(copy: string, who: Who, m: ToRoom, online?: (device: string) => boolean): Promise<O[]>; view(): Promise<{ rev: number }> },
  { who, changes, from, made }: Applying,
  online?: (device: string) => boolean,
): Promise<{ out: O[]; said: Applies }> {
  const copy = `hub-${crypto.randomUUID()}`;
  const no = (out: O[]) => out.find((o) => o.msg.t === 'error')?.msg as { error: string } | undefined;
  const hello = no(await core.receive(copy, who, { t: 'hello', ...READS }, online));
  if (hello) return { out: [], said: { error: hello.error } };
  const out = await core.receive(copy, who, { t: 'change', ...READS, seq: 1, changes, ...(from ? { from } : {}), ...(made ? { made } : {}) }, online);
  const refused = no(out);
  // the project went to another format since this was measured (sync.md#formats): nothing of it is in
  if (out.some((o) => o.msg.t === 'state')) return { out: [], said: { error: 'the project was converted meanwhile; run it again' } };
  if (refused) return { out: [], said: { error: refused.error } };
  const applied = out.find((o) => o.msg.t === 'applied')?.msg as Applied | undefined;
  return { out: out.filter((o) => o.to === 'all'), said: { rev: applied?.rev ?? (await core.view()).rev, dropped: applied?.dropped ?? 0 } };
}
