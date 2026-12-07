// What each version brings (changelog.json) and which of it a person has not seen yet. No NSH here, so the web build
// and the tests read it too.

/** The languages a release note is written in: every Studio language (studio/locales/), Chinese and English always. */
export const NOTE_LANGS = ['zh', 'en', 'zh-Hant', 'ja', 'ko', 'es', 'de', 'fr', 'pt'] as const;
export type NoteLang = (typeof NOTE_LANGS)[number];
export type Text = { zh: string; en: string } & Partial<Record<NoteLang, string>>;
export type Release = { version: string; date: string; summary: Text; changes: Text[] };

/** -1, 0 or 1 as version a is older than, the same as or newer than b ("0.1.0" < "0.1.1" < "0.2.0" < "1.0.0"). */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(/[.-]/).map((x) => Number.parseInt(x, 10) || 0);
  const pb = b.split(/[.-]/).map((x) => Number.parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

/** The releases after `seen` up to and including `current`, newest first; every release up to `current` when `seen`
 * is null. */
export function releasesSince(all: Release[], seen: string | null, current: string): Release[] {
  return all
    .filter((r) => compareVersions(r.version, current) <= 0 && (seen === null || compareVersions(r.version, seen) > 0))
    .sort((a, b) => compareVersions(b.version, a.version));
}

/** What to show on opening: nothing on a first launch (the onboarding greets a new person) or when nothing is new;
 * otherwise the releases since the version last seen. A person who used MOGA before versions were remembered (`known`)
 * sees everything up to this one. */
export function whatsNew(all: Release[], seen: string | null, current: string, known: boolean): Release[] {
  if (seen === null) return known ? releasesSince(all, null, current) : [];
  if (compareVersions(current, seen) <= 0) return [];
  return releasesSince(all, seen, current);
}
