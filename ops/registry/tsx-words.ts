// The words of a TSX composition a person reads, as the compiler found them (ops/tsx-compile.ts `TsxWords`): where
// `list_strings` says each is, and what `lint` says of one with no translation.
import path from 'node:path';
import type { Lint } from '../../core/chat-rpc.ts';
import type { Where } from '../../core/i18n.ts';
import { RULES } from '../../core/lint.ts';
import type { Project } from '../project.ts';
import type { TsxWords } from '../tsx-compile.ts';

/** The element the words are in, its attribute, and the file when it is not the composition's own. */
export function wordsAt(dir: string, w: TsxWords): Where {
  const cut = w.path.lastIndexOf('/');
  const file = w.file && path.relative(dir, path.resolve(dir, w.file)).split(path.sep).join('/');
  return { ...(cut > 0 ? { layer: w.path.slice(0, cut) } : {}), prop: w.path.slice(cut + 1), ...(file ? { file } : {}) };
}

/** `i18n/missing` for each of the words `lang` has no translation of. */
export function untranslated(project: Project, words: TsxWords[], lang: string): Lint['issues'] {
  return words
    .filter((w) => w.missing)
    .map((w) => {
      const { layer, prop } = wordsAt(project.dir, w);
      return {
        rule: 'i18n/missing',
        severity: RULES['i18n/missing'].sev,
        message: `${prop}: "${w.source.slice(0, 32)}" has no ${lang} translation, so it shows in ${project.sourceLang}`,
        fix: `put_strings { lang: "${lang}", strings: { ${JSON.stringify(w.source)}: "…" } }`,
        ...(layer ? { element: layer } : {}),
      };
    });
}
