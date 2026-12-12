// oxc's parser in the web version (web/vite.config.ts aliases `oxc-parser` here): its Wasm build, so live sync reads
// compositions in TSX as their trees here as on the desktop (ops/tsx-parse.ts, docs/decisions/tsx-format.md#built).
// Loaded only when a project's sync starts (load, through core/sync-patch.ts tsxReady): its 256 MB of Wasm memory
// slowed every frame of a tab that syncs nothing (pnpm ui:heavy).
type Oxc = typeof import('oxc-parser');

let oxc: Oxc | null = null;
let loading: Promise<void> | null = null;
/** Loads the parser once; never rejects (a tab whose parser failed to load holds its TSX files, saying so). */
export function load(): Promise<void> {
  return (loading ??= import('oxc-parser/src-js/wasm.js')
    .then((m) => void (oxc = m as unknown as Oxc))
    .catch((e: unknown) => console.warn('[moga] TSX parser', e)));
}

export const parseSync: Oxc['parseSync'] = (...args) => {
  if (!oxc) throw new Error('the TSX parser is still loading');
  return oxc.parseSync(...args);
};
