// What a thing shows, said in words (DP1): a description an agent writes once it has looked at a picture, a video,
// a sound, a component, a motion preset, an asset or a composition, with spans for what happens when ("0–3 s: a hand
// pours coffee"), so the next search finds it by those words and the next turn reads them instead of looking again.
// Kept beside the project's documents in descriptions.json, keyed by ref, each with a fingerprint of what it described:
// a file or component that changed since says so (stale), and a composition, which changes all the time, is found by
// its own words (titles, text, element ids, the media it uses) whether or not anyone described it.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Project } from './project.ts';
import { componentsDir } from './components.ts';
import { idOf, MEDIA_ID, MEDIA_REF, pathOf } from './media-ids.ts';
import { normaliseTags, TAGS_PER_ITEM } from './tags.ts';

/** A stretch of a video, a sound or a composition and what happens in it. Seconds on its own clock. */
export type Span = { from: number; to: number; text: string };
export type Description = {
  text: string;
  spans?: Span[];
  tags?: string[];
  /** Fingerprint of what was described: a different one now means it changed since. */
  of: string;
  at: string;
};
export const DESCRIBED_KINDS = ['media', 'component', 'preset', 'asset', 'composition'] as const;
export type DescribedKind = (typeof DESCRIBED_KINDS)[number];

const file = (p: Project) => path.join(p.dir, 'descriptions.json');

/** Every description in the project, by ref. A file described by its path (media:media/x.webp) is kept by its id
 * (media:<id>, media-ids.ts) from then on, so its description follows it when it moves. */
export function readDescriptions(p: Project): Record<string, Description> {
  let all: Record<string, Description>;
  try {
    all = JSON.parse(fs.readFileSync(file(p), 'utf8')) as Record<string, Description>;
  } catch {
    return {};
  }
  const byPath = Object.keys(all).filter((r) => r.startsWith('media:') && !MEDIA_ID.test(r.slice(6)));
  let moved = false;
  for (const r of byPath) {
    const { ref } = describedRef(r, p.dir);
    if (ref === r) continue;
    all[ref] ??= all[r];
    delete all[r];
    moved = true;
  }
  if (moved) save(p, all);
  return all;
}

/**
 * The ref a description is kept under: media:<id> for a file of the project (named by its id, as an element's src
 * names it; given its path, /media/<file> or media/<file>, a reference video included, it is found by that when dir
 * is given), component:<tag>, preset:<name>, asset:<name>, composition:<name>.
 */
