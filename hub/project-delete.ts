// Deleting a cloud project (hub/project-life.ts, docs/decisions/sync.md#delete): six steps, each safe to run again, in
// an order formal/delete/Delete.tla checks. The project's room starts it and keeps it going: once its record says
// deleting, the room's alarm carries on a deletion that stopped half way (Room.alarm), so no cron has to find it.
import { lifeOf, moveProject } from './project-life.ts';
import { setLife, spacesOf } from './room-meta.ts';
import { listAsk, release, unlink } from './space.ts';
import type { Env, Row } from './base.ts';

/** Lets a project's snapshots go: from its space, D1's rows, and their manifests in R2. */
export async function dropSnapshots(env: Env, owner: string, ids: string[]) {
  if (!ids.length) return;
  for (const s of ids) await unlink(env, owner, `s:${s}`);
  const marks = ids.map(() => '?').join(',');
  await env.DB.prepare(`DELETE FROM snapshots WHERE id IN (${marks})`)
    .bind(...ids)
    .run();
  await env.BLOBS.delete(ids.map((s) => `snapshots/${s}.json`));
}

/** Deletes project p (its id, owner, cover and life as projects.ts reads them), or carries on its deletion. Answers how
 * many snapshots went. */
export async function letGo(env: Env, p: Row): Promise<number> {
  const id = String(p.id);
  const life = moveProject(lifeOf(p), 'deleting', id);
  // 1. the room's record says deleting, in its turn: a message under way that read it live ends first, and from then a
  // hello, a link of its media and a public link all stop (room-meta.ts); its alarm will carry on from here
  const was = await setLife(env, id, 'deleting');
  if (was.error && was.meta?.life !== 'gone') throw new Error(was.error);
  // every space that may hold it: the one its record says, any a move cut off half way names (formal/move/Move.tla)
  const owners = [...new Set([String(p.owner), ...spacesOf(was.meta)])];
  // 2. its spaces stop listing and counting it (space-projects.ts)
  const t = new Date().toISOString();
  for (const owner of owners) await listAsk(env, owner, { op: 'project_set', id, set: { deleting: t } });
  // 3. the room: its copies told "deleted" and closed, its storage emptied (its public link and counts with it) but
  // for its record
  const r = await env.ROOMS!.get(env.ROOMS!.idFromName(id)).fetch(new Request('https://room/purge', { method: 'POST' }));
  if (!r.ok) throw new Error(`the room did not empty (${r.status}); deleting again carries on`);
  // 4. its spaces let go of it now (drop: not kept 30 days), and of its snapshots and its uploads' reservations
  const { results } = await env.DB.prepare(`SELECT id FROM snapshots WHERE project = ?`).bind(id).all<{ id: string }>();
  for (const owner of owners) {
    await dropSnapshots(
      env,
      owner,
      results.map((r) => r.id),
    );
    await unlink(env, owner, `r:${id}`, undefined, true);
    // its quota comes back now, and a chunk sent for a reservation is no longer held
    await release(env, owner, id);
  }
  if (p.cover) await env.BLOBS.delete(String(p.cover));
  // 5. the room's record says gone: it stays, so the room refuses everyone however long after
  moveProject(life, 'gone', id);
  const gone = await setLife(env, id, 'gone');
  if (gone.error) throw new Error(gone.error);
  // 6. its spaces forget it
  for (const owner of owners) await listAsk(env, owner, { op: 'project_drop', id });
  return results.length;
}

/** Carries on a project's deletion from its room's record alone (Room.alarm): what its space lists it with, if any. */
export async function resumeDeletion(env: Env, meta: { id: string; owner: string; life: string; also?: string[] }) {
  const listed = (await listAsk(env, meta.owner, { op: 'project', id: meta.id })).project;
  await letGo(env, { id: meta.id, owner: meta.owner, cover: listed?.cover ?? null, deleting_at: meta.life === 'live' ? null : (listed?.deleting ?? 'now') });
}
