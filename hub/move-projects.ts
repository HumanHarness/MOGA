// Public projects move into the Marketplace (DP14): a project is one more kind of package (kind "project",
// docs/decisions/hub.md#project-packages), so the projects made public before that become project packages, listed,
// ranked and opened as every package is. Run once by MOGA (its admin token) when the Hub that has this is deployed:
//   POST /v1/admin/move-projects[?dry=1]   each public project with an open licence becomes a project package
// Built where the data is: the public snapshot's manifest and chunks are already in R2, cut as a package's media are
// (32 MB pieces named by their sha256), so its video and sound stay where they are and are only listed in the package's
// remote; its other files are read from their chunks into the package. The package takes the project's title,
// description, licence, owner, chosen cover, opens (as imports) and opens per day (as downloads, so hot and rising carry
// over), and the project leaves the list of public projects (projects.package names where it went; its public snapshot
// is kept, so the Worker before this one lists it again). A project under a licence the
// Marketplace refuses (CC-BY-NC-4.0, view-only), or one a package cannot hold, stays as it was and is said with why.
import {
  checkFileType,
  checkLicense,
  COMPOSITION_NAME,
  contentHash,
  itemsOf,
  MAX_BYTES,
  MAX_FILES,
  MAX_MEDIA_BYTES,
  MAX_MEDIA_FILE,
  MEDIA_TYPES,
  NAME,
  projectPathKept,
  readAny,
  zipPackage,
  type ProjectManifest,
  type Remote,
} from '../ops/package-format.ts';
import { fail, json, now, type Env, type Row } from './base.ts';
import { whoIs } from './who.ts';
import { audit } from './audit.ts';
import { normaliseTags } from '../ops/tags.ts';
import { refreshTags } from './tags.ts';

const extOf = (rel: string) => /\.([^./]+)$/.exec(rel)?.[1]?.toLowerCase() ?? '';
type Snapshot = { files: Record<string, { size: number; sha256: string; chunks: string[] }> };
export type Moved = { project: string; title: string; name: string; version: string; files: number; media: number };
export type Skipped = { project: string; title: string; why: string };

/** A package name from a title: lowercase letters, digits and -, made free among the packages the Hub has. */
async function freeName(env: Env, title: string, id: string): Promise<string> {
  const base =
    title
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 56) || `project-${id.slice(2, 10)}`;
  for (let n = 1; ; n++) {
    const name = n === 1 ? base : `${base}-${n}`;
    if (NAME.test(name) && !(await env.DB.prepare(`SELECT 1 FROM packages WHERE name = ?`).bind(name).first())) return name;
  }
}

async function bytesOf(env: Env, f: { size: number; sha256: string; chunks: string[] }): Promise<Uint8Array> {
  const out = new Uint8Array(f.size);
  let at = 0;
  for (const c of f.chunks) {
    const o = await env.BLOBS.get(`chunks/${c.slice(7)}`);
    if (!o) throw new Error(`a piece of it is gone from the Hub (${c})`);
    const b = new Uint8Array(await o.arrayBuffer());
    out.set(b, at);
    at += b.length;
  }
  if (at !== f.size) throw new Error('its pieces do not add up to its size');
  return out;
}

const hex = async (b: Uint8Array) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', b as Uint8Array<ArrayBuffer>))].map((x) => x.toString(16).padStart(2, '0')).join('');

/** One public project as a project package (its slim bytes, manifest and the media pieces it lists), or why it cannot be. */
async function packageOf(env: Env, p: Row, name: string): Promise<{ bytes: Uint8Array; manifest: ProjectManifest } | { why: string }> {
  try {
    checkLicense(String(p.license ?? ''));
  } catch {
    return { why: `its licence ${p.license} is not one the Marketplace takes (open licences only); it stays a public project` };
  }
  const o = await env.BLOBS.get(`snapshots/${p.published}.json`);
  if (!o) return { why: 'its public snapshot is gone' };
  const snap = JSON.parse(new TextDecoder().decode(await o.arrayBuffer())) as Snapshot;
  const files: Record<string, Uint8Array> = {};
  const hashes: Record<string, string> = {};
  const remote: Remote = {};
  let size = 0,
    media = 0;
  for (const [rel, f] of Object.entries(snap.files)) {
    if (!projectPathKept(rel) || rel.split('/').some((s) => s.startsWith('.'))) continue;
    const isMedia = rel.startsWith('media/') && MEDIA_TYPES.includes(extOf(rel));
    try {
      checkFileType(rel, rel.startsWith('media/'));
    } catch {
      continue;
    }
    hashes[rel] = f.sha256.slice(7);
    if (isMedia) {
      if (f.size > MAX_MEDIA_FILE) return { why: `${rel} is ${Math.ceil(f.size / 1048576)} MB; a media file is at most ${MAX_MEDIA_FILE / 1048576} MB` };
      remote[rel] = { size: f.size, chunks: [...f.chunks] };
      media += f.size;
      continue;
    }
    try {
      files[rel] = await bytesOf(env, f);
    } catch (e) {
      return { why: `${rel}: ${(e as Error).message}` };
    }
    if ((await hex(files[rel])) !== hashes[rel]) return { why: `${rel} is not the file its snapshot lists` };
    if (!rel.startsWith('media/') || rel.startsWith('media/luts/')) size += f.size;
    else media += f.size;
  }
  if (!files['moga.json']) return { why: 'its snapshot has no moga.json' };
  const compositions = Object.keys(hashes)
    .flatMap((rel) => /^compositions\/([^/]+)\.json$/.exec(rel)?.slice(1) ?? [])
    .filter((c) => COMPOSITION_NAME.test(c))
    .sort();
  if (!compositions.length) return { why: 'it has no compositions' };
  if (Object.keys(hashes).length > MAX_FILES) return { why: `${Object.keys(hashes).length} files; a package holds at most ${MAX_FILES}` };
  if (size > MAX_BYTES) return { why: `${Math.ceil(size / 1048576)} MB besides its media; a package holds at most ${MAX_BYTES / 1048576} MB` };
  if (media > MAX_MEDIA_BYTES)
    return { why: `${Math.ceil(media / 1048576)} MB of media; a package's media are at most ${MAX_MEDIA_BYTES / 1048576} MB together` };
  const manifest: ProjectManifest = {
    format: 1,
    kind: 'project',
    name,
    version: '1.0.0',
    title: String(p.title || p.name).slice(0, 80),
    description: String(p.description ?? ''),
    license: checkLicense(String(p.license)),
    compositions,
    // the tags it was published with, written as tags are now
    ...(normaliseTags(String(p.tags ?? '')).length ? { tags: normaliseTags(String(p.tags ?? '')) } : {}),
    files: hashes,
    ...(Object.keys(remote).length ? { remote } : {}),
    hash: contentHash(hashes),
  };
  const bytes = zipPackage(manifest, files);
  try {
    readAny(bytes);
  } catch (e) {
    return { why: (e as Error).message };
  }
  return { bytes, manifest };
}

