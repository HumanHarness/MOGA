// Taking packages down on MOGA Hub (worker.ts routes them): a version yanked, a whole package unlisted, relisted or
// deleted with its files. Its publisher (or an organization's member) may, and so may MOGA, whose take-downs the audit
// trail keeps with the person who did them (audit.ts).
import { fail, json, now, type Env, type Who } from './base.ts';
import { audit } from './audit.ts';
import { thumbFile } from '../ops/thumb-file.ts';
import { itemPreviewKeys } from './items.ts';
import { syncPackages } from './space.ts';
import { STAGE_FORMAT } from './stage.ts';
import { refreshLatest } from './versions.ts';
import { may } from './who.ts';

export async function yank(env: Env, req: Request, who: Who, name: string, version: string): Promise<Response> {
  const p = await env.DB.prepare(`SELECT owner FROM packages WHERE name = ?`).bind(name).first<{ owner: string | null }>();
  if (p && !may(who, p.owner)) return fail(403, `${name} belongs to someone else`);
  const body = (await req.json().catch(() => ({}))) as { reason?: string };
  const reason = String(body.reason ?? '').slice(0, 500);
  const v = await env.DB.prepare(`SELECT version FROM versions WHERE name = ? AND version = ?`).bind(name, version).first();
  if (!v) return fail(404, `no version ${name}@${version}`);
  await env.DB.prepare(`UPDATE versions SET state = 'yanked', reason = ? WHERE name = ? AND version = ?`)
    .bind(reason || null, name, version)
    .run();
  const latest = await refreshLatest(env, name);
  await syncPackages(env, p?.owner);
  if (who.admin) await audit(env, who, 'yank', `${name}@${version}`, reason ? { reason } : undefined);
  return json({ name, version, state: 'yanked', latest }, 200, 'no-store');
}

/** Only a package's publisher (or MOGA) may unlist, relist or delete it. */
export async function owned(env: Env, who: Who, name: string): Promise<Response | null> {
  const p = await env.DB.prepare(`SELECT owner FROM packages WHERE name = ?`).bind(name).first<{ owner: string | null }>();
  if (!p) return fail(404, `no package ${name}`);
  if (!may(who, p.owner)) return fail(403, `${name} belongs to someone else`);
  return null;
}

export async function setListed(env: Env, who: Who, name: string, listed: boolean): Promise<Response> {
  const no = await owned(env, who, name);
  if (no) return no;
  await env.DB.prepare(`UPDATE packages SET listed = ?, updated_at = ? WHERE name = ?`)
    .bind(listed ? 1 : 0, now(), name)
    .run();
  if (who.admin) await audit(env, who, listed ? 'relist' : 'unlist', name);
  return json({ name, listed }, 200, 'no-store');
}

/** Deletes a package: its rows, its files and covers. Projects that imported it keep their copies. */
export async function remove(env: Env, who: Who, name: string): Promise<Response> {
  const no = await owned(env, who, name);
  if (no) return no;
  const { results } = await env.DB.prepare(`SELECT hash, previews, items FROM versions WHERE name = ?`)
    .bind(name)
    .all<{ hash: string; previews: string | null; items: string | null }>();
  const c = await env.DB.prepare(`SELECT cover, cover_thumb, owner FROM packages WHERE name = ?`)
    .bind(name)
    .first<{ cover: string | null; cover_thumb: string | null; owner: string | null }>();
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM versions WHERE name = ?`).bind(name),
    env.DB.prepare(`DELETE FROM imports WHERE name = ?`).bind(name),
    env.DB.prepare(`DELETE FROM downloads WHERE name = ?`).bind(name),
    env.DB.prepare(`DELETE FROM module_loads WHERE name = ?`).bind(name),
    // favorites stay on each person's list, marked deleted, so a package that later takes the name is not kept by them
    env.DB.prepare(`UPDATE favorites SET deleted_at = ? WHERE name = ? AND deleted_at IS NULL`).bind(now(), name),
    env.DB.prepare(`DELETE FROM package_tags WHERE name = ?`).bind(name),
    env.DB.prepare(`DELETE FROM packages WHERE name = ?`).bind(name),
    // its media's chunks, unless another package has the same content; a sweep deletes the ones nothing uses
    env.DB.prepare(`DELETE FROM package_chunks WHERE package NOT IN (SELECT hash FROM versions)`),
  ]);
  const keys = results.flatMap((v) => [
    `blobs/${v.hash}.mogapkg`,
    // previews kept under every format so far
    ...Array.from({ length: STAGE_FORMAT }, (_, k) => `stage/${k + 1}/${v.hash}.json`),
    ...(JSON.parse(v.previews ?? '[]') as string[]).map((f) => `previews/${v.hash}/${f}`),
    // thumbnails, also those of covers replaced since (no longer listed, still kept)
    ...['light', 'dark'].map((theme) => `previews/${v.hash}/${thumbFile(theme)}`),
    ...itemPreviewKeys(v.hash, v.items),
  ]);
  if (c?.cover) keys.push(c.cover);
  if (c?.cover_thumb) keys.push(c.cover_thumb);
  if (keys.length) await env.BLOBS.delete(keys);
  await syncPackages(env, c?.owner);
  if (who.admin) await audit(env, who, 'delete', name, { versions: results.length });
  return json({ name, deleted: true, versions: results.length }, 200, 'no-store');
}
