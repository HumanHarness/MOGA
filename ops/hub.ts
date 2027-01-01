// The online library from a project (FR1.2): search MOGA Hub, look at a package, import one, see what has newer
// versions, and publish. Everything here is optional: renders, previews and the local library never call it, and an
// imported package is the project's own copy (packages.ts), so being offline only hides the online section.
// The Hub is hub.trymoga.app, or MOGA_HUB_URL (a local copy while testing). Publishing needs an account: signing in
// (WorkOS's device flow: a code confirmed in the browser with Google or GitHub) leaves a session token in the MOGA
// home (hub.json), sent with every call; who calls go as (the person, or MOGA: a staff member acting for it) is ops/hub-session.ts.
import { modulesOf, readBuilds } from '../core/component-builds.ts';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Project } from './project.ts';
import { type ProjectEntry } from './projects.ts';
import { addPrebuilt, BUILT, canBundle, contentKey, contentKeyOf } from './components.ts';
import { importPackage, records, packageStatus, type ImportResult } from './packages.ts';
import type { Convert } from './bundle-compositions.ts';
import { bundleRecords, bundleStatus, importBundle, type BundleImport } from './bundles.ts';
import { importSource, sourceRecords, sourceStatus, type SourceImport } from './source-packages.ts';
import { CHUNK, componentFolders, joinMedia, readAny, splitMedia, type PackageKind, type Remote } from './package-format.ts';
import { projectItems, takeItems } from './project-items.ts';
import { openProjectPackage, type PackageOrigin } from './project-package.ts';
import { placeholderOf } from './placeholder.ts';
import { download, downloadGroup, type Download } from './download.ts';
import type { MediaInfo } from './media-meta.ts';

export { actAsMoga, actingAsMoga, adminAuthed, asMoga, asMogaFor, authed, HUB_AS, hubUrl, session, token, type HubAs, type HubUser } from './hub-session.ts';
import { authed, hubUrl, saveSession, session, surfaceHeader, token, type HubUser } from './hub-session.ts';
import { mogaAgent } from './user-agent.ts';
import { Data, Duration, Effect, Schedule } from 'effect';
import { coded } from '../core/error-code.ts';

export type HubCard = {
  name: string;
  tag: string;
  kind: string;
  title: string;
  description: string;
  license: string;
  /** What the Marketplace finds it by (ops/tags.ts); an older Hub sends none. */
  tags?: string[];
  /** A component package: what it shows, as describe said it where it was packed. */
  described?: string;
  version: string;
  hash: string;
  size: number;
  /** downloads of all time: its package file or a shadcn item, once per IP a day */
  imports: number;
  /** loads of its components as ES modules (/m/), counted apart from downloads and read by no ranking */
  module_loads?: number;
  /** how many projects imported it */
  projects?: number;
  /** how many people keep it as a favorite */
  favorites?: number;
  /** downloads in the last 7 days (on the hot and rising rankings) */
  recent?: number;
  /** true when the publisher chose the cover (previews then show it in both themes) */
  cover?: boolean;
  /** a bundle's library folder, where it was packed from */
  folder?: string;
  /** what a bundle holds, by kind (component, skill, rule); a project's compositions, components and media */
  contents?: Record<string, number>;
  /** a project's compositions by name, the one its cover shows first */
  compositions?: string[];
  /** false once its publisher took it off the Hub (hub_unlist) */
  listed?: boolean;
  /** private: in no list, reachable by its URLs; public once MOGA approves a request (hub_request_public) */
  visibility?: 'public' | 'private';
  /** the request to make it public: pending, approved or rejected (with review_reason, shown to its owner) */
  review?: 'pending' | 'approved' | 'rejected';
  review_reason?: string;
  publisher?: { name: string; avatar?: string };
  updated: string;
  /** light and dark covers (the settled last frame), when the package has them */
  previews: Record<string, string>;
  /** each cover's blurred stand-in by theme (a ThumbHash in base64, ops/placeholder.ts), shown until it loads */
  placeholders?: Record<string, string>;
  /** the same covers 640 pixels wide as WebP (ops/thumb.ts), for a card; none for one published before them */
  thumbs?: { light?: string; dark?: string };
};
/** One thing a package holds (hub_items): a bundle's item, or a component package's one component (whole). */
export type HubItem = {
  kind: string;
  name: string;
  title: string;
  description: string;
  whole: boolean;
  package: HubCard;
  /** a media item: what it is (media-meta.ts), and where to hear it or see its frames */
  media?: MediaInfo;
  audio?: string;
  sprite?: string;
  /** a media item: the file itself, whole */
  file?: string;
};
export type HubVersion = { version: string; hash: string; size: number; state: 'listed' | 'yanked'; reason?: string; published: string; url?: string };
export type HubInfo = HubCard & { versions: HubVersion[]; items?: Omit<HubItem, 'whole' | 'package'>[] };

/** How long a request to the Hub may take (a JSON call; one sending bytes, such as a chunk, longer), and the first
 * wait before asking again. Tests shorten them. */
