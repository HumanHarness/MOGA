/* tslint:disable */
/* eslint-disable */

export function at(entry: string, files: string, times: string): string;

export function cameras(entry: string, files: string, frame: number): string;

export function check(text: string): string;

export function compile(entry: string, files: string): string;

export function control_tracks(entry: string, files: string, source: string): string;

export function lines(text: string): string;

export function print(tree: string): string;

export function props(entry: string, files: string, id: string, t: number): string;

export function tree(text: string): string;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly at: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
    readonly cameras: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
    readonly check: (a: number, b: number) => [number, number];
    readonly compile: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly control_tracks: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
    readonly lines: (a: number, b: number) => [number, number];
    readonly print: (a: number, b: number) => [number, number, number, number];
    readonly props: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number, number, number];
    readonly tree: (a: number, b: number) => [number, number];
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
