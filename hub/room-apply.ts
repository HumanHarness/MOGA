// The Hub's own edits to a room (Room POST /apply, room.ts): what an operation the signed-in MCP server ran for a person
// changed (mcp-projects.ts), applied as one more copy's change. The copy is one of its own for one change: it joins as
// any copy does (the project live and theirs to edit), changes, and is gone, so it takes no device's place.
import type { Who } from './base.ts';
import type { Applied, Change, FromRoom, Origin, ToRoom } from '../core/sync-patch.ts';

type Out = { to: string; msg: FromRoom };

/** Changes the Hub made for a signed-in person: who, what, and where they came from (Origin). */
export type Applying = { who: Who; changes: Change[]; from?: Origin };
/** What the room did with them: the revision it is at, how many found what they change gone; or why not. */
export type Applies = { rev: number; dropped: number } | { error: string };

/** Applies them in `core`; what to send every copy, and what the room did. */
export async function applyFor<O extends Out>(
  core: { receive(copy: string, who: Who, m: ToRoom): Promise<O[]>; view(): Promise<{ rev: number }> },
  { who, changes, from }: Applying,
): Promise<{ out: O[]; said: Applies }> {
  const copy = `hub-${crypto.randomUUID()}`;
  const no = (out: O[]) => out.find((o) => o.msg.t === 'error')?.msg as { error: string } | undefined;
  const hello = no(await core.receive(copy, who, { t: 'hello', projectFiles: true, projectSources: true }));
  if (hello) return { out: [], said: { error: hello.error } };
  const out = await core.receive(copy, who, { t: 'change', projectFiles: true, projectSources: true, seq: 1, changes, ...(from ? { from } : {}) });
  const refused = no(out);
  if (refused) return { out: [], said: { error: refused.error } };
  const applied = out.find((o) => o.msg.t === 'applied')?.msg as Applied | undefined;
  return { out: out.filter((o) => o.to === 'all'), said: { rev: applied?.rev ?? (await core.view()).rev, dropped: applied?.dropped ?? 0 } };
}