export const hubCall = { ms: 60_000, bytesMs: 300_000, backoffMs: 500, retries: 2 };
/** A Hub request worth asking again: the network, a timeout, 408, 429 or 5xx. */
class Again extends Data.TaggedError('Again')<{ error: Error; after?: number }> {}
/** The Hub's answer to a request it will not do (4xx): the same answer again. */
class Refused extends Data.TaggedError('Refused')<{ error: Error }> {}
/** A request the Hub answered and did not do: its HTTP status beside its reason. An error that never reached the Hub
 * (the network, a timeout) has none, so what the Hub said is read from `status`, never from the message, which may
 * name the Hub's address (unreachable). */
export type HubAnswer = Error & { status: number };
export const hubAnswer = (status: number, message: string, res?: Response): HubAnswer => {
  const s = Number(res?.headers.get('retry-after'));
  return Object.assign(new Error(message), { status, ...(s > 0 ? { afterMs: s * 1000 } : {}) });
};
/** How long the Hub said to wait before asking again (ms), of a request it turned away. */
export const hubAfter = (e: unknown): number | undefined => (e as { afterMs?: number } | null)?.afterMs;
/** The HTTP status the Hub answered a failed request with; undefined when it never answered. */
export const hubStatus = (e: unknown): number | undefined => {
  const s = (e as { status?: unknown } | null)?.status;
  return typeof s === 'number' ? s : undefined;
};
/** What the Hub refused for: an organization that keeps nothing new until its owner pays (hub/plans.ts closedSpace), coded
 * so the Studio words it; undefined for any other answer. */
export const orgClosed = (message: string, body: { closed?: unknown } | undefined): HubAnswer | undefined =>
  body?.closed === 'suspended' || body?.closed === 'pending'
    ? Object.assign(coded(body.closed === 'suspended' ? 'cloud/org_suspended' : 'cloud/org_unpaid', {}, message), { status: 413 })
    : undefined;
const unreachable = (e: unknown) => {
  // a browser says only "Load failed" or "Failed to fetch": its name and cause, where it gives one, say a little more
  const err = e as Error & { cause?: unknown };
  const cause = err.cause instanceof Error ? err.cause.message : err.cause ? String(err.cause) : '';
  return coded(
    'hub/offline',
    {},
    `the online library is unreachable (offline?): ${err.message}${cause ? ` (${cause})` : ''} [${err.name}, ${new URL(hubUrl()).host}]`,
  );
};
/** A request to the Hub, its JSON answer, or the Hub's reason. It has a time (hubCall). One that changes nothing or
 * sets a thing whole (GET, HEAD, PUT, DELETE) is asked again after the network, a timeout or a busy Hub, as
 * Retry-After says, else after a growing jittered wait; a POST is asked once, as it may have been done. `init.signal`
 * stops it. */
export async function call<T>(p: string, init?: RequestInit): Promise<T> {
  const method = (init?.method ?? 'GET').toUpperCase();
  const ms = init?.body && typeof init.body !== 'string' ? hubCall.bytesMs : hubCall.ms;
  const once = Effect.tryPromise({
    try: async (stop) => {
      const res = await fetch(hubUrl() + p, {
        ...init,
        signal: init?.signal ? AbortSignal.any([init.signal, stop]) : stop,
        headers: { ...mogaAgent(), ...surfaceHeader(), ...init?.headers },
      });
      return { res, text: await res.text() };
    },
    catch: (e) => new Again({ error: unreachable(e) }),
  }).pipe(
    Effect.timeoutOrElse({
      duration: ms,
      orElse: () => Effect.fail(new Again({ error: new Error(`the online library did not answer within ${ms / 1000} s`) })),
    }),
    Effect.flatMap(({ res, text }): Effect.Effect<T, Again | Refused> => {
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        body = undefined;
      }
      if (res.ok) return Effect.succeed(body as T);
      const said = (body as { error?: string })?.error ?? `the online library answered ${res.status}`;
      const error = orgClosed(said, body as { closed?: unknown } | undefined) ?? hubAnswer(res.status, said, res);
      if (res.status !== 408 && res.status !== 429 && res.status < 500) return Effect.fail(new Refused({ error }));
      const after = Number(res.headers.get('retry-after'));
      return Effect.fail(new Again({ error, ...(Number.isFinite(after) && after > 0 ? { after: Math.min(30_000, after * 1000) } : {}) }));
    }),
  );
  const again = ['GET', 'HEAD', 'PUT', 'DELETE'].includes(method) ? hubCall.retries : 0;
  const wait = Schedule.exponential(hubCall.backoffMs).pipe(
    Schedule.modifyDelay(({ input, duration }) => Effect.succeed((input as Again).after ?? Duration.toMillis(duration) * (0.5 + Math.random() / 2))),
  );
  return Effect.runPromise(
    once.pipe(
      Effect.retry({ schedule: wait, times: again, while: (e) => e._tag === 'Again' }),
      Effect.mapError((e) => e.error),
    ),
    init?.signal ? { signal: init.signal } : undefined,
  ).catch((e) => {
    throw init?.signal?.aborted ? (init.signal.reason ?? new Error('cancelled')) : e;
  });
}
export const enc = (name: string) => name.split('/').map(encodeURIComponent).join('/');

