// MOGA on GitHub: where its code is, and how many people starred it. No NSH here, so the tests read it too.
// The count comes from GitHub's public API (60 anonymous requests an hour per address), so the Studio asks at most once
// an hour and keeps the last answer: offline, or when GitHub says no, it shows the count it had, or none at all, never 0.

export const REPO = 'HumanHarness/MOGA';
export const REPO_URL = `https://github.com/${REPO}`;
export const STARS_API = `https://api.github.com/repos/${REPO}`;
export const STARS_KEY = 'moga.github-stars';
export const STARS_TTL = 60 * 60 * 1000;

export type StarsCache = { n: number; at: number };

export const validStars = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;

/** A kept answer read back from storage, or null when there is none or it is not one. */
export function readStars(raw: string | null): StarsCache | null {
  try {
    const c = JSON.parse(raw ?? 'null') as Partial<StarsCache> | null;
    return c && validStars(c.n) && typeof c.at === 'number' ? { n: c.n, at: c.at } : null;
  } catch {
    return null;
  }
}

/** Whether a kept answer is recent enough not to ask again (a clock set back counts as stale). */
export const isFresh = (c: StarsCache | null, now: number) => !!c && c.at <= now && now - c.at < STARS_TTL;

/** 1234 → "1.2k", like GitHub's own button. */
export function formatStars(n: number): string {
  if (n < 1000) return String(n);
  const k = n / 1000;
  return `${k < 10 ? k.toFixed(1).replace(/\.0$/, '') : Math.round(k)}k`;
}
