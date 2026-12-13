// MOGA Hub (DP14): the online library of component packages and bundles (a library folder's components, skills and
// rules together; a card counts what a bundle holds), at hub.trymoga.app. Anyone may search it, look at a package and
// download one; publishing and taking down need an account (WorkOS: Google or GitHub), and a package belongs to whoever
// first published it. Packages and their pictures are kept in R2 by content hash, so a key never changes what it holds
// and is served with a year-long cache; what is listed, which version is the newest and how often each was imported
// live in D1. A package is checked here exactly as MOGA checks it before importing (ops/package-format.ts). A person's
// package is private until MOGA approves a request to list it, unless they are trusted (review.ts: its routes, the
// private space and its quota).
//
//   GET  /v1/packages?q=&sort=&kind=&limit=&offset=  search the listed packages: sort updated (default), new, hot,
//                                            rising, downloads or favorites (see RANKINGS); kind component, bundle,
//                                            project, media, or all (none: components and bundles)
//   GET  /v1/items?q=&kind=&type=&use=&media=&sort=   what the listed packages hold, one by one, a bundle's and a media
//                                            package's items too (items.ts)
//   GET|POST /v1/items/<hash>/<kind>/<name>/<light|dark>.png   one item's cover (items.ts); a media item's
//                                            preview.m4a (a sound to hear) and sprite.jpg (a video's frames) beside it
//   GET  /v1/items/<hash>/media/<name>/file   one media file whole, from its pieces (a download of its package)
//   POST /v1/items/<hash>/media/<name>/info   what a published media item is, measured from its file (publisher or MOGA)
//   GET  /v1/packages/<name>                 a package and its versions and what its newest version holds
//   GET  /v1/packages/<name>/<version>       one version's manifest
//   GET  /v1/blobs/<hash>                    the .mogapkg (counts a download, once per IP a day, unless ?preview=1; a version taken down is gone)
//   GET  /v1/previews/<hash>/<light|dark>.png
//   GET  /v1/previews/<hash>/<light|dark>.640.webp   the same cover 640 pixels wide, as a card shows it (cached for good:
//                                            the listing's thumbs URL names its content, ?v=)
//   PUT  /v1/previews/<hash>/<light|dark>.640.webp   sets it: a WebP up to 256 KB the publisher's MOGA made from the
//                                            cover (ops/thumb.ts), after the package (owner or MOGA)
//   GET  /r/registry.json, /r/player.json, /r/<name>[/<tag>].json   the components as shadcn registry items (registry.ts;
//                                                                    an item counts a download, as /v1/blobs does)
//   GET  /m/player.js, /m/<name>[/<tag>].js                          the same components as ES modules, imported with no build
//                                                                    (counts a module load, not a download: counts.ts)
//   GET  /t/m3-expressive.css, /t/<name>(.tailwind.css|.css|.json)  design tokens as CSS variables, Tailwind or DTCG
//   POST /mcp, GET /llms.txt, /llms-full.txt, /cli.js, /cli.tgz      for agents and terminals (mcp.ts)
//   POST /mcp/projects                       a person's cloud projects, for an agent signed in with OAuth (mcp-projects.ts)
//   /.well-known/oauth-*, /oauth/register|authorize|callback|token   that sign-in (oauth.ts)
//   GET  /v1/stage/<hash>                    its live preview: each component built and set in a document a stage loads
//                                            (hub/stage.ts); counts no import, kept once built
//   POST /v1/packages                        publish: the .mogapkg as the body              (signed in)
//                                            (a bundle's media go first as chunks, PUT /v1/chunks/<hash>: the
//                                            package lists their pieces in remote; ops/package-format.ts)
//                                            x-moga-placeholders: { light, dark }, its covers' ThumbHashes
//   POST /v1/packages/<name>/<version>/yank  take a version down: { reason }               (signed in, owner)
//   POST /v1/packages/<name>/unlist          take the whole package off: out of search, no downloads (owner)
//   POST /v1/packages/<name>/relist          put it back                                    (signed in, owner)
//   DELETE /v1/packages/<name>               delete it and its files; the name is free again (signed in, owner)
//   POST /v1/packages/<name>/cover           its cover: a PNG, JPEG or WebP as the body, up to 2 MB (owner)
//                                            x-moga-placeholder: its ThumbHash
//   DELETE /v1/packages/<name>/cover         back to the covers packed with each version     (owner)
//   GET  /v1/covers/<key>                    a chosen cover (named by its hash: cached for good)
//   GET|PUT /v1/covers/<key without type>.640.webp   its thumbnail, as a packed cover's                (PUT: owner)
//   POST /v1/auth/device                     start signing in: a code to confirm in the browser (WorkOS)
//   POST /v1/auth/token  { device_code }     once confirmed: a session token for this computer
//   GET  /v1/auth/authorize?redirect_uri&code_challenge&state   a browser page signing in: WorkOS's sign-in page, which
//                                            comes back to redirect_uri with ?code&state
//   POST /v1/auth/token  { code, code_verifier }   that code: a session token for this browser
//   POST /v1/auth/logout                     end this session                               (signed in)
//   GET  /v1/me                              who is signed in                               (signed in)
//   POST /v1/me  { name?, avatar? }          their name and picture (a PNG/JPEG, base64)    (signed in)
//   POST /v1/me/creator { pass }            become a Marketplace creator with an invite (creators.ts) (signed in)
//   GET  /v1/me/packages                     what they published, with how often it was imported
//   GET  /v1/me/favorites                    the packages they keep, newest first; one taken off the Hub stays, marked
//   PUT  /v1/me/favorites/<name>             keep a package (it must be on the Hub)              (signed in)
//   DELETE /v1/me/favorites/<name>           stop keeping it, whatever became of it              (signed in)
//   GET  /v1/avatars/<user id>               a picture someone chose
// Whole projects (cloud saves, and the ones made public) are projects.ts's: /v1/projects…, /v1/chunks…, /v1/me/projects.
// Feedback people chose to share with the MOGA team is feedback.ts's: /v1/feedback/<key>/….
// A person's own curve presets are curve-presets.ts's: /v1/me/curve-presets.
import { coverRoute, PLACEHOLDER, placeholdersJson } from './covers.ts';
import { CHUNK, checkLicense, itemsOf, MAX_PACKAGE_BYTES, NAME, PACKAGE_KINDS, readAny, VERSION, type PackageItem } from '../ops/package-format.ts';
import {
  avatarUrl,
  cors,
  fail,
  hex,
  hexBytes,
  imageType,
  json,
  MAX_COVER,
  now,
  OWNER,
  serveImmutable,
  type Ctx,
  type Env,
  type Row,
  type Who,
} from './base.ts';
import { countDownload, countModuleLoad } from './counts.ts';
import { feedbackRoute } from './feedback.ts';
import { curvePresetRoute } from './curve-presets.ts';
import { itemOut, itemPreview, itemPreviewPath, items, mediaFile, mediaFilePath, mediaInfoPath, refreshedItems, setItemInfo, setItemPreview } from './items.ts';
import { card, ORDER, rankedJoin, RANKINGS, RISING_FLOOR, type Ranking } from './listing.ts';
import { projectRoute } from './projects.ts';
import { chunkSizes, touchPieces } from './ledger.ts';
import { carryRoute } from './carry-over.ts';
import { shareRoute } from './shares.ts';
import { personalAsk, session } from './space.ts';
import { onMarketplace, profileOf, setProfile, signedIn } from './people.ts';
import { endBrowserSessions, signedInAdmin, type WorkosUser } from './workos.ts';
import { orgRoute, planOf } from './orgs.ts';
import { asMogaRefused, may, SESSION, spaceOf, whoIs } from './who.ts';
import { audit, auditRoute } from './audit.ts';
import { owned, remove, setListed, yank } from './takedown.ts';
import { rekeyRoute, sealRoute } from './at-rest.ts';
import { keyringRoute } from './keyring.ts';
import { refreshTags, tagRoute, tagWhere } from './tags.ts';
import { normaliseTag } from '../ops/tags.ts';
import { registryRoute } from './registry.ts';
import { agentRoute } from './mcp.ts';
import { projectsMcpRoute } from './mcp-projects.ts';
import { oauthRoute } from './oauth.ts';
import { becomeCreator, creatorOf } from './creators.ts';
import { applyPublish, planPublish, PRIVATE, reviewFor, reviewRoute } from './review.ts';
import { compareVersions, refreshLatest } from './versions.ts';

