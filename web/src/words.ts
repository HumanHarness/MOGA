// The web build's own words: what the browser backend shows in the Studio (an error, a step of a long job). They live
// in the Studio's studio/locales/web.yml with every other text, so a language is added in one place. They show in the
// language the Studio shows: the one picked in Settings (NSH keeps it in localStorage), else the first of the
// browser's languages there are words for, else English.
import { parse } from 'yaml';
import source from '../../studio/locales/web.yml?raw';
import { pickLanguage } from '../../studio/languages.ts';

type Words = Record<string, Record<string, string>>;
const words = parse(source) as Words;
/** Where NSH keeps the Studio's `moga.settings` on the web: `nsh:<app id>:<key>`. */
const SETTINGS = 'nsh:app.moga.studio:moga.settings';
/** The languages there are words for. */
const LANGUAGES = Object.keys(words['web.title'] ?? { en: '' });

/** The Studio's settings as the page read them, for the engine worker, which has no localStorage. */
let given: string | null | undefined;
export const setSettings = (v: string | null) => void (given = v);
export const settingsText = () => (typeof localStorage === 'undefined' ? null : localStorage.getItem(SETTINGS));

function chosen(): string | null {
  try {
    if (given !== undefined) return given ? ((JSON.parse(given) as { ui?: string | null }).ui ?? null) : null;
    const v = localStorage.getItem(SETTINGS);
    return v ? ((JSON.parse(v) as { ui?: string | null }).ui ?? null) : null;
  } catch {
    return null;
  }
}

/** The language the Studio's words show in. */
export const language = (): string => pickLanguage([chosen(), ...(globalThis.navigator?.languages ?? [])], LANGUAGES);

/** `key`'s text in the Studio's language (else English), with `%{name}` filled from `args`. */
export function say(key: string, args: Record<string, string | number> = {}): string {
  const text = words[key]?.[language()] ?? words[key]?.en ?? key;
  return text.replace(/%\{(\w+)\}/g, (m, name: string) => (name in args ? String(args[name]) : m));
}
