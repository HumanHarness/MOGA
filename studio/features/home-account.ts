// Account presentation on the start screen (features/launcher.tsx) and in Avatar (features/account.tsx):
// tri-state loading/signed-out/signed-in gating to avoid flashing the wrong state while hub_me is in flight,
// display-name sanitization so an email address never appears in the Home greeting, initials extraction,
// and localized welcome/accessible-label key selection.
export type AccountIdentity = { name?: string | null; email?: string | null; avatar?: string | null };
export type HomeAccountState = 'loading' | 'signed-out' | 'signed-in';

/** Looks like an email address (e.g. name@domain or name@domain.tld). */
const EMAIL_LIKE = /^[^\s@]+@[^\s@]+$/u;
/** Starts with an ASCII/Latin letter, where two-word names form two-letter initials (Lin Chen -> LC). */
const LATIN_LEAD = /^[A-Za-zÀ-ÖØ-öø-ÿ]/u;

/** Trimmed display name safe for greetings and labels, or null when missing or equal to/shaped like an email. */
export function safeDisplayName(user: AccountIdentity | null | undefined): string | null {
  if (!user || typeof user.name !== 'string') return null;
  const clean = user.name.trim().replace(/\s+/gu, ' ');
  if (!clean) return null;
  if (typeof user.email === 'string' && user.email.trim() && clean.toLowerCase() === user.email.trim().toLowerCase()) return null;
  if (EMAIL_LIKE.test(clean)) return null;
  return clean;
}

/** Up to two initials for Latin multi-word names, one grapheme for single/CJK names, or '' when no safe name exists. */
export function avatarInitials(user: AccountIdentity | null | undefined): string {
  const name = safeDisplayName(user);
  if (!name) return '';
  const parts = name.split(' ').filter(Boolean);
  const first = [...parts[0]!][0] ?? '';
  if (parts.length >= 2) {
    const last = [...parts.at(-1)!][0] ?? '';
    if (LATIN_LEAD.test(first) && LATIN_LEAD.test(last)) return `${first}${last}`.toUpperCase();
  }
  return first.toUpperCase();
}

/** Tri-state account status on Home: undefined stays quiet while hub_me loads so neither state flashes. */
export function homeAccountState(user: AccountIdentity | null | undefined): HomeAccountState {
  if (user === undefined) return 'loading';
  return user === null ? 'signed-out' : 'signed-in';
}

/** Localized Home welcome key for a signed-in account (never an email), or null while loading / signed out. */
export function homeWelcomeKey(user: AccountIdentity | null | undefined): { key: 'launcher.welcome_named'; name: string } | { key: 'launcher.welcome' } | null {
  if (!user) return null;
  const name = safeDisplayName(user);
  return name ? { key: 'launcher.welcome_named', name } : { key: 'launcher.welcome' };
}

/** Localized accessible label / tooltip key for the Home avatar button (never exposes email). */
export function homeAccountLabel(user: AccountIdentity | null | undefined): { key: 'launcher.account_named'; name: string } | { key: 'launcher.account' } {
  const name = safeDisplayName(user);
  return name ? { key: 'launcher.account_named', name } : { key: 'launcher.account' };
}