export { compareVersions } from './versions.ts';

export { dayOf, RANKINGS, RISING_FLOOR, type Ranking } from './listing.ts';
import { STAGE_FORMAT, stageOf } from './stage.ts';

export type { D1, Env, R2 } from './base.ts';

async function search(env: Env, u: URL): Promise<Response> {
  const q = (u.searchParams.get('q') ?? '').trim().toLowerCase();
  const sort = (u.searchParams.get('sort') ?? 'updated') as Ranking;
  if (!RANKINGS.includes(sort)) return fail(400, `sort is one of ${RANKINGS.join(', ')}`);
  // with no kind, components and bundles: a MOGA from before projects and media were packages never sees one; all is
  // every kind, projects and media too (the Marketplace's 全部)
  const kind = u.searchParams.get('kind') ?? '';
  if (kind && kind !== 'all' && !(PACKAGE_KINDS as readonly string[]).includes(kind)) return fail(400, `kind is all or one of ${PACKAGE_KINDS.join(', ')}`);
  const limit = Math.min(100, Math.max(1, Number(u.searchParams.get('limit')) || 50));
  const offset = Math.max(0, Number(u.searchParams.get('offset')) || 0);
  const like = `%${q.replace(/[%_\\]/g, (c) => '\\' + c)}%`;
  const r = rankedJoin(sort);
  const tagged = tagWhere(u);
  const { results } = await env.DB.prepare(
    `SELECT p.*, v.hash, v.size, v.previews, v.placeholders, v.thumbs, v.manifest, ${OWNER}${r.cols}
     FROM packages p JOIN versions v ON v.name = p.name AND v.version = p.latest
     LEFT JOIN users u ON u.id = p.owner
     ${r.join}
     WHERE p.latest IS NOT NULL AND p.listed = 1 AND p.visibility = 'public' AND (CASE WHEN ? = '' THEN p.kind NOT IN ('project', 'media', 'source') WHEN ? = 'all' THEN 1 ELSE p.kind = ? END) AND (? = '' OR lower(p.name) LIKE ? ESCAPE '\\' OR lower(p.title) LIKE ? ESCAPE '\\'
       OR lower(p.description) LIKE ? ESCAPE '\\' OR lower(p.tag) LIKE ? ESCAPE '\\'
       OR p.name IN (SELECT name FROM package_tags WHERE tag = ?)
       OR EXISTS (SELECT 1 FROM json_each(coalesce(v.items, '[]')) j WHERE lower(coalesce(json_extract(j.value, '$.description'), '')) LIKE ? ESCAPE '\\'))
       ${tagged.sql}
       ${sort === 'rising' ? 'AND coalesce(d.recent, 0) >= ? AND coalesce(d.recent, 0) > coalesce(d.earlier, 0)' : ''}
     ORDER BY ${ORDER[sort]} LIMIT ? OFFSET ?`,
  )
    .bind(
      ...r.binds,
      kind,
      kind,
      kind,
      q,
      like,
      like,
      like,
      like,
      normaliseTag(q),
      like,
      ...tagged.binds,
      ...(sort === 'rising' ? [RISING_FLOOR] : []),
      limit,
      offset,
    )
    .all();
  return json({ sort, packages: results.map((r) => card(r, u.origin)) });
}

