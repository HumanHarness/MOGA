// An extension's manifest, extension.json (docs/decisions/tool-panels.md): what it is, which MOGA it works with, what it
// adds and what it asks to do. Read whole before any of its code runs: one field MOGA does not know refuses the file, so
// an extension never believes it was granted something MOGA ignored. Pure.

/** The operations an extension may ask for. An operation's flags (mutates, writes, openWorld) describe its effects, not
 * its reach: one that reads a path from its input could read any file. So this is a list of names, and each has a rule
 * for its input in ops/extension-access.ts. */
export const GRANTABLE = ['read_tsx', 'performance_keys', 'set_tsx_attrs', 'edit_tsx', 'write_tsx_nodes', 'bring_media'] as const;
export type Grantable = (typeof GRANTABLE)[number];
/** Those that add, move and delete, or bring files in: for views. A panel writes only the numbers the person bound. */
const VIEWS_ONLY: readonly Grantable[] = ['edit_tsx', 'write_tsx_nodes', 'bring_media'];
export const isGrantable = (name: unknown): name is Grantable => (GRANTABLE as readonly unknown[]).includes(name);

/** The release an extension's range is held against: the Studio's (studio/nsh.json, which test/changelog.test.ts compares). */
export const MOGA_VERSION = '0.3.0';
/** The panel SDK's major version this MOGA has. */
export const SDK = 1;
export const MANIFEST_FILE = 'extension.json';

type Entry = { id: string; title: string; entry: string };
/** What it asks to do: the person accepts all of it or none. */
export type Grants = {
  operations: Grantable[];
  /** The sites its views may reach: a host, or "*.example.com" for every host under one. */
  network: string[];
};
export const sameGrants = (a: Grants, b: Grants) => JSON.stringify([a.operations, a.network]) === JSON.stringify([b.operations, b.network]);
export type ExtensionManifest = {
  manifest: 1;
  id: string;
  version: string;
  title: string;
  /** The MOGA versions it works with: ">=1.0.0 <2.0.0". */
  moga: string;
  sdk: number;
  /** `panels` are described and drawn with the Studio's controls; `views` draw themselves. */
  contributes: { panels: Entry[]; views: Entry[] };
  grants: Grants;
};

