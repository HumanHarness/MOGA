// Ratings (DP1): the dimensions a person judges along, and the feedback they say again and again.
//   library/dimensions.json  [{ id, name, description, scale? }]  e.g. 可读性, 节奏, 品牌感: scored 1 to 5 on any mark
//   library/phrases.json     [{ id, text, verdict?, dimension?, tags, uses }]  a sentence said once and linked after,
//                            like "画面太简陋": picked by typing a few letters, never retyped, counted each time it is used
// A phrase carries the tags it goes with, so picking it tags the mark, and picking a tag suggests its phrases.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Project } from './project.ts';

export type Dimension = {
  id: string;
  name: string;
  description?: string;
  /** What 1 and 5 mean (and the steps between, if given), so scores mean the same across people and agents. */
  scale?: Record<string, string>;
};
export type Phrase = {
  id: string;
  text: string;
  verdict?: 'good' | 'bad';
  /** The dimension it speaks to, e.g. 画面太简陋 → 信息密度. */
  dimension?: string;
  tags: string[];
  uses: number;
  createdAt: string;
};
export type Scores = Record<string, number>;

const DIM = /^[\p{L}\p{N}][\p{L}\p{N}_-]{0,31}$/u;
const file = (p: Project, name: 'dimensions' | 'phrases') => path.join(p.dir, 'library', name + '.json');
const read = <T>(f: string): T[] => (fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, 'utf8')) as T[]) : []);
const write = (f: string, v: unknown) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(v, null, 2) + '\n');
};

// ---- dimensions
export const dimensions = (p: Project) => read<Dimension>(file(p, 'dimensions'));

export function setDimension(p: Project, d: Dimension): Dimension {
  if (!DIM.test(d.id)) throw new Error(`invalid dimension id "${d.id}" (letters, digits, _ and -; e.g. readability or 可读性)`);
  const all = dimensions(p).filter((x) => x.id !== d.id);
  const next = { id: d.id, name: d.name || d.id, ...(d.description ? { description: d.description } : {}), ...(d.scale ? { scale: d.scale } : {}) };
  write(file(p, 'dimensions'), [...all, next]);
  return next;
}

export function removeDimension(p: Project, id: string) {
  const all = dimensions(p);
  if (!all.some((d) => d.id === id)) throw new Error(`dimension "${id}" not found`);
  write(
    file(p, 'dimensions'),
    all.filter((d) => d.id !== id),
  );
}

/** Scores must name defined dimensions and be whole numbers from 1 to 5. */
export function checkScores(p: Project, s: Scores | undefined): Scores | undefined {
  if (!s || !Object.keys(s).length) return undefined;
  const known = new Set(dimensions(p).map((d) => d.id));
  for (const [k, v] of Object.entries(s)) {
    if (!known.has(k)) throw new Error(`dimension "${k}" is not defined (set_dimension first; defined: ${[...known].join(', ') || 'none'})`);
    if (!Number.isInteger(v) || v < 1 || v > 5) throw new Error(`score for ${k} must be a whole number from 1 to 5, got ${v}`);
  }
  return s;
}

// ---- phrases
export const phrases = (p: Project) => read<Phrase>(file(p, 'phrases'));

/** Phrases whose text, tags or dimension hold every word; the most used first. A tag alone lists that tag's phrases. */
export function findPhrases(p: Project, f: { q?: string; tag?: string; verdict?: 'good' | 'bad'; limit?: number } = {}): Phrase[] {
  const words = (f.q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  return phrases(p)
    .filter((x) => (!f.tag || x.tags.includes(f.tag)) && (!f.verdict || !x.verdict || x.verdict === f.verdict))
    .filter((x) => words.every((w) => `${x.text} ${x.tags.join(' ')} ${x.dimension ?? ''}`.toLowerCase().includes(w)))
    .sort((a, b) => b.uses - a.uses || a.text.localeCompare(b.text))
    .slice(0, f.limit ?? 20);
}

/**
 * Link phrases to a mark: each entry is a phrase id, or text (an existing phrase with that exact text, else a new one).
 * Counts the use, and returns the ids and the tags the phrases go with. New phrases take the mark's verdict and tags.
 */
export function usePhrases(
  p: Project,
  refs: string[],
  mark: { verdict?: 'good' | 'bad'; tags?: string[] },
): { ids: string[]; texts: string[]; tags: string[] } {
  const all = phrases(p);
  const ids: string[] = [];
  for (const r of refs.map((x) => x.trim()).filter(Boolean)) {
    let ph = all.find((x) => x.id === r) ?? all.find((x) => x.text === r);
    if (!ph) {
      if (/^f[a-z0-9]{6,}$/.test(r)) throw new Error(`phrase ${r} not found`);
      ph = {
        id: 'f' + Date.now().toString(36) + crypto.randomBytes(2).toString('hex'),
        text: r,
        ...(mark.verdict ? { verdict: mark.verdict } : {}),
        tags: [...(mark.tags ?? [])],
        uses: 0,
        createdAt: new Date().toISOString(),
      };
      all.push(ph);
    } else for (const t of mark.tags ?? []) if (!ph.tags.includes(t)) ph.tags.push(t);
    ph.uses++;
    if (!ids.includes(ph.id)) ids.push(ph.id);
  }
  write(file(p, 'phrases'), all);
  const used = ids.map((id) => all.find((x) => x.id === id)!);
  return { ids, texts: used.map((x) => x.text), tags: [...new Set(used.flatMap((x) => x.tags))] };
}

export function setPhrase(p: Project, ph: Partial<Phrase> & { id: string }): Phrase {
  const all = phrases(p);
  const cur = all.find((x) => x.id === ph.id);
  if (!cur) throw new Error(`phrase ${ph.id} not found`);
  if (ph.dimension && !dimensions(p).some((d) => d.id === ph.dimension)) throw new Error(`dimension "${ph.dimension}" is not defined`);
  Object.assign(cur, Object.fromEntries(Object.entries(ph).filter(([k, v]) => v !== undefined && k !== 'uses' && k !== 'createdAt')));
  write(file(p, 'phrases'), all);
  return cur;
}
