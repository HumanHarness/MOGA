// A person's own curve presets, kept with their account (ops/curve-preset-format.ts: what one is and how two lists merge;
// ops/curve-presets.ts: the copy on each computer, which works signed out and syncs when signed in).
//
//   GET /v1/me/curve-presets   every preset of theirs, the deleted ones marked, newest first          (signed in)
//   PUT /v1/me/curve-presets   { presets }: a computer's list; for each id the later copy is kept, and the answer is
//                              the whole list as GET gives it                                         (signed in)
// Kept in the person's own space (space-personal.ts, docs/decisions/hub.md#personal-spaces): D1 keeps none.
import { fail, json, type Env } from './base.ts';
import { whoIs } from './who.ts';
import { personalAsk } from './space.ts';
import { checkName, checkPresetEase, MAX_PRESETS, type MyCurvePreset } from '../ops/curve-preset-format.ts';

const ID = /^[A-Za-z0-9-]{8,64}$/;

/** The answer to a /v1/me/curve-presets request, or null for any other path. */
export async function curvePresetRoute(req: Request, env: Env, u: URL): Promise<Response | null> {
  if (u.pathname !== '/v1/me/curve-presets') return null;
  if (req.method !== 'GET' && req.method !== 'PUT') return fail(405, 'method not allowed');
  const who = await whoIs(req, env);
  if (!who) return fail(401, 'sign in first (hub_sign_in)');
  if (who.admin) return fail(400, 'MOGA keeps no curve presets');
  if (req.method === 'GET') return json({ presets: (await personalAsk(env, who.id, { op: 'presets' })).presets }, 200, 'no-store');
  let sent: MyCurvePreset[];
  try {
    const b = (await req.json()) as { presets?: unknown };
    if (!Array.isArray(b.presets) || b.presets.length > MAX_PRESETS * 4) throw new Error('presets is a list');
    sent = b.presets.map(checked);
  } catch (e) {
    return fail(400, (e as Error).message || 'not JSON');
  }
  // merged in one step of their space (space-personal.ts): two computers syncing at once both land
  const r = await personalAsk(env, who.id, { op: 'presets', sent });
  if (r.refused) return fail(413, `at most ${MAX_PRESETS} curve presets`);
  return json({ presets: r.presets }, 200, 'no-store');
}

/** One preset as a computer sent it, checked: a deletion needs only its id and time. */
function checked(v: unknown): MyCurvePreset {
  const p = (v ?? {}) as Record<string, unknown>;
  if (typeof p.id !== 'string' || !ID.test(p.id)) throw new Error('a curve preset has an id');
  if (typeof p.updated !== 'number' || !Number.isSafeInteger(p.updated) || p.updated < 0) throw new Error('a curve preset has updated (ms since 1970)');
  if (p.deleted === true) return { id: p.id, name: typeof p.name === 'string' ? p.name.slice(0, 60) : '', ease: 'linear', updated: p.updated, deleted: true };
  return { id: p.id, name: checkName(p.name), ease: checkPresetEase(p.ease), updated: p.updated };
}