async function info(env: Env, req: Request, u: URL, name: string): Promise<Response> {
  const p = await env.DB.prepare(`SELECT p.*, ${OWNER} FROM packages p LEFT JOIN users u ON u.id = p.owner WHERE p.name = ?`).bind(name).first();
  if (!p) return fail(404, `no package ${name}`);
  const { results } = await env.DB.prepare(
    `SELECT version, hash, size, previews, placeholders, manifest, items, state, reason, created_at FROM versions WHERE name = ?`,
  )
    .bind(name)
    .all();
  const versions = results
    .sort((a, b) => compareVersions(String(b.version), String(a.version)))
    .map((v) => ({
      version: v.version,
      hash: v.hash,
      size: v.size,
      state: v.state,
      ...(v.reason ? { reason: v.reason } : {}),
      published: v.created_at,
      url: (v.state === 'listed' || v.state === 'pending') && p.listed ? `${u.origin}/v1/blobs/${v.hash}` : undefined,
    }));
  const head = results.find((v) => v.version === p.latest);
  const own = await reviewFor(env, req, p);
  const r = json({
    ...card({ ...p, hash: head?.hash, size: head?.size, previews: head?.previews, placeholders: head?.placeholders, manifest: head?.manifest }, u.origin),
    ...own,
    // what the newest version holds, one by one (none for a version published before items were)
    ...(head?.items ? { items: (JSON.parse(String(head.items)) as PackageItem[]).map((it) => itemOut(it, String(head.hash), u.origin)) } : {}),
    versions,
  });
  // a private package answers its link, for no index and no shared cache
  if (p.visibility === 'private') for (const [k, v] of Object.entries(PRIVATE)) r.headers.set(k, v);
  // what only its owner or MOGA reads is kept by no cache
  if (Object.keys(own).length) r.headers.set('cache-control', 'private, no-store');
  return r;
}

async function manifest(env: Env, name: string, version: string): Promise<Response> {
  const v = await env.DB.prepare(`SELECT manifest, state, reason FROM versions WHERE name = ? AND version = ?`).bind(name, version).first();
  if (!v) return fail(404, `no version ${name}@${version}`);
  return json({ ...JSON.parse(String(v.manifest)), state: v.state, ...(v.reason ? { reason: v.reason } : {}) }, 200, 'public, max-age=300');
}

async function blob(env: Env, ctx: Ctx, req: Request, hash: string): Promise<Response> {
  if (!/^sha256-[0-9a-f]{64}$/.test(hash)) return fail(400, 'not a package hash');
  const v = await env.DB.prepare(
    `SELECT v.name, v.state, v.reason, p.listed, p.visibility FROM versions v JOIN packages p ON p.name = v.name WHERE v.hash = ? ORDER BY v.state = 'listed' DESC LIMIT 1`,
  )
    .bind(hash)
    .first();
  if (!v) return fail(404, 'no such package');
  if (v.state !== 'listed' && v.state !== 'pending') return fail(410, `taken down${v.reason ? `: ${v.reason}` : ''}`);
  if (!v.listed) return fail(410, 'its publisher took it off the hub');
  // a download that was cut off asks for the rest (Range: bytes=<from>-); a package never changes under its hash, so its
  // hash is the validator and If-Range always holds; the rest of a download counted when it began, and a Marketplace
  // preview (?preview=1: seen before it is imported) is no download
  const preview = new URL(req.url).searchParams.get('preview') === '1';
  const r = await serveImmutable(env, req, `blobs/${hash}.mogapkg`, `"${hash}"`, 'application/zip', () =>
    preview ? undefined : ctx.waitUntil(countDownload(env, String(v.name), ipOf(req), req.headers.get('x-moga-project'))),
  );
  if (v.visibility === 'private') for (const [k, x] of Object.entries(PRIVATE)) r.headers.set(k, x);
  return r;
}

/** A listed version's live preview (hub/stage.ts), built the first time it is asked for and kept in the bucket. */
async function stage(env: Env, hash: string): Promise<Response> {
  if (!/^sha256-[0-9a-f]{64}$/.test(hash)) return fail(400, 'not a package hash');
  const v = await env.DB.prepare(
    `SELECT v.state, p.listed FROM versions v JOIN packages p ON p.name = v.name WHERE v.hash = ? ORDER BY v.state = 'listed' DESC LIMIT 1`,
  )
    .bind(hash)
    .first();
  if (!v) return fail(404, 'no such package');
  if ((v.state !== 'listed' && v.state !== 'pending') || !v.listed) return fail(410, 'taken down');
  const key = `stage/${STAGE_FORMAT}/${hash}.json`;
  const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=3600', ...cors };
  const kept = await env.BLOBS.get(key);
  if (kept) return new Response(await kept.arrayBuffer(), { headers });
  if (!env.BUILD) return fail(503, 'this hub has no esbuild to build previews with');
  const o = await env.BLOBS.get(`blobs/${hash}.mogapkg`);
  if (!o) return fail(404, 'no such package');
  const body = new TextEncoder().encode(JSON.stringify(await stageOf(new Uint8Array(await o.arrayBuffer()), env.BUILD)));
  await env.BLOBS.put(key, body, { httpMetadata: { contentType: 'application/json' } });
  return new Response(body, { headers });
}

