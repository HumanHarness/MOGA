// oxc's parser is native: the web version has none, so a TSX composition is not synced there until the engine's Wasm
// parser is (ops/tsx-parse.ts, docs/decisions/tsx-format.md#built).
export const parseSync = undefined;
