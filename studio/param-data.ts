import type { ElementParams } from '../core/operation-rpc.ts';

export type { ParamType, Stop } from '../core/params.ts';
/** A node's value in a composition written in TSX (docs/decisions/nodes.md TB8): where it is in its file. */
export type NodeAt = { node: string; attr: string; tag?: string } & ({ layer: string; offset?: number } | { element: string; offset: number });
/** One value: an element's (element_params), or a node's in a composition in TSX, with where it is (`node`). */
export type Param = ElementParams['params'][number] & { node?: NodeAt; owner?: string };
/** The inspector reads the full operation result, with its keyframe list. A composition in TSX's node values with
 * keyframes (features/tsx-keys.ts) come as one, with the file's path in `tsx`. */
export type Params = Omit<ElementParams, 'params'> & {
  params: Param[];
  keys: NonNullable<ElementParams['keys']>;
  tsx?: string;
};