/** Moves every public project with an open licence into the Marketplace; dry says what would move without moving it. */
export async function moveProjects(env: Env, dry = false): Promise<{ moved: Moved[]; skipped: Skipped[] }> {
  const { results } = await env.DB.prepare(`SELECT * FROM projects WHERE published IS NOT NULL AND package IS NULL ORDER BY published_at`).all();
  const moved: Moved[] = [];
  const skipped: Skipped[] = [];
  for (const p of results) {
    const title = String(p.title || p.name);
    const name = await freeName(env, title, String(p.id));
    const got = await packageOf(env, p, name);
    if ('why' in got) {
      skipped.push({ project: String(p.id), title, why: got.why });
      continue;
    }
    const m = got.manifest;
    moved.push({ project: String(p.id), title, name, version: m.version, files: Object.keys(m.files).length, media: Object.keys(m.remote ?? {}).length });
    if (dry) continue;
    await env.BLOBS.put(`blobs/${m.hash}.mogapkg`, got.bytes, { httpMetadata: { contentType: 'application/zip' } });
    // the chosen cover is copied: the project keeps its own, deleted with it
    let cover: string | null = null;
    if (p.cover) {
      const c = await env.BLOBS.get(String(p.cover));
      if (c) {
        cover = `covers/${name}/${String(p.cover).split('/').at(-1)}`;
        await env.BLOBS.put(cover, new Uint8Array(await c.arrayBuffer()), { httpMetadata: { contentType: `image/${String(p.cover).split('.').at(-1)}` } });
      }
    }
    const t = now();
    const pieces = [...new Set(Object.values(m.remote ?? {}).flatMap((r) => r.chunks))];
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO packages (name, scope, kind, tag, title, description, license, owner, latest, imports, cover, created_at, updated_at)
         VALUES (?, NULL, 'project', '', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(name, m.title, m.description, m.license, p.owner, m.version, Number(p.opens ?? 0), cover, String(p.published_at ?? t), t),
      env.DB.prepare(
        `INSERT INTO versions (name, version, hash, size, manifest, previews, placeholders, items, publisher, created_at) VALUES (?, ?, ?, ?, ?, '[]', NULL, ?, ?, ?)`,
      ).bind(name, m.version, m.hash, got.bytes.length, JSON.stringify(m), JSON.stringify(itemsOf(m, {})), p.owner, t),
      ...pieces.map((h) => env.DB.prepare(`INSERT INTO package_chunks (package, hash) VALUES (?, ?) ON CONFLICT DO NOTHING`).bind(m.hash, h)),
      env.DB.prepare(`INSERT INTO downloads (name, day, count) SELECT ?, day, count FROM project_opens WHERE project = ?`).bind(name, p.id),
      // published stays: the list leaves it out (package set), and going back is redeploying the Worker before this
      env.DB.prepare(`UPDATE projects SET package = ?, updated_at = ? WHERE id = ?`).bind(name, t, p.id),
    ]);
    await refreshTags(env, name, m.version);
  }
  return { moved, skipped };
}

/** POST /v1/admin/move-projects[?dry=1], MOGA only; null for any other request. */
export async function moveRoute(req: Request, env: Env, u: URL): Promise<Response | null> {
  if (u.pathname !== '/v1/admin/move-projects') return null;
  if (req.method !== 'POST') return fail(405, 'method not allowed');
  const who = await whoIs(req, env);
  if (!who?.admin) return fail(403, 'only MOGA moves public projects');
  const dry = u.searchParams.get('dry') === '1';
  const r = await moveProjects(env, dry);
  if (!dry) await audit(env, who, 'move', 'projects', { moved: r.moved.length });
  return json(r, 200, 'no-store');
}
