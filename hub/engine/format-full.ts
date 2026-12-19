// ops/format-full.ts in the Hub's Worker (hub/engine/build.ts swaps it in): the compiler's module (2.6 MB of Wasm) is
// not bundled here, to keep the Worker small.

/** Colour configurations are read where the module is. */
export const load: typeof import('../../ops/format-full.ts').load = async () => {
  throw new Error('colour configurations (inspect_colour_config, convert_colour) are read in MOGA (the app, the CLI or the web version), not yet on the Hub');
};