const ID = /^@[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9-]*$/;
const LOCAL_ID = /^[a-z0-9][a-z0-9-]*$/;
const NUMBER = '(?:0|[1-9]\\d{0,8})';
const PLAIN = `${NUMBER}\\.${NUMBER}\\.${NUMBER}`;
const VERSION = new RegExp(`^${PLAIN}(?:-[0-9A-Za-z.-]{1,64})?$`);
const RANGE = new RegExp(`^>=(${PLAIN}) <(${PLAIN})$`);
/** Named by the format, with nothing in MOGA that takes them yet. */
const LATER = ['operations', 'components', 'nodes', 'skills'];
const HOST = /^(?:\*\.)?[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/;

/** Whether an http or https address is on one of these hosts. */
export function reachesHost(hosts: readonly string[], url: string): boolean {
  const to = URL.canParse(url) ? new URL(url) : null;
  if (!to || !/^https?:$/.test(to.protocol) || to.username || to.password) return false;
  return hosts.some((h) => (h.startsWith('*.') ? to.hostname.endsWith(h.slice(1)) : to.hostname === h));
}

const bad = (why: string) => new Error(`${MANIFEST_FILE}: ${why}`);
type Fields = Record<string, unknown>;

function object(v: unknown, where: string, keys: readonly string[], may: readonly string[] = []): Fields {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw bad(`${where} must be an object`);
  const unknown = Object.keys(v).find((k) => !keys.includes(k) && !may.includes(k));
  if (unknown !== undefined) throw bad(`${where} has an unknown field "${unknown.slice(0, 40)}"`);
  const missing = keys.find((k) => !Object.hasOwn(v, k));
  if (missing) throw bad(`${where} needs "${missing}"`);
  return v as Fields;
}
function list(v: unknown, where: string, max: number): unknown[] {
  if (!Array.isArray(v) || v.length > max) throw bad(`${where} must be a list of at most ${max}`);
  return v;
}
function text(v: unknown, where: string, form: RegExp, says: string): string {
  if (typeof v !== 'string' || v.length > 80 || !form.test(v)) throw bad(`${where} must be ${says}`);
  return v;
}
const title = (v: unknown, where: string) => text(v, where, /^(?=.*\S)[^\p{Cc}\p{Cf}]{1,48}$/u, 'a title of 1 to 48 characters').trim();

/** A path inside the extension's folder, written one way only. */
export const insidePath = (p: string) =>
  p.length <= 200 && !/[\\:\p{Cc}]/u.test(p) && p.split('/').every((s) => s !== '' && !s.startsWith('.') && s !== 'node_modules');

/** Reads extension.json, or throws with the field that is wrong. */
export function readManifest(source: string): ExtensionManifest {
  let raw: unknown;
  try {
    raw = JSON.parse(source);
  } catch {
    throw bad('it is not JSON');
  }
  // the version of the format first: the fields of a later one would read as mistakes
  if (raw && typeof raw === 'object' && 'manifest' in raw && raw.manifest !== 1) throw bad('this MOGA reads manifest 1');
  const m = object(raw, 'it', ['manifest', 'id', 'version', 'title', 'moga', 'sdk', 'contributes', 'grants']);
  const range = RANGE.exec(text(m.moga, 'moga', RANGE, 'a range such as ">=1.0.0 <2.0.0"'))!;
  if (compare(range[1]!, range[2]!) >= 0) throw bad('moga names no version: the first must be lower than the second');
  if (!Number.isInteger(m.sdk) || (m.sdk as number) < 1) throw bad('sdk must be a whole number from 1');

  if (m.contributes && typeof m.contributes === 'object') {
    const later = LATER.find((k) => k in (m.contributes as object));
    if (later) throw bad(`contributes.${later} is not supported yet: this MOGA takes panels and views`);
  }
  const taken = new Set<string>();
  const adds = object(m.contributes, 'contributes', [], ['panels', 'views']);
  const entry =
    (kind: 'panels' | 'views') =>
    (v: unknown, k: number): Entry => {
      const where = `contributes.${kind}[${k}]`;
      const p = object(v, where, ['id', 'title', 'entry']);
      const id = text(p.id, `${where}.id`, LOCAL_ID, 'lowercase letters, digits and dashes');
      if (taken.has(id)) throw bad(`two panels or views are named "${id}"`);
      taken.add(id);
      if (typeof p.entry !== 'string' || !p.entry.endsWith('.tsx') || !insidePath(p.entry))
        throw bad(`${where}.entry must be a .tsx file inside the extension's folder`);
      return { id, title: title(p.title, `${where}.title`), entry: p.entry };
    };
  const panels = list(adds.panels ?? [], 'contributes.panels', 16).map(entry('panels'));
  const views = list(adds.views ?? [], 'contributes.views', 16).map(entry('views'));
  if (!panels.length && !views.length) throw bad('contributes has no panels and no views: the extension adds nothing');

  const asks = object(m.grants, 'grants', ['operations'], ['network']);
  const operations = list(asks.operations, 'grants.operations', GRANTABLE.length).map((name) => {
    if (!isGrantable(name)) throw bad(`grants.operations names one no extension may have. It may ask for ${GRANTABLE.join(', ')}`);
    return name;
  });
  if (new Set(operations).size !== operations.length) throw bad('grants.operations names one twice');
  const only = operations.find((o) => VIEWS_ONLY.includes(o));
  if (only && !views.length) throw bad(`${only} is for views: a panel writes only the numbers the person chose`);
  const network = list(asks.network ?? [], 'grants.network', 32).map((v, k) =>
    text(v, `grants.network[${k}]`, HOST, 'a host such as "api.example.com" or "*.example.com"'),
  );
  if (new Set(network).size !== network.length) throw bad('grants.network names one twice');
  if (operations.includes('bring_media') && !network.length) throw bad('bring_media needs the hosts it brings files from, in grants.network');
  if (network.length && !views.length) throw bad('grants.network is for views: a panel reaches no network');

  return {
    manifest: 1,
    id: text(m.id, 'id', ID, 'a package name such as "@local/wind"'),
    version: text(m.version, 'version', VERSION, 'a version such as "1.0.0"'),
    title: title(m.title, 'title'),
    moga: m.moga as string,
    sdk: m.sdk as number,
    contributes: { panels, views },
    // sorted: two lists that ask for the same are equal
    grants: { operations: operations.sort(), network: network.sort() },
  };
}

function compare(a: string, b: string): number {
  const [x, y] = [a, b].map((v) => v.split('-')[0]!.split('.').map(Number));
  for (let k = 0; k < 3; k++) if (x![k] !== y![k]) return x![k]! - y![k]!;
  return 0;
}

/** Why this MOGA cannot run an extension, or null when it can. */
export function incompatible(m: Pick<ExtensionManifest, 'moga' | 'sdk'>, moga: string): string | null {
  if (m.sdk !== SDK) return `It needs panel SDK ${m.sdk}; this MOGA has ${SDK}.`;
  const [, from, below] = RANGE.exec(m.moga)!;
  return compare(moga, from!) < 0 || compare(moga, below!) >= 0 ? `It needs MOGA ${m.moga}; this is ${moga}.` : null;
}