/** How the Hub can order a search (hub/worker.ts RANKINGS): updated (the default), new, hot (downloads in the last 7
 * days), rising (the gain over the week before), downloads (all time) or favorites. */
export const HUB_SORTS = ['updated', 'new', 'hot', 'rising', 'downloads', 'favorites'] as const;
export type HubSort = (typeof HUB_SORTS)[number];

/** Listed packages matching words in their name, title, description or tag; with none, every one, in `sort` order.
 * With no kind the Hub lists components and bundles, the packages one imports into a project; projects only when asked
 * (kind project), so a MOGA that cannot open one never sees it. */
/** What hub_search narrows to: one kind, or all (projects too; none lists components and bundles). */
export type SearchKind = PackageKind | 'all';

export async function search(
  query = '',
  limit = 30,
  sort: HubSort = 'updated',
  kind?: SearchKind,
  offset = 0,
  tag?: string,
): Promise<{ packages: (HubCard & { imported?: { tag: string; version: string } })[] }> {
  const ask = (k?: PackageKind | 'all') =>
    call<{ packages: HubCard[] }>(
      `/v1/packages?q=${encodeURIComponent(query)}&limit=${limit}${sort === 'updated' ? '' : `&sort=${sort}`}${k ? `&kind=${k}` : ''}${offset ? `&offset=${offset}` : ''}${tag ? `&tag=${encodeURIComponent(tag)}` : ''}`,
    );
  if (kind !== 'all') return ask(kind);
  // a Hub from before all refuses it: its components and bundles, then its projects, a page of each
  return ask('all').catch(async (e: Error) => {
    if (!/kind is one of/.test(e.message)) throw e;
    const [rest, projects] = await Promise.all([ask(), ask('project')]);
    return { packages: [...rest.packages, ...projects.packages] };
  });
}

/** The Marketplace's hot tags: the tags most listed packages carry, lifted by their downloads in the last 30 days. */
export async function hotTags(limit = 12, kind?: PackageKind | 'all'): Promise<{ tags: { tag: string; packages: number; downloads: number }[] }> {
  return call(`/v1/tags/hot?limit=${limit}${kind ? `&kind=${kind}` : ''}`);
}

/** Search, marking what this project already imported (and under which tag, at which version). */
export async function searchFor(p: Project, query = '', limit = 30, sort: HubSort = 'updated', kind?: SearchKind, offset = 0, tag?: string) {
  const mine = new Map([
    ...Object.entries(records(p)).map(([tag, r]) => [r.name, { tag, version: r.version }] as const),
    ...Object.values(bundleRecords(p)).map((r) => [r.name, { tag: r.folder, version: r.version }] as const),
    ...Object.values(sourceRecords(p)).map((r) => [r.name, { tag: '', version: r.version }] as const),
  ]);
  const r = await search(query, limit, sort, kind, offset, tag);
  return { packages: r.packages.map((c) => (mine.has(c.name) ? { ...c, imported: mine.get(c.name) } : c)) };
}

/** What the listed packages hold, one by one (each component, skill, rule, colour look and token, a bundle's too), in
 * their packages' `sort` order, narrowed to one kind; each marked imported when this project has it. */
export async function itemsFor(
  p: Project,
  o: { query?: string; kind?: string; type?: string; use?: string; limit?: number; offset?: number; sort?: HubSort } = {},
) {
  // source: an official pack's skill too, which an older MOGA cannot read
  const qs = new URLSearchParams({ q: o.query ?? '', limit: String(o.limit ?? 30), source: '1' });
  if (o.offset) qs.set('offset', String(o.offset));
  if (o.kind) qs.set('kind', o.kind);
  // with no kind, every item this MOGA imports: a media package's too
  else qs.set('media', '1');
  if (o.type) qs.set('type', o.type);
  if (o.use) qs.set('use', o.use);
  if (o.sort && o.sort !== 'updated') qs.set('sort', o.sort);
  const r = await call<{ items: HubItem[] }>(`/v1/items?${qs}`);
  const bundles = bundleRecords(p);
  const tags = new Set(Object.values(records(p)).map((rec) => rec.name));
  const sources = sourceRecords(p);
  return {
    items: r.items.map((i) => {
      const rec = bundles[i.package.name];
      const key = `${i.kind}:${i.name}`;
      // an item imported under another tag (its own was taken here) is filed by that tag
      const here = i.package.kind === 'source' ? !!sources[i.package.name] : i.whole ? tags.has(i.package.name) : !!rec?.items[rec.as?.[key] ?? key];
      // what hub_import takes to bring just this one in
      const ref = i.whole ? i.package.name : `${i.package.name} --items ${i.kind}:${i.name}`;
      // a layer, once imported, goes into a composition with add_elements { items: [{ package: place }] }
      const place = i.kind === 'layer' ? `${i.package.name}/${i.name}` : undefined;
      return { ...i, import: ref, ...(place ? { place } : {}), ...(here ? { imported: true } : {}) };
    }),
  };
}

