import type { ElementParams } from '../core/operation-rpc.ts';

export type { ParamType, Stop } from '../core/params.ts';
export type Param = ElementParams['params'][number];
/** The inspector reads the full operation result, with its keyframe list. */
export type Params = ElementParams & { keys: NonNullable<ElementParams['keys']> };
