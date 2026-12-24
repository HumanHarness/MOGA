// How a typed word meets a name: as written, or, for a Chinese name, by its pinyin (卡片 is found by "kapian" and by
// "kp"), as ClipCombo's and Tobs' palettes do. Pure: the search index (search-index.ts) stores these forms, and search
// ranks with textScore.
import { pinyin } from 'pinyin-pro';

const HAN = /\p{Script=Han}/u;
const COMPACT = /[\s\p{P}\p{S}_-]+/gu;

export const normalize = (s: string) => s.normalize('NFKC').toLowerCase().trim();

const cache = new Map<string, string[]>();
/** The pinyin forms of a name with Chinese in it: whole syllables joined ("kapian") and initials ("kp"). */
export function pinyinForms(text: string): string[] {
  if (!HAN.test(text)) return [];
  const hit = cache.get(text);
  if (hit) return hit;
  const out = new Set<string>();
  try {
    const full = pinyin(text, { toneType: 'none', type: 'array', nonZh: 'consecutive', v: true }).filter(Boolean);
    const first = pinyin(text, { toneType: 'none', type: 'array', pattern: 'first', nonZh: 'removed', v: true }).filter(Boolean);
    for (const parts of [full, first]) {
      const joined = normalize(parts.join('')).replace(COMPACT, '');
      if (joined) out.add(joined);
    }
  } catch {
    // pinyin only widens a search; the name as written still matches
  }
  const forms = [...out];
  if (cache.size > 4000) cache.delete(cache.keys().next().value!);
  cache.set(text, forms);
  return forms;
}

/** How well one word matches one field: 4 the whole field, 3 its start, 2 inside it; by pinyin one less; 0 not at all. */
export const textScore = (field: string, word: string) => normalScore(normalize(field), normalize(word), () => pinyinForms(field));

/** textScore of a field and a word normalized already, the field's pinyin forms asked for only when needed: a caller
 * that keeps them (search-rank.ts, for lines said that outnumber the cache) works each out once. */
export function normalScore(f: string, w: string, forms: () => string[]): number {
  if (!w) return 0;
  if (f === w) return 4;
  if (f.startsWith(w)) return 3;
  if (f.includes(w)) return 2;
  if (!/^[a-z0-9]+$/.test(w)) return 0;
  let best = 0;
  for (const p of forms()) best = Math.max(best, p === w ? 3 : p.startsWith(w) ? 2 : p.includes(w) ? 1 : 0);
  return best;
}