// signed in, so its owner also reads why a request was rejected
export const info = (name: string) => call<HubInfo>(`/v1/packages/${enc(name)}`, { headers: authed() });

/** One package as info gives it, with what this project has of it: the package (imported, as search says) and, of a
 * bundle's or a project's items, each one brought in (imported), and what hub_import takes to bring just that one in
 * (import; a source package's layer or skill comes with its package). */
export async function infoFor(p: Project, name: string) {
  const { items: listed, ...r } = await info(name);
  // a project package is listed whole: what it holds is in its manifest
  const m = r.kind === 'project' && r.version ? await manifestOf(r.name, r.version) : undefined;
  const items =
    m?.compositions && !listed?.length
      ? projectItems(
          { files: m.files, compositions: m.compositions, remote: m.remote },
          (rel) => `${hubUrl()}/v1/items/${m.hash}/media/${encodeURIComponent(rel)}/file`,
        )
      : listed;
  const rec = bundleRecords(p)[r.name];
  const own = Object.entries(records(p)).find(([, x]) => x.name === r.name);
  const source = sourceRecords(p)[r.name];
  const imported = own
    ? { tag: own[0], version: own[1].version }
    : rec
      ? { tag: rec.folder, version: rec.version }
      : source
        ? { tag: '', version: source.version }
        : undefined;
  return {
    ...r,
    ...(imported ? { imported } : {}),
    ...(items
      ? {
          items: items.map((i) => {
            const key = `${i.kind}:${i.name}`;
            const here = r.kind === 'source' ? source : rec?.items[rec.as?.[key] ?? key];
            return { ...i, import: r.kind === 'source' ? r.name : `${r.name} --items ${key}`, ...(here ? { imported: true } : {}) };
          }),
        }
      : {}),
  };
}

/** name or name@version (the newest listed one when none is given). */
export function parseRef(ref: string): { name: string; version?: string } {
  const at = ref.lastIndexOf('@');
  return at > 0 ? { name: ref.slice(0, at), version: ref.slice(at + 1) } : { name: ref };
}

/** A package downloaded from MOGA Hub, checked and imported by importFetched: apart, so the download is made before the
 * project's lock is taken. */
export type HubFetch = { bytes: Uint8Array; url: string; builds?: Record<string, string> };

/**
 * A package's components' modules by tag, from the Hub (GET /v1/builds/<hash>, built
 * exactly as MOGA builds them). The web version cannot bundle, so a component in TypeScript, JSX or with imports
 * imports and draws with these; where MOGA bundles itself, or the package has no component, none are asked for. A Hub
 * that has none leaves the import to say why it cannot build.
 */
export async function hubBuilds(hub: string, bytes: Uint8Array): Promise<Record<string, string> | undefined> {
  const m = readAny(bytes).manifest;
  if (!componentFolders(m).length || canBundle()) return undefined;
  try {
    const r = await fetch(`${hub}/v1/builds/${m.hash}`);
    if (!r.ok) return undefined;
    return modulesOf(readBuilds(await r.json(), m.hash));
  } catch {
    return undefined;
  }
}

/** Each component of a package that has a build, by the content of its folder: made known (addPrebuilt), so its import
 * checks it builds and its layers draw where esbuild is not. */
export function prebuild(bytes: Uint8Array, builds: Record<string, string> | undefined): [tag: string, key: string, code: string][] {
  if (!builds) return [];
  const { manifest: m, files } = readAny(bytes);
  const built: [string, string, string][] = [];
  for (const [tag, prefix] of componentFolders(m)) {
    const code = builds[tag];
    if (typeof code !== 'string') continue;
    const own = Object.fromEntries(Object.entries(files).flatMap(([rel, b]) => (rel.startsWith(prefix) ? [[rel.slice(prefix.length), b]] : [])));
    const key = contentKeyOf(own);
    addPrebuilt({ [key]: code });
    built.push([tag, key, code]);
  }
  return built;
}
/** Keeps each build beside the component it was made for (a dot folder: not part of it), so it still draws after a
 * reload (moduleCode). Under its own tag, or the one it was imported as; only a folder still holding those exact files. */
export function keepBuilds(projectDir: string, built: [string, string, string][], as?: string): void {
  for (const [tag, key, code] of built) {
    for (const t of new Set([as, tag])) {
      if (!t) continue;
      const dir = path.join(projectDir, 'components', t);
      if (!fs.existsSync(dir) || contentKey(dir) !== key) continue;
      const f = path.join(dir, BUILT, `${key}.js`);
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, code);
      break;
    }
  }
}
/** Downloads a version from the Hub (download.ts: progress, resumed after a dropped connection, retried, cancellable)
 * and checks it is that version: every file's hash and the package hash it is listed under. Items of a project package
 * (items) come as a bundle of just those, with only the media they use (project-items.ts). */
