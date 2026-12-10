import type { Param as Definition, Stop } from '../core/params.ts';
import type { Tokens } from '../core/types.ts';

export type { ParamType, Stop } from '../core/params.ts';
export type Param = Definition & { stops?: Stop[] };
/** element_params' answer: the element's place on its composition's clock, its values and the keyframes they make. */
export type Params = {
  element: string;
  type: string;
  tag?: string;
  start: number;
  end: number;
  fps: number;
  params: Param[];
  keys: { t: number; values: Record<string, unknown> }[];
  now?: Record<string, unknown>;
  /** The composition's theme and the tokens the stops name: what the values between keyframes are worked out in. */
  theme?: string;
  tokens?: Tokens;
  /** The adjustment elements that grade it on screen, nearest first (core/params.ts gradersOf). */
  graded?: { id: string; name?: string; lut?: string; start: number; end: number }[];
};