async function publish(env: Env, req: Request, who: Who): Promise<Response> {
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length > MAX_PACKAGE_BYTES) return fail(413, 'the package is too large');
  let pkg;
  try {
    pkg = readAny(bytes);
  } catch (e) {
    return fail(400, (e as Error).message);
  }
  const m = pkg.manifest;
  try {
    checkLicense(m.license);
  } catch (e) {
    return fail(400, (e as Error).message);
  }
  const tag = m.kind === 'component' ? m.tag : '';
  // a bundle's media files come as chunks first (PUT /v1/chunks/<hash>); the package lists their pieces
  const pieces = [...new Set(Object.values(pkg.remote).flatMap((r) => r.chunks))];
  const have = pieces.length ? await chunkSizes(env, pieces) : new Map<string, number>();
  if (pieces.length) {
    const lacking = pieces.filter((h) => !have.has(h));
    if (lacking.length) return json({ error: `send its media first: ${lacking.length} chunk(s) are not on the Hub`, missing: lacking }, 409, 'no-store');
    for (const [rel, r] of Object.entries(pkg.remote))
      if (r.chunks.reduce((n, h, i) => (i < r.chunks.length - 1 && have.get(h) !== CHUNK ? NaN : n + have.get(h)!), 0) !== r.size)
        return fail(400, `${rel}: its pieces on the Hub do not add up to its size`);
  }
  const keepPieces = pieces.map((h) =>
    env.DB.prepare(`INSERT INTO package_chunks (package, hash, size) VALUES (?, ?, ?) ON CONFLICT DO NOTHING`).bind(m.hash, h, have.get(h) ?? 0),
  );
  const owner = await env.DB.prepare(`SELECT owner, kind, visibility FROM packages WHERE name = ?`)
    .bind(m.name)
    .first<{ owner: string | null; kind: string; visibility: string }>();
  if (owner && !may(who, owner.owner)) return fail(403, `${m.name} belongs to someone else; publish under another name`);
  // a new package goes to the space named (x-moga-space: an organization of theirs), else to the publisher's own
  const space = owner?.owner ?? spaceOf(req, who);
  if (!may(who, space)) return fail(403, 'you are not in that organization');
  // a bundle's next version may be its components in the engine's format (a source package: MOGA 1.0's official packs),
  // under the same name; any other change of kind is another package
  const becomesSource = owner?.kind === 'bundle' && m.kind === 'source';
  if (owner && owner.kind !== m.kind && !becomesSource) return fail(409, `${m.name} is a ${owner.kind}; publish this ${m.kind} under another name`);
  if (!owner && !who.admin && m.name.startsWith('@moga/')) return fail(403, "@moga/ is MOGA's own; publish under another name");
  const had = await env.DB.prepare(`SELECT hash FROM versions WHERE name = ? AND version = ?`).bind(m.name, m.version).first<{ hash: string }>();
  if (had && had.hash !== m.hash) return fail(409, `${m.name}@${m.version} is already published with other content; publish a new version`);
  // private unless its publisher is trusted, and only while their private space has room (review.ts)
  const plan = had ? null : await planPublish(env, req, who, owner ?? undefined, { hash: m.hash, size: bytes.length, pieces });
  if (plan instanceof Response) return plan;
  if (had) {
    if (keepPieces.length) await env.DB.batch(keepPieces);
    // listed in package_chunks first, then touched in the chunk ledger (ledger.ts, formal/ledger Touch)
    const lost = await touchPieces(env, pieces);
    if (lost) return lost;
    // the same content again: what it holds is listed now if it was published before items were
    await env.DB.prepare(`UPDATE versions SET items = ? WHERE name = ? AND version = ? AND items IS NULL`)
      .bind(JSON.stringify(itemsOf(m, pkg.files)), m.name, m.version)
      .run();
    // the same content again: what it is found by and what it says it shows (tags, descriptions: outside the hash) may
    // be new, so the stored manifest, the file served and the tag index follow, with no new version
    if (await refreshManifest(env, m, bytes, JSON.stringify(itemsOf(m, pkg.files)))) await refreshTags(env, m.name, await latestOf(env, m.name));
    // the same content again: its covers (outside the hash) may be new, so they replace the old ones
    for (const [file, b] of Object.entries(pkg.previews)) await env.BLOBS.put(`previews/${m.hash}/${file}`, b, { httpMetadata: { contentType: 'image/png' } });
    if (Object.keys(pkg.previews).length)
      await env.DB.batch([
        env.DB.prepare(`UPDATE versions SET previews = ?, placeholders = ? WHERE name = ? AND version = ?`).bind(
          JSON.stringify(Object.keys(pkg.previews)),
          placeholdersJson(req, pkg.previews),
          m.name,
          m.version,
        ),
        // the thumbnails were of the old covers: none until MOGA sends the new ones
        env.DB.prepare(`UPDATE versions SET thumbs = NULL WHERE hash = ?`).bind(m.hash),
      ]);
    return json({ name: m.name, version: m.version, hash: m.hash, already: true }, 200, 'no-store');
  }
  await env.BLOBS.put(`blobs/${m.hash}.mogapkg`, bytes, { httpMetadata: { contentType: 'application/zip' } });
  for (const [file, b] of Object.entries(pkg.previews)) await env.BLOBS.put(`previews/${m.hash}/${file}`, b, { httpMetadata: { contentType: 'image/png' } });
  // a new version of the same files (new words or credit for a media item, which are outside the hash) keeps the item
  // previews the Hub has for that content
  const same = await env.DB.prepare(`SELECT items FROM versions WHERE hash = ? AND items IS NOT NULL LIMIT 1`).bind(m.hash).first<{ items: string }>();
  const t = now();
  const scope = m.name.startsWith('@') ? m.name.split('/')[0] : null;
  // a person publishing is on the Marketplace: their space writes their name and picture for its cards (people.ts)
  await onMarketplace(env, space);
  await env.DB.batch([
    owner
      ? env.DB.prepare(`UPDATE packages SET kind = ?, tag = ?, title = ?, description = ?, license = ?, visibility = ?, updated_at = ? WHERE name = ?`).bind(
          becomesSource ? m.kind : owner.kind,
          tag,
          m.title,
          m.description,
          m.license,
          plan!.visibility,
          t,
          m.name,
        )
      : env.DB.prepare(
          `INSERT INTO packages (name, scope, kind, tag, title, description, license, owner, visibility, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(m.name, scope, m.kind, tag, m.title, m.description, m.license, space, plan!.visibility, t, t),
    env.DB.prepare(
      `INSERT INTO versions (name, version, hash, size, manifest, previews, placeholders, items, publisher, state, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      m.name,
      m.version,
      m.hash,
      bytes.length,
      JSON.stringify(m),
      JSON.stringify(Object.keys(pkg.previews)),
      placeholdersJson(req, pkg.previews),
      JSON.stringify(refreshedItems(same?.items ?? null, itemsOf(m, pkg.files))),
      who.id,
      // an untrusted owner's update of a public package waits for review, the approved version staying latest
      plan!.pending ? 'pending' : 'listed',
      t,
    ),
    // the covers were written again: an earlier version of the same content no longer has thumbnails of them
    ...(Object.keys(pkg.previews).length ? [env.DB.prepare(`UPDATE versions SET thumbs = NULL WHERE hash = ?`).bind(m.hash)] : []),
    ...keepPieces,
  ]);
  const lost = await touchPieces(env, pieces);
  if (lost) return lost;
  const latest = await refreshLatest(env, m.name);
  const seen = await applyPublish(env, m.name, space, m.version, plan!);
  if (who.admin) await audit(env, who, 'publish', `${m.name}@${m.version}`, { hash: m.hash, ...(owner ? {} : { new: true }) });
  return json({ name: m.name, version: m.version, hash: m.hash, latest, previews: Object.keys(pkg.previews), ...seen }, 201, 'no-store');
}