export async function fetchFromHub(
  p: Pick<Project, 'dir'>,
  ref: string,
  o: { onProgress?: (d: Download) => void; signal?: AbortSignal; items?: string[]; convert?: Convert } = {},
): Promise<HubFetch> {
  const { name, version } = parseRef(ref);
  const pkg = await info(name);
  const v = version ? pkg.versions.find((x) => x.version === version) : pkg.versions.find((x) => x.version === pkg.version);
  if (!v) throw new Error(version ? `${name} has no version ${version}` : `${name} has no listed version`);
  if (v.state !== 'listed') throw new Error(`${name}@${v.version} was taken down${v.reason ? `: ${v.reason}` : ''}`);
  const url = `${hubUrl()}/v1/blobs/${v.hash}`;
  const dir = path.resolve(p.dir);
  // an opaque id for this project, so the Hub can count projects without learning anything about them
  const project = crypto.createHash('sha256').update(`moga-project:${dir}`).digest('base64url').slice(0, 22);
  // the package and its media's pieces are many downloads: one entry for all of them (hub:<name>), told as one, so a
  // bar shows how far the whole has got instead of starting over with each piece. Its size is the package's and its
  // media's, read from the version's manifest beside the package's download; until then it is not known.
  const some = pkg.kind === 'project' && !!o.items?.length;
  const all = downloadGroup(`hub:${name}`, `${name}@${v.version}`, null, { project: dir, signal: o.signal, onProgress: o.onProgress });
  const sizeOf = (remote: Remote | undefined) => (typeof v.size === 'number' && v.size > 0 ? v.size : 0) + mediaSize(remote ?? {});
  void call<{ remote?: Remote }>(`/v1/packages/${enc(name)}/${encodeURIComponent(v.version)}`, { headers: authed() })
    .then((m) => !some && all.total(sizeOf(m.remote)))
    .catch(() => {});
  /** A part's bytes as they come, into the whole. */
  const counted = () => {
    let seen = 0;
    return (d: Download) => {
      if (d.received > seen) all.add(d.received - seen);
      seen = Math.max(seen, d.received);
    };
  };
  try {
    const bytes = await download(url, {
      label: `${name}@${v.version}`,
      project: dir,
      headers: { 'x-moga-project': project },
      key: `hub-${v.hash.replace(/^sha256-/, '').slice(0, 32)}`,
      ...(typeof v.size === 'number' && v.size > 0 ? { size: v.size } : {}),
      check: (b) => {
        const m = readAny(b).manifest;
        if (m.hash !== v.hash) throw new Error(`it is ${m.hash}, not ${v.hash}`);
      },
      onProgress: counted(),
      signal: all.signal,
    });
    // a bundle's video and sound are kept apart on the Hub, in pieces: fetched one by one, each checked, then put back
    const { remote } = readAny(bytes);
    // the package is in: its own size is now known for certain, and its media's from it
    const sized = (media: Remote) => all.total(Math.max(bytes.length, typeof v.size === 'number' ? v.size : 0) + mediaSize(media));
    const pieces = new Map<string, Uint8Array>();
    const fetchPieces = async (media: Remote) => {
      sized(media);
      for (const [rel, r] of Object.entries(media))
        for (const [i, h] of r.chunks.entries())
          if (!pieces.has(h))
            pieces.set(
              h,
              await download(`${hubUrl()}/v1/chunks/${h}?package=${encodeURIComponent(v.hash)}`, {
                label: `${name}@${v.version}: ${rel}`,
                project: dir,
                key: `hub-${h.slice(7, 39)}`,
                size: Math.min(CHUNK, r.size - i * CHUNK),
                sha256: h,
                onProgress: counted(),
                signal: all.signal,
              }),
            );
    };
    if (some) {
      const media = async (rels: string[]) => {
        const used = Object.fromEntries(rels.map((rel) => [rel, remote[rel]!]));
        await fetchPieces(used);
        return Object.fromEntries(rels.map((rel) => [rel, Buffer.concat(used[rel]!.chunks.map((h) => pieces.get(h)!))]));
      };
      const bundle = await takeItems(bytes, o.items!, { convert: o.convert, media });
      all.end();
      return { bytes: bundle, url, builds: await hubBuilds(hubUrl(), bytes) };
    }
    await fetchPieces(remote);
    all.end();
    return { bytes: pieces.size ? joinMedia(bytes, (_rel, _i, h) => pieces.get(h)!) : bytes, url, builds: await hubBuilds(hubUrl(), bytes) };
  } catch (e) {
    all.end(e);
    throw e;
  }
}
/** The bytes a package's media come to on the Hub: each piece once, as they are fetched. */
function mediaSize(remote: Remote): number {
  const seen = new Map<string, number>();
  for (const r of Object.values(remote)) for (const [i, h] of r.chunks.entries()) seen.set(h, Math.min(CHUNK, r.size - i * CHUNK));
  return [...seen.values()].reduce((n, x) => n + x, 0);
}
/** What importing a project package gives: a new project, opened from it (the open one is never changed). */
export type ProjectOpened = ProjectEntry & { later?: number; from: PackageOrigin; opened: true };
export async function importFetched(
  p: Project,
  { bytes, url, builds }: HubFetch,
  o: { as?: string; replace?: boolean; items?: string[]; convert?: Convert } = {},
): Promise<ImportResult | BundleImport | ProjectOpened | SourceImport> {
  const kind = readAny(bytes).manifest.kind;
  if (kind === 'project') {
    if (o.replace) throw new Error('a project opens whole as a new project; replace is for what goes into this one (items)');
    return { ...openProjectPackage(bytes, { url, name: o.as }), opened: true };
  }
  if (kind === 'source') {
    if (o.items?.length || o.as) throw new Error('a source package comes whole, under its name: items and as pick from a bundle');
    return importSource(p, bytes, { replace: o.replace, url });
  }
  // where esbuild is not (the web version), its components import and draw with the Hub's builds of them
  const built = prebuild(bytes, builds);
  if (kind === 'bundle' || kind === 'media') {
    const r = await importBundle(p, bytes, { replace: o.replace, url, folder: o.as, items: o.items, convert: o.convert });
    keepBuilds(p.dir, built);
    return r;
  }
  if (o.items?.length) throw new Error('items picks from a bundle; this package is one component, import it whole');
  const r = importPackage(p, bytes, { as: o.as, replace: o.replace, url });
  keepBuilds(p.dir, built, o.as);
  return r;
}
export async function importFromHub(
  p: Project,
  ref: string,
  o: { as?: string; replace?: boolean; items?: string[]; convert?: Convert } = {},
): Promise<ImportResult | BundleImport | ProjectOpened | SourceImport> {
  return importFetched(p, await fetchFromHub(p, ref, { items: o.items, convert: o.convert }), o);
}

