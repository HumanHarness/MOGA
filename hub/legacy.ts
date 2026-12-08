// What a Hub kept in D1 before its projects, public links, saves and personal data moved into rooms and spaces
// (migrations 0025 to 0029, docs/decisions/hub.md#carry-over): kept in legacy_* tables until each room and space takes
// its own part, the first time it is asked, and then deleted here. A room takes its project (its record and saves, its
// public link, its line in its space's list, its saves' and media's chunks held in that space) in its turn, the record
// last (room-meta.ts MetaCore.carry); a person's space takes their profile, storage setting, favorites and curve presets
// in its turn (space.ts SpaceHost). The daily cron and POST /v1/admin/carry-over ask every room and space still owed,
// so nothing waits for its owner to come back. formal/carry/Carry.tla checks it.
//
// legacy_links stays: an old public link's URL (sh_<22 letters>) names no room, and it is the one index that finds it.
import type { Env } from './base.ts';
import { chunkSizes } from './ledger.ts';

/** An old public link: sh_ and its secret, with no room in it. */
export const LEGACY_LINK = /^sh_([a-z2-7]{22})$/;

/** A chunk a scope uses, with its size (space.ts Item). */
type Item = { hash: string; size: number };

export type LegacyShare = {
  token: string;
  created_by: string;
  allow_copy: number;
  allow_download: number;
  start: string | null;
  include: string;
  taken_down: string | null;
  views: number;
  created_at: string;
  updated_at: string;
};
export type LegacySnap = { id: string; size: number; files: number; public: number; created_at: string };
export type LegacyProject = {
  id: string;
  owner: string;
  name: string;
  latest: string | null;
  size: number;
  cover: string | null;
  created_at: string;
  updated_at: string;
  deleting_at: string | null;
  snaps: LegacySnap[];
  share: LegacyShare | null;
  /** the chunks each save and the room use, as D1 knew them (for a space never built since they moved) */
  scopes: Record<string, Item[]>;
};

/** A project kept in D1 before it moved into its room; null when there is none (or it was taken). */
export async function legacyProject(env: Env, id: string): Promise<LegacyProject | null> {
  if (!env.DB) return null;
  const p = await env.DB.prepare(`SELECT id, owner, name, latest, size, cover, created_at, updated_at, deleting_at FROM legacy_projects WHERE id = ?`)
    .bind(id)
    .first<Omit<LegacyProject, 'snaps' | 'share' | 'scopes'>>();
  if (!p) return null;
  const snaps = (
    await env.DB.prepare(`SELECT id, size, files, public, created_at FROM legacy_snapshots WHERE project = ? ORDER BY created_at DESC, id DESC`)
      .bind(id)
      .all<LegacySnap>()
  ).results;
  const share = await env.DB.prepare(
    `SELECT token, created_by, allow_copy, allow_download, start, include, taken_down, views, created_at, updated_at FROM legacy_shares WHERE project = ?`,
  )
    .bind(id)
    .first<LegacyShare>();
  const rows = (
    await env.DB.prepare(
      `SELECT 's:' || snapshot AS scope, hash FROM legacy_snapshot_chunks WHERE snapshot IN (SELECT id FROM legacy_snapshots WHERE project = ?)
       UNION ALL
       SELECT 'r:' || project, hash FROM legacy_room_chunks WHERE project = ? AND deleted_at IS NULL`,
    )
      .bind(id, id)
      .all<{ scope: string; hash: string }>()
  ).results;
  // their sizes as the chunk ledger has them (it takes D1's old rows first): one whose bytes are gone is left out
  const sizes = await chunkSizes(env, [...new Set(rows.map((r) => r.hash))]);
  const scopes: Record<string, Item[]> = {};
  for (const r of rows) if (sizes.has(r.hash)) (scopes[r.scope] ??= []).push({ hash: r.hash, size: sizes.get(r.hash)! });
  return { ...p, snaps, share: share ?? null, scopes };
}

/** The projects a space kept in D1 that its rooms have not taken yet. */
export async function legacyOwnedBy(env: Env, owner: string): Promise<string[]> {
  if (!env.DB) return [];
  return (await env.DB.prepare(`SELECT id FROM legacy_projects WHERE owner = ?`).bind(owner).all<{ id: string }>()).results.map((r) => r.id);
}