/** Stores a version's manifest anew when only what lies outside its hash changed (tags, descriptions, titles of
 * items), and the package file served for it: true when it did. */
async function refreshManifest(env: Env, m: { name: string; version: string; hash: string }, bytes: Uint8Array, items: string): Promise<boolean> {
  const now = JSON.stringify(m);
  const v = await env.DB.prepare(`SELECT manifest FROM versions WHERE name = ? AND version = ?`).bind(m.name, m.version).first<{ manifest: string }>();
  if (!v || v.manifest === now) return false;
  await env.BLOBS.put(`blobs/${m.hash}.mogapkg`, bytes, { httpMetadata: { contentType: 'application/zip' } });
  await env.DB.prepare(`UPDATE versions SET manifest = ?, items = ?, size = ? WHERE name = ? AND version = ?`)
    .bind(now, items, bytes.length, m.name, m.version)
    .run();
  return true;
}

/** A package's newest listed version, as it is now. */
const latestOf = async (env: Env, name: string) =>
  (await env.DB.prepare(`SELECT latest FROM packages WHERE name = ?`).bind(name).first<{ latest: string | null }>())?.latest ?? null;

/** Sets a package's cover (bytes), or takes it back to the packed ones (null); the old picture is deleted. */
async function setCover(env: Env, req: Request, u: URL, who: Who, name: string, clear: boolean): Promise<Response> {
  const no = await owned(env, who, name);
  if (no) return no;
  const had = await env.DB.prepare(`SELECT cover, cover_thumb FROM packages WHERE name = ?`)
    .bind(name)
    .first<{ cover: string | null; cover_thumb: string | null }>();
  let key: string | null = null;
  if (!clear) {
    const b = new Uint8Array(await req.arrayBuffer());
    if (b.length > MAX_COVER) return fail(413, 'a cover is at most 2 MB');
    const type = imageType(b);
    if (!type) return fail(400, 'a cover is a PNG, JPEG or WebP picture');
    key = `covers/${name.replace(/^@/, '').replace('/', '-')}/${(await hexBytes(b)).slice(0, 32)}.${type}`;
    await env.BLOBS.put(key, b, { httpMetadata: { contentType: `image/${type}` } });
  }
  // its placeholder comes with it (x-moga-placeholder); a cover sent without one has none, never the old one's
  const ph = req.headers.get('x-moga-placeholder') ?? '';
  // its thumbnail comes after it (PUT /v1/covers/<key>.640.webp); the old one's goes with the old picture
  await env.DB.prepare(`UPDATE packages SET cover = ?, cover_placeholder = ?, cover_thumb = NULL, updated_at = ? WHERE name = ?`)
    .bind(key, key && PLACEHOLDER.test(ph) ? ph : null, now(), name)
    .run();
  if (had?.cover && had.cover !== key) await env.BLOBS.delete(had.cover);
  if (had?.cover_thumb) await env.BLOBS.delete(had.cover_thumb);
  return json({ name, cover: key ? `${u.origin}/v1/${key}` : null }, 200, 'no-store');
}

// Accounts. Signing in is WorkOS's device flow, as a CLI does it: MOGA asks for a code, the person confirms it in their
// browser (Google or GitHub), and MOGA trades the code for a session token of the Hub's own, kept on that computer.
// WorkOS is only asked through these two calls, so the Hub needs its client id and no secret key.

const workos = (env: Env) => (env.WORKOS_API ?? 'https://api.workos.com').replace(/\/$/, '');

async function device(env: Env): Promise<Response> {
  if (!env.WORKOS_CLIENT_ID) return fail(503, 'signing in is not set up on this hub');
  const r = await fetch(`${workos(env)}/user_management/authorize/device`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_id: env.WORKOS_CLIENT_ID }),
  });
  const b = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (!r.ok) return fail(502, `could not start signing in: ${String(b.error_description ?? b.message ?? r.status)}`);
  return json(
    {
      device_code: b.device_code,
      user_code: b.user_code,
      verification_uri: b.verification_uri,
      verification_uri_complete: b.verification_uri_complete,
      interval: b.interval ?? 5,
      expires_in: b.expires_in,
    },
    200,
    'no-store',
  );
}

/** A page that signs in in the browser it is open in (the web version, opened at a cloud project's address while
 * signed out): WorkOS's sign-in page, with a PKCE challenge, which sends the person back to redirect_uri with a code
 * (token: { code, code_verifier }). WorkOS takes only the redirect URIs set up for this client. */
function authorize(env: Env, u: URL): Response {
  if (!env.WORKOS_CLIENT_ID) return fail(503, 'signing in is not set up on this hub');
  const redirect = u.searchParams.get('redirect_uri') ?? '';
  const challenge = u.searchParams.get('code_challenge') ?? '';
  if (!/^https?:\/\//.test(redirect)) return fail(400, 'redirect_uri is missing');
  if (!/^[\w-]{43,128}$/.test(challenge)) return fail(400, 'code_challenge is missing');
  const to = new URL(`${workos(env)}/user_management/authorize`);
  to.search = new URLSearchParams({
    client_id: env.WORKOS_CLIENT_ID,
    redirect_uri: redirect,
    response_type: 'code',
    provider: 'authkit',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    ...(u.searchParams.get('state') ? { state: u.searchParams.get('state')! } : {}),
  }).toString();
  return new Response(null, { status: 302, headers: { location: to.href, 'cache-control': 'no-store' } });
}

async function token(env: Env, req: Request): Promise<Response> {
  if (!env.WORKOS_CLIENT_ID) return fail(503, 'signing in is not set up on this hub');
  const { device_code, code, code_verifier } = (await req.json().catch(() => ({}))) as { device_code?: string; code?: string; code_verifier?: string };
  if (!device_code && !(code && code_verifier)) return fail(400, 'device_code is missing');
  const r = await fetch(`${workos(env)}/user_management/authenticate`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(
      device_code
        ? { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code, client_id: env.WORKOS_CLIENT_ID }
        : { grant_type: 'authorization_code', code, code_verifier, client_id: env.WORKOS_CLIENT_ID },
    ),
  });
  const b = (await r.json().catch(() => ({}))) as { error?: string; error_description?: string; user?: WorkosUser };
  if (b.error === 'authorization_pending' || b.error === 'slow_down') return json({ pending: true, slow: b.error === 'slow_down' }, 202, 'no-store');
  if (!r.ok || !b.user?.id)
    return fail(401, b.error === 'expired_token' ? 'the code expired; sign in again' : (b.error_description ?? 'signing in did not finish'));
  const token = await sessionFor(env, b.user);
  if (!token) return fail(502, `the sign-in brought a user id the Hub does not read: ${b.user.id}`);
  const w = b.user;
  return json({ token, user: await me(env, new URL(req.url), w.id, await signedInAdmin(env, w.id)) }, 200, 'no-store');
}