export type Outdated = {
  /** the component's tag, or a bundle's folder */
  tag: string;
  name: string;
  version: string;
  latest: string | null;
  /** Changed here since it was imported. A project has none: a newer version opens beside it as a new project. */
  modified?: boolean;
  takenDown?: string;
  bundle?: boolean;
  /** Items taken from a project package: hub_import <name> with these items updates them (without, it opens the project). */
  items?: string[];
  /** The project itself, opened from this project package (moga.json from): tag is empty, and hub_import <name> opens
   * the newer one as a new project, never over this one. The Hub's newest has another version, or the same version
   * with other content (hash). */
  project?: true;
};

/** Each imported package the Hub has a newer version of, or took down, and the project package the project itself was
 * opened from when the Hub's newest is another; a package the Hub never had is left out. */
export async function outdated(p: Project, o: { project?: boolean } = {}): Promise<Outdated[]> {
  const out: Outdated[] = [];
  const from = (p.config as { from?: PackageOrigin }).from;
  if (from?.package) {
    const pkg = await info(from.package).catch((e: Error) => {
      if (/no package/.test(e.message)) return null;
      throw e;
    });
    const mine = pkg?.versions.find((v) => v.version === from.version);
    const down = mine?.state === 'yanked' ? (mine.reason ?? 'taken down') : undefined;
    if (pkg && (pkg.version !== from.version || (pkg.hash && pkg.hash !== from.hash) || down))
      out.push({ tag: '', name: from.package, version: from.version, latest: pkg.version ?? null, project: true, ...(down ? { takenDown: down } : {}) });
  }
  if (o.project) return out;
  const all = [
    ...packageStatus(p).map((s) => ({ tag: s.tag, name: s.name, version: s.version, modified: s.modified })),
    ...bundleStatus(p).map((s) => ({ tag: s.folder, name: s.name, version: s.version, modified: s.modified, bundle: true })),
    ...sourceStatus(p).map((s) => ({ tag: '', name: s.name, version: s.version, modified: s.modified })),
  ];
  for (const s of all) {
    let pkg: HubInfo;
    try {
      pkg = await info(s.name);
    } catch (e) {
      if (/no package/.test((e as Error).message)) continue;
      throw e;
    }
    const mine = pkg.versions.find((v) => v.version === s.version);
    const latest = pkg.version ?? null;
    const down = mine?.state === 'yanked' ? (mine.reason ?? 'taken down') : undefined;
    const items = 'bundle' in s && pkg.kind === 'project' ? { items: Object.keys(bundleRecords(p)[s.name]!.items) } : {};
    if (latest !== s.version || down) out.push({ ...s, ...items, latest, ...(down ? { takenDown: down } : {}) });
  }
  return out;
}

/** Sends the pieces of a bundle's media the Hub lacks (each at most CHUNK bytes, a few at once, retried), so the package
 * that lists them can be published. */
