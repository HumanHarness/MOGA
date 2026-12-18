// A person's own curve presets (我的预设 in the Studio's curve area): eases they keep to use again in any project, on
// this computer first (curve-presets.json in the MOGA home), so they work signed out; signed in to MOGA Hub they go
// with the account (hub/curve-presets.ts), so another computer signed in to the same account has them too.
//
// Each preset has an id made here, a name, its ease (one a keyframe takes as it is: a speed curve [x1, y1, x2, y2],
// "linear", a spring by feel { bounce, dur }, a spring { stiffness, damping }, or a named curve such as "outBack(1.7)";
// never a token, which only means something in its project) and when it last changed. Deleting keeps a mark (deleted)
// so the deletion reaches the account too. Syncing sends every preset to the Hub, which keeps the newer of its copy and
// this one for each id and answers with the whole list; this computer then keeps that (`merge`, the same rule both
// ways). A preset synced to one account is not shown to another signed in after it: it is that account's.
import fs from 'node:fs';
import path from 'node:path';
import { checkName, checkPresetEase, MAX_PRESETS, merge, type MyCurvePreset } from './curve-preset-format.ts';
import { call, session } from './hub.ts';
import { authed } from './hub-session.ts';
import { home } from './projects.ts';
import { writeFileAtomic } from './write-atomic.ts';

type Store = { presets: MyCurvePreset[] };

const file = () => path.join(home(), 'curve-presets.json');
function load(): Store {
  try {
    const s = JSON.parse(fs.readFileSync(file(), 'utf8')) as Store;
    return { presets: Array.isArray(s.presets) ? s.presets : [] };
  } catch {
    return { presets: [] };
  }
}
function save(s: Store) {
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  writeFileAtomic(file(), JSON.stringify(s, null, 2));
}

/** The ones a list shows: not deleted, and the account's when someone is signed in. */
const shown = (ps: readonly MyCurvePreset[], account: string | undefined) => ps.filter((p) => !p.deleted && (!account || !p.account || p.account === account));
const strip = ({ account: _a, ...p }: MyCurvePreset) => p;
const answer = (ps: readonly MyCurvePreset[], account: string | undefined, synced: boolean, error?: string) => ({
  presets: shown(ps, account).map(strip),
  synced,
  ...(error ? { error } : {}),
});

/** Sends this computer's presets to the account signed in and keeps what the Hub answers; signed out, nothing. */
async function sync(): Promise<{ synced: boolean; error?: string }> {
  const s = session();
  if (!s) return { synced: false };
  const mine = load().presets.filter((p) => !p.account || p.account === s.user.id);
  try {
    const r = await call<{ presets: MyCurvePreset[] }>('/v1/me/curve-presets', {
      method: 'PUT',
      headers: { ...authed(), 'content-type': 'application/json' },
      body: JSON.stringify({ presets: mine.map(strip) }),
    });
    const theirs = r.presets.map((p) => ({ ...p, account: s.user.id }));
    // read again: a preset saved while the request was out stays
    save({
      presets: merge(
        load().presets.filter((p) => !p.account || p.account === s.user.id),
        theirs,
      ).map((p) => ({ ...p, account: s.user.id })),
    });
    return { synced: true };
  } catch (e) {
    return { synced: false, error: (e as Error).message };
  }
}

/** The presets kept, newest first, after syncing with the account when someone is signed in (offline: this computer's). */
export async function listPresets() {
  const r = await sync();
  return answer(load().presets, session()?.user.id, r.synced, r.error);
}

/** Keeps a new preset (or renames and changes one, by id); then syncs. */
export async function savePreset(i: { name: string; ease: unknown; id?: string }) {
  const name = checkName(i.name);
  const ease = checkPresetEase(i.ease);
  const s = load();
  const account = session()?.user.id;
  if (!i.id && shown(s.presets, account).length >= MAX_PRESETS) throw new Error(`at most ${MAX_PRESETS} curve presets: delete one first`);
  const was = i.id ? s.presets.find((p) => p.id === i.id && !p.deleted) : undefined;
  if (i.id && !was) throw new Error(`no curve preset ${i.id}`);
  const p: MyCurvePreset = {
    id: was?.id ?? crypto.randomUUID(),
    name,
    ease,
    // later than every preset kept, so the one saved last lists first even when two are saved in the same millisecond
    updated: Math.max(Date.now(), ...s.presets.map((x) => x.updated + 1)),
    ...(was?.account ? { account: was.account } : {}),
  };
  save({ presets: merge(s.presets, [p]) });
  const r = await sync();
  return { preset: strip(p), ...answer(load().presets, account, r.synced, r.error) };
}

/** Deletes a preset (here and, once synced, on the account). */
export async function deletePreset(id: string) {
  const s = load();
  const was = s.presets.find((p) => p.id === id && !p.deleted);
  if (!was) throw new Error(`no curve preset ${id}`);
  save({ presets: merge(s.presets, [{ ...was, deleted: true, updated: Math.max(Date.now(), was.updated + 1) }]) });
  const r = await sync();
  return { deleted: id, ...answer(load().presets, session()?.user.id, r.synced, r.error) };
}

/** Discovery is read-only. It must never start an account sync. */
export function localCurves() {
  return shown(load().presets, session()?.user.id).map(strip);
}