/** Deletes a project's legacy rows once its room took it (its old link's index stays). */
export async function dropLegacyProject(env: Env, id: string) {
  if (!env.DB) return;
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM legacy_snapshot_chunks WHERE snapshot IN (SELECT id FROM legacy_snapshots WHERE project = ?)`).bind(id),
    env.DB.prepare(`DELETE FROM legacy_room_chunks WHERE project = ?`).bind(id),
    env.DB.prepare(`DELETE FROM legacy_snapshots WHERE project = ?`).bind(id),
    env.DB.prepare(`DELETE FROM legacy_shares WHERE project = ?`).bind(id),
    env.DB.prepare(`DELETE FROM legacy_projects WHERE id = ?`).bind(id),
  ]);
}

/** The project an old public link names. */
export async function legacyLink(env: Env, token: string): Promise<string | null> {
  if (!env.DB || !LEGACY_LINK.test(token)) return null;
  return (await env.DB.prepare(`SELECT project FROM legacy_links WHERE token = ?`).bind(token).first<{ project: string }>())?.project ?? null;
}

export type LegacyFavorite = { name: string; title: string; created_at: string; born: string | null };
export type LegacyPreset = { id: string; name: string; ease: string; updated: number; deleted: number };
export type LegacyPerson = {
  profile: { name: string; avatar: string | null; email: string | null } | null;
  quota: number | null;
  /** the Marketplace shows them (D1 keeps their users row) */
  listed: boolean;
  favorites: LegacyFavorite[];
  presets: LegacyPreset[];
};

/** A person's own data kept in D1 before it moved into their space; null when there is none (or it was taken). */
export async function legacyPerson(env: Env, user: string): Promise<LegacyPerson | null> {
  if (!env.DB || !user.startsWith('user_')) return null;
  const p = await env.DB.prepare(`SELECT name, avatar, email, quota FROM legacy_people WHERE id = ?`)
    .bind(user)
    .first<{ name: string | null; avatar: string | null; email: string | null; quota: number | null }>();
  // a favorite names its package as it is now (born: when it was made), unless it was deleted since
  const favorites = (
    await env.DB.prepare(
      `SELECT f.name, f.title, f.created_at, CASE WHEN f.deleted_at IS NULL THEN p.created_at END AS born
       FROM legacy_favorites f LEFT JOIN packages p ON p.name = f.name WHERE f.user_id = ?`,
    )
      .bind(user)
      .all<LegacyFavorite>()
  ).results;
  const presets = (await env.DB.prepare(`SELECT id, name, ease, updated, deleted FROM legacy_curve_presets WHERE user_id = ?`).bind(user).all<LegacyPreset>())
    .results;
  if (!p && !favorites.length && !presets.length) return null;
  const listed = !!(await env.DB.prepare(`SELECT 1 AS ok FROM users WHERE id = ?`).bind(user).first());
  return {
    profile: p ? { name: p.name ?? '', avatar: p.avatar, email: p.email } : null,
    quota: p?.quota ?? null,
    listed,
    favorites,
    presets,
  };
}

/** Deletes a person's legacy rows once their space took them. */
export async function dropLegacyPerson(env: Env, user: string) {
  if (!env.DB) return;
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM legacy_people WHERE id = ?`).bind(user),
    env.DB.prepare(`DELETE FROM legacy_favorites WHERE user_id = ?`).bind(user),
    env.DB.prepare(`DELETE FROM legacy_curve_presets WHERE user_id = ?`).bind(user),
  ]);
}

/** The projects and people still owed, a page at a time. */
export async function legacyOwed(env: Env, limit = 100): Promise<{ projects: string[]; people: string[] }> {
  if (!env.DB) return { projects: [], people: [] };
  const projects = (await env.DB.prepare(`SELECT id FROM legacy_projects ORDER BY id LIMIT ?`).bind(limit).all<{ id: string }>()).results.map((r) => r.id);
  const people = (
    await env.DB.prepare(
      `SELECT id FROM (SELECT id FROM legacy_people UNION SELECT user_id FROM legacy_favorites UNION SELECT user_id FROM legacy_curve_presets)
       WHERE id LIKE 'user%' ORDER BY id LIMIT ?`,
    )
      .bind(limit)
      .all<{ id: string }>()
  ).results.map((r) => r.id);
  return { projects, people };
}

/** Chunks a project not yet taken still uses: the sweep leaves them alone (a space never built may not count them). */
export const LEGACY_HELD = `SELECT hash FROM legacy_snapshot_chunks UNION SELECT hash FROM legacy_room_chunks`;