/** A person WorkOS just signed in: their row (made, or their picture taken again) and a new session of the Hub's own,
 * kept in their space. null when WorkOS brought a user id the Hub does not read. Browser, device and MCP sign-ins
 * (oauth.ts) all end here. */
export async function sessionFor(env: Env, w: WorkosUser): Promise<string | null> {
  // their profile, in their own space (people.ts): made the first time, its email and picture link taken again after
  await signedIn(env, w.id, {
    name: [w.first_name, w.last_name].filter(Boolean).join(' ') || (w.email ?? '').split('@')[0],
    avatar: w.profile_picture_url ?? null,
    email: w.email ?? null,
  });
  const secret = [...crypto.getRandomValues(new Uint8Array(32))].map((x) => x.toString(16).padStart(2, '0')).join('');
  // the token names its person, whose own space keeps the session (space.ts): checking it later reads no D1
  const token = `mh_${w.id}.${secret}`;
  if (!SESSION.test(token)) return null;
  await session(env, w.id, 'login', await hex(token));
  return token;
}

async function me(env: Env, u: URL, id: string, staff = false) {
  if (id === 'moga') return { id, name: 'MOGA', admin: true, creator: true };
  const p = await profileOf(env, id);
  if (!p) return null;
  const avatar = avatarUrl({ owner: id, owner_avatar: p.avatar, owner_updated: p.updated }, u.origin);
  // creator: may ask for a package to be listed on the Marketplace (creators.ts); its flags are the Marketplace's (D1)
  const r = (await env.DB.prepare(`SELECT trusted, creator FROM users WHERE id = ?`).bind(id).first()) ?? {};
  return { id, name: p.name, email: p.email, avatar, plan: await planOf(env, id), creator: staff || creatorOf(r), ...(staff ? { staff } : {}) };
}

const MAX_AVATAR = 512 * 1024;

async function setMe(env: Env, req: Request, u: URL, who: Who): Promise<Response> {
  if (who.admin) return fail(400, 'MOGA has no profile');
  const b = (await req.json().catch(() => ({}))) as { name?: string; avatar?: string | null };
  if (b.name !== undefined) {
    const name = String(b.name).trim();
    if (!name || name.length > 40) return fail(400, 'a name is 1 to 40 characters');
    await setProfile(env, who.id, { name });
  }
  if (b.avatar !== undefined) {
    let key: string | null = null;
    if (b.avatar) {
      const bytes = Uint8Array.from(atob(b.avatar.replace(/^data:[^,]*,/, '')), (c) => c.charCodeAt(0));
      const type = bytes[0] === 0x89 && bytes[1] === 0x50 ? 'image/png' : bytes[0] === 0xff && bytes[1] === 0xd8 ? 'image/jpeg' : '';
      if (!type) return fail(400, 'a picture is a PNG or a JPEG');
      if (bytes.length > MAX_AVATAR) return fail(413, 'a picture is at most 512 KB');
      key = `avatars/${who.id}`;
      await env.BLOBS.put(key, bytes, { httpMetadata: { contentType: type } });
    }
    await setProfile(env, who.id, { avatar: key });
  }
  return json(await me(env, u, who.id, who.staff), 200, 'no-store');
}

async function avatar(env: Env, id: string): Promise<Response> {
  const o = await env.BLOBS.get(`avatars/${id}`);
  if (!o) return fail(404, 'no picture');
  const b = new Uint8Array(await o.arrayBuffer());
  return new Response(b, { headers: { 'content-type': b[0] === 0x89 ? 'image/png' : 'image/jpeg', 'cache-control': 'public, max-age=86400', ...cors } });
}

async function myPackages(env: Env, u: URL, who: Who): Promise<Response> {
  // ?space=<org id>: an organization's of theirs
  const space = u.searchParams.get('space') ?? who.id;
  if (!may(who, space)) return fail(404, 'no such organization');
  const { results } = await env.DB.prepare(
    `SELECT p.*, v.hash, v.size, v.previews, v.placeholders, v.thumbs, v.manifest, ${OWNER} FROM packages p LEFT JOIN versions v ON v.name = p.name AND v.version = p.latest
     LEFT JOIN users u ON u.id = p.owner WHERE p.owner = ? ORDER BY p.updated_at DESC`,
  )
    .bind(space)
    .all();
  return json({ packages: results.map((r) => ({ ...card(r, u.origin), ...(r.review_reason ? { review_reason: r.review_reason } : {}) })) }, 200, 'no-store');
}

// Favorites: a signed-in person keeps packages on a list of their own, in their space (space-personal.ts); each
// package's tally counts how many keep it and writes that to its card (tally.ts, docs/decisions/hub.md#personal-spaces).
// A package taken off the Hub (unlisted, every version taken down, or deleted) stays on the list, marked unavailable,
// and can still be removed from it; it can no longer be added. One deleted whose name another took is shown deleted:
// the list names a package by when it was made.

/** Why a favorite can no longer be imported, or undefined while it can. */
const unavailable = (r: Row | undefined, born: string): 'deleted' | 'unlisted' | 'taken-down' | undefined =>
  !r || r.created_at !== born ? 'deleted' : !r.listed ? 'unlisted' : !r.latest ? 'taken-down' : undefined;

