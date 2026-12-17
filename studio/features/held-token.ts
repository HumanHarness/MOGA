// A design token's value held under the hand in the tokens tab (tokens.tsx): the `token` adapter of held-value.ts. A
// number or a colour dragged shows at once in the list (drafts) and is written once, with put_token, as it is let go.
import { untracked } from 'nsh';
import { rpc } from '../api';
import { here, scoped } from '../scope';
import type { Adapter } from './held-value';
import { held } from './held-param';
import { reloadTokens, type Token } from './choices';

/** A token's light and dark values. */
export type TokenValue = { value: unknown; dark?: unknown };
/** What is being set on each token (by its ref), shown at once in the list. */
export const drafts = scoped<Record<string, TokenValue>>({});

const docOf = (t: Token): TokenValue => ({ value: t.light ?? t.value, ...(t.dark !== undefined ? { dark: t.dark } : {}) });

/** The adapter for one token, as the list had it when the hold started. */
export function tokenHeld(t: Token): Adapter {
  const w = here();
  const draft = drafts.of(w);
  const forget = () =>
    draft.update((x) => {
      const { [t.ref]: _, ...rest } = x;
      return rest;
    });
  return {
    key: `token:${t.ref}`,
    frame: { not: "a project token's value reaches the stage as the source is written, not as a value of an element the stage can set" },
    doc: () => docOf(t),
    draw: (v) => draft.update((d) => ({ ...d, [t.ref]: v as TokenValue })),
    write: (v) => {
      const d = v as TokenValue;
      // a colour is sent light and dark together, so setting a kit colour keeps its dark one
      return rpc('put_token', { ref: t.ref, value: d.value, ...(t.type === 'color' && d.dark !== undefined ? { dark: d.dark } : {}) }, w)
        .then(() => w.run(() => (reloadTokens(), true)))
        .catch(() => false);
    },
    // nothing on the stage: the list shows the token as written once the tokens are read again
    settle: (written) => written.then(() => undefined),
    drop: (v) => {
      if (untracked(draft)[t.ref] === v) forget();
    },
    undraw: forget,
  };
}

/** What a token shows now: what is held on it, or its own. */
const now = (t: Token): TokenValue => untracked(drafts)[t.ref] ?? docOf(t);
/** A token's value moved by hand (a number dragged, a colour dragged): shown at once, nothing written. */
export const holdToken = (t: Token, change: Partial<TokenValue>) => held().hold(tokenHeld(t), { ...now(t), ...change });
/** A token's value set (a drag let go, a colour picked): written once, when it changed. */
export function putToken(t: Token, change: Partial<TokenValue>) {
  holdToken(t, change);
  return held().commit(tokenHeld(t).key);
}