export function describedRef(ref: string, dir?: string): { kind: DescribedKind; id: string; ref: string } {
  let r = ref.trim();
  if (/^\/?media\//.test(r)) r = 'media:' + r.replace(/^\//, '');
  const k = r.indexOf(':');
  const kind = (k < 0 ? '' : r.slice(0, k)) === 'reference' ? 'media' : r.slice(0, k);
  let id = r.slice(k + 1);
  if (kind === 'media') {
    id = id.replace(/^\//, '');
    if (dir && !MEDIA_ID.test(id)) id = idOf(dir, path.isAbsolute(id) ? id : '/' + id) ?? id;
  }
  if (!(DESCRIBED_KINDS as readonly string[]).includes(kind) || !id)
    throw new Error(`describe takes media:<id or path>, component:<tag>, preset:<name>, asset:<name> or composition:<name>, not "${ref}"`);
  return { kind: kind as DescribedKind, id, ref: `${kind}:${id}` };
}

const sha = (b: string | Buffer) => createHash('sha1').update(b).digest('hex').slice(0, 16);
const hashed = new Map<string, { key: string; of: string }>();
/** A file's content hash, read once while its size and time stay the same. */
function fileHash(f: string): string {
  const st = fs.statSync(f);
  const key = `${st.size}:${st.mtimeMs}`;
  const hit = hashed.get(f);
  if (hit?.key === key) return hit.of;
  const h = createHash('sha1');
  const fd = fs.openSync(f, 'r');
  try {
    const buf = Buffer.alloc(1 << 20);
    for (let n; (n = fs.readSync(fd, buf, 0, buf.length, null)) > 0;) h.update(buf.subarray(0, n));
  } finally {
    fs.closeSync(fd);
  }
  const of = h.digest('hex').slice(0, 16);
  hashed.set(f, { key, of });
  return of;
}
const filesUnder = (d: string): string[] =>
  fs
    .readdirSync(d, { withFileTypes: true })
    .filter((e) => !e.name.startsWith('.') && e.name !== 'node_modules')
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((e) => (e.isDirectory() ? filesUnder(path.join(d, e.name)) : [path.join(d, e.name)]));

/** The fingerprint of what a ref names as it is now; throws when it names nothing. */
export function fingerprint(p: Project, ref: string): string {
  const { kind, id } = describedRef(ref, p.dir);
  switch (kind) {
    case 'media': {
      const at = MEDIA_ID.test(id) ? (pathOf(p.dir, id) ?? id) : id;
      const f = path.isAbsolute(at) ? at : path.join(p.dir, at);
      if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) throw new Error(`no media file "${id}"`);
      return fileHash(f);
    }
    case 'component': {
      const d = path.join(componentsDir(p.dir), id);
      if (!fs.existsSync(d)) throw new Error(`no project component "${id}"`);
      return sha(
        filesUnder(d)
          .map((f) => `${path.relative(d, f)}:${fileHash(f)}`)
          .join('\n'),
      );
    }
    case 'preset': {
      const m = p.taste().motion[id];
      if (!m) throw new Error(`no motion preset "${id}"`);
      return sha(JSON.stringify(m));
    }
    case 'asset': {
      const a = p.assets()[id];
      if (!a) throw new Error(`no asset "${id}"`);
      return sha(JSON.stringify(a));
    }
    case 'composition':
      return sha(JSON.stringify(p.get('compositions', id)));
  }
}

/** A ref's description as it reads now: stale when what it describes changed since it was written. */
export function descriptionOf(p: Project, ref: string, all = readDescriptions(p)): (Description & { stale?: true }) | undefined {
  const r = describedRef(ref, p.dir).ref;
  const d = all[r];
  if (!d) return undefined;
  let now: string | undefined;
  try {
    now = fingerprint(p, r);
  } catch {
    now = undefined;
  }
  return now === d.of ? d : { ...d, stale: true };
}

/** The words search finds a described thing by: the description, each span and the tags. */
export const describedWords = (d: Description | undefined): string[] => (d ? [d.text, ...(d.spans ?? []).map((m) => m.text), ...(d.tags ?? [])] : []);

/** One line for a search hit: the description, then the spans as "0–3s …". */
export function describedLine(d: (Description & { stale?: true }) | undefined): string {
  if (!d) return '';
  const s = (n: number) => +n.toFixed(2);
  const spans = (d.spans ?? []).map((m) => `${s(m.from)}–${s(m.to)}s ${m.text}`).join('; ');
  return `${d.stale ? '(changed since described) ' : ''}${d.text}${spans ? ` | ${spans}` : ''}`;
}

/** Write (or with empty text remove) a ref's description, fingerprinted as the thing is now. */
export function writeDescription(
  p: Project,
  ref: string,
  i: { text: string; spans?: Span[]; tags?: string[] },
): { ref: string; description?: Description; removed?: true } {
  const { ref: r } = describedRef(ref, p.dir);
  const of = fingerprint(p, r);
  const all = readDescriptions(p);
  if (!i.text.trim()) {
    delete all[r];
    save(p, all);
    return { ref: r, removed: true };
  }
  const spans = (i.spans ?? [])
    .map((m) => ({
      from: +Number(m.from).toFixed(3),
      to: +Number(m.to).toFixed(3),
      text: String(m.text).trim(),
    }))
    .filter((m) => m.text && Number.isFinite(m.from) && Number.isFinite(m.to))
    .sort((a, b) => a.from - b.from);
  for (const m of spans) if (m.to < m.from) throw new Error(`span "${m.text}" ends (${m.to}) before it starts (${m.from})`);
  const d: Description = {
    text: i.text.trim(),
    ...(spans.length ? { spans } : {}),
    ...(normaliseTags(i.tags).length ? { tags: normaliseTags(i.tags, TAGS_PER_ITEM) } : {}),
    of,
    at: new Date().toISOString(),
  };
  all[r] = d;
  save(p, all);
  return { ref: r, description: d };
}

/** Keeps only the tags of a description that keep says to (a tag taken off the item goes from its description too);
 * the description is otherwise as it was, still of what it described. */
export function keepDescribedTags(p: Project, ref: string, keep: (tag: string) => boolean) {
  const all = readDescriptions(p);
  const d = all[ref];
  if (!d?.tags?.length) return;
  const tags = normaliseTags(d.tags, Infinity).filter(keep);
  if (tags.length === d.tags.length) return;
  if (tags.length) d.tags = tags;
  else delete d.tags;
  save(p, all);
}

function save(p: Project, all: Record<string, Description>) {
  const sorted = Object.fromEntries(Object.entries(all).sort(([a], [b]) => a.localeCompare(b)));
  if (!Object.keys(sorted).length) fs.rmSync(file(p), { force: true });
  else fs.writeFileSync(file(p), JSON.stringify(sorted, null, 2) + '\n');
}

/**
 * What the pictures and clips among some elements of a composition show, for a moment or a stretch the person picked:
 * each one's description and, for a clip, the spans that play in that stretch (composition seconds turned into the
 * clip's own: in + (t - start) × rate). One line per element that shows a media file; none for the rest.
 */
export function shownIn(p: Project, composition: string, ids: string[], from: number, to = from): string[] {
  const all = readDescriptions(p);
  const c = p.compiled({ composition });
  const want = new Set(ids);
  const s = (n: number) => +n.toFixed(2);
  return c.groups
    .flatMap((g) => g.layers)
    .filter((l) => want.has(l.id) && typeof l.props.src === 'string' && (MEDIA_REF.test(l.props.src) || /^\/?media\//.test(l.props.src)))
    .map((l) => {
      // named by its id ("media:coffee"), or by a path an older document still holds
      const raw = String(l.props.src);
      const src = MEDIA_REF.test(raw) ? raw : describedRef(raw, p.dir).ref;
      const d = all[src] ? descriptionOf(p, src, all) : undefined;
      if (!d) return `<shows element="${l.id}" src="${src}">not described yet</shows>`;
      if (l.type !== 'video' || !d.spans?.length) return `<shows element="${l.id}" src="${src}">${describedLine(d)}</shows>`;
      const rate = Number(l.props.rate ?? 1);
      const at = (t: number) => Number(l.props.in ?? 0) + (Math.min(Math.max(t, l.start), l.end) - l.start) * rate;
      const [a, b] = [at(from), at(to)];
      const here = d.spans.filter((m) => m.to >= a && m.from <= b);
      return `<shows element="${l.id}" src="${src}" clip="${s(a)}–${s(b)}s">${d.stale ? '(changed since described) ' : ''}${d.text}${
        here.length ? ` | here: ${here.map((m) => `${s(m.from)}–${s(m.to)}s ${m.text}`).join('; ')}` : ''
      }</shows>`;
    });
}