async function favorites(env: Env, u: URL, who: Who): Promise<Response> {
  const kept = (await personalAsk(env, who.id, { op: 'favorites' })).favorites ?? [];
  const rows = new Map<string, Row>();
  for (let i = 0; i < kept.length; i += 90) {
    const part = kept.slice(i, i + 90).map((f) => f.name);
    const { results } = await env.DB.prepare(
      `SELECT p.*, v.hash, v.size, v.previews, v.placeholders, v.thumbs, v.manifest, ${OWNER}
       FROM packages p LEFT JOIN versions v ON v.name = p.name AND v.version = p.latest
       LEFT JOIN users u ON u.id = p.owner
       WHERE p.name IN (${part.map(() => '?').join(',')})`,
    )
      .bind(...part)
      .all();
    for (const r of results) rows.set(String(r.name), r);
  }
  return json(
    {
      favorites: kept.map((f) => {
        const r = rows.get(f.name);
        const gone = unavailable(r, f.born);
        const same = r && r.created_at === f.born;
        return {
          name: f.name,
          title: same ? r.title : f.title,
          favorited: f.created,
          available: !gone,
          ...(gone ? { unavailable: gone } : {}),
          ...(same ? { package: card(r, u.origin) } : {}),
        };
      }),
    },
    200,
    'no-store',
  );
}

async function favorite(env: Env, who: Who, name: string, keep: boolean): Promise<Response> {
  if (who.admin) return fail(400, 'MOGA keeps no favorites');
  const p = await env.DB.prepare(`SELECT title, listed, latest, visibility, favorites, created_at FROM packages WHERE name = ?`)
    .bind(name)
    .first<{ title: string; listed: number; latest: string | null; visibility: string; favorites: number; created_at: string }>();
  if (keep) {
    if (!p) return fail(404, `no package ${name}`);
    if (!p.listed || !p.latest) return fail(410, `${name} is no longer on the hub`);
    if (p.visibility !== 'public') return fail(403, `${name} is private`);
  }
  // kept in their space in one step; its tally hears it at once (or from the space's alarm) and answers the count
  const r = await personalAsk(env, who.id, { op: 'favorite', user: who.id, name, keep, ...(keep ? { title: p!.title, born: p!.created_at } : {}) });
  return json({ name, favorited: keep, favorites: r.count ?? p?.favorites ?? 0 }, 200, 'no-store');
}

/** The package name after /v1/me/favorites/, or null. */
function favoritePath(pathname: string): string | null {
  if (!pathname.startsWith('/v1/me/favorites/')) return null;
  const name = pathname.slice('/v1/me/favorites/'.length).split('/').map(decodeURIComponent).join('/');
  return NAME.test(name) ? name : null;
}

async function logout(env: Env, req: Request): Promise<Response> {
  const t = (req.headers.get('authorization') ?? '').slice(7).trim();
  const user = SESSION.exec(t)?.[1];
  if (user && env.SPACES) {
    await session(env, user, 'logout', await hex(t));
    // the browser's WorkOS sign-in goes too, so signing in again can be someone else (workos.ts endBrowserSessions)
    // (only a session that is signed in gets here: logout comes after whoIs)
    await endBrowserSessions(env, user).catch((e: Error) => console.error(`workos sign-out ${user}: ${e.message}`));
  }
  return json({ ok: true }, 200, 'no-store');
}

const PACKAGE_ACTIONS = ['unlist', 'relist', 'cover'];

/** <name>[/<version>[/yank]] or <name>/<unlist|relist> after /v1/packages/, a name being @scope/name or name. */
function packagePath(rest: string): { name: string; version?: string; action?: string } | null {
  const s = rest.split('/').map(decodeURIComponent);
  const n = s[0].startsWith('@') ? 2 : 1;
  const name = s.slice(0, n).join('/');
  if (!NAME.test(name)) return null;
  if (s.length === n + 1 && PACKAGE_ACTIONS.includes(s[n])) return { name, action: s[n] };
  const [version, action, ...more] = s.slice(n);
  if (more.length || (version !== undefined && !VERSION.test(version))) return null;
  return { name, version, action };
}

/** The client's IP as Cloudflare saw it (the rate limits' key; a download counts once per IP a day). */
const ipOf = (req: Request) => req.headers.get('cf-connecting-ip') ?? 'local';

/** On UAT Hub, mark HTTP responses noindex so search engines never index staging; production responses stay untouched. */
function withUatHeaders(env: Env, res: Response): Response {
  if (env.MOGA_ENV !== 'uat' || res.status === 101) return res;
  if (res.headers.has('x-robots-tag')) return res;
  const out = new Response(res.body, res);
  out.headers.set('x-robots-tag', 'noindex, nofollow');
  return out;
}

const hub = {
  async fetch(req: Request, env: Env, ctx: Ctx): Promise<Response> {
    return withUatHeaders(env, await handle(req, env, ctx));
  },
};