async function sendPieces(media: Record<string, Uint8Array>, remote: Record<string, { chunks: string[] }>): Promise<void> {
  const where = new Map<string, Uint8Array>();
  for (const [rel, r] of Object.entries(remote)) if (media[rel]) r.chunks.forEach((h, i) => where.set(h, media[rel].subarray(i * CHUNK, (i + 1) * CHUNK)));
  const all = [...where.keys()];
  const lacking: string[] = [];
  for (let i = 0; i < all.length; i += 1000) {
    const r = await call<{ missing: string[] }>('/v1/chunks/missing', {
      method: 'POST',
      body: JSON.stringify({ hashes: all.slice(i, i + 1000) }),
      headers: { ...authed(), 'content-type': 'application/json' },
    });
    lacking.push(...r.missing);
  }
  const one = async (h: string) => {
    for (let attempt = 1; ; attempt++) {
      try {
        await call(`/v1/chunks/${h}`, {
          method: 'PUT',
          body: where.get(h) as unknown as BodyInit,
          headers: { ...authed(), 'content-type': 'application/octet-stream' },
        });
        return;
      } catch (e) {
        if (attempt >= 4) throw e;
        await new Promise((res) => setTimeout(res, 300 * 2 ** attempt));
      }
    }
  };
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(4, lacking.length) }, async () => {
      while (next < lacking.length) await one(lacking[next++]);
    }),
  );
}

export type Published = { name: string; version: string; hash: string; latest?: string; already?: boolean; visibility?: 'public' | 'private'; review?: string };

/** Sends a packed package to the Hub: private (in no list) unless its publisher is trusted, or with request, asked to be
 * listed. A bundle's video and sound go first, as pieces kept apart from the package (splitMedia); the package then
 * lists them, and its hash is the same. */
export async function publish(packed: Uint8Array, o: { request?: boolean; private?: boolean; space?: string } = {}): Promise<Published> {
  if (!token()) throw coded('account/signed_out', {}, 'publishing needs an account: sign in first (hub_sign_in)');
  const { bytes, media } = splitMedia(packed);
  if (Object.keys(media).length) await sendPieces(media, readAny(bytes).remote);
  // the covers' placeholders go with them, so a card shows a blurred one at once
  const previews = readAny(bytes).previews;
  const placeholders = Object.fromEntries(
    (await Promise.all(Object.entries(previews).map(async ([file, b]) => [file.replace(/\.png$/, ''), await placeholderOf(b)] as const))).filter(([, p]) => p),
  );
  return call<Published>('/v1/packages', {
    method: 'POST',
    body: bytes as unknown as BodyInit,
    headers: {
      ...authed(),
      'content-type': 'application/zip',
      ...(o.private ? { 'x-moga-visibility': 'private' } : {}),
      ...(o.request ? { 'x-moga-request': 'public' } : {}),
      // a new package goes to this organization's space (hub/orgs.ts)
      ...(o.space ? { 'x-moga-space': o.space } : {}),
      ...(Object.keys(placeholders).length ? { 'x-moga-placeholders': JSON.stringify(placeholders) } : {}),
    },
  });
}

export async function yank(ref: string, reason: string) {
  if (!token()) throw coded('account/signed_out', {}, 'taking a version down needs an account: sign in first (hub_sign_in)');
  const { name, version } = parseRef(ref);
  if (!version) throw new Error('name the version: <name>@<version>');
  return call(`/v1/packages/${enc(name)}/${version}/yank`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
    headers: { ...authed(), 'content-type': 'application/json' },
  });
}

export type SignIn = {
  device_code: string;
  user_code: string;
  verification_uri: string;
  verification_uri_complete: string;
  interval: number;
  expires_in: number;
};

/** Starts signing in: a code for the person to confirm at verification_uri_complete (Google or GitHub). */
export const signIn = () => call<SignIn>('/v1/auth/device', { method: 'POST' });

/** Starts signing in in this browser, instead of with a code (the web version at a cloud project's address): the page
 * to send the browser to, and the verifier to finish with (signInCheck { code, code_verifier }) once the sign-in
 * page sends it back to redirect, with ?code and ?state. PKCE (S256), so the Hub needs no secret. */
export function signInHere(redirect: string, state?: string): { url: string; code_verifier: string } {
  // hex: the web version's Buffer has no base64url
  const verifier = crypto.randomBytes(32).toString('hex');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const u = new URL('/v1/auth/authorize', hubUrl());
  u.search = new URLSearchParams({ redirect_uri: redirect, code_challenge: challenge, ...(state ? { state } : {}) }).toString();
  return { url: u.href, code_verifier: verifier };
}

/** Asks once whether the code was confirmed; when it was, keeps the session on this computer. With a browser's
 * code (signInHere) instead of a device code, the session is kept at once, or the call fails. */
export async function signInCheck(
  deviceCode: string | { code: string; code_verifier: string },
): Promise<{ pending: true; slow?: boolean } | { user: HubUser }> {
  const r = await call<{ pending?: boolean; slow?: boolean; token?: string; user?: HubUser }>('/v1/auth/token', {
    method: 'POST',
    body: JSON.stringify(typeof deviceCode === 'string' ? { device_code: deviceCode } : deviceCode),
    headers: { 'content-type': 'application/json' },
  });
  if (r.pending || !r.token || !r.user) return { pending: true, ...(r.slow ? { slow: true } : {}) };
  saveSession({ hub: hubUrl(), token: r.token, user: r.user });
  return { user: r.user };
}

