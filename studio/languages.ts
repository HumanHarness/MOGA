// The languages the Studio's words come in, and which of them a person's language tags pick. No NSH here, so the
// web build (web/src/words.ts) and the tests read it too.

/** What Settings offers: the tag it sets and the language's own name. */
export const UI_LANGUAGES = [
  { value: 'en', title: 'English' },
  { value: 'zh-CN', title: '简体中文' },
  { value: 'zh-Hant', title: '繁體中文' },
  { value: 'ja', title: '日本語' },
  { value: 'ko', title: '한국어' },
  { value: 'es', title: 'Español' },
  { value: 'de', title: 'Deutsch' },
  { value: 'fr', title: 'Français' },
  { value: 'pt-BR', title: 'Português (Brasil)' },
] as const;

// Chinese written in Traditional characters, by region: browsers say zh-TW or zh-HK, not zh-Hant-TW, and cutting the
// region off would leave zh, Simplified Chinese.
const TRADITIONAL = /^zh-(hant|tw|hk|mo)(-|$)/i;

/** The first of `tags` (the person's languages, most preferred first) there are words for, as studio/locales/ names
 * it (`en`, `zh`, `zh-Hant`, `ja`, `pt`), else English. A tag is tried, then without its last part (`de-CH` → `de`). */
export function pickLanguage(tags: readonly (string | null | undefined)[], has: readonly string[]): string {
  for (const tag of tags) {
    if (!tag) continue;
    if (TRADITIONAL.test(tag) && has.includes('zh-Hant')) return 'zh-Hant';
    for (let t = tag; t; t = t.includes('-') ? t.slice(0, t.lastIndexOf('-')) : '') if (has.includes(t)) return t;
  }
  return 'en';
}

/** The page's `lang` for a language of studio/locales/: Simplified Chinese as written in mainland China. */
export const langTag = (l: string) => (l === 'zh' ? 'zh-CN' : l === 'pt' ? 'pt-BR' : l);
