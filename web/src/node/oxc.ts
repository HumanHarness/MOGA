// oxc's parser in the web version (web/vite.config.ts aliases `oxc-parser` here): its Wasm build, loaded once when the
// tab starts, so live sync reads compositions in TSX as their trees here as on the desktop (ops/tsx-parse.ts,
// docs/decisions/tsx-format.md#built). The tab waits for it before a project's sync starts (web/src/moga.ts).
type Oxc = typeof import('oxc-parser');

let oxc: Oxc | null = null;
/** Resolves once the parser is loaded; never rejects (a tab whose parser failed to load says so when it parses). */
export const oxcReady: Promise<void> = import('oxc-parser/src-js/wasm.js')
  .then((m) => void (oxc = m as unknown as Oxc))
  .catch((e: unknown) => console.warn('[moga] TSX parser', e));

export const parseSync: Oxc['parseSync'] = (...args) => {
  if (!oxc) throw new Error('the TSX parser is still loading');
  return oxc.parseSync(...args);
};