async function handle(req: Request, env: Env, ctx: Ctx): Promise<Response> {
  const u = new URL(req.url);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (u.pathname === '/' || u.pathname === '/v1') {
    if (env.MOGA_ENV === 'uat')
      return json({ name: 'MOGA Hub', api: '/v1/packages', env: 'uat', ...(env.MOGA_DEPLOY_SHA ? { sha: env.MOGA_DEPLOY_SHA } : {}) }, 200, 'no-store');
    return json({ name: 'MOGA Hub', api: '/v1/packages' });
  }
  // live sync: a copy's WebSocket goes to its project's room, which checks who it is (room.ts)
  const room = /^\/v1\/rooms\/([A-Za-z0-9_-]{8,64})$/.exec(u.pathname);
  if (room) {
    if (!env.ROOMS) return fail(503, 'live sync is not available on this Hub');
    if (req.headers.get('upgrade')?.toLowerCase() !== 'websocket') return fail(426, 'open a WebSocket to a room');
    return env.ROOMS.get(env.ROOMS.idFromName(room[1]!)).fetch(req);
  }
  // a chunk or a blob is read by its hash, so opening or pulling a project reads one per file and saving one sends one
  // per changed file: those count against READS, which allows a whole project at once, and everything else against RATE
  const limiter = /^\/v1\/(chunks|blobs)\//.test(u.pathname) && req.method !== 'POST' ? env.READS : env.RATE;
  if (limiter) {
    if (!(await limiter.limit({ key: ipOf(req) })).success) {
      const r = fail(429, 'too many requests; try again in a minute');
      r.headers.set('retry-after', '60');
      return r;
    }
  }
  try {
    const pr =
      // acting as MOGA (x-moga-as: moga) is for the admin token and staff: anyone else is refused before any route
      (await asMogaRefused(req, env)) ??
      (await auditRoute(req, env, u)) ??
      (await carryRoute(req, env, u)) ??
      (await feedbackRoute(req, env, u)) ??
      (await curvePresetRoute(req, env, u)) ??
      (await coverRoute(req, env, u)) ??
      // public links (before orgs and projects, which answer 404 to paths of theirs they do not know)
      (await shareRoute(req, env, ctx, u)) ??
      (await orgRoute(req, env, u)) ??
      (await reviewRoute(req, env, u)) ??
      (await projectRoute(req, env, ctx, u)) ??
      (await sealRoute(req, env, u)) ??
      (await rekeyRoute(req, env, u)) ??
      (await keyringRoute(req, env, u)) ??
      (await tagRoute(req, env, u)) ??
      (await registryRoute(req, env, u, (name, as) => (as === 'download' ? countDownload(env, name, ipOf(req), null) : countModuleLoad(env, name)))) ??
      // the agent routes answer from the public ones above, as a request from outside would
      // an agent signing in as a person (oauth.ts), and the signed-in MCP server it then reaches (mcp-projects.ts)
      (await oauthRoute(req, u, env, sessionFor)) ??
      (await projectsMcpRoute(req, u, env, (p, init) =>
        hub.fetch(
          new Request(new URL(p, u.origin), { ...init, headers: { 'cf-connecting-ip': ipOf(req), ...(init?.headers as Record<string, string>) } }),
          env,
          ctx,
        ),
      )) ??
      (await agentRoute(req, u, (p) => hub.fetch(new Request(new URL(p, u.origin), { headers: { 'cf-connecting-ip': ipOf(req) } }), env, ctx)));
    if (pr) return pr;
    if (req.method === 'GET') {
      if (u.pathname === '/v1/packages') return await search(env, u);
      if (u.pathname === '/v1/items') return await items(env, u);
      const ip = itemPreviewPath(u.pathname);
      if (ip) return await itemPreview(env, req, ip);
      const mf = mediaFilePath(u.pathname);
      if (mf) return await mediaFile(env, req, mf, (name) => ctx.waitUntil(countDownload(env, name, ipOf(req), req.headers.get('x-moga-project'))));
      const b = /^\/v1\/blobs\/([^/]+)$/.exec(u.pathname);
      if (b) return await blob(env, ctx, req, b[1]);
      const st = /^\/v1\/stage\/([^/]+)$/.exec(u.pathname);
      if (st) return await stage(env, st[1]);
      const av = /^\/v1\/avatars\/([^/]+)$/.exec(u.pathname);
      if (av) return await avatar(env, decodeURIComponent(av[1]));
      if (u.pathname.startsWith('/v1/packages/')) {
        const p = packagePath(u.pathname.slice('/v1/packages/'.length));
        if (!p || p.action) return fail(404, 'not found');
        return p.version ? await manifest(env, p.name, p.version) : await info(env, req, u, p.name);
      }
      if (u.pathname === '/v1/auth/authorize') return authorize(env, u);
      if (u.pathname === '/v1/me' || u.pathname === '/v1/me/packages' || u.pathname === '/v1/me/favorites') {
        const who = await whoIs(req, env);
        if (!who) return fail(401, 'not signed in');
        if (u.pathname === '/v1/me/favorites') return await favorites(env, u, who);
        return u.pathname === '/v1/me' ? json(await me(env, u, who.id, who.staff), 200, 'no-store') : await myPackages(env, u, who);
      }
      return fail(404, 'not found');
    }
    if (req.method === 'POST') {
      if (u.pathname === '/v1/auth/device') return await device(env);
      if (u.pathname === '/v1/auth/token') return await token(env, req);
      const who = await whoIs(req, env);
      if (!who) return fail(401, 'sign in first (hub_sign_in)');
      if (u.pathname === '/v1/auth/logout') return await logout(env, req);
      if (u.pathname === '/v1/me') return await setMe(env, req, u, who);
      if (u.pathname === '/v1/me/creator') return await becomeCreator(env, req, who);
      if (u.pathname === '/v1/packages') return await publish(env, req, who);
      const mip = mediaInfoPath(u.pathname);
      if (mip) return await setItemInfo(env, req, who, mip);
      const ipp = itemPreviewPath(u.pathname);
      if (ipp) return await setItemPreview(env, req, who, ipp);
      if (u.pathname.startsWith('/v1/packages/')) {
        const p = packagePath(u.pathname.slice('/v1/packages/'.length));
        if (p?.version && p.action === 'yank') return await yank(env, req, who, p.name, p.version);
        if (p && !p.version && p.action === 'cover') return await setCover(env, req, u, who, p.name, false);
        if (p && !p.version && p.action) return await setListed(env, who, p.name, p.action === 'relist');
      }
      return fail(404, 'not found');
    }
    const fav = favoritePath(u.pathname);
    if (fav && (req.method === 'PUT' || req.method === 'DELETE')) {
      const who = await whoIs(req, env);
      if (!who) return fail(401, 'sign in first');
      return await favorite(env, who, fav, req.method === 'PUT');
    }
    if (req.method === 'DELETE') {
      const p = u.pathname.startsWith('/v1/packages/') ? packagePath(u.pathname.slice('/v1/packages/'.length)) : null;
      if (!p || p.version || (p.action && p.action !== 'cover')) return fail(404, 'not found');
      const who = await whoIs(req, env);
      if (!who) return fail(401, 'sign in first');
      return p.action === 'cover' ? await setCover(env, req, u, who, p.name, true) : await remove(env, who, p.name);
    }
    return fail(405, 'method not allowed');
  } catch (e) {
    console.error(e);
    return fail(500, 'the hub failed; try again');
  }
}
export default hub;
