// The engine the signed-in MCP server edits cloud projects with (engine/run.ts: MOGA's operations on a project's files),
// loaded on the first call that needs it. In the Worker it is hub/engine/dist/engine.mjs, built by engine/build.ts before
// wrangler deploys and uploaded as a module of its own (find_additional_modules in wrangler.jsonc), so a request that
// never edits never loads it. A test gives it the engine from its source (useEngine).
import type { Change, Files } from '../core/sync-patch.ts';
import type { TsxTree } from '../core/tsx-tree.ts';

/** What engine/run.ts gives (said here, not imported: the engine is a level above the Hub, design/axioms.json DP9). */
export type Engine = {
  runOn(files: Files, op: string, input: unknown, client?: string): Promise<{ result: unknown; changes: Change[] }>;
  newProjectFiles(name: string, lang?: string): Promise<Files>;
  /** A TSX file's tree; undefined when it does not parse. */
  treeOf(text: string): TsxTree | undefined;
  REMOTE_CORE: string[];
  offered(): string[];
  runsHere(name: string): boolean;
  describeOp(name: string): { name: string; description: string; input: unknown; mutates: boolean };
};

const BUILT = './engine/dist/engine.mjs';
/** A Hub on Node with no engine built (pnpm hub:local) runs it from its source, on the disk. */
const SOURCE = './engine/run.ts';
let engine: Promise<Engine> | null = null;

export const loadEngine = (): Promise<Engine> => (engine ??= (import(BUILT) as Promise<Engine>).catch(() => import(SOURCE) as Promise<Engine>));

/** The engine to use instead of the built one (a test: engine/run.ts itself, on the disk). */
export function useEngine(e: Engine) {
  engine = Promise.resolve(e);
}
