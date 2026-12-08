// Carries what a Hub kept in D1 before rooms and spaces kept it (legacy.ts, docs/decisions/hub.md#carry-over) into
// every room and space still owed it, without waiting for anyone to ask: each project's room asked for its record, each
// person's space told to take theirs. Each takes it in its own turn and deletes D1's rows, so running this again, or
// at once from two places, takes nothing twice. Run by the daily cron and by MOGA right after a deploy:
//
//   POST /v1/admin/carry-over        carry what is still owed; answers what was carried and what is left   (MOGA)
import { fail, governs, json, type Env } from './base.ts';
import { dropLegacyProject, legacyOwed } from './legacy.ts';
import { metaOf } from './room-meta.ts';
import { carryAsk } from './space.ts';
import { whoIs } from './who.ts';

/** Carries everything owed, a page at a time (rounds: at most this many pages), and says how much. */
export async function carryAll(env: Env, rounds = 20): Promise<{ projects: number; people: number; left: { projects: number; people: number } }> {
  let projects = 0;
  let people = 0;
  for (let i = 0; i < rounds; i++) {
    const owed = await legacyOwed(env);
    if (!owed.projects.length && !owed.people.length) break;
    // a room asked for its record takes its project first (room-meta.ts MetaCore.carry); one that has a record took it
    // already, and D1's rows go (a carry cut off before it deleted them)
    for (const id of owed.projects) {
      if (await metaOf(env, id)) await dropLegacyProject(env, id);
      projects++;
    }
    for (const user of owed.people) {
      await carryAsk(env, user);
      people++;
    }
  }
  const left = await legacyOwed(env, 1_000);
  return { projects, people, left: { projects: left.projects.length, people: left.people.length } };
}

/** Answers POST /v1/admin/carry-over, or null for any other path. */
export async function carryRoute(req: Request, env: Env, u: URL): Promise<Response | null> {
  if (u.pathname !== '/v1/admin/carry-over') return null;
  if (req.method !== 'POST') return fail(405, 'method not allowed');
  const who = await whoIs(req, env);
  if (!who || !governs(who)) return fail(403, 'only MOGA carries the old data over');
  return json(await carryAll(env), 200, 'no-store');
}
