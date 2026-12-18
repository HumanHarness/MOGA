// ops/tsx-compile.ts in the Hub's Worker (hub/engine/build.ts swaps it in): the engine's compiler is not bundled here,
// to keep the Worker small, so the read operations of a TSX composition say where they run instead.
import type { TsxBox, TsxDiagnostic, TsxProp, TsxSummary } from '../../ops/tsx-compile.ts';

const away = () =>
  new Error("a TSX composition's timeline, elements_at, element_params and lint run in MOGA (the app, the CLI or the web version), not yet on the Hub");

export async function compileTsx(_dir: string, _rel: string): Promise<TsxSummary> {
  throw away();
}

export async function compileTsxSources(_entry: string, _sources: Record<string, string>): Promise<TsxSummary> {
  throw away();
}

export async function tsxBoxesAt(_dir: string, _rel: string, _times: number[]): Promise<{ frames: TsxBox[][] } | { diagnostics: TsxDiagnostic[] }> {
  throw away();
}

export async function tsxProps(_dir: string, _rel: string, _id: string, _t: number): Promise<TsxProp[] | null | { diagnostics: TsxDiagnostic[] }> {
  throw away();
}

export const controlTracks: typeof import('../../ops/tsx-compile.ts').controlTracks = async () => {
  throw new Error('control_bake_target and bake_control require the TSX compiler in MOGA (the app, CLI or web version)');
};

export const expressionTracks: typeof import('../../ops/tsx-compile.ts').expressionTracks = async () => {
  throw new Error('expression_bake_target and bake_expression require the TSX compiler in MOGA (the app, CLI or web version)');
};

export async function tsxCameras(_dir: string, _rel: string, _frame = 0): Promise<import('../../core/parent-space.ts').CameraPlan> {
  throw away();
}

export async function nodeAttributes(_tag: string) {
  throw away();
}

export async function soundEffectKinds(): Promise<import('../../ops/tsx-compile.ts').SoundEffectKind[]> {
  throw away();
}
/** The compiler's module, which ops/colour-config.ts reads colour configurations with: not in the Worker either. */
export const load: typeof import('../../ops/tsx-compile.ts').load = async () => {
  throw new Error('colour configurations (inspect_colour_config, convert_colour) are read in MOGA (the app, the CLI or the web version), not yet on the Hub');
};