/** Ends the session here (and on the Hub, when it answers). */
export async function signOut(): Promise<{ signedOut: boolean }> {
  const s = session();
  if (!s) return { signedOut: false };
  await call('/v1/auth/logout', { method: 'POST', headers: authed() }).catch(() => undefined);
  if (session()?.token !== s.token) return { signedOut: false };
  saveSession(null);
  return { signedOut: true };
}

/** Who is signed in here (asked of the Hub, so a name changed elsewhere shows), or null. */
export async function me(): Promise<HubUser | null> {
  const s = session();
  if (!s) return null;
  try {
    const user = await call<HubUser>('/v1/me', { headers: authed() });
    // A refresh can finish after a sign-out or another tab's sign-in.
    const now = session();
    if (now?.token !== s.token) return now?.user ?? null;
    saveSession({ ...s, user });
    return user;
  } catch (e) {
    const now = session();
    if (now?.token !== s.token) return now?.user ?? null;
    if (/not signed in/.test((e as Error).message)) {
      saveSession(null);
      return null;
    }
    return s.user;
  }
}

/** Changes the name shown on their packages and/or the picture (PNG or JPEG bytes; null goes back to none). */
export async function setProfile(o: { name?: string; avatar?: Uint8Array | null }): Promise<HubUser> {
  const s = session();
  if (!s) throw coded('account/signed_out', {}, 'sign in first (hub_sign_in)');
  const user = await call<HubUser>('/v1/me', {
    method: 'POST',
    body: JSON.stringify({ name: o.name, avatar: o.avatar === undefined ? undefined : o.avatar && Buffer.from(o.avatar).toString('base64') }),
    headers: { ...authed(), 'content-type': 'application/json' },
  });
  if (session()?.token !== s.token) throw new Error('The account changed while updating the profile.');
  saveSession({ ...s, user });
  return user;
}

/** What the signed-in person published, with imports and the projects that imported each. */
export const myPackages = (space?: string) =>
  call<{ packages: HubCard[] }>(`/v1/me/packages${space ? `?space=${encodeURIComponent(space)}` : ''}`, { headers: authed() });

export type HubFavorite = {
  name: string;
  title: string;
  favorited: string;
  /** false once the package was taken off the Hub; it stays on the list until removed */
  available: boolean;
  unavailable?: 'deleted' | 'unlisted' | 'taken-down';
  /** the package as search shows it, while the Hub still has it */
  package?: HubCard;
};

/** The packages the signed-in person keeps as favorites, newest first, the ones no longer on the Hub included. */
export function favorites(): Promise<{ favorites: HubFavorite[] }> {
  if (!token()) throw coded('account/signed_out', {}, 'favorites need an account: sign in first (hub_sign_in)');
  return call('/v1/me/favorites', { headers: authed() });
}

/** Keeps a package as a favorite (it must be on the Hub), or stops keeping it (whatever became of it). */
export function setFavorite(name: string, keep: boolean): Promise<{ name: string; favorited: boolean; favorites: number }> {
  if (!token()) throw coded('account/signed_out', {}, 'favorites need an account: sign in first (hub_sign_in)');
  return call(`/v1/me/favorites/${enc(name)}`, { method: keep ? 'PUT' : 'DELETE', headers: authed() });
}

/** The headers of a signed-in request, or an error that says what needs signing in. */
export const owner = (what: string) => {
  if (!token()) throw coded('account/signed_out', {}, `${what} needs an account: sign in first (hub_sign_in)`);
  return authed();
};

/** Takes a whole package off the Hub (out of search, no more downloads), or puts it back. */
export const setListed = (name: string, listed: boolean) =>
  call<{ name: string; listed: boolean }>(`/v1/packages/${enc(name)}/${listed ? 'relist' : 'unlist'}`, {
    method: 'POST',
    headers: owner(listed ? 'putting a package back' : 'taking a package off'),
  });

/** Deletes a package from the Hub: every version and its covers. Copies already imported stay where they are. */
export const remove = (name: string) =>
  call<{ name: string; deleted: boolean; versions: number }>(`/v1/packages/${enc(name)}`, { method: 'DELETE', headers: owner('deleting a package') });

/** The version after the newest one ever published (taken-down ones included, as their numbers stay used). */
export function nextVersion(versions: string[]): string {
  const top = versions
    .map((v) => v.split('-')[0].split('.').map(Number))
    .sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2])
    .at(-1);
  return top ? `${top[0]}.${top[1]}.${top[2] + 1}` : '1.0.0';
}

/** The manifest of one version (its files' hashes). */
export const manifestOf = (name: string, version: string) =>
  call<{ files: Record<string, string>; hash: string; compositions?: string[]; remote?: Remote }>(`/v1/packages/${enc(name)}/${version}`);
