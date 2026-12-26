// `list_strings`: every string a film's viewer reads, and what the project says it is in a language.
import { saidIn, type Where } from '../../core/i18n.ts';
import type { Context } from '../context.ts';
import { compileTsx } from '../tsx-compile.ts';
import { tsxCompositions } from '../tsx-files.ts';
import { needComposition } from '../tsx-target.ts';
import { wordsAt } from './tsx-words.ts';

/** The strings of one composition, or of the whole project, each with where it is and its translation in `lang` (null
 * when it has none). missing: only those with none. */
export async function listStrings(ctx: Context, i: { lang: string; composition?: string; missing?: boolean }) {
  const { project } = ctx;
  const films = i.composition ? [needComposition(project.dir, i.composition)] : tsxCompositions(project.dir);
  const found = new Map<string, Where[]>();
  const add = (s: string, w: Where[]) => {
    const all = [...(found.get(s) || []), ...w];
    found.set(s, [...new Map(all.map((x) => [JSON.stringify(x), x])).values()]);
  };
  for (const f of films) for (const w of (await compileTsx(project.dir, f)).words ?? []) add(w.source, [wordsAt(project.dir, w)]);
  const m = i.lang === project.sourceLang ? null : project.messages(i.lang);
  return [...found]
    .map(([source, where]) => ({ source, translation: m ? (saidIn(m, source) ?? null) : source, where }))
    .filter((x) => !i.missing || x.translation === null);
}
