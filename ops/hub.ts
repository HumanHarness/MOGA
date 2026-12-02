// The online library from a project (FR1.2): search MOGA Hub, look at a package, import one, see what has newer
// versions, and publish. Everything here is optional: renders, previews and the local library never call it, and an
// imported package is the project's own copy (packages.ts), so being offline only hides the online section.
// The Hub is hub.trymoga.app, or MOGA_HUB_URL (a local copy while testing). Publishing takes MOGA_HUB_TOKEN until
// publishers sign in.
import type { Project } from './project.ts';
import { importPackage, records, packageStatus, type ImportResult } from './packages.ts';

const env = () => (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
export const hubUrl = () => (env().MOGA_HUB_URL ?? 'https://hub.trymoga.app').replace(/\/$/, '');

export type HubCard = {
  name: string;
  tag: string;
  kind: string;
  title: string;
  description: string;
  license: string;
  version: string;
  hash: string;
  size: number;
  imports: number;
  updated: string;
  /** light and dark covers (the settled last frame), when the package has them */
  previews: Record<string, string>;
};
export type HubVersion = { version: string; hash: string; size: number; state: 'listed' | 'yanked'; reason?: string; published: string; url?: string };
export type HubInfo = HubCard & { versions: HubVersion[] };

async function call<T>(p: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(hubUrl() + p, { ...init, headers: { 'user-agent': 'moga', ...init?.headers } });
  } catch (e) {
    throw new Error(`the online library is unreachable (offline?): ${(e as Error).message}`);
  }
  const text = await res.text();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = undefined;
  }
  if (!res.ok) throw new Error((body as { error?: string })?.error ?? `the online library answered ${res.status}`);
  return body as T;
}
const bytesOf = async (url: string): Promise<Uint8Array> => {
  let res: Response;
  try {
    res = await fetch(url, { headers: { 'user-agent': 'moga' } });
  } catch (e) {
    throw new Error(`the online library is unreachable (offline?): ${(e as Error).message}`);
  }
  if (!res.ok) {
    const e = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(e.error ?? `could not download the package: ${res.status}`);
  }
  return new Uint8Array(await res.arrayBuffer());
};
const enc = (name: string) => name.split('/').map(encodeURIComponent).join('/');

/** Listed packages matching words in their name, title, description or tag; with none, the newest. */
export async function search(query = '', limit = 30): Promise<{ packages: (HubCard & { imported?: { tag: string; version: string } })[] }> {
  return call(`/v1/packages?q=${encodeURIComponent(query)}&limit=${limit}`);
}

/** Search, marking what this project already imported (and under which tag, at which version). */
export async function searchFor(p: Project, query = '', limit = 30) {
  const mine = new Map(Object.entries(records(p)).map(([tag, r]) => [r.name, { tag, version: r.version }]));
  const r = await search(query, limit);
  return { packages: r.packages.map((c) => (mine.has(c.name) ? { ...c, imported: mine.get(c.name) } : c)) };
}

export const info = (name: string) => call<HubInfo>(`/v1/packages/${enc(name)}`);

/** name or name@version (the newest listed one when none is given). */
export function parseRef(ref: string): { name: string; version?: string } {
  const at = ref.lastIndexOf('@');
  return at > 0 ? { name: ref.slice(0, at), version: ref.slice(at + 1) } : { name: ref };
}

/** Downloads a version from the Hub and imports it (importPackage: checked whole, copied in, pinned by hash). */
export async function importFromHub(p: Project, ref: string, o: { as?: string; replace?: boolean } = {}): Promise<ImportResult> {
  const { name, version } = parseRef(ref);
  const pkg = await info(name);
  const v = version ? pkg.versions.find((x) => x.version === version) : pkg.versions.find((x) => x.version === pkg.version);
  if (!v) throw new Error(version ? `${name} has no version ${version}` : `${name} has no listed version`);
  if (v.state !== 'listed') throw new Error(`${name}@${v.version} was taken down${v.reason ? `: ${v.reason}` : ''}`);
  const url = `${hubUrl()}/v1/blobs/${v.hash}`;
  const bytes = await bytesOf(url);
  return importPackage(p, bytes, { ...o, url });
}

export type Outdated = { tag: string; name: string; version: string; latest: string | null; modified: boolean; takenDown?: string };

/** Each imported package the Hub has a newer version of, or took down; a package the Hub never had is left out. */
export async function outdated(p: Project): Promise<Outdated[]> {
  const out: Outdated[] = [];
  for (const s of packageStatus(p)) {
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
    if (latest !== s.version || down)
      out.push({ tag: s.tag, name: s.name, version: s.version, latest, modified: s.modified, ...(down ? { takenDown: down } : {}) });
  }
  return out;
}

/** Sends a packed package to the Hub; it is listed at once. */
export async function publish(
  bytes: Uint8Array,
  token = env().MOGA_HUB_TOKEN,
): Promise<{ name: string; version: string; hash: string; latest?: string; already?: boolean }> {
  if (!token) throw new Error('publishing needs a token: set MOGA_HUB_TOKEN');
  return call('/v1/packages', {
    method: 'POST',
    body: bytes as unknown as BodyInit,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/zip' },
  });
}

export async function yank(ref: string, reason: string, token = env().MOGA_HUB_TOKEN) {
  if (!token) throw new Error('taking a version down needs a token: set MOGA_HUB_TOKEN');
  const { name, version } = parseRef(ref);
  if (!version) throw new Error('name the version: <name>@<version>');
  return call(`/v1/packages/${enc(name)}/${version}/yank`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
  });
}
