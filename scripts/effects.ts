// Design lint, effect/*: state is derived, not synced. An effect that copies one value into another, resets state when
// something changes, or carries an event through a signal runs after the fact, redraws twice and hides where a change
// comes from. Derive the value (`computed`, or plain code in render), do the work in the handler that caused it, and
// keep effects for what lives outside the UI: a timer, a subscription, a DOM or player handle.
//   effect/react  React's useEffect, useLayoutEffect and useInsertionEffect are banned outside REACT_EFFECT_OK, the
//                 adapters that mount MOGA's imperative player into a host's React tree.
//   effect/nsh    NSH's `effect()` and the Studio's `scopeEffect()` (Studio and web) may not be added: the ones from before the rule are counted per file
//                 in design/effects.json and may only go down (`pnpm design` lowers the counts).

/** The only places React effects may run: they hand a DOM node to the player and destroy it on unmount. */
export const REACT_EFFECT_OK = new Set(['packages/player/react.ts', 'packages/player/remotion.ts']);
const CODE = /\.(m?js|jsx|tsx?)$/;

export type KnownEffects = Record<string, number>;
export type EffectFinding = { rule: string; file: string; line: number; message: string; fix: string };

/** Code with comments blanked out, line breaks kept, so a word in a comment is not a call. */
function code(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (m) => m.replace(/[^\n]/g, ' '));
}
const lineAt = (text: string, i: number) => text.slice(0, i).split('\n').length;

/** Uses of React's effect hooks: `useEffect(`, `React.useLayoutEffect(`, or importing one. */
export function reactEffects(text: string): number[] {
  const src = code(text);
  return [...src.matchAll(/\buse(?:Layout|Insertion)?Effect\b/g)].map((m) => lineAt(src, m.index));
}

/** Calls of NSH's `effect` in a file that imports it from 'nsh', and of the Studio's `scopeEffect` (by their own names or
 * an alias). */
export function nshEffects(text: string): number[] {
  const src = code(text);
  const names = new Set<string>();
  // nsh's own, and the Studio's per-window wrapper around it (studio/scope.ts scopeEffect)
  for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"](nsh|(?:\.\.?\/)+scope(?:\.ts)?)['"]/g))
    for (const part of m[1]!.split(',')) {
      const [name, alias] = part
        .trim()
        .replace(/^type\s+/, '')
        .split(/\s+as\s+/);
      if ((m[2] === 'nsh' && name === 'effect') || (m[2] !== 'nsh' && name === 'scopeEffect')) names.add(alias ?? name!);
    }
  const lines: number[] = [];
  for (const name of names) for (const m of src.matchAll(new RegExp(`(?<![\\w.$])${name}\\s*\\(`, 'g'))) lines.push(lineAt(src, m.index));
  return lines.sort((a, b) => a - b);
}

export function checkEffects(files: { rel: string; text: string }[], known: KnownEffects): EffectFinding[] {
  const out: EffectFinding[] = [];
  for (const { rel, text } of files) {
    if (!CODE.test(rel)) continue;
    if (!REACT_EFFECT_OK.has(rel))
      for (const line of reactEffects(text))
        out.push({
          rule: 'effect/react',
          file: rel,
          line,
          message: 'React effect hook',
          fix: 'Derive the value during render (or useMemo), do the work in the event handler that causes it, and reset state with a key. Only the player adapters (packages/player) sync with an outside system.',
        });
    const found = nshEffects(text);
    const may = known[rel] ?? 0;
    if (found.length > may)
      out.push(
        ...found.map((line) => ({
          rule: 'effect/nsh',
          file: rel,
          line,
          message: may ? `effect() (this file may keep ${may} from before the rule, it has ${found.length})` : 'effect()',
          fix: 'Derive with computed(), do the work in the handler or op callback that causes it, and call a function instead of passing an event through a signal. Effects stay only for timers, subscriptions and native handles, and those that exist may only go.',
        })),
      );
  }
  return out;
}

/** The ratchet: lower every count to the file's current one and drop files with none. Never adds or raises one. */
export function tightenEffects(files: { rel: string; text: string }[], known: KnownEffects): KnownEffects {
  const now = new Map(files.map((f) => [f.rel, nshEffects(f.text).length]));
  return Object.fromEntries(
    Object.entries(known)
      .map(([rel, n]) => [rel, Math.min(n, now.get(rel) ?? 0)] as const)
      .filter(([, n]) => n > 0)
      .sort(([a], [b]) => a.localeCompare(b)),
  );
}
