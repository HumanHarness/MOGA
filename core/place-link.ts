// A project link (docs/decisions/hub.md#place-links): an address that opens a project at a place in it, read and written
// the same way by the web version's address bar, the desktop app's moga:// links, the `link` operation an agent
// hands a person, and a public share link (/s/<token>?…). What names the place is query keys, the same after any
// address:
//   project=<cloud project id>   the cloud project (pj…): opens on any computer its owner or their organization signs in on
//   local=<project id>           the project on this computer (p…), tried first, so a reload needs no network
//   c=<composition> | r=<reference video>   the tab in front (one of them)
//   diff=<version> | diff=<from>..<to>   a change looked at before and after: a version against the one before it, or two versions
//   element=<TSX path> & attr=<input>   focus a composition's node or its input
//   compare=<JSON>                two to four saved compositions in order, pinned to versions
//   t=<seconds>                  where the playhead stands
//   by=agent                     handed over by an agent outside MOGA: the page opens for looking and commenting
//   mode=studio                  with by=agent: the whole Studio instead
// Anything else in the address is left alone. Every value is checked here, since anyone can make a link.

import type { ComparisonSource } from './history.ts';
export const comparisonSchema = {
  type: 'array',
  minItems: 2,
  maxItems: 4,
  description: 'Compare distinct composition, branch and version combinations side by side, starting at t. Give explicit versions for replay from chat.',
  items: {
    type: 'object',
    required: ['composition'],
    additionalProperties: false,
    properties: {
      composition: { type: 'string', minLength: 1, description: 'Composition name from this project, without the file extension' },
      branch: {
        type: 'string',
        pattern: '^\\S(?:.*\\S)?$',
        maxLength: 120,
        description: 'TSX project branch, as search kind branch lists them. Give a version it retained, or omit version to pin its head.',
      },
      version: {
        type: 'string',
        minLength: 1,
        description: 'Full version from the named branch or history. Without a branch, now uses live files, omission pins saved files or uses now.',
      },
      title: { type: 'string', pattern: '\\S', description: 'Short name to show beside this composition and version' },
    },
  },
} as const;
export const attributeSchema = {
  type: 'string',
  minLength: 1,
  maxLength: 128,
  description: 'A TSX attribute on element. Open its mapping in the graph when driven.',
} as const;

export type PlaceTab = { kind: 'composition' | 'reference'; name: string };
export type Place = {
  project?: string;
  local?: string;
  tab?: PlaceTab;
  element?: string;
  attr?: string;
  compare?: ComparisonSource[];
  diff?: { from?: string; to: string };
  t?: number;
  /** Handed over by an agent that works with MOGA from outside it, so the Studio opens for such an agent. */
  outside?: boolean;
  /** With `outside`, the whole Studio as the person laid it out, instead of a page for looking and commenting. */
  mode?: 'studio';
};

/** The desktop app's scheme (studio/nsh.json "schemes"): moga://open?<place>. */
export const DESKTOP_LINK = 'moga://open';
/** Where the web version lives, so a link opens on any computer. */
export const WEB_APP = 'https://app.trymoga.app/';

const CLOUD = /^pj[a-z2-7]{20}$/;
const LOCAL = /^p[0-9a-f]{10}$/;
const VERSION = /^[A-Za-z0-9_-]{1,64}$/;
const TAB_KEYS = { c: 'composition', r: 'reference' } as const;
const KEYS = ['project', 'local', 'c', 'a', 'r', 'diff', 't', 'element', 'attr', 'compare', 'by', 'mode'];
/** A name a tab shows: a composition's name, a reference's path. Never empty, never a line break. */
const fine = (s: string | null): s is string => !!s && s.length <= 512 && ![...s].some((ch) => ch.charCodeAt(0) < 32);

function grid(raw: string | null): ComparisonSource[] | undefined {
  if (!raw || raw.length > 16384) return;
  try {
    const values: unknown = JSON.parse(raw);
    if (!Array.isArray(values) || values.length < 2 || values.length > 4) return;
    const seen = new Set<string>();
    const out: ComparisonSource[] = [];
    for (const v of values) {
      if (
        !v ||
        typeof v.composition !== 'string' ||
        !fine(v.composition) ||
        v.composition.split('/').some((x: string) => !x || x === '.' || x === '..') ||
        v.composition.includes('\\') ||
        typeof v.version !== 'string' ||
        !VERSION.test(v.version) ||
        v.version === 'now'
      )
        return;
      if (v.branch !== undefined && (typeof v.branch !== 'string' || !fine(v.branch) || v.branch.trim() !== v.branch || [...v.branch].length > 120)) return;
      if (v.title !== undefined && (typeof v.title !== 'string' || !fine(v.title) || !v.title.trim())) return;
      const key = JSON.stringify([v.composition, v.branch, v.version]);
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ composition: v.composition, version: v.version, ...(v.branch ? { branch: v.branch } : {}), ...(v.title ? { title: v.title } : {}) });
    }
    return out;
  } catch {
    return;
  }
}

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
  const compare = grid(q.get('compare'));
  const element = q.get('element'),
    attr = q.get('attr');
  if (compare && !out.diff && !out.tab) out.compare = compare;
  if (out.tab?.kind === 'composition' && !out.diff && fine(element) && element.split('/').every((k) => k && k !== '.' && k !== '..')) {
    out.element = element;
    if (fine(attr) && attr.length <= 128) out.attr = attr;
  }
  const t = Number(q.get('t'));
  if (q.has('t') && Number.isFinite(t) && t >= 0) out.t = +t.toFixed(3);
  if (q.get('by') === 'agent') {
    out.outside = true;
    if (q.get('mode') === 'studio') out.mode = 'studio';
  }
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
  if (p.tab) u.searchParams.set(p.tab.kind === 'composition' ? 'c' : 'r', p.tab.name);
  if (p.compare && !p.diff && !p.tab) u.searchParams.set('compare', JSON.stringify(p.compare));
  if (p.element && p.tab?.kind === 'composition' && !p.diff) {
    u.searchParams.set('element', p.element);
    if (p.attr) u.searchParams.set('attr', p.attr);
  }
  if (p.diff) u.searchParams.set('diff', p.diff.from ? `${p.diff.from}..${p.diff.to}` : p.diff.to);
  if (p.t !== undefined) u.searchParams.set('t', String(+p.t.toFixed(3)));
  if (p.outside) {
    u.searchParams.set('by', 'agent');
    if (p.mode) u.searchParams.set('mode', p.mode);
  }
  return u.href;
}

/** The links that open a place for a person: on the web (a cloud project only: another computer knows no local id), in
 * the browser on this computer (`studio`: the page the running `moga serve` serves) and in the desktop app here. */
export function placeLinks(p: Place, web = WEB_APP, studio?: string): { web?: string; browser?: string; desktop: string } {
  return {
    ...(p.project ? { web: placeHref(web, { ...p, local: undefined }) } : {}),
    ...(studio ? { browser: placeHref(studio, { ...p, project: undefined }) } : {}),
    desktop: placeHref(DESKTOP_LINK, p),
  };
}
