// A project link (docs/decisions/hub.md#place-links): an address that opens a project at a place in it, read and written
// the same way by the web version's address bar, the desktop app's moga:// links, the `link` operation an agent
// hands a person, and a public share link (/s/<token>?…). What names the place is query keys, the same after any
// address:
//   project=<cloud project id>   the cloud project (pj…): opens on any computer its owner or their organization signs in on
//   local=<project id>           the project on this computer (p…), tried first, so a reload needs no network
//   c=<composition> | a=<asset> | r=<reference video>   the tab in front (one of them)
//   diff=<version> | diff=<from>..<to>   a change looked at before and after: a version against the one before it, or two versions
//   t=<seconds>                  where the playhead stands
// Anything else in the address is left alone. Every value is checked here, since anyone can make a link.

export type PlaceTab = { kind: 'composition' | 'asset' | 'reference'; name: string };
export type Place = {
  project?: string;
  local?: string;
  tab?: PlaceTab;
  diff?: { from?: string; to: string };
  t?: number;
};

/** The desktop app's scheme (studio/nsh.json "schemes"): moga://open?<place>. */
export const DESKTOP_LINK = 'moga://open';
/** Where the web version lives, so a link opens on any computer. */
export const WEB_APP = 'https://app.trymoga.app/';

const CLOUD = /^pj[a-z2-7]{20}$/;
const LOCAL = /^p[0-9a-f]{10}$/;
const VERSION = /^[A-Za-z0-9_-]{1,64}$/;
const TAB_KEYS = { c: 'composition', a: 'asset', r: 'reference' } as const;
const KEYS = ['project', 'local', 'c', 'a', 'r', 'diff', 't'];
/** A name a tab shows: a composition's or asset's name, a reference's path. Never empty, never a line break. */
const fine = (s: string | null): s is string => !!s && s.length <= 512 && ![...s].some((ch) => ch.charCodeAt(0) < 32);

/** The place an address names (an empty place when it names none, or is no address). */
export function parsePlace(href: string | null | undefined): Place {
  let q: URLSearchParams;
  try {
    q = new URL(href ?? '').searchParams;
  } catch {
    return {};
  }
  const out: Place = {};
  const project = q.get('project');
  if (project && CLOUD.test(project)) out.project = project;
  const local = q.get('local');
  if (local && LOCAL.test(local)) out.local = local;
  for (const [k, kind] of Object.entries(TAB_KEYS)) {
    const name = q.get(k);
    if (fine(name)) {
      out.tab = { kind, name };
      break;
    }
  }
  const diff = q.get('diff');
  if (diff) {
    const parts = diff.split('..');
    if (parts.length <= 2 && parts.every((x) => VERSION.test(x))) out.diff = parts.length === 2 ? { from: parts[0]!, to: parts[1]! } : { to: parts[0]! };
  }
  const t = Number(q.get('t'));
  if (q.has('t') && Number.isFinite(t) && t >= 0) out.t = +t.toFixed(3);
  return out;
}

/** Whether a place names a project to open. */
export const opensProject = (p: Place) => !!(p.project || p.local);

/** `base` with the place's keys in its query, in place of any it had; its other keys stay. */
export function placeHref(base: string, p: Place): string {
  const u = new URL(base);
  for (const k of KEYS) u.searchParams.delete(k);
  if (p.project) u.searchParams.set('project', p.project);
  if (p.local) u.searchParams.set('local', p.local);
  if (p.tab) u.searchParams.set(p.tab.kind === 'composition' ? 'c' : p.tab.kind === 'asset' ? 'a' : 'r', p.tab.name);
  if (p.diff) u.searchParams.set('diff', p.diff.from ? `${p.diff.from}..${p.diff.to}` : p.diff.to);
  if (p.t !== undefined) u.searchParams.set('t', String(+p.t.toFixed(3)));
  return u.href;
}

/** The links that open a place for a person: on the web (a cloud project only: another computer knows no local id) and
 * in the desktop app on this computer. */
export function placeLinks(p: Place, web = WEB_APP): { web?: string; desktop: string } {
  return { ...(p.project ? { web: placeHref(web, { ...p, local: undefined }) } : {}), desktop: placeHref(DESKTOP_LINK, p) };
}
